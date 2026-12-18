import { useSyncExternalStore } from "react";
import "./styles/seasonal.css";

// Seasonal decoration drawn as a frame around the window, on top of every
// theme: a string of small ornaments along all four edges. Purely visual:
// pointer-events are off, so it never blocks a click.
export type SeasonalEvent = "christmas" | "newyear" | "easter" | "halloween";

// Easter Sunday (Gregorian, anonymous algorithm), month is 1-based.
export function easterSunday(year: number): { month: number; day: number } {
  const a = year % 19, b = Math.floor(year / 100), c = year % 100;
  const d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  return { month, day: ((h + l - 7 * m + 114) % 31) + 1 };
}

const EVENTS: SeasonalEvent[] = ["christmas", "newyear", "easter", "halloween"];

export function currentSeasonalEvent(now = new Date()): SeasonalEvent | null {
  // ?season=easter previews an event outside its dates.
  const forced = new URLSearchParams(location.search).get("season");
  if (EVENTS.includes(forced as SeasonalEvent)) return forced as SeasonalEvent;
  const m = now.getMonth() + 1;
  const d = now.getDate();
  if (m === 12 && d <= 26) return "christmas";
  if ((m === 12 && d >= 27) || (m === 1 && d <= 6)) return "newyear";
  if (m === 10 && d >= 24) return "halloween";
  const easter = easterSunday(now.getFullYear());
  const sunday = new Date(now.getFullYear(), easter.month - 1, easter.day);
  const days = Math.round((new Date(now.getFullYear(), m - 1, d).getTime() - sunday.getTime()) / 86400000);
  if (days >= -7 && days <= 1) return "easter"; // Palm Sunday to Easter Monday
  return null;
}

// --- On/off switch, shared between the settings checkbox and the frame ---

const ENABLED_KEY = "webspeak3:seasonal-deco";
const listeners = new Set<() => void>();

function readEnabled(): boolean {
  try {
    return localStorage.getItem(ENABLED_KEY) !== "off";
  } catch {
    return true;
  }
}

export function useSeasonalEnabled(): [boolean, (on: boolean) => void] {
  const enabled = useSyncExternalStore((cb) => {
    listeners.add(cb);
    return () => listeners.delete(cb);
  }, readEnabled);
  const set = (on: boolean) => {
    try {
      localStorage.setItem(ENABLED_KEY, on ? "on" : "off");
    } catch {
      /* private mode: the switch just won't survive a reload */
    }
    listeners.forEach((cb) => cb());
  };
  return [enabled, set];
}

// --- Drawing ---
//
// Drawn in the same units, strokes and palette as the hand-drawn corner pieces
// (220×220 viewBox), so the garland continues straight out of each corner.
// One tile is W×D units; CSS scales it by corner-size / 220.
//
// - top: garland + lights + ornaments hanging on threads
// - left/right: garland + lights only (rotated into place)
// - bottom: garland + lights mirrored to the window edge, kept low over the footer
// Lights (and a few glowing motifs) go into two extra layers that blink in turn.

const W = 240; // tile width: 4 lights + 4 ornaments
const D = 36; // tile depth

interface Part {
  svg: string;
  lit?: boolean;
}
type Motif = (x: number) => Part;

interface Season {
  line: string; // corner hairline colour + opacity
  defs: string;
  base: string; // garland along the edge, y ≈ 4–14
  light?: (x: number, y: number) => string;
  hang: Motif[]; // top edge, 4 per tile
}

const f = (n: number) => n.toFixed(1);
const thread = (x: number, y2: number, color: string) =>
  `<line x1="${x}" y1="7" x2="${x}" y2="${y2}" stroke="${color}" stroke-width="0.6" opacity="0.8"/>`;
