// ---------- Nouveau cours : une petite fenêtre, on y glisse son fichier ----------
const newCourse = { files: [] };

async function openNewCourse({ folder = "" } = {}) {
  newCourse.files = [];
  $("#new-course-name").value = "";
  $("#new-course-status").hidden = true;
  $("#new-course-create").disabled = false;
  renderNewCourseFiles();
  const [folders, courses, settings] = await Promise.all([api("/api/folders"), api("/api/courses"), api("/api/settings").catch(() => ({}))]);
  const open = folders.filter((f) => !f.archived);
  $("#new-course-folder-field").hidden = !open.length;
  $("#new-course-folder").innerHTML = `<option value="">Sans semestre</option>`
    + open.map((f) => `<option value="${f.id}">${escapeHtml(f.name)}</option>`).join("");
  // Proposé d'office : le semestre où l'on a rangé un cours en dernier (sinon le plus récent)
  const wanted = [folder, settings.last_folder, open.at(-1)?.id].find((id) => id && open.some((f) => f.id === id));
  $("#new-course-folder").value = wanted || "";
  // Ranger le cours (fichier) dans une matière qui existe déjà (Statistiques, Psychanalyse…) ou en créer une
  const folderName = Object.fromEntries(folders.map((f) => [f.id, f.name]));
  $("#new-course-target").innerHTML = `<option value="">Une nouvelle matière</option>`
    + courses.map((c) => `<option value="${c.id}">${escapeHtml(c.name)}${folderName[c.folder_id] ? ` · ${escapeHtml(folderName[c.folder_id])}` : ""}</option>`).join("");
  $("#new-course-target").value = "";
  $("#new-course-target-field").hidden = !courses.length;
  renderNewCourseTarget();
  $("#new-course-dialog").showModal();
  $("#new-course-name").focus();
}
function renderNewCourseTarget() {
  const existing = Boolean($("#new-course-target").value);
  $("#new-course-name-field").hidden = existing;
  $("#new-course-folder-field").hidden = existing || !$("#new-course-folder").options.length || $("#new-course-folder").options.length < 2;
  $("#new-course-create").textContent = existing ? "Ajouter à la matière" : "Créer la matière";
  $("#new-course-dialog h2").textContent = "Ajouter un cours";
}
$("#new-course-target").addEventListener("change", renderNewCourseTarget);

function renderNewCourseFiles() {
  const files = newCourse.files;
  $("#new-course-drop").classList.toggle("has-files", files.length > 0);
  $("#new-course-drop-title").textContent = files.length
    ? files.map((f) => f.name).join(", ") : "Glisse ton cours ici";
  $("#new-course-drop-sub").textContent = files.length
    ? "Clique pour en choisir d'autres" : "ou clique pour choisir · PDF, Word, PowerPoint, Pages, Keynote, texte";
}

function addNewCourseFiles(fileList) {
  newCourse.files = [...fileList];
  // Pas encore de nom : celui du premier fichier, sans l'extension.
  if (!$("#new-course-name").value.trim() && newCourse.files.length) {
    $("#new-course-name").value = newCourse.files[0].name.replace(/\.[^.]+$/, "").replace(/[_-]+/g, " ").trim();
  }
  renderNewCourseFiles();
}

$("#new-course-btn").addEventListener("click", () => openNewCourse());
$("#new-course-cancel").addEventListener("click", () => $("#new-course-dialog").close());
$("#new-course-files").addEventListener("change", (e) => { addNewCourseFiles(e.target.files); e.target.value = ""; });
// Toute la fenêtre « Ajouter un cours » accepte le fichier (pas seulement le cadre), sans clignoter quand on
// passe sur le texte du cadre.
const courseDrop = $("#new-course-drop");
dropTarget($("#new-course-dialog"), (files) => addNewCourseFiles(files), courseDrop);

$("#new-course-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const existing = $("#new-course-target").value;
  if (existing) {
    if (!newCourse.files.length) return setStatus("#new-course-status", "Glisse d'abord le fichier du cours.", false);
    $("#new-course-dialog").close();
    history.pushState(null, "", `#/cours/${existing}`);
    document.querySelectorAll("[data-nav]").forEach((a) => a.classList.toggle("on", a.dataset.nav === "cours"));
    await openCourse(existing);
    return uploadFiles(newCourse.files);
  }
  const name = $("#new-course-name").value.trim();
  if (!name) {
    setStatus("#new-course-status", "Donne un nom à la matière.", false);
    return $("#new-course-name").focus();
  }
  $("#new-course-create").disabled = true;
  try {
    const course = await api("/api/courses", jsonBody("POST", { name }));
    const folder = $("#new-course-folder").value;
    if (folder) await api(`/api/courses/${course.id}/folder`, jsonBody("PUT", { folder_id: folder }));
    $("#new-course-dialog").close();
    const files = newCourse.files;
    if (!files.length) return go(`#/cours/${course.id}`);
    // Avec un fichier : on ouvre la page Fichiers du cours, où l'on suit la lecture puis le repérage des chapitres.
    history.pushState(null, "", `#/cours/${course.id}/fichiers`);
    document.querySelectorAll("[data-nav]").forEach((a) => a.classList.toggle("on", a.dataset.nav === "cours"));
    await openCourse(course.id, "fichiers");
    await uploadFiles(files);
  } catch (err) {
    setStatus("#new-course-status", err.message, false);
    $("#new-course-create").disabled = false;
  }
});

// ---------- Un cours ----------
// #/cours/<id>/quiz | cartes | fichiers : les trois entrées du cours ; #/cours/<id>/nouveau/quiz | cartes : création.
const TABS = ["chapitres", "quiz", "cartes", "fichiers"];

function courseHash(tab) {
  return `#/cours/${state.course.id}${tab ? `/${tab}` : ""}`;
}

// Va à une adresse ; si c'est déjà l'adresse affichée (retour depuis un quiz…), réaffiche quand même.
function go(hash) {
  if (location.hash === hash) route();
  else location.hash = hash;
}

async function loadCourse(id) {
  const course = await api(`/api/courses/${id}`);
  if (state.course?.id !== id) {
    $("#chapters-status").hidden = $("#upload-status").hidden = $("#cards-status").hidden = true;
    state.deck = null;
    state.newCards = null;
  }
  state.course = course;
  if (!state.config) await loadConfig();
  return course;
}

async function openCourse(id, tab, { keepScroll = false } = {}) {
  if (state.course?.id !== id || !tab) state.chapterFilter = null;
  const course = await loadCourse(id);
  // Une seule page, en arbre : le fichier, puis chapitres, quiz et flashcards à déplier. `tab` ouvre un dépliant.
  const toSettings = tab === "reglages";
  if (!TABS.includes(tab)) tab = null;
  state.tab = tab;
  $("#course-name").textContent = course.name;
  // Réglages de la matière, en bas de la page
  $("#set-name").textContent = course.name;
  const revMin = $("#course-rev-minutes");
  revMin.innerHTML = durationOptions("Comme dans les Réglages");
  revMin.value = String(course.rev_minutes || 0);
  $("#course-rev-mode").value = course.rev_mode || "quiz";
  renderRevModeHelp();
  const exam = course.exam?.date;
  $("#set-exam").textContent = exam ? examLabel(exam) + (course.exam.from === "dossier" ? " (date du semestre)" : "") : "Pas encore de date";
  $("#course-exam").textContent = exam ? "Changer" : "Choisir la date";
  // ★ : la dernière valeur connue tout de suite (pas de clignement en venant de la révision), puis la valeur à jour
  const known = (state.readyCache ||= {})[`#/reviser/cours/${course.id}`];
  if (known) setAcqPill($("#course-acq"), known, subjectColor(course.id));
  else $("#course-acq").hidden = true;
  api(`/api/readiness?course=${course.id}`).then((r) => {
    state.readyCache[`#/reviser/cours/${course.id}`] = r;
    if (state.course?.id === course.id) setAcqPill($("#course-acq"), r, subjectColor(course.id));
  }).catch(() => {});
  $("#course-dot").style.background = subjectColor(course.id);
  $("#course-tree").style.setProperty("--c", subjectColor(course.id));
  setCrumbs(toSettings ? [COURSES_CRUMB, { label: course.name, href: `#/reviser/cours/${course.id}` }, { label: "Réglages" }] : courseCrumbs(course));
  // « Cours » ou « Réglages » : la même page, l'une ou l'autre partie (le titre et les onglets ne bougent pas)
  $("#view-course").classList.toggle("settings-mode", toSettings);
  $("#course-files-tab").href = `#/cours/${course.id}`;
  $("#course-settings-tab").href = `#/cours/${course.id}/reglages`;
  $("#course-files-tab").classList.toggle("active", !toSettings);
  $("#course-settings-tab").classList.toggle("active", toSettings);
  $("#course-files-tab").toggleAttribute("aria-current", !toSettings);
  $("#course-settings-tab").toggleAttribute("aria-current", toSettings);
  renderFolderPick(course);
  fillNotes(course);
  resumeImportView(course.id);
  renderWatchRow(course);
  renderPrepareAll($("#prepare-subject"), course.id);
  renderOcclSuggest(course);
  // Réglages › OneNote › « Choisir » : le sélecteur s'ouvre directement sur cette matière
  if (state.openCloudPickerFor === course.id) { state.openCloudPickerFor = null; setTimeout(openCloudPicker, 300); }
  // Un coup d'œil au dossier suivi (au plus une fois par minute) ; sinon les propositions déjà trouvées
  const seen = (state.watchScan ||= {});
  // (une matière qui suit OneNote ou OneDrive aussi : avant, sa liste se vidait dès qu'on ajoutait un premier cours)
  const follows = course.watch || course.cloud;
  if (follows && Date.now() - (seen[course.id] || 0) > 60000) { seen[course.id] = Date.now(); scanWatch(course.id); }
  else renderWatchNew(course.id, follows ? (state.watchNew?.[course.id] || []) : []);
  renderTiles(course);
  // Cours tout neuf, sans fichier ni carte : on invite d'abord à importer le cours.
  const empty = !course.files.length && !course.quizzes.length && !course.cards.total;
  // Import en cours : la barre de chargement (au-dessus) prend la place du grand cadre, même si la page se réaffiche.
  $("#start-drop").hidden = !empty || state.uploading === course.id;
  $("#course-tree").hidden = empty;
  // Les onglets de la matière restent là : on revient en un clic à Aujourd'hui, Quiz, Cartes ou Suivi
  document.querySelectorAll("[data-course-tab]").forEach((a) => {
    a.href = `#/reviser/cours/${course.id}${a.dataset.courseTab ? `/${a.dataset.courseTab}` : ""}`;
  });
  renderQuizPanel(course);
  renderFiles(course);
  await loadDeck();
  renderFiles(course);  // les lignes des cours affichent aussi leurs flashcards (paquet chargé)

  const scroll = pageScroll().scrollTop;
  show("course");
  $("#course-overview").hidden = false;
  if (tab) $(`#panel-${tab}`).open = true;
  if (keepScroll) pageScroll().scrollTo(0, scroll);
  else if (tab) $(`#panel-${tab}`).scrollIntoView({ block: "start" });
  renderPrepare(course, tab);
  renderNews(course);
}

