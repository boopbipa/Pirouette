// ---------- Accueil ----------
// Une phrase d'accueil tirée au hasard à chaque ouverture ; certaines utilisent le prénom, d'autres l'heure.
const GREETINGS = [
  () => "On révise ?",
  (n) => n && `On révise, ${n} ?`,
  () => "On s'y remet ?",
  () => "Une petite pirouette dans tes cours ?",
  () => "Qu'est-ce qu'on apprend aujourd'hui ?",
  () => "Un petit quiz pour s'échauffer ?",
  () => "Allez, dix minutes de révision ?",
  () => "Quel cours au programme ?",
  () => "Tes flashcards t'attendent",
  () => "On fait travailler la mémoire ?",
  () => "Pas à pas, on y arrive",
  () => "On teste ce qui est resté ?",
  () => "Un cours, un quiz, et hop",
  () => "La mémoire, ça s'entraîne",
  () => "On révise tranquillement ?",
  (n) => n && `À toi de jouer, ${n}`,
  (n) => n && `Te revoilà, ${n} !`,
  () => "Une révision rapide ?",
  () => "On attaque quel chapitre ?",
  () => "Petite séance de révision ?",
  () => "Quelques cartes avec le café ?",
  () => "Petit rappel, grande mémoire",
];
const TIMED_GREETINGS = [
  { from: 5, to: 11, say: (n) => (n ? `Bonjour ${n}, on révise ?` : "Bonjour, on révise ?") },
  { from: 5, to: 11, say: () => "Un quiz avec le café ?" },
  { from: 12, to: 18, say: () => "Une révision pour la pause ?" },
  { from: 18, to: 22, say: (n) => (n ? `Bonsoir ${n}, on révise ?` : "Bonsoir, on révise ?") },
  { from: 18, to: 22, say: () => "Une dernière révision ce soir ?" },
  { from: 22, to: 29, say: () => "Encore debout ? Une dernière carte, alors." },
  { from: 22, to: 29, say: () => "Révision de minuit ?" },
];

function pickGreeting(name) {
  const hour = new Date().getHours();
  const h = hour < 5 ? hour + 24 : hour;
  const timed = TIMED_GREETINGS.filter((g) => h >= g.from && h < g.to).map((g) => g.say);
  const pool = Math.random() < 0.3 && timed.length ? timed : GREETINGS;
  const options = pool.map((f) => f(name)).filter(Boolean);
  let last = null;
  try { last = sessionStorage.getItem("pirouette.greeting"); } catch {}
  const choices = options.length > 1 ? options.filter((o) => o !== last) : options;
  const greeting = choices[Math.floor(Math.random() * choices.length)];
  try { sessionStorage.setItem("pirouette.greeting", greeting); } catch {}
  return greeting;
}

const plural = (n, one, many) => `${n} ${n > 1 ? many : one}`;

function renderStats(stats) {
  const sub = $("#hero-sub");
  if (!stats.courses) {
    sub.textContent = "Bienvenue ! Deux étapes pour bien démarrer :";
    return;
  }
  sub.innerHTML = stats.cards_today
    ? `<b>${plural(stats.cards_today, "carte t'attend", "cartes t'attendent")}</b> aujourd'hui.`
    : stats.decks ? "Tes cartes sont à jour pour aujourd'hui." : "Prêt pour un quiz ou quelques flashcards ?";
}

// Premier lancement : deux étapes (un semestre, un premier cours), cochées au fur et à mesure.
function renderGuide(config, folders, stats) {
  // L'IA (app Claude ou IA locale, en option) n'est pas demandée ici : elle se branche dans Réglages, au besoin.
  const steps = [
    { done: folders.length > 0, title: "Crée ton semestre",
      text: "Tes matières s'y rangent, avec la date de tes partiels et ton plan de révision.", action: `<button class="primary small" type="button" data-guide="semestre">Créer un semestre</button>` },
    { done: stats.courses > 0, title: "Importe ton premier cours",
      text: "Un PDF, un Word, un Pages… Pirouette repère les chapitres et prépare quiz et flashcards.", action: `<button class="primary small" type="button" data-guide="cours">Importer un cours</button>` },
  ];
  // Seulement au premier lancement : dès qu'un cours existe, le guide laisse la place au bouton Réviser.
  const current = stats.courses ? -1 : steps.findIndex((st) => !st.done);
  $("#home-guide").hidden = current === -1;
  $("#home-guide").innerHTML = steps.map((st, i) => `
    <li class="guide-step${st.done ? " done" : ""}${i === current ? " current" : ""}">
      <span class="guide-num">${st.done ? "✓" : i + 1}</span>
      <div><strong>${st.title}</strong><small class="muted">${st.text}</small>${i === current ? `<div class="guide-action">${st.action}</div>` : ""}</div>
    </li>`).join("");
  return current !== -1;
}
$("#home-guide").addEventListener("click", async (e) => {
  const step = e.target.closest("[data-guide]")?.dataset.guide;
  if (step === "semestre") {
    const name = await askText("Nom du semestre", "", "ex. Semestre 1, L2 S3…");
    if (name) await api("/api/folders", jsonBody("POST", { name }));
    openHome();
  }
  if (step === "cours") {
    const folders = (await api("/api/folders")).filter((f) => !f.archived);
    openNewCourse({ folder: folders[folders.length - 1]?.id || "" });
  }
});

