// ---------- Mises à jour de l'app ----------
// Au lancement : s'il existe une version plus récente, une petite fenêtre propose de l'installer en un clic.
const UPDATE_ERRORS = {
  offline: "Impossible de vérifier : pas de connexion à Internet ?",
  private: "Les versions sont publiées sur un dépôt GitHub privé : Pirouette ne peut pas les voir toute seule. "
    + "Rends le dépôt public (ou publie les versions ailleurs) pour activer les mises à jour automatiques.",
  unavailable: "GitHub ne répond pas pour l'instant. Réessaie plus tard.",
};

async function checkUpdate({ quiet = false } = {}) {
  let info;
  try {
    info = await api("/api/update");
  } catch (err) {
    if (!quiet) setStatus("#update-status", err.message, false);
    return;
  }
  state.update = info;
  state.desktop = Boolean(info.desktop);
  if (info.ready) {
    if (!quiet) setStatus("#update-status", RESTARTS_ITSELF ? "La mise à jour est prête : clique sur « Redémarrer maintenant »."
      : "La mise à jour est prête : quitte Pirouette puis rouvre-la.", true);
    return showUpdateReady({ popup: !quiet });
  }
  if (!quiet) {
    if (info.error) setStatus("#update-status", UPDATE_ERRORS[info.error] || info.error, false);
    else setStatus("#update-status", info.available ? `La version ${info.latest} est disponible.` : "Tu as la dernière version.", true);
  }
  if (info.available && RESTARTS_ITSELF && info.can_install && state.desktop) return downloadQuietly(info);
  if (info.available) showUpdateToast(info);
}
// Windows : la nouvelle version se télécharge en arrière-plan, puis s'installe à la prochaine fermeture de Pirouette
async function downloadQuietly(info) {
  if (state.updateDownloading) return;
  state.updateDownloading = true;
  try {
    const response = await fetch("/api/update/install", jsonBody("POST", { url: info.url }));
    if (!response.ok) throw new Error();
    for await (const event of ndjson(response)) {
      if (event.type === "error") throw new Error(event.message);
      if (event.type === "done") {
        info.ready = true;
        try { if (sessionStorage.getItem("pirouette.updateLater") === info.latest) return; } catch {}
        return showUpdateReady({ popup: false });
      }
    }
  } catch {
    showUpdateToast(info);  // téléchargement raté : on propose le bouton habituel
  } finally {
    state.updateDownloading = false;
  }
}

function showUpdateToast(info) {
  let dismissed = null;
  try { dismissed = sessionStorage.getItem("pirouette.updateLater"); } catch {}
  if (dismissed === info.latest && $("#view-settings").hidden) return;
  $("#update-text").innerHTML = `<b>Pirouette ${escapeHtml(info.latest)}</b> est disponible.`
    + (info.can_install ? " Tes cours et tes cartes sont gardés." : "");
  $("#update-go").textContent = info.can_install ? "Mettre à jour" : "Télécharger";
  $("#update-go").disabled = false;
  $("#update-go").hidden = false;
  $("#update-later").hidden = false;
  $("#update-later").textContent = "Plus tard";
  $("#update-progress").hidden = true;
  $("#update-toast").hidden = false;
}

$("#update-later").addEventListener("click", () => {
  try { sessionStorage.setItem("pirouette.updateLater", state.update?.latest || ""); } catch {}
  $("#update-toast").hidden = true;
});

// Quitter Pirouette (pour que la mise à jour s'installe). Le serveur de l'app arrête le programme lui-même :
// fermer la fenêtre depuis l'interface pouvait laisser l'app bloquée (il fallait forcer à quitter).
function quitApp() {
  $("#update-text").textContent = RESTARTS_ITSELF ? "Pirouette se ferme, s'installe et revient dans quelques secondes…" : "Pirouette se ferme…";
  fetch(RESTARTS_ITSELF ? "/api/quit?reopen=true" : "/api/quit", { method: "POST" }).catch(() => {});
  setTimeout(() => window.pywebview?.api?.quit?.(), 300);
}

