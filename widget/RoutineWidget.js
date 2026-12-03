// gliiint — Scriptable widget
// Widget parameter:
//   today            今日の達成率と時計 / completion and clock
//   todo             ToDo の最初のリスト / first to-do list
//   todo:リスト名     指定したリスト / a specific list (e.g. todo:進行中)
//   next             次にやるステップ / next step
// Sign-in happens once inside Scriptable. Only a refresh token is kept, in this device's Keychain.

const CFG = {
  apiKey: "AIzaSyCqWhkwlS0MVw6RKTxJtLWd3oKjjvnvbXM",
  project: "routine-app-b0c3f",
  app: "https://kenyamolli.github.io/routine-app/"
};
const KC_REFRESH = "routine.refreshToken";
const CACHE_FILE = "routine-widget-cache.json";

/* ---------------- text ---------------- */
const TXT = {
  ja: {
    today: "今日", week: "今週", month: "今月", next: "次にやること", then: "その次", left: n => `残り ${n} ステップ`,
    allDone: "今日のステップはすべて完了", none: "今日の予定はありません", cards: n => `${n} 枚`, empty: "カードはありません", tapAdd: "タップして追加",
    more: n => `ほか ${n} 件`, login: "Scriptable でこのスクリプトを一度実行して、ログインしてください。",
    offline: "オフライン表示", wd: ["日", "月", "火", "水", "木", "金", "土"], units: ["分", "秒", "時間", "回", "セット", "ページ", "投稿", "km", "杯", ""],
    menu: ["プレビュー：今日（中）", "プレビュー：次にやること（小）", "プレビュー：ToDo（大）", "ログアウト"], signinTitle: "gliiint にログイン",
    signinMsg: "アプリと同じメールアドレスとパスワードを入力してください。", email: "メールアドレス", password: "パスワード", signin: "ログイン", cancel: "キャンセル", loggedOut: "ログアウトしました", addTitle: "カードを追加", addPh: "タイトル", add: "追加", addMore: "追加して続ける", finish: "終了", added: n => `${n} 件入力済み`, addedTo: (l, n) => `「${l}」に ${n} 件追加しました`
  },
  en: {
    today: "Today", week: "Week", month: "Month", next: "Up next", then: "Then", left: n => `${n} steps left`,
    allDone: "All steps done for today", none: "Nothing scheduled today", cards: n => `${n} cards`, empty: "No cards", tapAdd: "Tap to add",
    more: n => `+${n} more`, login: "Run this script once in Scriptable and sign in.",
    offline: "Offline", wd: ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"], units: ["min", "sec", "hr", "reps", "sets", "pages", "posts", "km", "cups", ""],
    menu: ["Preview: Today (medium)", "Preview: Up next (small)", "Preview: To-do (large)", "Sign out"], signinTitle: "Sign in to gliiint",
    signinMsg: "Use the same email and password as the app.", email: "Email", password: "Password", signin: "Sign in", cancel: "Cancel", loggedOut: "Signed out", addTitle: "Add a card", addPh: "Title", add: "Add", addMore: "Add another", finish: "Finish", added: n => `${n} entered`, addedTo: (l, n) => `Added ${n} to ${l}`
  }
};

/* ---------------- Firebase ---------------- */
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

async function postJSON(url, body, form) {
  const r = new Request(url);
  r.method = "POST";
  r.headers = { "Content-Type": form ? "application/x-www-form-urlencoded" : "application/json" };
  r.body = form ? body : JSON.stringify(body);
  return r.loadJSON();
}

async function signIn(lang) {
  const t = TXT[lang] || TXT.ja;
  const a = new Alert();
  a.title = t.signinTitle; a.message = t.signinMsg;
  a.addTextField(t.email); a.addSecureTextField(t.password);
  a.addAction(t.signin); a.addCancelAction(t.cancel);
  if (await a.present() === -1) return null;
  const j = await postJSON(`https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${CFG.apiKey}`,
    { email: a.textFieldValue(0).trim(), password: a.textFieldValue(1), returnSecureToken: true });
  if (j.error) { const e = new Alert(); e.title = "Error"; e.message = j.error.message || "sign-in failed"; e.addAction("OK"); await e.present(); return null; }
  Keychain.set(KC_REFRESH, j.refreshToken);
  return { token: j.idToken, uid: j.localId };
}

