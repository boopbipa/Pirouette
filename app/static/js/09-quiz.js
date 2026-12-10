// ---------- Déroulé du quiz ----------
// Pendant un quiz ou une révision, le suivi des créations se replie (il ne cache plus les boutons).
function foldJobs() {
  if (jobsState.open) { jobsState.open = false; renderJobs(); }
}

// `back` : la page d'où l'on lance le quiz (Réviser › un semestre ou un cours) ; sinon le cours du quiz.
// Un grand quiz (banque de questions) : Pirouette en tire quelques-unes à chaque lancement, d'abord celles
// ratées la dernière fois et celles jamais posées, puis les plus anciennes.
api("/api/settings").then((s) => { state.quizSize = s.quiz_size; }).catch(() => {});
function drawQuestions(quiz, chosen = null) {
  const all = quiz.questions;
  const size = chosen ?? state.quizSize ?? 10;
  if (chosen && chosen >= all.length) return shuffle(all);
  if (!size || (!chosen && all.length <= size + 2)) return all;
  // Plus une question est réussie, moins elle sort : un tirage où chaque question a une part selon son taux de
  // réussite (ratée la dernière fois : 4 ; jamais posée : 3 ; sinon de 2,75 à 0,25). La même règle que priority.py.
  const stats = quiz.stats || {};
  const weight = (i) => {
    const stat = stats[i];
    const total = stat ? (stat.right || 0) + (stat.wrong || 0) : 0;
    if (!total) return 3;
    if (stat.last === false) return 4 + Math.min(1, 0.25 * (stat.wrong || 0));
    const rate = ((stat.right || 0) + 1) / (total + 2);
    const days = stat.date ? (Date.now() - Date.parse(stat.date)) / 864e5 : 30;
    return 0.25 + 2.5 * (1 - rate) + Math.min(0.5, Math.max(0, days) / 60);
  };
  const picked = all.map((q, i) => [Math.random() ** (1 / weight(i)), q]).sort((a, b) => b[0] - a[0])
    .slice(0, size).map(([, q]) => q);
  return shuffle(picked);
}

function startQuiz(quiz, questions, { back = state.quizBack, drawn: picked = false } = {}) {
  foldJobs();
  startQuizTimer(quiz);
  const drawn = !questions || picked;
  questions = questions || drawQuestions(quiz);
  questions.forEach(mixChoices);
  state.quizBack = back || null;
  state.quiz = quiz;
  state.questions = questions;
  // Les scores comptent pour un passage complet ou un tirage (pas pour « refaire mes erreurs »)
  state.fullRun = drawn || questions.length === quiz.questions.length;
  const partial = drawn && questions.length < quiz.questions.length;
  $("#quiz-draw").hidden = !partial;
  $("#quiz-draw").innerHTML = partial
    ? `${questions.length} questions tirées parmi les ${quiz.questions.length} de ce quiz, d'abord celles ratées ou jamais vues. `
      + `<a href="#" id="quiz-draw-all">Faire les ${quiz.questions.length}</a>` : "";
  state.index = 0;
  state.results = [];
  $("#quiz-title").textContent = quiz.title;
  // Tes questions dont la réponse n'est pas dans le cours : signalées au premier passage.
  const note = $("#quiz-note");
  note.hidden = !(quiz.dropped?.length && !quiz.attempts?.length);
  note.textContent = quiz.dropped?.length
    ? `Réponse introuvable dans le cours, question écartée : ${quiz.dropped.map((q) => `« ${q} »`).join(", ")}.` : "";
  const inCourse = quiz.course_id && state.course?.id === quiz.course_id;
  if (state.quizBack) setCrumbs(sessionCrumbs(state.quizBack, quiz.title));
  else setCrumbs(inCourse ? courseCrumbs(state.course, "quiz", quiz.title)
    : quiz.course_id ? [COURSES_CRUMB, { label: quiz.course_name || "Matière", href: `#/cours/${quiz.course_id}/quiz` }, { label: quiz.title }]
    : [COURSES_CRUMB, { label: quiz.title }]);
  $("#back-course-btn").textContent = state.quizBack === "#/defis" ? "Retour aux défis"
    : state.quizBack ? "Retour à la matière" : quiz.course_id ? "Retour à la matière" : "Mes matières";
  show("quiz");
  renderQuestion();
}

