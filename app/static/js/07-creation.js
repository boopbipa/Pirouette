// ---------- Moteurs ----------
async function loadConfig({ keepSelection = false } = {}) {
  const config = await api("/api/config");
  state.config = config;

  const localStatus = $("#local-status");
  localStatus.classList.toggle("warn", !config.local.available);
  if (config.local.available) {
    localStatus.textContent = `Sur ton Mac, hors ligne, gratuit · ${config.local.models.length} modèle(s)`;
  } else if (config.local.running) {
    localStatus.innerHTML = `Aucun modèle installé : <a href="#/reglages">télécharge-le dans Réglages</a>`;
  } else {
    localStatus.innerHTML = `Ollama n'est pas ouvert ou pas installé : <a href="#/reglages">configurer l'IA locale</a>`;
  }
  const claudeOn = config.claude.enabled;
  // Deux choix : l'app Claude (par défaut) et l'IA locale ; Claude par clé API seulement s'il est activé.
  document.querySelector("input[name=provider][value=claude]").closest(".engine").hidden = !claudeOn;
  $("#engines").hidden = !claudeOn;  // un seul choix (l'app Claude) : rien à choisir
  $("#engine-title").textContent = claudeOn ? "Moteur IA" : "Avec l'app Claude";
  $("#engine-note").hidden = true;
  $("#engine-note").innerHTML = config.local.available
    ? `Sur ton Mac, hors ligne et gratuite · ${config.local.models.length} modèle(s)`
    : localStatus.innerHTML;
  $("#engine-note").classList.toggle("warn", !config.local.available);
  const claudeStatus = $("#claude-status");
  claudeStatus.classList.toggle("warn", !config.claude.available);
  claudeStatus.innerHTML = config.claude.available
    ? `Meilleure qualité · ${escapeHtml(config.claude.default_model)}`
    : `Ajoute ta clé API dans <a href="#/reglages/claude">Réglages</a>`;

  const select = $("#local-model");
  const previous = select.value;
  const models = config.local.models.length ? config.local.models : [config.local.default_model];
  select.innerHTML = models.map((m) => `<option>${escapeHtml(m)}</option>`).join("");
  if (keepSelection && models.includes(previous)) select.value = previous;
  else if (models.includes(config.local.default_model)) select.value = config.local.default_model;

  // Tant qu'Ollama n'est pas prêt, on revérifie toutes les 5 s (inutile de recharger la page).
  clearTimeout(state.configTimer);
  if (!config.local.available && config.local.enabled) state.configTimer = setTimeout(() => loadConfig({ keepSelection: true }), 5000);
  if (keepSelection) return;

  // Dernier moteur choisi (ou celui par défaut).
  let saved = null;
  try { saved = localStorage.getItem("pirouette.engine"); } catch {}
  const provider = ["claude", "app"].includes(saved) && (saved !== "claude" || claudeOn) ? saved : "app";
  document.querySelector(`input[name=provider][value=${provider}]`).checked = true;
  api("/api/claude-app").then((info) => {
    $("#app-status").innerHTML = info.installed ? "Avec ton abonnement Claude · branchée"
      : `À brancher d'abord dans <a href="#/reglages/claude">Réglages</a>`;
    $("#app-status").classList.toggle("warn", !info.installed);
  }).catch(() => {});
  updateProviderUi();
}

document.querySelectorAll("input[name=provider]").forEach((r) => r.addEventListener("change", updateProviderUi));
function updateProviderUi() {
  const provider = selectedProvider();
  try { localStorage.setItem("pirouette.engine", provider); } catch {}
  // L'app Claude : Pirouette ne peut pas la piloter ; on prépare la demande à y coller.
  const viaApp = provider === "app";
  $("#app-request").hidden = !viaApp;
  $("#create-btn").hidden = viaApp;
  document.querySelector(".heat-note").hidden = provider !== "local";
  if (viaApp) renderAppRequest();
}

// Demande pour l'app Claude. Elle donne l'identifiant du cours et les clés des chapitres : Claude n'a pas à lister
// les cours ni à lire tout le cours, ce qui économise beaucoup de tokens (donc du forfait).
// Consignes de l'étudiant pour la matière (« ignore l'introduction »…) : un champ, recopié partout où il apparaît
// (page de création, Options de création, Réglages de la matière) et enregistré avec la matière.
const notesLine = (course = state.course) => course?.claude_notes?.trim()
  ? `\nConsignes de l'étudiant, à respecter : « ${course.claude_notes.trim()} »` : "";
function fillNotes(course = state.course) {
  document.querySelectorAll(".claude-notes").forEach((box) => {
    if (document.activeElement !== box) box.value = course?.claude_notes || "";
  });
}
$("#course-rev-minutes").addEventListener("change", async () => {
  const course = state.course;
  if (!course) return;
  try { course.rev_minutes = (await api(`/api/courses/${course.id}/rev-minutes`, jsonBody("PUT", { minutes: Number($("#course-rev-minutes").value) }))).rev_minutes; }
  catch (err) { notify(err.message); }
});
// Comment on révise la matière : le quiz (par défaut), des exercices faits à côté (on dit ensuite si c'était facile,
// moyen ou difficile, ce qui règle la révision suivante), ou une relecture
const REV_MODE_HELP = {
  quiz: "Chaque révision est un petit quiz sur le cours.",
  exercices: "Tu fais tes exercices à côté, puis tu dis si c'était facile, moyen ou difficile : la révision suivante s'adapte. Le quiz reste possible.",
  relecture: "Tu relis le cours, puis « C'est relu ». Le quiz reste possible.",
};
function renderRevModeHelp() {
  $("#course-rev-mode-help").textContent = REV_MODE_HELP[$("#course-rev-mode").value] || "";
}
$("#course-rev-mode").addEventListener("change", async () => {
  const course = state.course;
  if (!course) return;
  renderRevModeHelp();
  try {
    const { rev_mode } = await api(`/api/courses/${course.id}/rev-mode`, jsonBody("PUT", { mode: $("#course-rev-mode").value }));
    course.rev_mode = rev_mode === "quiz" ? undefined : rev_mode;
  } catch (err) { notify(err.message); }
});
let notesTimer;
document.querySelectorAll(".claude-notes").forEach((box) => box.addEventListener("input", () => {
  const course = state.course;
  if (!course) return;
  course.claude_notes = box.value;
  fillNotes(course);
  renderAppRequest();
  if (state.prepareEngine === "app") $("#prepare-request").textContent = prepareRequest();
  clearTimeout(notesTimer);
  notesTimer = setTimeout(() => api(`/api/courses/${course.id}/notes`, jsonBody("PUT", { notes: box.value })).catch((err) => notify(err.message)), 500);
}));

