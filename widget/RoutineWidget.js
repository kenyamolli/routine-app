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
    allDone: "今日のステップはすべて完了", none: "今日の予定はありません", cards: n => `${n} 枚`, empty: "カードはありません",
    more: n => `ほか ${n} 件`, login: "Scriptable でこのスクリプトを一度実行して、ログインしてください。",
    offline: "オフライン表示", wd: ["日", "月", "火", "水", "木", "金", "土"], units: ["分", "秒", "回", "セット", "ページ", "km", "杯", ""],
    menu: ["プレビュー：今日（中）", "プレビュー：次にやること（小）", "プレビュー：ToDo（大）", "ログアウト"], signinTitle: "gliiint にログイン",
    signinMsg: "アプリと同じメールアドレスとパスワードを入力してください。", email: "メールアドレス", password: "パスワード", signin: "ログイン", cancel: "キャンセル", loggedOut: "ログアウトしました"
  },
  en: {
    today: "Today", week: "Week", month: "Month", next: "Up next", then: "Then", left: n => `${n} steps left`,
    allDone: "All steps done for today", none: "Nothing scheduled today", cards: n => `${n} cards`, empty: "No cards",
    more: n => `+${n} more`, login: "Run this script once in Scriptable and sign in.",
    offline: "Offline", wd: ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"], units: ["min", "sec", "reps", "sets", "pages", "km", "cups", ""],
    menu: ["Preview: Today (medium)", "Preview: Up next (small)", "Preview: To-do (large)", "Sign out"], signinTitle: "Sign in to gliiint",
    signinMsg: "Use the same email and password as the app.", email: "Email", password: "Password", signin: "Sign in", cancel: "Cancel", loggedOut: "Signed out"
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

/* ---------------- calculations (same rules as the app) ---------------- */
const pad = n => String(n).padStart(2, "0");
const key = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const kd = k => new Date(k + "T12:00:00");
const todayK = () => key(new Date());
const UNITS = ["min", "sec", "rep", "set", "page", "km", "cup", "none"];
const rDays = r => Array.isArray(r.days) ? r.days : [0, 1, 2, 3, 4, 5, 6];
const sched = (r, k) => rDays(r).includes(kd(k).getDay());
const stepsOn = (r, k) => { const w = kd(k).getDay(); return (r.steps || []).filter(s => !Array.isArray(s.days) || s.days.includes(w)); };
const doneOf = (S, rid, k) => ((S.log || {})[k] || {})[rid] || [];
function dayTot(S, k) {
  let a = 0, b = 0;
  for (const r of S.routines || []) { if (!sched(r, k)) continue; const d = doneOf(S, r.id, k); for (const s of stepsOn(r, k)) { b++; if (d.includes(s.id)) a++; } }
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

function wTodo(S, fam, param) {
  const t = theme(S), lang = S.lang === "en" ? "en" : "ja", L = TXT[lang], w = base(t);
  const td = S.todo || { boards: [] }, b = (td.boards || []).find(x => x.id === td.cur) || (td.boards || [])[0];
  const want = param.includes(":") ? param.slice(param.indexOf(":") + 1).trim() : "";
  const lists = b ? (b.lists || []) : [], list = (want && lists.find(l => (l.name || "").trim() === want)) || lists[0];
  const cards = list ? (list.cards || []) : [];
  if (fam && fam.startsWith("accessory")) { const s = w.addStack(); s.layoutVertically(); txt(s, `${list ? list.name : "ToDo"} ・ ${cards.length}`, t, 13, "bold"); for (const c of cards.slice(0, 2)) txt(s, "・" + c.t, t, 11, null, t.fg, 1); return w; }
  const head = w.addStack(); head.centerAlignContent(); txt(head, list ? list.name : "ToDo", t, fam === "small" ? 15 : 17, "bold", t.fg, 1); head.addSpacer(); txt(head, L.cards(cards.length), t, 11, null, t.mut, 1);
  w.addSpacer(8);
  if (!cards.length) { txt(w, L.empty, t, 13, null, t.mut); w.addSpacer(); return w; }
  const max = fam === "small" ? 4 : fam === "large" ? 11 : 5, tk = todayK();
  for (const c of cards.slice(0, max)) {
    const row = w.addStack(); row.centerAlignContent(); row.spacing = 6;
    const PRI = { high: "#ff5a5a", mid: "#f5c542", low: "#36c97a" };
    const dot = row.addText("●"); dot.font = Font.systemFont(8); dot.textColor = PRI[c.pri] ? new Color(PRI[c.pri]) : c.label ? new Color(c.label) : t.mut;
    txt(row, c.t || "—", t, fam === "small" ? 12 : 14, null, t.fg, 1);
    if (fam !== "small") {
      row.addSpacer();
      const ch = c.checks || [], dn = ch.filter(k => k.d).length;
      if (ch.length) txt(row, `${dn}/${ch.length}`, t, 11, null, t.mut, 1);
      if (c.due) { const d = kd(c.due); txt(row, `${d.getMonth() + 1}/${d.getDate()}`, t, 11, null, c.due < tk ? t.red : c.due === tk ? t.g1 : t.mut, 1); }
    }
    w.addSpacer(fam === "small" ? 4 : 6);
  }
  if (cards.length > max) txt(w, L.more(cards.length - max), t, 11, null, t.mut, 1);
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
  const mode = /^todo/i.test(param) ? "todo" : param === "next" ? "next" : "today";
  const w = mode === "todo" ? wTodo(S, fam, param) : mode === "next" ? wNext(S, fam) : wToday(S, fam);
  if (res.stale || res.needLogin) { const s = w.addStack(); txt(s, res.needLogin ? TXT[lang].login : TXT[lang].offline, theme(S), 9, null, theme(S).mut, 2); }
  w.url = CFG.app + (mode === "todo" ? "#todo" : "#today");
  w.refreshAfterDate = new Date(Date.now() + 15 * 60 * 1000);
  return w;
}

/* ---------------- main ---------------- */
async function main() {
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
else module.exports = { fv, dayTot, upcoming, amt, build, theme, wToday, wNext, wTodo, stepsOn, weekTot, monthTot };
