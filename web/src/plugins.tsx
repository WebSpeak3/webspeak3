import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useT } from "./i18n";
import { desktopNotify } from "./desktopNotify";
import { loadChatSettings } from "./chatlog";

// Plugin system. A plugin is one .js file with a userscript-style header (see
// docs/plugins.md). Each enabled plugin gets a hidden
// <iframe sandbox="allow-scripts" src="plugin-sandbox.html">; its code runs
// in a Worker in there, without network or access to this page. Everything it
// can do goes through the MessagePort handled in PluginFrame below, which is
// where permissions are enforced.

export const PLUGIN_PERMISSIONS = ["chat.read", "chat.send", "notify", "panel"] as const;
export type PluginPermission = (typeof PLUGIN_PERMISSIONS)[number];

export interface PluginMeta {
  name: string;
  version: string;
  author: string;
  description: string;
  permissions: PluginPermission[];
}

export interface InstalledPlugin extends PluginMeta {
  id: string;
  code: string;
  enabled: boolean;
  /** Set when installed from the store; absent = loaded from a file, unreviewed. */
  storeId?: string;
  panelOpen?: boolean;
}

/** Same parser as gateway/src/plugin-store.ts - keep the two in sync. */
export function parsePluginHeader(code: string): PluginMeta | null {
  const block = /\/\/\s*==WebSpeak3Plugin==([\s\S]*?)\/\/\s*==\/WebSpeak3Plugin==/.exec(code)?.[1];
  if (!block) return null;
  const tags: Record<string, string> = {};
  for (const m of block.matchAll(/^\s*\/\/\s*@(\w+)\s+(.*?)\s*$/gm)) tags[m[1].toLowerCase()] = m[2];
  const permissions = (tags.permissions ?? "").split(/[\s,]+/).filter(Boolean);
  if (!tags.name || permissions.some((p) => !(PLUGIN_PERMISSIONS as readonly string[]).includes(p))) return null;
  return {
    name: tags.name.slice(0, 60),
    version: (tags.version ?? "1.0").slice(0, 20),
    author: (tags.author ?? "").slice(0, 40) || "Anonymous",
    description: (tags.description ?? "").slice(0, 300),
    permissions: [...new Set(permissions)] as PluginPermission[],
  };
}

// --- Installed plugins (localStorage) ---------------------------------------

const PLUGINS_KEY = "webspeak3:plugins";
const dataKey = (id: string) => `webspeak3:plugin-data:${id}`;
const DATA_MAX_LENGTH = 100_000;

