// localStorage with every access guarded — private windows and cleared site
// data must never break the page. Keys are namespaced "coach.".

const NS = "coach.";

export function get(key, fallback = null) {
  try {
    const raw = localStorage.getItem(NS + key);
    return raw == null ? fallback : JSON.parse(raw);
  } catch {
    return fallback;
  }
}

export function set(key, value) {
  try {
    if (value == null) localStorage.removeItem(NS + key);
    else localStorage.setItem(NS + key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

export const DEFAULT_SETTINGS = {
  token: "",
  repo: "zolson1/unified-coach",
  branch: "main",
  barbell: 45,
  trapBar: 55,          // the firehouse hex bar (Zach, 2026-11-20)
  ssb: 70,              // his safety squat bar
  bigPlates: true,      // warm-ups on 45s and 25s only
  voice: true,          // the hold clock counts out loud
  plates: [45, 35, 25, 10, 5, 2.5],
  sound: true,
  vibrate: true,
  background: true,
};

export function settings() {
  const stored = get("settings") || {};
  if (stored.v !== 2) {
    // 2026-11-20: the old defaults (a 45 lb trap bar, a 65 lb safety bar) were saved into every
    // settings save — so his phone kept them after he said the bars are 55 and 70. Move them once.
    if (stored.trapBar === 45) stored.trapBar = 55;
    if (stored.ssb === 65) stored.ssb = 70;
    stored.v = 2;
    set("settings", stored);
  }
  return { ...DEFAULT_SETTINGS, ...stored };
}

export function saveSettings(s) {
  set("settings", s);
}