// ---- Nouvelle version d'un fichier : passages nouveaux, et questions / cartes dont la phrase n'est plus au cours.
// Claude fait le tri (outils pirouette_mise_a_jour et pirouette_corriger) ; « Vérifier moi-même » reste possible.
async function renderNews(course) {
  const { units } = await api(`/api/courses/${course.id}/news`).catch(() => ({ units: [] }));
  if (state.course?.id !== course.id) return;
  if (state.newsDoneShown === course.id && !units.length && !course.outdated) return;  // la confirmation reste affichée
  state.news = units;
  $("#news-card").hidden = !units.length && !course.outdated;
  // Seulement des cartes ou questions signalées fausses (pas de nouvelle version du cours)
  const onlyFlags = !units.length && course.flagged && course.flagged >= course.outdated;
  $("#news-card h2").textContent = onlyFlags ? "Erreurs signalées" : "Ton cours a changé";
  $("#news-copy").textContent = onlyFlags ? "Corriger avec Claude" : "Mettre à jour avec Claude";
  if (onlyFlags) {
    $("#news-text").textContent = `${plural(course.flagged, "question ou carte signalée", "questions ou cartes signalées")} : elles ne sont plus posées en attendant. Claude les vérifie dans le cours et les corrige.`;
  } else $("#news-text").textContent = "Nouvelle version : " + [
    units.length ? plural(units.length, "chapitre changé", "chapitres changés") : "",
    course.outdated ? `${plural(course.outdated, "question ou carte", "questions ou cartes")} à revoir` : "",
  ].filter(Boolean).join(", ") + ".";
  // Titres tels qu'écrits dans le cours : sans les marques de gras (**…**) ni de titre (#)
  const clean = (title) => title.replace(/\*\*|__|^#+\s*/g, "").trim();
  $("#news-list").innerHTML = units.map((u) => `<li title="${escapeHtml(clean(u.title))}"><strong>${escapeHtml(clean(u.title))}</strong>
    <small>+ ${u.chars.toLocaleString("fr-FR")} caractères</small></li>`).join("");
  $("#outdated-open").hidden = !course.outdated;
  $("#news-dismiss").hidden = !units.length;
  $("#news-card").classList.remove("is-done");
  $("#news-ok").hidden = true;
  $("#news-copy").hidden = false;
  // Les nouveautés sont faites, il ne reste que d'anciennes questions ou cartes peut-être dépassées : on peut les garder
  $("#outdated-keep-all").hidden = Boolean(units.length) || !course.outdated || onlyFlags;
  if (!units.length && course.outdated && !onlyFlags) {
    $("#news-text").textContent = `Les nouveautés sont faites. ${plural(course.outdated, "ancienne question ou carte cite", "anciennes questions ou cartes citent")}`
      + " un passage qui n'est plus dans le cours : vérifie, ou garde-les telles quelles.";
  }
  if (newsWatch.course === course.id) watchNews(course.id);  // une mise à jour en cours : on continue de la suivre
}

// Pendant que Claude met le cours à jour : on regarde toutes les 6 secondes ce qui arrive (questions, cartes) et ce
// qui reste à faire ; à la fin, l'encart le confirme (« C'est à jour : 8 questions et 12 cartes ajoutées »).
const newsWatch = { course: null, timer: null, base: null, until: 0 };
const addedText = (n, one, many) => (n > 0 ? plural(n, one, many) : "");
function addedSummary(now) {
  const b = newsWatch.base || now;
  return [addedText(now.questions - b.questions, "question ajoutée", "questions ajoutées"),
    addedText(now.cards - b.cards, "carte ajoutée", "cartes ajoutées")].filter(Boolean).join(" et ");
}
async function watchNews(courseId, start = false) {
  if (start || newsWatch.course !== courseId) {
    newsWatch.base = await api(`/api/courses/${courseId}/news/status`).catch(() => null);
    newsWatch.course = courseId;
    newsWatch.until = Date.now() + 40 * 60 * 1000;
  }
  clearInterval(newsWatch.timer);
  newsWatch.timer = setInterval(async () => {
    if (state.course?.id !== courseId || Date.now() > newsWatch.until) { clearInterval(newsWatch.timer); return; }
    const now = await api(`/api/courses/${courseId}/news/status`).catch(() => null);
    if (!now || state.course?.id !== courseId) return;
    const added = addedSummary(now);
    const finished = !now.pending && !now.outdated && !now.flagged;
    if (!finished) {
      if (added) setStatus("#news-status", `Claude travaille : ${added} pour l'instant…`, true);
      if (!now.pending && now.outdated && !$("#news-card").hidden && $("#outdated-keep-all").hidden) {
        state.course.outdated = now.outdated;
        renderNews(state.course);
      }
      return;
    }
    clearInterval(newsWatch.timer);
    newsWatch.course = null;
    showNewsDone(added);
    refreshCourse().catch(() => {});
  }, 6000);
}
function showNewsDone(added) {
  const card = $("#news-card");
  card.hidden = false;
  card.classList.add("is-done");
  $("#news-card h2").textContent = "C'est à jour";
  $("#news-text").textContent = added ? `Claude a fini : ${added}. Tout est rangé dans ce cours.`
    : "Claude a fini la mise à jour : quiz et cartes suivent la nouvelle version du cours.";
  $("#news-list").innerHTML = "";
  ["#news-copy", "#outdated-open", "#outdated-keep-all", "#news-dismiss"].forEach((id) => { $(id).hidden = true; });
  $("#news-ok").hidden = false;
  $("#news-status").hidden = true;
  state.newsDoneShown = state.course?.id;
}
$("#news-ok").addEventListener("click", () => { $("#news-card").hidden = true; state.newsDoneShown = null; });
$("#outdated-keep-all").addEventListener("click", async () => {
  await api(`/api/courses/${state.course.id}/outdated/keep-all`, { method: "POST" }).catch((err) => notify(err.message));
  showNewsDone(newsWatch.base ? addedSummary(await api(`/api/courses/${state.course.id}/news/status`).catch(() => newsWatch.base)) : "");
  clearInterval(newsWatch.timer);
  newsWatch.course = null;
  refreshCourse().catch(() => {});
});
function newsRequest() {
  const c = state.course;
  if (c.flagged && !state.news?.length) {
    return `Pirouette : dans mon cours « ${c.name} » (identifiant ${c.id}), j'ai signalé des questions ou des cartes fausses. `
      + `pirouette_mise_a_jour te les donne (« SIGNALÉE FAUSSE ») : vérifie chacune dans le cours, puis corrige-la, garde-la `
      + `ou supprime-la avec pirouette_corriger. Réponds ensuite par un résumé court.`;
  }
  return `Pirouette : mon cours « ${c.name} » (identifiant ${c.id}) a une nouvelle version. Mets-le à jour : `
    + `pirouette_mise_a_jour te dit ce qui a changé et quoi faire (nouvelles questions et cartes sur les passages nouveaux, `
    + `questions et cartes dépassées à modifier ou supprimer avec pirouette_corriger). Réponds ensuite par un résumé court.`;
}
$("#news-copy").addEventListener("click", async () => {
  setStatus("#news-status", `${await sendToClaude(newsRequest())} Pirouette te dira ici quand c'est fait.`, true);
  watchNews(state.course.id, true);
});
$("#news-dismiss").addEventListener("click", async () => {
  await api(`/api/courses/${state.course.id}/news/dismiss`, { method: "POST" }).catch(() => {});
  $("#news-card").hidden = true;
});

async function renderFolderPick(course) {
  const folders = await api("/api/folders");
  state.folders = folders;
  const select = $("#course-folder");
  select.innerHTML = `<option value="">Sans semestre</option>`
    + folders.map((f) => `<option value="${f.id}">${escapeHtml(f.name)}${f.archived ? " (archivé)" : ""}</option>`).join("")
    + `<option value="__new">+ Nouveau semestre…</option>`;
  select.value = folders.some((f) => f.id === course.folder_id) ? course.folder_id : "";
}

$("#course-folder").addEventListener("change", async (e) => {
  let folderId = e.target.value || null;
  if (folderId === "__new") {
    const name = await askText("Nom du semestre", "", "ex. Semestre 1, L2 S3…");
    if (!name) return renderFolderPick(state.course);
    folderId = (await api("/api/folders", jsonBody("POST", { name }))).id;
  }
  state.course = { ...state.course, ...(await api(`/api/courses/${state.course.id}/folder`, jsonBody("PUT", { folder_id: folderId }))) };
  refreshCourse();  // la date des partiels peut venir du semestre
});

// Recharge le cours affiché sans changer d'onglet ni de position.
const refreshCourse = () => openCourse(state.course.id, state.tab, { keepScroll: true });
// De retour dans Pirouette (après l'app Claude) : la page du cours montre les chapitres, quiz et cartes ajoutés
// (seulement si quelque chose a changé : un formulaire en cours n'est pas effacé pour rien)
const courseSignature = (c) => JSON.stringify([c.files.map((f) => [f.id, f.chapters_by, f.chapters?.length]),
  c.quizzes.map((q) => [q.id, q.count]), c.cards?.total]);
window.addEventListener("focus", async () => {
  const course = state.course;
  if (!course || $("#view-course").hidden || document.querySelector("dialog[open]")) return;
  const fresh = await api(`/api/courses/${course.id}`).catch(() => null);
  if (fresh && state.course?.id === course.id && !$("#view-course").hidden
      && courseSignature(fresh) !== courseSignature(state.course)) refreshCourse().catch(() => {});
});

// Page du cours : ses chapitres, avec ce qu'ils contiennent, « Créer » et « … » (voir, exporter).
async function renderTiles(course) {
  const data = (await api(`/api/mastery?course=${course.id}`).catch(() => []))[0] || { chapters: [] };
  if (state.course?.id !== course.id) return;
  state.courseChapters = data.chapters;
  const fileOf = (ch) => course.files.find((f) => ch.key === f.id || ch.key.startsWith(`${f.id}-`));
  const focus = focusFile(course);
  const shown = data.chapters.filter((ch) => !focus || fileOf(ch) === focus).length;
  $("#fold-chapitres-count").textContent = shown ? `· ${shown}` : "";
  // « Prêt à créer » : seulement pour un cours qui vient d'être ajouté (encore ni quiz ni flashcards)
  const mine = data.chapters.filter((ch) => !focus || fileOf(ch) === focus);
  // (les quiz et cartes hors chapitre comptent aussi : un cours qui en a n'est plus « tout neuf »)
  const made = mine.some((ch) => ch.questions || ch.cards) || course.quizzes.some((q) => inFocus(q.scope, q.sources))
    || (course.files.length === 1 && course.cards.total > 0);
  renderReady(course, course.files.length && mine.length && !made);
  $("#chapter-list").innerHTML = data.chapters.map((ch, i) => {
    // Plusieurs fichiers : seulement les chapitres du cours affiché
    if (focus && fileOf(ch) !== focus) return "";
    const header = "";
    const contents = [ch.questions ? plural(ch.questions, "question", "questions") : "", ch.cards ? plural(ch.cards, "carte", "cartes") : ""]
      .filter(Boolean).join(" · ") || "Rien encore";
    return `${header}<li class="chapter-item">
      <span class="chapter-name"><strong>${escapeHtml(ch.single ? "Tout le cours" : ch.title)}</strong><small class="muted">${contents}</small></span>
      <span class="chapter-actions">
        ${ch.questions || ch.cards ? "" : `<button class="primary small" type="button" data-chapter-create="${i}">Créer</button>`}
        <button class="icon more-btn" type="button" data-chapter-more="${i}" aria-label="Plus d'actions">•••</button>
      </span></li>`;
  }).join("") || `<li class="empty muted">Ajoute un fichier pour voir ses chapitres.</li>`;
}

// Le fichier d'un groupe de chapitres : nouvelle version (même nom : elle remplace l'ancienne) ou redécoupage
document.addEventListener("click", async (e) => {
  const replace = e.target.closest("[data-replace-file]")?.dataset.replaceFile;
  if (replace) {
    state.replacing = replace;
    $("#replace-input").value = "";
    return $("#replace-input").click();
  }
});
// Renommer un cours (fichier) : le crayon à côté de son titre, ou double-clic sur son onglet
async function renameFile(id) {
  const file = state.course.files.find((f) => f.id === id);
  if (!file) return;
  const title = await askText("Nom du cours", fileLabel(file), baseName(file.name));
  if (title === null || title === undefined) return;
  await api(`/api/courses/${state.course.id}/files/${id}/title`, jsonBody("PUT", { title: title.trim() }));
  await refreshCourse();
}
document.addEventListener("click", (e) => {
  const button = e.target.closest("[data-rename-file]");
  if (!button) return;
  e.preventDefault();  // dans le titre repliable « Modifier » : on renomme sans déplier
  e.stopPropagation();
  renameFile(button.dataset.renameFile);
}, true);
// L'ordre des cours d'une matière : « Monter », « Descendre », ou tout ranger par nom (C1, C2… C10)
document.addEventListener("click", async (e) => {
  const button = e.target.closest("[data-order-file]");
  if (!button || !state.course) return;
  e.preventDefault();
  e.stopPropagation();
  const by = Number(button.dataset.by), ids = state.course.files.map((f) => f.id);
  const at = ids.indexOf(button.dataset.orderFile), to = at + by;
  if (by && (at < 0 || to < 0 || to >= ids.length)) return;
  if (by) [ids[at], ids[to]] = [ids[to], ids[at]];
  try {
    await api(`/api/courses/${state.course.id}/files-order`, jsonBody("PUT", { order: by ? ids : null }));
    await refreshCourse();
  } catch (err) { notify(err.message); }
}, true);
document.addEventListener("dblclick", (e) => {
  const tab = e.target.closest("[data-file-focus]");
  if (tab && !e.target.closest(".kebab")) renameFile(tab.dataset.fileFocus);
});

// Déplacer un fichier vers un autre cours (ou un nouveau), avec ou sans ses quiz et ses flashcards
document.addEventListener("click", async (e) => {
  const id = e.target.closest("[data-move-file]")?.dataset.moveFile;
  if (!id) return;
  const file = state.course.files.find((f) => f.id === id);
  const [courses, items] = await Promise.all([api("/api/courses"),
    api(`/api/courses/${state.course.id}/files/${id}/items`).catch(() => ({ quizzes: 0, cards: 0 }))]);
  state.moving = id;
  $("#move-file-title").textContent = `Déplacer « ${fileLabel(file)} »`;
  $("#move-file-target").innerHTML = courses.filter((c) => c.id !== state.course.id)
    .map((c) => `<option value="${c.id}">${escapeHtml(c.name)}</option>`).join("")
    + `<option value="">Un nouveau cours « ${escapeHtml(fileLabel(file))} »</option>`;
  const what = [items.quizzes === 1 ? "son quiz" : items.quizzes ? `ses ${items.quizzes} quiz` : "",
    items.cards === 1 ? "sa flashcard" : items.cards ? `ses ${items.cards} flashcards` : ""].filter(Boolean);
  $("#move-file-items").checked = true;
  $("#move-file-items").closest(".option-row").hidden = !what.length;
  $("#move-file-items-text").textContent = `Avec ${what.join(" et ")}`;
  $("#move-file-status").hidden = true;
  $("#move-file-dialog").showModal();
});
$("#move-file-cancel").addEventListener("click", () => $("#move-file-dialog").close());
$("#move-file-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  try {
    const done = await api(`/api/courses/${state.course.id}/files/${state.moving}/move`, jsonBody("POST", {
      target_id: $("#move-file-target").value || null, with_items: $("#move-file-items").checked }));
    $("#move-file-dialog").close();
    state.deck = null;
    await refreshCourse();
    const moved = [done.quizzes ? plural(done.quizzes, "quiz", "quiz") : "", done.cards ? plural(done.cards, "flashcard", "flashcards") : ""].filter(Boolean);
    setStatus("#course-status", `Fichier déplacé dans « ${done.course_name} »${moved.length ? `, avec ${moved.join(" et ")}` : ""}.`, true);
  } catch (err) {
    setStatus("#move-file-status", err.message, false);
  }
});
$("#replace-input").addEventListener("change", async () => {
  const picked = $("#replace-input").files[0];
  const old = state.course?.files.find((f) => f.id === state.replacing);
  if (!picked || !old) return;
  const ext = (name) => (name.match(/\.[^.]+$/)?.[0] || "").toLowerCase();
  if (ext(picked.name) === ext(old.name)) {
    // Même format : envoyé sous le nom de l'ancien fichier, il le remplace (nouvelle version)
    return uploadFiles([new File([picked], old.name, { type: picked.type })]);
  }
  // Autre format (PDF au lieu de Keynote…) : on ajoute le nouveau fichier puis on retire l'ancien
  if (!await askConfirm(`Remplacer « ${old.name} » par « ${picked.name} » ? Tes quiz et tes cartes sont gardés.`)) return;
  await uploadFiles([picked]);
  await api(`/api/courses/${state.course.id}/files/${old.id}`, { method: "DELETE" }).catch(() => {});
  refreshCourse();
});

