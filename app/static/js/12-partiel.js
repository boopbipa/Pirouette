// ---------- Mode partiel ----------
// Préparation (nombre de questions et de flashcards, chronomètre), puis l'épreuve en conditions d'examen :
// rien n'est corrigé avant « Rendre ma copie ». Les réponses écrites se corrigent à la main ou par l'IA, puis note /20.
const PARTIEL_DEFAULTS = { questions: 20, cards: 10 };

async function openPartielPrep(courseId) {
  const [course, info] = await Promise.all([api(`/api/courses/${courseId}`),
    api(`/api/courses/${courseId}/partiel?questions=0&cards=0`)]);
  state.partielCourse = course;
  state.course = null;
  $("#partiel-course-name").textContent = course.name;
  const { questions, cards } = info.available;
  $("#partiel-questions").value = Math.min(PARTIEL_DEFAULTS.questions, questions);
  $("#partiel-cards").value = Math.min(PARTIEL_DEFAULTS.cards, cards);
  $("#partiel-questions-max").textContent = `(${questions} disponible${questions > 1 ? "s" : ""})`;
  $("#partiel-cards-max").textContent = `(${cards} disponible${cards > 1 ? "s" : ""})`;
  $("#partiel-questions").max = questions;
  $("#partiel-cards").max = cards;
  $("#partiel-timer").value = "none";
  $("#partiel-minutes-field").hidden = true;
  showError("#partiel-error", questions + cards ? "" : "Cette matière n'a encore ni quiz ni flashcards : crée-en d'abord.");
  $("#partiel-go").disabled = !(questions + cards);
  const history = info.history.slice().reverse();
  $("#partiel-history").hidden = !history.length;
  $("#partiel-history-list").innerHTML = history.map((h) => `<li><strong>${formatScore(h.score)} / 20</strong>
    <span class="muted">${formatDay(h.date)} · ${plural(h.total, "question", "questions")}${h.duration ? ` · ${formatDuration(h.duration)}` : ""}</span></li>`).join("");
  setCrumbs([COURSES_CRUMB, { label: course.name, href: `#/reviser/cours/${course.id}` }, { label: "Partiel" }]);
  show("partiel");
  updatePartielMinutes();
}

const formatScore = (n) => String(Math.round(n * 10) / 10).replace(".", ",");
function formatDuration(seconds) {
  const m = Math.floor(seconds / 60), sec = seconds % 60;
  return m >= 60 ? `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, "0")}` : `${m} min ${String(sec).padStart(2, "0")}`;
}
const clock = (seconds) => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;

// Durée proposée pour le compte à rebours : environ une minute par élément.
function updatePartielMinutes() {
  if (!$("#partiel-minutes").dataset.touched) {
    $("#partiel-minutes").value = Math.max(5, (Number($("#partiel-questions").value) || 0) + (Number($("#partiel-cards").value) || 0));
  }
}
document.querySelectorAll("[data-count-for]").forEach((chips) => chips.addEventListener("click", (e) => {
  const button = e.target.closest("button");
  if (!button) return;
  const input = $(`#${chips.dataset.countFor}`);
  input.value = Math.min(Number(button.textContent), Number(input.max) || 200);
  updatePartielMinutes();
}));
["#partiel-questions", "#partiel-cards"].forEach((id) => $(id).addEventListener("input", updatePartielMinutes));
$("#partiel-minutes").addEventListener("input", (e) => { e.target.dataset.touched = "1"; });
$("#partiel-timer").addEventListener("change", (e) => { $("#partiel-minutes-field").hidden = e.target.value !== "down"; });

$("#partiel-go").addEventListener("click", async () => {
  const course = state.partielCourse;
  const questions = Number($("#partiel-questions").value) || 0;
  const cards = Number($("#partiel-cards").value) || 0;
  if (!questions && !cards) return showError("#partiel-error", "Choisis au moins une question ou une flashcard.");
  const data = await api(`/api/courses/${course.id}/partiel?questions=${questions}&cards=${cards}`);
  if (!data.items.length) return showError("#partiel-error", "Rien à mettre dans ce partiel pour l'instant.");
  startExam(course, data.items, { timer: $("#partiel-timer").value, minutes: Number($("#partiel-minutes").value) || 30 });
});