/** Light string sagging between the ornaments, low points at 30 + 60i. */
const sag = (color: string, width = 0.7, opacity = 0.65) => {
  let d = "M0,10";
  for (let x = 0; x < W; x += 60) d += ` Q${x + 30},18 ${x + 60},10`;
  return `<path d="${d}" stroke="${color}" stroke-width="${width}" opacity="${opacity}"/>`;
};
const glowDef = (id: string, color: string, a = 0.7) =>
  `<radialGradient id="${id}" cx="50%" cy="50%" r="50%"><stop offset="0%" stop-color="${color}" stop-opacity="${a}"/><stop offset="55%" stop-color="${color}" stop-opacity="${a * 0.3}"/><stop offset="100%" stop-color="${color}" stop-opacity="0"/></radialGradient>`;
const ballDef = (id: string, hi: string, mid: string, lo: string) =>
  `<radialGradient id="${id}" cx="35%" cy="30%" r="70%"><stop offset="0%" stop-color="${hi}"/><stop offset="55%" stop-color="${mid}"/><stop offset="100%" stop-color="${lo}"/></radialGradient>`;

// ---- Christmas: fir garland, warm lights, baubles ----

function firGarland(): string {
  let needlesA = "";
  let needlesB = "";
  let frost = "";
  for (let x = 6, i = 0; x < W; x += 12, i++) {
    const up = i % 2 === 0;
    needlesA += `M${x},6L${x + 5},${up ? 1.6 : 10.4} `;
    needlesB += `M${x},6L${x + 5.4},${up ? 10 : 2.2} `;
    if (i % 3 === 0) frost += `M${x + 3.6},${up ? 2.8 : 8.9}L${x + 5},${up ? 1.6 : 10} `;
  }
  return (
    `<path d="M0,6 L${W},6" stroke="#3e3127" stroke-width="1.4" stroke-linecap="round"/>` +
    `<path d="${needlesA}" stroke="#245c48" stroke-width="1.35" stroke-linecap="round"/>` +
    `<path d="${needlesB}" stroke="#397e64" stroke-width="1.35" stroke-linecap="round"/>` +
    `<path d="${frost}" stroke="#dcece5" stroke-width="0.9" stroke-linecap="round" opacity="0.65"/>` +
    sag("#c8a85a")
  );
}

const warmLight = (x: number, y: number) =>
  `<circle cx="${x}" cy="${y}" r="6" fill="url(#glow)"/><circle cx="${x}" cy="${y}" r="1.9" fill="#fff0b5"/><circle cx="${x}" cy="${y}" r="1" fill="#fff"/>`;

const bauble =
  (grad: string, y = 24): Motif =>
  (x) => ({
    svg:
      thread(x, y - 7, "#c8a85a") +
      `<rect x="${x - 2}" y="${y - 7.6}" width="4" height="2.6" rx="0.6" fill="url(#gold)" stroke="#7d5c18" stroke-width="0.4"/>` +
      `<circle cx="${x}" cy="${y}" r="5.6" fill="url(#${grad})" stroke="#00000033" stroke-width="0.4"/>` +
      `<ellipse cx="${x - 1.8}" cy="${y - 2}" rx="1.4" ry="0.9" fill="#fff" opacity="0.55"/>`,
  });

