// ---------- Dossiers de cours (un semestre, une UE…) ----------
// Dossiers repliés : une préférence de cet ordinateur (les dossiers archivés sont repliés par défaut).
function folderOpen(folder) {
  try {
    const saved = JSON.parse(localStorage.getItem("pirouette.folders") || "{}");
    if (folder.id in saved) return saved[folder.id];
  } catch {}
  return !folder.archived;
}
function rememberFolder(id, open) {
  try {
    const saved = JSON.parse(localStorage.getItem("pirouette.folders") || "{}");
    saved[id] = open;
    localStorage.setItem("pirouette.folders", JSON.stringify(saved));
  } catch {}
}

const FOLDER_ICON = `<svg class="folder-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" aria-hidden="true"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/></svg>`;

function folderHtml(folder, courses) {
  return `
    <details class="folder${folder.archived ? " is-archived" : ""}" data-folder="${folder.id}" ${folderOpen(folder) ? "open" : ""}>
      <summary class="folder-head drop-zone" data-drop-folder="${folder.id}">
        ${FOLDER_ICON}<strong>${escapeHtml(folder.name)}</strong>
        <small class="muted">${plural(courses.length, "matière", "matières")}${folder.exam_week && !folder.archived ? ` · ${examLabel(folder.exam_week)}` : ""}</small>
        ${courses.length > 1 && !folder.archived ? `<a class="button primary small folder-revise" href="#/reviser/dossier/${folder.id}">Réviser le semestre</a>` : ""}
        <span class="folder-actions">
          <button class="icon" type="button" data-folder-rename="${folder.id}" title="Le semestre : nom et matières" aria-label="Modifier le semestre">${ICON_EDIT}</button>
          <button class="icon" type="button" data-folder-exam="${folder.id}" title="Semaine des partiels" aria-label="Semaine des partiels">${ICON_CALENDAR}</button>
          ${folder.archived ? `<button class="ghost small" type="button" data-folder-archive="${folder.id}">Désarchiver</button>` : ""}
          <button class="icon" type="button" data-folder-delete="${folder.id}" title="Supprimer le semestre (les matières sont gardées)" aria-label="Supprimer le semestre">${ICON_TRASH}</button>
        </span>
      </summary>
      <div class="course-grid drop-zone" data-drop-folder="${folder.id}">
        ${courses.length ? courses.map(courseCard).join("")
          : `<p class="folder-empty muted small-text">Glisse une matière ici.</p>`}
      </div>
    </details>`;
}

function renderFolders(courses, folders) {
  state.folders = folders;
  state.allCourses = courses;
  const known = new Set(folders.map((f) => f.id));
  const inFolder = (f) => courses.filter((c) => c.folder_id === f.id);
  $("#course-list").innerHTML = courses.filter((c) => !known.has(c.folder_id)).map(courseCard).join("");
  $("#folder-list").innerHTML = folders.filter((f) => !f.archived).map((f) => folderHtml(f, inFolder(f))).join("");
  const archived = folders.filter((f) => f.archived);
  $("#archived").hidden = !archived.length;
  $("#archived-list").innerHTML = archived.map((f) => folderHtml(f, inFolder(f))).join("");
}

$("#view-courses").addEventListener("toggle", (e) => {
  if (e.target.matches?.("details[data-folder]")) rememberFolder(e.target.dataset.folder, e.target.open);
}, true);

$("#new-folder").addEventListener("click", async () => {
  const name = await askText("Nom du semestre", "", "ex. Semestre 1, L2 S3…");
  if (!name) return;
  await api("/api/folders", jsonBody("POST", { name }));
  loadCourses();
});