function appRequest() {
  const course = state.course;
  const units = chapterUnits(course);
  const chosen = units.filter((u) => isChecked(u.key));
  const whole = !chosen.length || chosen.length === units.length;
  // Les cours (fichiers) choisis ; Claude lit leurs parties par leurs clés (il n'a pas à chercher)
  const files = course.files.filter((f) => chosen.some((u) => u.file === f.id));
  const where = whole ? `toute la matière « ${course.name} »`
    : `${files.length > 1 ? "les cours" : "le cours"} ${files.map((f) => `« ${fileLabel(f)} »`).join(", ")} de la matière « ${course.name} »`;
  const focus = $("#focus").value.trim();
  const theme = focus ? `, uniquement sur le thème « ${focus} »` : "";
  const picked = files.length ? files : course.files;
  const each = state.createKind === "quiz" && picked.length > 1;  // plusieurs cours : un quiz par cours
  const keysOf = (f) => (chosen.length ? chosen : units).filter((u) => u.file === f.id).map((u) => u.key).join(", ");
  const ids = `Matière : ${course.id} · ${whole && !each ? "tout" : picked.map((f) => `${fileLabel(f)} : ${keysOf(f)}`).join(" · ")}`;
  const read = each ? "lis chaque cours (pirouette_lire avec ses clés)" : whole ? "lis le cours (pirouette_lire)" : "lis seulement ces clés (pirouette_lire)";
  const brief = "Réponds ensuite par un résumé court.";
  if (state.createKind !== "quiz") {
    const howMany = coverCards() ? "des flashcards qui couvrent tout le texte (une par définition et par notion importante, de 10 à 50 selon la longueur)"
      : `${$("#cards-count").value || 20} flashcards`;
    return `Pirouette : ajoute ${howMany} sur ${where}${theme}.${notesLine(course)}\n${ids}\n`
      + `Va droit au but : ne liste pas les cours, ${read}, puis enregistre les cartes (pirouette_ajouter_cartes). `
      + `Avant d'enregistrer, relis chaque recto seul : s'il ne dit pas clairement ce qu'on attend, fais-en une vraie question avec son contexte. ${brief}`;
  }
  const names = { qcm: "QCM", vrai_faux: "vrai/faux", reponse_courte: "réponse courte", texte_a_trous: "texte à trous" };
  const types = [...document.querySelectorAll("input[name=types]:checked")].map((b) => names[b.value]);
  const n = $("#num-questions").value || 10;
  const size = coverMode()
    ? (each ? "un quiz par cours qui couvre tout le cours" : "un quiz qui couvre tout le texte")
      + " : chaque définition et chaque notion importante a sa question, du début à la fin (de 10 à 40 questions selon la longueur)"
    : each ? `un quiz de ${n} questions par cours` : `un quiz de ${n} questions`;
  return `Pirouette : crée ${size} sur ${where}${theme}`
    + (types.length ? ` (${types.join(", ")})` : "") + `.${notesLine(course)}\n${ids}\n`
    + `Va droit au but : ne liste pas les cours, ${read}, puis enregistre ${each
      ? "un quiz par cours (pirouette_creer_quiz, avec les clés de ce cours dans « chapitres »)" : "le quiz (pirouette_creer_quiz)"}. ${brief}`;
}
// La suite, à coller dans la même conversation : les flashcards des mêmes cours, sans les relire.
function appFollowUp() {
  const units = chapterUnits(state.course);
  const chosen = units.filter((u) => isChecked(u.key));
  const listed = chosen.length ? chosen : units;
  return `Dans cette même conversation, ajoute aussi 15 flashcards sur ces mêmes cours (${listed.map((u) => u.key).join(", ")}). `
    + "Tu as déjà lu le texte : ne le relis pas. Chaque recto doit être une vraie question qui se comprend seule. "
    + "Enregistre-les avec pirouette_ajouter_cartes, puis réponds par un résumé court.";
}
function renderAppRequest() {
  if ($("#app-request").hidden) return;
  $("#app-request-text").textContent = appRequest();
  $("#app-request-next").hidden = state.createKind !== "quiz";
}
// La demande suit les réglages de la page (nombre, types, chapitres, thème).
["#num-questions", "#cards-count", "#focus"].forEach((id) => $(id).addEventListener("input", renderAppRequest));
$("#focus").addEventListener("input", () => {
  // Un thème précis : un petit quiz ciblé, pas tout le chapitre
  $("#num-questions-field").hidden = coverMode();
  $("#quiz-size-mode").disabled = Boolean($("#focus").value.trim());
  $("#cards-count-field").hidden = coverCards();
  $("#cards-size-mode").disabled = Boolean($("#focus").value.trim());
});
$("#view-create").addEventListener("change", renderAppRequest);
$("#view-create").addEventListener("click", () => setTimeout(renderAppRequest, 0));
// Envoyer une demande à Claude : l'app Claude s'ouvre sur une nouvelle conversation, la demande déjà écrite (il n'y a
// plus qu'à appuyer sur Entrée). Elle est aussi copiée : si l'app s'ouvre sans elle, ⌘V suffit. Renvoie le message
// à afficher.
async function sendToClaude(text) {
  await copyText(text);
  const { opened } = await api("/api/claude-app/open", jsonBody("POST", { text })).catch(() => ({ opened: false }));
  return opened ? "Claude s'ouvre avec la demande : appuie sur Entrée. (Si elle n'y est pas, colle-la : elle est copiée.)"
    : "Demande copiée : ouvre l'app Claude et colle-la dans une nouvelle conversation.";
}
async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const area = Object.assign(document.createElement("textarea"), { value: text });
    document.body.append(area);
    area.select();
    document.execCommand("copy");
    area.remove();
  }
}
$("#app-request-next").addEventListener("click", async () => {
  await copyText(appFollowUp());
  setStatus("#app-request-status", "Suite copiée. Colle-la dans la même conversation, une fois le quiz enregistré.", true);
});
$("#app-request-copy").addEventListener("click", async () => {
  setStatus("#app-request-status", await sendToClaude(appRequest()), true);
});
const selectedProvider = () => document.querySelector("input[name=provider]:checked")?.value || "local";