function firTree(x: number, top: number, h: number): string {
  // three layered tiers, same greens as the corner clusters
  const tier = (y: number, wHalf: number, th: number) =>
    `<path d="M${f(x)},${f(y)} L${f(x + wHalf)},${f(y + th)} Q${f(x)},${f(y + th - 1.6)} ${f(x - wHalf)},${f(y + th)} Z" fill="url(#fir)" stroke="#164730" stroke-width="0.5"/>`;
  const s = h / 22;
  return (
    tier(top + 2 * s, 5 * s, 7 * s) +
    tier(top + 6 * s, 7 * s, 8 * s) +
    tier(top + 11 * s, 9 * s, 9 * s) +
    `<rect x="${f(x - 1.3 * s)}" y="${f(top + 20 * s)}" width="${f(2.6 * s)}" height="${f(2 * s)}" fill="#3e3127"/>` +
    `<polygon points="${[0, 1, 2, 3, 4, 5, 6, 7, 8, 9]
      .map((i) => {
        const r = (i % 2 ? 0.9 : 2.2) * s;
        const a = (Math.PI / 5) * i - Math.PI / 2;
        return `${f(x + r * Math.cos(a))},${f(top + 2 * s + r * Math.sin(a))}`;
      })
      .join(" ")}" fill="#faea9e" stroke="#cfa03a" stroke-width="0.4"/>` +
    `<circle cx="${f(x - 2.4 * s)}" cy="${f(top + 12 * s)}" r="${f(0.8 * s)}" fill="#fff0b5"/>` +
    `<circle cx="${f(x + 2.8 * s)}" cy="${f(top + 16.5 * s)}" r="${f(0.8 * s)}" fill="#fff0b5"/>` +
    `<circle cx="${f(x + 1.4 * s)}" cy="${f(top + 9 * s)}" r="${f(0.7 * s)}" fill="url(#red)"/>` +
    `<circle cx="${f(x - 4.2 * s)}" cy="${f(top + 18.6 * s)}" r="${f(0.8 * s)}" fill="url(#gold)"/>`
  );
}

function santaHat(x: number, y: number, s: number): string {
  return (
    `<path d="M${f(x - 7 * s)},${f(y + 9 * s)} Q${f(x - 5 * s)},${f(y - 1 * s)} ${f(x + 1 * s)},${f(y - 1.5 * s)} Q${f(x + 7 * s)},${f(y - 1 * s)} ${f(x + 7.5 * s)},${f(y + 4.5 * s)} L${f(x + 5.5 * s)},${f(y + 9 * s)} Z" fill="url(#red)" stroke="#6e1118" stroke-width="0.5"/>` +
    `<rect x="${f(x - 8 * s)}" y="${f(y + 8 * s)}" width="${f(15 * s)}" height="${f(3.8 * s)}" rx="${f(1.9 * s)}" fill="#f4f1ea" stroke="#cfc8b8" stroke-width="0.5"/>` +
    `<circle cx="${f(x + 7.5 * s)}" cy="${f(y + 4.5 * s)}" r="${f(2.2 * s)}" fill="#f4f1ea" stroke="#cfc8b8" stroke-width="0.5"/>`
  );
}

// ---- Easter: vine with leaves and blossoms, painted eggs, bunnies ----

const leafPair = (x: number, y: number, r: number, s = 0.8) =>
  `<g transform="translate(${x},${y}) rotate(${r}) scale(${s})"><path d="M0,0 C4,-5 10,-5 13,-1 C9,3 4,3 0,0 Z" fill="#86ac7c" stroke="#5c7e54" stroke-width="0.5"/><path d="M0,0 C3,5 9,6 13,2 C9,-2 4,-2 0,0 Z" fill="#9bc090" stroke="#5c7e54" stroke-width="0.5"/></g>`;
const blossom = (x: number, y: number, color: string, r = 1.8) =>
  [0, 72, 144, 216, 288]
    .map((a) => {
      const rad = ((a - 90) * Math.PI) / 180;
      return `<ellipse cx="${f(x + r * 1.1 * Math.cos(rad))}" cy="${f(y + r * 1.1 * Math.sin(rad))}" rx="${f(r)}" ry="${f(r * 1.45)}" transform="rotate(${a} ${f(x + r * 1.1 * Math.cos(rad))} ${f(y + r * 1.1 * Math.sin(rad))})" fill="${color}"/>`;
    })
    .join("") + `<circle cx="${x}" cy="${y}" r="${f(r * 0.6)}" fill="#f7d97e"/>`;