// « Créer » et « … » d'un chapitre : un petit menu sous le bouton.
$("#chapter-list").addEventListener("click", (e) => {
  const button = e.target.closest("[data-chapter-create], [data-chapter-more]");
  if (!button) return;
  const i = button.dataset.chapterCreate ?? button.dataset.chapterMore;
  const ch = state.courseChapters[i];
  const items = button.dataset.chapterCreate !== undefined
    ? [["quiz", "Un quiz"], ["cartes", "Des flashcards"]]
    : [["see-quiz", "Voir les questions", !ch.questions], ["see-cards", "Voir les cartes", !ch.cards],
       ["export", "Exporter le quiz", !ch.quizzes.length], ["quiz", "Créer un quiz"], ["cartes", "Créer des flashcards"]];
  openChapterMenu(button, items.map(([action, label, off]) => `<button type="button" role="menuitem" data-chapter-action="${action}"
    data-i="${i}" ${off ? "disabled" : ""}><strong>${label}</strong></button>`).join(""));
});
function openChapterMenu(anchor, html) {
  const menu = $("#chapter-menu");
  menu.innerHTML = html;
  menu.hidden = false;
  const box = anchor.getBoundingClientRect();
  menu.style.top = `${box.bottom + 6}px`;
  menu.style.left = `${Math.max(12, box.right - 220)}px`;
}
document.addEventListener("click", (e) => {
  if (!e.target.closest("#chapter-menu, [data-chapter-create], [data-chapter-more]")) $("#chapter-menu").hidden = true;
});
$("#chapter-menu").addEventListener("click", (e) => {
  const item = e.target.closest("[data-chapter-action]");
  if (!item) return;
  $("#chapter-menu").hidden = true;
  const ch = state.courseChapters[item.dataset.i];
  const action = item.dataset.chapterAction;
  if (action === "quiz" || action === "cartes") {
    // Page de création avec seulement ce chapitre coché.
    excludedSet().clear();
    if (!ch.single) chapterUnits().forEach((u) => { if (u.key !== ch.key) excludedSet().add(u.key); });
    state.keepSelection = true;
    return go(`#/cours/${state.course.id}/nouveau/${action}`);
  }
  if (action === "export") return exportItem("quiz", ch.quizzes[0].id, "#course-chapters-status");
  state.chapterFilter = ch.single ? null : ch.title;
  // Même page : on filtre sur ce chapitre et on ouvre le dépliant
  const tab = action === "see-quiz" ? "quiz" : "cartes";
  history.replaceState(null, "", courseHash(tab));
  state.tab = tab;
  renderQuizPanel(state.course);
  if (state.deck) renderCardGrid();
  $(`#panel-${tab}`).open = true;
  $(`#panel-${tab}`).scrollIntoView({ behavior: "smooth", block: "start" });
});

// Filtre « un chapitre » (depuis « Voir les questions / les cartes » d'un chapitre). « Chapitre 1 — X » = « Chapitre 1 : X ».
const titleKey = (t) => String(t).toLowerCase().match(/[\p{L}\p{N}]+/gu)?.join(" ") || "";
const inChapter = (scope) => !state.chapterFilter || (scope || []).some((t) => titleKey(t) === titleKey(state.chapterFilter));
// Une matière, plusieurs cours (un fichier = un cours) : la page en montre un à la fois, avec ses propres chapitres,
// quiz et flashcards, sans mélange. Le cours choisi est gardé pour chaque matière.
function focusFile(course = state.course) {
  if (!course || course.files.length < 2) return null;
  let id = null;
  try { id = localStorage.getItem(`pirouette.fileFocus.${course.id}`); } catch {}
  return course.files.find((f) => f.id === id) || course.files[0];
}
function setFocusFile(id, course = state.course) {
  try { localStorage.setItem(`pirouette.fileFocus.${course.id}`, id); } catch {}
}
const fileTitles = (f) => new Set((f.chapters?.length ? f.chapters.map((c) => c.title) : [f.name]).map(titleKey));
// Le cours (fichier) d'où vient un quiz ou une carte : d'après le nom du fichier noté à la création, sinon ses chapitres
function ownerFile(scope, sources = [], files = state.course.files) {
  for (const s of sources || []) {
    const f = files.find((x) => String(s).split(" — ")[0] === x.name);
    if (f) return f;
  }
  return files.find((f) => (scope || []).some((t) => fileTitles(f).has(titleKey(t)))) || files[0];
}
const inFocus = (scope, sources) => { const f = focusFile(); return !f || ownerFile(scope, sources)?.id === f.id; };
const baseName = (name) => name.replace(/\.[^.]+$/, "");
// Le nom affiché d'un fichier (cours) : celui choisi (« Renommer »), sinon le nom du fichier sans .pages / .pdf ni « _ »
const fileLabel = (f) => f.title || baseName(f.name).replace(/_+/g, " ").replace(/\s+/g, " ").trim() || f.name;
// Les chapitres du cours affiché (tous s'il n'y a qu'un fichier)
const focusUnits = (course = state.course) => {
  const f = focusFile(course);
  return chapterUnits(course).filter((u) => !f || u.file === f.id);
};
document.addEventListener("click", async (e) => {
  const clear = e.target.closest("[data-clear-chapters]");
  if (!clear) return;
  if (!await askConfirm("Effacer les chapitres de ce fichier ? Il redevient un seul bloc. Tes quiz et tes flashcards sont gardés.")) return;
  await api(`/api/courses/${state.course.id}/files/${clear.dataset.clearChapters}/chapters`, { method: "DELETE" });
  refreshCourse();
});

function refocus(id) {
  setFocusFile(id);
  renderFiles(state.course);
  renderTiles(state.course);
  renderQuizPanel(state.course);
  if (state.deck) renderCardGrid();
}
document.addEventListener("click", (e) => {
  const pick = e.target.closest("[data-file-focus]");
  if (!pick || e.target.closest(".kebab")) return;  // « ⋯ » du cours : ses options, pas un changement de cours
  e.preventDefault();
  e.stopPropagation();
  // Un clic déplie le cours sous sa ligne ; un second clic sur le même le replie
  const same = pick.classList.contains("active");
  state.fileOpen = !same;
  if (same) renderFiles(state.course);
  else refocus(pick.dataset.fileFocus);
}, true);

function chapterChip() {
  return state.chapterFilter ? `<p class="chapter-chip">Chapitre : <b>${escapeHtml(state.chapterFilter)}</b>
    <button class="link-button" type="button" data-clear-chapter>Tout afficher</button></p>` : "";
}
document.addEventListener("click", (e) => {
  if (e.target.closest("[data-clear-chapter]")) { state.chapterFilter = null; renderQuizPanel(state.course); if (state.deck) renderCardGrid(); }
});

function renderQuizPanel(course) {
  const mine = course.quizzes.filter((q) => inFocus(q.scope, q.sources));
  const questions = mine.reduce((n, q) => n + q.count, 0);
  $("#fold-quiz-count").textContent = mine.length
    ? `· ${plural(mine.length, "quiz", "quiz")}, ${plural(questions, "question", "questions")}` : "· aucun pour l'instant";
  $("#quiz-revise").hidden = !mine.length;
  const quizzes = mine.filter((q) => inChapter(q.scope));
  $("#quiz-chip").innerHTML = chapterChip();
  $("#quiz-list").innerHTML = quizzes.length
    ? quizzes.map((q) => quizItem(q, course, course.quizzes.length - course.quizzes.indexOf(q))).join("")
    : `<li class="empty muted">Aucun quiz ${state.chapterFilter ? "sur ce chapitre" : "pour l'instant"} : clique sur « + Nouveau quiz ».</li>`;
}