// ---------- Créer un quiz ou des flashcards ----------
async function openCreate(id, kind) {
  const course = await loadCourse(id);
  if (!course.files.length) return go(courseHash("fichiers"));
  if (!state.keepSelection) excludedSet().clear();  // par défaut : tout le cours
  state.keepSelection = false;
  state.createKind = kind;
  fillNotes(course);
  const isQuiz = kind === "quiz";
  $("#create-title").textContent = isQuiz ? "Nouveau quiz" : "Ajouter des flashcards";
  setCrumbs(courseCrumbs(course, isQuiz ? "quiz" : "cartes", isQuiz ? "Nouveau quiz" : "Ajouter des cartes"));
  $("#create-quiz-options").hidden = !isQuiz;
  $("#create-cards-options").hidden = isQuiz;
  $("#manual-field").hidden = !isQuiz;
  $("#focus").value = $("#manual").value = "";
  updateManualHint();
  $("#create-btn").textContent = isQuiz ? "Générer le quiz" : "Créer les cartes";

  showError("#create-error", "");
  renderChapterPicker(course);
  show("create");
  updateProviderUi();  // la demande pour l'app Claude suit ce qu'on crée (quiz ou cartes)
}

function engineForm() {
  const form = new FormData();
  const provider = selectedProvider();
  form.append("provider", provider);
  form.append("model", provider === "local" ? $("#local-model").value : "");
  form.append("language", $("#language").value);
  form.append("chapters", selectionParam());
  return form;
}

// Lance une génération côté serveur, affiche sa progression et renvoie le résultat.
async function runJob(path, form, title) {
  $("#loading-title").textContent = title;
  $("#progress-log").innerHTML = "";
  show("loading");
  state.loadingAbort = new AbortController();
  let response;
  try {
    response = await fetch(`/api/courses/${state.course.id}/${path}`, { method: "POST", body: form, signal: state.loadingAbort.signal });
  } catch (err) {
    if (err.name === "AbortError") throw new Error("Création annulée.");
    throw err;
  }
  if (!response.ok) {
    const body = await response.json().catch(() => ({}));
    throw new Error(body.detail || `Erreur ${response.status}`);
  }
  try {
    for await (const event of ndjson(response)) {
      if (event.type === "progress") logProgress(event.message);
      if (event.type === "error") throw new Error(event.message);
      if (event.type === "done") return event.result;
    }
  } catch (err) {
    if (err.name === "AbortError") throw new Error("Création annulée.");
    throw err;
  }
  throw new Error("La génération s'est interrompue.");
}

$("#loading-cancel").addEventListener("click", () => state.loadingAbort?.abort());
$("#create-btn").addEventListener("click", () => (state.createKind === "quiz" ? generateQuiz() : createCards()));

async function generateQuiz() {
  const types = [...document.querySelectorAll("input[name=types]:checked")].map((c) => c.value);
  if (!types.length) return showError("#create-error", "Choisis au moins un type de question.");
  if (!hasSelection()) return showError("#create-error", "Coche au moins un chapitre.");
  const form = engineForm();
  form.append("num_questions", coverMode() ? "0" : $("#num-questions").value);
  form.append("difficulty", $("#difficulty").value);
  form.append("types", types.join(","));
  form.append("course_share", $("#course-share").value);
  form.append("focus", $("#focus").value);
  form.append("manual", perChapter() ? "" : $("#manual").value);
  form.append("per_chapter", perChapter() ? "1" : "");
  showError("#create-error", "");
  // La création se fait en arrière-plan : on peut faire un autre quiz en attendant (suivi en bas à gauche).
  try {
    const { jobs } = await api(`/api/courses/${state.course.id}/quizzes/background`, { method: "POST", body: form });
    jobsState.open = true;
    jobsState.keepOpen = true;
    await refreshJobs();
    go(courseHash("quiz"));
    const status = $("#cards-status");
    status.hidden = true;
  } catch (err) {
    showError("#create-error", err.message);
  }
}

async function createCards() {
  if (!hasSelection()) return showError("#create-error", "Coche au moins un chapitre.");
  const form = engineForm();
  form.append("count", coverCards() ? "0" : $("#cards-count").value);
  form.append("focus", $("#focus").value);
  showError("#create-error", "");
  try {
    const deck = await runJob("cards", form, "Création des flashcards…");
    state.deck = deck;
    state.newCards = new Set(deck.cards.slice(-deck.added).map((c) => c.id));
    await openCourse(state.course.id, "cartes");
    history.replaceState(null, "", courseHash("cartes"));
    const status = $("#cards-status");
    status.textContent = `${deck.added} carte${deck.added > 1 ? "s" : ""} ajoutée${deck.added > 1 ? "s" : ""} au paquet.`;
    status.hidden = false;
  } catch (err) {
    backToCreate(err.message);
  }
}