function vine(): string {
  let d = "M0,9";
  let deco = "";
  for (let x = 0; x < W; x += 60) {
    d += ` C${x + 15},4 ${x + 45},14 ${x + 60},9`;
    deco += leafPair(x + 16, 6.5, -20, 0.65);
    if (x % 120 === 0) deco += blossom(x + 32, 9.5, "#f2b2c2", 1.5);
  }
  return `<path d="${d}" stroke="#6f9468" stroke-width="1" stroke-linecap="round"/>` + deco;
}

function egg(x: number, y: number, s: number, fill: string, band: string): string {
  const p = (px: number, py: number) => `${f(x + px * s)},${f(y + py * s)}`;
  return (
    `<path d="M${p(0, -9)} C${p(5.8, -9)} ${p(6.8, -1.8)} ${p(6.8, 2.2)} C${p(6.8, 7.6)} ${p(3.7, 9)} ${p(0, 9)} C${p(-3.7, 9)} ${p(-6.8, 7.6)} ${p(-6.8, 2.2)} C${p(-6.8, -1.8)} ${p(-5.8, -9)} ${p(0, -9)} Z" fill="${fill}" stroke="#b3ae9c" stroke-width="0.5"/>` +
    `<polyline points="${p(-6.6, 0)} ${p(-4.4, -2)} ${p(-2.2, 0)} ${p(0, -2)} ${p(2.2, 0)} ${p(4.4, -2)} ${p(6.6, 0)}" stroke="${band}" stroke-width="${f(1.1 * s)}" stroke-linejoin="round"/>` +
    `<circle cx="${f(x - 2.4 * s)}" cy="${f(y + 4.4 * s)}" r="${f(0.8 * s)}" fill="#f7f8f6"/><circle cx="${f(x + 2.4 * s)}" cy="${f(y + 4.4 * s)}" r="${f(0.8 * s)}" fill="#f7f8f6"/>` +
    `<ellipse cx="${f(x - 2.6 * s)}" cy="${f(y - 4.6 * s)}" rx="${f(1.2 * s)}" ry="${f(2 * s)}" fill="#fff" opacity="0.5"/>`
  );
}

// ---- Halloween: slate vine, autumn leaves, little orange lanterns ----

const autumnLeaf = (x: number, y: number, r: number, color: string, s = 0.55) =>
  `<g transform="translate(${x},${y}) rotate(${r}) scale(${s})"><path d="M0,-9 L2,-4 L6,-6 L4,-1 L9,1 L4,3 L5,7 L0,4 L-5,7 L-4,3 L-9,1 L-4,-1 L-6,-6 L-2,-4 Z" fill="${color}" stroke="#5e2412" stroke-width="0.45" stroke-opacity="0.5"/></g>`;

function slateVine(): string {
  let d = "M0,6";
  let d2 = "M0,9";
  let leaves = "";
  for (let x = 0; x < W; x += 60) {
    d += ` C${x + 20},2 ${x + 40},11 ${x + 60},6`;
    d2 += ` C${x + 20},12 ${x + 40},4 ${x + 60},9`;
    leaves += autumnLeaf(x + 22, 6, 24, x % 120 ? "#cf7f2b" : "#b84a24") + autumnLeaf(x + 48, 9, -38, "#b84a24", 0.45);
  }
  return (
    `<path d="${d}" stroke="#7c7194" stroke-width="1" opacity="0.72"/>` +
    `<path d="${d2}" stroke="#958db0" stroke-width="0.6" opacity="0.55"/>` +
    leaves +
    sag("#958db0", 0.6, 0.6)
  );
}

const lantern = (x: number, y: number) =>
  `<circle cx="${x}" cy="${y}" r="6" fill="url(#glow)"/><circle cx="${x}" cy="${y}" r="1.7" fill="#ffaa38"/><circle cx="${x}" cy="${y}" r="0.8" fill="#fff3d6"/>`;