// La nouvelle version est téléchargée : on ne relance pas l'app nous-mêmes (source de bugs). Une fenêtre invite
// à quitter puis rouvrir ; « Plus tard » laisse un rappel discret en bas de l'écran.
// Sous Windows, Pirouette se rouvre d'elle-même une fois la mise à jour installée : un seul clic, « Redémarrer ».
const RESTARTS_ITSELF = ON_WINDOWS;
function showUpdateReady({ popup = true } = {}) {
  $("#update-text").innerHTML = RESTARTS_ITSELF
    ? `<b>Pirouette ${escapeHtml(state.update?.latest || "")} est prête.</b> Elle s'installera toute seule quand tu fermeras Pirouette : rien d'autre à faire.`
    : "<b>La mise à jour est prête.</b> Quitte Pirouette (⌘Q) puis rouvre-la.";
  if (RESTARTS_ITSELF) popup = false;  // pas de fenêtre : un rappel discret suffit
  $("#update-progress").hidden = true;
  $("#update-go").hidden = !state.desktop;
  $("#update-go").disabled = false;
  $("#update-go").textContent = RESTARTS_ITSELF ? "Redémarrer maintenant" : "Quitter Pirouette";
  $("#update-later").hidden = false;
  $("#update-later").textContent = RESTARTS_ITSELF ? "OK" : "Plus tard";
  $("#update-toast").hidden = popup;
  if (!popup) return;
  $("#update-dialog-text").innerHTML = RESTARTS_ITSELF
    ? `Pirouette <b>${escapeHtml(state.update?.latest || "")}</b> est téléchargée. Clique sur « Redémarrer maintenant » : Pirouette se ferme, `
      + "installe la nouvelle version et se rouvre toute seule (une quinzaine de secondes). Tes cours et tes cartes sont gardés."
    : `Pirouette <b>${escapeHtml(state.update?.latest || "")}</b> est téléchargée. Quitte l'app puis rouvre-la : la nouvelle version s'installe `
      + "pendant qu'elle est fermée. Tes cours et tes cartes sont gardés. Si tu utilises Pirouette dans l'app Claude, quitte et rouvre aussi l'app Claude ensuite.";
  $("#update-dialog-quit").textContent = RESTARTS_ITSELF ? "Redémarrer maintenant" : "Quitter Pirouette";
  $("#update-dialog-quit").hidden = !state.desktop;
  if (!$("#update-dialog").open) $("#update-dialog").showModal();
}
$("#update-dialog-quit").addEventListener("click", quitApp);
$("#update-dialog-later").addEventListener("click", () => {
  $("#update-dialog").close();
  $("#update-toast").hidden = false;
});

$("#update-go").addEventListener("click", async () => {
  const info = state.update;
  if (info.ready) {
    quitApp();
    return;
  }
  if (!info.can_install) {
    window.open(info.page, "_blank");
    return;
  }
  $("#update-go").disabled = true;
  $("#update-later").hidden = true;
  $("#update-progress").hidden = false;
  $("#update-text").textContent = "Téléchargement de la nouvelle version…";
  try {
    const response = await fetch("/api/update/install", jsonBody("POST", { url: info.url }));
    if (!response.ok) throw new Error((await response.json().catch(() => ({}))).detail || `Erreur ${response.status}`);
    for await (const event of ndjson(response)) {
      if (event.type === "progress") $("#update-bar").style.width = `${event.percent}%`;
      if (event.type === "status") $("#update-text").textContent = event.message;
      if (event.type === "error") throw new Error(event.message);
      if (event.type === "done") {
        info.ready = true;
        return showUpdateReady();
      }
    }
  } catch (err) {
    $("#update-text").textContent = err.message;
    $("#update-go").disabled = false;
    $("#update-go").textContent = "Réessayer";
    $("#update-later").hidden = false;
  }
});

$("#update-check").addEventListener("click", () => checkUpdate());
// Versions bêta : réglage caché, 7 clics sur le numéro de version (déjà réglé : visible directement)
let versionClicks = 0;
$("#app-version").addEventListener("click", () => {
  if (++versionClicks >= 7) { $("#beta-box").hidden = false; renderBeta(); }
});
async function renderBeta() {
  const u = await api("/api/update").catch(() => null);
  if (!u) return;
  if (u.beta.has_token) $("#beta-box").hidden = false;
  $("#beta-on").checked = u.beta.on;
  $("#beta-token").placeholder = u.beta.has_token ? "Jeton enregistré (en coller un autre pour le changer)" : "Jeton GitHub (github_pat_…)";
  $("#beta-state").textContent = u.beta_error || (u.beta.on ? `Bêtas activées · dernière : ${u.latest || "aucune"}${u.available ? " (à installer)" : ""}` : "");
}
$("#beta-on").addEventListener("change", async () => {
  const r = await api("/api/update/beta", jsonBody("PUT", { on: $("#beta-on").checked })).catch((err) => notify(err.message));
  if (r && !r.has_token) notify("Colle d'abord ton jeton GitHub.");
  renderBeta();
});
$("#beta-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const token = $("#beta-token").value.trim();
  if (!token) return;
  await api("/api/update/beta", jsonBody("PUT", { on: true, token })).catch((err) => notify(err.message));
  $("#beta-token").value = "";
  renderBeta();
  checkUpdate();
});
setTimeout(() => checkUpdate({ quiet: true }), 2500);
setInterval(() => { if (!state.update?.ready) checkUpdate({ quiet: true }); }, 3 * 60 * 60 * 1000);
api("/api/settings").then((settings) => { state.desktop = Boolean(settings.desktop); }).catch(() => {});