async function auth(interactive, lang) {
  if (!Keychain.contains(KC_REFRESH)) return interactive ? signIn(lang) : null;
  const j = await postJSON(`https://securetoken.googleapis.com/v1/token?key=${CFG.apiKey}`,
    `grant_type=refresh_token&refresh_token=${encodeURIComponent(Keychain.get(KC_REFRESH))}`, true);
  if (j.error) { Keychain.remove(KC_REFRESH); return interactive ? signIn(lang) : null; }
  Keychain.set(KC_REFRESH, j.refresh_token);
  return { token: j.id_token, uid: j.user_id };
}

const fm = FileManager.local();
const cachePath = fm.joinPath(fm.documentsDirectory(), CACHE_FILE);
function readCache() { try { return fm.fileExists(cachePath) ? JSON.parse(fm.readString(cachePath)) : null; } catch (e) { return null; } }
function writeCache(s) { try { fm.writeString(cachePath, JSON.stringify(s)); } catch (e) { } }

async function loadState(interactive) {
  const cached = readCache();
  try {
    const a = await auth(interactive, cached && cached.lang);
    if (!a) return { state: cached, needLogin: true };
    const r = new Request(`https://firestore.googleapis.com/v1/projects/${CFG.project}/databases/(default)/documents/users/${a.uid}`);
    r.headers = { Authorization: "Bearer " + a.token };
    const j = await r.loadJSON();
    if (j.error) { if (j.error.code === 404) return { state: { routines: [], log: {} } }; throw new Error(j.error.message); }
    const st = fv({ mapValue: { fields: j.fields || {} } });
    writeCache(st);
    return { state: st };
  } catch (e) {
    return { state: cached, stale: true };
  }
}

function enc(v) {
  if (v === null || v === undefined) return { nullValue: null };
  if (Array.isArray(v)) return { arrayValue: { values: v.map(enc) } };
  if (typeof v === "object") { const f = {}; for (const [k, x] of Object.entries(v)) if (x !== undefined) f[k] = enc(x); return { mapValue: { fields: f } }; }
  if (typeof v === "string") return { stringValue: v };
  if (typeof v === "boolean") return { booleanValue: v };
  return Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v };
}
async function mutateTodo(fn) {
  const a = await auth(true, (readCache() || {}).lang);
  if (!a) return null;
  const url = `https://firestore.googleapis.com/v1/projects/${CFG.project}/databases/(default)/documents/users/${a.uid}`;
  const g = new Request(url); g.headers = { Authorization: "Bearer " + a.token };
  const j = await g.loadJSON(); if (j.error) throw new Error(j.error.message);
  const st = fv({ mapValue: { fields: j.fields || {} } });
  if (!st.todo || !st.todo.boards) return null;
  const res = fn(st.todo); if (!res) return null;
  st.t = Date.now();
  const p = new Request(url + "?updateMask.fieldPaths=todo&updateMask.fieldPaths=t");
  p.method = "PATCH"; p.headers = { Authorization: "Bearer " + a.token, "Content-Type": "application/json" };
  p.body = JSON.stringify({ fields: { todo: enc(st.todo), t: enc(st.t) } });
  const r = await p.loadJSON(); if (r.error) throw new Error(r.error.message);
  writeCache(st);
  return res;
}
async function addCards(listId, titles) {
  return mutateTodo(td => {
    for (const b of td.boards) { const l = (b.lists || []).find(x => x.id === listId); if (!l) continue;
      l.cards = l.cards || [];
      for (const t of titles) l.cards.push({ id: Math.random().toString(36).slice(2, 10), t: t.slice(0, 200), note: "", due: "", label: "", pri: "", checks: [] });
      return { list: l.name, n: titles.length }; }
    return null;
  });
}
async function promptAdd(listId, lang) {
  const L = TXT[lang] || TXT.ja, cached = readCache() || {};
  let name = "ToDo"; for (const b of ((cached.todo || {}).boards || [])) { const l = (b.lists || []).find(x => x.id === listId); if (l) name = l.name; }
  const titles = [];
  while (true) {
    const a = new Alert(); a.title = L.addTitle; a.message = `${name}${titles.length ? `\n${L.added(titles.length)}` : ""}`;
    a.addTextField(L.addPh); a.addAction(L.add); a.addAction(L.addMore); a.addCancelAction(titles.length ? L.finish : L.cancel);
    const i = await a.present(), v = (a.textFieldValue(0) || "").trim();
    if (i === -1) break;
    if (v) titles.push(v);
    if (i === 0) break;
  }
  if (!titles.length) return null;
  return addCards(listId, titles);
}
async function completeCard(id) {
  const a = await auth(true, (readCache() || {}).lang);
  if (!a) return null;
  const url = `https://firestore.googleapis.com/v1/projects/${CFG.project}/databases/(default)/documents/users/${a.uid}`;
  const g = new Request(url); g.headers = { Authorization: "Bearer " + a.token };
  const j = await g.loadJSON(); if (j.error) throw new Error(j.error.message);
  const st = fv({ mapValue: { fields: j.fields || {} } }), td = st.todo;
  if (!td || !td.boards) return null;
  for (const b of td.boards) for (const l of (b.lists || [])) {
    const i = (l.cards || []).findIndex(c => c.id === id); if (i < 0) continue;
    const done = b.lists[b.lists.length - 1]; if (done === l) return { title: l.cards[i].t, already: true, st };
    const [c] = l.cards.splice(i, 1); c.doneAt = todayK(); done.cards = done.cards || []; done.cards.unshift(c);
    st.t = Date.now();
    const p = new Request(url + "?updateMask.fieldPaths=todo&updateMask.fieldPaths=t");
    p.method = "PATCH"; p.headers = { Authorization: "Bearer " + a.token, "Content-Type": "application/json" };
    p.body = JSON.stringify({ fields: { todo: enc(td), t: enc(st.t) } });
    const r = await p.loadJSON(); if (r.error) throw new Error(r.error.message);
    writeCache(st);
    return { title: c.t, list: done.name, st };
  }
  return null;
}