function pumpkin(x: number, y: number, s: number): string {
  const e = (dx: number, rx: number) =>
    `<ellipse cx="${f(x + dx * s)}" cy="${f(y)}" rx="${f(rx * s)}" ry="${f(5.6 * s)}" fill="url(#pumpkin)" stroke="#8a3a14" stroke-width="0.5"/>`;
  return (
    `<path d="M${f(x)},${f(y - 5 * s)} q${f(0.4 * s)},${f(-2.6 * s)} ${f(2.2 * s)},${f(-3 * s)}" stroke="#4a5a2a" stroke-width="${f(1.5 * s)}" stroke-linecap="round"/>` +
    e(-3.6, 4.2) +
    e(3.6, 4.2) +
    e(0, 4.6) +
    `<path d="M${f(x - 3.6 * s)},${f(y - 1 * s)} l${f(1.5 * s)},${f(-2.2 * s)} l${f(1.5 * s)},${f(2.2 * s)} z M${f(x + 0.6 * s)},${f(y - 1 * s)} l${f(1.5 * s)},${f(-2.2 * s)} l${f(1.5 * s)},${f(2.2 * s)} z" fill="#5e2412"/>` +
    `<path d="M${f(x - 3.8 * s)},${f(y + 1.4 * s)} q${f(3.8 * s)},${f(3.4 * s)} ${f(7.6 * s)},0 q${f(-3.8 * s)},${f(1.4 * s)} ${f(-7.6 * s)},0 z" fill="#5e2412"/>`
  );
}

function ghost(x: number, y: number, s: number): string {
  const p = (px: number, py: number) => `${f(x + px * s)},${f(y + py * s)}`;
  return (
    `<path d="M${p(-5.5, 8)} L${p(-5.5, 0)} C${p(-5.5, -7.5)} ${p(5.5, -7.5)} ${p(5.5, 0)} L${p(5.5, 8)} L${p(3.7, 6.4)} L${p(1.8, 8)} L${p(0, 6.4)} L${p(-1.8, 8)} L${p(-3.7, 6.4)} Z" fill="url(#ghost)" stroke="#a69ec0" stroke-width="0.5"/>` +
    `<ellipse cx="${f(x - 2 * s)}" cy="${f(y - 0.5 * s)}" rx="${f(0.9 * s)}" ry="${f(1.3 * s)}" fill="#3a324a"/><ellipse cx="${f(x + 2 * s)}" cy="${f(y - 0.5 * s)}" rx="${f(0.9 * s)}" ry="${f(1.3 * s)}" fill="#3a324a"/>` +
    `<ellipse cx="${x}" cy="${f(y + 2.6 * s)}" rx="${f(1 * s)}" ry="${f(1.2 * s)}" fill="#3a324a" opacity="0.85"/>`
  );
}

function spider(x: number, y: number): string {
  const legs = "M-3,-2 L-8,-6 L-10,-3 M-3,0 L-9,-1 L-11,3 M-3,2 L-8,4 L-9,8 M-2,3 L-5,7 L-5,11";
  return (
    `<line x1="${x}" y1="7" x2="${x}" y2="${y - 3}" stroke="#9a93b3" stroke-width="0.6" opacity="0.75"/>` +
    `<g transform="translate(${x},${y}) scale(0.62)"><path d="${legs}" stroke="#b3abc9" stroke-width="1"/><path d="${legs}" transform="scale(-1,1)" stroke="#b3abc9" stroke-width="1"/><ellipse cx="0" cy="0" rx="3.4" ry="4" fill="#3a324a" stroke="#b3abc9" stroke-width="0.8"/><circle cx="0" cy="-4.6" r="2" fill="#3a324a" stroke="#b3abc9" stroke-width="0.8"/></g>`
  );
}

