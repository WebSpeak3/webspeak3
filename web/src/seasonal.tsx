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
// Every edge is a repeating SVG tile, 24px deep at full size:
// - top: all ornaments hang from a sagging cord,
// - left/right: only the small ones (a tree on its side looks wrong),
// - bottom: only the big motifs, standing upright on snow/grass.

const SEG = 44; // distance between two ornaments
const DEPTH = 24; // frame depth at full size

/** An ornament drawn at centre x; `hang` adds the little hook to the cord. */
interface Slot {
  draw: (x: number, hang: boolean) => string;
  glow?: string; // colour of the twinkle, if it lights up
  big?: boolean; // a motif: top and bottom edge only
}

interface Garland {
  cord: string;
  ground?: string; // band along the bottom edge (snow, grass)
  slots: Slot[];
}

const hook = (x: number, to: number, color = "#6b6b6b") =>
  `<line x1="${x}" y1="5" x2="${x}" y2="${to}" stroke="${color}" stroke-width="0.9"/>`;

const bulb = (color: string): Slot => ({
  glow: color,
  draw: (x) =>
    `<rect x="${x - 2}" y="6" width="4" height="3.5" rx="1" fill="#4b4b4b"/>` +
    `<ellipse cx="${x}" cy="14" rx="3.8" ry="5" fill="${color}"/>` +
    `<ellipse cx="${x - 1.2}" cy="12.3" rx="1.1" ry="1.8" fill="#fff" opacity="0.55"/>`,
});

const star = (color: string, r = 5.5): Slot => ({
  glow: color,
  draw: (x, hang) => {
    const pts: string[] = [];
    for (let i = 0; i < 10; i++) {
      const rr = i % 2 ? r * 0.42 : r;
      const a = (Math.PI / 5) * i - Math.PI / 2;
      pts.push(`${(x + rr * Math.cos(a)).toFixed(2)},${(14 + rr * Math.sin(a)).toFixed(2)}`);
    }
    return (hang ? hook(x, 9, color) : "") + `<polygon points="${pts.join(" ")}" fill="${color}" stroke="#0003" stroke-width="0.5"/>`;
  },
});

const egg = (color: string): Slot => ({
  draw: (x, hang) =>
    (hang ? hook(x, 9, "#a07850") : "") +
    `<ellipse cx="${x}" cy="15" rx="4" ry="5.4" fill="${color}" stroke="#00000040" stroke-width="0.6"/>` +
    `<polyline points="${x - 3.9},15 ${x - 2},13.4 ${x},15 ${x + 2},13.4 ${x + 3.9},15" fill="none" stroke="#fff" stroke-width="1.1" opacity="0.9"/>` +
    `<circle cx="${x - 1.5}" cy="18" r="0.8" fill="#fff" opacity="0.8"/><circle cx="${x + 1.5}" cy="18" r="0.8" fill="#fff" opacity="0.8"/>`,
});

const tree: Slot = {
  big: true,
  draw: (x, hang) =>
    (hang ? hook(x, 6) : "") +
    `<polygon points="${x},5.5 ${x - 5},11 ${x - 2.5},11 ${x - 7.5},17 ${x - 3.5},17 ${x - 9},22 ${x + 9},22 ${x + 3.5},17 ${x + 7.5},17 ${x + 2.5},11 ${x + 5},11" fill="#1f8a3b" stroke="#0f5a25" stroke-width="0.6"/>` +
    `<rect x="${x - 1.6}" y="22" width="3.2" height="2" fill="#7a4a22"/>` +
    `<circle cx="${x}" cy="5.5" r="1.8" fill="#ffd23f"/>` +
    `<circle cx="${x - 2.5}" cy="14.5" r="1.1" fill="#ff4040"/><circle cx="${x + 3}" cy="19" r="1.1" fill="#ffd23f"/>` +
    `<circle cx="${x + 1.5}" cy="12" r="1" fill="#4aa8ff"/><circle cx="${x - 4}" cy="20" r="1" fill="#fff"/>`,
};