/* ---------------- calculations (same rules as the app) ---------------- */
const pad = n => String(n).padStart(2, "0");
const key = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const kd = k => new Date(k + "T12:00:00");
const todayK = () => key(new Date());
const UNITS = ["min", "sec", "hour", "rep", "set", "page", "post", "km", "cup", "none"];
const rDays = r => Array.isArray(r.days) ? r.days : [0, 1, 2, 3, 4, 5, 6];
const sched = (r, k) => rDays(r).includes(kd(k).getDay()) && (!r.since || r.since <= k);
const defSteps = (r, k) => { if (!sched(r, k)) return []; const w = kd(k).getDay(); return (r.steps || []).filter(s => (!Array.isArray(s.days) || s.days.includes(w)) && (!s.since || s.since <= k)); };
const snap = (S, k) => k < todayK() && S.plan && S.plan[k] ? S.plan[k] : null;
function planDay(S, k) { const p = snap(S, k); if (p) return p; const o = {}; for (const r of S.routines || []) { const ids = defSteps(r, k).map(s => s.id); if (ids.length) o[r.id] = ids; } return o; }
const stepsOn = (r, k, S) => { const p = S && snap(S, k); if (p) { const ids = p[r.id] || []; return (r.steps || []).filter(s => ids.includes(s.id)); } return defSteps(r, k); };
const doneOf = (S, rid, k) => ((S.log || {})[k] || {})[rid] || [];
function dayTot(S, k) {
  let a = 0, b = 0; const p = planDay(S, k);
  for (const rid in p) { const d = doneOf(S, rid, k); for (const id of p[rid]) { b++; if (d.includes(id)) a++; } }
  return { a, b, p: b ? a / b : 0 };
}
function rangeTot(S, from, to) {
  let a = 0, b = 0; const d = kd(from);
  for (let i = 0; i < 40; i++) { const k = key(d); if (k > to) break; const t = dayTot(S, k); a += t.a; b += t.b; d.setDate(d.getDate() + 1); }
  return { a, b, p: b ? a / b : 0 };
}
function weekTot(S) { const d = new Date(); d.setHours(12); d.setDate(d.getDate() - d.getDay()); return rangeTot(S, key(d), todayK()); }
function monthTot(S) { const n = new Date(); return rangeTot(S, key(new Date(n.getFullYear(), n.getMonth(), 1, 12)), todayK()); }
function amt(s, lang) {
  const u = UNITS.includes(s.unit) ? s.unit : "min"; if (u === "none") return "";
  const n = Number(s.min) || 0, label = (TXT[lang] || TXT.ja).units[UNITS.indexOf(u)];
  return n + (lang === "ja" && u !== "km" ? "" : " ") + label;
}
function upcoming(S) {
  const k = todayK(), out = [];
  for (const r of S.routines || []) {
    if (!sched(r, k)) continue; const d = doneOf(S, r.id, k);
    for (const s of stepsOn(r, k)) if (!d.includes(s.id)) out.push({ r, s });
  }
  return out;
}
function routinesToday(S) { const k = todayK(); return (S.routines || []).filter(r => sched(r, k) && stepsOn(r, k).length); }

