// gliiint → Notion weekly report.
// Runs on GitHub Actions (see .github/workflows/notion-weekly.yml).
// Reads the signed-in user's data from Firestore and adds or updates one row per week (Sun–Sat) in a Notion database.
// The repository is public, so this script only prints counts to the log — never routine or to-do names.
//
// Env:
//   GLIIINT_EMAIL, GLIIINT_PASSWORD   the app account (stored as GitHub secrets)
//   NOTION_TOKEN                      Notion internal integration secret (GitHub secret)
//   NOTION_DATABASE_ID                target database (defaults to the one created for this app)
//   WEEK                              "last" (default: the most recent finished week) or "current" (this week so far)
//   GLIIINT_STATE_FILE                optional: read the app state from a local JSON file instead of Firebase (for testing)
//   DRY_RUN=1                         compute and print, but do not write to Notion

const FB = { apiKey: "AIzaSyCqWhkwlS0MVw6RKTxJtLWd3oKjjvnvbXM", project: "routine-app-b0c3f" };
const DB_DEFAULT = "42bc4a6b126b81dd91c4dcaa3a0d12fb";
const env = process.env;

/* ---------- Firebase ---------- */
function fv(v) {
  if (!v || typeof v !== "object") return null;
  if ("stringValue" in v) return v.stringValue;
  if ("integerValue" in v) return Number(v.integerValue);
  if ("doubleValue" in v) return Number(v.doubleValue);
  if ("booleanValue" in v) return v.booleanValue;
  if ("nullValue" in v) return null;
  if ("timestampValue" in v) return v.timestampValue;
  if ("arrayValue" in v) return (v.arrayValue.values || []).map(fv);
  if ("mapValue" in v) { const o = {}; for (const [k, x] of Object.entries(v.mapValue.fields || {})) o[k] = fv(x); return o; }
  return null;
}
async function loadState() {
  if (env.GLIIINT_STATE_FILE) { const fs = await import("node:fs"); return JSON.parse(fs.readFileSync(env.GLIIINT_STATE_FILE, "utf8")); }
  if (!env.GLIIINT_EMAIL || !env.GLIIINT_PASSWORD) throw new Error("GLIIINT_EMAIL / GLIIINT_PASSWORD are not set");
  const a = await (await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${FB.apiKey}`, {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: env.GLIIINT_EMAIL, password: env.GLIIINT_PASSWORD, returnSecureToken: true })
  })).json();
  if (a.error) throw new Error("Firebase sign-in failed: " + a.error.message);
  const r = await fetch(`https://firestore.googleapis.com/v1/projects/${FB.project}/databases/(default)/documents/users/${a.localId}`, { headers: { Authorization: "Bearer " + a.idToken } });
  const j = await r.json();
  if (j.error) throw new Error("Firestore read failed: " + j.error.status);
  return fv({ mapValue: { fields: j.fields || {} } });
}

/* ---------- the app's counting rules ---------- */
const pad = n => String(n).padStart(2, "0");
const key = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const kd = k => new Date(k + "T12:00:00");
const todayK = () => key(new Date());
const addDays = (k, n) => { const d = kd(k); d.setDate(d.getDate() + n); return key(d); };
const rDays = r => Array.isArray(r.days) ? r.days : [0, 1, 2, 3, 4, 5, 6];
const sched = (r, k) => rDays(r).includes(kd(k).getDay()) && (!r.since || r.since <= k);
const defSteps = (r, k) => { if (!sched(r, k)) return []; const w = kd(k).getDay(); return (r.steps || []).filter(s => (!Array.isArray(s.days) || s.days.includes(w)) && (!s.since || s.since <= k)); };
function makeCalc(S) {
  const tk = todayK(), cache = new Map();
  const planDay = k => {
    if (cache.has(k)) return cache.get(k);
    let p = k < tk && S.plan && S.plan[k] ? S.plan[k] : null;
    if (!p) { p = {}; for (const r of S.routines || []) { const ids = defSteps(r, k).map(s => s.id); if (ids.length) p[r.id] = ids; } }
    cache.set(k, p); return p;
  };
  const doneOf = (rid, k) => ((S.log || {})[k] || {})[rid] || [];
  const dayTot = k => { let a = 0, b = 0; const p = planDay(k); for (const rid in p) { const d = doneOf(rid, k); for (const id of p[rid]) { b++; if (d.includes(id)) a++; } } return { a, b }; };
  const full = (rid, k) => { const ids = planDay(k)[rid] || []; const d = doneOf(rid, k); return ids.length > 0 && ids.every(id => d.includes(id)); };
  const streakAt = (rid, end) => { let n = 0; for (let i = 0; i < 420; i++) { const k = addDays(end, -i); if (!(planDay(k)[rid] || []).length) continue; if (full(rid, k)) n++; else if (k !== tk) break; } return n; };
  return { planDay, doneOf, dayTot, full, streakAt };
}

/* ---------- weekly numbers ---------- */
function weekRange(which) {
  const tk = todayK(), d = kd(tk), sun = addDays(tk, -d.getDay());
  if (which === "current") return [sun, tk];
  return [addDays(sun, -7), addDays(sun, -1)];
}
function report(S, start, end) {
  const C = makeCalc(S), days = []; for (let k = start; k <= end; k = addDays(k, 1)) days.push(k);
  let a = 0, b = 0, fullDays = 0, focus = 0;
  for (const k of days) { const t = C.dayTot(k); a += t.a; b += t.b; if (t.b && t.a === t.b) fullDays++; focus += Number((S.plog || {})[k] || 0); }
  const per = (S.routines || []).map(r => {
    let pa = 0, pb = 0; for (const k of days) { const ids = C.planDay(k)[r.id] || []; const d = C.doneOf(r.id, k); pb += ids.length; pa += ids.filter(id => d.includes(id)).length; }
    return { name: r.name || "—", a: pa, b: pb, streak: C.streakAt(r.id, end) };
  }).filter(x => x.b);
  const prevStart = addDays(start, -7), prevEnd = addDays(start, -1);
  let qa = 0, qb = 0; for (let k = prevStart; k <= prevEnd; k = addDays(k, 1)) { const t = C.dayTot(k); qa += t.a; qb += t.b; }
  const todos = [];
  for (const bd of ((S.todo || {}).boards || [])) for (const l of (bd.lists || [])) for (const c of (l.cards || [])) if (c.doneAt && c.doneAt >= start && c.doneAt <= end) todos.push(c.t || "—");
  const rate = b ? a / b : 0, prev = qb ? qa / qb : null;
  return { start, end, a, b, rate, fullDays, focus, best: per.reduce((m, x) => Math.max(m, x.streak), 0), per, todos, diff: prev == null ? null : rate - prev };
}
function title(start, end) {
  const s = kd(start), e = kd(end);
  return `${s.getFullYear()}/${s.getMonth() + 1}/${s.getDate()}〜${s.getFullYear() !== e.getFullYear() ? e.getFullYear() + "/" : ""}${e.getMonth() + 1}/${e.getDate()}`;
}

/* ---------- Notion ---------- */
const text = s => { const out = []; for (let i = 0; i < Math.min(s.length, 6000); i += 1900) out.push({ type: "text", text: { content: s.slice(i, i + 1900) } }); return out; };
async function notion(path, method, body) {
  const r = await fetch("https://api.notion.com/v1/" + path, {
    method, headers: { Authorization: "Bearer " + env.NOTION_TOKEN, "Notion-Version": "2022-06-28", "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined
  });
  const j = await r.json();
  if (!r.ok) throw new Error(`Notion ${method} ${path.split("/")[0]} failed: ${j.code || r.status} ${j.message || ""}`);
  return j;
}
function props(R) {
  return {
    "週": { title: text(title(R.start, R.end)) },
    "期間": { date: { start: R.start, end: R.end } },
    "達成率": { number: Math.round(R.rate * 1000) / 1000 },
    "完了ステップ": { number: R.a },
    "予定ステップ": { number: R.b },
    "全部完了した日": { number: R.fullDays },
    "最長連続": { number: R.best },
    "集中回数": { number: R.focus },
    "ToDo完了": { number: R.todos.length },
    "前週比": { number: R.diff == null ? null : Math.round(R.diff * 1000) / 1000 },
    "ルーティン別": { rich_text: text(R.per.map(x => `${x.name}  ${x.a}/${x.b}（${x.b ? Math.round(x.a / x.b * 100) : 0}%）・連続${x.streak}日`).join("\n")) },
    "完了したToDo": { rich_text: text(R.todos.join("\n")) }
  };
}
async function upsert(R) {
  const db = (env.NOTION_DATABASE_ID || DB_DEFAULT).replace(/-/g, "");
  const q = await notion(`databases/${db}/query`, "POST", { filter: { property: "期間", date: { equals: R.start } }, page_size: 5 });
  const hit = (q.results || []).find(p => ((p.properties["期間"] || {}).date || {}).start === R.start);
  if (hit) { await notion(`pages/${hit.id}`, "PATCH", { properties: props(R) }); return "updated"; }
  await notion("pages", "POST", { parent: { database_id: db }, properties: props(R) });
  return "created";
}

/* ---------- main ---------- */
const S = await loadState();
const [start, end] = weekRange(env.WEEK === "current" ? "current" : "last");
const R = report(S, start, end);
console.log(`week ${start}..${end}: ${R.a}/${R.b} steps (${Math.round(R.rate * 100)}%), full days ${R.fullDays}, best streak ${R.best}, focus ${R.focus}, to-dos done ${R.todos.length}, routines ${R.per.length}`);
if (env.DRY_RUN || !env.NOTION_TOKEN) {
  if (!env.NOTION_TOKEN) console.log("NOTION_TOKEN is not set: nothing written.");
  if (env.GLIIINT_STATE_FILE) console.log(JSON.stringify(props(R), null, 1));
} else {
  console.log("Notion:", await upsert(R));
}