const santaHat: Slot = {
  big: true,
  draw: (x, hang) =>
    (hang ? hook(x - 1, 8) : "") +
    `<path d="M${x - 8} 19 Q${x - 5} 8 ${x + 2} 7.5 Q${x + 8} 8 ${x + 8.5} 14.5 L${x + 6.5} 19 Z" fill="#d62828" stroke="#8f1717" stroke-width="0.6"/>` +
    `<rect x="${x - 9}" y="18" width="17" height="4.5" rx="2.2" fill="#f7f7f7" stroke="#0002" stroke-width="0.5"/>` +
    `<circle cx="${x + 8.5}" cy="14.5" r="2.6" fill="#f7f7f7" stroke="#0002" stroke-width="0.5"/>`,
};

const burst: Slot = {
  big: true,
  glow: "#ff5fd2",
  draw: (x) => {
    const colors = ["#ffd700", "#ff5fd2", "#4aa8ff", "#3ddc84"];
    let s = "";
    for (let i = 0; i < 12; i++) {
      const a = (Math.PI / 6) * i;
      const c = colors[i % 4];
      s += `<line x1="${(x + 2.5 * Math.cos(a)).toFixed(2)}" y1="${(14 + 2.5 * Math.sin(a)).toFixed(2)}" x2="${(x + 8 * Math.cos(a)).toFixed(2)}" y2="${(14 + 8 * Math.sin(a)).toFixed(2)}" stroke="${c}" stroke-width="1.3" stroke-linecap="round"/>`;
      s += `<circle cx="${(x + 9.3 * Math.cos(a)).toFixed(2)}" cy="${(14 + 9.3 * Math.sin(a)).toFixed(2)}" r="0.8" fill="${c}"/>`;
    }
    return s + `<circle cx="${x}" cy="14" r="1.6" fill="#fff"/>`;
  },
};

const champagne: Slot = {
  big: true,
  draw: (x, hang) =>
    (hang ? hook(x, 7, "#b8962e") : "") +
    `<path d="M${x - 4.5} 7 L${x + 4.5} 7 L${x + 3} 13.5 Q${x} 16 ${x - 3} 13.5 Z" fill="#f5d77a" stroke="#b8962e" stroke-width="0.7"/>` +
    `<line x1="${x}" y1="15.2" x2="${x}" y2="21.5" stroke="#d8d8e0" stroke-width="1.1"/>` +
    `<line x1="${x - 3.5}" y1="22" x2="${x + 3.5}" y2="22" stroke="#d8d8e0" stroke-width="1.3" stroke-linecap="round"/>` +
    `<circle cx="${x - 1.2}" cy="10" r="0.7" fill="#fff"/><circle cx="${x + 1.3}" cy="11.6" r="0.6" fill="#fff"/><circle cx="${x + 0.5}" cy="4.5" r="0.8" fill="#f5d77a"/>`,
};

const bunny: Slot = {
  big: true,
  draw: (x, hang) =>
    (hang ? hook(x, 6.5, "#a07850") : "") +
    `<ellipse cx="${x - 2.4}" cy="9" rx="1.9" ry="5" transform="rotate(-12 ${x - 2.4} 9)" fill="#f3efe8" stroke="#0004" stroke-width="0.5"/>` +
    `<ellipse cx="${x + 2.4}" cy="9" rx="1.9" ry="5" transform="rotate(12 ${x + 2.4} 9)" fill="#f3efe8" stroke="#0004" stroke-width="0.5"/>` +
    `<ellipse cx="${x - 2.4}" cy="9.3" rx="0.8" ry="3.4" transform="rotate(-12 ${x - 2.4} 9)" fill="#f9a8d4"/>` +
    `<ellipse cx="${x + 2.4}" cy="9.3" rx="0.8" ry="3.4" transform="rotate(12 ${x + 2.4} 9)" fill="#f9a8d4"/>` +
    `<circle cx="${x}" cy="17" r="5.4" fill="#f3efe8" stroke="#0004" stroke-width="0.5"/>` +
    `<circle cx="${x - 2}" cy="16" r="0.8" fill="#2a2a2a"/><circle cx="${x + 2}" cy="16" r="0.8" fill="#2a2a2a"/>` +
    `<ellipse cx="${x}" cy="18.2" rx="1" ry="0.7" fill="#f472b6"/>` +
    `<circle cx="${x - 3.3}" cy="18.6" r="1" fill="#f9a8d4" opacity="0.6"/><circle cx="${x + 3.3}" cy="18.6" r="1" fill="#f9a8d4" opacity="0.6"/>`,
};

