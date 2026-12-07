// The icons' style, Settings → Window → Icons: simple (lines alone) or duotone, each closed shape also tinted, as
// Inkscape's icons: grey (the lines' own colour) or blue (olomol's). html.icons-duotone (and .icons-blue), app.css.
// Kept in this browser.
const KEY = 'olomol-icons';

export const ICON_STYLES = ['simple', 'duotone', 'blue'];

export function iconStyle() {
  try {
    const style = localStorage.getItem(KEY);
    return ICON_STYLES.includes(style) ? style : 'simple';
  } catch {
    return 'simple';
  }
}

const show = (style) => {
  const root = globalThis.document?.documentElement;
  root?.classList.toggle('icons-duotone', style !== 'simple');
  root?.classList.toggle('icons-blue', style === 'blue');
};

export function setIconStyle(style) {
  try {
    localStorage.setItem(KEY, style);
  } catch {
    // not remembered
  }
  show(style);
}

show(iconStyle());
