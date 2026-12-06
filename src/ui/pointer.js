// The touch layout: a finger, not a mouse, as the main pointer (a phone, a tablet): the touch controls shown,
// bigger buttons (html.touch, app.css), touch words in the hints, no field focused at once (the on-screen keyboard
// would come up over what was opened). Auto: as the browser says its main pointer is (pointer: coarse); a laptop
// with a touch screen and a mouse, or a classroom panel, may say fine: Settings → Touch layout On, as Office's
// Touch Mode. Kept in this browser.
const KEY = 'olomol-touch';
const MODES = ['auto', 'on', 'off'];
const coarse = globalThis.matchMedia?.('(pointer: coarse)');
const stored = (() => {
  try {
    return globalThis.localStorage?.getItem(KEY);
  } catch {
    return null; // (storage refused)
  }
})();

export let touchMode = MODES.includes(stored) ? stored : 'auto';
// (a live binding: read where it is used, not copied, so a change in Settings reaches everything drawn after it)
export let COARSE = false;

function apply() {
  COARSE = touchMode === 'on' || (touchMode === 'auto' && Boolean(coarse?.matches));
  globalThis.document?.documentElement.classList.toggle('touch', COARSE);
}

export function setTouchMode(mode) {
  if (!MODES.includes(mode)) return;
  touchMode = mode;
  try {
    if (mode === 'auto') localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, mode);
  } catch {
    // (not kept: this visit only)
  }
  apply();
}

coarse?.addEventListener?.('change', apply);
apply();