/* ---------------- drawing ---------------- */
function theme(S) {
  const ui = S.ui || {}, th = S.theme || {}, light = !!ui.light;
  return {
    light, serif: ui.font !== "sans",
    fg: new Color(light ? "#18181c" : "#ffffff"), mut: new Color(light ? "#18181c" : "#ffffff", 0.62),
    g1: new Color(th.g1 || "#ff4f9a"), g2: new Color(th.g2 || "#b9a6ff"),
    track: new Color(light ? "#000000" : "#ffffff", light ? 0.1 : 0.18),
    bg0: new Color(light ? "#f5f5f7" : "#141418"), red: new Color("#ff6b6b")
  };
}
function F(t, size, w) {
  if (t.serif) return new Font(w === "bold" ? "HiraMinProN-W6" : "HiraMinProN-W3", size);
  return w === "bold" ? Font.semiboldSystemFont(size) : w === "light" ? Font.lightSystemFont(size) : Font.systemFont(size);
}
function txt(stack, s, t, size, w, color, lines) {
  const e = stack.addText(String(s)); e.font = F(t, size, w); e.textColor = color || t.fg;
  if (lines) e.lineLimit = lines; e.minimumScaleFactor = 0.7; return e;
}
function bar(t, w, h, p) {
  const c = new DrawContext(); c.size = new Size(w, h); c.opaque = false; c.respectScreenScale = true;
  const bg = new Path(); bg.addRoundedRect(new Rect(0, 0, w, h), h / 2, h / 2); c.addPath(bg); c.setFillColor(t.track); c.fillPath();
  if (p > 0) { const fg = new Path(); fg.addRoundedRect(new Rect(0, 0, Math.max(h, w * Math.min(1, p)), h), h / 2, h / 2); c.addPath(fg); c.setFillColor(t.g1); c.fillPath(); }
  return c.getImage();
}
function ring(t, size, p) {
  const c = new DrawContext(); c.size = new Size(size, size); c.opaque = false; c.respectScreenScale = true;
  const lw = size * 0.09, r = (size - lw) / 2, cx = size / 2, cy = size / 2;
  c.setLineWidth(lw); c.setStrokeColor(t.track); c.strokeEllipse(new Rect(lw / 2, lw / 2, size - lw, size - lw));
  if (p > 0) {
    const path = new Path(), n = Math.max(2, Math.round(120 * Math.min(1, p)));
    for (let i = 0; i <= n; i++) { const a = -Math.PI / 2 + 2 * Math.PI * Math.min(1, p) * i / n, pt = new Point(cx + r * Math.cos(a), cy + r * Math.sin(a)); i ? path.addLine(pt) : path.move(pt); }
    c.addPath(path); c.setStrokeColor(t.g1); c.setLineWidth(lw); c.strokePath();
  }
  c.setTextAlignedCenter(); c.setTextColor(t.fg); c.setFont(F(t, size * 0.26, "light"));
  c.drawTextInRect(`${Math.round(p * 100)}%`, new Rect(0, cy - size * 0.17, size, size * 0.34));
  return c.getImage();
}
function base(t) {
  const w = new ListWidget();
  const g = new LinearGradient();
  g.colors = [t.bg0, t.bg0, new Color(t.g1.hex, t.light ? 0.35 : 0.6)];
  g.locations = [0, 0.5, 1]; g.startPoint = new Point(0, 0); g.endPoint = new Point(1, 1);
  w.backgroundGradient = g; w.setPadding(14, 15, 14, 15);
  return w;
}
function dateLine(t, lang) {
  const d = new Date(), L = TXT[lang] || TXT.ja;
  return lang === "en" ? `${L.wd[d.getDay()]}, ${d.getMonth() + 1}/${d.getDate()}` : `${d.getMonth() + 1}月${d.getDate()}日（${L.wd[d.getDay()]}）`;
}
function liveTime(stack, t, size) { const e = stack.addDate(new Date()); e.applyTimeStyle(); e.font = F(t, size, "light"); e.textColor = t.fg; e.minimumScaleFactor = 0.6; e.lineLimit = 1; return e; }