let plugins: InstalledPlugin[] = (() => {
  try {
    const parsed = JSON.parse(localStorage.getItem(PLUGINS_KEY) ?? "[]");
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
})();
let errors: Record<string, string> = {};
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((l) => l());
const subscribe = (l: () => void) => (listeners.add(l), () => void listeners.delete(l));

function setPlugins(next: InstalledPlugin[]) {
  plugins = next;
  try {
    localStorage.setItem(PLUGINS_KEY, JSON.stringify(next));
  } catch {
    /* quota: keeps working for this session */
  }
  notify();
}

export const usePlugins = () => useSyncExternalStore(subscribe, () => plugins);
const usePluginErrors = () => useSyncExternalStore(subscribe, () => errors);

function setError(id: string, message: string | null) {
  const { [id]: _, ...rest } = errors;
  errors = message ? { ...rest, [id]: message } : rest;
  notify();
}

// Installed plugin id -> newer store entry. The store keeps one approved
// version per name+author, so any other version there counts as an update.
let updates: Record<string, { storeId: string; version: string; permissions: PluginPermission[] }> = {};

/** Installs or, for the same store entry / same name+author, updates in place. */
export function installPlugin(code: string, storeId?: string): boolean {
  const meta = parsePluginHeader(code);
  if (!meta) return false;
  const existing = plugins.find(
    (p) => (storeId && p.storeId === storeId) || (p.name === meta.name && p.author === meta.author)
  );
  const plugin: InstalledPlugin = { ...meta, code, storeId, id: existing?.id ?? crypto.randomUUID(), enabled: true };
  setError(plugin.id, null);
  if (updates[plugin.id]) {
    const { [plugin.id]: _, ...rest } = updates;
    updates = rest;
  }
  setPlugins(existing ? plugins.map((p) => (p.id === existing.id ? plugin : p)) : [...plugins, plugin]);
  return true;
}

// Toolbar buttons added with ws3.button(), by plugin id.
type PluginButton = { pluginId: string; icon: string; title: string };
let buttons: PluginButton[] = [];
function setButton(pluginId: string, button: { icon: string; title: string } | null) {
  buttons = buttons.filter((b) => b.pluginId !== pluginId);
  if (button) buttons = [...buttons, { pluginId, icon: [...button.icon].slice(0, 2).join(""), title: button.title.slice(0, 60) }];
  notify();
}

/** Buttons plugins put into the main toolbar (ws3.button, needs "panel"). */
export function PluginToolbarButtons() {
  const list = useSyncExternalStore(subscribe, () => buttons);
  const names = usePlugins();
  return list.map((b) => {
    const title = b.title || names.find((p) => p.id === b.pluginId)?.name || "";
    return (
      <button
        key={b.pluginId}
        type="button"
        className="ts-icon-button"
        title={title}
        aria-label={title}
        onClick={() => ports.get(b.pluginId)?.port.postMessage({ type: "event", name: "button", data: {} })}
      >
        {b.icon}
      </button>
    );
  });
}

export function updatePlugin(id: string, patch: Partial<Pick<InstalledPlugin, "enabled" | "panelOpen">>) {
  setPlugins(plugins.map((p) => (p.id === id ? { ...p, ...patch } : p)));
}

function removePlugin(id: string) {
  localStorage.removeItem(dataKey(id));
  setError(id, null);
  setPlugins(plugins.filter((p) => p.id !== id));
}

// --- Store updates ----------------------------------------------------------

const useUpdates = () => useSyncExternalStore(subscribe, () => updates);
const UPDATES_SEEN_KEY = "webspeak3:plugin-updates-seen";
const UPDATE_CHECK_MS = 6 * 60 * 60 * 1000;

async function checkUpdates(storeUrl: string) {
  if (!plugins.length) return;
  const res = await fetch(storeUrl).catch(() => null);
  const list = res?.ok ? ((await res.json().catch(() => null)) as { id: string; name: string; author: string; version: string; permissions: PluginPermission[] }[] | null) : null;
  if (!Array.isArray(list)) return;
  const next: typeof updates = {};
  for (const p of plugins) {
    const entry = list.find((e) => e.id === p.storeId || (e.name === p.name && e.author === p.author));
    if (entry && entry.version !== p.version) next[p.id] = { storeId: entry.id, version: entry.version, permissions: entry.permissions };
  }
  updates = next;
  notify();
}

async function installFromStore(storeUrl: string, storeId: string): Promise<boolean> {
  try {
    const res = await fetch(`${storeUrl}/${storeId}`);
    const body = res.ok ? await res.json() : null;
    return typeof body?.code === "string" && installPlugin(body.code, storeId);
  } catch {
    return false;
  }
}

/** Once per new version: "Plugin updates available" with a button into Options. */
export function PluginUpdateNotice({ storeUrl, onOpen }: { storeUrl: string; onOpen: () => void }) {
  const t = useT();
  const current = useUpdates();
  const installed = usePlugins();
  const [seen, setSeen] = useState<string[]>(() => {
    try {
      return JSON.parse(localStorage.getItem(UPDATES_SEEN_KEY) ?? "[]");
    } catch {
      return [];
    }
  });
  useEffect(() => {
    void checkUpdates(storeUrl);
    const timer = setInterval(() => void checkUpdates(storeUrl), UPDATE_CHECK_MS);
    return () => clearInterval(timer);
  }, [storeUrl]);
  const fresh = Object.entries(current).filter(([, u]) => !seen.includes(`${u.storeId}:${u.version}`));
  if (!fresh.length) return null;
  const dismiss = () => {
    const next = [...seen, ...fresh.map(([, u]) => `${u.storeId}:${u.version}`)].slice(-50);
    localStorage.setItem(UPDATES_SEEN_KEY, JSON.stringify(next));
    setSeen(next);
  };
  const names = fresh.map(([id, u]) => `${installed.find((p) => p.id === id)?.name ?? "?"} v${u.version}`).join(", ");
  return (
    <div className="ts-update-toast ts-plugin-update-toast" role="status">
      <span>
        <strong>🧩 {t("plugins.updates.title")}</strong> {names}
      </span>
      <button
        type="button"
        onClick={() => {
          dismiss();
          onOpen();
        }}
      >
        {t("plugins.updates.show")}
      </button>
      <button type="button" className="ts-update-toast-dismiss" onClick={dismiss}>
        ✕
      </button>
    </div>
  );
}

// --- Bridge to the active connection (set by App) ---------------------------

export type ChatTarget = "channel" | "server" | number;
let actions: { sendChat: (target: ChatTarget, message: string) => boolean } | null = null;
export function setPluginActions(next: typeof actions) {
  actions = next;
}

const ports = new Map<string, { port: MessagePort; permissions: PluginPermission[] }>();
let selfInfo = { nickname: "", server: "" };

export function setPluginSelf(next: { nickname: string; server: string }) {
  if (next.nickname === selfInfo.nickname && next.server === selfInfo.server) return;
  selfInfo = next;
  for (const { port } of ports.values()) port.postMessage({ type: "self", self: selfInfo });
}

/** "chat": { target, from, message, clientId? }; "poke": { from, message }. Needs chat.read. */
export function emitPluginEvent(name: "chat" | "poke", data: Record<string, unknown>) {
  for (const { port, permissions } of ports.values()) {
    if (permissions.includes("chat.read")) port.postMessage({ type: "event", name, data });
  }
}

// --- Host: one sandboxed frame per enabled plugin ---------------------------

const SEND_LIMIT = 5;
const SEND_WINDOW_MS = 10_000;

function PluginFrame({ plugin, onToast }: { plugin: InstalledPlugin; onToast: (name: string, text: string) => void }) {
  const t = useT();
  const frameRef = useRef<HTMLIFrameElement>(null);
  const entryRef = useRef<{ port: MessagePort; permissions: PluginPermission[] } | null>(null);
  const [hasPanel, setHasPanel] = useState(false);

  // Registration follows the component, not the load event, so StrictMode's
  // mount/unmount/mount in dev doesn't orphan the port.
  useEffect(() => {
    if (entryRef.current) ports.set(plugin.id, entryRef.current);
    return () => {
      ports.delete(plugin.id);
      setButton(plugin.id, null);
    };
  }, [plugin.id]);

  const onLoad = () => {
    const frame = frameRef.current;
    if (!frame?.contentWindow || entryRef.current) return;
    const { port1, port2 } = new MessageChannel();
    const permissions = plugin.permissions;
    const sent: number[] = [];
    port1.onmessage = (e) => {
      const m = e.data as Record<string, unknown> | null;
      if (!m || typeof m !== "object") return;
      if (m.type === "sendChat" && permissions.includes("chat.send")) {
        const now = Date.now();
        while (sent.length && now - sent[0] > SEND_WINDOW_MS) sent.shift();
        const text = String(m.message ?? "").trim().slice(0, 1024);
        if (sent.length >= SEND_LIMIT || !text) return;
        const target: ChatTarget = m.target === "server" ? "server" : typeof m.target === "number" ? m.target : "channel";
        if (actions?.sendChat(target, text)) sent.push(now);
      } else if (m.type === "notify" && permissions.includes("notify")) {
        const text = String(m.text ?? "").slice(0, 300);
        if (document.hidden) void desktopNotify(loadChatSettings(), plugin.name, text);
        else onToast(plugin.name, text);
      } else if (m.type === "storage") {
        const raw = JSON.stringify(m.data ?? {});
        if (raw.length <= DATA_MAX_LENGTH) localStorage.setItem(dataKey(plugin.id), raw);
        else setError(plugin.id, t("plugins.storageFull"));
      } else if (m.type === "panel" && permissions.includes("panel")) {
        setHasPanel(true);
      } else if (m.type === "showPanel" && permissions.includes("panel")) {
        const current = plugins.find((p) => p.id === plugin.id)?.panelOpen ?? false;
        updatePlugin(plugin.id, { panelOpen: typeof m.open === "boolean" ? m.open : !current });
      } else if (m.type === "button" && permissions.includes("panel")) {
        const b = m.button as { icon?: unknown; title?: unknown } | null;
        setButton(plugin.id, b ? { icon: String(b.icon ?? "🧩"), title: String(b.title ?? "") } : null);
      } else if (m.type === "error") {
        setError(plugin.id, String(m.message ?? "").slice(0, 300));
      }
    };
    let storage = {};
    try {
      storage = JSON.parse(localStorage.getItem(dataKey(plugin.id)) ?? "{}");
    } catch {
      /* start empty */
    }
    const style = getComputedStyle(frame.parentElement ?? frame);
    // "*" because the sandboxed frame has an opaque origin; the port is the channel.
    frame.contentWindow.postMessage(
      {
        type: "ws3-init",
        code: plugin.code,
        storage,
        self: selfInfo,
        permissions,
        theme: { bg: style.backgroundColor, fg: style.color },
      },
      "*",
      [port2]
    );
    entryRef.current = { port: port1, permissions };
    ports.set(plugin.id, entryRef.current);
  };

  return (
    <div className={`ts-plugin-panel${hasPanel && plugin.panelOpen ? "" : " ts-plugin-panel-hidden"}`}>
      <div className="ts-plugin-panel-header">
        <span>🧩 {plugin.name}</span>
        <button type="button" onClick={() => updatePlugin(plugin.id, { panelOpen: false })} aria-label={t("plugins.closePanel")}>
          ✕
        </button>
      </div>
      <iframe
        ref={frameRef}
        sandbox="allow-scripts"
        src={`${import.meta.env.BASE_URL}plugin-sandbox.html`}
        title={plugin.name}
        onLoad={onLoad}
      />
    </div>
  );
}

export function PluginHost() {
  const enabled = usePlugins().filter((p) => p.enabled);
  const [toast, setToast] = useState<{ name: string; text: string } | null>(null);
  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 6000);
    return () => clearTimeout(timer);
  }, [toast]);
  if (!enabled.length) return null;
  return (
    <>
      <div className="ts-plugin-host">
        {enabled.map((p) => (
          // Remount (fresh sandbox) when the code changes.
          <PluginFrame key={`${p.id}:${p.version}:${p.code.length}`} plugin={p} onToast={(name, text) => setToast({ name, text })} />
        ))}
      </div>
      {toast && (
        <div className="ts-update-toast ts-plugin-toast" role="status">
          <span>
            <strong>🧩 {toast.name}:</strong> {toast.text}
          </span>
          <button type="button" className="ts-update-toast-dismiss" onClick={() => setToast(null)}>
            ✕
          </button>
        </div>
      )}
    </>
  );
}