// Le(s) fichier(s) du cours, à la racine de l'arbre : nouvelle version, redécoupage des chapitres, retrait.
function renderFiles(course) {
  // Un onglet par cours (même s'il n'y en a qu'un, pour garder le même visuel) + un onglet pour en ajouter ;
  // en dessous, seulement le cours de l'onglet
  const focus = focusFile(course) || course.files[0] || null;
  $("#course-tabs").hidden = !focus;
  $("#course-tree").classList.toggle("tabbed", Boolean(focus));
  // Une ligne par cours (fichier), avec ses chiffres ; celui ouvert montre dessous ses chapitres, quiz et flashcards
  const deck = state.deck?.course_id === course.id ? state.deck.cards : null;
  const chip = (n, one, many) => `<span class="row-chip">${plural(n, one, many)}</span>`;
  $("#course-tree").append($("#tree-body"));
  $("#course-tabs").innerHTML = focus ? course.files.map((f) => {
    const quizzes = course.quizzes.filter((q) => ownerFile(q.scope, q.sources, course.files)?.id === f.id).length;
    const cards = deck ? deck.filter((c) => ownerFile(c.scope, c.origin, course.files)?.id === f.id).length : null;
    // Chaque cours a ses options dans « ⋯ » (le bandeau du dessous, en double, a disparu)
    const open = f === focus && state.fileOpen !== false;
    const options = kebab(`<button type="button" role="menuitem" data-rename-file="${f.id}">Renommer</button>
      <button type="button" role="menuitem" data-replace-file="${f.id}">Nouvelle version du fichier</button>
      ${f.definitions ? `<button type="button" role="menuitem" data-show-defs="${f.id}">${plural(f.definitions, "définition repérée", "définitions repérées")}</button>` : ""}
      ${course.files.length > 1 ? `${course.files[0] !== f ? `<button type="button" role="menuitem" data-order-file="${f.id}" data-by="-1">Monter</button>` : ""}
      ${course.files.at(-1) !== f ? `<button type="button" role="menuitem" data-order-file="${f.id}" data-by="1">Descendre</button>` : ""}
      <button type="button" role="menuitem" data-order-file="" data-by="0">Ranger tous les cours par nom</button>` : ""}
      <button type="button" role="menuitem" data-move-file="${f.id}">Déplacer vers une autre matière</button>
      <button type="button" role="menuitem" class="danger" data-remove-file="${f.id}">Retirer ce cours</button>`, "Options du cours");
    return `<div role="tab" tabindex="0" class="course-tab${open ? " active" : ""}" data-file-focus="${f.id}"
      aria-selected="${open}" aria-expanded="${open}" title="${escapeHtml(f.name)}"><span class="row-doc">${ICON_FILE}</span><span class="row-name">${escapeHtml(fileLabel(f))}</span>
      ${quizzes ? chip(quizzes, "quiz", "quiz") : ""}${cards ? chip(cards, "carte", "cartes") : ""}${options}
      <span class="row-chev" aria-hidden="true">›</span><span class="card-glare" aria-hidden="true"></span></div>`;
  }).join("") + `<label class="course-tab add" for="file-input" title="Ajouter un cours (ou glisse un fichier ici)" aria-label="Ajouter un cours">+</label>` : "";
  // Le cours ouvert se déplie juste sous sa ligne (accordéon), plutôt que tout en bas de la liste
  const body = $("#tree-body"), opened = $("#course-tabs .course-tab.active");
  if (opened) opened.after(body);
  else $("#course-tree").append(body);
  body.hidden = Boolean(focus) && !opened;
  const shown = focus ? [focus] : course.files;
  $("#source-names").innerHTML = shown.map((f) => `<span class="source-name">${ICON_FILE}<strong>${escapeHtml(fileLabel(f))}</strong>
      <button class="icon rename-file" type="button" data-rename-file="${f.id}" title="Renommer ce cours" aria-label="Renommer ce cours">${ICON_EDIT}</button></span>`).join("")
    || `<span class="muted">Aucun fichier</span>`;
  $("#file-list").innerHTML = course.files.length ? shown.map((f) => {
    return `
    <li class="file-item source-file">
      ${ICON_FILE}
      <div class="file-main">
        <small class="muted">${f.revisions > 1 ? `Version ${f.revisions}, mise` : "Mis"} à jour ${formatDate(f.updated_at)} · ${formatSize(f.size)}</small>
        ${f.definitions ? `<small class="muted"><button class="link-button inline" data-show-defs="${f.id}">${
          plural(f.definitions, "définition repérée", "définitions repérées")}</button></small>` : ""}
      </div>
      ${kebab(`<button type="button" role="menuitem" data-replace-file="${f.id}">Nouvelle version</button>
        <button type="button" role="menuitem" data-move-file="${f.id}">Déplacer vers une autre matière</button>
        <button type="button" role="menuitem" class="danger" data-remove-file="${f.id}">Retirer ce cours</button>`)}
    </li>`;
  }).join("") : `<li class="empty muted">Aucun fichier : dépose ton cours ci-dessous.</li>`;
}

// « ⋯ » : les options secondaires d'un élément, dans un petit menu (les boutons gardent leurs data-* habituels)
const KEBAB_ICON = '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="5" cy="12" r="1.9"/><circle cx="12" cy="12" r="1.9"/><circle cx="19" cy="12" r="1.9"/></svg>';
const kebab = (items, label = "Options") => `<div class="kebab"><button class="icon kebab-btn" type="button" aria-haspopup="menu"
  aria-expanded="false" title="${label}" aria-label="${label}">${KEBAB_ICON}</button><div class="kebab-menu" role="menu" hidden>${items}</div></div>`;
document.addEventListener("click", (e) => {
  const button = e.target.closest(".kebab-btn");
  document.querySelectorAll(".kebab-menu:not([hidden])").forEach((m) => {
    if (m.previousElementSibling !== button) { m.hidden = true; m.previousElementSibling.setAttribute("aria-expanded", "false"); }
  });
  if (!button) return;
  e.stopPropagation();
  const menu = button.nextElementSibling;
  menu.hidden = !menu.hidden;
  button.setAttribute("aria-expanded", String(!menu.hidden));
}, true);

// « Quiz 3 · Titre » ; un quiz renommé s'affiche exactement avec le nom choisi.
const quizLabel = (q, number = null) => (number && !q.custom_title ? `Quiz ${number} · ${q.title}` : q.title);

// Dans un cours, on gère ses quiz (aperçu des questions, renommer, supprimer) ; on les passe dans Réviser (`play`).
function quizItem(q, course, number = null, { play = false } = {}) {
  const label = quizLabel(q, number);
  // Pour réviser : juste le titre et le nombre de questions ; un clic, puis combien de questions faire
  if (play) {
    return `
    <li class="quiz-item play">
      <button class="quiz-open" data-pick-quiz="${q.id}" data-count="${q.count}" aria-expanded="false">
        <strong>${escapeHtml(label)}</strong>
        <small class="muted">${plural(q.count, "question", "questions")}${q.course_name ? ` · ${escapeHtml(q.course_name)}` : ""}</small>
      </button>
      <div class="quiz-count" hidden></div>
    </li>`;
  }
  const outdated = course && q.course_version < course.version;
  const best = q.best_score ? `Meilleur score ${q.best_score.score}/${q.best_score.total}` : "Pas encore fait";
  return `
    <li class="quiz-item">
      <button class="quiz-open" data-preview-quiz="${q.id}" aria-expanded="false">
        <strong>${escapeHtml(label)}</strong>
        <small class="muted">${q.count} questions · ${q.difficulty || "moyen"} · ${q.provider === "claude-app" ? "App Claude" : q.provider === "claude" ? "Claude" : "Local"} · ${formatDate(q.created_at)}</small>
        <small><span class="badge">${best}</span>${q.attempts > 1 ? ` <span class="muted">${q.attempts} essais</span>` : ""}
          ${outdated ? ` <span class="badge warn-badge" title="Le cours a été modifié depuis la création de ce quiz">cours mis à jour depuis</span>` : ""}</small>
      </button>
      ${kebab(`<button type="button" role="menuitem" data-rename-quiz="${q.id}" data-title="${escapeHtml(label)}">Renommer</button>
        <button type="button" role="menuitem" data-export-quiz="${q.id}">Exporter</button>
        <button type="button" role="menuitem" data-plan-quiz="${q.id}">Programmer…</button>
        <button type="button" role="menuitem" class="danger" data-delete-quiz="${q.id}">Supprimer</button>`, "Options du quiz")}
      <div class="quiz-preview" id="preview-${q.id}" hidden></div>
    </li>`;
}

// La barre épaisse (comme le volume de l'iPhone) : on la fait glisser n'importe où, une poignée au bout de l'orange.
// Clavier : flèches. `onChange(n)` à chaque changement.
function m1Bar(box, { min, max, value, onChange = () => {}, unit = ["question", "questions"] }) {
  box.classList.add("m1");
  box.setAttribute("role", "slider");
  box.tabIndex = 0;
  box.setAttribute("aria-valuemin", min);
  box.setAttribute("aria-valuemax", max);
  box.innerHTML = `<span class="m1-fill"><span class="m1-grip"></span></span><span class="m1-text"></span><span class="m1-of">sur ${max}</span>`;
  const set = (n) => {
    n = Math.max(min, Math.min(max, Math.round(n)));
    box.dataset.value = n;
    box.setAttribute("aria-valuenow", n);
    // le remplissage part de la gauche : au minimum, il reste assez large pour lire « 5 questions »
    const share = max === min ? 1 : (n - min) / (max - min);
    box.querySelector(".m1-fill").style.width = `calc(${(share * 100).toFixed(2)}% * .72 + 28%)`;
    box.querySelector(".m1-text").textContent = n === max ? `Toutes (${n})` : plural(n, ...unit);
    box.classList.toggle("full", share > .7);
    // Un « tic » discret, comme les crans d'un bouton (Arc, Zen) : seulement aux paliers (tous les 2 ou 3 nombres, de
    // 5 en 5 sur une longue barre) et aux deux bouts, pas à chaque nombre (sinon le trackpad bourdonne)
    const last = Number(box.dataset.last), step = max - min > 60 ? 5 : 2.5;
    if (box.dataset.ready && n !== last && (n === min || n === max || Math.floor(n / step) !== Math.floor(last / step))) haptic();
    box.dataset.last = n;
    onChange(n);
  };
  // Maj enfoncée : de 5 en 5 (sans dépasser les deux bouts)
  const fromX = (x, five = false) => {
    const r = box.getBoundingClientRect();
    const share = Math.max(0, Math.min(1, ((x - r.left) / r.width - .28) / .72));
    let n = min + share * (max - min);
    if (five) n = share >= 1 ? max : Math.max(min, Math.round(n / 5) * 5);
    set(n);
  };
  box.onpointerdown = (e) => {
    box.setPointerCapture(e.pointerId);
    box.classList.add("dragging");
    fromX(e.clientX, e.shiftKey);
    box.onpointermove = (ev) => fromX(ev.clientX, ev.shiftKey);
    box.onpointerup = () => { box.classList.remove("dragging"); box.onpointermove = null; };
  };
  box.onkeydown = (e) => {
    const step = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[e.key];
    if (!step) return;
    e.preventDefault();
    const now = Number(box.dataset.value);
    // Maj + flèche : au multiple de 5 suivant (ou précédent)
    set(e.shiftKey ? (step > 0 ? Math.floor(now / 5) * 5 + 5 : Math.ceil(now / 5) * 5 - 5) : now + step);
  };

  set(value);
  box.dataset.ready = "1";
  return () => Number(box.dataset.value);
}
// Un « tic » très léger du trackpad sur Mac (voir desktop.py), au plus un toutes les 45 ms
function haptic() {
  const now = Date.now();
  if (now - (haptic.last || 0) < 45) return;  // en glissant très vite : pas de bourdonnement
  haptic.last = now;
  window.pywebview?.api?.haptic?.().catch?.(() => {});
}

// Combien de questions ? De 5 au quiz entier (un petit quiz se lance directement, en entier)
const QUIZ_MIN = 5;
document.addEventListener("click", async (e) => {
  const pick = e.target.closest("[data-pick-quiz]");
  const go = e.target.closest("[data-count-go]");
  if (pick) {
    const total = Number(pick.dataset.count);
    const box = pick.parentElement.querySelector(".quiz-count");
    if (total <= QUIZ_MIN) return launchQuiz(pick.dataset.pickQuiz, total);
    const open = box.hidden;
    document.querySelectorAll(".quiz-count").forEach((b) => { b.hidden = true; b.previousElementSibling.setAttribute("aria-expanded", "false"); });
    if (!open) return;
    const start = Math.min(total, Math.max(QUIZ_MIN, state.quizSize || 10));
    box.innerHTML = `<div class="m1"></div>
      <button class="primary" type="button" data-count-go="${pick.dataset.pickQuiz}">Commencer →</button>`;
    m1Bar(box.querySelector(".m1"), { min: QUIZ_MIN, max: total, value: start });
    box.hidden = false;
    pick.setAttribute("aria-expanded", "true");
  }
  if (go) {
    launchQuiz(go.dataset.countGo, Number(go.parentElement.querySelector(".m1").dataset.value));
  }
});
async function launchQuiz(id, n) {
  try {
    const quiz = await api(`/api/quizzes/${id}`);
    const back = !$("#view-review-scope").hidden ? location.hash : null;
    startQuiz(quiz, drawQuestions(quiz, n), { back, drawn: n < quiz.questions.length });
  } catch (err) {
    notify(err.message);
  }
}