// Au survol, la tuile se soulève un peu avec un reflet qui suit la souris (comme les flashcards). Elle grandit sans
// bouger de place : la souris ne peut pas en sortir en la faisant bouger (pas de tremblement sur les bords).
$("#course-tabs").addEventListener("pointermove", (e) => {
  const row = e.target.closest(".course-tab");
  if (!row) return;
  const box = row.getBoundingClientRect();
  row.style.setProperty("--gx", `${((e.clientX - box.left) / box.width) * 100}%`);
  row.style.setProperty("--gy", `${((e.clientY - box.top) / box.height) * 100}%`);
});
$("#view-courses").addEventListener("pointermove", (e) => {
  // En-tête d'un semestre : le halo du semestre suit la souris
  const head = e.target.closest(".folder-head");
  if (head && e.pointerType !== "touch") {
    const folder = head.parentElement, box = folder.getBoundingClientRect();
    folder.style.setProperty("--gx", `${e.clientX - box.left}px`);
    folder.style.setProperty("--gy", `${e.clientY - box.top}px`);
  }
  const card = e.target.closest(".course-card");
  if (!card || e.pointerType === "touch") return;
  const box = card.getBoundingClientRect();
  card.style.setProperty("--gx", `${((e.clientX - box.left) / box.width) * 100}%`);
  card.style.setProperty("--gy", `${((e.clientY - box.top) / box.height) * 100}%`);
});

$("#view-courses").addEventListener("click", async (e) => {
  const button = e.target.closest("[data-folder-rename], [data-folder-archive], [data-folder-delete], [data-folder-exam], [data-folder-export]");
  if (!button) return;
  e.preventDefault();  // un bouton dans le titre du dossier ne le replie pas
  const { folderRename, folderArchive, folderDelete, folderExam, folderExport } = button.dataset;
  if (folderExport) return exportItem("folder", folderExport, "#courses-status");
  const folder = state.folders.find((f) => f.id === (folderRename || folderArchive || folderDelete || folderExam));
  if (folderExam) return openExamDialog({ folder });
  try {
    if (folderRename) return openFolderDialog(folder);
    if (folderArchive) {
      rememberFolder(folder.id, folder.archived);  // désarchivé : ouvert ; archivé : replié
      await api(`/api/folders/${folder.id}`, jsonBody("PATCH", { archived: !folder.archived }));
    }
    if (folderDelete) {
      if (!await askConfirm(`Supprimer le semestre « ${folder.name} » ? Ses matières sont gardées, hors semestre.`)) return;
      await api(`/api/folders/${folder.id}`, { method: "DELETE" });
    }
    loadCourses();
  } catch (err) {
    notify(err.message);
  }
});

// Glisser une matière : la ranger où l'on veut dans son semestre (les autres s'écartent pour lui faire place), ou la
// déposer dans un autre semestre (ou hors semestre). L'ordre choisi est gardé.
// Fait à la main (souris / doigt) : le glisser-déposer du navigateur ne marche pas dans la fenêtre de l'app Mac.
const drag = { card: null, ghost: null, grid: null, from: null, startX: 0, startY: 0, moved: false, pointer: null };
// La grille où ranger : celle d'un semestre (sa ligne de titre compte aussi), ou celle des matières hors semestre
function dropGrid(el) {
  const zone = el?.closest("[data-drop-folder]");
  if (!zone) return null;
  const grid = zone.matches(".course-grid") ? zone : zone.closest("details")?.querySelector(".course-grid");
  return grid?.querySelector("#course-list") || grid;
}
const gridOf = (container) => container?.closest(".course-grid") || container;
const gridFolder = (container) => gridOf(container)?.dataset.dropFolder || null;

$("#view-courses").addEventListener("pointerdown", (e) => {
  const card = e.target.closest("[data-course-card]");
  if (!card || e.button !== 0 || e.pointerType === "touch") return;
  Object.assign(drag, { card, grid: null, from: card.parentElement, startX: e.clientX, startY: e.clientY, moved: false, pointer: e.pointerId });
});

function startDrag() {
  drag.moved = true;
  const rect = drag.card.getBoundingClientRect();
  drag.ghost = drag.card.cloneNode(true);
  drag.ghost.removeAttribute("href");
  drag.ghost.classList.add("drag-ghost");
  drag.ghost.style.width = `${rect.width}px`;
  drag.ghost.style.height = `${rect.height}px`;
  drag.offsetX = drag.startX - rect.left;
  drag.offsetY = drag.startY - rect.top;
  document.body.appendChild(drag.ghost);
  drag.card.classList.add("drag-source");  // reste dans la grille : c'est la place réservée, qui bouge avec la souris
  document.body.classList.add("dragging-course");
  try { drag.card.setPointerCapture(drag.pointer); } catch {}  // le lâcher arrive toujours, même hors de la fenêtre
  window.getSelection()?.removeAllRanges();
}