$("#quiz-draw").addEventListener("click", (e) => {
  if (e.target.id !== "quiz-draw-all") return;
  e.preventDefault();
  startQuiz(state.quiz, state.quiz.questions);
});

function backToCourse() {
  if (state.quizBack) return go(state.quizBack);
  go(state.quiz?.course_id ? `#/cours/${state.quiz.course_id}/quiz` : "#/cours");
}
$("#back-course-btn").addEventListener("click", backToCourse);

// Figure du cours affichée sous la question (quiz écrits par Claude à partir d'un schéma)
function showFigure(id, q, courseId) {
  const img = $(id);
  img.classList.remove("zoomed");
  img.hidden = !(q.figure && courseId);
  if (!img.hidden) img.src = `/api/courses/${courseId}/figure?ref=${encodeURIComponent(q.figure)}`;
  else img.removeAttribute("src");
}

document.querySelectorAll(".q-figure").forEach((img) => img.addEventListener("click", () => img.classList.toggle("zoomed")));

// Les pastilles des questions : juste / faux pour celles passées, la question en cours entourée. Au-delà de 60
// questions, elles deviendraient illisibles : la barre seule suffit.
function renderTrail() {
  const trail = $("#quiz-trail"), total = state.questions.length;
  trail.hidden = total > 60 || total < 2;
  if (trail.hidden) return;
  if (trail.children.length !== total) trail.innerHTML = "<i></i>".repeat(total);
  [...trail.children].forEach((dot, i) => {
    const r = i < state.index ? state.results.find((x) => x.question === state.questions[i]) : null;
    dot.className = i === state.index && !state.answered ? "now" : r ? (r.correct ? "ok" : "ko") : "";
  });
}

function markTrail(correct) {
  const dot = $("#quiz-trail").children[state.index];
  if (dot) dot.className = correct ? "ok pop" : "ko pop";
}

function renderQuestion() {
  const q = state.questions[state.index];
  const total = state.questions.length;
  state.answered = false;
  $("#question-tools").hidden = true;
  $("#quiz-counter").textContent = `${state.index + 1} / ${total}`;
  if (state.index > 0) $("#quiz-note").hidden = true;
  $("#progress-bar").style.width = `${Math.max(state.index / total, .02) * 100}%`;
  renderTrail();
  $("#question-type").textContent = (TYPE_LABELS[q.type] || q.type) + (q.kind === "cours" ? " · Question de cours" : "")
    + (q.manual ? " · Ta question" : "");
  $("#question-text").textContent = q.question;
  showFigure("#question-figure", q, state.quiz?.course_id);
  $("#feedback").hidden = true;
  $("#validate-btn").hidden = false;
  $("#dunno-btn").hidden = !isTyped(q);
  $("#next-btn").hidden = true;

  const area = $("#answer-area");
  if (q.type === "texte_a_trous") {
    $("#question-text").innerHTML = clozeHtml(q, "short-answer");
    area.innerHTML = "";
    $("#short-answer").focus();
  } else if (q.type === "reponse_courte") {
    area.innerHTML = `<textarea id="short-answer" rows="2" placeholder="Ta réponse…"></textarea>`;
    $("#short-answer").focus();
  } else {
    area.innerHTML = q.choices.map((c, i) => `
      <label class="choice"><input type="radio" name="choice" value="${i}">
      <span>${escapeHtml(c)}</span>${keyBadge(q.choices, i)}</label>`).join("");
  }
  $("#prev-btn").hidden = state.index === 0;
  // Question déjà faite (retour en arrière) : on la revoit avec sa correction.
  const done = state.results.find((r) => r.question === q);
  if (done) showAnswered(q, done);
}