const manualLines = () => $("#manual").value.split("\n").map((l) => l.replace(/^\s*(?:[-•*]|\d{1,2}[.)])\s*/, "").trim()).filter((l) => l.length >= 4);

function updateManualHint() {
  const mine = manualLines().length;
  const total = coverMode() ? mine : Math.max(Number($("#num-questions").value) || 0, mine);
  $("#manual-hint").textContent = mine && coverMode()
    ? `Ton quiz : ${plural(mine, "question à toi", "questions à toi")}, puis celles de l'IA pour couvrir tout le cours.`
    : mine
    ? `Ton quiz : ${plural(mine, "question à toi", "questions à toi")}${total > mine ? ` + ${total - mine} créée${total - mine > 1 ? "s" : ""} par l'IA` : ""} .`
    : "";
}
$("#manual").addEventListener("input", updateManualHint);
$("#num-questions").addEventListener("input", updateManualHint);

function backToCreate(message) {
  show("create");
  showError("#create-error", message);
  $("#create-error").scrollIntoView({ block: "center" });
}

function logProgress(message) {
  const li = document.createElement("li");
  li.textContent = message;
  $("#progress-log").appendChild(li);
}

function showError(selector, message) {
  const el = $(selector);
  el.textContent = message;
  el.hidden = !message;
}

// ---------- Flashcards : toutes les cartes sous les yeux ----------
async function loadDeck() {
  if (!state.deck || state.deck.course_id !== state.course.id) {
    state.deck = await api(`/api/courses/${state.course.id}/cards`);
    state.deck.course_id = state.course.id;
  }
  renderCardGrid();
}


// Toutes les cartes du cours, à regarder librement : un clic retourne la carte. La révision se fait dans Réviser.
function renderCardGrid() {
  const cards = state.deck.cards.filter((c) => inFocus(c.scope, c.origin));
  const none = !cards.length;
  $("#cards-foot").hidden = none;
  $("#fold-cards-count").textContent = none ? "· aucune pour l'instant" : `· ${cards.length}`;
  $("#cards-link-count").textContent = $("#fold-cards-count").textContent;
  $("#cards-link").href = `#/reviser/cours/${state.course.id}/cartes`;
  $("#cards-empty").hidden = !none;
  $("#cards-empty").textContent = "Pas encore de flashcards dans cette matière : clique sur « + Ajouter des cartes ».";
  $("#cards-chip").innerHTML = chapterChip();
  $("#card-grid").innerHTML = cards.filter((c) => inChapter(c.scope)).map((c) => fcardHtml(c, { removable: true })).join("");
  $("#cards-flip-all").textContent = "Voir les réponses";
  $("#cards-flip-all").hidden = none;
  $("#cards-revise").hidden = none;
}

function fcardHtml(c, { removable = false } = {}) {
  const isNew = state.newCards?.has(c.id);
  if (removable) return binderCardHtml(c, isNew);
  return `
    <div class="fcard" data-card="${c.id}" role="button" tabindex="0" aria-pressed="false" title="Cliquer pour retourner la carte">
      <div class="fcard-inner">
        <div class="fcard-face fcard-front"><p>${escapeHtml(c.front)}</p></div>
        <div class="fcard-face fcard-back"><small>${escapeHtml(c.front)}</small><p>${escapeHtml(c.back)}</p></div>
      </div>
      <span class="fcard-mark">${isNew ? "Nouvelle" : ""}</span>
    </div>`;
}

// Le classeur du cours : chaque carte comme une carte à collectionner (rareté = ta progression), à retourner
// librement, avec « Modifier » et « Supprimer » dans son « ⋯ ».
function binderCardHtml(c, isNew) {
  const rarity = cardRarity(c);
  return `
    <div class="binder-slot">
      <div class="fcard binder ${rarity.cls}" data-card="${c.id}" role="button" tabindex="0" aria-pressed="false" title="Cliquer pour retourner la carte">
        <div class="fcard-inner">
          <div class="fcard-face fcard-front"><div class="binder-body">
            <span class="binder-head"><span class="binder-set"></span><span class="binder-rarity">${isNew ? "Nouvelle !" : rarity.label}</span></span>
            <p>${escapeHtml(c.front)}</p>
          </div></div>
          <div class="fcard-face fcard-back"><div class="binder-body">
            <small>${escapeHtml(c.front)}</small><p>${escapeHtml(c.back)}</p>
          </div></div>
        </div>
      </div>
      <div class="binder-tools">${kebab(`<button type="button" role="menuitem" data-edit-card="${c.id}">Modifier</button>
        <button type="button" role="menuitem" class="danger" data-delete-card="${c.id}">Supprimer</button>`, "Options de la carte")}</div>
    </div>`;
}

function flipGridCard(el) {
  el.classList.toggle("flipped");
  el.setAttribute("aria-pressed", String(el.classList.contains("flipped")));
}