// Menu « Mise à jour » de la barre des menus du Mac (voir desktop.py) : il appelle window.pirouetteMenu(…).
function updateNotice(html, { install = false } = {}) {
  $("#update-text").innerHTML = html;
  $("#update-progress").hidden = true;
  $("#update-go").hidden = !install;
  $("#update-go").disabled = false;
  $("#update-go").textContent = state.update?.can_install ? "Mettre à jour" : "Télécharger";
  $("#update-later").hidden = false;
  $("#update-later").textContent = install ? "Plus tard" : "OK";
  $("#update-toast").hidden = false;
}

window.pirouetteMenu = async (action) => {
  const version = (await api("/api/settings").catch(() => ({}))).version || "";
  if (action === "version") {
    return updateNotice(`Tu utilises <b>Pirouette ${escapeHtml(version)}</b>.`);
  }
  updateNotice("Recherche d'une mise à jour…");
  $("#update-later").hidden = true;
  let info;
  try {
    info = await api("/api/update");
  } catch (err) {
    return updateNotice(escapeHtml(err.message));
  }
  state.update = info;
  state.desktop = Boolean(info.desktop);
  if (info.ready) return showUpdateReady();
  if (info.error) return updateNotice(escapeHtml(UPDATE_ERRORS[info.error] || info.error));
  if (!info.available) return updateNotice(`Tu as la dernière version : <b>Pirouette ${escapeHtml(info.current)}</b>.`);
  updateNotice(`<b>Pirouette ${escapeHtml(info.latest)}</b> est disponible (tu as la ${escapeHtml(info.current)}). Tes cours et tes cartes sont gardés.`,
    { install: true });
  if (action === "install" && info.can_install) $("#update-go").click();
};

// ---------- Suivi des quiz créés en arrière-plan (en bas à gauche, sur toutes les pages) ----------

async function refreshJobs() {
  let list;
  try { list = await api("/api/jobs"); } catch { return; }
  const finishedNow = list.filter((j) => j.status === "done" && !jobsState.seen.has(j.id) && jobsState.list.some((o) => o.id === j.id && o.status !== "done"));
  list.filter((j) => j.status === "done").forEach((j) => jobsState.seen.add(j.id));
  const wasRunning = jobsState.list.some((j) => j.kind === "chapters" && (j.status === "queued" || j.status === "running"));
  jobsState.list = list;
  renderJobs();
  if (wasRunning && state.course && !$("#view-course").hidden) renderFiles(state.course);
  // Un quiz vient d'être prêt : la liste du cours affiché se met à jour.
  if (finishedNow.length && state.course && !$("#view-course").hidden && finishedNow.some((j) => j.course_id === state.course.id)) {
    state.deck = null;
    refreshCourse();
  }
  const busy = list.some((j) => j.status === "queued" || j.status === "running");
  clearTimeout(jobsState.timer);
  if (busy) jobsState.timer = setTimeout(refreshJobs, 1500);
}

function renderJobs() {
  const list = jobsState.list;
  $("#jobs").hidden = !list.length;
  if (!list.length) return;
  const busy = list.filter((j) => j.status === "queued" || j.status === "running").length;
  const done = list.filter((j) => j.status === "done").length;
  const paused = list.filter((j) => j.status === "paused").length;
  const waiting = paused ? ` · ${paused} à décider` : "";
  const what = list.every((j) => j.kind === "chapters") ? "Découpage" : "Création";
  $("#jobs-title").textContent = busy
    ? `${what} en cours · ${busy} restant${busy > 1 ? "s" : ""}${done ? ` · ${done} prêt${done > 1 ? "s" : ""}` : ""}${waiting}`
    : `${done || !paused ? `${done} prêt${done > 1 ? "s" : ""}` : ""}${done ? waiting : waiting.slice(3)}${list.some((j) => j.status === "error") ? " · erreur" : ""}${
      list.some((j) => j.status === "cancelled") ? " · annulé" : ""}`;
  $("#jobs-heat").hidden = !busy || !jobsState.open;
  $("#jobs-foot").hidden = busy < 2 || !jobsState.open;
  $("#jobs-dot").className = `jobs-dot ${busy ? "busy" : paused ? "wait" : "ready"}`;
  $("#jobs").classList.toggle("open", jobsState.open);
  $("#jobs-list").innerHTML = list.map((j) => `
    <li class="job ${j.status}">
      <span class="job-state" aria-hidden="true"></span>
      <span class="job-main">
        <strong>${j.kind === "cards" ? "Flashcards · " : j.kind === "chapters" ? "Chapitres · " : "Quiz · "}${escapeHtml(j.status === "done" ? j.result.title : j.label)}</strong>
        <small class="muted" title="${escapeHtml(j.message)}">${j.status === "paused" ? "" : `${escapeHtml(j.course_name)} · `}${escapeHtml(j.status === "queued" ? "en attente" : j.message)}</small>
      </span>
      ${j.status === "done" && j.kind === "quiz" ? `<button class="primary small" type="button" data-job-start="${j.result.quiz_id}" data-job="${j.id}">Commencer</button>` : ""}
      ${j.status === "done" && j.kind === "chapters" ? `<button class="ghost small" type="button" data-job-chapters="${j.course_id}" data-job="${j.id}">Voir</button>` : ""}
      ${j.status === "done" && j.kind === "cards" ? `<button class="ghost small" type="button" data-job-cards="${j.course_id}" data-job="${j.id}">Voir</button>` : ""}
      ${j.status === "queued" || j.status === "running" ? `<button class="ghost small" type="button" data-job-cancel="${j.id}">Annuler</button>` : ""}
      ${j.status === "paused" ? `<button class="primary small" type="button" data-job-retry="${j.id}" data-variant="${j.kind === "cards" ? "" : "facile"}"
        title="${j.kind === "cards" ? "Relancer la création" : "Créer des questions plus faciles et les ajouter au quiz du chapitre"}">${j.kind === "cards" ? "Réessayer" : "Plus faciles"}</button>` : ""}
      ${["done", "error", "cancelled", "paused"].includes(j.status) ? `<button class="icon" type="button" data-job-dismiss="${j.id}" aria-label="Retirer de la liste" title="Retirer">✕</button>` : ""}
    </li>`).join("");
}