function showAnswered(q, result) {
  state.answered = true;
  const input = $("#short-answer");
  if (input) { input.value = result.given === DUNNO ? "" : result.given; input.disabled = true; }
  document.querySelectorAll(".choice").forEach((label, i) => {
    const radio = label.querySelector("input");
    radio.disabled = true;
    radio.checked = q.choices[i] === result.given;
    if (q.choices[i] === q.answer) label.classList.add("right");
    else if (q.choices[i] === result.given) label.classList.add("wrong");
  });
  const fb = $("#feedback");
  ringAnswer(result.correct);
  setVerdict(fb, result.correct);
  fb.innerHTML = `${q.choices?.length ? "" : `<p><strong>${result.correct ? "Bonne réponse" : "Réponse attendue"} :</strong> ${escapeHtml(q.answer)}</p>`}
    ${q.explanation ? `<p>${escapeHtml(cleanExplanation(q.explanation))}</p>` : ""}${sourceHtml(q)}${keyTermsHtml(q)}`;
  fb.hidden = false;
  showReportButton(q, result.given);
  fb.insertAdjacentHTML("beforeend", `<p><button type="button" class="link-button" id="change-answer">Changer ma réponse</button></p>`);
  $("#validate-btn").hidden = true;
  $("#dunno-btn").hidden = true;
  $("#next-btn").hidden = false;
  const last = state.index + 1 >= state.questions.length;
  $("#next-btn").textContent = last ? "Voir le résultat" : "Question suivante";
}

// Revenu sur une question déjà faite : on peut y répondre de nouveau (l'ancienne réponse ne compte plus)
$("#feedback").addEventListener("click", (e) => {
  if (e.target.id !== "change-answer") return;
  const q = state.questions[state.index];
  const i = state.results.findIndex((r) => r.question === q);
  if (i < 0) return;
  q.replaces = state.results[i].correct;
  state.results.splice(i, 1);
  renderQuestion();
});
$("#prev-btn").addEventListener("click", () => {
  if (state.index === 0) return;
  state.index -= 1;
  renderQuestion();
});

// ---------- Tout au clavier : quiz, révision, partiel. Chaque touche se règle dans Réglages → Clavier ----------
const KEY_ACTIONS = [
  { id: "choice1", group: "Répondre", label: "Réponse 1", key: "1" },
  { id: "choice2", group: "Répondre", label: "Réponse 2", key: "2" },
  { id: "choice3", group: "Répondre", label: "Réponse 3", key: "3" },
  { id: "choice4", group: "Répondre", label: "Réponse 4", key: "4" },
  { id: "choice5", group: "Répondre", label: "Réponse 5", key: "5" },
  { id: "choice6", group: "Répondre", label: "Réponse 6", key: "6" },
  { id: "vrai", group: "Répondre", label: "Vrai", key: "v" },
  { id: "faux", group: "Répondre", label: "Faux", key: "f" },
  { id: "validate", group: "Répondre", label: "Valider, puis question suivante", key: "Enter" },
  { id: "previous", group: "Répondre", label: "Question précédente", key: "ArrowLeft" },
  { id: "next", group: "Répondre", label: "Question suivante", key: "ArrowRight" },
  { id: "flip", group: "Flashcards", label: "Retourner la carte", key: " " },
  { id: "speak", group: "Flashcards", label: "Lire la carte à voix haute", key: "l" },
  { id: "again", group: "Flashcards", label: "Je ne savais pas", key: "ArrowLeft" },
  { id: "good", group: "Flashcards", label: "Je savais", key: "ArrowRight" },
  { id: "quit", group: "Partout", label: "Quitter (quiz, révision, partiel)", key: "Escape" },
];
const DEFAULT_KEYS = Object.fromEntries(KEY_ACTIONS.map((a) => [a.id, a.key]));
state.keys = { ...DEFAULT_KEYS };
state.keysInstant = false;
function applyShortcuts(settings) {
  // Seulement les actions qui existent encore (« À moitié » a disparu)
  const saved = Object.entries(settings.shortcuts || {}).filter(([id]) => id in DEFAULT_KEYS);
  state.keys = { ...DEFAULT_KEYS, ...Object.fromEntries(saved) };
  state.keysInstant = Boolean(settings.keys_instant);
  state.progressive = settings.progressive !== false;
  if ($("#progressive-on")) $("#progressive-on").checked = state.progressive;
  state.focusTheme = settings.focus_theme || "dark";
  renderFocusChoice();
  if (!document.body.classList.contains("focus")) applyFocusTheme();
  renderKeyHints();
}
api("/api/settings").then((settings) => {
  applyShortcuts(settings);
  document.body.classList.toggle("is-beta", /beta/.test(settings.version || ""));  // dès l'ouverture : logo bêta
}).catch(() => {});