function bat(x: number, y: number, s: number): string {
  return `<g transform="translate(${x},${y}) scale(${s})"><path d="M0,0 q-3,-2.5 -10,-0.5 q2.2,1.6 1.2,4.2 q2,-1 3.2,0.9 q1.8,-1.9 5.6,1.4 q3.8,-3.3 5.6,-1.4 q1.2,-1.9 3.2,-0.9 q-1,-2.6 1.2,-4.2 q-7,-2 -10,0.5 z" fill="#6c6282" stroke="#3a324a" stroke-width="0.6"/><circle cx="-1.1" cy="1.4" r="0.55" fill="#ffaa38"/><circle cx="1.1" cy="1.4" r="0.55" fill="#ffaa38"/></g>`;
}

// ---- New Year: art-deco gold, silver streamers, line fireworks ----

function decoLine(): string {
  let dots = "";
  let diamonds = "";
  for (let x = 5; x < W; x += 10) dots += `<circle cx="${x}" cy="8.5" r="0.7" fill="#f3dfa6" opacity="0.75"/>`;
  for (let x = 0; x <= W; x += 60)
    diamonds += `<rect x="${x - 2.5}" y="6" width="5" height="5" transform="rotate(45 ${x} 8.5)" stroke="#d4b060" stroke-width="0.9" fill="#1e1f2200"/><circle cx="${x}" cy="8.5" r="1" fill="#f3dfa6"/>`;
  return dots + diamonds + sag("#d4b060", 0.6, 0.6);
}

const sparkle = (x: number, y: number, color: string, r = 4.4) =>
  `<polygon points="${f(x)},${f(y - r)} ${f(x + r * 0.32)},${f(y - r * 0.32)} ${f(x + r)},${f(y)} ${f(x + r * 0.32)},${f(y + r * 0.32)} ${f(x)},${f(y + r)} ${f(x - r * 0.32)},${f(y + r * 0.32)} ${f(x - r)},${f(y)} ${f(x - r * 0.32)},${f(y - r * 0.32)}" fill="${color}" opacity="0.95"/>`;

function burst(x: number, y: number, r: number, color: string): string {
  let s = "";
  for (let i = 0; i < 12; i++) {
    const a = (Math.PI / 6) * i;
    const r0 = i % 2 ? r * 0.35 : r * 0.2;
    const r1 = i % 2 ? r * 0.7 : r;
    s += `<line x1="${f(x + r0 * Math.cos(a))}" y1="${f(y + r0 * Math.sin(a))}" x2="${f(x + r1 * Math.cos(a))}" y2="${f(y + r1 * Math.sin(a))}"/>`;
  }
  return `<g stroke="${color}" stroke-width="0.9" stroke-linecap="round">${s}</g><circle cx="${x}" cy="${y}" r="1.1" fill="#f3dfa6"/>`;
}

function flute(x: number, top: number, s: number): string {
  const p = (px: number, py: number) => `${f(x + px * s)},${f(top + py * s)}`;
  return (
    `<path d="M${p(-3.2, 0)} L${p(3.2, 0)} L${p(2.2, 9)} Q${p(0, 11)} ${p(-2.2, 9)} Z" fill="#f3dfa6" fill-opacity="0.45" stroke="#d4b060" stroke-width="0.8"/>` +
    `<path d="M${p(-2.9, 2.5)} L${p(2.9, 2.5)}" stroke="#d4b060" stroke-width="0.5" opacity="0.7"/>` +
    `<line x1="${f(x)}" y1="${f(top + 10.6 * s)}" x2="${f(x)}" y2="${f(top + 16 * s)}" stroke="#aec0cf" stroke-width="0.9"/>` +
    `<line x1="${f(x - 3 * s)}" y1="${f(top + 16.4 * s)}" x2="${f(x + 3 * s)}" y2="${f(top + 16.4 * s)}" stroke="#aec0cf" stroke-width="1" stroke-linecap="round"/>` +
    `<circle cx="${f(x - 0.8 * s)}" cy="${f(top + 5 * s)}" r="${f(0.5 * s)}" fill="#fff"/><circle cx="${f(x + 0.9 * s)}" cy="${f(top + 6.8 * s)}" r="${f(0.45 * s)}" fill="#fff"/>`
  );
}