$("#jobs-head").addEventListener("click", () => { jobsState.open = !jobsState.open; renderJobs(); });
$("#jobs-list").addEventListener("click", async (e) => {
  const chapters = e.target.closest("[data-job-chapters]");
  if (chapters) {
    await api(`/api/jobs/${chapters.dataset.job}`, { method: "DELETE" }).catch(() => {});
    go(`#/cours/${chapters.dataset.jobChapters}/chapitres`);
    return refreshJobs();
  }
  const cards = e.target.closest("[data-job-cards]");
  if (cards) {
    await api(`/api/jobs/${cards.dataset.job}`, { method: "DELETE" }).catch(() => {});
    state.deck = null;
    go(`#/cours/${cards.dataset.jobCards}/cartes`);
    return refreshJobs();
  }
  const retry = e.target.closest("[data-job-retry]");
  if (retry) {
    retry.disabled = true;
    await api(`/api/jobs/${retry.dataset.jobRetry}/retry`, jsonBody("POST", { variant: retry.dataset.variant })).catch((err) => notify(err.message));
    return refreshJobs();
  }
  const cancel = e.target.closest("[data-job-cancel]")?.dataset.jobCancel;
  if (cancel) {
    await api(`/api/jobs/${cancel}/cancel`, { method: "POST" }).catch(() => {});
    return refreshJobs();
  }
  const start = e.target.closest("[data-job-start]");
  const dismiss = e.target.closest("[data-job-dismiss]")?.dataset.jobDismiss;
  if (start) {
    const quiz = await api(`/api/quizzes/${start.dataset.jobStart}`).catch((err) => notify(err.message));
    if (!quiz) return;
    await api(`/api/jobs/${start.dataset.job}`, { method: "DELETE" }).catch(() => {});
    if (quiz.course_id && state.course?.id !== quiz.course_id) state.course = await api(`/api/courses/${quiz.course_id}`);
    startQuiz(quiz, undefined, { back: null });
    refreshJobs();
  }
  if (dismiss) {
    await api(`/api/jobs/${dismiss}`, { method: "DELETE" }).catch(() => {});
    refreshJobs();
  }
});
$("#jobs-cancel-all").addEventListener("click", async () => {
  if (!await askConfirm("Annuler toutes les créations en cours et en attente ? Rien de ce qui n'est pas terminé ne sera gardé.", { ok: "Tout annuler", danger: true })) return;
  await api("/api/jobs/cancel", { method: "POST" }).catch(() => {});
  refreshJobs();
});
refreshJobs();

// ---------- « Un problème avec cette question ? » : signaler ou supprimer, rangés derrière une petite bulle ----------
// (qtoolsHtml est dans 01-socle.js : des fichiers chargés avant celui-ci s'en servent dès leur chargement)
document.addEventListener("click", (e) => {
  const toggle = e.target.closest(".qtools-btn");
  document.querySelectorAll(".qtools-menu").forEach((menu) => {
    if (!toggle || menu !== toggle.nextElementSibling) menu.hidden = true;
  });
  if (toggle) {
    const menu = toggle.nextElementSibling;
    menu.hidden = !menu.hidden;
  }
}, true);

// ---------- Au dépôt d'un cours : tout préparer (un quiz et des flashcards par chapitre) ----------
// Case décochée : son nombre (questions ou cartes) est grisé.
[["#prepare-quizzes", "#prepare-nq"], ["#prepare-cards", "#prepare-nc"]].forEach(([box, count]) =>
  $(box).addEventListener("change", () => { $(count).disabled = !$(box).checked; }));