// L'app s'ouvre sur l'accueil (le quiz du jour, les cours à réviser) ; l'ancien accueil ne sert plus qu'au tout
// premier lancement (le guide).
async function openStart() {
  const stats = await api("/api/stats").catch(() => ({ courses: 1 }));
  return stats.courses ? openAccueil() : openHome();
}
// « Bonjour, Pierre-Louis » le jour, « Bonsoir » le soir
function helloText(name) {
  const hour = new Date().getHours();
  const word = hour >= 18 || hour < 5 ? "Bonsoir" : "Bonjour";
  return name ? `${word}, ${name}` : word;
}

async function openHome() {
  const [profile, stats, config, folders] = await Promise.all([api("/api/profile"), api("/api/stats"), api("/api/config"), api("/api/folders")]);
  const guiding = renderGuide(config, folders, stats);
  renderHomeHeat(guiding);
  $("#setup-banner").hidden = guiding || config.claude_app || config.local.available || config.claude.available;
  $(".home-actions").hidden = guiding;
  state.course = null;
  state.profile = profile;
  state.stats = stats;
  $("#greeting").textContent = pickGreeting(profile.name);
  $("#name-prompt").hidden = profile.asked;
  renderStats(stats);
  const start = $("#home-start");
  start.textContent = !stats.courses ? "Créer mon premier cours" : "Réviser";
  setCrumbs();
  show("home");
}

$("#home-start").addEventListener("click", () => {
  const stats = state.stats || {};
  if (!stats.courses) return go("#/nouveau-cours");
  go("#/reviser/tout");
});

async function loadCourses() {
  if (state.coursesReady && $("#view-courses").hidden) show("courses");  // tout de suite, puis mise à jour
  const [courses, orphans, folders, progress, stats, profile, revs] = await Promise.all([
    api("/api/courses"), api("/api/quizzes?orphans=true"), api("/api/folders"),
    api("/api/progress").catch(() => ({ courses: [] })), api("/api/stats").catch(() => ({})),
    api("/api/profile").catch(() => ({ name: "", asked: true })),
    api("/api/revisions").catch(() => ({ today: [], done: [] })),
  ]);
  state.revStatus = revStatusBySubject(revs);
  state.profile = profile;
  state.course = null;
  state.newCards = null;
  state.courseProgress = Object.fromEntries(progress.courses.map((c) => [c.id, c]));
  setCrumbs();
  renderReviewSets();

  $("#course-count").textContent = courses.length ? `· ${courses.length}` : "";
  $("#courses-empty").hidden = courses.length > 0;
  renderFolders(courses, folders);
  renderPhoneHint(courses);

  $("#orphans").hidden = orphans.length === 0;
  $("#orphan-list").innerHTML = orphans.map((q) => quizItem(q, null, null, { play: true })).join("");
  if ($("#view-courses").hidden) show("courses");
  state.coursesReady = true;
}

// ---------- Accueil : le quiz du jour et les révisions de chaque cours ----------
async function openAccueil() {
  if (state.accueilReady && $("#view-accueil").hidden) show("accueil");  // tout de suite, puis mise à jour
  await state.revisionSaving;  // une révision qui vient de finir : sa note est enregistrée avant de relire la liste
  // Une seule demande au serveur pour toute la page
  const home = await api("/api/home").catch(() => ({}));
  const profile = home.profile || { name: "", asked: true }, progress = home.progress || { courses: [] };
  const stats = home.stats || {}, revs = home.revisions || { today: [], done: [], upcoming: [] };
  state.profile = profile;
  state.course = null;
  state.revisions = revs;
  noteColors([...revs.today, ...revs.done, ...revs.upcoming].map((r) => ({ id: r.course_id, color: r.color })));
  setCrumbs();
  $("#review-home-exam").hidden = !stats.next_exam;
  if (stats.next_exam) {  // court, à droite de « Bonjour » ; la phrase entière au survol
    const x = stats.next_exam, box = $("#review-home-exam");
    box.innerHTML = x.days <= 0 ? "<b>Partiels en cours</b>" : `<b>Partiels dans ${plural(x.days, "jour", "jours")}</b>`;
    box.title = `${x.course ? `${x.course} : ` : ""}${x.days <= 0 ? "semaine de partiels en cours" : `partiels le ${dayLong(x.date)}`}`;
  }
  $("#hello").textContent = helloText(profile.name);
  $("#name-prompt").hidden = profile.asked;
  state.homeProgress = progress;
  state.plannedToday = home.planned || [];
  renderQueue(revs, progress);
  renderNextDays(revs.next || []);
  renderAfterClass(revs.after_class || []);
  renderPrepareAll($("#prepare-all"));
  if ($("#view-accueil").hidden) show("accueil");
  state.accueilReady = true;
}

// Les cours à réviser aujourd'hui qui ont de quoi faire un quiz (cartes ou questions)
const quizzable = (r) => r.cards + (mixQuestions() ? r.questions : 0) > 0;
const revPick = (list) => {
  const by = {};
  for (const r of list) (by[r.course_id] ||= []).push(r.file_id);
  return Object.entries(by).map(([c, files]) => `${c}:${files.join(",")}`).join(";");
};

