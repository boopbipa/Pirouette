// ---------- Résultats ----------
function showResults() {
  syncSoon();
  state.resultsFilter = "all";
  $("#retry-btn").textContent = isBank(state.quiz) ? "Nouveau tirage" : "Refaire le quiz";
  renderResults();
  show("results");
  // Seules les sessions complètes comptent dans les scores du quiz.
  const good = state.results.filter((r) => r.correct).length;
  $("#review").classList.toggle("online-review", Boolean(state.quiz.online));
  if (state.quiz.online) {
    // Défi entre amis : le score part en ligne (un seul essai compte), pas dans les quiz de l'ordinateur
    clearInterval(state.quizTimer);
    $("#quiz-timer").hidden = true;
    const seconds = Math.round((Date.now() - state.quiz.started) / 1000);
    api(`/api/online/challenges/${state.quiz.online}/score`, jsonBody("POST", { score: good, total: state.questions.length, seconds }))
      .catch(() => {});
    $("#retry-btn").hidden = $("#retry-wrong-btn").hidden = true;  // un défi ne se fait qu'une fois
    return;
  }
  $("#retry-btn").hidden = false;
  if (state.quiz.shared) {
    // Quiz reçu dans Messages : le score part dans la conversation (une fois), rien n'est gardé sur l'ordinateur
    const shared = state.quiz.shared;
    if (!shared.posted && state.fullRun) {
      shared.posted = true;
      api(`/api/online/rooms/${shared.room}/messages`, jsonBody("POST", { kind: "result", title: shared.title, score: good,
        total: state.results.length, seconds: Math.round((Date.now() - state.quiz.started) / 1000) })).catch(() => {});
    }
    return;
  }
  if (state.fullRun && state.results.length) {
    api(`/api/quizzes/${state.quiz.id}/attempts`, jsonBody("POST", { score: good, total: state.results.length })).catch(() => {});
  }
}

// Correction : toutes les questions, ou seulement les erreurs.
function renderResults() {
  const good = state.results.filter((r) => r.correct).length;
  const total = state.quiz?.online ? state.questions.length : state.results.length;  // défi : sur toutes ses questions
  $("#score").textContent = total ? `${good} / ${total} (${Math.round((good / total) * 100)} %)` : "—";
  $("#retry-wrong-btn").hidden = good === total;
  const filter = state.resultsFilter || "all";
  document.querySelectorAll("[data-results]").forEach((b) => b.classList.toggle("active", b.dataset.results === filter));
  const shown = state.results.filter((r) => filter === "all" || !r.correct);
  $("#review").innerHTML = shown.length ? shown.map((r) => `
    <li class="${r.correct ? "ok" : "ko"}">
      <p class="q">${escapeHtml(r.question.question)}</p>
      <p class="${r.correct ? "given-ok" : "given-ko"}">${r.correct ? "✓" : "✗"} Ta réponse : ${escapeHtml(r.given)}</p>
      ${r.correct ? "" : `<p>Bonne réponse : <strong>${escapeHtml(r.question.answer)}</strong></p>`}
      ${r.question.explanation ? `<p class="muted">${escapeHtml(cleanExplanation(r.question.explanation))}</p>` : ""}
      ${sourceHtml(r.question)}
      ${keyTermsHtml(r.question)}
      <div class="question-tools">
        ${explainButton({ course_id: state.quiz.course_id, course_name: state.quiz.course_name, question: r.question.question, expected: r.question.answer, given: r.given, source: r.question.source, correct: r.correct, quiz_id: state.quiz.id, original: r.question.question })}
        ${qtoolsHtml([
          `<button type="button" data-report="${state.results.indexOf(r)}"><strong>Signaler une erreur</strong><small>La question ou sa réponse est incorrecte</small></button>`,
          `<button type="button" class="danger" data-delete-result="${state.results.indexOf(r)}"><strong>Supprimer cette question</strong><small>Hors sujet : elle ne sera plus posée</small></button>`])}
      </div>
    </li>`).join("") : `<li class="empty muted">Aucune erreur : tout était juste.</li>`;
}

document.querySelectorAll("[data-results]").forEach((b) => b.addEventListener("click", () => {
  state.resultsFilter = b.dataset.results;
  renderResults();
}));