function startExam(course, items, { timer, minutes }) {
  foldJobs();
  items.forEach((item) => mixChoices(item.question));
  clearInterval(state.exam?.tick);
  state.exam = { course, items, answers: items.map(() => ""), doubts: items.map(() => false), index: 0,
                 timer, limit: timer === "down" ? minutes * 60 : null, started: Date.now(), running: true, hideClock: false };
  $("#exam-title").textContent = `Partiel · ${course.name}`;
  $("#exam-run").hidden = false;
  $("#exam-grading").hidden = $("#exam-result").hidden = true;
  $("#exam-timer").hidden = timer === "none";
  $("#exam-clock").hidden = false;
  $("#exam-timer-toggle").textContent = "Masquer";
  if (timer !== "none") {
    state.exam.tick = setInterval(updateExamClock, 1000);
    updateExamClock();
  }
  setCrumbs([COURSES_CRUMB, { label: course.name, href: `#/reviser/cours/${course.id}` },
    { label: "Partiel", href: `#/reviser/cours/${course.id}/partiel` }, { label: "Épreuve" }]);
  show("exam");
  showExamItem();
}

const examElapsed = () => Math.round((Date.now() - state.exam.started) / 1000);
function updateExamClock() {
  const exam = state.exam;
  if (!exam?.running) return;
  const elapsed = examElapsed();
  if (exam.limit) {
    const left = Math.max(0, exam.limit - elapsed);
    $("#exam-clock").textContent = `Il reste ${clock(left)}`;
    $("#exam-timer").classList.toggle("urgent", left <= 60);
    if (!left) submitExam(true);
  } else {
    $("#exam-clock").textContent = clock(elapsed);
  }
}
$("#exam-timer-toggle").addEventListener("click", () => {
  const hidden = !$("#exam-clock").hidden;
  $("#exam-clock").hidden = hidden;
  $("#exam-timer-toggle").textContent = hidden ? "Afficher le chrono" : "Masquer";
});

function renderExamNav() {
  const exam = state.exam;
  $("#exam-nav").innerHTML = exam.items.map((_, i) => {
    const classes = [i === exam.index ? "current" : "", exam.answers[i] !== "" ? "done" : "", exam.doubts[i] ? "doubt" : ""].join(" ");
    return `<button type="button" class="${classes.trim()}" data-exam-go="${i}" aria-label="Question ${i + 1}${exam.doubts[i] ? " (je doute)" : ""}">${i + 1}</button>`;
  }).join("");
}
$("#exam-nav").addEventListener("click", (e) => {
  const i = e.target.closest("[data-exam-go]")?.dataset.examGo;
  if (i !== undefined) { state.exam.index = Number(i); showExamItem(); }
});