// « Tout préparer » : une fenêtre (bouton en tête des chapitres) ; elle s'ouvre d'elle-même une fois, juste après
// l'import d'un cours et le repérage de ses chapitres.
function openPrepare(course = state.course) {
  const units = course.files.length ? focusUnits(course) : [];
  if (!units.length) return go(courseHash("fichiers"));
  const focus = focusFile(course);
  const which = focus ? ` dans « ${focus.name.replace(/\.[^.]+$/, "")} »` : "";
  $("#prepare-text").textContent = `Pirouette peut tout créer maintenant pour cette matière${which} :`;
  showError("#prepare-error", "");
  $("#prepare-status").hidden = true;
  fillNotes(course);
  setPrepareLocal();
  if (!$("#prepare-panel").open) $("#prepare-panel").showModal();
}
// L'IA locale n'est plus proposée : « Tout préparer » passe par l'app Claude (une demande à copier)
function setPrepareLocal() {
  setPrepareEngine("app");
}
// Avec quelle IA : l'IA locale crée tout en arrière-plan ; l'app Claude reçoit une demande à copier-coller
function setPrepareEngine(engine) {
  state.prepareEngine = engine;
  document.querySelectorAll("[data-prepare-engine]").forEach((b) => {
    b.classList.toggle("active", b.dataset.prepareEngine === engine);
    b.setAttribute("aria-checked", String(b.dataset.prepareEngine === engine));
  });
  const app = engine === "app";
  const unsplit = unsplitFiles();
  $("#prepare-local-note").hidden = app;
  $("#prepare-app").hidden = !app;
  $("#prepare-go").textContent = app ? "Ouvrir dans Claude" : "Tout préparer";
  if (app) $("#prepare-request").textContent = prepareRequest();
}
// Les fichiers (du cours affiché) pas encore découpés : avec l'app Claude, c'est Claude qui les découpe
const unsplitFiles = (course = state.course) => {
  const ids = new Set(focusUnits(course).map((u) => u.file));
  return course.files.filter((f) => ids.has(f.id) && f.chapters_by === "none");
};
function prepareRequest() {
  const course = state.course;
  const units = focusUnits(course);
  const quizzes = $("#prepare-quizzes").checked, cards = $("#prepare-cards").checked;
  const nq = Number($("#prepare-nq").value), nc = Number($("#prepare-nc").value);
  const quizText = nq ? `un quiz de ${nq} questions` : "un quiz qui couvre tout le chapitre (chaque définition et chaque notion importante a sa question)";
  const cardsText = nc ? `${nc} flashcards` : "des flashcards qui couvrent tout le chapitre (une par définition et par notion importante)";
  const todo = [quizzes ? `${quizText} (pirouette_creer_quiz)` : "", cards ? `${cardsText} (pirouette_ajouter_cartes)` : ""].filter(Boolean).join(", puis ");
  const unsplit = unsplitFiles(course);
  if (unsplit.length) {
    const ready = units.filter((u) => !unsplit.some((f) => f.id === u.file));
    return `Pirouette : découpe le cours « ${course.name} » en chapitres, puis prépare-le chapitre par chapitre.${notesLine(course)}\n`
      + `Cours : ${course.id} · à découper : ${unsplit.map((f) => `${f.id} (${f.name})`).join(", ")}`
      + (ready.length ? ` · déjà découpés : ${ready.map((u) => `${u.key} (${u.title})`).join(", ")}` : "") + "\n"
      + `Va droit au but : ne liste pas les cours. D'abord, pour chaque fichier à découper : lis-le en entier (pirouette_lire `
      + `avec sa clé, toutes les parties), repère ses grandes parties (chapitres, parties, CM : pas chaque sous-titre) et `
      + `enregistre-les avec pirouette_decouper (titre + ligne de début recopiée mot pour mot) ; Pirouette te donne la clé de `
      + `chaque chapitre. Ensuite, pour chaque chapitre, l'un après l'autre (inutile de relire un texte que tu as déjà) : `
      + `crée ${todo}, avec la clé du chapitre dans « chapitres ». Un schéma légendé (« [Figure …] » près de noms de parties) : regarde-le (pirouette_figure) et propose un schéma à trous (pirouette_proposer_schema). Réponds ensuite par un résumé court.`;
  }
  return `Pirouette : prépare le cours « ${course.name} » chapitre par chapitre.${notesLine(course)}\n`
    + `Cours : ${course.id} · chapitres : ${units.map((u) => `${u.key} (${u.title})`).join(", ")}\n`
    + `Va droit au but : ne liste pas les cours. Pour chaque chapitre, l'un après l'autre : lis-le (pirouette_lire avec sa clé), `
    + `puis crée ${todo}, avec la clé du chapitre dans « chapitres ». Un schéma légendé (« [Figure …] » près de noms de parties) : regarde-le (pirouette_figure) et propose un schéma à trous (pirouette_proposer_schema). Réponds ensuite par un résumé court.`;
}
document.querySelector(".prepare-engine").addEventListener("click", (e) => {
  const button = e.target.closest("[data-prepare-engine]");
  if (button && !button.disabled) setPrepareEngine(button.dataset.prepareEngine);
});
["#prepare-quizzes", "#prepare-cards", "#prepare-nq", "#prepare-nc"].forEach((id) =>
  $(id).addEventListener("change", () => { if (state.prepareEngine === "app") $("#prepare-request").textContent = prepareRequest(); }));