// Supprimer une question jugée hors sujet (dans le quiz, la correction ou une séance de révision).
async function deleteQuestion(quizId, index) {
  if (!await askConfirm("Supprimer cette question du quiz ? Elle ne sera plus jamais posée.")) return false;
  await api(`/api/quizzes/${quizId}/questions/${index}`, { method: "DELETE" });
  return true;
}

$("#review").addEventListener("click", async (e) => {
  const at = e.target.closest("[data-delete-result]")?.dataset.deleteResult;
  if (at === undefined) return;
  const result = state.results[at];
  const index = state.quiz.questions.indexOf(result.question);
  if (!(await deleteQuestion(state.quiz.id, index))) return;
  state.quiz.questions.splice(index, 1);
  state.results.splice(at, 1);
  renderResults();
});

$("#delete-q-btn").addEventListener("click", async () => {
  const q = state.questions[state.index];
  const index = state.quiz.questions.indexOf(q);
  if (!(await deleteQuestion(state.quiz.id, index))) return;
  state.quiz.questions.splice(index, 1);
  // (La séance peut utiliser la liste du quiz elle-même : ne pas retirer deux fois.)
  if (state.questions !== state.quiz.questions) state.questions.splice(state.index, 1);
  // La réponse à cette question ne compte pas.
  if (state.results.at(-1)?.question === q) state.results.pop();
  if (state.index < state.questions.length) renderQuestion();
  else if (state.results.length) showResults();
  else backToCourse();
});

const isBank = (quiz) => Boolean(state.quizSize) && quiz.questions.length > state.quizSize + 2;
$("#retry-btn").addEventListener("click", () => startQuiz(state.quiz, isBank(state.quiz) ? undefined : shuffle(state.quiz.questions)));
$("#retry-wrong-btn").addEventListener("click", () =>
  startQuiz(state.quiz, state.results.filter((r) => !r.correct).map((r) => r.question)));

// ---------- Définitions repérées dans un fichier ----------
document.addEventListener("click", async (e) => {
  const id = e.target.closest("[data-show-defs]")?.dataset.showDefs;
  if (!id) return;
  const file = state.course.files.find((f) => f.id === id);
  const definitions = await api(`/api/courses/${state.course.id}/files/${id}/definitions`);
  $("#defs-title").textContent = `Définitions repérées · ${file?.name || ""}`;
  $("#defs-dialog-list").innerHTML = definitions.map((d) => `<li><strong>${escapeHtml(d.term)}</strong>
    <span class="muted">${escapeHtml(d.definition)}</span></li>`).join("");
  $("#defs-dialog").showModal();
});
$("#defs-close").addEventListener("click", () => $("#defs-dialog").close());

// ---------- Signaler une question incorrecte ----------
// Le signalement est gardé dans l'app, puis Pirouette ouvre l'app Mail avec le message prêt à partir.
function showReportButton(q, given) {
  state.reporting = { question: q, given };
  $("#question-tools").hidden = Boolean(state.quiz?.online);  // défi entre amis : rien à signaler ni supprimer ici
  $("#question-tools .qtools-menu").hidden = true;
}

function openReport(question, given) {
  state.reporting = { question, given };
  const q = question;
  $("#report-question").textContent = q.question;
  $("#report-choices").innerHTML = (q.choices?.length ? q.choices : [q.answer]).map((c) => `
    <li class="${c === q.answer ? "is-answer" : ""}">${c === q.answer ? "✓ " : ""}${escapeHtml(c)}${
      c === given && c !== q.answer ? ` <span class="muted">(ta réponse)</span>` : ""}</li>`).join("");
  $("#report-given").textContent = given && !q.choices?.length ? `Ta réponse : ${given}` : "";
  $("#report-message").value = "";
  $("#report-status").hidden = true;
  $("#report-send").disabled = false;
  $("#report-dialog").showModal();
  $("#report-message").focus();
}

$("#report-btn").addEventListener("click", () => openReport(state.reporting.question, state.reporting.given));
$("#review").addEventListener("click", (e) => {
  const index = e.target.closest("[data-report]")?.dataset.report;
  if (index !== undefined) openReport(state.results[index].question, state.results[index].given);
});
$("#report-cancel").addEventListener("click", () => $("#report-dialog").close());

