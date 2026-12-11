// Pirouette sur le téléphone et la tablette (iPhone, iPad, Android…) : tes quiz et tes flashcards, copiés en ligne par ton ordinateur (voir app/sync.py).
// Cette page lit la copie, la garde sur l'appareil (elle marche hors connexion) et envoie chaque réponse en ligne :
// le Mac la reprend à sa prochaine synchro. Rien ne s'écrit jamais dans les quiz ou les cartes depuis ici.
"use strict";

const CONFIG = window.PIROUETTE_CONFIG || {};
// Pas de zoom (comme une app) : Safari sur iPhone et iPad ignore parfois l'interdiction de la page, on bloque donc aussi
// le pincement (gestes iOS) ; le double-tap, lui, est coupé par touch-action (style.css)
for (const ev of ["gesturestart", "gesturechange", "gestureend"]) document.addEventListener(ev, (e) => e.preventDefault(), { passive: false });
const WEB_VERSION = "dev";  // remplacé à la publication (voir .github/workflows/web.yml)
const BLANK = "_____";
const $ = (sel) => document.querySelector(sel);
const app = $("#app");

// ---------- Petit rangement local (IndexedDB : de la place pour des milliers de cartes) ----------
const kv = (() => {
  let db;
  const open = () => db || (db = new Promise((resolve, reject) => {
    const req = indexedDB.open("pirouette", 1);
    req.onupgradeneeded = () => req.result.createObjectStore("kv");
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  }));
  const run = async (mode, fn) => {
    const store = (await open()).transaction("kv", mode).objectStore("kv");
    return new Promise((resolve, reject) => {
      const req = fn(store);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  };
  return {
    get: (key) => run("readonly", (s) => s.get(key)),
    set: (key, value) => run("readwrite", (s) => s.put(value, key)),
    del: (key) => run("readwrite", (s) => s.delete(key)),
  };
})();

// ---------- Dates à l'heure locale (comme sur le Mac) ----------
const pad = (n) => String(n).padStart(2, "0");
const dayOf = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const stamp = (d = new Date()) => `${dayOf(d)}T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
const parseDay = (s) => { if (!s) return null; const [y, m, d] = s.slice(0, 10).split("-").map(Number); return y ? new Date(y, m - 1, d) : null; };
const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
const daysBetween = (a, b) => Math.round((b - a) / 86400000);
const today = () => parseDay(dayOf(new Date()));

// ---------- Répétition espacée : FSRS, la même que sur le Mac (app/srs.py ; tests/test_srs.py vérifie l'accord) ----------
const SRS = { START: 2.5, MAX_INTERVAL: 365, LEGACY: 3, RETENTION: 0.9, DECAY: -0.5, FACTOR: 19 / 81,
  W: [0.4872, 1.4003, 3.7145, 13.8206, 5.1618, 1.2298, 0.8975, 0.031, 1.6474, 0.1367, 1.0461, 2.1072, 0.0793, 0.3246, 1.587, 0.2272, 2.8755] };
const RATINGS = ["again", "hard", "good", "easy"];
const isNew = (card) => !card.reviews;
function dueDate(card, now) {
  const due = parseDay(card.due);
  if (due) return due;
  if (card.status === "known") return addDays(parseDay(card.last_reviewed) || now, SRS.LEGACY);
  return now;
}
const isDue = (card, now) => dueDate(card, now) <= now;
const clampD = (d) => Math.min(10, Math.max(1, d));
// [stabilité, difficulté], ou null si la carte n'a jamais été vue (une carte d'avant FSRS est convertie)
function memory(card) {
  if (!card.reviews) return null;
  if (card.stability != null) return [Number(card.stability), Number(card.difficulty || SRS.W[4])];
  let interval = card.interval;
  if (interval == null) interval = card.status === "known" ? SRS.LEGACY : 0;
  return [Math.max(0.5, Number(interval)), clampD(5 + (SRS.START - Number(card.ease ?? SRS.START)) * 4)];
}
function retrievability(card, now) {
  const state = memory(card);
  if (!state) return 0;
  const last = parseDay(card.last_reviewed) || now;
  return Math.pow(1 + SRS.FACTOR * Math.max(0, daysBetween(last, now)) / state[0], SRS.DECAY);
}
function afterReview(card, rating, now) {
  const W = SRS.W, g = RATINGS.indexOf(rating) + 1, state = memory(card);
  if (!state) return [W[g - 1], clampD(W[4] - (g - 3) * W[5])];
  const [s, d] = state, r = retrievability(card, now);
  const newD = clampD(W[7] * W[4] + (1 - W[7]) * (d - W[6] * (g - 3)));
  const newS = g === 1
    ? Math.min(s, W[11] * Math.pow(d, -W[12]) * (Math.pow(s + 1, W[13]) - 1) * Math.exp(W[14] * (1 - r)))
    : s * (1 + Math.exp(W[8]) * (11 - d) * Math.pow(s, -W[9]) * (Math.exp(W[10] * (1 - r)) - 1) * (g === 2 ? W[15] : 1) * (g === 4 ? W[16] : 1));
  return [Math.max(0.1, newS), newD];
}
// (arrondi « au pair » comme Python, pour que le téléphone et le Mac donnent le même jour)
function roundEven(x) { const r = Math.round(x); return Math.abs(x % 1) === 0.5 && r % 2 ? r - 1 : r; }
const daysFor = (stability) => Math.max(1, Math.min(SRS.MAX_INTERVAL, roundEven(stability / SRS.FACTOR * (Math.pow(SRS.RETENTION, 1 / SRS.DECAY) - 1))));
function intervals(card, now = parseDay(dayOf(new Date()))) {
  const [hard, g, easy] = ["hard", "good", "easy"].map((r) => daysFor(afterReview(card, r, now)[0]));
  const good = Math.max(g, hard);
  return { again: 0, hard, good, easy: Math.max(easy, good) };
}
function examCap(days, now, exam) {
  if (!exam || days <= 0) return days;
  const left = daysBetween(now, exam);
  if (left <= 0) return left > -7 ? 1 : days;
  if (left <= 14) return Math.min(days, Math.max(1, Math.round(left / 3)));
  return Math.min(days, left - 1);
}
function schedule(card, rating, at, exam) {
  const when = new Date(at);
  const now = parseDay(dayOf(when));
  const [stability, difficulty] = afterReview(card, rating, now);
  const days = examCap(intervals(card, now)[rating], now, exam ? parseDay(exam) : null);
  if (rating === "again") card.lapses = (card.lapses || 0) + (isNew(card) ? 0 : 1);
  Object.assign(card, {
    status: rating === "again" ? "review" : "known", stability: Math.round(stability * 1e4) / 1e4, difficulty: Math.round(difficulty * 1e4) / 1e4,
    interval: days, due: dayOf(addDays(now, days)), reviews: (card.reviews || 0) + 1, last_reviewed: at, last_rating: rating,
  });
}

// ---------- Réponses tapées : justes à quelques détails près (comme sur le Mac) ----------
function normalize(s) {
  return String(s).normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ")
    .replace(/\b(le|la|les|l|un|une|des|du|de|d|the|a|an)\b/g, " ").replace(/\s+/g, " ").trim();
}
function editDistance(a, b) {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    row = next;
  }
  return row[b.length];
}
function typedIsRight(given, expected) {
  const a = normalize(given), b = normalize(expected);
  return a === b || (b.length >= 5 && editDistance(a, b) <= Math.floor(b.length / 6));
}

// ---------- Texte ----------
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const rich = (s) => esc(s).replace(/\*\*(.+?)\*\*/g, "<b>$1</b>").replace(/\n/g, "<br>");
const plural = (n, one, many) => `${n} ${n > 1 ? many : one}`;
const shuffle = (list) => { const a = [...list]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const uuid = () => (crypto.randomUUID ? crypto.randomUUID() : "10000000-1000-4000-8000-100000000000".replace(/[018]/g,
  (c) => (c ^ (crypto.getRandomValues(new Uint8Array(1))[0] & (15 >> (c / 4)))).toString(16)));
const COLORS = ["#B4532A", "#5B7A99", "#6E8B6A", "#8E7499", "#A88A5C", "#4F8A8B", "#A0606E", "#8A8A45", "#5F649C", "#7D6B5D"];
const colorOf = (course) => COLORS[(Number.isInteger(course?.color) ? course.color : 0) % COLORS.length];
function toast(text) {
  const box = $("#toast");
  box.textContent = text;
  box.hidden = false;
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => { box.hidden = true; }, 3200);
}
const ICON = {
  grid: '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.9"><rect x="4" y="4" width="7" height="7" rx="1.5"/><rect x="13" y="4" width="7" height="7" rx="1.5"/><rect x="4" y="13" width="7" height="7" rx="1.5"/><rect x="13" y="13" width="7" height="7" rx="1.5"/></svg>',
  back: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  close: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg>',
  down: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  chevron: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 5l7 7-7 7" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  sync: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 11a8 8 0 0 0-14.3-4.9L4 8M4 4v4h4M4 13a8 8 0 0 0 14.3 4.9L20 16m0 4v-4h-4" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
};

// ---------- En ligne (Supabase, sans bibliothèque) ----------
const S = { session: null, owner: null, docs: null, hashes: {}, outbox: [], log: [], remote: [], lastSync: null, syncing: false };

async function request(path, { method = "GET", body, auth = true, headers = {}, params } = {}) {
  if (!CONFIG.url || !CONFIG.key) throw new Error("Cette page n'est pas encore branchée au service en ligne.");
  const url = new URL(CONFIG.url.replace(/\/$/, "") + path);
  for (const [k, v] of Object.entries(params || {})) url.searchParams.set(k, v);
  const h = { apikey: CONFIG.key, "Content-Type": "application/json", ...headers };
  if (auth) h.Authorization = `Bearer ${await token()}`;
  let res;
  try {
    res = await fetch(url, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body) });
  } catch {
    throw Object.assign(new Error("Pas de connexion"), { offline: true });
  }
  const text = await res.text();
  const data = text ? (() => { try { return JSON.parse(text); } catch { return text; } })() : null;
  if (!res.ok) {
    const message = (data && (data.message || data.msg || data.error_description)) || `Erreur ${res.status}`;
    throw Object.assign(new Error(message), { status: res.status });
  }
  return data;
}
async function keepSession(data) {
  S.session = { access_token: data.access_token, refresh_token: data.refresh_token,
    expires_at: Math.floor(Date.now() / 1000) + (data.expires_in || 3600), user_id: data.user?.id || S.session?.user_id };
  await kv.set("session", S.session);
}
async function token() {
  if (!S.session) throw new Error("Pas encore jumelé");
  if (S.session.expires_at - 60 > Date.now() / 1000) return S.session.access_token;
  try {
    await keepSession(await request("/auth/v1/token?grant_type=refresh_token", { method: "POST", auth: false,
      body: { refresh_token: S.session.refresh_token } }));
  } catch (err) {
    if (err.status === 400 || err.status === 401) await forget("Ta connexion a expiré : jumelle à nouveau cet appareil depuis ton ordinateur.");
    throw err;
  }
  return S.session.access_token;
}
function deviceName() {
  const ua = navigator.userAgent;
  if (/iPad/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)) return "iPad";
  if (/iPhone/.test(ua)) return "iPhone";
  if (/Android/.test(ua)) return "Android";
  return "Navigateur";
}
async function pair(code) {
  if (!S.session) await keepSession(await request("/auth/v1/signup", { method: "POST", auth: false, body: { data: {} } }));
  S.owner = await request("/rest/v1/rpc/sync_pair", { method: "POST", body: { pair_code: code.replace(/[^a-z0-9]/gi, "").toUpperCase(), device_name: deviceName() } });
  await kv.set("owner", S.owner);
  await syncNow({ quiet: true });
}
async function forget(message) {
  for (const key of ["session", "owner", "docs", "hashes", "remote", "outbox", "log", "lastSync"]) await kv.del(key);
  Object.assign(S, { session: null, owner: null, docs: null, hashes: {}, outbox: [], log: [], remote: [], lastSync: null });
  if (message) toast(message);
  route();
}

// Synchro : d'abord envoyer les réponses en attente, puis relire ce qui a changé sur le Mac
async function syncNow({ quiet = false } = {}) {
  if (!S.owner || S.syncing) return;
  S.syncing = true;
  document.body.classList.add("syncing");
  try {
    if (S.outbox.length) {
      await request("/rest/v1/sync_events", { method: "POST", params: { on_conflict: "id" },
        headers: { Prefer: "resolution=ignore-duplicates,return=minimal" },
        body: S.outbox.map((e) => ({ id: e.id, owner: S.owner, kind: e.kind, payload: e.payload })) });
      S.outbox = [];
      await kv.set("outbox", S.outbox);
    }
    const list = await request("/rest/v1/sync_docs", { params: { select: "kind,id,hash" } });
    const docs = S.docs || { meta: null, deck: {}, quiz: {} };
    const wanted = list.filter((r) => S.hashes[`${r.kind}:${r.id}`] !== r.hash);
    for (const kind of ["meta", "deck", "quiz"]) {
      const ids = wanted.filter((r) => r.kind === kind).map((r) => r.id);
      for (let i = 0; i < ids.length; i += 30) {
        const rows = await request("/rest/v1/sync_docs", { params: { select: "kind,id,hash,data", kind: `eq.${kind}`,
          id: `in.(${ids.slice(i, i + 30).join(",")})` } });
        for (const row of rows) {
          if (kind === "meta") docs.meta = row.data; else docs[kind][row.id] = row.data;
          S.hashes[`${kind}:${row.id}`] = row.hash;
        }
      }
    }
    const present = new Set(list.map((r) => `${r.kind}:${r.id}`));
    for (const kind of ["deck", "quiz"]) {
      for (const id of Object.keys(docs[kind])) {
        if (!present.has(`${kind}:${id}`)) { delete docs[kind][id]; delete S.hashes[`${kind}:${id}`]; }
      }
    }
    S.remote = await request("/rest/v1/sync_events", { params: { select: "id,kind,payload" } });
    S.docs = docs;
    S.lastSync = new Date().toISOString();
    await Promise.all([kv.set("docs", docs), kv.set("hashes", S.hashes), kv.set("remote", S.remote), kv.set("lastSync", S.lastSync)]);
    view = null;
    if (!quiet && !session) route();
  } catch (err) {
    if (!err.offline && !quiet) toast(err.message);
    if (err.status === 401 || err.status === 403) await forget("Cet appareil n'est plus jumelé : refais-le depuis ton ordinateur.");
  } finally {
    S.syncing = false;
    document.body.classList.remove("syncing");
    refreshSyncLine();
  }
}

// Une réponse : gardée ici (rejouée tant que le Mac ne l'a pas reprise), et envoyée dès qu'il y a du réseau
async function addEvent(kind, payload) {
  const event = { id: uuid(), kind, payload: { ...payload, at: stamp() } };
  S.outbox.push(event);
  S.log.push(event);
  const since = stamp(addDays(new Date(), -4));
  S.log = S.log.filter((e) => e.payload.at >= since);
  view = null;
  await Promise.all([kv.set("outbox", S.outbox), kv.set("log", S.log)]);
  clearTimeout(addEvent.timer);
  addEvent.timer = setTimeout(() => syncNow({ quiet: true }), 1500);
}

// La copie du Mac + les réponses pas encore reprises par le Mac (les siennes et celles de l'autre appareil)
let view = null;
function current() {
  if (view) return view;
  const v = structuredClone(S.docs || { meta: null, deck: {}, quiz: {} });
  const seen = new Set();
  const events = [...S.remote, ...S.log, ...S.outbox].filter((e) => !seen.has(e.id) && seen.add(e.id))
    .sort((a, b) => String(a.payload.at).localeCompare(String(b.payload.at)));
  const exams = Object.fromEntries((v.meta?.courses || []).map((c) => [c.id, c.exam]));
  for (const { kind, payload: p } of events) {
    if (kind === "card") {
      const card = v.deck[p.course_id]?.cards.find((c) => c.id === p.card_id);
      if (card && (card.last_reviewed || "") < p.at) schedule(card, p.rating, p.at, exams[p.course_id]);
    } else if (kind === "answers") {
      const quiz = v.quiz[p.quiz_id];
      if (!quiz) continue;
      const stats = quiz.stats || (quiz.stats = {});
      for (const a of p.answers || []) {
        const stat = stats[a.index] || (stats[a.index] = { right: 0, wrong: 0 });
        if ((stat.date || "") >= p.at) continue;
        stat[a.correct ? "right" : "wrong"] += 1;
        Object.assign(stat, { last: a.correct, date: p.at });
      }
    } else if (kind === "attempt") {
      const quiz = v.quiz[p.quiz_id];
      if (quiz && !(quiz.attempts || []).some((t) => t.date === p.at)) (quiz.attempts || (quiz.attempts = [])).push({ date: p.at, score: p.score, total: p.total });
    }
  }
  // Nouvelles cartes déjà vues aujourd'hui (sur le Mac, ou ici en attendant le Mac) : pour le quota du jour
  const day = dayOf(new Date());
  v.newToday = Object.values(v.meta?.activity?.[day] || {}).reduce((n, c) => n + (c.new || 0), 0)
    + [...S.remote, ...S.outbox].filter((e) => e.kind === "card" && e.payload.new && e.payload.at.startsWith(day)).length;
  return (view = v);
}

// ---------- Ce qu'il y a à réviser ----------
function courses() {
  const v = current();
  const archived = new Set((v.meta?.folders || []).filter((f) => f.archived).map((f) => f.id));
  return (v.meta?.courses || []).map((c) => ({ ...c, archived: archived.has(c.folder_id) }));
}
function todayCards(courseIds) {
  const v = current(), now = today();
  const due = [], fresh = [];
  let needed = 0;
  for (const course of courses()) {
    if (courseIds ? !courseIds.includes(course.id) : course.archived) continue;
    const cards = v.deck[course.id]?.cards || [];
    const examDays = course.exam ? daysBetween(now, parseDay(course.exam)) : null;
    const mine = [];
    for (const card of cards) {
      // Déjà revue aujourd'hui (même ratée) : comptée comme faite ; ratée, elle revient demain
      if (String(card.last_reviewed || "").startsWith(dayOf(new Date()))) continue;
      const item = { course, card, exam: examDays > 0 ? examDays : 9999 };
      if (isNew(card) && card.status !== "known") mine.push(item);
      else if (isDue(card, now)) due.push(item);
    }
    fresh.push(...mine);
    if (examDays > 0 && examDays <= 90 && mine.length) needed += Math.ceil(mine.length / Math.max(1, examDays - 2));
  }
  due.sort((a, b) => dueDate(a.card, now) - dueDate(b.card, now));
  fresh.sort((a, b) => a.exam - b.exam);
  const quota = Math.max(0, Math.max(v.meta?.new_per_day ?? 20, needed) - v.newToday);
  return [...due, ...fresh.slice(0, quota)];
}
function quizzesOf(courseId) {
  return Object.values(current().quiz).filter((q) => q.course_id === courseId)
    .sort((a, b) => String(b.created_at || "").localeCompare(String(a.created_at || "")));
}
// L'avancée globale d'une matière (★), comme sur l'ordinateur (« Prêt pour les partiels ? ») : chaque carte et chaque
// question compte ; acquise 1, en cours 0,6, difficile 0,25 ; question réussie 1 (0,7 si plus souvent ratée), ratée 0,2
function mastery(courseId) {
  const cards = current().deck[courseId]?.cards || [];
  let score = 0, items = 0;
  for (const c of cards) {
    items += 1;
    score += c.status === "known" || (c.interval || 0) >= 21 ? 1 : !c.reviews ? 0 : isWeak(c) ? 0.25 : 0.6;
  }
  for (const quiz of quizzesOf(courseId)) {
    quiz.questions.forEach((q, i) => {
      const st = quiz.stats?.[i];
      items += 1;
      score += !st ? 0 : st.last === false ? 0.2 : (st.right || 0) >= (st.wrong || 0) ? 1 : 0.7;
    });
  }
  return { cards: items, pct: items ? Math.round((100 * score) / items) : 0 };
}

// ---------- Écrans ----------
let session = null;  // séance en cours (cartes ou quiz)

function route() {
  if (!CONFIG.url) return renderMissing();
  if (!S.owner) return renderPair();
  if (session) return;  // une séance ne se coupe pas toute seule
  const [, page, id, sub] = location.hash.replace(/^#\/?/, "#/").split("/");
  if (page === "m" && id) renderSubject(decodeURIComponent(id), sub || "");
  else if (page === "matieres") renderSubjects();
  else if (page === "reglages") renderSettings();
  else if (page === "planning" && revMode()) renderPlanning();
  else renderHome();
  tabBar(page === "m" || page === "matieres" ? "matieres" : page === "reglages" ? "reglages" : page === "planning" && revMode() ? "planning" : "");
}

// La barre du bas, comme les apps de l'iPhone : Aujourd'hui · Matières · Réglages (cachée pendant une séance)
const TAB_ICONS = {
  "": '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"><circle cx="12" cy="12" r="4"/><path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4"/></svg>',
  planning: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><rect x="3.5" y="5" width="17" height="15" rx="3"/><path d="M3.5 10h17M8 3v4M16 3v4"/></svg>',
  matieres: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round"><rect x="3.5" y="3.5" width="7" height="7" rx="2"/><rect x="13.5" y="3.5" width="7" height="7" rx="2"/><rect x="3.5" y="13.5" width="7" height="7" rx="2"/><rect x="13.5" y="13.5" width="7" height="7" rx="2"/></svg>',
  reglages: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"><path d="M4 7h10M18 7h2M4 17h4M12 17h8"/><circle cx="16" cy="7" r="2.2"/><circle cx="10" cy="17" r="2.2"/></svg>',
};
function tabBar(on) {
  let bar = $("#tabbar");
  if (!bar) {
    bar = Object.assign(document.createElement("nav"), { id: "tabbar", className: "tabbar" });
    document.body.append(bar);
  }
  const show = Boolean(S.owner && CONFIG.url && !session && S.docs?.meta);
  bar.hidden = !show;
  document.body.classList.toggle("with-tabbar", show);
  const tabs = [["", "Aujourd'hui"], ...(revMode() ? [["planning", "Planning"]] : []), ["matieres", "Matières"], ["reglages", "Réglages"]];
  bar.style.setProperty("--tabs", String(tabs.length));
  bar.innerHTML = tabs.map(([t, label]) =>
    `<a href="#/${t}" class="${t === on ? "on" : ""}" ${t === on ? 'aria-current="page"' : ""}>${TAB_ICONS[t]}<span>${label}</span></a>`).join("");
}
window.addEventListener("hashchange", () => { if (session) endSession(false); route(); });

// Glisser vers la droite (au doigt, ou à deux doigts sur le trackpad d'un iPad) : page précédente. Une petite flèche
// apparaît au bord gauche et suit le geste. Jamais pendant une séance ou un quiz, ni sur l'accueil, ni dans une zone
// qui défile de côté. Dans Safari (pas l'app sur l'écran d'accueil), le bord gauche reste au geste de Safari.
const swipeBack = { x: 0, done: false, idle: null, el: null, t: null };
const standalone = () => navigator.standalone || matchMedia("(display-mode: standalone)").matches;
function sideScroller(el) {
  for (; el && el !== document.body; el = el.parentElement) {
    if (el.scrollWidth > el.clientWidth + 1 && el.scrollLeft > 0 && /auto|scroll/.test(getComputedStyle(el).overflowX)) return true;
  }
  return false;
}
const canSwipeBack = (target) => !session && location.hash.replace(/^#\/?/, "") !== "" && !sideScroller(target);
function showSwipeBack(progress) {
  if (!swipeBack.el) {
    swipeBack.el = Object.assign(document.createElement("div"), { className: "swipe-back", textContent: "‹" });
    swipeBack.el.setAttribute("aria-hidden", "true");
    document.body.append(swipeBack.el);
  }
  swipeBack.el.style.setProperty("--p", Math.max(0, Math.min(1, progress)).toFixed(3));
  swipeBack.el.classList.toggle("ready", progress >= 1);
}
function goBackBySwipe() {
  swipeBack.done = true;
  history.back();
  setTimeout(() => showSwipeBack(0), 180);
}
addEventListener("touchstart", (e) => {
  const t = e.touches[0];
  swipeBack.t = e.touches.length === 1 && (standalone() || t.clientX > 30) && canSwipeBack(e.target)
    ? { x: t.clientX, y: t.clientY, side: null } : null;
}, { passive: true });
addEventListener("touchmove", (e) => {
  const start = swipeBack.t;
  if (!start) return;
  const dx = e.touches[0].clientX - start.x, dy = e.touches[0].clientY - start.y;
  if (!start.side && Math.hypot(dx, dy) > 10) start.side = Math.abs(dx) > Math.abs(dy) * 1.5 && dx > 0;  // un vrai geste de côté ?
  if (start.side) showSwipeBack(dx / 110);
  else if (start.side === false) swipeBack.t = null;  // on fait défiler la page : rien à voir
}, { passive: true });
addEventListener("touchend", (e) => {
  const start = swipeBack.t;
  swipeBack.t = null;
  if (!start?.side) return;
  if (e.changedTouches[0].clientX - start.x >= 110) goBackBySwipe();
  else showSwipeBack(0);
});
addEventListener("touchcancel", () => { swipeBack.t = null; showSwipeBack(0); });
addEventListener("wheel", (e) => {
  const reset = () => { swipeBack.x = 0; swipeBack.done = false; showSwipeBack(0); };
  clearTimeout(swipeBack.idle);
  swipeBack.idle = setTimeout(reset, 220);  // le geste (et son élan) fini, on repart de zéro
  if (swipeBack.done) return;
  if (e.ctrlKey || !canSwipeBack(e.target)) { if (swipeBack.x) reset(); return; }
  if (Math.abs(e.deltaX) <= Math.abs(e.deltaY)) return;
  swipeBack.x = Math.min(0, swipeBack.x + e.deltaX);  // doigts vers la droite = deltaX négatif
  showSwipeBack(-swipeBack.x / 160);
  if (-swipeBack.x >= 160) goBackBySwipe();
}, { passive: true });

function renderMissing() {
  app.innerHTML = `<section class="center-page"><div class="logo-tile">${logoSvg()}</div>
    <h1>Pirouette</h1><p class="muted">Cette version n'est pas branchée au service en ligne.</p></section>`;
}

function logoSvg() {
  return '<img src="icon.svg" alt="" width="92" height="92">';
}

function renderPair() {
  const fromLink = (location.hash.match(/jumeler=([A-Z0-9-]+)/i) || [])[1] || "";
  const ios = /iPhone|iPad/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
  const installed = navigator.standalone || matchMedia("(display-mode: standalone)").matches;
  const pretty = fromLink.replace(/[^a-z0-9]/gi, "").toUpperCase();
  app.innerHTML = `<section class="center-page pair">
    <div class="logo-tile">${logoSvg()}</div>
    <h1>Pirouette</h1>
    <p class="lead">Tes quiz et tes flashcards, aussi ici.</p>
    ${ios && !installed ? `<div class="install">
      <b>D'abord, ajoute Pirouette à ton écran d'accueil</b>
      <ol><li>Touche <span class="share-ic" aria-label="Partager">${shareIcon()}</span> en bas de Safari</li>
      <li>Puis « Sur l'écran d'accueil »</li>
      <li>Ouvre Pirouette depuis l'écran d'accueil et tape ce code${pretty ? " :" : ""}</li></ol>
      ${pretty ? `<div class="big-code">${esc(pretty)}</div>` : ""}
      <button class="link" type="button" id="here">Ou continuer dans Safari</button>
    </div>` : ""}
    ${/Android/.test(navigator.userAgent) && !installed ? `<p class="muted small android-tip">Astuce : menu <b>⋮</b> › <b>Installer l'application</b>
      pour avoir Pirouette sur ton écran d'accueil.</p>` : ""}
    <form class="pair-form" id="pair-form" ${ios && !installed ? "hidden" : ""}>
      <label for="code">Le code affiché sur ton ordinateur</label>
      <input id="code" autocomplete="one-time-code" autocapitalize="characters" spellcheck="false" placeholder="ABCD1234" value="${esc(pretty)}" maxlength="12">
      <button class="primary" type="submit">Jumeler</button>
      <p class="muted small">Sur ton ordinateur : Pirouette › Réglages › Téléphone et tablette › Ajouter un téléphone ou une tablette.</p>
    </form>
  </section>`;
  $("#here")?.addEventListener("click", () => { $(".install").hidden = true; $("#pair-form").hidden = false; });
  $("#pair-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const button = e.target.querySelector("button");
    button.disabled = true;
    button.textContent = "Un instant…";
    try {
      await pair($("#code").value);
      history.replaceState(null, "", location.pathname);
      toast("C'est jumelé !");
      route();
    } catch (err) {
      toast(err.offline ? "Pas de connexion à internet." : err.message);
      button.disabled = false;
      button.textContent = "Jumeler";
    }
  });
}
const shareIcon = () => '<svg viewBox="0 0 24 24"><path d="M12 15V3m0 0L8 7m4-4 4 4M6 11H5v10h14V11h-1" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>';

function hello(name) {
  const h = new Date().getHours();
  const word = h >= 18 || h < 4 ? "Bonsoir" : "Bonjour";
  return name ? `${word}, ${esc(name.split(" ")[0])}` : word;
}
function syncLine() {
  if (!S.lastSync) return "Pas encore synchronisé";
  const minutes = Math.round((Date.now() - new Date(S.lastSync)) / 60000);
  const when = minutes < 1 ? "à l'instant" : minutes < 60 ? `il y a ${minutes} min` : minutes < 1440 ? `il y a ${Math.round(minutes / 60)} h`
    : `il y a ${plural(Math.round(minutes / 1440), "jour", "jours")}`;
  const waiting = S.outbox.length ? ` · ${plural(S.outbox.length, "réponse", "réponses")} à envoyer` : "";
  return `Synchronisé ${when}${waiting}`;
}
function refreshSyncLine() {
  const line = $("#sync-line");
  if (line) line.textContent = syncLine();
}

// ---------- Aujourd'hui : une seule séance, préparée pour toi (cartes du jour + quelques questions, toutes matières) ----------
const DAILY_QUESTIONS = 7;
function dailyQuestions(n = DAILY_QUESTIONS, skip = new Set()) {
  // Jamais posées ou ratées la dernière fois d'abord, dans les matières non archivées (sans celles de `skip`)
  const active = new Set(courses().filter((c) => !c.archived).map((c) => c.id));
  const pool = Object.values(current().quiz).filter((q) => active.has(q.course_id))
    .flatMap((quiz) => asQuestions(quiz).filter((q) => !skip.has(`${quiz.id}:${q.index}`))
      .map((q) => ({ q, last: quiz.stats?.[q.index]?.last })));
  return shuffle(pool).sort((a, b) => (a.last === true) - (b.last === true)).slice(0, n).map((x) => x.q);
}
// Les cartes, et une question toutes les quelques cartes
// ---------- Séries (30 par défaut) : la séance du jour, puis autant de séries d'entraînement qu'on veut ----------
// La séance du jour garde ses 7 questions et s'arrête à la taille d'une série (le reste des cartes passe dans la série suivante).
// Une série d'entraînement reprend ce qu'il reste du jour, puis des cartes à consolider et des questions de tout le
// semestre, jamais posées ou ratées d'abord ; rien de ce qui a déjà été vu depuis l'ouverture de l'app ne revient.
const SERIES_DEFAULT = 30;  // « Taille de la révision du jour » des Réglages de l'ordinateur, sinon 30
const seriesSize = () => Math.max(10, Number(current().meta?.daily_size) || SERIES_DEFAULT);
const seenInSeries = new Set();  // « carte:<id> » et « <quiz>:<index> » déjà vus depuis l'ouverture de l'app
function dailySeries() {
  const cards = todayCards();
  const questions = dailyQuestions(Math.max(0, DAILY_QUESTIONS - questionsDoneToday()));
  return { cards: cards.slice(0, Math.max(0, seriesSize() - questions.length)), questions, left: cards.length + questions.length };
}
function practiceSeries() {
  const fresh = (x) => !seenInSeries.has(`carte:${x.card.id}`);
  const due = todayCards().filter(fresh);
  const dueIds = new Set(due.map((x) => x.card.id));
  const toConsolidate = shuffle(courses().filter((c) => !c.archived).flatMap((course) => (current().deck[course.id]?.cards || [])
    .filter((card) => !dueIds.has(card.id) && (isWeak(card) || card.status !== "known")).map((card) => ({ course, card })))).filter(fresh);
  const questionSkip = new Set([...seenInSeries].filter((k) => !k.startsWith("carte:")));
  // Au moins un tiers de questions quand il y en a ; les cartes complètent
  const size = seriesSize();
  const questions = dailyQuestions(size, questionSkip);
  const cards = [...due, ...toConsolidate].slice(0, size - Math.min(questions.length, Math.round(size / 3)));
  return interleave(cards, questions.slice(0, size - cards.length));
}
function rememberSeries(list) {
  for (const x of list) seenInSeries.add(x.kind === "card" ? `carte:${x.card.id}` : `${x.q.quiz_id}:${x.q.index}`);
}
function startPractice() {
  const list = practiceSeries();
  if (!list.length) return toast("Tu as tout vu : bravo !");
  startSession(list, { title: "Série d'entraînement", free: true, series: true });
}
function interleave(cards, questions) {
  const list = cards.map((x) => ({ kind: "card", ...x }));
  const step = Math.max(2, Math.floor((cards.length + questions.length) / Math.max(1, questions.length)));
  questions.forEach((q, i) => list.splice(Math.min(list.length, (i + 1) * step - 1), 0, { kind: "q", q }));
  return list;
}
// Questions de quiz déjà répondues aujourd'hui : la révision du jour en pose DAILY_QUESTIONS, pas une de plus
function questionsDoneToday() {
  const day = dayOf(new Date());
  const meta = Object.values(current().meta?.activity?.[day] || {}).reduce((n, c) => n + (c.questions || 0), 0);
  const pending = [...S.remote, ...S.outbox].filter((e) => e.kind === "answers" && e.payload.at?.startsWith(day))
    .reduce((n, e) => n + (e.payload.answers || []).length, 0);
  return meta + pending;
}
function doneToday() {
  const day = dayOf(new Date());
  const meta = Object.values(current().meta?.activity?.[day] || {}).reduce((n, c) => n + (c.cards || 0) + (c.questions || 0), 0);
  const pending = [...S.remote, ...S.outbox].filter((e) => e.payload.at?.startsWith(day))
    .reduce((n, e) => n + (e.kind === "card" ? 1 : e.kind === "answers" ? (e.payload.answers || []).length : 0), 0);
  return meta + pending;
}
// Cartes déjà revues aujourd'hui dans une matière (le Mac les a comptées, ou elles attendent d'être envoyées)
function cardsDoneToday(courseId) {
  const day = dayOf(new Date());
  const meta = current().meta?.activity?.[day]?.[courseId]?.cards || 0;
  const pending = [...S.remote, ...S.outbox].filter((e) => e.kind === "card" && e.payload.course_id === courseId && e.payload.at?.startsWith(day)).length;
  return Math.max(0, meta) + pending;
}
// Le rond d'une matière : l'avancement de la révision du jour (en %, ✓ quand c'est fait) ;
// la pastille « ★ 34 % » : la part de cartes acquises (touchée, elle dit « acquis » et prend la couleur de la matière)
function dayRing(courseId) {
  const left = todayCards([courseId]).length, done = cardsDoneToday(courseId);
  const pct = left ? Math.round((100 * done) / (done + left)) : 100;
  return { pct, left, text: left ? `${pct}%` : "✓" };
}
const acqPill = (m) => (m.cards ? `<span class="acq-pill" role="button" tabindex="0" aria-label="Avancée : ${m.pct} %"><span class="acq-star">★</span> ${m.pct} %<span class="acq-word">&nbsp;acquis</span></span>` : "");
document.addEventListener("click", (e) => {
  const pill = e.target.closest(".acq-pill");
  if (!pill) return;
  e.preventDefault();  // dans la ligne d'une matière : la pastille s'ouvre, sans ouvrir la matière
  e.stopPropagation();
  pill.classList.toggle("open");
}, true);

// ---------- Mode révision (Réglages) : l'accueil suit la file des révisions de l'ordinateur (quel cours réviser,
// avec ses quiz), un onglet Planning montre la semaine. Désactivé : l'accueil d'avant (la séance de cartes du jour).
const revMode = () => { try { return localStorage.getItem("pirouette.revMode") !== "off"; } catch { return true; } };

// ---------- Les révisions de cours (comme l'accueil de l'ordinateur) ----------
// L'ordinateur envoie la file du jour (à leur heure, avec les cartes et les questions de chaque révision) et les trois
// suivantes. Une révision faite ici devient un évènement « revision », repris par l'ordinateur à la synchro.
function revisionsToday() {
  const r = current().meta?.revisions;
  if (!r || r.day !== dayOf(new Date())) return null;  // pas encore la file d'aujourd'hui : l'ordinateur l'enverra
  const key = (x) => `${x.course_id}:${x.file_id}`;
  const doneHere = new Set([...S.remote, ...S.log, ...S.outbox].filter((e) => e.kind === "revision" && String(e.payload.at).startsWith(r.day))
    .map((e) => key(e.payload)));
  return { pending: r.today.filter((x) => !doneHere.has(key(x))), done: [...r.done, ...r.today.filter((x) => doneHere.has(key(x)))], next: r.next || [] };
}
const hm = (iso) => (iso ? iso.slice(11, 16) : "");
function revisionItems(r) {
  const v = current();
  const course = courses().find((c) => c.id === r.course_id) || { id: r.course_id, name: r.course };
  const deck = v.deck[r.course_id]?.cards || [];
  const cards = (r.cards || []).map((id) => deck.find((c) => c.id === id)).filter(Boolean).map((card) => ({ course, card }));
  const questions = (r.questions || []).map(([quizId, index]) => v.quiz[quizId] && asQuestions(v.quiz[quizId]).find((q) => q.index === index)).filter(Boolean);
  return interleave(shuffle(cards), shuffle(questions));  // comme sur l'ordinateur : 20 à 25 cartes et questions mêlées
}
const revLabel = (r) => (r.title && r.title.trim().toLowerCase() !== String(r.course || "").trim().toLowerCase() ? `${r.course} · ${r.title}` : r.course);
const hasQuiz = (r) => Boolean(r.questions?.length || r.cards?.length);  // de quoi faire la révision (cartes ou questions)
// Valider une révision sans quiz (relue, exercices faits) : l'ordinateur la compte à la synchro et prévoit la suivante
async function validateRevision(r, score = null) {
  await addEvent("revision", { course_id: r.course_id, file_id: r.file_id, extra: Boolean(r.extra), score });
  toast("Révision validée");
  route();
}
function askRevRating(r) {
  const box = $("#rev-actions");
  box.innerHTML = `<p class="muted">Tes exercices, c'était…</p><div class="rate-row">
    <button class="ghost" type="button" data-rate="0.4">Difficile</button><button class="ghost" type="button" data-rate="0.75">Moyen</button>
    <button class="primary" type="button" data-rate="1">Facile</button></div><p class="muted small">Difficile : on y revient demain.</p>`;
  box.querySelectorAll("[data-rate]").forEach((b) => b.addEventListener("click", () => validateRevision(r, Number(b.dataset.rate))));
}
function revisionBlock(rev) {
  const [hero, ...rest] = rev.pending;
  const all = rev.pending.length + rev.done.length;
  const now = new Date();
  const when = hero.late && !hero.extra ? `En retard de ${plural(hero.late, "jour", "jours")}`
    : hero.end && new Date(hero.end) < now ? `En retard · prévue à ${hm(hero.start)}`
      : hero.start && new Date(hero.start) <= now ? "Maintenant" : hero.start ? `À ${hm(hero.start)}` : "Aujourd'hui";
  const color = (r) => colorOf(courses().find((c) => c.id === r.course_id) || { color: r.color });
  return `<section class="rev-card" style="--c:${color(hero)}">
      <span class="ring" style="--m:${Math.round((100 * rev.done.length) / all)}%"><i>${rev.done.length}/${all}</i></span>
      <p class="rev-when${/retard/i.test(when) ? " late" : ""}">${esc(when)}</p>
      <h2>${esc(hero.course)}</h2>
      ${hero.title && hero.title !== hero.course ? `<p class="rev-file">${esc(hero.title)}</p>` : ""}
      <p class="muted">${hero.minutes ? `${hero.minutes} min` : ""}</p>
      <div class="rev-actions" id="rev-actions">${hero.mode === "exercices"
        ? `<button class="primary" type="button" id="rev-rate">J'ai fait mes exercices</button>${hasQuiz(hero) ? `<button class="link" type="button" id="rev-go">Réviser quand même</button>` : ""}`
        : hasQuiz(hero) && hero.mode !== "relecture"
          ? `<button class="primary" type="button" id="rev-go">Commencer</button><button class="link" type="button" id="rev-done">C'est relu, valider sans réviser</button>`
          : `<button class="primary" type="button" id="rev-done">C'est relu, valider</button>${hasQuiz(hero) ? `<button class="link" type="button" id="rev-go">Réviser quand même</button>` : ""}`}</div>
    </section>
    ${rest.length ? `<section class="rev-list"><h3>Ensuite aujourd'hui</h3>${rest.map((r, i) => `<div class="rev-line" style="--c:${color(r)}"><span>${hm(r.start)}</span><i></i>
        <b>${esc(revLabel(r))}</b><span class="rev-btns">${hasQuiz(r) && r.mode !== "exercices" ? `<button class="mini" type="button" data-rev-quiz="${i + 1}">Réviser</button>` : ""}
        <button class="mini" type="button" data-rev-ok="${i + 1}" aria-label="Valider cette révision">✓</button></span></div>`).join("")}</section>` : ""}
    ${rev.done.length ? `<p class="rev-done">✓ Fait aujourd'hui : ${rev.done.map((r) => esc(revLabel(r))).join(", ")}</p>` : ""}`;
}
// Mode révision : les cartes du jour restent à un clic, sous la file
function cardsLink() {
  const { cards } = dailySeries();
  return cards.length ? `<button class="hint-card as-button" type="button" id="cards-go" style="--c:var(--accent)"><i></i>
    <span><b>Cartes à revoir</b><small>${plural(cards.length, "carte arrivée", "cartes arrivées")} à leur date</small></span></button>` : "";
}
function nextBlock(next) {
  if (!next.length) return "";
  const t = today();
  const when = (iso) => {
    const n = daysBetween(t, parseDay(iso));
    if (n === 1) return "Demain";
    const d = parseDay(iso);
    return n < 7 ? d.toLocaleDateString("fr-FR", { weekday: "long" }).replace(/^./, (c) => c.toUpperCase())
      : d.toLocaleDateString("fr-FR", { weekday: "short", day: "numeric", month: "short" }).replace(/\./g, "");
  };
  return `<section class="rev-next"><h3>Prochaines révisions</h3>${next.map((r) => `<div class="rev-ev" style="--c:${colorOf(courses().find((c) => c.id === r.course_id) || { color: r.color })}"><i></i><span><b>${esc(revLabel(r))}</b><small>${when(r.start)} · ${hm(r.start)} – ${hm(r.end)}</small></span></div>`).join("")}</section>`;
}

function renderHome() {
  const v = current();
  if (!v.meta) {
    app.innerHTML = `<section class="center-page"><div class="logo-tile">${logoSvg()}</div><h1>Presque prêt</h1>
      <p class="muted">Ouvre Pirouette sur ton ordinateur : il envoie tes quiz et tes cartes dans un instant.</p>
      <button class="primary" type="button" id="retry">Réessayer</button></section>`;
    $("#retry").addEventListener("click", () => syncNow());
    return;
  }
  const rev = revMode() ? revisionsToday() : null;
  if (rev && rev.pending.length) {
    const exam = courses().filter((c) => c.exam && !c.archived).map((c) => daysBetween(today(), parseDay(c.exam))).filter((d) => d >= 0).sort((a, b) => a - b)[0];
    const date = new Date().toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long" });
    app.innerHTML = `<header class="home-head"><h1>${hello(v.meta.name)}</h1>
        <p class="date"><span>${date.charAt(0).toUpperCase() + date.slice(1)}</span>${exam !== undefined ? `<span class="chip">Partiels dans ${plural(exam, "jour", "jours")}</span>` : ""}</p></header>
      ${revisionBlock(rev)}${cardsLink()}${nextBlock(rev.next)}`;
    const go = (r) => {
      const list = revisionItems(r);
      if (!list.length) return toast("Ce cours n'a pas encore de quiz ici : synchronise ton ordinateur.");
      startSession(list, { title: revLabel(r), revision: r });
    };
    const hero = rev.pending[0];
    $("#rev-go")?.addEventListener("click", () => go(hero));
    $("#rev-done")?.addEventListener("click", () => validateRevision(hero));
    $("#rev-rate")?.addEventListener("click", () => askRevRating(hero));
    app.querySelectorAll("[data-rev-quiz]").forEach((b) => b.addEventListener("click", () => go(rev.pending[Number(b.dataset.revQuiz)])));
    app.querySelectorAll("[data-rev-ok]").forEach((b) => b.addEventListener("click", () => validateRevision(rev.pending[Number(b.dataset.revOk)])));
    $("#cards-go")?.addEventListener("click", () => { const { cards } = dailySeries(); startSession(cards, { title: "Cartes du jour", series: true }); });
    return;
  }
  const { cards, questions, left } = dailySeries();
  const total = cards.length + questions.length, done = doneToday();
  const pct = left ? Math.round((100 * done) / (done + left)) : 100;
  // Le mélange des matières de la séance (les 3 plus présentes nommées)
  const share = {};
  for (const x of cards) share[x.course.id] = (share[x.course.id] || 0) + 1;
  for (const q of questions) if (q.course) share[q.course.id] = (share[q.course.id] || 0) + 1;
  const parts = Object.entries(share).map(([id, n]) => ({ course: courses().find((c) => c.id === id), n })).filter((x) => x.course)
    .sort((a, b) => b.n - a.n);
  const top = parts[0]?.course;
  const exam = courses().filter((c) => c.exam && !c.archived).map((c) => daysBetween(today(), parseDay(c.exam))).filter((d) => d >= 0).sort((a, b) => a - b)[0];
  const date = new Date().toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long" });
  const minutes = Math.max(1, Math.round(cards.length * 0.2 + questions.length * 0.5));
  app.innerHTML = `<header class="home-head"><h1>${hello(v.meta.name)}</h1>
      <p class="date"><span>${date.charAt(0).toUpperCase() + date.slice(1)}</span>${exam !== undefined ? `<span class="chip">Partiels dans ${plural(exam, "jour", "jours")}</span>` : ""}</p></header>
    <section class="session-card">
      <span class="ring big" style="--m:${pct}%"><i>${catSvg()}</i></span>
      <h2>${total ? "Ta séance du jour" : "C'est fait pour aujourd'hui"}</h2>
      <p>${total ? `${[cards.length ? plural(cards.length, "carte", "cartes") : "", questions.length ? plural(questions.length, "question", "questions") : ""].filter(Boolean).join(" · ")}<br>environ ${minutes} min`
        : "Bravo ! Tes cartes reviennent demain. En attendant : des séries de 30, sur tout le semestre."}</p>
      ${parts.length ? `<div class="mix">${parts.map((x) => `<i style="flex:${x.n};background:${colorOf(x.course)}"></i>`).join("")}</div>
        <div class="legend">${parts.slice(0, 3).map((x) => `<span><i style="background:${colorOf(x.course)}"></i>${esc(x.course.name)}</span>`).join("")}${parts.length > 3 ? `<span>+${parts.length - 3}</span>` : ""}</div>` : ""}
      ${total ? `<button class="primary" type="button" id="go">Commencer</button>` : `<button class="primary" type="button" id="more">Une série d'entraînement</button>`}
      ${total ? `<button class="link" type="button" id="more">ou une série d'entraînement sur tout le semestre</button>` : ""}
    </section>
    ${top && cards.length ? `<div class="hint-card" style="--c:${colorOf(top)}"><i></i><span><b>${esc(top.name)}</b><small>c'est là que tu as le plus à revoir</small></span></div>` : ""}
    ${courses().length ? "" : `<p class="muted center">Pas encore de matière : crée tes quiz et tes cartes sur ton ordinateur.</p>`}
    ${rev ? nextBlock(rev.next) : ""}`;
  $("#go")?.addEventListener("click", () => startSession(interleave(cards, questions), { title: "Séance du jour", series: true }));
  $("#more")?.addEventListener("click", startPractice);

}
function catSvg() {
  return `<svg viewBox="0 0 100 100" aria-hidden="true"><path d="M14 78 Q14 46 40 40 L44 26 Q45 23.5 47 25.5 L54 33 Q60 32 66 33.5 L74 26 Q76 24 77 26.5 L79 40 Q90 50 90 66 Q90 78 80 78 Z" fill="var(--accent)"/><path d="M56 55 q4 4 8 0 M70 55 q4 4 8 0" fill="none" stroke="var(--surface)" stroke-width="3.5" stroke-linecap="round"/></svg>`;
}

// ---------- Matières ----------
function renderSubjects() {
  const v = current();
  if (!v.meta) return renderHome();
  const list = courses();
  const folders = v.meta.folders || [];
  const card = (c) => {
    const n = todayCards([c.id]).length, m = mastery(c.id), r = dayRing(c.id);
    return `<a class="subject-card" href="#/m/${encodeURIComponent(c.id)}" style="--c:${colorOf(c)}">
      <i class="sc-dot"></i><span class="sc-text"><b>${esc(c.name)}</b><small>${n ? `<em>${n}</em> à revoir` : m.cards ? "À jour" : plural(quizzesOf(c.id).length, "quiz", "quiz")}</small></span>
      ${acqPill(m)}${m.cards ? `<span class="ring${r.left ? "" : " done"}" style="--m:${r.pct}%"><i>${r.text}</i></span>` : ""}</a>`;
  };
  const groups = [...folders.filter((f) => !f.archived).map((f) => ({ f, items: list.filter((c) => c.folder_id === f.id) })),
    { f: null, items: list.filter((c) => !folders.some((f) => f.id === c.folder_id)) }].filter((g) => g.items.length);
  const archived = list.filter((c) => c.archived);
  const examOf = (f) => f?.exam_week ? ` · partiels le ${parseDay(f.exam_week).toLocaleDateString("fr-FR", { day: "numeric", month: "long" })}` : "";
  app.innerHTML = `<header class="home-head"><h1>Matières</h1></header>
    ${groups.map((g) => `<h2>${g.f ? esc(g.f.name) : folders.length ? "Sans semestre" : "Tes matières"}${examOf(g.f)}</h2>${g.items.map(card).join("")}`).join("")}
    ${archived.length ? `<details class="archived"><summary>Semestres archivés · ${archived.length}</summary>${archived.map(card).join("")}</details>` : ""}
    ${list.length ? "" : `<p class="muted center">Pas encore de matière : crée tes quiz et tes cartes sur ton ordinateur.</p>`}`;
}

// ---------- Planning (mode révision) : la semaine, cours de l'emploi du temps et révisions prévues ----------
function renderPlanning() {
  const r = current().meta?.revisions;
  const week = r?.week || [];
  const t = today();
  const label = (day) => {
    const n = daysBetween(t, parseDay(day));
    const d = parseDay(day).toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long" });
    return n === 0 ? "Aujourd'hui" : n === 1 ? "Demain" : d.charAt(0).toUpperCase() + d.slice(1);
  };
  const done = new Set([...S.remote, ...S.log, ...S.outbox].filter((e) => e.kind === "revision").map((e) => `${String(e.payload.at).slice(0, 10)}:${e.payload.course_id}`));
  const days = [...new Set(week.map((x) => x.day))];
  const color = (x) => colorOf(courses().find((c) => c.id === x.course_id) || { color: x.color });
  app.innerHTML = `<header class="home-head"><h1>Planning</h1><p class="date"><span>Tes cours et tes révisions, sur 7 jours</span></p></header>
    ${days.length ? days.map((day) => `<section class="plan-day"><h3>${esc(label(day))}</h3>${week.filter((x) => x.day === day).map((x) => x.kind === "class"
      ? `<div class="plan-item is-class"><span>${x.all_day ? "Journée" : hm(x.start)}</span><b>${esc(x.course || "Cours")}</b><small>Cours</small></div>`
      : `<div class="plan-item${x.state === "done" || done.has(`${day}:${x.course_id}`) ? " is-done" : ""}" style="--c:${color(x)}"><span>${x.start ? hm(x.start) : ""}</span>
          <b>${esc(revLabel(x))}</b><small>${x.state === "done" || done.has(`${day}:${x.course_id}`) ? "✓ Fait" : `Révision · ${x.minutes || 30} min`}</small></div>`).join("")}</section>`).join("")
      : `<p class="muted center">Rien de prévu sur 7 jours. Le planning arrive de ton ordinateur à la synchro : ouvre Pirouette dessus.</p>`}`;
}

// ---------- Réglages ----------
const sessionChoice = () => { try { return localStorage.getItem("pirouette.sessionTheme") || ""; } catch { return ""; } };
function renderSettings() {
  app.innerHTML = `<header class="home-head"><h1>Réglages</h1></header>
    <nav class="list">
      <div class="row static"><span class="row-text"><b>Synchronisation</b><small id="sync-line">${syncLine()}</small></span>
        <button class="icon-btn" type="button" id="sync" aria-label="Synchroniser">${ICON.sync}</button></div>
    </nav>
    <h2>Accueil</h2>
    <nav class="list">
      <label class="row static switch-row"><span class="row-text"><b>Mode révision</b><small>${revMode()
        ? "L'accueil suit tes révisions de cours (cartes et questions de chaque cours, ou « C'est relu ») ; un onglet Planning montre ta semaine."
        : "L'accueil propose ta séance de cartes et de questions du jour."}</small></span>
        <input type="checkbox" class="switch" id="rev-mode" ${revMode() ? "checked" : ""}></label>
    </nav>
    <h2>Pendant les quiz et les cartes</h2>
    <div class="seg theme-seg" role="radiogroup" aria-label="Clair ou sombre pendant les quiz">${[["", "Automatique"], ["light", "Clair"], ["dark", "Sombre"]].map(([t, label]) =>
      `<a role="radio" href="#" data-session-theme="${t}" class="${sessionChoice() === t ? "on" : ""}" aria-checked="${sessionChoice() === t}">${label}</a>`).join("")}</div>
    <nav class="list">
      <button class="row" type="button" id="unpair"><span class="row-text"><b class="danger">Dissocier cet appareil</b><small>il ne verra plus tes quiz ni tes cartes</small></span></button>
    </nav>
    <p class="muted small center" style="margin-top:22px">Tes quiz et tes cartes se créent et se modifient sur ton ordinateur ; ici, tu révises. Tes réponses y reviennent toutes seules.</p>
    <p class="muted small center">Version ${esc(WEB_VERSION)}</p>`;
  $("#sync").addEventListener("click", () => syncNow());
  $("#rev-mode").addEventListener("change", (e) => {
    try { localStorage.setItem("pirouette.revMode", e.target.checked ? "on" : "off"); } catch {}
    renderSettings();
    tabBar("reglages");
  });
  app.querySelectorAll("[data-session-theme]").forEach((a) => a.addEventListener("click", (e) => {
    e.preventDefault();
    try { localStorage.setItem("pirouette.sessionTheme", a.dataset.sessionTheme); } catch {}
    renderSettings();
  }));
  $("#unpair").addEventListener("click", async () => {
    if (!confirm("Dissocier cet appareil de ton ordinateur ? Tes réponses pas encore envoyées seraient perdues.")) return;
    try { await request("/rest/v1/sync_devices", { method: "DELETE", params: { device: `eq.${S.session.user_id}` } }); } catch {}
    forget("Cet appareil n'est plus jumelé.");
  });
}

// Où en est une carte, comme sur l'ordinateur : nouvelle (plaque claire), en cours (crème), acquise (nacrée)
function rarity(card) {
  if (card.status === "known" || (card.interval || 0) >= 21) return { cls: "holo", label: "★ Acquise" };
  if ((card.reviews || 0) > 0) return { cls: "rare", label: "◆◆ En cours" };
  return { cls: "", label: "◇ Nouvelle" };
}
// « Chapitre 1 — Comment débuter » → « Chapitre 1 » (comme sur l'ordinateur)
function shortChapter(title) {
  if (!title) return "";
  const m = /^\s*((?:chapitre|chap\.?|partie|section|le[çc]on|s[ée]ance|module|th[èe]me|unit[ée]|cours|cm|td)\s*n?°?\s*[0-9IVXLC]+[a-z]?)(?=$|[\s:.,—–-])/i.exec(title);
  return m ? m[1] : title;
}

const SUBJECT_SERIES = 25;  // la révision du jour d'une matière : 25 cartes au plus par série (comme sur l'ordinateur)
// Une matière : trois onglets pour réviser, comme sur l'ordinateur — Aujourd'hui, Quiz, Cartes
const isWeak = (card) => Boolean(card.reviews) && (card.last_rating === "again" || (!card.last_rating && card.status === "review"));  // comme srs.is_weak
function renderSubject(id, tab = "") {
  const course = courses().find((c) => c.id === id);
  if (!course) { location.hash = "#/"; return; }
  if (!["quiz", "cartes"].includes(tab)) tab = "";
  const due = todayCards([id]);
  const series = due.slice(0, SUBJECT_SERIES);  // jamais 388 cartes d'un coup : une série de 25, puis la suivante
  const all = (current().deck[id]?.cards || []).map((card) => ({ course, card }));
  const weak = all.filter((x) => isWeak(x.card));
  const quizzes = quizzesOf(id);
  const pool = quizzes.reduce((n, q) => n + q.questions.length, 0);
  // Une matière à plusieurs cours (fichiers) : ses quiz rangés par cours (le Mac dit de quel cours vient chaque quiz)
  const owner = course.quiz_files || {};
  const groups = (course.files || []).map((f) => ({ name: f.name, quizzes: quizzes.filter((q) => owner[q.id] === f.id) }))
    .filter((g) => g.quizzes.length);
  const loose = quizzes.filter((q) => !(course.files || []).some((f) => f.id === owner[q.id]));
  if (groups.length && loose.length) groups.push({ name: "Autres quiz", quizzes: loose });
  const m = mastery(id);
  const href = (t) => `#/m/${encodeURIComponent(id)}${t ? `/${t}` : ""}`;
  const row = (attr, title, sub, disabled = false) => `<button class="row" type="button" ${attr} ${disabled ? "disabled" : ""}>
    <span class="row-text"><b>${title}</b><small>${sub}</small></span>${ICON.chevron}</button>`;
  let body = "";
  if (!tab) {
    body = `<section class="hero">
        <span class="ring big${due.length ? "" : " done"}" style="--m:${dayRing(id).pct}%;--c:${colorOf(course)}"><i>${dayRing(id).text}</i></span>
        <h2>${due.length ? "Ta révision du jour" : "C'est fait pour aujourd'hui"}</h2>
        <p>${due.length ? `${plural(series.length, "carte", "cartes")} · environ ${Math.max(1, Math.round(series.length * 0.2))} min` : "Reviens demain, ou fais un quiz"}</p>
        ${due.length > series.length ? `<p class="muted small">Encore ${due.length - series.length} ensuite : une série de ${SUBJECT_SERIES} à la fois</p>` : ""}
        ${due.length ? `<button class="primary" type="button" id="due">Commencer →</button>` : pool ? `<a class="ghost" href="${href("quiz")}">Faire un quiz</a>` : ""}
      </section>
`;
  } else if (tab === "quiz") {
    const quizRows = (list) => `<nav class="list">${list.map((q) => row(`data-quiz="${esc(q.id)}"`, esc(q.title || "Quiz"),
      plural(q.questions.length, "question", "questions"))).join("")}</nav>`;
    body = !quizzes.length ? `<p class="muted center">Pas encore de quiz dans cette matière.</p>` : `
      ${pool >= 2 ? `<div class="m1" id="mix"></div><button class="primary random-quiz" type="button" id="random"></button>` : ""}
      ${groups.length > 1 ? groups.map((g, i) => {
        const n = g.quizzes.reduce((sum, q) => sum + q.questions.length, 0);
        return `<h2 class="file-title">${esc(g.name)} <small>${plural(n, "question", "questions")}</small></h2>
          ${n >= 2 ? `<div class="file-mix"><div class="m1" data-file-bar="${i}"></div><button class="ghost" type="button" data-file-go="${i}">Au hasard →</button></div>` : ""}
          ${quizRows(g.quizzes)}`;
      }).join("") : quizRows(quizzes)}`;
  } else {
    body = !all.length ? `<p class="muted center">Pas encore de flashcards dans cette matière.</p>` : `
      <section class="deck-box"><h3>Réviser tes cartes</h3>
        ${all.length >= 2 ? `<div class="m1" id="deck"></div>` : ""}<button class="primary random-quiz" type="button" id="cards-go"></button></section>
      <section class="library"><h3>Tes cartes <small>· ${all.length}</small></h3>
        <div class="lib peek" id="card-grid"></div>
        <button class="peek-arrow" type="button" id="peek-arrow" aria-label="Voir toutes les cartes">${ICON.down}</button></section>`;
  }
  app.innerHTML = `<header class="top sub"><a class="icon-btn" href="#/matieres" aria-label="Retour">${ICON.back}</a></header>
    <h1 class="subject" style="--c:${colorOf(course)}"><span class="dot"></span><span class="subject-name">${esc(course.name)}</span>${acqPill(m)}</h1>
    <nav class="seg" role="tablist">${[["", "Aujourd'hui"], ["quiz", "Quiz"], ["cartes", "Cartes"]].map(([t, label]) =>
      `<a role="tab" href="${href(t)}" class="${t === tab ? "on" : ""}" aria-selected="${t === tab}">${label}</a>`).join("")}</nav>
    ${body}`;
  $("#due")?.addEventListener("click", () => startCards(series, course.name));
  $("#all")?.addEventListener("click", () => startCards(shuffle(all), course.name, { free: true }));
  app.querySelectorAll("[data-quiz]").forEach((b) => b.addEventListener("click", () => startQuiz(current().quiz[b.dataset.quiz])));
  if ($("#cards-go")) {
    // Les cartes à revoir d'abord, puis les difficiles, puis les autres (mélangées)
    const dueIds = new Set(due.map((x) => x.card.id));
    const order = [...due, ...shuffle(weak.filter((x) => !dueIds.has(x.card.id))),
      ...shuffle(all.filter((x) => !dueIds.has(x.card.id) && !isWeak(x.card)))];
    let n = Math.min(all.length, Math.max(due.length, S.deckValue || 10));
    // Le nombre est dans la barre : le bouton dit seulement « Réviser » (sans barre, avec une seule carte, il la compte)
    const label = (v) => { $("#cards-go").textContent = $("#deck") ? "Réviser →" : `Réviser ${plural(v, "carte", "cartes")} →`; };
    if ($("#deck")) {
      m1Bar($("#deck"), { min: Math.min(5, all.length), max: all.length, value: n, unit: ["carte", "cartes"],
        onChange: (v) => { n = S.deckValue = v; label(v); } });
    } else label(n);
    $("#cards-go").addEventListener("click", () => startCards(order.slice(0, n), course.name, { free: true }));
    // Tes cartes, en grille (le même visuel que sur l'ordinateur) : le haut dépasse dans un fondu, et en faisant
    // défiler (ou en touchant la flèche) la collection se dévoile ; un filtre, et on touche une carte pour la retourner
    const now = today();
    const filters = { all: () => true, due: (c) => isNew(c) || isDue(c, now), known: (c) => c.status === "known" };
    let filter = "all";
    const drawGrid = () => {
      const shown = all.filter((x) => filters[filter](x.card));
      $("#card-grid").innerHTML = `<div class="seg grid-filters">${[["all", "Toutes"], ["due", "À revoir"], ["known", "Sues"]].map(([f, label]) =>
          `<a href="#" data-grid-filter="${f}" class="${f === filter ? "on" : ""}">${label} · ${all.filter((x) => filters[f](x.card)).length}</a>`).join("")}</div>
        <div class="grid-cards">${shown.map((x) => { const r = rarity(x.card); return `<button class="gcard ${r.cls}" type="button">
          <span class="gface gfront"><span class="ghead"><span class="grarity">${r.label}</span></span><span class="gtxt">${rich(x.card.front)}</span></span>
          <span class="gface gback"><span class="gtxt">${rich(x.card.back)}</span></span></button>`; }).join("") || `<p class="muted center">Aucune carte ici.</p>`}</div>`;
    };
    drawGrid();
    const reveal = () => {
      const lib = $("#card-grid");
      if (!lib?.classList.contains("peek")) return;
      lib.style.maxHeight = "150px";
      lib.classList.remove("peek");
      $("#peek-arrow").hidden = true;
      requestAnimationFrame(() => { lib.style.maxHeight = `${lib.scrollHeight}px`; });
      lib.addEventListener("transitionend", () => { lib.style.maxHeight = ""; }, { once: true });
      stopWatching();
    };
    // Le doigt glisse vers le haut (on fait défiler vers le bas) : la collection se dévoile
    let y0 = null;
    const onMove = (e) => {
      if (!$("#card-grid")) return stopWatching();  // on a quitté l'onglet
      if (e.type === "touchstart") y0 = e.touches[0].clientY;
      else if (e.type === "wheel" ? e.deltaY > 0 : y0 !== null && y0 - e.touches[0].clientY > 12) reveal();
    };
    const stopWatching = () => ["touchstart", "touchmove", "wheel"].forEach((ev) => removeEventListener(ev, onMove));
    ["touchstart", "touchmove", "wheel"].forEach((ev) => addEventListener(ev, onMove, { passive: true }));
    $("#peek-arrow").addEventListener("click", reveal);
    $("#card-grid").addEventListener("click", (e) => {
      if ($("#card-grid").classList.contains("peek")) return reveal();
      const f = e.target.closest("[data-grid-filter]");
      if (f) { e.preventDefault(); filter = f.dataset.gridFilter; return drawGrid(); }
      e.target.closest(".gcard")?.classList.toggle("flipped");
    });
  }
  if ($("#mix")) {
    const min = Math.min(5, pool);
    let n = Math.min(pool, Math.max(min, S.mixValue || 10));
    m1Bar($("#mix"), { min, max: pool, value: n, onChange: (v) => {
      n = S.mixValue = v;
      $("#random").textContent = `${plural(v, "question", "questions")} au hasard →`;
    } });
    $("#random").addEventListener("click", () => startRandom(quizzes, course.name, n));
  }
  app.querySelectorAll("[data-file-bar]").forEach((bar) => {
    const g = groups[Number(bar.dataset.fileBar)];
    const total = g.quizzes.reduce((sum, q) => sum + q.questions.length, 0), min = Math.min(5, total);
    let n = Math.min(total, Math.max(min, S.mixValue || 10));
    m1Bar(bar, { min, max: total, value: n, onChange: (v) => { n = v; } });
    app.querySelector(`[data-file-go="${bar.dataset.fileBar}"]`).addEventListener("click", () => startRandom(g.quizzes, g.name, n));
  });
}

// Un petit « tic » à chaque cran : vibration très courte sur Android ; sur iPhone (iOS 18 et plus), le seul moyen
// est un interrupteur caché qu'on bascule (Safari le fait « cliquer » sous le doigt)
function tick() {
  const now = Date.now();
  if (now - (tick.last || 0) < 45) return;
  tick.last = now;
  if (navigator.vibrate) { navigator.vibrate(2); return; }
  if (!tick.label) {
    tick.label = Object.assign(document.createElement("label"), { ariaHidden: "true" });
    tick.label.style.cssText = "position:fixed;width:1px;height:1px;opacity:0;pointer-events:none;overflow:hidden";
    const input = Object.assign(document.createElement("input"), { type: "checkbox", tabIndex: -1 });
    input.setAttribute("switch", "");
    tick.label.append(input);
    document.body.append(tick.label);
  }
  tick.label.click();
}

// La barre épaisse à poignée (comme sur l'ordinateur) : on la fait glisser n'importe où
function m1Bar(box, { min, max, value, onChange, unit = ["question", "questions"] }) {
  box.setAttribute("role", "slider");
  box.innerHTML = `<span class="m1-fill"><span class="m1-grip"></span></span><span class="m1-text"></span><span class="m1-of">sur ${max}</span>`;
  const set = (v) => {
    v = Math.max(min, Math.min(max, Math.round(v)));
    const share = max === min ? 1 : (v - min) / (max - min);
    box.querySelector(".m1-fill").style.width = `calc(${(share * 100).toFixed(2)}% * .7 + 30%)`;
    box.querySelector(".m1-text").textContent = v === max ? `${unit[1] === "cartes" ? "Tout le paquet" : "Toutes"} (${v})` : plural(v, ...unit);
    box.classList.toggle("full", share > .7);
    box.setAttribute("aria-valuenow", v);
    // Un « tic » seulement aux crans (tous les 2 ou 3 nombres, de 5 en 5 sur une longue barre, et aux deux bouts)
    const last = Number(box.dataset.last), step = max - min > 60 ? 5 : 2.5;
    if (box.dataset.last && last !== v && (v === min || v === max || Math.floor(v / step) !== Math.floor(last / step))) tick();
    box.dataset.last = v;
    onChange(v);
  };
  const fromX = (x) => {
    const r = box.getBoundingClientRect();
    set(min + Math.max(0, Math.min(1, ((x - r.left) / r.width - .3) / .7)) * (max - min));
  };
  box.addEventListener("pointerdown", (e) => {
    box.setPointerCapture(e.pointerId);
    box.classList.add("dragging");
    fromX(e.clientX);
  });
  box.addEventListener("pointermove", (e) => { if (box.classList.contains("dragging")) fromX(e.clientX); });
  const stop = () => box.classList.remove("dragging");
  box.addEventListener("pointerup", stop);
  box.addEventListener("pointercancel", stop);
  set(value);
}

// ---------- Séances : une liste de cartes et de questions, dans l'ordre ----------
function startSession(list, { title = "", free = false, quiz = null, series = false, revision = null } = {}) {
  if (!list.length) return;
  session = { list: list.slice(0, 200), index: 0, ok: 0, title, free, quiz, series, revision, back: location.hash || "#/" };
  rememberSeries(session.list);
  sessionTheme(true);
  document.body.classList.add("in-session");  // la page ne défile plus : on reste sur la carte ou la question
  tabBar();
  draw();
}
function draw() {
  const s = session;
  const item = s.list[s.index];
  if (!item) return finish();
  if (item.kind === "card") drawCard(item);
  else drawQuestion(item.q);
}
function startCards(items, title, { free = false } = {}) {
  startSession(items.map((x) => ({ kind: "card", ...x })), { title, free });
}
// Jour ou nuit pendant les séances : un choix gardé sur ce téléphone (sinon, comme le téléphone)
const darkNow = () => document.documentElement.dataset.theme === "dark"
  || (!document.documentElement.dataset.theme && matchMedia("(prefers-color-scheme: dark)").matches);
function sessionTheme(on) {
  let saved = "";
  try { saved = localStorage.getItem("pirouette.sessionTheme") || ""; } catch {}
  if (on && (saved === "light" || saved === "dark")) document.documentElement.dataset.theme = saved;
  else delete document.documentElement.dataset.theme;  // automatique : comme le téléphone
}
const SUN_MOON = '<span class="dn-knob"><svg class="dn-sun" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>'
  + '<svg class="dn-moon" viewBox="0 0 24 24" fill="currentColor"><path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z"/></svg></span>';
function sessionHead() {
  const s = session, total = s.list.length;
  return `<header class="session-top"><button class="icon-btn" type="button" id="quit" aria-label="Arrêter">${ICON.close}</button>
    <div class="bar"><i style="width:${(100 * s.index) / total}%"></i></div><span class="count">${Math.min(s.index + 1, total)}/${total}</span>
    <button class="day-night" type="button" role="switch" aria-label="Mode nuit" aria-checked="${darkNow()}">${SUN_MOON}</button></header>`;
}
// L'interrupteur (dans chaque en-tête de séance)
document.addEventListener("click", (e) => {
  const button = e.target.closest(".day-night");
  if (!button) return;
  const theme = darkNow() ? "light" : "dark";
  document.documentElement.dataset.theme = theme;  // pour cette séance seulement : le choix par défaut est dans Réglages
  button.setAttribute("aria-checked", String(theme === "dark"));
});
// Les cartes : on les retourne, ou on écrit sa réponse avant (choix gardé sur ce téléphone)
const cardMode = () => { try { return localStorage.getItem("pirouette.cardMode") || "flip"; } catch { return "flip"; } };
function drawCard({ course, card }) {
  const writing = cardMode() === "type";
  const r = rarity(card), s = session, pad = (n) => String(n).padStart(3, "0");
  const head = `<div class="fhead"><span>${esc(shortChapter(card.scope?.[0]) || "Flashcard")}</span><span class="frarity">${r.label}</span></div>`;
  const foot = `<div class="ffoot"><span>${pad(s.index + 1)}/${pad(s.list.length)}</span>${catSvg()}<span>${esc(course.name)}</span></div>`;
  app.innerHTML = `${sessionHead()}<div class="session-body">
    <div class="card-line"><span class="s-subject" style="--c:${colorOf(course)}"><i></i>${esc(course.name)}</span>
      <div class="seg card-mode" role="radiogroup" aria-label="Façon de réviser les cartes">${[["flip", "Retourner"], ["type", "Écrire"]].map(([m, label]) =>
        `<a role="radio" href="#" data-card-mode="${m}" class="${cardMode() === m ? "on" : ""}" aria-checked="${cardMode() === m}">${label}</a>`).join("")}</div></div>
    <div class="stage" id="stage">${s.index + 2 < s.list.length ? '<i class="under u2" aria-hidden="true"></i>' : ""}${s.index + 1 < s.list.length ? '<i class="under" aria-hidden="true"></i>' : ""}
      <div class="flash ${r.cls} enter" id="flash" style="--c:${colorOf(course)}" role="button" tabindex="0" aria-label="Retourner la carte">
      <div class="face front">${head}<div class="txt">${rich(card.front)}</div>${foot}</div>
      <div class="face back">${head}<p class="fq">${rich(card.front)}</p><div class="txt">${rich(card.back)}</div>${foot}</div>
    </div></div>
    ${writing ? `<form id="card-typed" class="typed card-typed"><input id="card-answer" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="Ta réponse">
      <button class="primary" type="submit">Vérifier</button></form>` : ""}
    <div class="rates locked${writing ? " typing" : ""}" id="rates">
      <button class="flip-btn" type="button" id="flip-btn">Retourner la carte</button>
      <button class="rate again" type="button" data-rate="again">Je ne savais pas</button>
      <button class="rate good" type="button" data-rate="good">Je savais</button>
    </div></div>`;
  $("#quit").addEventListener("click", () => endSession(true));
  const flash = $("#flash");
  // Une touche retourne la carte ; une fois la réponse vue, on peut la retourner autant qu'on veut, et noter
  let revealed = false, moved = 0;
  const back = "rotateY(180deg)";
  app.querySelectorAll("[data-card-mode]").forEach((a) => a.addEventListener("click", (e) => {
    e.preventDefault();
    try { localStorage.setItem("pirouette.cardMode", a.dataset.cardMode); } catch {}
    drawCard({ course, card });
  }));
  // Écrire : on tape sa réponse, puis la carte se retourne ; un contour vert ou rouge dit si c'était ça
  $("#card-typed")?.addEventListener("submit", (e) => {
    e.preventDefault();
    const input = $("#card-answer");
    const given = input.value.trim();
    if (!given) return;
    const right = typedIsRight(given, card.back);
    input.disabled = true;
    e.target.querySelector("button").hidden = true;
    ringAnswer(input, right);
    flash.classList.add("flipped");
    revealed = true;
    $("#rates").classList.remove("locked");
    app.querySelector(`[data-rate="${right ? "good" : "again"}"]`).classList.add("suggested");
  });
  if (writing) setTimeout(() => $("#card-answer")?.focus(), 50);
  const flip = () => {
    if (moved > 10 || (writing && !revealed)) return;  // en mode Écrire, on répond d'abord
    turn();
  };
  const turn = () => {
    flash.classList.toggle("flipped");
    revealed = true;
    $("#rates").classList.remove("locked");  // « Retourner la carte » se partage en « Je ne savais pas » / « Je savais »
  };
  const stage = $("#stage");
  flash.addEventListener("animationend", () => flash.classList.remove("enter"), { once: true });
  $("#flip-btn").addEventListener("click", () => { moved = 0; flip(); });
  app.querySelectorAll("[data-rate]").forEach((b) => b.addEventListener("click", () => throwCard(b.dataset.rate)));
  // Glisser, avant d'avoir vu la réponse : à gauche ou à droite (au doigt), ou vers le haut, la carte se retourne.
  // Une fois la réponse vue : à droite « je savais », à gauche « je ne savais pas ». La carte suit le doigt sans retard,
  // puis elle part de l'écran (ou revient en place).
  const lean = (dx) => {
    const tilt = flash.classList.contains("flipped") ? back : "";
    flash.style.transform = `translateX(${dx}px) rotate(${dx / 22}deg) ${tilt}`;
    const side = dx > 0 ? "good" : "again", was = flash.dataset.lean;
    flash.dataset.lean = Math.abs(dx) > SWIPE_RATE ? side : "";
    if (flash.dataset.lean && flash.dataset.lean !== was) navigator.vibrate?.(8);  // Android : un petit « tic »
  };
  let x0 = null, y0 = 0;
  // Avant la réponse, glisser à gauche ou à droite retourne la carte : elle pivote sous le doigt (on garde la main :
  // lâchée avant la moitié, elle revient) ; vers le haut, elle se retourne d'un coup.
  let angle = null;
  const start = (e) => { x0 = e.touches[0].clientX; y0 = e.touches[0].clientY; moved = 0; angle = null; };
  const move = (e) => {
    if (x0 === null) return;
    const dx = e.touches[0].clientX - x0, dy = e.touches[0].clientY - y0;
    if (!revealed) {
      if (writing) return;
      if (angle === null && dy < -SWIPE_FLIP && -dy > Math.abs(dx)) { x0 = null; moved = 99; turn(); return; }
      if (angle === null && (Math.abs(dx) < 8 || Math.abs(dx) < Math.abs(dy))) return;  // pas encore de côté
      moved = Math.max(moved, Math.abs(dx));
      angle = Math.max(-180, Math.min(180, (dx / FLIP_SPAN) * 180));
      flash.classList.add("dragging");
      flash.style.transform = `rotateY(${angle}deg)`;
      return;
    }
    if (!moved && Math.abs(e.touches[0].clientY - y0) > Math.abs(dx) + 4) { x0 = null; return; }  // on fait défiler
    moved = Math.abs(dx);
    flash.classList.add("dragging");
    lean(dx);
  };
  const release = (e) => {
    if (x0 === null) return;
    const dx = (e.changedTouches?.[0]?.clientX ?? x0) - x0;
    x0 = null;
    flash.classList.remove("dragging");
    if (!revealed && angle !== null) {  // le retournement au doigt : fini s'il a passé la moitié, sinon il revient
      const done = Math.abs(angle) >= 75, to = done ? Math.sign(angle) * 180 : 0;
      angle = null;
      flash.style.transition = "transform .3s cubic-bezier(.2, .8, .2, 1)";
      flash.style.transform = `rotateY(${to}deg)`;
      setTimeout(() => {
        flash.style.transition = "none";
        if (done) turn();  // la carte est retournée : la classe prend le relais du doigt
        flash.style.transform = "";
        void flash.offsetWidth;
        flash.style.transition = "";
      }, 300);
      return;
    }
    if (revealed && Math.abs(dx) > SWIPE_RATE) return throwCard(dx > 0 ? "good" : "again", dx);
    flash.style.transition = "transform .42s cubic-bezier(.3, 1.4, .5, 1)";  // elle revient en place, avec un petit rebond
    flash.style.transform = "";
    setTimeout(() => { flash.style.transition = ""; }, 420);
    flash.dataset.lean = "";
  };
  cardGesture = { start, move, release, flip };
}
// Tout l'écran répond, pas seulement la carte : toucher ou glisser à côté (jusqu'aux bords, même sur une tablette)
// retourne la carte ou la note quand même. Les boutons, le champ et l'en-tête gardent leur rôle.
let cardGesture = null;
const NOT_CARD = "button, a, input, form, .session-top, .card-line, .rates";
const onCard = (e) => session && cardGesture && $("#flash") && !e.target.closest(NOT_CARD);
addEventListener("touchstart", (e) => { if (onCard(e)) cardGesture.start(e); }, { passive: true });
addEventListener("touchmove", (e) => { if (session && cardGesture && $("#flash")) cardGesture.move(e); }, { passive: true });
addEventListener("touchend", (e) => { if (session && cardGesture && $("#flash")) cardGesture.release(e); });
addEventListener("touchcancel", (e) => { if (session && cardGesture && $("#flash")) cardGesture.release(e); });
addEventListener("click", (e) => { if (onCard(e)) cardGesture.flip(); });
const SWIPE_RATE = 90;  // px : au-delà, la carte est notée
const SWIPE_FLIP = 50;  // px : vers le haut, la carte se retourne d'un coup (avant d'avoir vu la réponse)
const FLIP_SPAN = 170;  // px : de côté, la carte a fait un demi-tour (avant d'avoir vu la réponse)
// La carte notée part de l'écran du côté choisi (doigt ou bouton), puis la suivante arrive
function throwCard(rating, from = 0) {
  const flash = $("#flash");
  if (!flash || flash.classList.contains("thrown")) return;
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return rate(rating);
  const dir = rating === "good" ? 1 : -1;
  flash.classList.add("thrown");
  flash.dataset.lean = rating;
  const tilt = flash.classList.contains("flipped") ? "rotateY(180deg)" : "";
  flash.style.transform = `translateX(${from || dir * 30}px) rotate(${(from || dir * 30) / 22}deg) ${tilt}`;
  requestAnimationFrame(() => requestAnimationFrame(() => {
    flash.style.transform = `translateX(${dir * Math.max(innerWidth, 600)}px) rotate(${dir * 24}deg) ${tilt}`;
  }));
  setTimeout(() => rate(rating), 260);
}
function rate(rating) {
  const s = session, { course, card } = s.list[s.index];
  if (!s.free || isDue(card, today()) || isNew(card)) {
    addEvent("card", { course_id: course.id, card_id: card.id, rating, new: isNew(card) });
  }
  s.ok += rating === "good";
  s.index += 1;
  draw();
}

// ---------- Séance de quiz ----------
const asQuestions = (quiz) => quiz.questions.map((q, index) => ({ ...q, index, quiz_id: quiz.id,
  course: courses().find((c) => c.id === quiz.course_id),
  choices: q.type === "vrai_faux" ? q.choices : shuffle(q.choices || []) }));
function startQuiz(quiz) {
  if (!quiz?.questions?.length) return;
  startSession(shuffle(asQuestions(quiz)).slice(0, 30).map((q) => ({ kind: "q", q })), { quiz });
}
// 10 questions au hasard dans tous les quiz de la matière : d'abord celles jamais posées ou ratées la dernière fois
function startRandom(quizzes, name, count = 10) {
  const all = shuffle(quizzes.flatMap((quiz) => asQuestions(quiz).map((q) => ({ q, last: quiz.stats?.[q.index]?.last }))));
  all.sort((a, b) => (a.last === true) - (b.last === true));
  startSession(shuffle(all.slice(0, count).map((x) => x.q)).map((q) => ({ kind: "q", q })), { title: name });
}
const typed = (q) => q.type === "reponse_courte" || q.type === "texte_a_trous" || !q.choices?.length;
function drawQuestion(q) {
  const s = session;
  const stem = q.type === "texte_a_trous" ? esc(q.question).replace(BLANK, '<span class="blank">______</span>') : rich(q.question);
  app.innerHTML = `${sessionHead()}
    <section class="question session-body">${q.course ? `<span class="tag q-tag" style="--c:${colorOf(q.course)}"><i></i>${esc(q.course.name)}</span>` : ""}<p class="q">${stem}</p>
      ${typed(q) ? `<form id="typed" class="typed"><input id="answer" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="Ta réponse">
          <button class="primary" type="submit">Valider</button><button class="link" type="button" id="dunno">Je ne sais pas</button></form>`
        : `<div class="choices">${q.choices.map((c, i) => `<button class="choice" type="button" data-i="${i}">${rich(c)}</button>`).join("")}</div>`}
      <div class="feedback" id="feedback" hidden></div></section>`;
  $("#quit").addEventListener("click", () => endSession(true));
  if (typed(q)) {
    $("#typed").addEventListener("submit", (e) => {
      e.preventDefault();
      const given = $("#answer").value.trim();
      if (!given) return;
      $("#answer").disabled = true;
      e.target.querySelectorAll("button").forEach((b) => (b.hidden = true));
      const right = typedIsRight(given, q.answer);
      ringAnswer($("#answer"), right);
      if (right) return answered(q, true);
      // Pas tout à fait la même réponse : on montre la réponse attendue, et chacun se corrige
      showFeedback(q, null, `<div class="self"><button class="ghost" type="button" id="self-ko">J'avais faux</button>
        <button class="primary" type="button" id="self-ok">J'avais bon</button></div>`);
      $("#self-ok").addEventListener("click", () => answered(q, true, { shown: true }));
      $("#self-ko").addEventListener("click", () => answered(q, false, { shown: true }));
    });
    $("#dunno").addEventListener("click", () => { $("#answer").disabled = true; answered(q, false); });
    setTimeout(() => $("#answer")?.focus(), 50);
  } else {
    app.querySelectorAll(".choice").forEach((b) => b.addEventListener("click", () => {
      // La bonne proposition est recopiée telle quelle dans « answer » : on compare le texte exact
      // (en ignorant les petits mots, « A » et « D » finissaient par se ressembler)
      const exact = (choice) => String(choice).trim() === String(q.answer).trim();
      const same = q.choices.some(exact) ? exact : (choice) => normalize(choice) === normalize(q.answer);  // anciens quiz
      const given = q.choices[Number(b.dataset.i)];
      const correct = same(given);
      app.querySelectorAll(".choice").forEach((x) => {
        x.disabled = true;
        if (same(q.choices[Number(x.dataset.i)])) x.classList.add("right");
      });
      if (!correct) b.classList.add("wrong");
      answered(q, correct);
    }));
  }
}
// Réponse écrite validée : un contour vert (juste) ou rouge (faux) l'entoure un instant, puis s'efface
function ringAnswer() {}  // c'est l'encadré du verdict qui s'illumine (voir la feuille de style)
// Le retour : une pastille « ✓ Juste » / « ✗ Faux » en tête, la bonne réponse si besoin, l'explication
function showFeedback(q, correct, extra = "") {
  const fb = $("#feedback");
  fb.className = `feedback ${correct === null ? "neutral" : correct ? "ok" : "ko"}`;
  // Juste ou faux : un mot en couleur, qui change d'une réponse à l'autre (affiché par la feuille de style)
  const words = correct ? ["Exact", "Bien vu", "C'est ça", "Juste", "Parfait"] : ["Raté", "Pas tout à fait", "Pas cette fois", "Faux"];
  fb.dataset.word = words[Math.floor(Math.random() * words.length)];
  fb.innerHTML = `${correct === null ? `<p><b>Réponse attendue :</b> ${rich(q.answer)}</p>`
      : correct ? "" : typed(q) || q.type === "vrai_faux" ? `<p>La réponse : ${rich(q.answer)}</p>` : ""}
    ${q.explanation ? `<p class="expl">${rich(q.explanation)}</p>` : ""}${extra}`;
  fb.hidden = false;
  fb.scrollIntoView({ behavior: "smooth", block: "nearest" });
}
function answered(q, correct, { shown = false } = {}) {
  const s = session;
  s.ok += correct;
  s.answered = true;
  addEvent("answers", { quiz_id: q.quiz_id, answers: [{ index: q.index, correct }] });
  if (shown) { s.index += 1; return draw(); }
  showFeedback(q, correct, `<button class="primary next" type="button" id="next">${s.index + 1 < s.list.length ? "Suivante" : "Voir le score"}</button>`);
  $("#next").addEventListener("click", () => { s.index += 1; draw(); });
}

// ---------- Fin de séance ----------
function finish() {
  const s = session;
  const total = s.list.length;
  const kinds = new Set(s.list.map((x) => x.kind));
  if (s.quiz) addEvent("attempt", { quiz_id: s.quiz.id, score: s.ok, total });
  if (s.revision) {  // la révision de cours est faite : l'ordinateur la valide à la synchro (et prévoit la suivante)
    addEvent("revision", { course_id: s.revision.course_id, file_id: s.revision.file_id, extra: Boolean(s.revision.extra), score: total ? s.ok / total : null });
  }
  const pct = total ? Math.round((100 * s.ok) / total) : 0;
  app.innerHTML = `<section class="center-page finish"><div class="score-ring" style="--m:${pct}%"><span>${s.ok}<small>/${total}</small></span></div>
    <h1>${pct >= 80 ? "Bravo !" : pct >= 50 ? "Bien joué" : "Ça viendra"}</h1>
    <p class="muted">${kinds.size > 1 ? `${plural(s.ok, "réussite", "réussites")} sur ${total}` : kinds.has("card") ? `${plural(s.ok, "carte sue", "cartes sues")} sur ${total}` : `${plural(s.ok, "bonne réponse", "bonnes réponses")} sur ${total}`}</p>
    ${s.series ? `<button class="primary" type="button" id="again">Une autre série</button>` : ""}
    <button class="${s.series ? "ghost" : "primary"}" type="button" id="back">Terminer</button></section>`;
  $("#back").addEventListener("click", () => endSession(false));
  $("#again")?.addEventListener("click", () => {
    const list = practiceSeries();
    if (!list.length) return toast("Tu as tout vu : bravo !");
    const back = session.back;
    session = null;
    view = null;
    startSession(list, { title: "Série d'entraînement", free: true, series: true });
    session.back = back;
  });
}
function endSession(ask) {
  if (!session) return;
  const started = session.index > 0 || session.answered;
  if (ask && started && session.index < session.list.length) {
    const text = session.list.every((x) => x.kind === "q")
      ? "Quitter le quiz ? Ta progression dans ce quiz sera perdue (tes réponses déjà données comptent quand même pour tes révisions)."
      : "Arrêter la séance ? Les cartes déjà notées sont gardées.";
    if (!confirm(text)) return;
  }
  const back = session.back;
  session = null;
  document.body.classList.remove("in-session");
  sessionTheme(false);  // le reste de l'app : comme le téléphone
  view = null;
  if (location.hash !== back) location.hash = back; else route();
}

// ---------- Démarrage ----------
(async () => {
  try {
    [S.session, S.owner, S.docs, S.hashes, S.outbox, S.log, S.remote, S.lastSync] = await Promise.all(
      ["session", "owner", "docs", "hashes", "outbox", "log", "remote", "lastSync"].map((k) => kv.get(k)));
  } catch {}
  S.hashes ||= {}; S.outbox ||= []; S.log ||= []; S.remote ||= [];
  route();
  if (S.owner) syncNow();
  // De retour sur l'app (ou du réseau qui revient) : on se remet à jour
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible" && S.owner) syncNow({ quiet: !!session }); });
  addEventListener("online", () => S.owner && syncNow({ quiet: true }));
  setInterval(refreshSyncLine, 30000);
  if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
  checkWebUpdate();
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") checkWebUpdate(); });
})();

// Une nouvelle version de la page est en ligne : on la prend tout de suite (l'app de l'écran d'accueil gardait
// parfois l'ancienne). Jamais au milieu d'une séance ; une seule fois par version (pas de boucle).
async function checkWebUpdate() {
  if (WEB_VERSION === "dev" || session) return;
  try {
    const latest = (await (await fetch(`version.txt?t=${Date.now()}`, { cache: "no-store" })).text()).trim();
    if (!latest || latest === WEB_VERSION) return;
    if (sessionStorage.getItem("pirouette.reloadedFor") === latest) return;
    sessionStorage.setItem("pirouette.reloadedFor", latest);
    await navigator.serviceWorker?.getRegistration().then((r) => r?.update()).catch(() => {});
    location.reload();
  } catch {}
}
