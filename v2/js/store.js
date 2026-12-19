// localStorage with every access guarded: private windows and cleared site data must never break the
// page. Keys are namespaced "coach2." so nothing is shared with v1's app at the site root.

const NS = "coach2.";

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

// Where the plan lives and how the phone behaves. No coaching numbers: those come in the plan file.
export const DEFAULT_SETTINGS = {
  token: "",
  repo: "zolson1/coach-v2",
  branch: "app-data",
  sound: true,
  vibrate: true,
  voice: true,          // the hold clock counts out loud
  background: true,     // a rest that ends with the app in the background rings a notification
};

export function settings() {
  return { ...DEFAULT_SETTINGS, ...(get("settings") || {}) };
}

export function saveSettings(s) {
  set("settings", s);
}