$("#card-grid").addEventListener("click", async (e) => {
  const edit = e.target.closest("[data-edit-card]");
  if (edit) return openCardDialog(state.deck.cards.find((c) => c.id === edit.dataset.editCard));
  const del = e.target.closest("[data-delete-card]");
  if (del) {
    if (!await askConfirm("Supprimer cette carte ?")) return;
    state.deck = await api(`/api/courses/${state.course.id}/cards/${del.dataset.deleteCard}`, { method: "DELETE" });
    state.deck.course_id = state.course.id;
    return refreshCourse();
  }
  const el = e.target.closest("[data-card]");
  if (el) flipGridCard(el);
});
// Lire librement : toutes les cartes côté réponse, ou toutes côté question
$("#cards-flip-all").addEventListener("click", () => {
  const cards = [...document.querySelectorAll("#card-grid [data-card]")];
  const show = !cards.every((el) => el.classList.contains("flipped"));
  cards.forEach((el) => { el.classList.toggle("flipped", show); el.setAttribute("aria-pressed", String(show)); });
  $("#cards-flip-all").textContent = show ? "Voir les questions" : "Voir les réponses";
});
$("#card-grid").addEventListener("keydown", (e) => {
  if (e.target.closest("button")) return;
  const el = e.target.closest("[data-card]");
  if (el && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); flipGridCard(el); }
});

$("#cards-clear").addEventListener("click", async () => {
  if (!await askConfirm("Effacer toutes les flashcards de cette matière (et leur suivi) ?")) return;
  await api(`/api/courses/${state.course.id}/cards`, { method: "DELETE" });
  state.deck = null;
  refreshCourse();
});

// ---------- « + » des flashcards : générer avec l'IA ou écrire une carte ----------
function openCardsMenu(button) {
  const menu = $("#cards-menu");
  if (!menu.hidden && menu.anchor === button) return closeCardsMenu();
  menu.anchor = button;
  menu.hidden = false;
  const rect = button.getBoundingClientRect();
  const left = Math.min(window.innerWidth - menu.offsetWidth - 12, Math.max(12, rect.right - menu.offsetWidth));
  menu.style.left = `${left}px`;
  menu.style.top = `${rect.bottom + 6}px`;
  menu.querySelector("button").focus();
}
function closeCardsMenu() { $("#cards-menu").hidden = true; }
document.addEventListener("click", (e) => {
  if (!$("#cards-menu").hidden && !e.target.closest("#cards-menu, [data-create=cartes]")) closeCardsMenu();
});
document.addEventListener("keydown", (e) => { if (e.key === "Escape") closeCardsMenu(); });
$("#cards-menu").addEventListener("click", async (e) => {
  const choice = e.target.closest("[data-cards-choice]")?.dataset.cardsChoice;
  if (!choice) return;
  closeCardsMenu();
  if (choice === "ai") {
    if (!state.course.files.length) return go(courseHash("fichiers"));
    return go(courseHash("nouveau/cartes"));
  }
  $("#panel-cartes").open = true;
  openCardDialog();
});

// ---------- Écrire ou corriger une carte ----------
function openCardDialog(card = null, { onSaved = null, onDeleted = null, courseId = null } = {}) {
  state.editing = { card, onSaved, onDeleted, courseId: courseId || state.course?.id };
  $("#card-delete").hidden = !(card && onDeleted);
  $("#card-dialog-title").textContent = card ? "Modifier la carte" : "Nouvelle carte";
  $("#card-front-input").value = card?.front || "";
  $("#card-back-input").value = card?.back || "";
  $("#card-save").textContent = card ? "Enregistrer" : "Ajouter la carte";
  $("#card-save-next").hidden = Boolean(card);
  $("#card-dialog-status").hidden = true;
  $("#card-dialog").showModal();
  $("#card-front-input").focus();
}

async function saveCardDialog(keepOpen) {
  const { card, onSaved, courseId } = state.editing;
  const body = { front: $("#card-front-input").value, back: $("#card-back-input").value };
  try {
    if (card) {
      Object.assign(card, await api(`/api/courses/${courseId}/cards/${card.id}`, jsonBody("PATCH", body)));
    } else {
      const result = await api(`/api/courses/${courseId}/cards/manual`, jsonBody("POST", body));
      if (state.deck?.course_id === courseId) state.deck.cards.push(result.card);
      state.newCards = new Set([...(state.newCards || []), result.card.id]);
      if (state.course?.id === courseId) {
        state.course.cards.total += 1;
        state.course.cards.review += 1;
      }
      if (keepOpen) {
        $("#card-front-input").value = $("#card-back-input").value = "";
        $("#card-front-input").focus();
        setStatus("#card-dialog-status", result.similar
          ? `Carte ajoutée. Elle ressemble à « ${result.similar.front} » : supprime l'une des deux si c'est la même.`
          : "Carte ajoutée. À la suivante !", !result.similar);
      } else if (result.similar) {
        notify(`Carte ajoutée. Elle ressemble à une carte existante : « ${result.similar.front} ».`);
      }
    }
  } catch (err) {
    return setStatus("#card-dialog-status", err.message, false);
  }
  if (!keepOpen) $("#card-dialog").close();
  if (onSaved) onSaved();
  else if (state.deck && !$("#view-course").hidden) {
    renderTiles(state.course);
    renderCardGrid();
  }
}

$("#card-form").addEventListener("submit", (e) => { e.preventDefault(); saveCardDialog(false); });
$("#card-save-next").addEventListener("click", () => saveCardDialog(true));
$("#card-cancel").addEventListener("click", () => $("#card-dialog").close());
$("#card-delete").addEventListener("click", async () => {
  const { card, courseId, onDeleted } = state.editing;
  if (!await askConfirm("Supprimer cette carte ? Elle disparaît de la matière et de tes révisions.")) return;
  try {
    await api(`/api/courses/${courseId}/cards/${card.id}`, { method: "DELETE" });
  } catch (err) {
    return setStatus("#card-dialog-status", err.message, false);
  }
  $("#card-dialog").close();
  onDeleted();
});
$("#card-write").addEventListener("click", () => openCardDialog());


