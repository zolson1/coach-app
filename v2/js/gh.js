// GitHub REST calls with the phone's fine-grained token: Contents read/write on coach-v2 only.
// Everything the app reads and writes is on the data branch (settings.branch, "app-data"), never main:
//   reads   out/app/plan.json, out/app/responses/<id>.json
//   writes  app-logs/ops/<id>.json (check-ins), app-logs/<date>-<session>.json (sessions), app-requests/<id>.json

const API = "https://api.github.com";

function headers(token, extra = {}) {
  return { Authorization: `Bearer ${token}`, "X-GitHub-Api-Version": "2022-11-28", ...extra };
}

export class GhError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

async function check(res, what) {
  if (res.ok) return res;
  let msg = "";
  try { msg = (await res.json()).message || ""; } catch { /* body not JSON */ }
  const hint = {
    401: "token rejected: expired or mistyped (Settings)",
    403: "the token lacks Contents: Read and write on this repository",
    404: "not found: the token can't see the repository, or the branch or file isn't there yet",
  }[res.status] || "";
  throw new GhError(res.status, `${what}: ${res.status}${hint ? ` (${hint})` : ""}${msg ? ` ${msg}` : ""}`);
}

function url(s, path) {
  return `${API}/repos/${s.repo}/contents/${path}?ref=${encodeURIComponent(s.branch)}`;
}

export async function fetchPlan(s) {
  const res = await fetch(url(s, "out/app/plan.json"), {
    headers: headers(s.token, { Accept: "application/vnd.github.raw+json" }), cache: "no-store",
  });
  await check(res, "Loading the plan");
  return res.json();
}

// A JSON file, or null when it isn't there yet (an answer still pending).
export async function getJSON(s, path) {
  const res = await fetch(url(s, path), {
    headers: headers(s.token, { Accept: "application/vnd.github.raw+json" }), cache: "no-store",
  });
  if (res.status === 404) return null;
  await check(res, "Loading");
  return res.json();
}

function b64(str) {
  const bytes = new TextEncoder().encode(str);
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

async function existingSha(s, path) {
  const res = await fetch(url(s, path), {
    headers: headers(s.token, { Accept: "application/vnd.github+json" }), cache: "no-store",
  });
  if (res.status === 404) return null;
  await check(res, "Checking the file");
  return (await res.json()).sha;
}

// Commit one JSON document (creates or replaces): an op batch, a session log or a request.
export async function putJSON(s, path, obj, message) {
  const body = { message: message || `app: ${path}`, content: b64(JSON.stringify(obj, null, 1)), branch: s.branch };
  const sha = await existingSha(s, path);
  if (sha) body.sha = sha;
  const res = await fetch(`${API}/repos/${s.repo}/contents/${path}`, {
    method: "PUT", headers: headers(s.token, { Accept: "application/vnd.github+json" }), body: JSON.stringify(body),
  });
  await check(res, "Saving");
  return true;
}