const KEY_NAMES = { " ": "Espace", Enter: "Entrée", Escape: "Échap", ArrowLeft: "←", ArrowRight: "→", ArrowUp: "↑",
                    ArrowDown: "↓", Backspace: "⌫", Tab: "Tab", Delete: "Suppr" };
const keyName = (key) => KEY_NAMES[key] || (key?.length === 1 ? key.toUpperCase() : key || "—");
// Les chiffres valent par leur place : sur un clavier français, la rangée du haut tape & é " ' ( … sans Maj,
// et elle compte quand même pour 1, 2, 3… (comme le pavé numérique)
const pressedKey = (e) => {
  const digit = /^(?:Digit|Numpad)(\d)$/.exec(e.code || "");
  if (digit && !e.metaKey && !e.ctrlKey && !e.altKey) return digit[1];
  return e.key.length === 1 ? e.key.toLowerCase() : e.key;
};
const isKey = (e, id) => pressedKey(e) === state.keys[id];

// Les touches rappelées sur l'écran : sous les boutons et devant les réponses
function renderKeyHints() {
  $("#flip-key").textContent = keyName(state.keys.flip);
  $("#validate-key").textContent = keyName(state.keys.validate);
  document.querySelectorAll("#ratings [data-rating]").forEach((b) => {
    let hint = b.querySelector("kbd");
    if (!hint) b.append(hint = Object.assign(document.createElement("kbd"), { className: "key-hint" }));
    hint.textContent = keyName(state.keys[b.dataset.rating]);
  });
}
// Pastille de touche devant chaque réponse (QCM : 1, 2, 3… ; vrai/faux : V, F)
function choiceKey(choices, i) {
  const word = normalize(choices[i]);
  if (choices.length === 2 && (word === "vrai" || word === "faux")) return keyName(state.keys[word]);
  return i < 6 ? keyName(state.keys[`choice${i + 1}`]) : "";
}
const keyBadge = (choices, i) => { const k = choiceKey(choices, i); return k ? `<kbd class="key-hint">${escapeHtml(k)}</kbd>` : ""; };

// La réponse qui correspond à la touche (numéro, ou V / F pour vrai/faux), -1 sinon
function pickedChoice(e, choices) {
  if (!choices?.length) return -1;
  for (let i = 0; i < Math.min(6, choices.length); i++) if (isKey(e, `choice${i + 1}`)) return i;
  if (isKey(e, "vrai")) return choices.findIndex((c) => normalize(c) === "vrai");
  if (isKey(e, "faux")) return choices.findIndex((c) => normalize(c) === "faux");
  return -1;
}
// ↓ / ↑ : passer d'une réponse à l'autre (la première, puis celle du dessous… ou du dessus) ; Entrée valide ensuite
function arrowChoice(e, selector) {
  if (!["ArrowDown", "ArrowUp"].includes(e.key) || e.shiftKey) return false;
  const radios = [...document.querySelectorAll(selector)].filter((r) => !r.disabled && r.offsetParent);
  if (!radios.length) return false;
  e.preventDefault();
  const at = radios.findIndex((r) => r.checked);
  const to = e.key === "ArrowDown" ? (at < 0 ? 0 : Math.min(at + 1, radios.length - 1)) : (at < 0 ? radios.length - 1 : Math.max(at - 1, 0));
  radios[to].click();
  radios[to].focus();
  return true;
}
function chooseByKey(selector, index, submit) {
  const radio = document.querySelectorAll(selector)[index];
  if (!radio || radio.disabled) return;
  radio.click();
  radio.focus();
  if (state.keysInstant && submit) submit();
}