function renderPrepare(course) {
  if (state.offerPrepare !== course.id || !chapterUnits(course).length) return;
  state.offerPrepare = null;
  openPrepare(course);
}
// Flashcards du cours → Réviser, mode Flashcards (les paquets de ce cours)
// Flashcards ou quiz du cours → Réviser, dans le bon mode, sur le cours (fichier) de l'onglet affiché
function reviseFrom(mode) {
  const focus = focusFile();
  try {
    if (focus) localStorage.setItem(`pirouette.reviewFile.${state.course.id}`, focus.id);
  } catch {}
  go(`#/reviser/cours/${state.course.id}${mode === "jour" ? "" : `/${mode}`}`);
}
$("#cards-revise").addEventListener("click", (e) => {
  e.preventDefault();  // un bouton dans le titre du dépliant ne le replie pas
  e.stopPropagation();
  reviseFrom("cartes");
});
$("#quiz-revise").addEventListener("click", (e) => {
  e.preventDefault();
  e.stopPropagation();
  reviseFrom("quiz");
});
// Replier / déplier chapitres, quiz et flashcards (gardé pour chaque cours)
function treeFolded(id) { try { return localStorage.getItem(`pirouette.treeFolded.${id}`) === "1"; } catch { return false; } }
function renderTreeToggle() {
  const course = state.course;
  if (!course) return;
  const folded = treeFolded(course.id);
  $("#course-tree").classList.toggle("folded", folded);
  $("#tree-toggle").setAttribute("aria-expanded", String(!folded));
  const n = (id) => Number(($(id).textContent.match(/\d+/) || [0])[0]);
  const counts = [plural(n("#fold-chapitres-count"), "chapitre", "chapitres"), plural(n("#fold-quiz-count"), "quiz", "quiz"),
    plural(n("#fold-cards-count"), "flashcard", "flashcards")].join(" · ");
  $("#tree-toggle-text").textContent = folded ? `Afficher : ${counts}` : "Replier chapitres, quiz et flashcards";
}
// Les compteurs des dépliants changent (chargement, création…) : le texte du bouton suit
const treeCounts = new MutationObserver(() => renderTreeToggle());
["#fold-chapitres-count", "#fold-quiz-count", "#fold-cards-count"].forEach((id) =>
  treeCounts.observe($(id), { childList: true, characterData: true, subtree: true }));