/* ---------------- widgets ---------------- */
function wToday(S, fam) {
  const t = theme(S), lang = S.lang === "en" ? "en" : "ja", L = TXT[lang], d = dayTot(S, todayK()), w = base(t);
  if (fam === "accessoryRectangular") { const s = w.addStack(); s.layoutVertically(); txt(s, `${L.today} ${Math.round(d.p * 100)}%`, t, 15, "bold"); txt(s, `${d.a}/${d.b}`, t, 12); liveTime(s, t, 12); return w; }
  if (fam === "accessoryCircular" || fam === "accessoryInline") { txt(w, `${Math.round(d.p * 100)}%`, t, 16, "bold"); return w; }
  if (fam === "small") {
    txt(w, dateLine(t, lang), t, 12, null, t.mut, 1); liveTime(w, t, 30);
    w.addSpacer();
    const row = w.addStack(); row.centerAlignContent();
    txt(row, `${Math.round(d.p * 100)}%`, t, 26, "light"); row.addSpacer(6); txt(row, `${L.today}\n${d.a}/${d.b}`, t, 11, null, t.mut, 2);
    w.addSpacer(6); w.addImage(bar(t, 130, 6, d.p)).imageSize = new Size(130, 6);
    return w;
  }
  const top = w.addStack(); top.centerAlignContent();
  const left = top.addStack(); left.layoutVertically();
  txt(left, dateLine(t, lang), t, 13, null, t.mut, 1); liveTime(left, t, fam === "large" ? 46 : 40);
  const wk = weekTot(S), mo = monthTot(S);
  txt(left, `${L.week} ${Math.round(wk.p * 100)}%  ・  ${L.month} ${Math.round(mo.p * 100)}%`, t, 12, null, t.mut, 1);
  top.addSpacer();
  const rs = top.addStack(); rs.layoutVertically(); rs.centerAlignContent();
  rs.addImage(ring(t, 92, d.p)).imageSize = new Size(92, 92);
  const cap = rs.addStack(); cap.addSpacer(); txt(cap, `${L.today} ${d.a}/${d.b}`, t, 11, null, t.mut, 1); cap.addSpacer();
  if (fam === "large") {
    w.addSpacer(14);
    const list = routinesToday(S).slice(0, 6);
    if (!list.length) txt(w, L.none, t, 14, null, t.mut);
    for (const r of list) {
      const ss = stepsOn(r, todayK()), dn = ss.filter(s => doneOf(S, r.id, todayK()).includes(s.id)).length;
      const row = w.addStack(); row.centerAlignContent(); txt(row, r.name || "—", t, 14, null, t.fg, 1); row.addSpacer(); txt(row, `${dn}/${ss.length}`, t, 13, null, t.mut);
      w.addSpacer(4); w.addImage(bar(t, 290, 5, ss.length ? dn / ss.length : 0)).imageSize = new Size(290, 5); w.addSpacer(9);
    }
    w.addSpacer();
  }
  return w;
}

function wNext(S, fam) {
  const t = theme(S), lang = S.lang === "en" ? "en" : "ja", L = TXT[lang], w = base(t), up = upcoming(S);
  if (fam && fam.startsWith("accessory")) { const s = w.addStack(); s.layoutVertically(); if (up.length) { txt(s, up[0].s.name || "—", t, 14, "bold", t.fg, 2); txt(s, up[0].r.name || "", t, 11, null, t.mut, 1); } else txt(s, L.allDone, t, 12); return w; }
  txt(w, L.next, t, 12, null, t.mut, 1); w.addSpacer(6);
  if (!up.length) { txt(w, routinesToday(S).length ? L.allDone : L.none, t, fam === "small" ? 17 : 20, null, t.fg, 3); w.addSpacer(); return w; }
  const max = fam === "large" ? 7 : 1;
  const first = up[0], a = amt(first.s, lang);
  txt(w, first.r.name || "", t, 12, null, t.mut, 1);
  txt(w, first.s.name || "—", t, fam === "small" ? 19 : 24, "bold", t.fg, fam === "small" ? 3 : 2);
  if (a) txt(w, a, t, 13, null, t.g1, 1);
  if (fam === "medium" && up[1]) { w.addSpacer(6); txt(w, `${L.then}：${up[1].s.name}${amt(up[1].s, lang) ? `（${amt(up[1].s, lang)}）` : ""}`, t, 12, null, t.mut, 1); }
  if (fam === "large") {
    w.addSpacer(12);
    for (const x of up.slice(1, max)) { const row = w.addStack(); row.centerAlignContent(); txt(row, "○  " + (x.s.name || "—"), t, 14, null, t.fg, 1); row.addSpacer(); txt(row, amt(x.s, lang), t, 12, null, t.mut, 1); w.addSpacer(7); }
  }
  w.addSpacer();
  txt(w, L.left(up.length), t, 11, null, t.mut, 1);
  return w;
}