// ---------- Paquets : tous les quiz et flashcards d'un cours ou d'un semestre (.zip), à réimporter ----------
$("#course-export").addEventListener("click", () => {
  exportItem("course", state.course.id, "#course-status");
});
$("#pack-import-btn").addEventListener("click", () => {
  $("#new-course-dialog").close();
  $("#pack-input").value = "";
  $("#pack-input").click();
});
$("#pack-input").addEventListener("change", async () => {
  const file = $("#pack-input").files[0];
  if (!file) return;
  state.packInto = null;
  try {
    state.pack = await previewPack(file);
  } catch (err) {
    return setStatus("#courses-status", err.message, false);
  }
  showPackDialog();
});
async function previewPack(file) {
  const form = new FormData();
  form.append("file", file);
  return api("/api/pack/preview", { method: "POST", body: form });
}
// Où importer chaque cours du paquet. Depuis la page d'un cours (`into`) : le cours du paquet qui lui ressemble le plus
// va dans ce cours, les autres ne sont pas importés (on peut changer).
function showPackDialog(into = null) {
  const rows = state.pack.courses;
  const best = into ? Math.max(0, rows.findIndex((r) => r.match?.id === into.id)) : -1;
  const target = (row, i) => into ? (i === best ? into.id : "") : row.match?.id ?? "new";
  const options = (row, i) => [
    ...state.pack.existing.map((c) => `<option value="${c.id}" ${target(row, i) === c.id ? "selected" : ""}>${escapeHtml(c.name)}</option>`),
    `<option value="new" ${target(row, i) === "new" ? "selected" : ""}>Créer la matière « ${escapeHtml(row.name)} »</option>`,
    `<option value="" ${target(row, i) === "" ? "selected" : ""}>Ne pas importer</option>`].join("");
  $("#pack-rows").innerHTML = state.pack.courses.map((row, i) => `
    <li class="pack-row">
      <span class="pack-name"><strong>${escapeHtml(row.name)}</strong>
        <small class="muted">${[row.quizzes ? plural(row.quizzes, "quiz", "quiz") : "", row.cards ? plural(row.cards, "carte", "cartes") : ""].filter(Boolean).join(" · ")}${row.folder ? ` · ${escapeHtml(row.folder)}` : ""}</small></span>
      <span class="pack-arrow" aria-hidden="true">→</span>
      <select class="chip" data-pack-target="${i}" aria-label="Où importer ${escapeHtml(row.name)}">${options(row, i)}</select>
      ${into ? "" : row.match ? `<small class="pack-found">retrouvé</small>` : `<small class="pack-new">à rattacher</small>`}
    </li>`).join("");
  $("#pack-error").hidden = true;
  $("#pack-dialog").showModal();
}
const packSummary = (done) => {
  const parts = [done.questions ? plural(done.questions, "question", "questions") : "", done.cards ? plural(done.cards, "carte", "cartes") : ""].filter(Boolean);
  return parts.length ? `Importé : ${parts.join(" et ")}` : "";
};
// Gérer le cours → Importer quiz et flashcards : un paquet .zip (exporté de Pirouette) ou un quiz / des cartes en texte
$("#course-import").addEventListener("click", () => {
  $("#course-import-input").value = "";
  $("#course-import-input").click();
});
$("#course-import-input").addEventListener("change", async () => {
  const file = $("#course-import-input").files[0];
  if (!file) return;
  if (!/\.zip$/i.test(file.name)) {
    state.importFrom = null;
    return importTextFile(file);
  }
  const course = state.course;
  try {
    state.pack = await previewPack(file);
  } catch (err) {
    return setStatus("#course-status", err.message, false);
  }
  state.packInto = course.id;
  if (state.pack.courses.length > 1) return showPackDialog(course);  // plusieurs cours dans le paquet : on choisit
  try {
    const done = await api("/api/pack/import", jsonBody("POST", { token: state.pack.token, targets: [course.id] }));
    await afterCourseImport(done);
  } catch (err) {
    setStatus("#course-status", err.message, false);
  }
});
async function afterCourseImport(done) {
  state.deck = null;
  await refreshCourse();
  const text = packSummary(done);
  setStatus("#course-status", text ? `${text} dans ce cours.` : "Rien de nouveau : ces quiz et ces cartes étaient déjà là.", true);
}
$("#pack-rows").addEventListener("change", (e) => {
  const select = e.target.closest("[data-pack-target]");
  const badge = select?.parentElement.querySelector(".pack-found, .pack-new");
  if (badge) badge.remove();
});
$("#pack-cancel").addEventListener("click", () => $("#pack-dialog").close());
$("#pack-go").addEventListener("click", async () => {
  const targets = [...document.querySelectorAll("[data-pack-target]")].map((s) => s.value);
  $("#pack-go").disabled = true;
  try {
    const done = await api("/api/pack/import", jsonBody("POST", { token: state.pack.token, targets }));
    $("#pack-dialog").close();
    if (state.packInto && state.course?.id === state.packInto) return afterCourseImport(done);  // depuis la page du cours
    const text = packSummary(done);
    setStatus("#courses-status", text
      ? `${text} dans ${plural(done.courses, "matière", "matières")}${done.created ? ` (dont ${plural(done.created, "nouvelle matière", "nouvelles matières")})` : ""}.`
      : "Rien de nouveau : ces quiz et ces cartes étaient déjà là.", true);
    loadCourses();
  } catch (err) {
    $("#pack-error").textContent = err.message;
    $("#pack-error").hidden = false;
  } finally {
    $("#pack-go").disabled = false;
  }
});

// ---------- S'échanger quiz et flashcards : fichier texte à envoyer (Messages, mail…), à importer ailleurs ----------
async function exportItem(kind, id, statusSelector) {
  try {
    if (state.desktop) {
      const { name } = await api(`/api/export/${kind}/${id}`, { method: "POST" });
      setStatus(statusSelector, kind === "course" || kind === "folder"
        ? `Enregistré dans Téléchargements : « ${name} ». Pour le réimporter (sur ce Mac ou un autre) : Mes matières → + Ajouter un cours → Importer.`
        : `Enregistré dans Téléchargements : « ${name} ». Envoie-le (Messages, mail…) : il s'importe dans Pirouette${kind === "cards" ? ", Anki ou Quizlet" : ""}.`, true);
    } else {
      location.href = `/api/export/${kind}/${id}`;
    }
  } catch (err) {
    setStatus(statusSelector, err.message, false);
  }
}
document.addEventListener("click", (e) => {
  const button = e.target.closest("[data-export-quiz]");
  if (button) exportItem("quiz", button.dataset.exportQuiz, "#quiz-status");
  const importer = e.target.closest("[data-import]");
  if (importer) {
    state.importFrom = importer.closest("#panel-cartes") ? "cartes" : "quiz";
    $("#import-input").click();
  }
});
$("#cards-export").addEventListener("click", () => exportItem("cards", state.course.id, "#cards-status"));
$("#import-input").addEventListener("change", async (e) => {
  const file = e.target.files[0];
  e.target.value = "";
  if (file) importTextFile(file);
});
// Un quiz ou des flashcards en texte (.txt exporté de Pirouette, Anki, Quizlet…) : Pirouette reconnaît lequel des deux
async function importTextFile(file) {
  const onCards = state.importFrom === "cartes";
  const status = onCards ? "#cards-status" : "#quiz-status";
  const form = new FormData();
  form.append("file", file);
  try {
    // Depuis l'onglet Cartes (pas de cours ouvert dans Mes cours) : le cours de l'onglet
    const inCards = !state.course && state.reviewScope?.single;
    const r = await api(`/api/courses/${inCards ? state.reviewScope.params.course : state.course.id}/import`, { method: "POST", body: form });
    const skipped = r.skipped ? ` (${r.skipped} ignorée${r.skipped > 1 ? "s" : ""} : illisible${r.skipped > 1 ? "s" : ""} ou déjà là)` : "";
    state.deck = null;
    if (inCards) {
      await route();
      return notify(r.kind === "cards" ? `${plural(r.added, "carte ajoutée", "cartes ajoutées")}${skipped}.`
        : `Quiz « ${r.title} » importé : ${plural(r.added, "question", "questions")}${skipped}.`);
    }
    await refreshCourse();
    $(r.kind === "cards" ? "#panel-cartes" : "#panel-quiz").open = true;  // des cartes importées depuis « Quiz » : on les montre
    setStatus(r.kind === "cards" ? "#cards-status" : "#quiz-status", r.kind === "cards"
      ? `${plural(r.added, "carte ajoutée", "cartes ajoutées")}${skipped}.`
      : r.merged ? `${plural(r.added, "question ajoutée", "questions ajoutées")} au quiz « ${r.title} » (même chapitre)${skipped}.`
        : `Quiz « ${r.title} » importé : ${plural(r.added, "question", "questions")}${skipped}.`, true);
  } catch (err) {
    setStatus(status, err.message, false);
  }
}

// Aperçu d'un quiz dans le cours : ses questions et leurs réponses, sans le passer.
document.addEventListener("click", async (e) => {
  const button = e.target.closest("[data-preview-quiz]");
  if (!button) return;
  const box = $(`#preview-${button.dataset.previewQuiz}`);
  const open = box.hidden;
  button.setAttribute("aria-expanded", String(open));
  box.hidden = !open;
  if (!open || box.dataset.loaded) return;
  const quiz = await api(`/api/quizzes/${button.dataset.previewQuiz}`).catch(() => null);
  if (!quiz) return;
  box.dataset.loaded = "1";
  box.innerHTML = `<ol>${quiz.questions.map((q) => `<li><span>${escapeHtml(plainMd(q.question))}</span>
      <small class="muted">${escapeHtml(plainMd(String(q.answer)))}</small></li>`).join("")}</ol>
    ${quiz.course_id ? `<p class="muted small-text">Pour passer ce quiz : <a href="#/reviser/cours/${quiz.course_id}">Réviser ce cours →</a></p>` : ""}`;
});

document.addEventListener("click", async (e) => {
  const target = e.target.closest("[data-open-quiz], [data-rename-quiz], [data-delete-quiz], [data-remove-file], [data-create], [data-file-create]");
  if (!target) return;
  const { openQuiz, renameQuiz, deleteQuiz, removeFile, create, fileCreate, file } = target.dataset;
  try {
    if (openQuiz) {
      const back = !$("#view-review-scope").hidden ? location.hash : null;
      const quiz = await api(`/api/quizzes/${openQuiz}`);
      // « Quiz entier » : toutes les questions, mélangées ; sinon un tirage (10 par défaut) pour les grands quiz
      startQuiz(quiz, target.dataset.full ? shuffle(quiz.questions) : undefined, { back });
    }
    if (renameQuiz) {
      const title = await askText("Nouveau nom du quiz", target.dataset.title);
      if (title) {
        await api(`/api/quizzes/${renameQuiz}`, jsonBody("PATCH", { title }));
        state.course && !$("#view-course").hidden ? refreshCourse() : loadCourses();
      }
    }
    if (deleteQuiz && await askConfirm("Supprimer ce quiz ?")) {
      await api(`/api/quizzes/${deleteQuiz}`, { method: "DELETE" });
      state.course && !$("#view-course").hidden ? refreshCourse() : loadCourses();
    }
    if (removeFile) {
      // Retirer un cours : on propose aussi de supprimer ses quiz et ses flashcards (sinon ils restent dans la matière)
      const f = state.course.files.find((x) => x.id === removeFile);
      const name = f ? fileLabel(f) : "ce cours";
      const has = await api(`/api/courses/${state.course.id}/files/${removeFile}/items`).catch(() => ({ quizzes: 0, cards: 0 }));
      const what = [has.quizzes ? plural(has.quizzes, "quiz", "quiz") : "", has.cards ? plural(has.cards, "flashcard", "flashcards") : ""].filter(Boolean).join(" et ");
      if (!await askConfirm(`Retirer « ${name} » ? Son fichier quitte la matière.`, { ok: "Retirer", danger: true })) return;
      const withItems = what ? await askConfirm(`Supprimer aussi ses ${what} ? Sinon, ils restent dans la matière.`,
        { ok: "Supprimer aussi", cancel: "Les garder", danger: true }) : false;
      await api(`/api/courses/${state.course.id}/files/${removeFile}${withItems ? "?items=1" : ""}`, { method: "DELETE" });
      refreshCourse();
    }
    if (create === "cartes") return openCardsMenu(target);
    if (create) {
      if (!state.course.files.length) return go(courseHash("fichiers"));
      const focus = focusFile();
      if (focus) {  // plusieurs cours dans la matière : sur le cours affiché seulement
        const excluded = excludedSet();
        excluded.clear();
        chapterUnits().filter((u) => u.file !== focus.id).forEach((u) => excluded.add(u.key));
        state.keepSelection = true;
      }
      go(courseHash(`nouveau/${create}`));
    }
    if (fileCreate) {
      // Quiz ou flashcards sur ce fichier seulement : tout le reste est décoché.
      const excluded = excludedSet();
      excluded.clear();
      chapterUnits().filter((u) => u.file !== file).forEach((u) => excluded.add(u.key));
      state.keepSelection = true;
      go(courseHash(`nouveau/${fileCreate}`));
    }
  } catch (err) {
    notify(err.message);
  }
});