$("#tree-toggle").addEventListener("click", () => {
  const id = state.course?.id;
  if (!id) return;
  try { localStorage.setItem(`pirouette.treeFolded.${id}`, treeFolded(id) ? "0" : "1"); } catch {}
  renderTreeToggle();
});
// ---- « Prêt à créer » : un cours tout juste ajouté. Un bouton copie la demande pour Claude ; l'encart suit ensuite
// l'arrivée des quiz et des flashcards, puis disparaît.
const ready = { course: null, step: 1, timer: null };
function renderReady(course, waiting) {
  const card = $("#ready-card");
  if (ready.course === course.id && ready.step > 1 && !waiting) {  // Claude a commencé : on le montre, puis l'encart s'en va
    setReadyStep(3);
    $("#ready-text").textContent = "Les premiers quiz et flashcards sont là, la suite arrive.";
    clearInterval(ready.timer);
    return;
  }
  card.hidden = !waiting;
  if (!waiting) return;
  if (ready.course !== course.id) { ready.course = course.id; setReadyStep(1); }
  const f = focusFile(course) || course.files[0];
  $("#ready-title").textContent = `« ${fileLabel(f)} » est prêt`;
  $("#ready-text").textContent = ready.step === 1 ? "Claude le découpe en chapitres, puis crée quiz et flashcards."
    : "Demande envoyée à Claude. Les quiz arrivent ici au fur et à mesure.";
}
function setReadyStep(step) {
  ready.step = step;
  document.querySelectorAll("#ready-steps [data-step]").forEach((x) => x.classList.toggle("on", Number(x.dataset.step) <= step));
  $("#ready-go").textContent = step === 1 ? "Créer avec Claude" : "Rouvrir dans Claude";
  $("#ready-go").classList.toggle("ghost", step > 1);
  $("#ready-go").classList.toggle("primary", step === 1);
}
$("#ready-go").addEventListener("click", async () => {
  const said = await sendToClaude(prepareRequest());
  setReadyStep(2);
  $("#ready-text").textContent = `${said} Les quiz arrivent ici au fur et à mesure.`;
  // Tant que la page reste ouverte, on guette l'arrivée des premiers quiz et cartes
  clearInterval(ready.timer);
  const id = state.course.id;
  ready.timer = setInterval(() => {
    if (state.course?.id !== id || $("#view-course").hidden) return clearInterval(ready.timer);
    renderTiles(state.course);
  }, 8000);
});
$("#ready-options").addEventListener("click", () => openPrepare());
$("#prepare-later").addEventListener("click", () => $("#prepare-panel").close());
$("#prepare-go").addEventListener("click", async () => {
  const quizzes = $("#prepare-quizzes").checked, cards = $("#prepare-cards").checked;
  if (!quizzes && !cards) return showError("#prepare-error", "Coche au moins les quiz ou les flashcards.");
  if (state.prepareEngine === "app") {
    return setStatus("#prepare-status", `${await sendToClaude(prepareRequest())} Quiz et flashcards apparaîtront dans cette matière au fur et à mesure.`, true);
  }
  const form = new FormData();
  form.append("provider", "local");
  form.append("model", state.config?.local?.default_model || "");
  form.append("quizzes", quizzes ? "1" : "");
  form.append("cards", cards ? "1" : "");
  form.append("num_questions", $("#prepare-nq").value || "0");
  form.append("cards_count", $("#prepare-nc").value || "0");
  form.append("chapters", focusFile()?.id || "");  // plusieurs cours : celui affiché seulement
  try {
    await api(`/api/courses/${state.course.id}/prepare`, { method: "POST", body: form });
    state.offerPrepare = null;
    $("#prepare-panel").close();
    jobsState.open = true;
    refreshJobs();
  } catch (err) {
    showError("#prepare-error", err.message);
  }
});
$("#prepare-local-off").addEventListener("click", (e) => { if (e.target.closest("a")) $("#prepare-panel").close(); });

// Toutes les fenêtres : une croix en haut à droite, et un clic à côté (sur le fond assombri) les ferme, comme Échap.
function dismissDialog(dialog) {
  const cancel = new Event("cancel", { cancelable: true });
  dialog.dispatchEvent(cancel);
  if (!cancel.defaultPrevented && dialog.open) dialog.close("");
}
document.querySelectorAll("dialog").forEach((dialog) => {
  if (!dialog.classList.contains("welcome") && !dialog.classList.contains("onboard")) {  // l'accueil : « Plus tard » étape par étape, pas de croix
    const x = Object.assign(document.createElement("button"), { type: "button", className: "dialog-x", innerHTML: "&times;" });
    x.setAttribute("aria-label", "Fermer");
    x.addEventListener("click", () => dismissDialog(dialog));
    dialog.prepend(x);
  }
  // Un appui commencé dans la fenêtre puis relâché dehors (sélection de texte) ne la ferme pas
  let downOutside = false;
  const outside = (e) => {
    const r = dialog.getBoundingClientRect();
    return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
  };
  dialog.addEventListener("pointerdown", (e) => { downOutside = e.target === dialog && outside(e); });
  dialog.addEventListener("click", (e) => {
    if (e.target === dialog && downOutside && outside(e)) dismissDialog(dialog);
    downOutside = false;
  });
});

// Bas de la barre du haut : la page commence juste dessous (elle passe dessous en défilant, effet verre).
// Le bas, et pas la hauteur : en plein écran sur un Mac à encoche, la barre est décalée sous la bande noire
// de la caméra, et la page se retrouvait cachée dessous (le titre « Bonjour… » coupé).
function measureTopbar() {
  const bar = document.querySelector(".topbar");
  if (!bar.offsetHeight) return;  // cachée (pendant une séance) : on garde la dernière mesure
  const bottom = Math.max(bar.offsetHeight, Math.round(bar.getBoundingClientRect().bottom));
  document.documentElement.style.setProperty("--topbar-h", `${bottom}px`);
}
measureTopbar();
addEventListener("resize", () => { measureTopbar(); setTimeout(measureTopbar, 400); });  // après l'animation du plein écran
// Les petits menus flottants se ferment quand la page défile (ils restent sinon à leur place à l'écran)
pageScroll().addEventListener("scroll", () => {
  ["#chapter-menu", "#cards-menu"].forEach((id) => { const m = $(id); if (m && !m.hidden) m.hidden = true; });
}, { passive: true });