let EMPTY_ADD = null;
const PRI = { high: "#ff5a5a", mid: "#f5c542", low: "#36c97a" };
function pickList(S, param) {
  const td = S.todo || { boards: [] }, boards = td.boards || [];
  const b = boards.find(x => x.id === td.cur) || boards[0];
  const want = param.includes(":") ? param.slice(param.indexOf(":") + 1).trim() : "";
  const lists = b ? (b.lists || []) : [];
  const list = (want && lists.find(l => (l.name || "").trim() === want)) || lists[0];
  return { b, lists, list, isDone: !!(list && lists.length > 1 && list === lists[lists.length - 1]) };
}
function dueLabel(due, lang) {
  if (!due) return null;
  const tk = todayK(), d = kd(due), tm = new Date(); tm.setHours(12); tm.setDate(tm.getDate() + 1);
  if (due === tk) return { s: lang === "en" ? "Today" : "今日", k: "today" };
  if (due === key(tm)) return { s: lang === "en" ? "Tomorrow" : "明日", k: "soon" };
  return { s: `${d.getMonth() + 1}/${d.getDate()}`, k: due < tk ? "over" : "later" };
}
function circleImg(t, size, color, filled) {
  const c = new DrawContext(); c.size = new Size(size, size); c.opaque = false; c.respectScreenScale = true;
  const lw = Math.max(1.6, size * 0.09), r = new Rect(lw / 2, lw / 2, size - lw, size - lw);
  c.setLineWidth(lw); c.setStrokeColor(color); c.strokeEllipse(r);
  if (filled) { c.setFillColor(color); c.fillEllipse(new Rect(size * 0.28, size * 0.28, size * 0.44, size * 0.44)); }
  return c.getImage();
}
function listIcon(t, size, col) {
  const c = new DrawContext(); c.size = new Size(size, size); c.opaque = false; c.respectScreenScale = true;
  c.setFillColor(col ? new Color(col) : t.g1); c.fillEllipse(new Rect(0, 0, size, size));
  c.setFillColor(new Color("#ffffff"));
  const s = size / 28;
  for (let k = 0; k < 3; k++) { const y = (9 + k * 5) * s; c.fillEllipse(new Rect(7 * s, y - 1.3 * s, 2.6 * s, 2.6 * s)); c.fillRect(new Rect(11.5 * s, y - 0.9 * s, 10 * s, 1.8 * s)); }
  return c.getImage();
}
function todoRow(w, t, c, lang, opts) {
  const row = w.addStack(); row.centerAlignContent(); row.spacing = 9;
  const pc = PRI[c.pri] ? new Color(PRI[c.pri]) : t.mut;
  const ci = row.addStack(); ci.size = new Size(opts.cs + 6, opts.cs + 6); ci.centerAlignContent();
  const im = ci.addImage(circleImg(t, opts.cs, pc, opts.done)); im.imageSize = new Size(opts.cs, opts.cs);
  if (opts.doneUrl) ci.url = opts.doneUrl;
  const body = row.addStack(); body.layoutVertically(); body.spacing = 1;
  if (opts.openUrl) body.url = opts.openUrl;
  txt(body, c.t || "—", t, opts.fs, null, opts.done ? t.mut : t.fg, 1);
  if (opts.sub) {
    const parts = [], dl = dueLabel(c.due, lang), ch = c.checks || [];
    if (dl || ch.length) {
      const sub = body.addStack(); sub.spacing = 6;
      if (dl) { const e = txt(sub, dl.s, t, opts.fs - 3, null, dl.k === "over" ? t.red : dl.k === "today" ? t.g1 : t.mut, 1); }
      if (ch.length) txt(sub, `${ch.filter(k => k.d).length}/${ch.length}`, t, opts.fs - 3, null, t.mut, 1);
    }
  }
  row.addSpacer();
  return row;
}
function sep(w, t) { const s = w.addStack(); s.size = new Size(0, 0.6); s.backgroundColor = new Color(t.light ? "#000000" : "#ffffff", 0.12); }
function wTodo(S, fam, param) {
  const t = theme(S), lang = S.lang === "en" ? "en" : "ja", L = TXT[lang], w = base(t);
  const { list, isDone } = pickList(S, param), cards = list ? (list.cards || []) : [];
  const name = list ? (list.name || "ToDo") : "ToDo";
  const run = id => `scriptable:///run/${encodeURIComponent(Script.name())}?done=${encodeURIComponent(id)}`;
  const addUrl = list ? `scriptable:///run/${encodeURIComponent(Script.name())}?add=${encodeURIComponent(list.id)}` : null;
  const plus = (stack, size) => { const p = stack.addStack(); p.size = new Size(size + 8, size + 8); p.centerAlignContent(); p.cornerRadius = (size + 8) / 2; p.backgroundColor = new Color(t.light ? "#000000" : "#ffffff", 0.12); const e = p.addText("+"); e.font = Font.systemFont(size); e.textColor = t.fg; if (addUrl) p.url = addUrl; };
  const openUrl = CFG.app + "#todo";
  if (fam && fam.startsWith("accessory")) { const s = w.addStack(); s.layoutVertically(); txt(s, `${name} ${cards.length}`, t, 13, "bold"); for (const c of cards.slice(0, 2)) txt(s, "○ " + c.t, t, 11, null, t.fg, 1); return w; }
  if (fam === "small") {
    const top = w.addStack(); top.centerAlignContent();
    top.addImage(listIcon(t, 28, list && list.color)).imageSize = new Size(28, 28); top.addSpacer();
    txt(top, String(cards.length), t, 28, "bold", t.fg, 1);
    w.addSpacer(4); txt(w, name, t, 14, "bold", t.g1, 1); w.addSpacer(6);
    if (!cards.length) { txt(w, L.empty, t, 12, null, t.mut, 2); txt(w, L.tapAdd, t, 11, null, t.g1, 1); EMPTY_ADD = addUrl; }
    for (const c of cards.slice(0, 3)) { todoRow(w, t, c, lang, { cs: 13, fs: 12, done: isDone }); w.addSpacer(4); }
    w.addSpacer(); return w;
  }
  if (fam === "medium") {
    const box = w.addStack();
    const left = box.addStack(); left.layoutVertically(); left.size = new Size(92, 0);
    const lt = left.addStack(); lt.centerAlignContent(); lt.addImage(listIcon(t, 30, list && list.color)).imageSize = new Size(30, 30); lt.addSpacer(); if (!isDone) plus(lt, 15); left.addSpacer();
    txt(left, String(cards.length), t, 34, "bold", t.fg, 1); txt(left, name, t, 13, "bold", t.g1, 2);
    box.addSpacer(10);
    const right = box.addStack(); right.layoutVertically();
    if (!cards.length) { right.addSpacer(); txt(right, L.empty, t, 13, null, t.mut, 2); txt(right, L.tapAdd, t, 12, null, t.g1, 1); right.addSpacer(); EMPTY_ADD = addUrl; }
    const max = 4;
    cards.slice(0, max).forEach((c, i) => { if (i) { right.addSpacer(5); sep(right, t); right.addSpacer(5); } todoRow(right, t, c, lang, { cs: 17, fs: 14, sub: false, done: isDone, doneUrl: isDone ? null : run(c.id), openUrl }); });
    if (cards.length > max) { right.addSpacer(4); txt(right, L.more(cards.length - max), t, 11, null, t.mut, 1); }
    right.addSpacer();
    return w;
  }
  const head = w.addStack(); head.centerAlignContent(); head.spacing = 10;
  head.addImage(listIcon(t, 30, list && list.color)).imageSize = new Size(30, 30);
  txt(head, name, t, 19, "bold", t.g1, 1); head.addSpacer(); txt(head, String(cards.length), t, 26, "bold", t.fg, 1); if (!isDone) plus(head, 17);
  w.addSpacer(10);
  if (!cards.length) { txt(w, L.empty, t, 14, null, t.mut); txt(w, L.tapAdd, t, 13, null, t.g1, 1); w.addSpacer(); EMPTY_ADD = addUrl; return w; }
  const max = 7;
  cards.slice(0, max).forEach((c, i) => { if (i) { w.addSpacer(6); sep(w, t); w.addSpacer(6); } todoRow(w, t, c, lang, { cs: 19, fs: 15, sub: true, done: isDone, doneUrl: isDone ? null : run(c.id), openUrl }); });
  if (cards.length > max) { w.addSpacer(6); txt(w, L.more(cards.length - max), t, 12, null, t.mut, 1); }
  w.addSpacer();
  return w;
}