// Quitter au clavier : même question que depuis le menu
async function quitByKey() {
  if ($("#flashcard").classList.contains("zoomed")) return unzoomCard();  // Échap : d'abord la carte reprend sa place
  const question = leaveQuestion();
  if (question && !await askConfirm(question)) return;
  if (!$("#view-quiz").hidden) return backToCourse();
  if (!$("#view-live").hidden) return go(live.back || "#/cours");
  if (!$("#view-cards").hidden) { state.sessionBack = state.session?.back; return leaveSession(); }
  if (!$("#view-exam").hidden) {
    clearInterval(state.exam?.tick);
    if (state.exam) state.exam.running = false;
    return go(state.exam?.course ? `#/reviser/cours/${state.exam.course.id}` : "#/cours");
  }
}

// Réglages → Clavier : chaque action et sa touche ; un clic, puis la nouvelle touche
function renderKeysSettings() {
  const groups = [...new Set(KEY_ACTIONS.map((a) => a.group))];
  $("#keys-list").innerHTML = groups.map((g) => `<h3>${g === "Répondre" ? "Quiz, questions et partiel" : g}</h3>
    <ul>${KEY_ACTIONS.filter((a) => a.group === g).map((a) => `<li><span>${a.label}</span>
      <button class="key-btn${state.keys[a.id] !== a.key ? " changed" : ""}" type="button" data-key-action="${a.id}">${escapeHtml(keyName(state.keys[a.id]))}</button></li>`).join("")}</ul>`).join("");
  $("#keys-instant").checked = state.keysInstant;
}
// Deux actions qui peuvent servir en même temps ne doivent pas avoir la même touche
const KEY_TOGETHER = { "Répondre": ["Répondre", "Partout"], Flashcards: ["Flashcards", "Partout", "Répondre"], Partout: ["Répondre", "Flashcards", "Partout"] };
function keyConflict(id, key) {
  const action = KEY_ACTIONS.find((a) => a.id === id);
  return KEY_ACTIONS.find((other) => other.id !== id && state.keys[other.id] === key
    && KEY_TOGETHER[action.group].includes(other.group)
    // les numéros des réponses et les notes des flashcards ne servent jamais au même moment
    && !(action.group === "Flashcards" && other.group === "Répondre" && !["validate", "quit"].includes(other.id)));
}
async function saveShortcuts(message) {
  const changed = Object.fromEntries(Object.entries(state.keys).filter(([id, key]) => DEFAULT_KEYS[id] !== key));
  try {
    applyShortcuts(await api("/api/settings", jsonBody("PUT", { shortcuts: changed, keys_instant: state.keysInstant })));
    renderKeysSettings();
    if (message) setStatus("#keys-status", message, true);
  } catch (err) {
    setStatus("#keys-status", err.message, false);
  }
}
$("#keys-list").addEventListener("click", (e) => {
  const button = e.target.closest("[data-key-action]");
  if (!button) return;
  document.querySelectorAll(".key-btn.listening").forEach((b) => b.classList.remove("listening"));
  button.classList.add("listening");
  button.textContent = "Appuie sur une touche…";
  state.capturingKey = button.dataset.keyAction;
});
document.addEventListener("keydown", (e) => {
  const id = state.capturingKey;
  if (!id) return;
  e.preventDefault();
  e.stopPropagation();
  state.capturingKey = null;
  if (e.key === "Escape" && id !== "quit") return renderKeysSettings();  // annuler
  if (["Shift", "Meta", "Control", "Alt", "CapsLock"].includes(e.key)) return renderKeysSettings();
  const key = pressedKey(e);
  const clash = keyConflict(id, key);
  if (clash) {
    renderKeysSettings();
    return setStatus("#keys-status", `« ${keyName(key)} » sert déjà à « ${clash.label} » : choisis une autre touche (ou change d'abord celle-là).`, false);
  }
  state.keys[id] = key;
  saveShortcuts(`« ${KEY_ACTIONS.find((a) => a.id === id).label} » : ${keyName(key)}.`);
}, true);
$("#keys-instant").addEventListener("change", (e) => {
  state.keysInstant = e.target.checked;
  saveShortcuts(e.target.checked ? "Une réponse choisie au clavier est validée tout de suite." : "Choisis la réponse, puis Entrée pour valider.");
});
$("#keys-reset").addEventListener("click", () => {
  state.keys = { ...DEFAULT_KEYS };
  saveShortcuts("Touches par défaut rétablies.");
});