$("#report-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const { question, given } = state.reporting;
  $("#report-send").disabled = true;
  try {
    const result = await api("/api/feedback", jsonBody("POST", {
      quiz_id: state.quiz.id, index: state.quiz.questions.indexOf(question), given, message: $("#report-message").value,
    }));
    if (!result.opened) window.location.href = result.mailto;  // navigateur : ouvre l'app de mail
    setStatus("#report-status", "Merci ! Ton app Mail s'ouvre avec le message prêt : il ne reste qu'à cliquer sur Envoyer.", true);
    setTimeout(() => $("#report-dialog").close(), 4000);
  } catch (err) {
    setStatus("#report-status", err.message, false);
    $("#report-send").disabled = false;
  }
});

// ---------- Utilitaires ----------
function escapeHtml(s) {
  return String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}
function normalize(s) {
  return s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\b(le|la|les|l|un|une|des|du|de|d|the|a|an)\b/g, " ")
    .replace(/\s+/g, " ").trim();
}
function looselyEqual(a, b) {
  return normalize(a) === normalize(b);
}
// Les propositions d'un QCM, dans un ordre différent à chaque passage (l'IA met souvent la bonne en premier).
// Sur place : la question reste le même objet (ses statistiques la retrouvent). Vrai / Faux garde son ordre.
function mixChoices(q) {
  if (!q?.choices?.length || q.type === "vrai_faux") return q;
  q.choices.splice(0, q.choices.length, ...shuffle(q.choices));
  return q;
}
function shuffle(list) {
  const copy = [...list];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}
function formatSize(bytes) {
  return bytes > 1e6 ? `${(bytes / 1e6).toFixed(1)} Mo` : `${Math.ceil(bytes / 1e3)} Ko`;
}
function formatDate(iso) {
  if (!iso) return "";
  return new Date(iso).toLocaleDateString("fr-FR", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
}

// « aujourd'hui », « hier », « il y a 3 j », sinon la date courte.
function formatDay(iso) {
  if (!iso) return "";
  const day = new Date(iso);
  const days = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(iso).setHours(0, 0, 0, 0)) / 86400000);
  if (days <= 0) return "aujourd'hui";
  if (days === 1) return "hier";
  if (days < 7) return `il y a ${days} j`;
  return day.toLocaleDateString("fr-FR", { day: "numeric", month: "short" });
}

// Une fois tout le script chargé (les dernières parties, comme Messages, en ont besoin). Dans l'app, la fenêtre
// reste cachée jusqu'à ce que la première page (les matières) soit affichée : elle apparaît d'un coup, déjà prête.
setTimeout(() => route().finally(appReady));
function appReady() {
  window.__pirouetteStarted = true;
  const show = () => window.pywebview?.api?.ready?.();
  if (window.pywebview?.api) show();
  else window.addEventListener("pywebviewready", show, { once: true });
}

// ---------- Menus déroulants aux couleurs de l'app ----------
// Chaque <select> est doublé d'un bouton et d'une liste stylés ; le <select> (caché) garde la valeur, les
// options et l'événement « change » : le reste du code n'a rien à changer. Les nouveaux <select> sont pris en
// charge automatiquement.
const CHEVRON = `<svg class="dd-chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>`;
const DD_ICONS = { folder: FOLDER_ICON.replace('class="folder-ico"', 'class="dd-icon"') };
const valueProp = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value");
const indexProp = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "selectedIndex");