// --- Options -> Erweiterungen ------------------------------------------------

const DOCS_URL = "https://github.com/WebSpeak3/webspeak3/blob/main/docs/plugins.md";

// Confirmations are shown inline, not with window.confirm: a browser that
// was told to block this page's dialogs answers "no" without showing anything.
type Ask = { key: string; lines: string[]; yes: string; run: () => void };

function ConfirmBox({ ask, onDone }: { ask: Ask; onDone: () => void }) {
  const t = useT();
  return (
    <div className="ts-plugin-confirm" role="alertdialog">
      {ask.lines.map((line, i) => (
        <p key={i} className="ts-options-hint">
          {line}
        </p>
      ))}
      <div className="ts-plugin-actions">
        <button
          type="button"
          onClick={() => {
            onDone();
            ask.run();
          }}
        >
          {ask.yes}
        </button>
        <button type="button" onClick={onDone}>
          {t("options.cancel")}
        </button>
      </div>
    </div>
  );
}

function useInstallLines() {
  const t = useT();
  return (meta: PluginMeta, unreviewed: boolean) => [
    t("plugins.confirm", { name: meta.name }),
    meta.permissions.length
      ? meta.permissions.map((p) => `• ${t(`plugins.perm.${p}`)}`).join("\n")
      : `• ${t("plugins.perm.none")}`,
    ...(unreviewed ? [t("plugins.unreviewedWarning")] : []),
  ];
}