const streamer = (x: number, y: number, grad: string) =>
  `<path d="M${x},${y} c-4,4 4,7 0,11 c-4,4 4,7 0,11" stroke="url(#${grad})" stroke-width="2.2" stroke-linecap="round"/>`;

// ---- Seasons ----

const SEASONS: Record<SeasonalEvent, Season> = {
  christmas: {
    line: `stroke="#3a8064" stroke-opacity="0.82"`,
    defs:
      ballDef("red", "#f26b73", "#bd2430", "#6e1118") +
      ballDef("gold", "#faea9e", "#cfa03a", "#7d5c18") +
      `<linearGradient id="fir" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#46906a"/><stop offset="100%" stop-color="#1f6142"/></linearGradient>` +
      glowDef("glow", "#ffcf66", 0.72),
    base: firGarland(),
    light: warmLight,
    hang: [
      bauble("red"),
      (x) => ({ svg: thread(x, 12, "#c8a85a") + firTree(x, 10.5, 21) }),
      bauble("gold"),
      (x) => ({ svg: thread(x, 15, "#c8a85a") + santaHat(x, 16, 0.85) }),
    ],
  },
  newyear: {
    line: `stroke="#d4b060" stroke-opacity="0.9"`,
    defs:
      `<linearGradient id="gold" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#f7e4a8"/><stop offset="50%" stop-color="#d4b060"/><stop offset="100%" stop-color="#9e7b30"/></linearGradient>` +
      `<linearGradient id="silver" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#eaf1f7"/><stop offset="50%" stop-color="#aec0cf"/><stop offset="100%" stop-color="#768b9c"/></linearGradient>` +
      glowDef("glow", "#f3dfa6", 0.6) +
      glowDef("glowc", "#7accd9", 0.5),
    base: decoLine(),
    light: (x, y) =>
      `<circle cx="${x}" cy="${y}" r="6" fill="url(#${x % 120 === 30 ? "glow" : "glowc"})"/>` + sparkle(x, y, x % 120 === 30 ? "#f3dfa6" : "#7accd9", 3.6),
    hang: [
      (x) => ({ svg: thread(x, 15, "#d4b060") + burst(x, 23, 9, "#e3c57b"), lit: true }),
      (x) => ({ svg: thread(x, 9, "#aec0cf") + streamer(x, 9, "silver") }),
      (x) => ({ svg: thread(x, 15, "#d4b060") + burst(x, 23, 8, "#7accd9"), lit: true }),
      (x) => ({ svg: thread(x, 12, "#d4b060") + flute(x, 12, 1.15) }),
    ],
  },
  easter: {
    line: `stroke="#7da376" stroke-opacity="0.85"`,
    defs: "",
    base: vine(),
    hang: [
      (x) => ({ svg: thread(x, 15, "#6f9468") + egg(x, 23, 0.85, "#f2b2c2", "#f7f8f6") }),
      (x) => ({ svg: blossom(x, 15, "#f2b2c2", 2.6) + leafPair(x + 2, 17, 40, 0.7) }),
      (x) => ({ svg: thread(x, 15, "#6f9468") + egg(x, 23, 0.85, "#f7d97e", "#e8b84b") }),
      (x) => ({ svg: thread(x, 15, "#6f9468") + egg(x, 23, 0.85, "#c9b8e8", "#f7f8f6") }),
    ],
  },
  halloween: {
    line: `stroke="#6c6282" stroke-opacity="0.88"`,
    defs:
      ballDef("pumpkin", "#ffc06a", "#ff8c1a", "#b8551a") +
      `<radialGradient id="ghost" cx="45%" cy="30%" r="75%"><stop offset="0%" stop-color="#fafcff"/><stop offset="70%" stop-color="#e3ebfa"/><stop offset="100%" stop-color="#ccd8f0"/></radialGradient>` +
      glowDef("glow", "#ffaa38", 0.6),
    base: slateVine(),
    light: lantern,
    hang: [
      (x) => ({ svg: thread(x, 15, "#9a93b3") + pumpkin(x, 22, 1) }),
      (x) => ({ svg: spider(x, 25) }),
      (x) => ({ svg: thread(x, 15, "#9a93b3") + ghost(x, 22, 0.95) }),
      (x) => ({ svg: thread(x, 14, "#9a93b3") + bat(x, 15, 0.85) }),
    ],
  },
};