function enhanceSelect(select) {
  if (select.dataset.dd) return;
  select.dataset.dd = "1";
  const box = document.createElement("div");
  box.className = `dd ${select.className}`.trim();
  box.innerHTML = `<button type="button" class="dd-btn" aria-haspopup="listbox" aria-expanded="false">
      ${DD_ICONS[select.dataset.icon] || ""}<span class="dd-label"></span>${CHEVRON}</button>
    <div class="dd-list" role="listbox" hidden></div>`;
  select.after(box);
  box.prepend(select);
  select.hidden = true;
  select.tabIndex = -1;
  const button = box.querySelector(".dd-btn");
  const list = box.querySelector(".dd-list");
  if (select.getAttribute("aria-label")) button.setAttribute("aria-label", select.getAttribute("aria-label"));
  if (select.id) document.querySelectorAll(`label[for="${select.id}"]`).forEach((l) => l.addEventListener("click", (e) => { e.preventDefault(); button.focus(); }));

  const update = () => {
    const option = select.options[select.selectedIndex];
    box.querySelector(".dd-label").textContent = option ? option.textContent : "";
    button.disabled = select.disabled;
  };
  // Valeur changée par le code (select.value = …) : le bouton suit.
  Object.defineProperty(select, "value", { get() { return valueProp.get.call(this); }, set(v) { valueProp.set.call(this, v); update(); } });
  Object.defineProperty(select, "selectedIndex", { get() { return indexProp.get.call(this); }, set(v) { indexProp.set.call(this, v); update(); } });
  new MutationObserver(update).observe(select, { childList: true, subtree: true, attributes: true, attributeFilter: ["disabled"] });

  let active = -1;
  const items = () => [...list.querySelectorAll(".dd-option:not([aria-disabled=true])")];
  const setActive = (i) => {
    const all = items();
    active = Math.max(0, Math.min(all.length - 1, i));
    all.forEach((el, k) => el.classList.toggle("active", k === active));
    all[active]?.scrollIntoView({ block: "nearest" });
  };
  const open = () => {
    closeAllDropdowns(box);
    list.innerHTML = [...select.children].map((node) => node.tagName === "OPTGROUP"
      ? `<div class="dd-group">${escapeHtml(node.label)}</div>${[...node.children].map(optionHtml).join("")}`
      : optionHtml(node)).join("");
    list.hidden = false;
    button.setAttribute("aria-expanded", "true");
    box.classList.add("open");
    // Pas la place en dessous : la liste s'ouvre vers le haut.
    const rect = button.getBoundingClientRect();
    box.classList.toggle("up", window.innerHeight - rect.bottom < Math.min(320, list.scrollHeight) + 16 && rect.top > window.innerHeight - rect.bottom);
    setActive(items().findIndex((el) => el.dataset.index === String(select.selectedIndex)));
  };
  const close = () => {
    list.hidden = true;
    button.setAttribute("aria-expanded", "false");
    box.classList.remove("open", "up");
  };
  const choose = (index) => {
    close();
    button.focus();
    if (Number(index) === select.selectedIndex) return;
    indexProp.set.call(select, Number(index));
    update();
    select.dispatchEvent(new Event("change", { bubbles: true }));
  };
  box.closeDropdown = close;
  button.addEventListener("click", () => (list.hidden ? open() : close()));
  list.addEventListener("click", (e) => {
    const option = e.target.closest(".dd-option");
    if (option && option.getAttribute("aria-disabled") !== "true") choose(option.dataset.index);
  });
  box.addEventListener("keydown", (e) => {
    if (list.hidden) {
      if (["ArrowDown", "ArrowUp", "Enter", " "].includes(e.key) && e.target === button) { e.preventDefault(); open(); }
      return;
    }
    if (e.key === "ArrowDown") { e.preventDefault(); setActive(active + 1); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setActive(active - 1); }
    else if (e.key === "Enter" || e.key === " ") { e.preventDefault(); const el = items()[active]; if (el) choose(el.dataset.index); }
    else if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); close(); button.focus(); }
    else if (e.key === "Tab") close();
    else if (e.key.length === 1) {
      const next = items().findIndex((el, k) => k > active && normalize(el.textContent).startsWith(normalize(e.key)));
      if (next >= 0) setActive(next);
    }
  });
  update();

  function optionHtml(option) {
    const index = [...select.options].indexOf(option);
    const selected = index === select.selectedIndex;
    return `<div class="dd-option${selected ? " selected" : ""}" role="option" data-index="${index}" aria-selected="${selected}"
      ${option.disabled ? 'aria-disabled="true"' : ""}>${escapeHtml(option.textContent)}</div>`;
  }
}

function closeAllDropdowns(except = null) {
  document.querySelectorAll(".dd.open").forEach((box) => box !== except && box.closeDropdown());
}
document.addEventListener("click", (e) => { if (!e.target.closest(".dd")) closeAllDropdowns(); });
document.querySelectorAll("select").forEach(enhanceSelect);
new MutationObserver((changes) => {
  for (const change of changes) {
    change.addedNodes.forEach((node) => {
      if (node.nodeType !== 1) return;
      if (node.tagName === "SELECT") enhanceSelect(node);
      else node.querySelectorAll?.("select").forEach(enhanceSelect);
    });
  }
}).observe(document.body, { childList: true, subtree: true });