export function ExtensionsPanel({ storeUrl, adminTokenKey }: { storeUrl: string; adminTokenKey: string }) {
  const t = useT();
  const list = usePlugins();
  const pluginErrors = usePluginErrors();
  const installLines = useInstallLines();
  const available = useUpdates();
  const fileRef = useRef<HTMLInputElement>(null);
  const [store, setStore] = useState(false);
  const [ask, setAsk] = useState<Ask | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  if (store) return <PluginStorePanel storeUrl={storeUrl} adminTokenKey={adminTokenKey} onClose={() => setStore(false)} />;

  const loadFile = async (file: File | undefined) => {
    if (!file) return;
    const code = await file.text();
    const meta = parsePluginHeader(code);
    setNotice(meta ? null : t("plugins.invalid"));
    if (meta) setAsk({ key: "file", lines: installLines(meta, true), yes: t("design.store.install"), run: () => installPlugin(code) });
  };

  return (
    <>
      <h3>{t("options.section.erweiterungen")}</h3>
      <p className="ts-options-subtitle">{t("plugins.subtitle")}</p>
      <div className="ts-plugin-actions">
        <button type="button" onClick={() => setStore(true)}>
          {t("plugins.openStore")}
        </button>
        <button type="button" onClick={() => fileRef.current?.click()}>
          {t("plugins.loadFile")}
        </button>
        <a href={DOCS_URL} target="_blank" rel="noreferrer">
          {t("plugins.docs")}
        </a>
        <input
          ref={fileRef}
          type="file"
          accept=".js,text/javascript"
          hidden
          onChange={(e) => {
            void loadFile(e.target.files?.[0]);
            e.target.value = "";
          }}
        />
      </div>
      {notice && <p className="ts-options-hint ts-plugin-error">{notice}</p>}
      {ask?.key === "file" && <ConfirmBox ask={ask} onDone={() => setAsk(null)} />}
      {list.length === 0 && <p className="ts-options-placeholder">{t("plugins.none")}</p>}
      {list.map((p) => (
        <fieldset key={p.id} className="ts-options-fieldset">
          <legend>
            {p.name} <small>v{p.version} · {t("design.store.by", { author: p.author })}</small>
          </legend>
          {p.description && <p className="ts-options-hint">{p.description}</p>}
          <p className="ts-options-hint">
            {t("plugins.permissions")}:{" "}
            {p.permissions.length ? p.permissions.map((x) => t(`plugins.perm.${x}`)).join(", ") : t("plugins.perm.none")}
            {!p.storeId && ` · ${t("plugins.unreviewed")}`}
          </p>
          {pluginErrors[p.id] && (
            <p className="ts-options-hint ts-plugin-error">
              {t("plugins.error")}: {pluginErrors[p.id]}
            </p>
          )}
          <label className="ts-options-checkbox">
            <input type="checkbox" checked={p.enabled} onChange={(e) => updatePlugin(p.id, { enabled: e.target.checked })} />
            {t("plugins.enabled")}
          </label>
          {ask?.key === p.id ? (
            <ConfirmBox ask={ask} onDone={() => setAsk(null)} />
          ) : (
          <div className="ts-plugin-actions">
            {available[p.id] && (
              <button
                type="button"
                onClick={() => {
                  const u = available[p.id];
                  setAsk({
                    key: p.id,
                    lines: installLines({ ...p, permissions: u.permissions }, false),
                    yes: t("plugins.store.update"),
                    run: () =>
                      void installFromStore(storeUrl, u.storeId).then((ok) => setNotice(ok ? null : t("plugins.invalid"))),
                  });
                }}
              >
                {t("plugins.updateTo", { version: available[p.id].version })}
              </button>
            )}
            {p.enabled && p.permissions.includes("panel") && (
              <button type="button" onClick={() => updatePlugin(p.id, { panelOpen: true })}>
                {t("plugins.openPanel")}
              </button>
            )}
            <button
              type="button"
              onClick={() =>
                setAsk({
                  key: p.id,
                  lines: [t("plugins.removeConfirm", { name: p.name })],
                  yes: t("plugins.remove"),
                  run: () => removePlugin(p.id),
                })
              }
            >
              {t("plugins.remove")}
            </button>
          </div>
          )}
        </fieldset>
      ))}
    </>
  );
}