$("#rename-course").addEventListener("click", async () => {
  const name = await askText("Nouveau nom de la matière", state.course.name);
  if (!name) return;
  await api(`/api/courses/${state.course.id}`, jsonBody("PATCH", { name }));
  refreshCourse();
});

// Repartir de zéro (après avoir beaucoup créé, modifié, supprimé des quiz) : le contenu reste, le suivi repart à zéro.
$("#reset-stats").addEventListener("click", async () => {
  if (!await askConfirm(`Réinitialiser les statistiques de « ${state.course.name} » ?\n\nLes scores des quiz, les réussites et erreurs par question, `
    + "la progression des flashcards (elles redeviennent nouvelles), l'historique des révisions et les notes des partiels "
    + "de cette matière sont remis à zéro. Les quiz, les cartes et les fichiers sont gardés.")) return;
  const { quizzes, cards } = await api(`/api/courses/${state.course.id}/reset-stats`, { method: "POST" });
  state.deck = null;
  await refreshCourse();
  notify(`C'est fait : ${plural(quizzes, "quiz", "quiz")} et ${plural(cards, "carte", "cartes")} repartent de zéro.`);
});

$("#delete-course").addEventListener("click", async () => {
  if (!await askConfirm(`Supprimer la matière « ${state.course.name} », ses cours, ses quiz et ses flashcards ?`)) return;
  await api(`/api/courses/${state.course.id}`, { method: "DELETE" });
  location.hash = "#/cours";
});

// ---------- Dépôt des fichiers ----------
dropTarget($("#dropzone"), uploadFiles);
dropTarget($("#start-drop"), uploadFiles);
$("#file-input").addEventListener("change", (e) => { uploadFiles(e.target.files); e.target.value = ""; });
// Glisser un fichier sur « + Ajouter un cours »
["dragenter", "dragover"].forEach((ev) => $("#course-tabs").addEventListener(ev, (e) => {
  const add = e.target.closest(".course-tab.add");
  if (add) { e.preventDefault(); add.classList.add("over"); }
}));
["dragleave", "drop"].forEach((ev) => $("#course-tabs").addEventListener(ev, (e) => {
  const add = e.target.closest(".course-tab.add");
  if (!add) return;
  e.preventDefault();
  add.classList.remove("over");
  if (ev === "drop") uploadFiles(e.dataTransfer.files);
}));

// Envoi des fichiers avec le pourcentage envoyé ; la réponse est du JSON
function postFiles(url, form, onProgress) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", url);
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress({ phase: "send", loaded: e.loaded, total: e.total });
    xhr.upload.onload = () => onProgress({ phase: "wait" });
    xhr.onerror = () => reject(new Error("L'envoi du fichier a échoué."));
    xhr.onload = () => {
      let body = {};
      try { body = JSON.parse(xhr.responseText); } catch { /* réponse vide */ }
      if (xhr.status >= 400) return reject(new Error(body.detail || `Erreur ${xhr.status}`));
      resolve(body);
    };
    xhr.send(form);
  });
}

// Barre de chargement de l'import : texte au-dessus, barre pleine largeur (indéterminée tant qu'on ne sait pas), et
// les boutons Pause / Reprendre / Relancer / Annuler selon l'état de l'import
function uploadProgress(status, names) {
  const many = names.length > 1;
  const mb = (n) => `${(n / 1048576).toFixed(n < 10485760 ? 1 : 0).replace(".", ",")} Mo`;
  status.className = "status upload-progress";
  status.innerHTML = `<span class="up-row"><span class="up-label"></span><span class="up-actions"></span></span><span class="up-track"><span class="up-fill"></span></span>`;
  const label = status.querySelector(".up-label"), fill = status.querySelector(".up-fill"), track = status.querySelector(".up-track");
  const actions = status.querySelector(".up-actions");
  const show = (text, ratio, buttons = []) => {
    label.textContent = text;
    track.classList.toggle("busy", ratio == null);
    track.classList.toggle("paused", buttons.some((b) => b[0] === "resume"));
    if (ratio != null) fill.style.width = `${Math.round(ratio * 100)}%`;
    const html = buttons.map(([act, text]) => `<button class="link-button" type="button" data-import="${act}">${text}</button>`).join("");
    if (actions.innerHTML !== html) actions.innerHTML = html;
  };
  show(many ? `Envoi de ${names.length} fichiers…` : `Envoi de ${names[0]}…`, null);
  return (p) => {
    if (p.phase === "send") return show(`Envoi… ${mb(p.loaded)} sur ${mb(p.total)}`, 0.15 * p.loaded / p.total);  // 15 % pour l'envoi
    if (p.phase === "wait") return show("Ouverture du document…", 0.15);
    // Un import en cours (tâche de fond) : où il en est
    const ratio = p.pages ? 0.15 + 0.85 * (p.index + p.page / p.pages) / (p.count || 1) : 0.15;
    const what = p.kind === "ocr" ? "Scan : reconnaissance du texte" : "Lecture";
    const where = p.pages ? `${many ? ` de ${p.file} (${p.index + 1}/${p.count})` : ""} : page ${p.page} sur ${p.pages}` : "…";
    if (p.status === "paused") return show(`En pause${p.pages ? ` : page ${p.page} sur ${p.pages}` : ""}`, ratio, [["resume", "Reprendre"], ["cancel", "Annuler"]]);
    if (p.status === "error") return show(p.message || "La lecture s'est arrêtée.", ratio, [["resume", "Réessayer"], ["cancel", "Annuler"]]);
    if (p.stalled) return show(`${what} : ça ne bouge plus (mise en veille ?)`, ratio, [["resume", "Relancer"], ["cancel", "Annuler"]]);
    return show(`${what}${where}`, ratio, [["pause", "Pause"]]);
  };
}

// L'import en tâche de fond qu'on suit (un à la fois) : on demande où il en est, régulièrement, tant qu'il n'est pas
// fini. Il continue même si on quitte la page ; en y revenant, on le retrouve.
const importWatch = { id: null, timer: 0 };
function followImport(job) {
  const status = $("#upload-status");
  status.hidden = false;
  state.uploading = job.course_id;
  $("#start-drop").hidden = true;
  const render = uploadProgress(status, job.names || [job.file || "ton cours"]);
  clearInterval(importWatch.timer);
  importWatch.id = job.id;
  const tick = async (current) => {
    if (importWatch.id !== job.id) return;
    const now = current || await api(`/api/imports/${job.id}`).catch((err) => ({ status: "gone", message: err.message }));
    if (state.course?.id !== job.course_id) return;  // on regarde une autre matière : on reprendra en revenant
    if (now.status === "done") {
      clearInterval(importWatch.timer);
      importWatch.id = null;
      return finishImport(now.result, status);
    }
    if (now.status === "gone") {
      clearInterval(importWatch.timer);
      importWatch.id = null;
      state.uploading = null;
      status.textContent = now.message;
      status.className = "status ko";
      return;
    }
    render(now);
  };
  status.onclick = async (e) => {
    const act = e.target.closest("[data-import]")?.dataset.import;
    if (!act) return;
    if (act === "cancel") {
      await api(`/api/imports/${job.id}`, { method: "DELETE" }).catch(() => {});
      clearInterval(importWatch.timer);
      importWatch.id = null;
      state.uploading = null;
      status.hidden = true;
      $("#start-drop").hidden = state.course.files.length > 0;
      return;
    }
    tick(await api(`/api/imports/${job.id}/${act}`, { method: "POST" }).catch((err) => ({ status: "error", message: err.message })));
  };
  tick(job);
  importWatch.timer = setInterval(() => tick(), 800);
}
// En arrivant sur une matière : un import pas fini (en cours, en pause, figé par une mise en veille) réapparaît
async function resumeImportView(courseId) {
  const { job } = await api(`/api/courses/${courseId}/imports/active`).catch(() => ({}));
  if (!job || state.course?.id !== courseId) return;
  if (importWatch.id === job.id && !$("#upload-status").hidden) return;  // déjà suivi et affiché
  followImport(job);
}

// ---------- Dossier suivi d'une matière ----------
// Les nouveaux cours trouvés dans le dossier suivi (dossier, OneDrive, section OneNote) : une liste à cocher, tout
// coché d'avance ; « Ajouter » les importe ensemble (une seule tâche de fond). Un cours au même nom qu'un cours déjà là
// dans un autre format (la page OneNote « Neuro C1 » pour « Neuro C1.pdf ») le remplace : quiz, flashcards et
// révisions sont gardés. « Ignorer » : plus jamais proposé. Les cours modifiés se mettent à jour tout seuls.
function renderWatchNew(courseId, names, matches) {
  (state.watchNew ||= {})[courseId] = names;
  if (matches) (state.watchMatch ||= {})[courseId] = matches;
  const match = state.watchMatch?.[courseId] || {};
  const box = $("#watch-new");
  box.hidden = !names.length || state.course?.id !== courseId;
  if (box.hidden) return;
  const course = state.course;
  const folder = course.cloud?.name || (course.watch?.path || "").split(/[\\/]/).filter(Boolean).pop() || "ton dossier";
  const label = (n) => n.replace(/\.md$/i, "");
  box.innerHTML = `<div class="watch-head"><b>${plural(names.length, "nouveau cours", "nouveaux cours")} dans « ${escapeHtml(folder)} »</b>
      ${names.length > 1 ? `<button class="link-button" type="button" data-watch-toggle>Tout décocher</button>` : ""}</div>
    <ul>${names.map((n) => `<li><label class="watch-pick"><input type="checkbox" data-watch-name="${escapeHtml(n)}" checked>
        <span>${escapeHtml(label(n))}${match[n] ? `<small class="watch-replace"><input type="checkbox" data-watch-replace="${escapeHtml(n)}" checked>
          remplace ton cours « ${escapeHtml(match[n].label)} »${match[n].kind ? ` (${escapeHtml(match[n].kind)})` : ""} : ses quiz, flashcards et révisions sont gardés</small>` : ""}</span></label>
      <button class="link-button small-text" type="button" data-watch-ignore="${escapeHtml(n)}">Ignorer</button></li>`).join("")}</ul>
    <div class="watch-actions"><button class="primary" type="button" data-watch-add></button></div>`;
  const picked = () => [...box.querySelectorAll("[data-watch-name]:checked")].map((x) => x.dataset.watchName);
  const sync = () => {
    const n = picked().length;
    box.querySelector("[data-watch-add]").textContent = n ? `Ajouter ${n > 1 ? `ces ${n} cours` : "ce cours"}` : "Coche les cours à ajouter";
    box.querySelector("[data-watch-add]").disabled = !n;
    const toggle = box.querySelector("[data-watch-toggle]");
    if (toggle) toggle.textContent = n === names.length ? "Tout décocher" : "Tout cocher";
  };
  sync();
  box.onchange = sync;
  box.onclick = async (e) => {
    if (e.target.closest("[data-watch-replace]")) return;
    const ignore = e.target.closest("[data-watch-ignore]")?.dataset.watchIgnore;
    if (e.target.closest("[data-watch-toggle]")) {
      const all = picked().length !== names.length;
      box.querySelectorAll("[data-watch-name]").forEach((x) => { x.checked = all; });
      return sync();
    }
    if (ignore) {
      await api(`/api/courses/${courseId}/watch/ignore`, jsonBody("POST", { names: [ignore] })).catch(() => {});
      return renderWatchNew(courseId, names.filter((n) => n !== ignore));
    }
    const add = e.target.closest("[data-watch-add]");
    if (!add) return;
    const chosen = picked();
    if (!chosen.length) return;
    const replace = Object.fromEntries([...box.querySelectorAll("[data-watch-replace]:checked")]
      .map((x) => x.dataset.watchReplace).filter((n) => chosen.includes(n) && match[n]).map((n) => [n, match[n].id]));
    add.disabled = true;
    add.textContent = "Lecture des cours…";
    try {
      const { job } = await api(`/api/courses/${courseId}/watch/add`, jsonBody("POST", { names: chosen, replace }));
      renderWatchNew(courseId, names.filter((n) => !chosen.includes(n)));
      followImport(job);
    } catch (err) { notify(err.message); sync(); }
  };
}
// Un dossier (ou une section OneNote) qu'on vient de choisir : la liste des cours trouvés, à cocher, est sur la page
// des cours de la matière. Choisi depuis les Réglages de la matière, on y va (avant : « 3 cours trouvés », OK, et
// rien en dessous, la liste restait sur une page qu'on ne voyait pas).
function showWatchFound(courseId, found) {
  (state.watchScan ||= {})[courseId] = Date.now();
  (state.watchNew ||= {})[courseId] = found.new;
  (state.watchMatch ||= {})[courseId] = found.matches || {};
  if (found.job) followImport(found.job);
  if (found.new.length && location.hash !== `#/cours/${courseId}`) location.hash = `#/cours/${courseId}`;
  else renderWatchNew(courseId, found.new, found.matches);
  setTimeout(() => { if (!$("#watch-new").hidden) $("#watch-new").scrollIntoView({ behavior: "smooth", block: "center" }); }, 500);
  notify(found.new.length ? `${plural(found.new.length, "cours trouvé", "cours trouvés")} : coche ceux à ajouter`
    : "C'est suivi : les cours modifiés se mettront à jour tout seuls.");
}
async function scanWatch(courseId) {
  const found = await api(`/api/courses/${courseId}/watch/scan`, { method: "POST" }).catch(() => null);
  if (!found || state.course?.id !== courseId) return;
  if (found.job) followImport(found.job);
  renderWatchNew(courseId, found.new, found.matches);
}
function renderWatchRow(course) {
  const watch = course.watch, cloud = course.cloud;
  const desktop = Boolean(window.pywebview?.api?.pick_folder);
  $("#watch-row").hidden = !desktop && !watch && !cloud && !state.msAvailable;
  $("#watch-path").textContent = cloud ? `${cloud.kind === "onenote" ? "OneNote" : "OneDrive"} : ${cloud.name}`
    : watch ? watch.path.replace(/^\/Users\/[^/]+/, "~") : "Aucun";
  $("#watch-path").title = watch?.path || "";
  $("#watch-pick").textContent = watch ? "Changer…" : "Choisir…";
  $("#watch-pick").hidden = !desktop;
  $("#watch-stop").hidden = !watch && !cloud;
  $("#watch-refresh").hidden = !watch && !cloud;
  // « Se connecter avec Microsoft » : seulement si cette version de Pirouette est inscrite chez Microsoft
  api("/api/microsoft").then((ms) => {
    state.msAvailable = ms.available;
    $("#cloud-pick").hidden = !ms.available;
    if (ms.available) $("#watch-row").hidden = false;
    // Matière encore vide : on propose aussi OneDrive / OneNote à côté du grand cadre d'import
    $("#start-cloud").hidden = !ms.available || $("#start-drop").hidden || Boolean(cloud);
  }).catch(() => {});
}

