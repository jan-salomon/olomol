// Colours beyond the palette: the ones used last (remembered in this
// browser), a larger choice by hue and lightness, and colours typed as text.

// One list for colours (atoms, bonds, arrows, text) and one for
// highlights and ring fills, which are light.
const RECENT_KEYS = { paint: 'olomol-colors', highlight: 'olomol-highlights' };
const RECENT = 8;

const recent = {};

// The colours picked last for `list` ('paint' or 'highlight'), newest first (#rrggbb).
export function recentColors(list = 'paint') {
  if (!recent[list]) {
    try {
      recent[list] = JSON.parse(localStorage.getItem(RECENT_KEYS[list]) ?? '[]').filter((c) => /^#[0-9a-f]{6}$/.test(c));
    } catch {
      recent[list] = [];
    }
  }
  return recent[list];
}

export function rememberColor(color, list = 'paint') {
  if (!color) return;
  recent[list] = [color, ...recentColors(list).filter((c) => c !== color)].slice(0, RECENT);
  try {
    localStorage.setItem(RECENT_KEYS[list], JSON.stringify(recent[list]));
  } catch {
    // private window: remembered until the page is closed
  }
}

// A colour typed as text (#c05, c05, #cc0055, rgb(204, 0, 85), teal) as
// #rrggbb, or null if it isn't one.
export function parseColor(text) {
  const s = text.trim().toLowerCase();
  if (/^#?[0-9a-f]{3}$/.test(s)) return `#${[...s.replace('#', '')].map((c) => c + c).join('')}`;
  if (/^#?[0-9a-f]{6}$/.test(s)) return `#${s.replace('#', '')}`;
  if (!s || typeof CSS === 'undefined' || !CSS.supports('color', s)) return null;
  // the browser's own reading of it (names, rgb(), hsl()), through a canvas
  const context = document.createElement('canvas').getContext('2d');
  context.fillStyle = '#000000';
  context.fillStyle = s;
  return /^#[0-9a-f]{6}$/.test(context.fillStyle) ? context.fillStyle : null;
}

// #rrggbb of a hue (degrees), saturation and lightness (0–1).
function hsl(h, s, l) {
  const k = (n) => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const channel = (n) => Math.round(255 * (l - a * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1))));
  return `#${[0, 8, 4].map((n) => channel(n).toString(16).padStart(2, '0')).join('')}`;
}

// A colour's channels and back: #rrggbb ⇄ [red, green, blue] (0–255) ⇄ [hue (degrees), saturation, lightness (%)]
export const rgbOf = (hex) => [1, 3, 5].map((k) => Number.parseInt(hex.slice(k, k + 2), 16));
export const hexOfRgb = (rgb) => `#${rgb.map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0')).join('')}`;
export const hexOfHsl = ([h, s, l]) => hsl(h % 360, s / 100, l / 100);
export function hslOf(hex) {
  const [r, g, b] = rgbOf(hex).map((v) => v / 255);
  const [max, min] = [Math.max(r, g, b), Math.min(r, g, b)];
  const l = (max + min) / 2;
  const d = max - min;
  if (!d) return [0, 0, Math.round(l * 100)];
  const s = d / (1 - Math.abs(2 * l - 1));
  const h = max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [Math.round(h * 60) % 360, Math.round(s * 100), Math.round(l * 100)];
}

// The larger choice, by list: rows from dark to light, twelve hues each,
// and greys; for highlights and ring fills only pastels, light enough for
// black bonds and labels on top.
export const COLOR_GRIDS = {
  paint: [
    ...[0.25, 0.35, 0.45, 0.6, 0.78].map((l) => Array.from({ length: 12 }, (_, k) => hsl(k * 30, l > 0.7 ? 0.75 : 0.85, l))),
    Array.from({ length: 12 }, (_, k) => hsl(0, 0, k / 11)),
  ],
  highlight: [
    ...[[0.95, 0.9], [0.9, 0.85], [0.85, 0.8], [0.8, 0.7]].map(([l, s]) => Array.from({ length: 12 }, (_, k) => hsl(k * 30, s, l))),
    Array.from({ length: 12 }, (_, k) => hsl(0, 0, 0.98 - k * 0.02)),
  ],
};