interface StorePluginSummary extends PluginMeta {
  id: string;
  rating: { average: number; count: number };
}

function PluginStorePanel({ storeUrl, adminTokenKey, onClose }: { storeUrl: string; adminTokenKey: string; onClose: () => void }) {
  const t = useT();
  const installed = usePlugins();
  const installLines = useInstallLines();
  const [ask, setAsk] = useState<Ask | null>(null);
  const [installError, setInstallError] = useState<string | null>(null);
  const [items, setItems] = useState<StorePluginSummary[] | null>(null);
  const [unavailable, setUnavailable] = useState(false);
  const [rated, setRated] = useState<Set<string>>(new Set());
  const [file, setFile] = useState<File | null>(null);
  const [token, setToken] = useState(() => localStorage.getItem(adminTokenKey) ?? "");
  const [result, setResult] = useState<"ok" | "pending" | "duplicate" | "invalid" | "error" | null>(null);
  const [busy, setBusy] = useState(false);

  const refresh = () =>
    fetch(storeUrl)
      .then((res) => (res.ok ? (res.json() as Promise<StorePluginSummary[]>) : Promise.reject()))
      .then(setItems)
      .catch(() => setUnavailable(true));
  useEffect(() => {
    void refresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const install = async (item: StorePluginSummary) => {
    setInstallError(null);
    if (!(await installFromStore(storeUrl, item.id))) setInstallError(item.id);
  };

  const rate = async (id: string, stars: number) => {
    setRated((prev) => new Set(prev).add(id));
    const res = await fetch(`${storeUrl}/${id}/rate`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ stars }),
    }).catch(() => null);
    const body = res?.ok ? await res.json() : null;
    if (body?.rating) setItems((prev) => prev?.map((p) => (p.id === id ? { ...p, rating: body.rating } : p)) ?? prev);
  };

  const publish = async () => {
    if (!file) return;
    setBusy(true);
    setResult(null);
    try {
      const code = await file.text();
      if (!parsePluginHeader(code)) return setResult("invalid");
      const auth = token.trim();
      if (auth) localStorage.setItem(adminTokenKey, auth);
      const res = await fetch(storeUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...(auth ? { Authorization: `Bearer ${auth}` } : {}) },
        body: JSON.stringify({ code }),
      });
      if (res.status === 409) return setResult("duplicate");
      if (res.status === 400) return setResult("invalid");
      if (!res.ok) throw new Error();
      const body = await res.json().catch(() => ({}));
      setResult(body.status === "pending" ? "pending" : "ok");
      setFile(null);
      await refresh();
    } catch {
      setResult("error");
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <div className="ts-design-store-header">
        <button className="ts-design-store-back" onClick={onClose}>
          ← {t("design.store.back")}
        </button>
        <h3>{t("plugins.store.title")}</h3>
      </div>
      {unavailable ? (
        <p className="ts-options-subtitle">{t("plugins.store.unavailable")}</p>
      ) : items === null ? (
        <p className="ts-options-subtitle">{t("design.store.loading")}</p>
      ) : (
        <>
          {items.length === 0 && <p className="ts-options-subtitle">{t("plugins.store.empty")}</p>}
          {items.map((item) => {
            const have = installed.find((p) => p.storeId === item.id || (p.name === item.name && p.author === item.author));
            return (
              <fieldset key={item.id} className="ts-options-fieldset">
                <legend>
                  {item.name} <small>v{item.version} · {t("design.store.by", { author: item.author })}</small>
                </legend>
                {item.description && <p className="ts-options-hint">{item.description}</p>}
                <p className="ts-options-hint">
                  {t("plugins.permissions")}:{" "}
                  {item.permissions.length
                    ? item.permissions.map((x) => t(`plugins.perm.${x}`)).join(", ")
                    : t("plugins.perm.none")}
                </p>
                <div className="ts-design-theme-card-rating">
                  {[1, 2, 3, 4, 5].map((star) => (
                    <button
                      key={star}
                      className="ts-design-theme-card-star"
                      disabled={rated.has(item.id)}
                      onClick={() => void rate(item.id, star)}
                      title={t("design.store.rating.rate", { stars: String(star) })}
                    >
                      {star <= Math.round(item.rating.average) ? "★" : "☆"}
                    </button>
                  ))}
                  <span className="ts-design-theme-card-rating-count">
                    {item.rating.count > 0
                      ? t("design.store.rating.summary", {
                          average: item.rating.average.toFixed(1),
                          count: String(item.rating.count),
                        })
                      : t("design.store.rating.none")}
                  </span>
                </div>
                {installError === item.id && <p className="ts-options-hint ts-plugin-error">{t("plugins.invalid")}</p>}
                {ask?.key === item.id ? (
                  <ConfirmBox ask={ask} onDone={() => setAsk(null)} />
                ) : (
                  <div className="ts-plugin-actions">
                    <button
                      type="button"
                      disabled={have?.version === item.version}
                      onClick={() =>
                        setAsk({
                          key: item.id,
                          lines: installLines(item, false),
                          yes: have ? t("plugins.store.update") : t("design.store.install"),
                          run: () => void install(item),
                        })
                      }
                    >
                      {have?.version === item.version
                        ? t("design.store.installed")
                        : have
                          ? t("plugins.store.update")
                          : t("design.store.install")}
                    </button>
                  </div>
                )}
              </fieldset>
            );
          })}

          <h3>{t("plugins.store.publishTitle")}</h3>
          <p className="ts-options-hint">
            {t("plugins.store.publishHint")}{" "}
            <a href={DOCS_URL} target="_blank" rel="noreferrer">
              {t("plugins.docs")}
            </a>
          </p>
          <label className="ts-options-field">
            {t("plugins.store.publish.file")}
            <input type="file" accept=".js,text/javascript" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
          </label>
          <label className="ts-options-field">
            {t("design.store.publish.adminToken")}
            <input
              type="password"
              value={token}
              onChange={(e) => setToken(e.target.value)}
              placeholder={t("design.store.publish.adminTokenPlaceholder")}
            />
          </label>
          <button className="ts-design-store-publish-submit" onClick={() => void publish()} disabled={!file || busy}>
            {t("plugins.store.publish.submit")}
          </button>
          {result && (
            <p className="ts-options-hint">
              {result === "ok"
                ? t("plugins.store.publish.success")
                : result === "pending"
                  ? t("plugins.store.publish.pending")
                  : result === "duplicate"
                    ? t("plugins.store.publish.duplicate")
                    : result === "invalid"
                      ? t("plugins.invalid")
                      : t("design.store.publish.error")}
            </p>
          )}
        </>
      )}
    </>
  );
}