type Edge = "top" | "side" | "bottom";
const svgUrl = (svg: string) => `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;

function edgeStyle(sz: Season, edge: Edge): React.CSSProperties {
  // garland + lights; the bottom edge gets it mirrored onto the window edge
  let garland = `<line x1="0" y1="4" x2="${W}" y2="4" ${sz.line} stroke-width="1.5"/>` + sz.base;
  const lit = ["", ""];
  if (sz.light) for (let i = 0; i < 4; i++) lit[i % 2] += sz.light(30 + 60 * i, 14);
  if (edge === "bottom") {
    const flip = (s: string) => (s ? `<g transform="translate(0 ${D}) scale(1 -1)">${s}</g>` : "");
    garland = flip(garland);
    lit[0] = flip(lit[0]);
    lit[1] = flip(lit[1]);
  }
  let body = garland;
  const motifs = edge === "top" ? sz.hang : [];
  let n = 0;
  motifs.forEach((m, i) => {
    // the first motif sits on the tile seam: draw it on both ends
    const parts = i === 0 ? [m(0), m(W)] : [m(60 * i)];
    const svg = parts.map((p) => p.svg).join("");
    if (parts[0].lit) lit[n++ % 2] += svg;
    else body += svg;
  });
  const doc = (inner: string) =>
    inner
      ? svgUrl(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${D}" viewBox="0 0 ${W} ${D}" fill="none"><defs>${sz.defs}</defs>${inner}</svg>`)
      : "none";
  return {
    "--season-tile": doc(body),
    "--season-glow-a": doc(lit[0]),
    "--season-glow-b": doc(lit[1]),
  } as React.CSSProperties;
}

// Hand-drawn corner pieces (220×220 viewBox), one set per event.
const CORNERS = import.meta.glob<string>("./assets/seasonal/*/corner-*.svg", { eager: true, query: "?url", import: "default" });
const corner = (event: SeasonalEvent, pos: string) => CORNERS[`./assets/seasonal/${event}/corner-${pos}.svg`];

export function SeasonalFrame({ event }: { event: SeasonalEvent | null }) {
  if (!event) return null;
  const sz = SEASONS[event];
  return (
    <div className={`ts-season-frame ts-season-${event}`} aria-hidden="true">
      {(["top", "right", "bottom", "left"] as const).map((edge) => (
        <div key={edge} className={`ts-season-edge ts-season-${edge}`} style={edgeStyle(sz, edge === "left" || edge === "right" ? "side" : edge)}>
          <div className="ts-season-lights" />
          <div className="ts-season-glow ts-season-glow-a" />
          <div className="ts-season-glow ts-season-glow-b" />
        </div>
      ))}
      {(["tl", "tr", "bl", "br"] as const).map((pos) => (
        <img key={pos} className={`ts-season-corner ts-season-corner-${pos}`} src={corner(event, pos)} alt="" draggable={false} />
      ))}
    </div>
  );
}

/** Checkbox for the design settings; only shown while an event is running. */
export function SeasonalToggle({ label }: { label: string }) {
  const [enabled, setEnabled] = useSeasonalEnabled();
  if (!currentSeasonalEvent()) return null;
  return (
    <label className="ts-options-checkbox">
      <input type="checkbox" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} />
      {label}
    </label>
  );
}