// Les autres tuiles glissent doucement vers leur nouvelle place (au lieu de sauter)
function slideCards(grid, change) {
  const cards = [...grid.querySelectorAll("[data-course-card]:not(.drag-source)")];
  const before = new Map(cards.map((c) => [c, c.getBoundingClientRect()]));
  change();
  for (const c of cards) {
    const a = before.get(c), b = c.getBoundingClientRect();
    if (!a || (a.left === b.left && a.top === b.top)) continue;
    c.animate([{ transform: `translate(${a.left - b.left}px, ${a.top - b.top}px)` }, { transform: "none" }],
      { duration: 180, easing: "cubic-bezier(.2, .8, .2, 1)" });
  }
}

document.addEventListener("pointermove", (e) => {
  if (!drag.card) return;
  if (!drag.moved) {
    if (Math.hypot(e.clientX - drag.startX, e.clientY - drag.startY) < 6) return;
    startDrag();
  }
  e.preventDefault();
  drag.ghost.style.transform = `translate3d(${e.clientX - drag.offsetX}px, ${e.clientY - drag.offsetY}px, 0)`;
  const under = document.elementFromPoint(e.clientX, e.clientY);
  const grid = dropGrid(under);
  if (grid !== drag.grid) {
    drag.grid && gridOf(drag.grid).classList.remove("drop-over");
    grid && gridOf(grid).classList.add("drop-over");
    drag.grid = grid;
  }
  if (!grid) return;
  // La place : avant la tuile survolée (moitié gauche) ou après (moitié droite) ; sinon, au bout du semestre
  const over = under.closest("[data-course-card]");
  let before = null;
  if (over && over !== drag.card && grid.contains(over)) {
    const r = over.getBoundingClientRect();
    before = e.clientX < r.left + r.width / 2 ? over : over.nextElementSibling;
  } else if (over === drag.card) return;
  else if (drag.card.parentElement === grid) return;  // dans le vide de sa propre grille : on ne bouge pas
  if (before === drag.card || (drag.card.parentElement === grid && drag.card.nextElementSibling === before)) return;
  grid.querySelector(".folder-empty")?.remove();
  slideCards(grid, () => grid.insertBefore(drag.card, before));
});

async function endDrag() {
  const { card, ghost, grid, from, moved } = drag;
  drag.card = null;
  if (!card || !moved) return;
  ghost?.remove();
  card.classList.remove("drag-source");
  grid && gridOf(grid).classList.remove("drop-over");
  document.body.classList.remove("dragging-course");
  // Le lâcher ne doit pas ouvrir le cours (le clic qui suit tout de suite est ignoré).
  drag.justDropped = true;
  setTimeout(() => { drag.justDropped = false; }, 80);
  // Lâchée hors d'une grille : elle reste là où la place réservée l'a menée (ou à sa place de départ)
  const target = card.parentElement;
  if (!grid && target === from) return;
  const folderId = gridFolder(target);
  try {
    await api("/api/courses-order", jsonBody("PUT", {
      folder_id: folderId, courses: [...target.querySelectorAll("[data-course-card]")].map((c) => c.dataset.courseCard) }));
    if (folderId) rememberFolder(folderId, true);
  } catch (err) {
    notify(err.message);
  }
  loadCourses();
}
document.addEventListener("click", (e) => {
  if (drag.justDropped) { e.preventDefault(); e.stopPropagation(); }
}, true);
document.addEventListener("pointerup", endDrag);
document.addEventListener("pointercancel", endDrag);
window.addEventListener("blur", endDrag);  // la fenêtre perd la main en plein glisser : on lâche proprement
// Pas de glisser natif des liens (il prendrait le dessus sur le nôtre).
$("#view-courses").addEventListener("dragstart", (e) => { if (e.target.closest?.("[data-course-card]")) e.preventDefault(); });