function showExamItem() {
  const exam = state.exam;
  const item = exam.items[exam.index];
  const saved = exam.answers[exam.index];
  const total = exam.items.length;
  const area = $("#exam-answer");
  if (item.kind === "card") {
    $("#exam-figure").hidden = true;
    $("#exam-tag").textContent = `${exam.index + 1} / ${total} · Flashcard`;
    $("#exam-text").textContent = item.card.front;
    area.innerHTML = `<textarea id="exam-input" rows="3" placeholder="Ta réponse…"></textarea>`;
  } else {
    const q = item.question;
    $("#exam-tag").textContent = `${exam.index + 1} / ${total} · ${TYPE_LABELS[q.type] || q.type}`;
    showFigure("#exam-figure", q, exam.course.id);
    if (q.type === "texte_a_trous") {
      $("#exam-text").innerHTML = clozeHtml(q, "exam-input");
      area.innerHTML = "";
    } else if (!q.choices?.length) {
      $("#exam-text").textContent = q.question;
      area.innerHTML = `<textarea id="exam-input" rows="2" placeholder="Ta réponse…"></textarea>`;
    } else {
      $("#exam-text").textContent = q.question;
      area.innerHTML = q.choices.map((c, i) => `<label class="choice"><input type="radio" name="exam-choice" value="${i}"
        ${saved === c ? "checked" : ""}><span>${escapeHtml(c)}</span>${keyBadge(q.choices, i)}</label>`).join("");
    }
  }
  const input = $("#exam-input");
  if (input) {
    input.value = saved;
    input.addEventListener("input", () => { exam.answers[exam.index] = input.value; renderExamNav(); });
    input.focus();
  }
  $("#exam-doubt").classList.toggle("active", exam.doubts[exam.index]);
  $("#exam-doubt").setAttribute("aria-pressed", exam.doubts[exam.index]);
  $("#exam-prev").disabled = exam.index === 0;
  $("#exam-next").disabled = exam.index === total - 1;
  renderExamNav();
}
$("#exam-answer").addEventListener("change", (e) => {
  if (e.target.name !== "exam-choice") return;
  const exam = state.exam;
  exam.answers[exam.index] = exam.items[exam.index].question.choices[Number(e.target.value)];
  renderExamNav();
});
$("#exam-prev").addEventListener("click", () => { state.exam.index -= 1; showExamItem(); });
$("#exam-next").addEventListener("click", () => { state.exam.index += 1; showExamItem(); });
$("#exam-doubt").addEventListener("click", () => {
  const exam = state.exam;
  exam.doubts[exam.index] = !exam.doubts[exam.index];
  showExamItem();
});
$("#exam-submit").addEventListener("click", () => submitExam(false));

// On quitte un quiz, une révision ou un partiel en cours (menu, fil d'Ariane) : on demande d'abord.
function leaveQuestion() {
  if (state.exam?.running && !$("#view-exam").hidden) return "Quitter le partiel ? Tes réponses seront perdues.";
  if (!$("#view-quiz").hidden) return "Quitter le quiz ?";
  if (!$("#view-cards").hidden && $("#cards-done").hidden) return "Quitter la révision ?";
  return null;
}
let leaveConfirmed = false;
document.addEventListener("click", async (e) => {
  const link = e.target.closest("a[href^='#/']");
  if (!link || e.defaultPrevented) return;
  const question = !leaveConfirmed && leaveQuestion();
  leaveConfirmed = false;
  if (question) {
    // On retient le clic le temps de demander, puis on le rejoue si c'est oui
    e.preventDefault();
    e.stopImmediatePropagation();
    if (await askConfirm(question)) { leaveConfirmed = true; link.click(); }
    return;
  }
  // Quiz ou révision lancés depuis une page : son lien a la même adresse, le navigateur ne ferait rien.
  if (link.getAttribute("href") === location.hash) {
    e.preventDefault();
    route();
  }
}, true);

// ---- Rendre la copie : correction automatique, puis réponses écrites ----
async function submitExam(timeUp) {
  const exam = state.exam;
  if (!exam.running) return;
  if (!timeUp) {
    const empty = exam.answers.filter((a) => !String(a).trim()).length;
    const doubts = exam.doubts.filter(Boolean).length;
    const warn = [empty ? plural(empty, "question sans réponse", "questions sans réponse") : "",
      doubts ? plural(doubts, "question marquée « Je doute »", "questions marquées « Je doute »") : ""].filter(Boolean).join(" et ");
    if (!await askConfirm(`Rendre ta copie ?${warn ? ` Il reste ${warn}.` : ""}`, { ok: "Rendre ma copie" })) return;
  }
  exam.running = false;
  exam.duration = examElapsed();
  clearInterval(exam.tick);
  exam.results = exam.items.map((item, i) => {
    const given = String(exam.answers[i] || "").trim();
    if (!given) return { verdict: "faux", by: "auto" };
    if (item.kind === "question") {
      const q = item.question;
      if (q.choices?.length) return { verdict: given === q.answer ? "juste" : "faux", by: "auto" };
      if (typedIsRight(given, q.answer)) return { verdict: "juste", by: "auto" };
    }
    return { verdict: null, by: null };  // réponse écrite : à corriger
  });
  const written = exam.results.filter((r) => r.verdict === null).length;
  $("#exam-run").hidden = true;
  if (!written) return showExamResult();
  $("#exam-grading-text").textContent = `${timeUp ? "Temps écoulé. " : ""}${plural(written, "réponse écrite", "réponses écrites")} à corriger (flashcards et réponses courtes). `
    + "Compare chacune avec la réponse attendue.";
  $("#exam-grading-status").hidden = true;
  $("#exam-grading").hidden = false;
  showManualGrading();
  pageScroll().scrollTo(0, 0);
}