function wMessage(msg, S) {
  const t = theme(S || {}), w = base(t);
  txt(w, "gliiint", t, 14, "bold"); w.addSpacer(6); txt(w, msg, t, 12, null, t.mut, 5); w.addSpacer(); return w;
}

function build(res, fam, param) {
  const S = res.state;
  const lang = S && S.lang === "en" ? "en" : "ja";
  if (!S || (res.needLogin && !S.routines)) return wMessage(TXT[lang].login, S);
  EMPTY_ADD = null;
  const mode = /^todo/i.test(param) ? "todo" : param === "next" ? "next" : "today";
  const w = mode === "todo" ? wTodo(S, fam, param) : mode === "next" ? wNext(S, fam) : wToday(S, fam);
  if (res.stale || res.needLogin) { const s = w.addStack(); txt(s, res.needLogin ? TXT[lang].login : TXT[lang].offline, theme(S), 9, null, theme(S).mut, 2); }
  w.url = EMPTY_ADD || CFG.app + (mode === "todo" ? "#todo" : "#today");
  w.refreshAfterDate = new Date(Date.now() + 15 * 60 * 1000);
  return w;
}

/* ---------------- main ---------------- */
async function main() {
  const q = args.queryParameters || {};
  if (q.add && !config.runsInWidget) {
    const lang = (readCache() || {}).lang === "en" ? "en" : "ja";
    try {
      const r = await promptAdd(q.add, lang);
      if (r) { const n = new Notification(); n.title = "gliiint"; n.body = TXT[lang].addedTo(r.list, r.n); n.sound = null; await n.schedule(); }
    } catch (e) { const n = new Notification(); n.title = "gliiint"; n.body = String(e.message || e); await n.schedule(); }
    return Script.complete();
  }
  if (q.done && !config.runsInWidget) {
    const lang = (readCache() || {}).lang === "en" ? "en" : "ja";
    try {
      const r = await completeCard(q.done);
      const n = new Notification(); n.title = "gliiint";
      n.body = r ? (lang === "en" ? `Done: ${r.title}` : `完了：${r.title}`) : (lang === "en" ? "Card not found" : "カードが見つかりませんでした");
      n.sound = null; await n.schedule();
    } catch (e) { const n = new Notification(); n.title = "gliiint"; n.body = String(e.message || e); await n.schedule(); }
    return Script.complete();
  }
  const raw = String(args.widgetParameter || "today").trim();
  const param = /^todo/i.test(raw) ? raw : raw.toLowerCase();
  if (config.runsInWidget) {
    const res = await loadState(false);
    Script.setWidget(build(res, config.widgetFamily || "medium", param));
    return Script.complete();
  }
  const res = await loadState(true);
  const lang = res.state && res.state.lang === "en" ? "en" : "ja", L = TXT[lang];
  const a = new Alert(); a.title = "gliiint"; L.menu.forEach(m => a.addAction(m)); a.addCancelAction(L.cancel);
  const i = await a.present();
  if (i === 0) await build(res, "medium", "today").presentMedium();
  else if (i === 1) await build(res, "small", "next").presentSmall();
  else if (i === 2) await build(res, "large", "todo").presentLarge();
  else if (i === 3) { if (Keychain.contains(KC_REFRESH)) Keychain.remove(KC_REFRESH); const n = new Alert(); n.title = L.loggedOut; n.addAction("OK"); await n.present(); }
  Script.complete();
}

if (typeof __ROUTINE_TEST__ === "undefined") main();
else module.exports = { enc, completeCard, addCards, pickList, dueLabel, fv, dayTot, upcoming, amt, build, theme, wToday, wNext, wTodo, stepsOn, weekTot, monthTot };