// « Relire le cours » : le fichier d'origine (PDF, Word…) s'ouvre dans son app
async function openCourseFile(courseId, fileId) {
  try {
    const r = await api(`/api/courses/${courseId}/files/${fileId}/open`, { method: "POST" });
    if (!r.ok) notify("Ouvre Pirouette sur ton Mac ou ton PC pour relire le fichier.");
    else if (r.copy) {  // pas de dossier suivi : une copie s'ouvre (on le dit, une fois par matière)
      let told = {};
      try { told = JSON.parse(localStorage.getItem("pirouette.copyTold") || "{}"); } catch {}
      if (!told[courseId]) {
        notify("C'est une copie de ton cours : ce que tu y changes ne va pas dans ton fichier. Pour ouvrir ton vrai fichier, choisis son dossier dans les Réglages de la matière (Dossier suivi).");
        told[courseId] = 1;
        try { localStorage.setItem("pirouette.copyTold", JSON.stringify(told)); } catch {}
      }
    }
  } catch (err) { notify(err.message); }
}

const REV_DOC = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"/><path d="M14 3v6h6"/></svg>';
function nextIn(days) {
  return days <= 0 ? "aujourd'hui" : days === 1 ? "demain" : `dans ${days} jours`;
}
// Le nom affiché : la matière, puis le cours à réviser (« Psychanalyse · Le rêve »). Une révision porte toujours sur
// un seul cours de la matière : sans son nom, on croyait devoir réviser toute la matière. Le cours n'est omis que
// s'il porte le nom de la matière.
const sameName = (a, b) => String(a || "").trim().toLowerCase() === String(b || "").trim().toLowerCase();
function revName(r) {
  return `${escapeHtml(r.course)}${r.title && !sameName(r.title, r.course) ? ` <span>· ${escapeHtml(r.title)}</span>` : ""}`;
}
const revText = (r) => (r.title && !sameName(r.title, r.course) ? `${r.course} · ${r.title}` : r.course);
// ---------- Accueil : la file des révisions du jour ----------
// En haut, en grand, la révision à faire maintenant (la plus en retard d'abord) : le seul « Commencer » de la page.
// Dessous, le reste de la journée (au survol : « Relire », « Repousser » ; « C'est relu » pour un cours sans quiz), ce qui est fait, et les jours
// suivants en une ligne. Un jour sans révision, la grande carte est le quiz du jour (court).
const DAILY_LIMIT = 15;  // le quiz du jour : 15 questions, ≈ 10 min
const ICON_CHECK = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12l5 5L20 7"/></svg>';
const ICON_PLAY = '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8 5.5v13a1 1 0 0 0 1.5.86l10.5-6.5a1 1 0 0 0 0-1.72L9.5 4.64A1 1 0 0 0 8 5.5z"/></svg>';
const ICON_LATER = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h12M13 6l6 6-6 6"/></svg>';
function revWhen(r, now = new Date()) {
  if (r.late && !r.extra) return { text: `En retard de ${plural(r.late, "jour", "jours")}`, late: true };
  if (!r.start) return { text: "Aujourd'hui", late: false };
  const start = new Date(r.start), end = new Date(r.end || r.start);
  if (end < now) return { text: `En retard · prévue à ${hourText(r.start)}`, late: true };
  if (start <= now) return { text: "Maintenant", late: false };
  return { text: `À ${hourText(r.start)}`, late: false };
}
// La file unique de la journée : les cours à réviser, puis les cartes arrivées à leur date (toutes matières), puis
// ce qu'on rate le plus. Les deux derniers n'apparaissent que s'il y a quelque chose.
function queueExtras(progress) {
  const due = progress.today || { cards: 0, questions: 0 }, weak = progress.weak || { cards: 0, questions: 0 };
  const nDue = due.cards + (mixQuestions() ? due.questions : 0), nWeak = weak.cards + (mixQuestions() ? weak.questions : 0);
  const out = [];
  if (nDue) out.push({ id: "due", icon: "▤", title: "Cartes à revoir", label: plural(nDue, "carte ou question", "cartes et questions"),
    note: "Arrivées à leur date, dans toutes tes matières", minutes: Math.max(2, Math.round(due.cards * 0.2 + (mixQuestions() ? due.questions * 0.5 : 0))) });
  if (nWeak) out.push({ id: "weak", icon: "↺", title: "À retravailler", label: plural(nWeak, "notion", "notions"),
    note: "Ce que tu rates le plus, toutes matières", minutes: Math.max(2, Math.round(nWeak * 0.4)) });
  return out;
}
function renderQueue(revs, progress) {
  let pending = revs.today;
  const done = revs.done, all = pending.length + done.length;
  // Un cours qu'on vient de relire (« Relire » sur n'importe quelle ligne) passe en tête : son quiz est à un clic
  const read = pending.find((r) => `${r.course_id}:${r.file_id}` === state.justRead);
  if (read) pending = [read, ...pending.filter((r) => r !== read)];
  const extras = queueExtras(progress);
  const hero = pending[0];
  let top;
  if (hero) {
    const w = revWhen(hero), hk = `${hero.course_id}:${hero.file_id}`;
    const go = hero.mode === "exercices" ? `<button class="primary" type="button" data-q="rate" data-key="${hk}">J'ai fait mes exercices</button>`
      : quizzable(hero) && hero.mode !== "relecture" ? `<button class="primary" type="button" data-q="go" data-key="${hk}">Commencer</button>`
      : `<button class="primary" type="button" data-q="done" data-key="${hk}">C'est relu</button>`;
    // L'autre façon, en petit : le quiz quand même (exercices, relecture), ou valider sans quiz
    const other = hero.mode !== "quiz" && quizzable(hero)
      ? `<button class="q-link" type="button" data-q="go" data-key="${hk}">${ICON_PLAY}Faire le quiz quand même</button>`
      : hero.mode === "quiz" && quizzable(hero)
        ? `<button class="q-link" type="button" data-q="done" data-key="${hk}" title="Compter la révision comme faite, sans le quiz">${ICON_CHECK}C'est relu, valider sans quiz</button>` : "";
    top = `<div class="q-hero" style="--c:${subjectColor(hero.course_id)}" data-hero="${hero.course_id}:${hero.file_id}">
      <span class="q-ring" style="--m:${Math.round((100 * done.length) / all)}%"><span>${done.length}/${all}</span></span>
      <div class="q-txt"><div class="q-when${w.late && hero !== read ? " late" : ""}">${escapeHtml(hero === read ? (hero.mode === "exercices" ? "Tu viens de le relire : place aux exercices"
        : quizzable(hero) && hero.mode === "quiz" ? "Tu viens de le relire : on vérifie avec le quiz ?" : "Tu viens de le relire") : w.text)}</div><h2>${revName(hero)} <small>${minLabel(hero.minutes)}</small></h2>
        <div class="q-small"><button class="q-link" type="button" data-q="later" data-key="${hero.course_id}:${hero.file_id}" title="Un imprévu : à un autre jour">${ICON_LATER}Repousser</button>${other}</div></div>
      <div class="q-acts">
        <button class="ghost" type="button" data-q="read" data-key="${hero.course_id}:${hero.file_id}">${REV_DOC}Relire « ${escapeHtml(hero.title || "le cours")} »</button>${go}</div>
    </div>`;
  } else if (extras.length) {  // plus de cours à réviser : les cartes arrivées à leur date, puis ce qu'on rate
    const x = extras[0];
    top = `<div class="q-hero" style="--c:var(--accent)" data-hero="${x.id}">
      <span class="q-ring" style="--m:${all ? Math.round((100 * done.length) / (all + extras.length)) : 0}%"><span>${x.icon}</span></span>
      <div class="q-txt"><div class="q-when">${x.title}</div><h2>${x.label} <small>environ ${minLabel(x.minutes)}</small></h2>
        <div class="q-small muted">${x.note}</div></div>
      <div class="q-acts"><button class="primary" type="button" data-q="extra" data-x="${x.id}">Commencer</button></div>
    </div>`;
  } else {
    const t = progress.today || { cards: 0, questions: 0 };
    const n = Math.min(DAILY_LIMIT, t.cards + (mixQuestions() ? t.questions : 0));
    top = `<div class="q-hero" style="--c:var(--accent)" data-hero="quiz">
      <span class="q-ring" style="--m:${done.length ? 100 : 0}%"><span>${done.length ? "✓" : n}</span></span>
      <div class="q-txt"><div class="q-when">${done.length ? "Tout est révisé aujourd'hui ✓" : "Quiz rapide"}</div>
        <h2>${n ? `${done.length ? "Quiz rapide · " : ""}${plural(n, "question", "questions")} <small>environ ${Math.max(2, Math.round(n * 0.6))} min</small>` : "Tout est à jour"}</h2></div>
      <div class="q-acts">${n ? `<button class="primary" type="button" data-q="quiz">Commencer</button>` : ""}</div>
    </div>`;
  }
  const rows = pending.slice(1).map((r) => {
    const w = revWhen(r), key = `${r.course_id}:${r.file_id}`;
    return `<div class="q-row" style="--c:${subjectColor(r.course_id)}">
      <span class="q-h">${r.start ? `${r.start.slice(11, 16)} – ${r.end.slice(11, 16)}` : ""}</span><span class="q-dot"></span>
      <div class="q-name"><b>${revName(r)}</b>${w.late ? `<span class="q-late">${escapeHtml(w.text)}</span>` : ""}</div>
      <div class="q-icons">
        ${r.mode === "exercices" ? `<button class="q-ico q-ico-go" type="button" data-q="rate" data-key="${key}">${ICON_CHECK}Exercices faits</button>`
          : quizzable(r) && r.mode !== "relecture" ? `<button class="q-ico q-ico-go" type="button" data-q="go" data-key="${key}">${ICON_PLAY}Faire le quiz</button>`
          : `<button class="q-ico" type="button" data-q="done" data-key="${key}">${ICON_CHECK}C'est relu</button>`}
        <button class="q-ico" type="button" data-q="read" data-key="${key}">${REV_DOC}Relire</button>
        <button class="q-ico" type="button" data-q="later" data-key="${key}">${ICON_LATER}Repousser</button>
      </div></div>`;
  }).join("");
  const extraRows = extras.slice(hero ? 0 : 1).map((x) => `<div class="q-row q-extra" style="--c:var(--accent)">
      <span class="q-h"></span><span class="q-x" aria-hidden="true">${x.icon}</span>
      <div class="q-name"><b>${x.title}</b><span class="q-sub">${x.label} · ${x.note.toLowerCase()}</span></div>
      <div class="q-icons"><span class="q-min">≈ ${minLabel(x.minutes)}</span></div></div>`).join("");
  // Les révisions programmées du jour (Planning › Programmer)
  const planned = (state.plannedToday || []).filter((p) => !p.done);
  const plannedRows = planned.map((p) => `<div class="q-row q-planned" style="--c:${subjectColor(p.course_id)}">
      <span class="q-h">${p.start ? `${p.start.slice(11, 16)} – ${p.end.slice(11, 16)}` : ""}</span><span class="q-dot"></span>
      <div class="q-name"><b>${escapeHtml(p.course)}${p.kind === "course" ? "" : ` <span>· ${escapeHtml(p.title)}</span>`}</b><span class="q-late q-prog">Programmé</span></div>
      <div class="q-icons"><button class="q-ico q-ico-go" type="button" data-q="planned" data-planned="${p.id}">${ICON_PLAY}Commencer</button></div></div>`).join("");
  const doneRow = done.length ? `<div class="q-done"><span class="ok">✓ Fait aujourd'hui</span>${done.map((r) => `<span class="q-chip" style="--c:${subjectColor(r.course_id)}"><i></i>${escapeHtml(revText(r))}</span>`).join("")}</div>` : "";
  const heroKey = hero ? `${hero.course_id}:${hero.file_id}` : "quiz";
  const rise = state.queueHero && state.queueHero !== heroKey;  // la suivante remonte en glissant
  state.queueHero = heroKey;
  $("#rev-queue").innerHTML = `${top.replace('class="q-hero"', `class="q-hero${rise ? " rise" : ""}"`)}
    ${rows || extraRows || plannedRows ? `<div class="q-list"><div class="q-sect">Ensuite aujourd'hui</div>${plannedRows}${rows}${extraRows}</div>` : ""}${doneRow}`;
}
function renderNextDays(next) {
  const box = $("#next-widget");
  box.hidden = !next.length;
  noteColors(next.map((r) => ({ id: r.course_id, color: r.color })));
  const today = new Date(); today.setHours(12, 0, 0, 0);
  const when = (iso) => {
    const d = new Date(`${iso.slice(0, 10)}T12:00:00`), n = Math.round((d - today) / 86400000);
    if (n === 1) return "Demain";
    if (n < 7) return d.toLocaleDateString("fr-FR", { weekday: "long" }).replace(/^./, (c) => c.toUpperCase());
    return d.toLocaleDateString("fr-FR", { weekday: "short", day: "numeric", month: "short" }).replace(/\./g, "").replace(/^./, (c) => c.toUpperCase());
  };
  box.innerHTML = `<h3>Prochaines révisions</h3><div class="next-row">${next.map((r) => `<div class="day-ev" style="--c:${subjectColor(r.course_id)}">
      <i></i><div><b>${escapeHtml(revText(r))}</b><small>${when(r.start)} · ${r.start.slice(11, 16)} – ${r.end.slice(11, 16)}</small></div></div>`).join("")}</div>`;
}
$("#rev-queue").addEventListener("click", async (e) => {
  const b = e.target.closest("[data-q]");
  if (!b) return;
  const action = b.dataset.q;
  if (action === "planned") return startPlanned((state.plannedToday || []).find((p) => p.id === b.dataset.planned));
  if (action === "quiz") return startSession({ mode: "today", limit: DAILY_LIMIT }, { title: "Quiz rapide", back: "#/accueil" });
  if (action === "extra") return b.dataset.x === "weak"
    ? startSession({ mode: "weak" }, { title: "À retravailler", back: "#/accueil" })
    : startSession({ mode: "today" }, { title: "Cartes à revoir", back: "#/accueil" });
  const [c, f] = b.dataset.key.split(":");
  const r = (state.revisions?.today || []).find((x) => x.course_id === c && x.file_id === f);
  if (action === "read") {
    // Le fichier s'ouvre à côté ; ici, ce cours passe tout de suite en tête, son quiz à un clic
    state.justRead = `${c}:${f}`;
    if (state.revisions && state.homeProgress) renderQueue(state.revisions, state.homeProgress);
    return openCourseFile(c, f);
  }
  state.justRead = null;
  if (action === "go") return startSession({ mode: "revision", pick: `${c}:${f}` }, { title: r ? revText(r) : "Révision", back: "#/accueil" });
  if (action === "later") return askPostpone(b, c, f, Boolean(r?.extra));
  if (action === "rate") return askRating(b, c, f);
  b.disabled = true;
  await api(`/api/revisions/${c}/${f}/done`, jsonBody("POST", { extra: Boolean(r?.extra) })).catch((err) => notify(err.message));
  openAccueil();
});
// Exercices faits : comment ça s'est passé ? Difficile : la révision revient demain ; moyen ou facile : elle s'espace
function askRating(button, c, f) {
  document.querySelector(".wk-ask")?.remove();
  const ask = document.createElement("div");
  ask.className = "wk-ask q-later q-rate";
  ask.innerHTML = `<p>Tes exercices, c'était…</p>
    <div class="q-days"><button class="ghost small" type="button" data-rating="difficile">Difficile</button>
      <button class="ghost small" type="button" data-rating="moyen">Moyen</button>
      <button class="primary small" type="button" data-rating="facile">Facile</button></div>
    <p class="muted small-text">Difficile : on y revient demain. Sinon, la prochaine révision s'espace.</p>`;
  document.body.append(ask);
  const box = button.getBoundingClientRect();
  Object.assign(ask.style, { left: `${Math.max(8, Math.min(window.innerWidth - ask.offsetWidth - 8, box.left))}px`,
    top: `${Math.min(window.innerHeight - ask.offsetHeight - 8, box.bottom + 6)}px` });
  const close = () => { ask.remove(); document.removeEventListener("pointerdown", outside, true); };
  const outside = (e) => { if (!ask.contains(e.target)) close(); };
  setTimeout(() => document.addEventListener("pointerdown", outside, true));
  ask.addEventListener("click", async (e) => {
    const rating = e.target.closest("[data-rating]")?.dataset.rating;
    if (!rating) return;
    close();
    await api(`/api/revisions/${c}/${f}/done`, jsonBody("POST", { rating })).catch((err) => notify(err.message));
    openAccueil();
  });
}
// « Repousser » : demain, après-demain, ou le jour qu'on veut (Calendrier suit)
function askPostpone(button, c, f, extra) {
  document.querySelector(".wk-ask")?.remove();
  const day = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return isoDay(d); };
  const label = (n) => new Date(`${day(n)}T12:00:00`).toLocaleDateString("fr-FR", { weekday: "long", day: "numeric" });
  const ask = document.createElement("div");
  ask.className = "wk-ask q-later";
  ask.innerHTML = extra
    ? `<p>Cette révision était pour avant ton cours : on la saute ?</p><div><button class="primary small" type="button" data-day="${day(1)}">La sauter</button></div>`
    : `<p>Repousser à…</p>
      <div class="q-days"><button class="ghost small" type="button" data-day="${day(1)}">Demain</button>
        <button class="ghost small" type="button" data-day="${day(2)}">${label(2).replace(/^./, (x) => x.toUpperCase())}</button></div>
      <label class="q-pick">Un autre jour <input type="date" min="${day(1)}" value="${day(3)}" id="q-later-date"></label>
      <div><button class="primary small" type="button" data-pick="1">Repousser</button></div>`;
  document.body.append(ask);
  const box = button.getBoundingClientRect();
  Object.assign(ask.style, { left: `${Math.max(8, Math.min(window.innerWidth - ask.offsetWidth - 8, box.left))}px`,
    top: `${Math.min(window.innerHeight - ask.offsetHeight - 8, box.bottom + 6)}px` });
  const close = () => { ask.remove(); document.removeEventListener("pointerdown", outside, true); };
  const outside = (e) => { if (!ask.contains(e.target)) close(); };
  setTimeout(() => document.addEventListener("pointerdown", outside, true));
  ask.addEventListener("click", async (e) => {
    const b = e.target.closest("[data-day], [data-pick]");
    if (!b) return;
    const target = b.dataset.day || ask.querySelector("#q-later-date").value;
    if (!target) return;
    close();
    await api(`/api/revisions/${c}/${f}/postpone`, jsonBody("POST", { extra, day: target })).catch((err) => notify(err.message));
    openAccueil();
  });
}

// Après une séance (emploi du temps) sans nouveau cours ajouté : « Tu as eu Neurosciences ce matin »
function renderAfterClass(list) {
  $("#after-class").innerHTML = list.map((a) => {
    const file = a.new_files[0];
    const go = file
      ? `<button class="primary small" type="button" data-after-add="${a.course_id}" data-name="${escapeHtml(file)}">Ajouter ${escapeHtml(file)}</button>`
      : `<a class="button primary small" href="#/cours/${a.course_id}/fichiers">Ajouter le cours</a>`;
    return `<div class="after-row" style="--c:${subjectColor(a.course_id)}">
      <span class="after-ic" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg></span>
      <span class="after-text"><b>Tu as eu ${escapeHtml(a.course)} ${escapeHtml(a.when)}</b>
        <small>${file ? `Nouveau dans ton dossier : ${escapeHtml(file)}.` : "Ajoute le cours pour le réviser ce soir."}</small></span>
      <span class="after-acts">${go}<button class="link-button" type="button" data-after-skip="${escapeHtml(a.uid)}">Pas de nouveau cours</button></span>
    </div>`;
  }).join("");
}
$("#after-class").addEventListener("click", async (e) => {
  const skip = e.target.closest("[data-after-skip]");
  if (skip) {
    await api("/api/agenda/dismiss", jsonBody("POST", { uid: skip.dataset.afterSkip })).catch(() => {});
    return openAccueil();
  }
  const add = e.target.closest("[data-after-add]");
  if (add) {
    add.disabled = true;
    try {
      await api(`/api/courses/${add.dataset.afterAdd}/watch/add`, jsonBody("POST", { names: [add.dataset.name] }));
      go(`#/cours/${add.dataset.afterAdd}/fichiers`);
    } catch (err) { notify(err.message); add.disabled = false; }
  }
});

// Toutes les 10 minutes : l'emploi du temps relu (s'il date de plus d'une heure) et, après chaque séance, le dossier
// suivi de la matière (le cours modifié pendant la séance est relu)
async function agendaTick() {
  const r = await api("/api/agenda/tick", { method: "POST" }).catch(() => null);
  // Seulement si l'Accueil est bien à l'écran : une séance lancée depuis l'Accueil garde l'adresse #/accueil, et la
  // recharger ici la fermait en plein milieu
  if (r && (r.refreshed || r.scanned.length) && location.hash.startsWith("#/accueil") && !$("#view-accueil").hidden
      && !document.querySelector("dialog[open]")) openAccueil();
  if (r && r.refreshed && location.hash.startsWith("#/planning")) openPlanning(undefined, true);
}
setTimeout(agendaTick, 4000);
setInterval(agendaTick, 10 * 60 * 1000);

// ---------- Réglages › Emploi du temps ----------
function agendaAgo(iso) {
  if (!iso) return "";
  const min = Math.round((Date.now() - new Date(iso)) / 60000);
  return min < 1 ? "à l'instant" : min < 60 ? `il y a ${min} min` : `il y a ${plural(Math.round(min / 60), "heure", "heures")}`;
}
function renderAgendaView(v) {
  state.agenda = v;
  if (document.activeElement !== $("#agenda-url")) $("#agenda-url").value = v.url || "";
  $("#agenda-refresh").hidden = !v.url;
  const st = $("#agenda-status");
  st.hidden = !v.url;
  st.classList.toggle("bad", Boolean(v.error));
  st.textContent = v.error ? `Lecture impossible : ${v.error}${v.count ? ` (on garde les ${v.count} cours déjà lus)` : ""}`
    : `✓ ${plural(v.count, "séance trouvée", "séances trouvées")} · actualisé ${agendaAgo(v.fetched_at)} · relu toutes les heures`;
  $("#agenda-subjects").hidden = !v.subjects.length;
  const options = (row) => [...v.courses.map((c) => `<option value="${c.id}"${row.course_id === c.id ? " selected" : ""}>${escapeHtml(c.name)}</option>`),
    `<option value="none"${row.course_id ? "" : " selected"}>Aucune</option>`].join("");
  $("#agenda-map").innerHTML = v.subjects.map((row) => `<div class="agenda-row${row.course_id ? "" : " off"}">
      <span class="agenda-name">${escapeHtml(row.summary)}<small>${plural(row.count, "séance", "séances")}</small></span>
      <span class="agenda-arrow" aria-hidden="true">→</span>
      <select data-summary="${escapeHtml(row.summary)}" aria-label="Matière de ${escapeHtml(row.summary)}"${row.course_id ? ` style="--c:${subjectColor(row.course_id)}"` : ""}>${options(row)}</select>
    </div>`).join("");
}
async function renderAgendaSettings() {
  try { renderAgendaView(await api("/api/agenda")); } catch (err) { notify(err.message); }
  try { renderCalendarView(await api("/api/calendar")); } catch { $("#cal-sync").hidden = true; }
  try { renderMacView(await api("/api/mac")); } catch { $("#mac-keep").hidden = true; }
  renderMsSettings();
}

// Réglages › Synchronisations : vert = à jour, orange = pas de nouvelles depuis un moment, rouge = erreur à régler.
// Une pastille rouge sur « Réglages » dès qu'une synchronisation est en erreur.
const HEALTH_TEXT = { ok: "À jour", late: "Pas de mise à jour récente", error: "Erreur" };
async function renderHealth({ quiet = false } = {}) {
  const data = await api("/api/health").catch(() => null);
  if (!data) return;
  document.querySelector('[data-nav="reglages"]')?.classList.toggle("has-alert", data.errors > 0);
  document.querySelector('[data-pref="etat"]')?.classList.toggle("has-alert", data.errors > 0);
  if (quiet) return;
  $("#health-list").innerHTML = data.rows.length ? data.rows.map((r) => `<div class="health-row ${r.state}">
      <span class="health-dot" aria-hidden="true"></span>
      <span class="health-text"><b>${escapeHtml(r.label)}</b><small>${escapeHtml(r.detail)}</small></span>
      <span class="health-when">${HEALTH_TEXT[r.state]}${r.at ? `<small>${sinceText(r.at)}</small>` : ""}</span>
      ${r.state !== "ok" ? `<button class="ghost small" type="button" data-health-go="${escapeHtml(r.pref)}">Régler</button>` : ""}
    </div>`).join("")
    : `<p class="muted">Rien à synchroniser pour l'instant : ni emploi du temps, ni Calendrier, ni téléphone, ni dossier suivi.</p>`;
  $("#health-note").textContent = data.errors ? `${plural(data.errors, "problème", "problèmes")} à régler` : "Tout fonctionne.";
}
$("#health-refresh").addEventListener("click", async () => {
  $("#health-refresh").disabled = true;
  // Relire l'emploi du temps et réécrire le Calendrier tout de suite, puis l'état
  await api("/api/agenda/refresh", { method: "POST" }).catch(() => {});
  await api("/api/calendar/sync", { method: "POST" }).catch(() => {});
  await renderHealth();
  $("#health-refresh").disabled = false;
});
$("#health-list").addEventListener("click", (e) => {
  const go = e.target.closest("[data-health-go]")?.dataset.healthGo;
  if (!go) return;
  if (go.startsWith("cours:")) location.hash = `#/cours/${go.slice(6)}/reglages`;
  else showPref(go);
});
setTimeout(() => renderHealth({ quiet: true }), 8000);
setInterval(() => renderHealth({ quiet: true }), 15 * 60 * 1000);

// Réglages › OneDrive et OneNote : se connecter (ou se déconnecter) une fois pour toutes les matières
async function renderMsSettings() {
  const ms = await api("/api/microsoft").catch(() => ({ available: false }));
  $("#ms-card").hidden = !ms.available;
  // Deux encarts dans la rubrique : chacun garde son titre (la règle « un seul encart → pas de titre » a tourné avant)
  document.querySelectorAll("#ms-card > h2, #agenda-card > h2").forEach((h) => h.classList.toggle("pref-dup", !ms.available));
  $("#ms-status").textContent = ms.connected ? `Connecté : ${ms.account || "compte Microsoft"}` : "";
  $("#ms-status").hidden = !ms.connected;
  $("#ms-connect").hidden = Boolean(ms.connected);
  $("#ms-disconnect").hidden = !ms.connected;
  renderMsSubjects();
}
$("#ms-connect").addEventListener("click", async () => {
  try { await api("/api/microsoft/connect", { method: "POST" }); }
  catch (err) { return notify(err.message); }
  $("#ms-status").hidden = false;
  $("#ms-status").textContent = "Termine la connexion dans ton navigateur…";
  let tries = 0;
  clearInterval(state.msPoll);
  state.msPoll = setInterval(async () => {
    const now = await api("/api/microsoft").catch(() => ({}));
    if (now.connected || ++tries > 120) { clearInterval(state.msPoll); renderMsSettings(); }
  }, 2000);
});
$("#ms-disconnect").addEventListener("click", async () => {
  await api("/api/microsoft/disconnect", { method: "POST" }).catch(() => {});
  renderMsSettings();
});

// Sur ce Mac : rester dans la barre des menus, ouvrir au démarrage
function renderMacView(v) {
  $("#mac-keep").hidden = !v.desktop_mac;
  $("#mac-menubar").checked = v.menubar_keep;
  $("#mac-login-row").hidden = !v.login_available;
  $("#mac-login").checked = v.login;
}
for (const [id, field] of [["#mac-menubar", "menubar_keep"], ["#mac-login", "login"]]) {
  $(id).addEventListener("change", async () => {
    try { renderMacView(await api("/api/mac", jsonBody("PUT", { [field]: $(id).checked }))); }
    catch (err) { notify(err.message); renderMacView(await api("/api/mac").catch(() => ({ desktop_mac: true }))); }
  });
}

const DURATIONS = [5, 10, 15, 20, 25, 30, 45, 60, 90];
const minLabel = (m) => (m >= 60 ? `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60}` : ""}` : `${m} min`);
function durationOptions(first) {
  return [`<option value="0">${first}</option>`, ...DURATIONS.map((m) => `<option value="${m}">${minLabel(m)}</option>`)].join("");
}

// Les révisions dans le Calendrier du Mac (calendrier « Pirouette »)
function renderCalendarView(v) {
  const all = $("#rev-minutes-all");
  if (!all.options.length) all.innerHTML = durationOptions("Automatique");
  all.value = String(v.rev_minutes || 0);
  $("#cal-sync").hidden = !v.available;
  $("#cal-on").checked = v.enabled;
  const sel = $("#cal-hour");
  if (!sel.options.length) {
    const hours = [];
    for (let h = 7; h <= 22; h++) for (const m of ["00", "30"]) hours.push(`${String(h).padStart(2, "0")}:${m}`);
    sel.innerHTML = hours.map((x) => `<option value="${x}">${x.replace(":", " h ").replace(" h 00", " h")}</option>`).join("");
  }
  sel.value = v.hour;
  $("#cal-mode").value = v.mode || "daily";
  document.querySelectorAll(".cal-hour").forEach((el) => { el.hidden = !v.enabled; });
  const st = $("#cal-status");
  st.hidden = !v.enabled;
  st.classList.toggle("bad", Boolean(v.error));
  st.textContent = v.error || `✓ ${v.mode === "detail" ? plural(v.count, "révision prévue", "révisions prévues") : plural(v.count, "jour de révision prévu", "jours de révision prévus")} dans le calendrier « Pirouette »${v.where ? ` (compte ${v.where})` : ""} · à jour ${agendaAgo(v.synced_at)}`;
}
$("#cal-on").addEventListener("change", async () => {
  const st = $("#cal-status");
  st.hidden = false;
  st.classList.remove("bad");
  st.textContent = $("#cal-on").checked ? "Le Mac va te demander l'autorisation d'accéder à Calendrier…" : "";
  try { renderCalendarView(await api("/api/calendar", jsonBody("PUT", { enabled: $("#cal-on").checked }))); }
  catch (err) { notify(err.message); }
});
$("#rev-minutes-all").addEventListener("change", async () => {
  try { await api("/api/rev-minutes", jsonBody("PUT", { minutes: Number($("#rev-minutes-all").value) })); }
  catch (err) { notify(err.message); }
});
$("#cal-mode").addEventListener("change", async () => {
  try { renderCalendarView(await api("/api/calendar", jsonBody("PUT", { mode: $("#cal-mode").value }))); }
  catch (err) { notify(err.message); }
});
$("#cal-hour").addEventListener("change", async () => {
  try { renderCalendarView(await api("/api/calendar", jsonBody("PUT", { hour: $("#cal-hour").value }))); }
  catch (err) { notify(err.message); }
});
$("#agenda-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const btn = $("#agenda-save");
  btn.disabled = true;
  btn.textContent = "Lecture…";
  try { renderAgendaView(await api("/api/agenda", jsonBody("PUT", { url: $("#agenda-url").value.trim() }))); }
  catch (err) { notify(err.message); }
  btn.disabled = false;
  btn.textContent = "Enregistrer";
});
$("#agenda-refresh").addEventListener("click", async () => {
  $("#agenda-refresh").disabled = true;
  try { renderAgendaView(await api("/api/agenda/refresh", { method: "POST" })); } catch (err) { notify(err.message); }
  $("#agenda-refresh").disabled = false;
});
$("#agenda-map").addEventListener("change", async (e) => {
  const sel = e.target.closest("select[data-summary]");
  if (!sel) return;
  try { renderAgendaView(await api("/api/agenda/map", jsonBody("PUT", { summary: sel.dataset.summary, course_id: sel.value }))); }
  catch (err) { notify(err.message); }
});