const examPrompt = (item) => (item.kind === "card" ? item.card.front : item.question.question);
const examExpected = (item) => (item.kind === "card" ? item.card.back : item.question.answer);
const examSource = (item) => (item.kind === "card" ? item.card.source : item.question.source) || "";

$("#exam-grade-ai").addEventListener("click", async () => {
  const exam = state.exam;
  const pending = exam.results.map((r, i) => (r.verdict === null ? i : -1)).filter((i) => i >= 0);
  $("#exam-grading-choice").hidden = true;
  setStatus("#exam-grading-status", `L'IA corrige ${plural(pending.length, "réponse", "réponses")}… (quelques secondes par réponse)`, true);
  try {
    const { grades } = await api("/api/partiel/grade", jsonBody("POST", {
      provider: "local", model: state.config?.local?.default_model || "",
      items: pending.map((i) => ({ question: examPrompt(exam.items[i]), expected: examExpected(exam.items[i]),
        given: exam.answers[i], source: examSource(exam.items[i]) })),
    }));
    pending.forEach((i, k) => { if (grades[k]) exam.results[i] = { verdict: grades[k].verdict, reason: grades[k].reason, by: "ai" }; });
  } catch (err) {
    setStatus("#exam-grading-status", `L'IA n'a pas pu corriger (${err.message}). Corrige toi-même ci-dessous.`, false);
  }
  if (exam.results.some((r) => r.verdict === null)) return showManualGrading();
  showExamResult();
});
$("#exam-grade-self").addEventListener("click", showManualGrading);

// Correction à la main : réponse écrite et réponse attendue côte à côte.
function showManualGrading() {
  const exam = state.exam;
  $("#exam-grading-choice").hidden = true;
  const pending = exam.results.map((r, i) => (r.verdict === null ? i : -1)).filter((i) => i >= 0);
  $("#exam-manual").innerHTML = pending.map((i) => `
    <li data-grade-item="${i}">
      <p class="q">${escapeHtml(examPrompt(exam.items[i]))}</p>
      <p>Ta réponse : <strong>${escapeHtml(exam.answers[i])}</strong></p>
      <p class="muted">Réponse attendue : ${escapeHtml(examExpected(exam.items[i]))}</p>
      <div class="filters verdicts">
        <button type="button" data-verdict="juste">Juste</button>
        <button type="button" data-verdict="partiel">À moitié</button>
        <button type="button" data-verdict="faux">Faux</button>
      </div>
    </li>`).join("");
  $("#exam-manual").hidden = false;
  $("#exam-manual-done").hidden = false;
  updateManualDone();
}
$("#exam-manual").addEventListener("click", (e) => {
  const button = e.target.closest("[data-verdict]");
  if (!button) return;
  const li = button.closest("[data-grade-item]");
  state.exam.results[li.dataset.gradeItem] = { verdict: button.dataset.verdict, by: "you" };
  li.querySelectorAll("[data-verdict]").forEach((b) => b.classList.toggle("active", b === button));
  updateManualDone();
});
function updateManualDone() {
  const left = state.exam.results.filter((r) => r.verdict === null).length;
  $("#exam-manual-done").disabled = left > 0;
  $("#exam-manual-done").textContent = left ? `Encore ${left} à corriger` : "Voir ma note";
}
$("#exam-manual-done").addEventListener("click", showExamResult);

