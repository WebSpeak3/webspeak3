// Bridge between the client (parent, over a MessagePort) and the plugin's
// Worker. Panel HTML from the plugin is rendered here after sanitizing; it
// can't run scripts (CSP) and only talks back through data-action / name
// attributes, so a panel can't navigate this frame anywhere either.
"use strict";

// The ws3 API as the plugin sees it. Runs at the top of the Worker, before the
// plugin's own code, with the initial state already baked in.
const PREAMBLE = (init) => `"use strict";
const ws3 = (() => {
  const init = ${JSON.stringify(init)};
  const handlers = {};
  let data = init.storage;
  const send = (m) => postMessage(m);
  const api = {
    self: Object.assign({}, init.self),
    permissions: init.permissions.slice(),
    on(name, fn) { (handlers[name] = handlers[name] || []).push(fn); },
    sendChat(target, message) { send({ type: "sendChat", target, message: String(message) }); },
    notify(text) { send({ type: "notify", text: String(text) }); },
    panel(html) { send({ type: "panel", html: String(html) }); },
    // Shows (true), hides (false) or toggles (no argument) the panel window.
    showPanel(open) { send({ type: "showPanel", open: open === undefined ? null : !!open }); },
    // A button in the main toolbar; clicks arrive as ws3.on("button"). null removes it.
    button(opts) { send({ type: "button", button: opts ? { icon: String(opts.icon || "🧩"), title: String(opts.title || "") } : null }); },
    storage: {
      get(key) { return data[key]; },
      set(key, value) { data[key] = value; send({ type: "storage", data }); },
    },
  };
  self.onmessage = (e) => {
    const m = e.data;
    if (m.type === "self") Object.assign(api.self, m.self);
    if (m.type !== "event" && m.type !== "self") return;
    const name = m.type === "self" ? "self" : m.name;
    for (const fn of handlers[name] || []) {
      try { fn(m.type === "self" ? api.self : m.data); } catch (err) { console.error(err); }
    }
  };
  return Object.freeze(api);
})();
`;

const ALLOWED_TAGS = new Set("DIV SPAN P B I U S EM STRONG SMALL BR HR UL OL LI H1 H2 H3 H4 TABLE THEAD TBODY TR TD TH BUTTON INPUT TEXTAREA SELECT OPTION LABEL IMG PRE CODE".split(" "));
const ALLOWED_ATTRS = new Set(["class", "style", "title", "name", "value", "placeholder", "type", "checked", "disabled", "rows", "cols", "src", "alt", "width", "height", "colspan", "rowspan", "selected", "data-action", "data-value"]);

function sanitize(html) {
  const doc = new DOMParser().parseFromString(`<body>${html}`, "text/html");
  const walk = (node) => {
    for (const child of [...node.children]) {
      if (!ALLOWED_TAGS.has(child.tagName)) { child.remove(); continue; }
      for (const attr of [...child.attributes]) {
        const ok = ALLOWED_ATTRS.has(attr.name) && !(attr.name === "src" && !/^data:image\//i.test(attr.value));
        if (!ok) child.removeAttribute(attr.name);
      }
      walk(child);
    }
  };
  walk(doc.body);
  return doc.body.innerHTML;
}

let port = null;
let worker = null;
let canPanel = false;

function toWorker(msg) {
  worker?.postMessage(msg);
}

function onWorker(msg) {
  if (!msg || typeof msg !== "object") return;
  if (msg.type === "panel") {
    if (!canPanel) return;
    document.body.innerHTML = sanitize(msg.html);
  }
  port.postMessage(msg);
}

addEventListener("message", (e) => {
  if (port || e.source !== parent || e.data?.type !== "ws3-init" || !e.ports[0]) return;
  port = e.ports[0];
  const { code, storage, self: me, permissions, theme } = e.data;
  canPanel = permissions.includes("panel");
  if (theme) {
    document.body.style.setProperty("--bg", theme.bg);
    document.body.style.setProperty("--fg", theme.fg);
  }
  port.onmessage = (m) => toWorker(m.data);
  const source = PREAMBLE({ storage: storage || {}, self: me, permissions }) + "\n;(() => {\n" + code + "\n})();\n";
  worker = new Worker(URL.createObjectURL(new Blob([source], { type: "text/javascript" })));
  worker.onmessage = (m) => onWorker(m.data);
  worker.onerror = (err) => port.postMessage({ type: "error", message: String(err.message || "error") });
});

// Panel interaction, delivered to ws3.on("panel"): { type: "click", name:
// data-action, value: data-value } for clicks, { type: "input"|"change",
// name, value } for named form fields.
const toPanel = (type, name, value) => toWorker({ type: "event", name: "panel", data: { type, name, value } });
document.addEventListener("click", (e) => {
  const el = e.target.closest("[data-action]");
  if (el) toPanel("click", el.dataset.action, el.dataset.value ?? null);
});
for (const type of ["input", "change"]) {
  document.addEventListener(type, (e) => {
    const el = e.target;
    if (el.name) toPanel(type, el.name, el.type === "checkbox" ? el.checked : el.value);
  });
}