const pumpkin: Slot = {
  big: true,
  glow: "#ff9a3c",
  draw: (x, hang) =>
    (hang ? hook(x, 7, "#5b4a6e") : "") +
    `<path d="M${x} 9 q0.5 -3 2.5 -3.5" fill="none" stroke="#4d6b1f" stroke-width="1.8" stroke-linecap="round"/>` +
    `<ellipse cx="${x - 4.6}" cy="16" rx="4.6" ry="6.3" fill="#d9590a"/>` +
    `<ellipse cx="${x + 4.6}" cy="16" rx="4.6" ry="6.3" fill="#d9590a"/>` +
    `<ellipse cx="${x}" cy="16" rx="5" ry="6.8" fill="#ff7a1a"/>` +
    `<path d="M${x - 4.5} 14.5 l1.8 -2.6 l1.8 2.6 z M${x + 0.9} 14.5 l1.8 -2.6 l1.8 2.6 z" fill="#ffd23f"/>` +
    `<path d="M${x - 5} 17 l1.7 1.6 l1.6 -1 l1.7 1.6 l1.7 -1.6 l1.6 1 l1.7 -1.6 q-1 3.4 -5 3.4 q-4 0 -5 -3.4 z" fill="#ffd23f"/>`,
};

const ghost: Slot = {
  big: true,
  draw: (x, hang) =>
    (hang ? hook(x, 8) : "") +
    `<path d="M${x - 6} 22 V14 a6 6 0 0 1 12 0 V22 l-2 -2 l-2 2 l-2 -2 l-2 2 l-2 -2 z" fill="#f4f4f8" stroke="#0005" stroke-width="0.6"/>` +
    `<ellipse cx="${x - 2.2}" cy="14" rx="1.1" ry="1.6" fill="#2a2a2a"/><ellipse cx="${x + 2.2}" cy="14" rx="1.1" ry="1.6" fill="#2a2a2a"/>` +
    `<ellipse cx="${x}" cy="17.6" rx="1.2" ry="1.4" fill="#2a2a2a"/>`,
};

const bat: Slot = {
  big: true,
  draw: (x, hang) =>
    (hang ? hook(x, 10, "#5b4a6e") : "") +
    `<path d="M${x} 11 q-3 -2.5 -10 -0.5 q2.2 1.6 1.2 4.2 q2 -1 3.2 0.9 q1.8 -1.9 5.6 1.4 q3.8 -3.3 5.6 -1.4 q1.2 -1.9 3.2 -0.9 q-1 -2.6 1.2 -4.2 q-7 -2 -10 0.5 z" fill="#7c3aed" stroke="#3b1a70" stroke-width="0.6"/>` +
    `<circle cx="${x - 1.2}" cy="12.6" r="0.6" fill="#ffd23f"/><circle cx="${x + 1.2}" cy="12.6" r="0.6" fill="#ffd23f"/>`,
};

const GARLANDS: Record<SeasonalEvent, Garland> = {
  christmas: {
    cord: "#2f5a34",
    ground: "#f4f8ff",
    slots: [bulb("#ff4040"), tree, bulb("#ffd23f"), santaHat, bulb("#3ddc84"), tree, bulb("#4aa8ff"), santaHat],
  },
  newyear: {
    cord: "#b8962e",
    slots: [star("#ffd700"), burst, star("#e8e8f0"), champagne, star("#ffb347"), burst, star("#e8e8f0"), champagne],
  },
  easter: {
    cord: "#a07850",
    ground: "#5fbf4a",
    slots: [egg("#f9a8d4"), bunny, egg("#fde68a"), egg("#86efac"), bunny, egg("#c4b5fd")],
  },
  halloween: {
    cord: "#5b4a6e",
    slots: [pumpkin, bulb("#a855f7"), ghost, bulb("#4ade80"), pumpkin, bat, bulb("#a855f7"), bat],
  },
};