// ---- La note sur 20 et la correction ----
const VERDICT_POINTS = { juste: 1, partiel: 0.5, faux: 0 };
const VERDICT_NAMES = { juste: "Juste", partiel: "À moitié", faux: "Faux" };

function examScore() {
  const exam = state.exam;
  const points = exam.results.reduce((n, r) => n + VERDICT_POINTS[r.verdict], 0);
  return { points, total: exam.items.length, score: Math.round((points / exam.items.length) * 200) / 10 };
}

async function showExamResult() {
  const exam = state.exam;
  $("#exam-grading").hidden = true;
  $("#exam-result").hidden = false;
  exam.filter = "all";
  renderExamResult();
  pageScroll().scrollTo(0, 0);
  if (exam.recorded) return;
  exam.recorded = true;
  // Le suivi : réponses aux questions de quiz, et les flashcards (juste = sue, à moitié, faux = à revoir).
  const byQuiz = {};
  exam.items.forEach((item, i) => {
    const verdict = exam.results[i].verdict;
    if (item.kind === "question") (byQuiz[item.quiz_id] ||= []).push({ index: item.index, correct: verdict === "juste" });
    else api(`/api/courses/${item.course_id}/cards/${item.card.id}/review`,
      jsonBody("POST", { rating: { juste: "good", partiel: "hard", faux: "again" }[verdict] })).catch(() => {});
  });
  Object.entries(byQuiz).forEach(([quizId, answers]) => api(`/api/quizzes/${quizId}/answers`, jsonBody("POST", { answers })).catch(() => {}));
  const { score, points, total } = examScore();
  try {
    exam.saved = await api(`/api/courses/${exam.course.id}/partiels`, jsonBody("POST", { score, points, total, duration: exam.duration }));
  } catch {}
}