// ---------- « Tout préparer » : les cours qui n'ont encore ni quiz ni flashcards, en une seule demande pour Claude ----------
// Sur l'Accueil (toutes les matières) et sur la page d'une matière. Claude les prépare l'un après l'autre ; la liste
// se met à jour au fur et à mesure. Trop de cours pour une seule demande, ou Claude s'arrête en route : « Continuer »
// envoie une demande avec seulement ce qui reste.
const prepareAll = { sent: {}, timers: {} };
async function renderPrepareAll(box, courseId = "") {
  const key = courseId || "*";
  const data = await api(`/api/pending${courseId ? `?course=${courseId}` : ""}`).catch(() => null);
  const min = courseId ? 2 : 1;  // dans une matière, un seul cours : l'encart « prêt à créer » s'en charge
  box.hidden = !data || data.total < min;
  if (courseId) $("#ready-card").classList.toggle("pref-off", !box.hidden);
  if (box.hidden) { clearInterval(prepareAll.timers[key]); delete prepareAll.sent[key]; return; }
  const sent = prepareAll.sent[key];
  const subjects = data.courses.map((c) => `<span class="q-chip" style="--c:${subjectColor(c.id)}"><i></i>${escapeHtml(c.name)} · ${c.files.length}</span>`).join("");
  const done = sent ? Math.max(0, sent.total - data.total) : 0;
  box.innerHTML = `<div class="prepare-all-text"><b>${sent ? `${plural(done, "cours prêt", "cours prêts")} sur ${sent.total}`
      : `${plural(data.total, "cours attend", "cours attendent")} ses quiz et flashcards`.replace("attendent ses", "attendent leurs")}</b>
      <span class="muted small-text">${sent ? "Claude les prépare l'un après l'autre : ils arrivent ici au fur et à mesure. Il s'est arrêté ? « Continuer » lui donne la suite."
        : data.covered < data.total ? `Claude les prépare en plusieurs fois (${data.covered} d'abord) : « Continuer » donne la suite.`
        : "Une seule demande : Claude découpe chaque cours en chapitres, puis crée quiz et flashcards."}</span>
      ${courseId ? "" : `<span class="prepare-all-subjects">${subjects}</span>`}</div>
    <button class="${sent ? "ghost" : "primary"}" type="button" data-prepare-all>${sent ? "Continuer avec Claude" : "Tout préparer avec Claude"}</button>
    <p class="status small-text" data-prepare-status hidden></p>`;
  box.querySelector("[data-prepare-all]").onclick = async () => {
    const fresh = await api(`/api/pending${courseId ? `?course=${courseId}` : ""}`).catch(() => data);
    const said = await sendToClaude(fresh.request);
    prepareAll.sent[key] = { total: prepareAll.sent[key]?.total || fresh.total };
    await renderPrepareAll(box, courseId);
    const status = box.querySelector("[data-prepare-status]");
    status.hidden = false;
    status.textContent = said;
    clearInterval(prepareAll.timers[key]);
    prepareAll.timers[key] = setInterval(() => {
      if (!box.isConnected || box.closest(".view")?.hidden) return clearInterval(prepareAll.timers[key]);
      renderPrepareAll(box, courseId);
    }, 10000);
  };
}

// ---------- Réglages › OneDrive et OneNote : chaque matière, ce qu'elle suit, et où elle en est ----------
async function renderMsSubjects() {
  const box = $("#ms-subjects");
  const data = await api("/api/microsoft/overview").catch(() => null);
  box.hidden = !data?.connected || !data.courses.length;
  if (box.hidden) return;
  box.innerHTML = `<p class="muted small-text">Étape suivante : pour chaque matière, choisis sa section OneNote (chaque page devient un cours)
      ou son dossier OneDrive. Pirouette y regarde à chaque ouverture puis toutes les heures : les pages modifiées se mettent
      à jour toutes seules, les nouvelles te sont proposées.</p>
    <ul class="ms-list">${data.courses.map((c) => `<li style="--c:${subjectColor(c.id)}"><i class="ms-dot"></i>
      <span class="ms-name"><b>${escapeHtml(c.name)}</b><small class="muted">${c.cloud
        ? `${c.cloud.kind === "onenote" ? "OneNote" : "OneDrive"} : ${escapeHtml(c.cloud.name)} · ${plural(c.files, "cours", "cours")}${c.pending ? ` · ${c.pending} sans quiz` : ""}`
        : c.folder ? "Suit un dossier de l'ordinateur" : "Ne suit rien pour l'instant"}</small></span>
      <button class="${c.cloud ? "ghost" : "primary"} small" type="button" data-ms-pick="${c.id}">${c.cloud ? "Changer" : "Choisir"}</button></li>`).join("")}</ul>
    <div class="prepare-all" id="ms-prepare" hidden></div>`;
  box.onclick = (e) => {
    const id = e.target.closest("[data-ms-pick]")?.dataset.msPick;
    if (!id) return;
    state.openCloudPickerFor = id;
    location.hash = `#/cours/${id}/reglages`;
  };
  renderPrepareAll($("#ms-prepare"));
}