type Edge = "top" | "side" | "bottom";

function edgeSlots(g: Garland, edge: Edge): (Slot | null)[] {
  if (edge === "side") return g.slots.filter((s) => !s.big);
  if (edge === "bottom") return g.slots.map((s) => (s.big ? s : null)); // keep the spacing
  return g.slots;
}

const svgUrl = (svg: string) => `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;

function edgeStyle(g: Garland, edge: Edge): React.CSSProperties {
  const slots = edgeSlots(g, edge);
  const w = SEG * slots.length;
  let body = "";
  if (edge !== "bottom") {
    let cord = "M0 3";
    slots.forEach((_, i) => (cord += ` Q${SEG * i + SEG / 2} 9 ${SEG * (i + 1)} 3`));
    body += `<path d="${cord}" fill="none" stroke="${g.cord}" stroke-width="1.5"/>`;
  } else if (g.ground) {
    let band = `M0 ${DEPTH}`;
    for (let x = 0; x <= w; x += 11) band += ` L${x} ${DEPTH - 2.5 - ((x / 11) % 2 ? 1.5 : 0)}`;
    body += `<path d="${band} L${w} ${DEPTH} Z" fill="${g.ground}" opacity="0.9"/>`;
  }
  // Lit ornaments go into two extra layers (alternating) so they can blink.
  // Alternate by lamp, not by slot, so neighbouring lamps never blink together.
  const lit = ["", ""];
  const group = new Map<number, number>();
  slots.forEach((s, i) => {
    if (!s) return;
    const d = s.draw(SEG * i + SEG / 2, edge !== "bottom");
    if (!s.glow) return void (body += d);
    const parity = group.size % 2;
    group.set(i, parity);
    lit[parity] += d;
  });
  if (edge === "bottom" && g.ground) {
    // snow/grass in front of the motifs' feet
    let band = `M0 ${DEPTH}`;
    for (let x = 0; x <= w; x += 7) band += ` L${x} ${DEPTH - 1.2 - ((x / 7) % 2 ? 1 : 0)}`;
    body += `<path d="${band} L${w} ${DEPTH} Z" fill="${g.ground}"/>`;
  }
  const svg = (inner: string) =>
    svgUrl(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${DEPTH}" viewBox="0 0 ${w} ${DEPTH}">${inner}</svg>`);
  const glow = (parity: number) =>
    [
      lit[parity] ? svg(lit[parity]) : null,
      ...slots.map((s, i) =>
        s?.glow && group.get(i) === parity
          ? `radial-gradient(circle at ${(((i + 0.5) / slots.length) * 100).toFixed(3)}% 58%, ${s.glow}cc 0, ${s.glow}55 5px, transparent 12px)`
          : null,
      ),
    ]
      .filter(Boolean)
      .join(",") || "none";
  return {
    "--season-tile": svg(body),
    "--season-glow-a": glow(0),
    "--season-glow-b": glow(1),
    "--season-tile-w": `${w}px`,
  } as React.CSSProperties;
}

export function SeasonalFrame({ event }: { event: SeasonalEvent | null }) {
  if (!event) return null;
  const g = GARLANDS[event];
  return (
    <div className={`ts-season-frame ts-season-${event}`} style={{ "--season-depth": `${DEPTH}px` } as React.CSSProperties} aria-hidden="true">
      {(["top", "right", "bottom", "left"] as const).map((edge) => (
        <div key={edge} className={`ts-season-edge ts-season-${edge}`} style={edgeStyle(g, edge === "left" || edge === "right" ? "side" : edge)}>
          <div className="ts-season-lights" />
          <div className="ts-season-glow ts-season-glow-a" />
          <div className="ts-season-glow ts-season-glow-b" />
        </div>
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