// Un fichier glissé depuis le Finder sur la page des matières : la matière survolée s'éclaire et le prend ; lâché
// ailleurs, il ouvre « Ajouter un cours » (dans le semestre survolé). Rien ne tourne en fond : le navigateur ne
// prévient que pendant qu'on glisse. Le rangement des matières (à la souris, sans glisser-déposer) n'est pas touché.
const fileDrag = { depth: 0, card: null, springTimer: null, spring: null };
const draggingFiles = (e) => [...(e.dataTransfer?.types || [])].includes("Files");
function fileDragTarget(e) {
  const card = e.target.closest?.("[data-course-card]");
  if (card) return { card, label: `Ajouter à « ${card.querySelector("strong")?.textContent || "cette matière"} »` };
  const folder = e.target.closest?.("[data-drop-folder]");
  const name = folder?.closest("details")?.querySelector("summary > strong")?.textContent?.trim();
  return { card: null, folder: folder?.dataset.dropFolder || "",
           label: name ? `Nouvelle matière dans « ${name} »` : "Nouvelle matière avec ce cours" };
}
function showFileDrag(target) {
  const view = $("#view-courses");
  view.classList.add("file-drag");
  if (fileDrag.card !== target.card) {
    fileDrag.card?.classList.remove("file-over");
    target.card?.classList.add("file-over");
    fileDrag.card = target.card;
  }
  const pill = $("#file-drop-pill");
  pill.hidden = false;
  pill.classList.toggle("on-card", Boolean(target.card));
  pill.querySelector("span").textContent = target.label;
  if (target.card) pill.style.setProperty("--c", target.card.style.getPropertyValue("--c"));
}
function endFileDrag() {
  fileDrag.depth = 0;
  fileDrag.card?.classList.remove("file-over");
  fileDrag.card = null;
  clearTimeout(fileDrag.springTimer);
  fileDrag.spring = null;
  $("#view-courses").classList.remove("file-drag");
  $("#file-drop-pill").hidden = true;
}
$("#view-courses").addEventListener("dragenter", (e) => {
  if (!draggingFiles(e)) return;
  e.preventDefault();
  fileDrag.depth += 1;
});
$("#view-courses").addEventListener("dragover", (e) => {
  if (!draggingFiles(e)) return;
  e.preventDefault();
  e.dataTransfer.dropEffect = "copy";
  showFileDrag(fileDragTarget(e));
  // Semestre replié : il s'ouvre si l'on reste un instant au-dessus (comme les dossiers du Finder)
  const closed = e.target.closest?.("details:not([open])");
  if (closed !== fileDrag.spring) {
    clearTimeout(fileDrag.springTimer);
    fileDrag.spring = closed;
    if (closed) fileDrag.springTimer = setTimeout(() => { closed.open = true; }, 600);
  }
});
$("#view-courses").addEventListener("dragleave", (e) => {
  if (!draggingFiles(e)) return;
  fileDrag.depth = Math.max(0, fileDrag.depth - 1);
  if (!fileDrag.depth) endFileDrag();
});
$("#view-courses").addEventListener("drop", async (e) => {
  if (!draggingFiles(e)) return;
  e.preventDefault();
  e.stopPropagation();
  const target = fileDragTarget(e);
  const files = [...e.dataTransfer.files];  // copie : la liste n'existe plus après l'événement
  endFileDrag();
  if (!files.length) return;
  if (!target.card) {
    await openNewCourse({ folder: target.folder });
    return addNewCourseFiles(files);
  }
  const id = target.card.dataset.courseCard;
  history.pushState(null, "", `#/cours/${id}/fichiers`);
  document.querySelectorAll("[data-nav]").forEach((a) => a.classList.toggle("on", a.dataset.nav === "cours"));
  await openCourse(id, "fichiers");
  await uploadFiles(files);
});
window.addEventListener("dragend", endFileDrag);
window.addEventListener("drop", () => { if (fileDrag.depth) endFileDrag(); });