function cardMode() {
  try { return localStorage.getItem("pirouette.cardMode") === "type" ? "type" : "flip"; } catch { return "flip"; }
}
function setCardMode(mode) {
  try { localStorage.setItem("pirouette.cardMode", mode); } catch {}
  document.querySelectorAll("[data-card-mode]").forEach((b) => {
    b.classList.toggle("active", b.dataset.cardMode === mode);
    b.setAttribute("aria-checked", b.dataset.cardMode === mode);
  });
}
document.addEventListener("click", (e) => {
  const button = e.target.closest("[data-card-mode]");
  if (!button) return;
  setCardMode(button.dataset.cardMode);
  // En pleine séance : la carte affichée passe tout de suite dans le nouveau mode (si on n'a pas encore répondu).
  const s = state.session;
  if (s && !$("#view-cards").hidden && s.items[s.index]?.kind === "card" && !s.revealed) glideCard(() => showCard(false));
});
// La révision du jour mêle toujours cartes et questions de quiz (l'option pour les séparer a été retirée)
const mixQuestions = () => true;

$("#weak-start").addEventListener("click", () => startSession({ mode: "weak", ...reviewScope() },
  { title: "À retravailler", back: state.reviewScope.hash }));

// Lance une séance. `params` : mode (today / weak / cards), course, folder, filter.
async function startSession(params, { title, back }) {
  const query = new URLSearchParams({ questions: mixQuestions() ? "1" : "0", ...params });
  if (params.mode === "cards") query.set("questions", "0");
  const data = await api(`/api/session?${query}`);
  if (!data.items.length) {
    notify(params.mode === "weak" ? "Aucune carte difficile pour l'instant : continue comme ça !"
      : params.mode === "today" ? "Rien à réviser aujourd'hui : tout est à jour." : "Aucune carte à réviser ici.");
    return;
  }
  runSession(data.items, { title, back, params });
}

// ---------- Une séance interrompue (app fermée, plantage, retour à l'Accueil) reprend où on en était ----------
// Gardée à chaque carte dans le navigateur ; relancer la même séance (même bouton, mêmes réglages) le même jour
// repart de la carte où on s'était arrêté, avec les réponses déjà données.
const SESSION_KEY = "pirouette.session";
const sessionKey = (title, params) => JSON.stringify({ title, params: params || null });
function keepSession(s) {
  if (!s?.params || s.index >= s.items.length) return;
  const index = s.frontier ?? s.index;  // en relisant une réponse d'avant : on garde l'endroit où on en était
  try {
    localStorage.setItem(SESSION_KEY, JSON.stringify({
      key: sessionKey(s.title, s.params), day: isoDay(new Date()), index, items: s.items,
      results: s.results.map((r) => ({ ...r, item: s.items.indexOf(r.item) })),
    }));
  } catch {}
}
function forgetSession() { try { localStorage.removeItem(SESSION_KEY); } catch {} }
function savedSession(title, params) {
  let saved = null;
  try { saved = JSON.parse(localStorage.getItem(SESSION_KEY) || "null"); } catch {}
  if (!saved || saved.key !== sessionKey(title, params) || saved.day !== isoDay(new Date())) return null;
  if (!(saved.index > 0) || saved.index >= saved.items.length) return null;
  return { items: saved.items, index: saved.index,
    results: saved.results.map((r) => ({ ...r, item: saved.items[r.item] })).filter((r) => r.item) };
}

function runSession(items, { title, back, params = null }) {
  foldJobs();
  const resumed = params ? savedSession(title, params) : null;
  if (resumed) items = resumed.items;
  else items.forEach((item) => mixChoices(item.question));
  state.session = { items, index: resumed ? resumed.index : 0, flipped: false, results: resumed ? resumed.results : [], title, back, params };

  $("#session-correction").hidden = true;
  $("#cards-title").textContent = title;
  setCrumbs(sessionCrumbs(back, title));
  $("#cards-done").hidden = true;
  setCardMode(cardMode());
  show("cards");
  showItem();
  if (resumed) showCardToast(`On reprend où tu en étais : ${resumed.index + 1} sur ${items.length}`);
}

function showItem() {
  const s = state.session;
  const item = s.items[s.index];
  keepSession(s);
  $("#peek-bar").hidden = true;
  // Le « ⋯ » du haut : celui de la carte (aussi en QCM) ou celui de la question
  $("#card-keys").hidden = item.kind !== "card";
  $("#sq-keys").hidden = item.kind !== "question";
  s.flipped = false;   // la carte montre sa réponse
  s.revealed = false;  // la réponse a été vue : on peut noter (et retourner la carte autant qu'on veut)
  s.checked = null;
  $("#cards-counter").textContent = `${s.index + 1} / ${s.items.length}`;
  $("#session-prev").hidden = s.index === 0;
  $("#cards-bar").style.width = `${(s.index / s.items.length) * 100}%`;
  $("#cards-bar").parentElement.style.setProperty("--n", Math.min(s.items.length, 40));  // un segment par carte
  // Juste la matière, pour le contexte (ni « Question de quiz » ni le cours ou le chapitre), cartes comprises
  $("#session-origin").textContent = item.course_name || "";
  // Une carte ou une question ratée revient plus tôt : on le dit, pour que ce ne soit pas une surprise
  $("#session-flag").hidden = false;
  $("#session-retry").hidden = !item.retry;
  $("#session-retry").textContent = item.retry ? `↺ ${item.retry}` : "";
  const after = s.items[s.index - 1]?.kind;
  $("#card-stage").hidden = item.kind !== "card";
  $("#question-stage").hidden = item.kind !== "question";
  $("#session-mode").hidden = item.kind !== "card";
  // Apprendre pas à pas : une carte nouvelle ou ratée se présente en QCM ; une question bien sue, sans les choix
  const stage = learnStage(item, s);
  s.stage = stage;
  if (stage) {
    $("#card-stage").hidden = true;
    $("#question-stage").hidden = false;
    $("#session-mode").hidden = true;
    showSessionQuestion({ ...item, question: stage.question, learn: stage.kind });
    $("#sq-type").textContent = stage.label;
    slideIn($("#question-stage"));
    return;
  }
  // Mélanger : utile s'il reste au moins deux cartes à tirer
  if (item.kind === "card") showCard();
  else showSessionQuestion(item);
  if (item.kind === "question") slideIn($("#question-stage"));
  else if (after === "question") { $("#flashcard").classList.remove("dealing"); slideIn($("#card-stage")); }
}

