// --- Plugin Store endpoint -------------------------------------------------
//
// Same shape as the Design Store (store.ts): open submissions, everything
// starts "pending" until STORE_ADMIN_TOKEN approves it, ratings one per IP.
// A plugin is a single .js file whose metadata sits in a userscript-style
// header (see parsePluginHeader); clients run it in a network-less sandbox
// (web/public/plugin-sandbox.*), so review is about what it does with chat,
// not about what it could reach.
import type { IncomingMessage, ServerResponse } from "node:http";
import { readFile } from "node:fs/promises";
import { createHash, randomUUID } from "node:crypto";
import path from "node:path";
import { clientIp, createRateLimiter, writeFileAtomic } from "./net.js";
import { STORE_DATA_FILE, isAdminRequest, setStoreCors, storeReservedAuthors } from "./store.js";

const PLUGINS_FILE = process.env.STORE_PLUGINS_FILE ?? path.join(path.dirname(STORE_DATA_FILE), "store-plugins.json");
const CODE_MAX_LENGTH = 100_000;
const MAX_PLUGINS = 300;
export const PLUGIN_PERMISSIONS = ["chat.read", "chat.send", "notify", "panel"];

interface StorePlugin {
  id: string;
  name: string;
  version: string;
  author: string;
  description: string;
  permissions: string[];
  code: string;
  ratingSum: number;
  ratingCount: number;
  createdAt: string;
  status: "approved" | "pending";
}

/** Reads the `// ==WebSpeak3Plugin== ... // ==/WebSpeak3Plugin==` block.
 *  Kept in sync by hand with web/src/plugins.tsx's copy. */
export function parsePluginHeader(code: string) {
  const block = /\/\/\s*==WebSpeak3Plugin==([\s\S]*?)\/\/\s*==\/WebSpeak3Plugin==/.exec(code)?.[1];
  if (!block) return null;
  const tags: Record<string, string> = {};
  for (const m of block.matchAll(/^\s*\/\/\s*@(\w+)\s+(.*?)\s*$/gm)) tags[m[1].toLowerCase()] = m[2];
  const permissions = (tags.permissions ?? "").split(/[\s,]+/).filter(Boolean);
  if (!tags.name || permissions.some((p) => !PLUGIN_PERMISSIONS.includes(p))) return null;
  return {
    name: tags.name.slice(0, 60),
    version: (tags.version ?? "1.0").slice(0, 20),
    author: (tags.author ?? "").slice(0, 40) || "Anonymous",
    description: (tags.description ?? "").slice(0, 300),
    permissions: [...new Set(permissions)],
  };
}

let cache: StorePlugin[] | null = null;
async function load(): Promise<StorePlugin[]> {
  if (cache) return cache;
  try {
    cache = JSON.parse(await readFile(PLUGINS_FILE, "utf-8")) as StorePlugin[];
  } catch (err) {
    // Same rule as store.ts: only a missing file means "empty".
    if ((err as NodeJS.ErrnoException).code !== "ENOENT") throw err;
    cache = [];
  }
  return cache;
}
async function save(plugins: StorePlugin[]) {
  cache = plugins;
  await writeFileAtomic(PLUGINS_FILE, JSON.stringify(plugins));
}

const isRateLimited = createRateLimiter(5, 60 * 60 * 1000);
const ratingsSeen = new Set<string>();
const hash = (code: string) => createHash("sha256").update(code.replace(/\s+/g, "")).digest("hex");
const rating = (p: StorePlugin) => ({ average: p.ratingCount ? p.ratingSum / p.ratingCount : 0, count: p.ratingCount });
const summary = (p: StorePlugin) => ({
  id: p.id,
  name: p.name,
  version: p.version,
  author: p.author,
  description: p.description,
  permissions: p.permissions,
  rating: rating(p),
  createdAt: p.createdAt,
});

/** A newly approved version replaces older approved ones (same name and author). */
function withoutOlderVersions(plugins: StorePlugin[], current: StorePlugin): StorePlugin[] {
  const author = current.author.toLowerCase();
  return plugins.filter(
    (p) => p === current || p.status !== "approved" || p.name !== current.name || p.author.toLowerCase() !== author
  );
}

function json(res: ServerResponse, status: number, body: unknown) {
  res.writeHead(status, { "Content-Type": "application/json" });
  res.end(JSON.stringify(body));
}

async function readBody(req: IncomingMessage, max: number): Promise<Record<string, unknown> | number> {
  let raw = "";
  for await (const chunk of req) {
    raw += chunk;
    if (raw.length > max) return 413;
  }
  try {
    const body = JSON.parse(raw || "{}");
    return body && typeof body === "object" ? body : 400;
  } catch {
    return 400;
  }
}