// ---------- OneDrive / OneNote : choisir un dossier ou une section à suivre (voir microsoft.py) ----------
async function openCloudPicker() {
  document.querySelector(".cloud-picker")?.remove();
  const box = document.createElement("div");
  box.className = "cloud-picker";
  box.innerHTML = `<div class="cloud-card" role="dialog" aria-label="OneDrive et OneNote"><button class="cloud-close" type="button" aria-label="Fermer">×</button><div class="cloud-body"></div></div>`;
  document.body.append(box);
  const body = box.querySelector(".cloud-body");
  const close = () => { clearInterval(box.poll); box.remove(); };
  box.querySelector(".cloud-close").addEventListener("click", close);
  box.addEventListener("click", (e) => { if (e.target === box) close(); });
  const follow = async (kind, id, name) => {
    body.innerHTML = `<p class="muted">Lecture de « ${escapeHtml(name)} »…</p>`;
    try {
      const found = await api(`/api/courses/${state.course.id}/cloud`, jsonBody("PUT", { kind, id, name }));
      state.course.cloud = { kind, name };
      delete state.course.watch;
      close();
      renderWatchRow(state.course);
      showWatchFound(state.course.id, found);
    } catch (err) { body.innerHTML = `<p class="cloud-error">${escapeHtml(err.message)}</p>`; }
  };
  const drive = async (id = "") => {
    body.innerHTML = `<p class="muted">Ouverture de ton OneDrive…</p>`;
    try {
      const d = await api(`/api/microsoft/drive${id ? `?id=${encodeURIComponent(id)}` : ""}`);
      body.innerHTML = `${tabs("drive")}<div class="cloud-path">${d.parent !== null && id ? `<button class="link-button" type="button" data-up="${escapeHtml(d.parent || "")}">← Retour</button>` : ""}<b>${escapeHtml(d.name)}</b></div>
        <div class="cloud-list">${d.items.map((i) => i.folder ? `<button type="button" class="cloud-item folder" data-open="${escapeHtml(i.id)}">📁 ${escapeHtml(i.name)}</button>`
          : `<div class="cloud-item file">${escapeHtml(i.name)}</div>`).join("") || `<p class="muted">Ce dossier est vide.</p>`}</div>
        ${id ? `<button class="primary" type="button" data-follow>Suivre ce dossier</button>` : `<p class="muted small-text">Ouvre le dossier où sont les cours de cette matière.</p>`}`;
      body.querySelectorAll("[data-open]").forEach((b) => b.addEventListener("click", () => drive(b.dataset.open)));
      body.querySelector("[data-up]")?.addEventListener("click", (e) => drive(e.target.dataset.up === d.parent && d.parent ? d.parent : ""));
      body.querySelector("[data-follow]")?.addEventListener("click", () => follow("drive", d.id, d.name));
      bindTabs();
    } catch (err) {
      body.innerHTML = `${tabs("drive")}<p class="cloud-error">${escapeHtml(err.message)}</p><button class="primary small" type="button" data-retry>Réessayer</button>`;
      bindTabs();
      body.querySelector("[data-retry]").addEventListener("click", () => drive(id));
    }
  };
  const onenote = async () => {
    body.innerHTML = `<p class="muted">Ouverture de tes carnets OneNote…</p>`;
    try {
      const { notebooks } = await api("/api/microsoft/onenote");
      body.innerHTML = `${tabs("onenote")}<div class="cloud-list">${notebooks.map((nb) => `<p class="cloud-book">${escapeHtml(nb.name)}</p>${nb.sections.map((sec) =>
        `<button type="button" class="cloud-item folder" data-section="${escapeHtml(sec.id)}" data-name="${escapeHtml(sec.name)}">📒 ${escapeHtml(sec.name)}</button>`).join("")}`).join("")
        || `<p class="muted">Aucun carnet OneNote sur ce compte.</p>`}</div><p class="muted small-text">Choisis la section de cette matière : chaque page devient un cours.</p>`;
      body.querySelectorAll("[data-section]").forEach((b) => b.addEventListener("click", () => follow("onenote", b.dataset.section, b.dataset.name)));
      bindTabs();
    } catch (err) {
      body.innerHTML = `${tabs("onenote")}<p class="cloud-error">${escapeHtml(err.message)}</p><button class="primary small" type="button" data-retry>Réessayer</button>`;
      bindTabs();
      body.querySelector("[data-retry]").addEventListener("click", onenote);
    }
  };
  const tabs = (on) => `<div class="cloud-head"><div class="cloud-tabs"><button type="button" data-tab="drive" class="${on === "drive" ? "on" : ""}">OneDrive</button><button type="button" data-tab="onenote" class="${on === "onenote" ? "on" : ""}">OneNote</button></div>
    <button class="link-button small-text" type="button" data-logout>Se déconnecter</button></div>`;
  const bindTabs = () => {
    body.querySelectorAll("[data-tab]").forEach((b) => b.addEventListener("click", () => (b.dataset.tab === "drive" ? drive() : onenote())));
    body.querySelector("[data-logout]")?.addEventListener("click", async () => { await api("/api/microsoft/disconnect", { method: "POST" }).catch(() => {}); start(); });
  };
  const start = async () => {
    const ms = await api("/api/microsoft").catch(() => ({ available: false }));
    if (ms.connected) return drive();
    body.innerHTML = `<h3>OneDrive et OneNote</h3><p class="muted">Connecte ton compte Microsoft (celui de l'école) : Pirouette suivra un dossier OneDrive ou une section OneNote, comme un dossier de ton ordinateur. Pirouette ne fait que lire tes cours.</p>
      <button class="primary" type="button" data-login>Se connecter avec Microsoft</button>`;
    body.querySelector("[data-login]").addEventListener("click", async () => {
      try { await api("/api/microsoft/connect", { method: "POST" }); }
      catch (err) { body.innerHTML = `<p class="cloud-error">${escapeHtml(err.message)}</p>`; return; }
      body.innerHTML = `<p class="muted">Termine la connexion dans ton navigateur, puis reviens ici…</p>`;
      let tries = 0;
      clearInterval(box.poll);
      box.poll = setInterval(async () => {
        const now = await api("/api/microsoft").catch(() => ({}));
        if (now.connected) { clearInterval(box.poll); drive(); }
        else if (++tries > 120) { clearInterval(box.poll); start(); }
      }, 2000);
    });
  };
  start();
}
$("#cloud-pick").addEventListener("click", openCloudPicker);
$("#start-cloud").addEventListener("click", openCloudPicker);
$("#watch-refresh").addEventListener("click", async () => {
  const found = await api(`/api/courses/${state.course.id}/watch/scan`, { method: "POST" }).catch((err) => ({ error: err.message }));
  if (found.error) return notify(found.error);
  if (found.missing) return notify("Le dossier suivi est introuvable : a-t-il été déplacé ou renommé ? Choisis-le à nouveau.");
  if (found.job) followImport(found.job);
  renderWatchNew(state.course.id, found.new, found.matches);
  notify([found.updated.length ? `${plural(found.updated.length, "cours mis à jour", "cours mis à jour")}` : "",
    found.new.length ? `${plural(found.new.length, "nouveau cours", "nouveaux cours")} à ajouter (page Cours)` : "",
    found.cloud.length ? `${plural(found.cloud.length, "cours", "cours")} encore dans iCloud : ouvre-les une fois dans le Finder` : "",
    found.google?.length ? `${plural(found.google.length, "document Google Docs", "documents Google Docs")} : dans Google Docs, Fichier › Télécharger › Microsoft Word, et enregistre-le dans ce dossier` : ""]
    .filter(Boolean).join(" · ") || "Rien de nouveau dans le dossier.");
});
$("#watch-pick").addEventListener("click", async () => {
  const path = await window.pywebview?.api?.pick_folder?.();
  if (!path) return;
  try {
    const found = await api(`/api/courses/${state.course.id}/watch`, jsonBody("POST", { path }));
    state.course.watch = found.watch;
    delete state.course.cloud;
    renderWatchRow(state.course);
    showWatchFound(state.course.id, found);
  } catch (err) { notify(err.message); }
});
$("#watch-stop").addEventListener("click", async () => {
  if (!await askConfirm("Ne plus suivre ce dossier ? Les cours déjà ajoutés restent dans la matière.", { ok: "Ne plus suivre" })) return;
  await api(`/api/courses/${state.course.id}/${state.course.cloud ? "cloud" : "watch"}`, { method: "DELETE" }).catch(() => {});
  delete state.course.watch;
  delete state.course.cloud;
  renderWatchRow(state.course);
  renderWatchNew(state.course.id, []);
});
// À l'ouverture de Pirouette, puis toutes les heures : chaque dossier suivi (les cours modifiés se mettent à jour)
const scanAllWatched = () => api("/api/watch/scan-all", { method: "POST" }).catch(() => {});
setTimeout(scanAllWatched, 4000);
setInterval(scanAllWatched, 60 * 60 * 1000);

async function uploadFiles(fileList) {
  const files = [...fileList];  // copie : la liste du champ est vidée juste après l'appel
  if (!files.length) return;
  if (state.tab !== "fichiers") await openCourse(state.course.id, "fichiers");
  if (location.hash !== courseHash("fichiers")) history.replaceState(null, "", courseHash("fichiers"));
  const form = new FormData();
  for (const file of files) form.append("files", file);
  const status = $("#upload-status");
  status.hidden = false;
  // Matière vide : le grand cadre laisse la place à la barre
  state.uploading = state.course.id;
  $("#start-drop").hidden = true;
  const onProgress = uploadProgress(status, files.map((f) => f.name));
  try {
    // Les fichiers partent au serveur, qui les lit en tâche de fond (pause, reprise, mise en veille sans souci)
    followImport(await postFiles(`/api/courses/${state.course.id}/imports?similar=1`, form, onProgress));
  } catch (err) {
    state.uploading = null;
    $("#start-drop").hidden = state.course.files.length > 0;
    status.textContent = err.message;
    status.className = "status ko";
  }
}