// Le crayon d'un semestre : son nom, et la liste de ses matières ; un clic sur une matière ouvre ses réglages
function openFolderDialog(folder) {
  const dialog = $("#folder-dialog");
  const courses = (state.allCourses || []).filter((c) => c.folder_id === folder.id);
  $("#folder-name-input").value = folder.name;
  $("#folder-subjects").innerHTML = courses.map((c) => `<li><button type="button" class="folder-subject" data-subject-settings="${c.id}" style="--c:${subjectColor(c.id)}">
      <span class="subject-dot" aria-hidden="true"></span><span class="fs-name">${escapeHtml(c.name)}</span>
      <span class="fs-go">${ICON_GEAR}Réglages<span aria-hidden="true">›</span></span></button></li>`).join("")
    || `<li class="muted small-text">Pas encore de matière : glisse-en une dans ce semestre.</li>`;
  state.folderEdit = folder;
  dialog.returnValue = "";
  dialog.showModal();
  $("#folder-name-input").select();
}
// Le nom, s'il a changé (avec « Enregistrer », ou avant d'aller dans une matière)
async function saveFolderName() {
  const folder = state.folderEdit, name = $("#folder-name-input").value.trim();
  if (!folder || !name || name === folder.name) return false;
  await api(`/api/folders/${folder.id}`, jsonBody("PATCH", { name }));
  return true;
}
$("#folder-dialog").addEventListener("close", async () => {
  if ($("#folder-dialog").returnValue !== "ok") return;
  try { if (await saveFolderName()) loadCourses(); } catch (err) { notify(err.message); }
});
$("#folder-cancel").addEventListener("click", () => $("#folder-dialog").close(""));
$("#folder-subjects").addEventListener("click", async (e) => {
  const b = e.target.closest("[data-subject-settings]");
  if (!b) return;
  try { await saveFolderName(); } catch (err) { notify(err.message); }
  $("#folder-dialog").close("");
  go(`#/cours/${b.dataset.subjectSettings}/reglages`);
});

// Petite question avec un champ texte (remplace prompt(), absent de certaines fenêtres d'app).
function askText(title, value = "", placeholder = "") {
  const dialog = $("#ask-dialog");
  $("#ask-title").textContent = title;
  $("#ask-input").value = value;
  $("#ask-input").placeholder = placeholder;
  dialog.returnValue = "";
  dialog.showModal();
  $("#ask-input").select();
  return new Promise((resolve) => {
    dialog.addEventListener("close", () => {
      const text = $("#ask-input").value.trim();
      resolve(dialog.returnValue === "ok" && text ? text : null);
    }, { once: true });
  });
}
$("#ask-cancel").addEventListener("click", () => $("#ask-dialog").close(""));

// Confirmation et petit message aux couleurs de l'app (remplacent confirm() et alert() du système).
// La première phrase sert de titre, la suite d'explication ; le bouton reprend le verbe de la question.
const CONFIRM_VERBS = ["Supprimer", "Effacer", "Retirer", "Réinitialiser", "Remplacer", "Recalculer", "Rendre", "Quitter"];
const DANGER_VERBS = ["Supprimer", "Effacer", "Retirer", "Réinitialiser"];
function showConfirm(message, { ok, cancel, danger, notice } = {}) {
  const dialog = $("#confirm-dialog");
  const text = String(message);
  const cut = text.search(/[?:!.](\s|$)/);
  const title = cut >= 0 && cut < text.length - 1 ? text.slice(0, cut + 1) : text;
  const rest = text.slice(title.length).trim();
  $("#confirm-title").textContent = title;
  $("#confirm-text").textContent = rest;
  $("#confirm-text").hidden = !rest;
  const leaving = /quitter/i.test(title) ? "Quitter" : null;
  const verb = CONFIRM_VERBS.find((v) => title.startsWith(v)) || leaving;
  $("#confirm-ok").textContent = ok || (notice ? "OK" : verb || "Confirmer");
  $("#confirm-cancel").textContent = cancel || "Annuler";
  dialog.classList.toggle("danger", danger ?? DANGER_VERBS.includes(verb));
  dialog.classList.toggle("notice", Boolean(notice));
  dialog.returnValue = "";
  dialog.showModal();
  $("#confirm-ok").focus();
  return new Promise((resolve) => {
    dialog.addEventListener("close", () => resolve(dialog.returnValue === "ok"), { once: true });
  });
}
const askConfirm = (message, options) => showConfirm(message, options);
const notify = (message) => showConfirm(message, { notice: true });

async function saveName(name) {
  state.profile = await api("/api/profile", jsonBody("PUT", { name }));
  $("#name-prompt").hidden = true;
  $("#greeting").textContent = pickGreeting(state.profile.name);
  $("#hello").textContent = helloText(state.profile.name);
}

$("#name-prompt").addEventListener("submit", (e) => {
  e.preventDefault();
  saveName($("#name-input").value);
});
$("#name-skip").addEventListener("click", () => saveName(""));