async function submit(req: IncomingMessage, res: ServerResponse) {
  if (isRateLimited(clientIp(req))) return json(res, 429, { error: "rate_limited" });
  const body = await readBody(req, CODE_MAX_LENGTH + 2_000);
  if (typeof body === "number") return json(res, body, { error: body === 413 ? "payload_too_large" : "invalid_json" });
  if (typeof body.website === "string" && body.website.trim()) return json(res, 200, { ok: true }); // honeypot
  const code = typeof body.code === "string" ? body.code : "";
  const meta = code.length <= CODE_MAX_LENGTH ? parsePluginHeader(code) : null;
  if (!meta) return json(res, 400, { error: "invalid_plugin" });
  const isAdmin = isAdminRequest(req);
  if (storeReservedAuthors().has(meta.author.toLowerCase()) && !isAdmin) return json(res, 403, { error: "author_reserved" });
  const plugins = await load();
  const key = hash(code);
  if (plugins.some((p) => hash(p.code) === key)) return json(res, 409, { error: "duplicate" });
  if (plugins.length >= MAX_PLUGINS) return json(res, 507, { error: "store_full" });
  const plugin: StorePlugin = {
    id: randomUUID(),
    ...meta,
    code,
    ratingSum: 0,
    ratingCount: 0,
    createdAt: new Date().toISOString(),
    status: isAdmin ? "approved" : "pending",
  };
  plugins.push(plugin);
  await save(plugin.status === "approved" ? withoutOlderVersions(plugins, plugin) : plugins);
  json(res, 200, { ok: true, id: plugin.id, status: plugin.status });
  if (plugin.status === "pending") console.log(`[store] New plugin awaiting review: "${plugin.name}" (${plugin.id})`);
}

async function rate(req: IncomingMessage, res: ServerResponse, id: string) {
  const seenKey = `${clientIp(req)}:${id}`;
  if (ratingsSeen.has(seenKey)) return json(res, 409, { error: "already_rated" });
  const body = await readBody(req, 200);
  if (typeof body === "number") return json(res, body, { error: "invalid_json" });
  const stars = typeof body.stars === "number" ? Math.round(body.stars) : NaN;
  if (!(stars >= 1 && stars <= 5)) return json(res, 400, { error: "invalid_stars" });
  const plugins = await load();
  const plugin = plugins.find((p) => p.id === id && p.status === "approved");
  if (!plugin) return json(res, 404, { error: "not_found" });
  plugin.ratingSum += stars;
  plugin.ratingCount += 1;
  await save(plugins);
  // ponytail: wholesale reset, same ceiling as store.ts.
  if (ratingsSeen.size > 100_000) ratingsSeen.clear();
  ratingsSeen.add(seenKey);
  json(res, 200, { ok: true, rating: rating(plugin) });
}

async function moderate(req: IncomingMessage, res: ServerResponse, id: string, action: string) {
  if (!isAdminRequest(req)) return json(res, 401, { error: "unauthorized" });
  const plugins = await load();
  const index = plugins.findIndex((p) => p.id === id);
  if (index === -1) return json(res, 404, { error: "not_found" });
  if (action === "approve") {
    plugins[index].status = "approved";
    await save(withoutOlderVersions(plugins, plugins[index]));
  } else {
    plugins.splice(index, 1);
    await save(plugins);
  }
  json(res, 200, { ok: true });
}

/** /api/store/plugins[/...], opt-in via STORE_ENABLED=1 like the Design Store. */
export async function handlePluginStore(req: IncomingMessage, res: ServerResponse, pathname: string) {
  setStoreCors(res);
  if (req.method === "OPTIONS") {
    res.writeHead(204);
    res.end();
    return;
  }
  if (process.env.STORE_ENABLED !== "1") return json(res, 404, { error: "not_found" });
  const [id, sub] = pathname.slice("/api/store/plugins".length).replace(/^\//, "").split("/");
  const plugins = await load();
  if (!id) {
    if (req.method === "GET") {
      const list = plugins.filter((p) => p.status === "approved").sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      return json(res, 200, list.map(summary));
    }
    if (req.method === "POST") return submit(req, res);
  } else if (id === "pending" && !sub && req.method === "GET") {
    if (!isAdminRequest(req)) return json(res, 401, { error: "unauthorized" });
    return json(res, 200, plugins.filter((p) => p.status === "pending").map((p) => ({ ...summary(p), code: p.code })));
  } else if (!sub && req.method === "GET") {
    const plugin = plugins.find((p) => p.id === id && (p.status === "approved" || isAdminRequest(req)));
    return plugin ? json(res, 200, { ...summary(plugin), code: plugin.code }) : json(res, 404, { error: "not_found" });
  } else if (sub === "rate" && req.method === "POST") {
    return rate(req, res, id);
  } else if ((sub === "approve" || sub === "reject") && req.method === "POST") {
    return moderate(req, res, id, sub);
  }
  json(res, 405, { error: "method_not_allowed" });
}