// ---------- Feedback : une idée, un bug… ----------
// Pièces jointes du retour (captures d'écran…) : choisies, glissées ou collées
const feedbackFiles = [];
function addFeedbackFiles(list) {
  for (const f of list) {
    if (feedbackFiles.length >= 6) break;
    // Une capture collée s'appelle « image.png » : on lui donne un nom parlant
    const named = f.name && f.name !== "image.png" ? f : new File([f], `capture-${feedbackFiles.length + 1}.${(f.type.split("/")[1] || "png")}`, { type: f.type });
    feedbackFiles.push(named);
  }
  renderFeedbackFiles();
}
function renderFeedbackFiles() {
  const list = $("#feedback-list");
  list.hidden = !feedbackFiles.length;
  list.innerHTML = feedbackFiles.map((f, i) => `<li>${f.type.startsWith("image/") ? `<img src="${URL.createObjectURL(f)}" alt="">` : `<span class="ff-ic">${ICON_FILE}</span>`}
    <span class="ff-name">${escapeHtml(f.name)}</span><button class="icon" type="button" data-ff-remove="${i}" aria-label="Retirer">✕</button></li>`).join("");
}
$("#feedback-files").addEventListener("change", (e) => { addFeedbackFiles(e.target.files); e.target.value = ""; });
$("#feedback-list").addEventListener("click", (e) => {
  const i = e.target.closest("[data-ff-remove]")?.dataset.ffRemove;
  if (i !== undefined) { feedbackFiles.splice(Number(i), 1); renderFeedbackFiles(); }
});
["dragenter", "dragover"].forEach((ev) => $("#feedback-drop").addEventListener(ev, (e) => { e.preventDefault(); $("#feedback-drop").classList.add("over"); }));
["dragleave", "drop"].forEach((ev) => $("#feedback-drop").addEventListener(ev, (e) => { e.preventDefault(); $("#feedback-drop").classList.remove("over"); }));
$("#feedback-drop").addEventListener("drop", (e) => addFeedbackFiles(e.dataTransfer.files));
$("#feedback-dialog").addEventListener("paste", (e) => {
  const files = [...(e.clipboardData?.files || [])];
  if (files.length) { e.preventDefault(); addFeedbackFiles(files); }
});

$("#feedback-btn").addEventListener("click", () => {
  feedbackFiles.length = 0;
  renderFeedbackFiles();
  $("#feedback-message").value = "";
  $("#feedback-status").hidden = true;
  $("#feedback-send").disabled = false;
  $("#feedback-dialog").showModal();
  $("#feedback-message").focus();
});
$("#feedback-cancel").addEventListener("click", () => $("#feedback-dialog").close());
$("#feedback-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const where = [...$("#crumbs").querySelectorAll("a, .here")].map((el) => el.textContent).join(" › ")
    || document.querySelector("[data-nav].on")?.textContent || "";
  $("#feedback-send").disabled = true;
  try {
    const form = new FormData();
    form.append("kind", $("#feedback-kind").value);
    form.append("message", $("#feedback-message").value);
    form.append("page", where);
    feedbackFiles.forEach((f) => form.append("files", f, f.name));
    const result = await api("/api/feedback/general", { method: "POST", body: form });
    if (!result.opened && result.mailto) window.location.href = result.mailto;
    setStatus("#feedback-status", result.attached ? "Merci ! Mail s'ouvre avec le message et tes fichiers : il ne reste qu'à cliquer sur Envoyer."
      : result.files ? "Merci ! Ton mail s'ouvre avec le message ; glisse-y les fichiers du dossier qui vient de s'ouvrir, puis Envoyer."
        : "Merci ! Ton app Mail s'ouvre avec le message prêt : il ne reste qu'à cliquer sur Envoyer.", true);
    setTimeout(() => $("#feedback-dialog").close(), 4000);
  } catch (err) {
    setStatus("#feedback-status", err.message, false);
    $("#feedback-send").disabled = false;
  }
});