function renderExamResult() {
  const exam = state.exam;
  const { score } = examScore();
  const count = (v) => exam.results.filter((r) => r.verdict === v).length;
  $("#exam-score").textContent = `${formatScore(score)} / 20`;
  $("#exam-summary").innerHTML = [`<span class="ok-text">${count("juste")} juste${count("juste") > 1 ? "s" : ""}</span>`,
    count("partiel") ? `${count("partiel")} à moitié` : "", `<span class="ko-text">${count("faux")} faux</span>`,
    `<span class="muted">en ${formatDuration(exam.duration)}</span>`].filter(Boolean).join(" · ");
  document.querySelectorAll("[data-exam-filter]").forEach((b) => b.classList.toggle("active", b.dataset.examFilter === exam.filter));
  const rows = exam.items.map((item, i) => ({ item, i, r: exam.results[i] }))
    .filter(({ r }) => exam.filter === "all" || r.verdict !== "juste");
  $("#exam-review").innerHTML = rows.length ? rows.map(({ item, i, r }) => {
    const given = String(exam.answers[i] || "").trim();
    const q = item.kind === "question" ? item.question : null;
    const contestable = r.by === "ai" || r.by === "you";
    return `<li class="${r.verdict === "juste" ? "ok" : r.verdict === "partiel" ? "half" : "ko"}" value="${i + 1}">
      <p class="q">${escapeHtml(examPrompt(item))}${item.kind === "card" ? ` <span class="muted small-text">· flashcard</span>` : ""}</p>
      <p class="${r.verdict === "juste" ? "given-ok" : "given-ko"}">${VERDICT_NAMES[r.verdict]} · Ta réponse : ${given ? escapeHtml(given) : "<em>pas de réponse</em>"}</p>
      ${r.verdict === "juste" && q?.choices?.length ? "" : `<p>Réponse attendue : <strong>${escapeHtml(examExpected(item))}</strong></p>`}
      ${r.reason ? `<p class="ai-reason"><span>Correction de l'IA</span>${escapeHtml(r.reason)}</p>` : ""}
      ${q?.explanation ? `<p class="muted">${escapeHtml(cleanExplanation(q.explanation))}</p>` : ""}
      ${sourceHtml(q || item.card)}
      <p class="question-tools">${explainButton({ course_id: exam.course.id, course_name: exam.course.name, question: examPrompt(item), expected: examExpected(item), given, source: examSource(item),
        correct: r.verdict === "juste", ...(item.kind === "card" ? { card_id: item.card.id } : { quiz_id: item.quiz_id, original: item.question?.question }) })}</p>
      ${contestable ? `<div class="contest"><span class="muted small-text">${r.by === "ai" ? "Pas d'accord ?" : "Changer :"}</span>
        <div class="filters verdicts">${["juste", "partiel", "faux"].map((v) =>
          `<button type="button" data-contest="${i}" data-verdict="${v}" class="${r.verdict === v ? "active" : ""}">${VERDICT_NAMES[v]}</button>`).join("")}</div></div>` : ""}
    </li>`;
  }).join("") : `<li class="empty muted">Aucune erreur : tout était juste.</li>`;
  $("#exam-redo").hidden = !exam.results.some((r) => r.verdict !== "juste");
}

document.querySelectorAll("[data-exam-filter]").forEach((b) => b.addEventListener("click", () => {
  state.exam.filter = b.dataset.examFilter;
  renderExamResult();
}));
$("#exam-review").addEventListener("click", (e) => {
  const button = e.target.closest("[data-contest]");
  if (!button) return;
  const exam = state.exam;
  const result = exam.results[button.dataset.contest];
  if (result.verdict === button.dataset.verdict) return;
  result.verdict = button.dataset.verdict;
  result.contested = true;
  renderExamResult();
  const { score, points, total } = examScore();
  if (exam.saved) api(`/api/courses/${exam.course.id}/partiels`, jsonBody("POST", { id: exam.saved.id, score, points, total })).catch(() => {});
});
$("#exam-redo").addEventListener("click", () => {
  const exam = state.exam;
  const items = exam.items.filter((_, i) => exam.results[i].verdict !== "juste");
  runSession(shuffle(items), { title: "Mes erreurs du partiel", back: `#/reviser/cours/${exam.course.id}` });
});
$("#exam-done").addEventListener("click", () => go(`#/reviser/cours/${state.exam.course.id}`));

// Clavier pendant l'épreuve : ← / → pour changer de question, 1 à 4 pour choisir une proposition.
document.addEventListener("keydown", (e) => {
  if ($("#view-exam").hidden || $("#exam-run").hidden || !state.exam?.running || document.querySelector("dialog[open]")) return;
  if (["TEXTAREA", "INPUT"].includes(e.target.tagName) && e.target.type !== "radio") return;
  if (e.key === "ArrowRight" && !$("#exam-next").disabled) { e.preventDefault(); $("#exam-next").click(); }
  else if (e.key === "ArrowLeft" && !$("#exam-prev").disabled) { e.preventDefault(); $("#exam-prev").click(); }
  else if (/^[1-9]$/.test(e.key)) document.querySelectorAll("input[name=exam-choice]")[e.key - 1]?.click();
});

// ---------- Explique-moi : l'IA réexplique à partir du passage du cours ----------
const explainPayloads = new Map();
// (désactivé : passait par l'IA locale, qui n'est plus proposée)
// « Demander à Claude » sur une question ou une carte (ratée, ou pas comprise) : l'app Claude s'ouvre avec la question,
// ta réponse, la bonne réponse et la phrase du cours déjà écrites ; tu n'as qu'à appuyer sur Entrée, puis tu peux
// continuer à lui poser des questions dans la même conversation. Pas de clé API : c'est ton abonnement Claude.
function explainButton(payload) {
  const id = `x${explainPayloads.size + 1}`;
  explainPayloads.set(id, payload);
  return `<button class="ghost small ask-claude" type="button" data-explain="${id}">${ICON_SPARK}Expliquer avec Claude</button>`;
}
const ICON_SPARK = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z"/></svg>';
// Le repère de la carte ou de la question pour pirouette_corriger (comme pirouette_relire : « c:<id> », « q:<quiz>:<empreinte> »)
async function itemRef(p) {
  if (p.card_id) return `c:${p.card_id}`;
  if (!p.quiz_id || !p.original || !crypto?.subtle) return "";
  const hash = await crypto.subtle.digest("SHA-1", new TextEncoder().encode(p.original));
  return `q:${p.quiz_id}:${[...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, "0")).join("").slice(0, 6)}`;
}
// « Expliquer avec Claude » : une seule demande qui explique ET, si besoin, clarifie la carte ou la question. Juste :
// approfondir la notion difficile ; faux : l'idée générale, plus simple ; sans réponse encore : expliquer simplement.
async function tutorRequest(p) {
  const course = p.course_name ? { name: p.course_name } : (state.courses || []).find((c) => c.id === p.course_id)
    || (state.course?.id === p.course_id ? state.course : null);
  const given = p.given && p.given !== DUNNO ? p.given : "";
  const ref = await itemRef(p);
  const ask = p.correct === true
    ? "J'ai eu juste, mais je veux comprendre plus en profondeur : explique la notion la plus complexe de cette question ou de sa réponse (le pourquoi, le mécanisme, les liens avec le reste du cours), avec un exemple précis."
    : p.correct === false
      ? `Je me suis trompé${given ? "" : " (je n'ai pas su)"} : explique-moi la notion de façon plus large et plus simple, sans entrer dans les détails — l'idée générale, à quoi elle sert, un exemple concret de la vie de tous les jours, puis un moyen de m'en souvenir${given ? ". Dis-moi en une phrase ce qui cloche dans ma réponse" : ""}.`
      : "Explique-moi simplement cette notion, avec un exemple concret et un moyen de m'en souvenir.";
  return [`Pirouette : aide-moi à comprendre une question de mon cours${course ? ` « ${course.name} »` : ""}${p.course_id ? ` (identifiant ${p.course_id})` : ""}.`,
    `Question : ${p.question}`,
    given ? `Ma réponse : ${given}` : "",
    `Réponse attendue : ${p.expected}`,
    p.source ? `Phrase du cours : « ${plainMd(p.source)} »` : "",
    `${ask} Appuie-toi sur mon cours${p.course_id ? " (pirouette_lire pour relire le passage si besoin)" : ""}. Reste court : je vais sûrement te poser d'autres questions ensuite.`,
    ref ? `Si la ${p.card_id ? "carte" : "question"} n'est pas claire hors de son contexte (renvois flous, formulation ambiguë, réponse incomplète), reformule-la aussi avec pirouette_corriger (repère ${ref}), avec les mots du cours, et dis-le-moi ; sinon n'y touche pas.` : ""]
    .filter(Boolean).join("\n");
}

document.addEventListener("click", async (e) => {
  const button = e.target.closest("[data-explain]");
  if (!button) return;
  const payload = explainPayloads.get(button.dataset.explain);
  if (!payload) return;
  const said = await sendToClaude(await tutorRequest(payload));
  button.textContent = "Ouvert dans Claude";
  if (typeof showCardToast === "function" && !$("#view-cards").hidden) showCardToast(said.split(":")[0]);
  else notify(said);
});

// ---------- Cours mis à jour : questions et cartes qui ne correspondent plus ----------
async function openOutdated() {
  const data = await api(`/api/courses/${state.course.id}/outdated`);
  state.outdated = data;
  const row = (key, title, sub) => `<li><label><input type="checkbox" data-outdated="${escapeHtml(key)}" checked>
    <span><strong>${escapeHtml(title)}</strong><small class="muted">${escapeHtml(sub)}</small></span></label></li>`;
  $("#outdated-list").innerHTML = data.questions.map((q) => row(q.key, q.question, `Question · ${q.quiz_title}`)).join("")
    + data.cards.map((c) => row(c.key, c.front, "Flashcard")).join("");
  $("#outdated-dialog").showModal();
}
$("#outdated-open").addEventListener("click", openOutdated);
$("#outdated-cancel").addEventListener("click", () => $("#outdated-dialog").close());

async function resolveOutdated(removeChecked) {
  const { questions, cards } = state.outdated;
  const checked = new Set([...document.querySelectorAll("[data-outdated]")].filter((c) => removeChecked && c.checked).map((c) => c.dataset.outdated));
  const body = {
    questions: questions.filter((q) => checked.has(q.key)).map((q) => ({ quiz_id: q.quiz_id, index: q.index })),
    cards: cards.filter((c) => checked.has(c.key)).map((c) => c.id),
    keep: [...questions, ...cards].filter((x) => !checked.has(x.key)).map((x) => x.key),
  };
  await api(`/api/courses/${state.course.id}/outdated`, jsonBody("POST", body));
  $("#outdated-dialog").close();
  state.deck = null;
  refreshCourse();
}
$("#outdated-form").addEventListener("submit", (e) => { e.preventDefault(); resolveOutdated(true); });
$("#outdated-keep").addEventListener("click", () => resolveOutdated(false));

// ---------- Semaine des partiels ----------
const dayLong = (iso) => new Date(`${iso}T00:00`).toLocaleDateString("fr-FR", { day: "numeric", month: "long" });
function daysUntil(iso) {
  return Math.round((new Date(`${iso}T00:00`) - new Date().setHours(0, 0, 0, 0)) / 86400000);
}
// « Partiels le 15 décembre · J-23 »
function examLabel(iso) {
  const days = daysUntil(iso);
  if (days <= 0 && days > -7) return "Partiels cette semaine";
  if (days <= -7) return `Partiels passés (${dayLong(iso)})`;
  return `Partiels le ${dayLong(iso)} · J-${days}`;
}

function openExamDialog({ folder = null, course = null }) {
  state.examTarget = { folder, course };
  const own = folder ? folder.exam_week : course.exam_week;
  $("#exam-date").value = own || "";
  const inherited = course && !own && course.exam?.from === "dossier" ? course.exam.date : null;
  $("#exam-inherit").hidden = !inherited;
  if (inherited) $("#exam-inherit").textContent = `Pour l'instant, cette matière suit la date de son semestre : ${dayLong(inherited)}. Une date ici la remplace pour cette matière seulement.`;
  $("#exam-dialog-text").textContent = (folder
    ? `Premier jour de la semaine de partiels pour toutes les matières du semestre « ${folder.name} ». `
    : "Indique le premier jour de ta semaine de partiels. ")
    + "Les révisions s'organisent pour que tout soit revu avant, de plus en plus souvent à l'approche, puis chaque jour pendant la semaine.";
  $("#exam-clear").hidden = !own;
  $("#exam-status").hidden = true;
  $("#exam-dialog").showModal();
}

async function saveExam(day) {
  const { folder, course } = state.examTarget;
  try {
    if (folder) await api(`/api/folders/${folder.id}`, jsonBody("PATCH", { exam_week: day }));
    else await api(`/api/courses/${course.id}/exam`, jsonBody("PUT", { date: day }));
    $("#exam-dialog").close();
    if (folder) loadCourses();
    else refreshCourse();
  } catch (err) {
    setStatus("#exam-status", err.message, false);
  }
}
$("#exam-form").addEventListener("submit", (e) => {
  e.preventDefault();
  if (!$("#exam-date").value) return setStatus("#exam-status", "Choisis une date.", false);
  saveExam($("#exam-date").value);
});
$("#exam-clear").addEventListener("click", () => saveExam(""));
$("#exam-cancel").addEventListener("click", () => $("#exam-dialog").close());
$("#course-exam").addEventListener("click", () => {
  openExamDialog({ course: state.course });
});