// L'import est fini : fichiers semblables à trancher, puis la matière se réaffiche avec le nouveau cours
async function finishImport(result, status) {
  let { results, course, pending = [] } = result;
  try {
    state.uploading = null;
    // Un fichier nouveau qui ressemble à un cours de la matière (« CM1 v2.pdf » ≈ « CM1.pdf ») : on demande
    for (const p of pending) {
      status.textContent = `« ${p.name} » ressemble à « ${p.target.name} »…`;
      const replace = await askConfirm(`Une nouvelle version de « ${p.target.name} » ? `
        + `« ${p.name} » a ${Math.round(p.score * 100)} % de son texte en commun avec ce cours. En le remplaçant, tes quiz, `
        + `tes cartes et ta progression restent, et Pirouette repère ce qui a changé.`, { ok: "Remplacer", cancel: "Garder les deux", danger: false });
      const done = await api(`/api/courses/${state.course.id}/files/pending/${p.token}`, jsonBody("POST", { replace }));
      results = { ...results, ...done.results };
      course = done.course;
    }
    status.textContent = "Enregistrement…";
    status.className = "status";
    await refreshCourse();
    // Pas de « Fichier ajouté » / « Nouvelle version enregistrée » : le cours, et l'encart « Ton cours a changé »
    // pour une nouvelle version, le montrent déjà
    status.hidden = true;
    const names = Object.keys(results).map((n) => n.toLowerCase());
    const ids = course.files.filter((f) => names.includes(f.name.toLowerCase())).map((f) => f.id);
    if (ids.length) setFocusFile(ids[0]);  // le cours déposé s'affiche (ses chapitres, puis ses quiz et cartes)
    // Un nouveau fichier reste d'un seul bloc : l'encart « découper ? » le propose. Une nouvelle version d'un fichier
    // déjà découpé est redécoupée par l'IA (si elle est prête), puis Pirouette propose de tout préparer.
    const updated = course.files.filter((f) => results[f.name] === "updated" && f.chapters_by === "auto").map((f) => f.id);
    if (updated.length) {
      await detectChapters(updated, { quiet: true });
      state.offerPrepare = state.course.id;
    }
    await refreshCourse();
  } catch (err) {
    $("#start-drop").hidden = state.course.files.length > 0;
    status.textContent = err.message;
    status.className = "status ko";
  }
}

// ---------- Chapitres ----------
// Chaque fichier est découpé en chapitres (clé « <fichier>-<n> ») ; un fichier sans chapitre compte en entier
// (clé « <fichier> »). Le choix se fait sur la page de création d'un quiz ou de flashcards.
function chapterUnits(course = state.course) {
  return course.files.flatMap((f) => f.chapters?.length
    ? f.chapters.map((c, i) => ({ key: `${f.id}-${i}`, file: f.id, title: c.title }))
    : [{ key: f.id, file: f.id, title: f.name }]);
}

function excludedSet() {
  const id = state.course.id;
  return (state.excluded[id] ||= new Set());
}

const isChecked = (key) => !excludedSet().has(key);
const hasSelection = () => chapterUnits().some((u) => isChecked(u.key));

// Ce qu'on envoie au serveur : "" = tout le cours ; sinon les fichiers entiers et les chapitres cochés.
function selectionParam() {
  const units = chapterUnits();
  if (units.every((u) => isChecked(u.key))) return "";
  const keys = [];
  for (const f of state.course.files) {
    const own = units.filter((u) => u.file === f.id);
    if (own.every((u) => isChecked(u.key))) keys.push(f.id);
    else keys.push(...own.filter((u) => isChecked(u.key)).map((u) => u.key));
  }
  return keys.join(",");
}

// « Sur quoi ? » : une case par cours (fichier) de la matière ; ses parties suivent la case
function renderChapterPicker(course) {
  const known = new Set(chapterUnits(course).map((u) => u.key));
  for (const key of [...excludedSet()]) if (!known.has(key)) excludedSet().delete(key);  // fichier modifié
  $("#chapter-groups").innerHTML = course.files.map((f) => `<label class="file-pick">
      <input type="checkbox" data-chapter-file="${f.id}"> <span>${escapeHtml(fileLabel(f))}</span></label>`).join("");
  syncFileBoxes();
  renderScope();
}

// Case du fichier : cochée, décochée ou « à moitié » selon ses chapitres.
function syncFileBoxes() {
  for (const box of document.querySelectorAll("[data-chapter-file]")) {
    const own = chapterUnits().filter((u) => u.file === box.dataset.chapterFile);
    const checked = own.filter((u) => isChecked(u.key)).length;
    box.checked = checked === own.length;
    box.indeterminate = checked > 0 && checked < own.length;
  }
}

function renderScope() {
  const units = chapterUnits();
  const chosen = units.filter((u) => isChecked(u.key));
  for (const el of document.querySelectorAll("[data-scope]")) {
    el.classList.toggle("none", !chosen.length);
    el.innerHTML = chosen.length ? "" : "<strong>Rien de coché</strong> : coche au moins un cours.";
  }
  updateQuizMode();
}

// Un quiz par chapitre (le choix par défaut dès que plusieurs chapitres sont cochés) ou un seul quiz.
// Nombre de cartes : tout le chapitre (autant que nécessaire) ou un nombre précis
const coverCards = () => $("#cards-size-mode").value === "cover" && !$("#focus").value.trim();
$("#cards-size-mode").addEventListener("change", () => {
  $("#cards-count-field").hidden = $("#cards-size-mode").value === "cover";
  renderAppRequest();
});

// Taille du quiz : tout le chapitre (banque de questions, taille calculée par Pirouette) ou un nombre précis
const coverMode = () => $("#quiz-size-mode").value === "cover" && !$("#focus").value.trim();
$("#quiz-size-mode").addEventListener("change", () => {
  $("#num-questions-field").hidden = $("#quiz-size-mode").value === "cover";
  updateQuizMode();
  updateManualHint();
});

function perChapter() {
  return false;  // un quiz par cours quand plusieurs cours sont cochés (voir la demande pour Claude)
}
function updateQuizMode() {
  if (!state.course || state.createKind !== "quiz") return;

  $("#num-questions-label").textContent = "Nombre de questions";
}
$("#num-questions").addEventListener("input", updateQuizMode);

document.addEventListener("change", (e) => {
  const key = e.target.dataset?.chapter;
  const file = e.target.dataset?.chapterFile;
  if (!key && !file) return;
  const excluded = excludedSet();
  const keys = key ? [key] : chapterUnits().filter((u) => u.file === file).map((u) => u.key);
  for (const k of keys) e.target.checked ? excluded.delete(k) : excluded.add(k);
  if (file) document.querySelectorAll(`[data-chapter^="${file}-"]`).forEach((b) => { b.checked = e.target.checked; });
  syncFileBoxes();
  renderScope();
});

$("#chapters-all").addEventListener("click", () => { excludedSet().clear(); renderChapterPicker(state.course); });
$("#chapters-none").addEventListener("click", () => {
  chapterUnits().forEach((u) => excludedSet().add(u.key));
  renderChapterPicker(state.course);
});

document.addEventListener("click", (e) => {
  const id = e.target.closest("[data-detect-file]")?.dataset.detectFile;
  if (id) detectChapters([id]);
});

// L'IA choisie (moteur par défaut, ou le dernier utilisé) repère les chapitres, fichier par fichier.
// Un repérage de chapitres en cours (ou en attente) pour ce fichier
const chaptersRunning = (fileId) => jobsState.list.some((j) => j.kind === "chapters" && j.file_id === fileId
  && (j.status === "queued" || j.status === "running"));

async function detectChapters(fileIds, { quiet = false } = {}) {
  fileIds = fileIds.filter((id) => !chaptersRunning(id));
  if (!fileIds.length) return;
  // Le repérage des chapitres se fait toujours sur ce Mac (IA locale), même si l'app Claude est le moteur choisi
  // pour les quiz : elle ne peut pas le faire toute seule. L'état d'Ollama est relu à chaque fois (il a pu être
  // lancé depuis).
  const config = await api("/api/config").catch(() => null);
  if (config) state.config = config;
  const provider = selectedProvider() === "claude" && config?.claude?.available ? "claude" : "local";
  const status = $("#chapters-status");
  if (!config?.[provider]?.available) {
    if (quiet) return;  // pas d'IA prête : on garde le repérage automatique
    status.hidden = false;
    status.className = "status ko";
    status.innerHTML = localProblem(config) + " Le découpage automatique est gardé.";
    return;
  }
  // Le repérage se fait en arrière-plan : il apparaît dans le suivi en bas à gauche (visible partout, repliable)
  const courseId = state.course.id;
  try {
    for (const id of fileIds) {
      const form = new FormData();
      form.append("provider", provider);
      form.append("model", provider === "local" ? ($("#local-model")?.value || "") : "");
      await api(`/api/courses/${courseId}/files/${id}/chapters/job`, { method: "POST", body: form });
    }
    status.hidden = true;
    jobsState.open = true;
    await refreshJobs();
    if (state.course?.id === courseId) renderFiles(state.course);
  } catch (err) {
    status.hidden = false;
    status.className = "status ko";
    status.textContent = `Repérage par l'IA impossible (${err.message}). Le découpage automatique est gardé.`;
  }
}

// Ce qui manque à l'IA locale, dit simplement (Ollama fermé, ou ouvert mais sans modèle)
function localProblem(config) {
  if (config?.local?.enabled === false) {
    return "L'IA locale est désactivée (<a href=\"#/reglages\">Réglages → IA locale</a>) : passe par l'app Claude.";
  }
  if (!config?.local?.running) {
    return "Pirouette ne trouve pas Ollama sur ce Mac : ouvre l'app <b>Ollama</b> (l'icône en forme de lama dans la barre "
      + "des menus doit apparaître), puis réessaie (<a href=\"#/reglages\">Réglages → IA locale</a>).";
  }
  return "Ollama est ouvert, mais aucun modèle n'y est installé : <a href=\"#/reglages\">télécharge-en un dans Réglages → IA locale</a>.";
}

// « ⋯ » à côté de « + Nouveau quiz » / « + Ajouter des cartes » : tout supprimer d'un coup, pour le cours affiché
// (matière à plusieurs cours) ou pour toute la matière
document.addEventListener("click", async (e) => {
  const button = e.target.closest("[data-delete-all]");
  if (!button || !state.course) return;
  const quizzes = button.dataset.deleteAll === "quizzes";
  const focus = focusFile();
  const course = state.course;
  const n = quizzes ? (focus ? course.quizzes.filter((q) => ownerFile(q.scope, q.sources, course.files)?.id === focus.id).length : course.quizzes.length)
    : (focus ? (await api(`/api/courses/${course.id}/files/${focus.id}/items`).catch(() => ({ cards: 0 }))).cards : course.cards.total);
  if (!n) return notify(quizzes ? "Il n'y a pas de quiz ici." : "Il n'y a pas de flashcards ici.");
  const where = focus ? `du cours « ${fileLabel(focus)} »` : `de la matière « ${course.name} »`;
  const label = quizzes ? plural(n, "quiz", "quiz") : plural(n, "flashcard", "flashcards");
  if (!await askConfirm(`Supprimer ${n > 1 ? `les ${label}` : quizzes ? "le quiz" : "la flashcard"} ${where} ? Ton suivi de révision ${n > 1 ? "est perdu avec eux" : "est perdu aussi"}.`,
    { ok: "Tout supprimer", danger: true })) return;
  try {
    const gone = await api(`/api/courses/${course.id}/items/delete`, jsonBody("POST", { file: focus?.id || "", quizzes, cards: !quizzes }));
    state.deck = null;
    await refreshCourse();
    setStatus(quizzes ? "#quiz-status" : "#cards-status", quizzes ? `${plural(gone.quizzes, "quiz supprimé", "quiz supprimés")}.`
      : `${plural(gone.cards, "carte supprimée", "cartes supprimées")}.`, true);
  } catch (err) { notify(err.message); }
});

document.addEventListener("click", (e) => {
  const b = e.target.closest("[data-plan-quiz]");
  if (!b || !state.course) return;
  openPlanDialog({ course_id: state.course.id, kind: "quiz", quiz_id: b.dataset.planQuiz });
});