// ---------- Schéma à trous : une figure du cours (ou une image importée), des zones à cacher, une carte par zone ----------
const occl = { ref: "", masks: [], drawing: null };
const figureUrl = (courseId, ref) => `/api/courses/${courseId}/figure?ref=${encodeURIComponent(ref)}`;
async function openOcclusion() {
  const course = state.course;
  if (!course) return;
  occl.ref = ""; occl.masks = []; occl.draft = "";
  $("#occl-skip").hidden = true;
  $("#occl-pick").hidden = false; $("#occl-edit").hidden = true; $("#occl-save").hidden = true; $("#occl-back").hidden = true;
  showError("#occl-error", "");
  $("#occl-grid").innerHTML = `<p class="muted small-text">Recherche des schémas dans tes cours…</p>`;
  $("#occl-dialog").showModal();
  const { figures = [] } = await api(`/api/courses/${course.id}/figures`).catch(() => ({}));
  $("#occl-grid").innerHTML = figures.length ? figures.map((f) => `<button type="button" class="occl-thumb" data-occl-ref="${escapeHtml(f.ref)}">
      <img loading="lazy" src="${figureUrl(course.id, f.ref)}" alt=""><small>${escapeHtml(f.file)} · ${escapeHtml(f.label)}${f.used ? " · déjà fait" : ""}</small></button>`).join("")
    : `<p class="muted small-text">Pas de schéma repéré dans les cours de cette matière : importe une image.</p>`;
}
function editOcclusion(ref, draft = null) {
  occl.ref = ref; occl.masks = draft ? draft.masks.map((m) => ({ ...m })) : [];
  occl.draft = draft?.id || "";
  $("#occl-skip").hidden = !draft;
  $("#occl-pick").hidden = true; $("#occl-edit").hidden = false; $("#occl-save").hidden = false; $("#occl-back").hidden = false;
  $("#occl-img").src = figureUrl(state.course.id, ref);
  $("#occl-title").value = draft?.title || "";
  renderOcclusion();
  if (draft) showError("#occl-error", "");
}
function renderOcclusion() {
  $("#occl-boxes").innerHTML = occl.masks.map((m, i) => `<i class="occl-box" style="left:${m.x * 100}%;top:${m.y * 100}%;width:${m.w * 100}%;height:${m.h * 100}%"><b>${i + 1}</b></i>`).join("");
  $("#occl-list").innerHTML = occl.masks.map((m, i) => `<li><b>${i + 1}</b><input type="text" maxlength="300" data-occl-answer="${i}" value="${escapeHtml(m.answer)}" placeholder="Ce que cache la zone ${i + 1}">
      <button class="icon" type="button" data-occl-del="${i}" aria-label="Retirer la zone ${i + 1}">×</button></li>`).join("")
    || `<li class="muted small-text">Aucune zone pour l'instant : trace un rectangle sur le schéma.</li>`;
}
$("#occl-open").addEventListener("click", openOcclusion);
$("#occl-cancel").addEventListener("click", () => $("#occl-dialog").close());
$("#occl-back").addEventListener("click", () => { occl.masks.length && !confirm("Abandonner les zones tracées ?") ? null : openOcclusion(); });
$("#occl-grid").addEventListener("click", (e) => { const b = e.target.closest("[data-occl-ref]"); if (b) editOcclusion(b.dataset.occlRef); });
$("#occl-file").addEventListener("change", async (e) => {
  const file = e.target.files[0];
  e.target.value = "";
  if (!file) return;
  const form = new FormData();
  form.append("file", file);
  try { editOcclusion((await api(`/api/courses/${state.course.id}/figures/upload`, { method: "POST", body: form })).ref); }
  catch (err) { showError("#occl-error", err.message); }
});
// Tracer : appuyer, glisser, lâcher (en fractions de l'image : la zone reste juste quelle que soit la taille d'affichage)
const occlPoint = (e) => {
  const r = $("#occl-img").getBoundingClientRect();
  return { x: Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), y: Math.min(1, Math.max(0, (e.clientY - r.top) / r.height)) };
};
$("#occl-stage").addEventListener("pointerdown", (e) => {
  if (e.button !== 0) return;
  e.preventDefault();
  $("#occl-stage").setPointerCapture(e.pointerId);
  const p = occlPoint(e);
  // Sur une zone déjà tracée : on la déplace (les zones de Claude sont souvent un peu à côté) ; sinon on en trace une
  const hit = occl.masks.findLastIndex((m) => p.x >= m.x && p.x <= m.x + m.w && p.y >= m.y && p.y <= m.y + m.h);
  if (hit >= 0) {
    occl.moving = { i: hit, dx: p.x - occl.masks[hit].x, dy: p.y - occl.masks[hit].y };
    return;
  }
  occl.drawing = { x0: p.x, y0: p.y, box: { x: p.x, y: p.y, w: 0, h: 0, answer: "" } };
  occl.masks.push(occl.drawing.box);
  renderOcclusion();
});
$("#occl-stage").addEventListener("pointermove", (e) => {
  const mv = occl.moving;
  if (!mv) return;
  const p = occlPoint(e), m = occl.masks[mv.i];
  m.x = Math.min(1 - m.w, Math.max(0, p.x - mv.dx));
  m.y = Math.min(1 - m.h, Math.max(0, p.y - mv.dy));
  const el = $("#occl-boxes").children[mv.i];
  if (el) Object.assign(el.style, { left: `${m.x * 100}%`, top: `${m.y * 100}%` });
});
$("#occl-stage").addEventListener("pointerup", () => { occl.moving = null; });
$("#occl-stage").addEventListener("pointermove", (e) => {
  const d = occl.drawing;
  if (!d) return;
  const p = occlPoint(e);
  Object.assign(d.box, { x: Math.min(d.x0, p.x), y: Math.min(d.y0, p.y), w: Math.abs(p.x - d.x0), h: Math.abs(p.y - d.y0) });
  const last = $("#occl-boxes").lastElementChild;
  if (last) Object.assign(last.style, { left: `${d.box.x * 100}%`, top: `${d.box.y * 100}%`, width: `${d.box.w * 100}%`, height: `${d.box.h * 100}%` });
});
$("#occl-stage").addEventListener("pointerup", () => {
  const d = occl.drawing;
  occl.drawing = null;
  if (!d) return;
  if (d.box.w < 0.015 || d.box.h < 0.015) occl.masks.pop();  // un simple clic : pas de zone
  renderOcclusion();
  $(`[data-occl-answer="${occl.masks.length - 1}"]`)?.focus();
});
$("#occl-list").addEventListener("input", (e) => {
  const i = e.target.dataset.occlAnswer;
  if (i !== undefined) occl.masks[Number(i)].answer = e.target.value;
});
$("#occl-list").addEventListener("click", (e) => {
  const i = e.target.closest("[data-occl-del]")?.dataset.occlDel;
  if (i === undefined) return;
  occl.masks.splice(Number(i), 1);
  renderOcclusion();
});
$("#occl-save").addEventListener("click", async () => {
  if (!occl.masks.length) return showError("#occl-error", "Trace au moins une zone à cacher.");
  if (occl.masks.some((m) => !m.answer.trim())) return showError("#occl-error", "Écris ce que cache chaque zone.");
  try {
    const { cards } = await api(`/api/courses/${state.course.id}/cards/occlusion`, jsonBody("POST",
      { figure: occl.ref, title: $("#occl-title").value.trim(), masks: occl.masks, draft: occl.draft || "" }));
    $("#occl-dialog").close();
    state.deck = null;
    await refreshCourse();
    setStatus("#cards-status", `${plural(cards.length, "carte créée", "cartes créées")} à partir du schéma : elles arrivent dans tes révisions.`, true);
  } catch (err) { showError("#occl-error", err.message); }
});

// Ignorer la proposition de Claude (ce schéma n'est plus proposé)
$("#occl-skip").addEventListener("click", async () => {
  if (occl.draft) await api(`/api/courses/${state.course.id}/figures/drafts/${occl.draft}/drop`, jsonBody("POST", { skip: true })).catch(() => {});
  $("#occl-dialog").close();
  renderOcclSuggest(state.course);
});
// L'encart sur la page de la matière : les schémas préparés par Claude à vérifier, sinon les schémas du cours pas
// encore utilisés (« en faire des schémas à trous ? »)
async function renderOcclSuggest(course) {
  const box = $("#occl-suggest");
  box.hidden = true;
  if (!course?.files?.length) return;
  const data = await api(`/api/courses/${course.id}/figures`).catch(() => null);
  if (!data || state.course?.id !== course.id) return;
  state.occlDrafts = data.drafts || [];
  const fresh = (data.figures || []).filter((f) => !f.used && !f.skipped && !state.occlDrafts.some((d) => d.figure === f.ref));
  if (state.occlDrafts.length) {
    const n = state.occlDrafts.length;
    box.innerHTML = `<div class="prepare-all-text"><b>${n > 1 ? `Claude a préparé ${n} schémas à trous` : "Claude a préparé un schéma à trous"}</b>
      <span class="muted small-text">Vérifie les zones (tu peux les déplacer, en ajouter, en retirer), puis crée les cartes.</span></div>
      <button class="primary" type="button" data-occl-draft>Vérifier${n > 1 ? " le premier" : ""}</button>`;
  } else if (fresh.length) {
    box.innerHTML = `<div class="prepare-all-text"><b>${fresh.length > 1 ? `${fresh.length} schémas dans ce cours` : "Un schéma dans ce cours"}</b>
      <span class="muted small-text">En faire des schémas à trous ? Tu caches les légendes, une carte par zone.</span></div>
      <span class="peek-actions"><button class="ghost" type="button" data-occl-later>Plus tard</button>
      <button class="primary" type="button" data-occl-start>Commencer</button></span>`;
  } else return;
  box.hidden = false;
  box.onclick = async (e) => {
    if (e.target.closest("[data-occl-draft]")) { $("#occl-dialog").showModal(); return editOcclusion(state.occlDrafts[0].figure, state.occlDrafts[0]); }
    if (e.target.closest("[data-occl-start]")) return openOcclusion();
    if (e.target.closest("[data-occl-later]")) {
      await api(`/api/courses/${course.id}/figures/skip`, { method: "POST" }).catch(() => {});
      box.hidden = true;
    }
  };
}
$("#occl-dialog").addEventListener("close", () => { if (state.course) renderOcclSuggest(state.course); });

// Les « ⋯ » de la carte et de la question : en haut, dans la barre de la séance (à côté de « Précédent » et de la voix),
// plutôt que tout en bas sous la carte
{
  const tools = document.querySelector("#view-cards .session-tools");
  if (tools) ["#card-keys", "#sq-keys"].forEach((id) => tools.insertBefore($(id), $("#session-prev")));
}
