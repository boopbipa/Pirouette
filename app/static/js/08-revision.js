// ---------- La voix : lire les cartes à voix haute ----------
// La voix de l'ordinateur ou du téléphone (gratuite, sans Internet). Dans l'app, si la page n'a pas accès aux voix,
// c'est Pirouette qui fait parler le Mac (say) ou Windows. Réglages (voix, vitesse) gardés sur cet appareil.
const voice = {
  on: localPref("pirouette.voice") === "1",
  name: localPref("pirouette.voiceName") || "",
  rate: Number(localPref("pirouette.voiceRate")) || 1,
  viaServer: false,
};
function localPref(key, value) {
  try {
    if (value === undefined) return localStorage.getItem(key);
    localStorage.setItem(key, value);
  } catch { /* stockage indisponible : réglage pour cette fois */ }
  return value;
}
const webVoices = () => ("speechSynthesis" in window ? speechSynthesis.getVoices() : []).filter((v) => /^fr/i.test(v.lang));
// Sans choix : une voix « améliorée » / « premium » si l'ordinateur en a une, sinon la française par défaut
function pickVoice(voices) {
  return voices.find((v) => v.name === voice.name)
    || voices.find((v) => /premium|enhanced|amélior|natural|neural/i.test(v.name) && /fr-FR/i.test(v.lang))
    || voices.find((v) => /fr-FR/i.test(v.lang) && v.default) || voices.find((v) => /fr-FR/i.test(v.lang)) || voices[0];
}
function speak(text) {
  stopSpeaking();
  const clean = plainMd(text || "").replace(/\s+/g, " ").trim();
  if (!clean) return;
  const voices = webVoices();
  if (voices.length) {
    const u = new SpeechSynthesisUtterance(clean);
    u.voice = pickVoice(voices);
    u.lang = u.voice?.lang || "fr-FR";
    u.rate = voice.rate;
    speechSynthesis.speak(u);
    return;
  }
  voice.viaServer = true;
  api("/api/speak", jsonBody("POST", { text: clean, rate: voice.rate })).catch(() => {});
}
function stopSpeaking() {
  if ("speechSynthesis" in window) speechSynthesis.cancel();
  if (voice.viaServer) { voice.viaServer = false; api("/api/speak", { method: "DELETE" }).catch(() => {}); }
}
// La face visible de la carte en cours : la question, ou la réponse une fois retournée
function speakCard() {
  const s = state.session, item = s?.items[s.index];
  if (item?.kind !== "card") return;
  speak(s.flipped ? item.card.back : item.card.front);
}
function setVoiceOn(on) {
  voice.on = on;
  localPref("pirouette.voice", on ? "1" : "0");
  renderVoiceButton();
  if (on) speakCard(); else stopSpeaking();
}
function renderVoiceButton() {
  const b = $("#voice-toggle");
  b.classList.toggle("on", voice.on);
  b.setAttribute("aria-pressed", String(voice.on));
  b.title = voice.on ? "Lecture à voix haute activée (L : relire la carte)" : "Lire les cartes à voix haute (L)";
}
// Le bouton rend la main tout de suite : sinon Espace (retourner la carte) le recliquerait
$("#voice-toggle").addEventListener("click", (e) => { setVoiceOn(!voice.on); e.currentTarget.blur(); $("#flashcard").focus(); });
renderVoiceButton();
// Réglages : la voix et la vitesse
function renderVoiceSettings() {
  const voices = webVoices();
  $("#voice-name-row").hidden = !voices.length;
  const chosen = pickVoice(voices);
  $("#voice-name").innerHTML = voices.map((v) => `<option value="${escapeHtml(v.name)}"${v === chosen ? " selected" : ""}>${escapeHtml(v.name)}${/fr-FR/i.test(v.lang) ? "" : ` (${escapeHtml(v.lang)})`}</option>`).join("");
  $("#voice-rate").value = String(voice.rate);
  $("#voice-on").checked = voice.on;
}
if ("speechSynthesis" in window) speechSynthesis.addEventListener?.("voiceschanged", renderVoiceSettings);
$("#voice-on").addEventListener("change", (e) => setVoiceOn(e.target.checked));
$("#voice-name").addEventListener("change", (e) => { voice.name = localPref("pirouette.voiceName", e.target.value); });
$("#voice-rate").addEventListener("input", (e) => { voice.rate = Number(localPref("pirouette.voiceRate", e.target.value)); });
$("#voice-test").addEventListener("click", () => speak("Qu'est-ce que la pulpe dentaire ? Un tissu conjonctif lâche, au cœur de la dent."));

// La citation du cours redit-elle la réponse ? (presque tous ses mots sont déjà au verso, ou l'inverse)
function repeatsAnswer(source, answer) {
  const words = (t) => new Set(normalize(plainMd(t)).split(" ").filter((w) => w.length > 2));
  const a = words(source), b = words(answer);
  if (!a.size || !b.size) return false;
  const shared = [...a].filter((w) => b.has(w)).length;
  return shared / a.size >= 0.8 || (shared / b.size >= 0.9 && a.size <= b.size * 1.4);
}

// La carte glisse doucement vers sa nouvelle place quand ce qu'il y a autour change (zone « Écrire » qui apparaît,
// correction qui s'affiche), au lieu de sauter d'un coup
function glideCard(change) {
  const table = document.querySelector("#card-stage .tcg-table");
  if (!table || table.offsetParent === null || matchMedia("(prefers-reduced-motion: reduce)").matches) return change();
  const before = table.getBoundingClientRect().top;
  const out = change();
  const delta = before - table.getBoundingClientRect().top;
  if (Math.abs(delta) > 1) {
    table.animate([{ transform: `translateY(${delta}px)` }, { transform: "translateY(0)" }],
      { duration: 340, easing: "cubic-bezier(.22, .8, .24, 1)" });
  }
  return out;
}

// `deal` : la carte arrive en étant distribuée (nouvelle carte). Changer de mode (Retourner / Écrire) garde la
// même carte en place : pas de nouveau tirage.
function showCard(deal = true) {
  const s = state.session;
  const { card } = s.items[s.index];
  const typing = cardMode() === "type";
  $("#flashcard").classList.remove("flipped");
  dressCard(card, s, deal);
  $("#card-front").textContent = card.front;
  $("#card-back").textContent = card.back;
  if (card.mask && card.figure) {  // schéma à trous : la zone cachée au recto, révélée au verso avec sa réponse
    const zone = (cls) => `<span class="occl-view"><img src="${figureUrl(s.items[s.index].course_id, card.figure)}" alt="Schéma" draggable="false">
      <i class="occl-mask ${cls}" style="left:${card.mask.x * 100}%;top:${card.mask.y * 100}%;width:${card.mask.w * 100}%;height:${card.mask.h * 100}%">${cls === "hide" ? "?" : ""}</i></span>`;
    $("#card-front").innerHTML = `${zone("hide")}<span class="occl-q">${escapeHtml(card.front)}</span>`;
    $("#card-back").innerHTML = `${zone("show")}<span class="occl-a">${escapeHtml(card.back)}</span>`;
  }
  $("#card-back-question").textContent = card.front;
  // La phrase du cours sous la réponse : seulement si elle apporte quelque chose (pas une copie du verso)
  $("#card-source").innerHTML = card.source && !repeatsAnswer(card.source, card.back) ? `« ${escapeHtml(plainMd(card.source))} »` : "";
  $("#card-front-hint").textContent = typing ? "Écris ta réponse ci-dessous" : "";
  $("#typed-area").hidden = !typing;
  $("#typed-answer").value = "";
  $("#typed-answer").disabled = false;
  $("#typed-result").hidden = true;
  $("#ratings").hidden = false;
  $("#ratings").classList.add("locked");  // les deux boutons attendent que la réponse soit vue
  $("#ratings").classList.toggle("typing", typing);  // en mode Écrire, on répond d'abord (pas de « Retourner »)
  renderKeyHints();
  (typing ? $("#typed-answer") : $("#flashcard")).focus();
  if (voice.on) speakCard();
}

// ---- La carte à collectionner : rareté (d'après ta progression), numéro, pile, tirage ----
function cardRarity(card) {
  if (card.status === "known" || (card.interval || 0) >= 21) return { cls: "holo", label: "★ Acquise" };
  if ((card.reviews || 0) > 0) return { cls: "rare", label: "◆◆ En cours" };
  return { cls: "", label: "◇ Nouvelle" };
}

// « Chapitre 1 — Comment débuter » → « Chapitre 1 » (aussi Partie II, Section 3…) ; sinon le titre tel quel
function shortChapter(title) {
  if (!title) return "";
  const m = /^\s*((?:chapitre|chap\.?|partie|section|le[çc]on|s[ée]ance|module|th[èe]me|unit[ée]|cours|cm|td)\s*n?°?\s*[0-9IVXLC]+[a-z]?)(?=$|[\s:.,—–-])/i.exec(title);
  return m ? m[1] : title;
}

function dressCard(card, s, deal = true) {
  const el = $("#flashcard");
  const rarity = cardRarity(card);
  // La nouvelle carte repart du centre d'un coup (pas de retour animé depuis le bord de l'écran)
  el.style.transition = "none";
  unzoomCard();
  el.classList.remove("rare", "holo", "fly-again", "fly-good", "dragging", "thrown");
  ["--dx", "--dy", "--dr"].forEach((v) => el.style.removeProperty(v));
  void el.offsetWidth;
  el.style.transition = "";
  leanCard(0);
  if (rarity.cls) el.classList.add(rarity.cls);
  const item = s.items[s.index];
  // En haut : le chapitre en court (« Chapitre 1 ») ; en bas : le nom du cours (comme l'extension d'une carte)
  const set = shortChapter(card.scope?.[0]) || item.course_name || "Flashcard";
  document.querySelectorAll("[data-card-course]").forEach((e) => { e.textContent = item.course_name || "Pirouette"; });
  const pad = (n) => String(n).padStart(3, "0");
  document.querySelectorAll("[data-card-set]").forEach((e) => { e.textContent = set; });
  document.querySelectorAll("[data-card-rarity]").forEach((e) => { e.textContent = rarity.label; });
  document.querySelectorAll("[data-card-number]").forEach((e) => { e.textContent = `${pad(s.index + 1)}/${pad(s.items.length)}`; });
  const size = (text) => (text.length > 160 ? "very-long" : text.length > 70 ? "long" : "");
  document.querySelector(".flashcard-front .tcg-art").className = `tcg-art ${size(card.front)}`;
  document.querySelector(".flashcard-back .tcg-art").className = `tcg-art tcg-answer ${size(card.back)}`;
  // Cartes restantes dans la pile, derrière (au plus 3 dessinées)
  const left = s.items.slice(s.index + 1).filter((i) => i.kind === "card").length;
  $("#tcg-pile").dataset.left = String(Math.min(left, 3));
  el.classList.remove("dealing");
  if (!deal) return;
  void el.offsetWidth;  // relance l'animation de tirage
  el.classList.add("dealing");
}
$("#flashcard").addEventListener("animationend", (e) => {
  if (e.animationName === "tcg-deal") $("#flashcard").classList.remove("dealing");
});

// Relief : la carte s'incline sous la souris, avec un reflet (holographique pour les cartes acquises).
// On suit la souris sur la table, par rapport à la place de la carte à plat : inclinée, la carte déborde ou rentre
// un peu, et suivre la carte elle-même la faisait trembler (la souris sortait et rentrait sans cesse sur un coin).
function flattenCard() {
  const el = $("#flashcard");
  el.classList.remove("tilting");
  el.style.setProperty("--sx", "0px");
  el.style.setProperty("--sy", "0px");
  el.style.setProperty("--rx", "0deg");
  el.style.setProperty("--ry", "0deg");
}
$(".tcg-table").addEventListener("pointermove", (e) => {
  if (e.pointerType === "touch" || swipe.moved && swipe.x !== null || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const el = $("#flashcard");
  if (el.classList.contains("zoomed")) return;  // zoomée : la carte reste à plat, pour bien la lire
  const table = el.offsetParent.getBoundingClientRect();
  const x = (e.clientX - table.left - el.offsetLeft) / el.offsetWidth;
  const y = (e.clientY - table.top - el.offsetTop) / el.offsetHeight;
  if (x < 0 || x > 1 || y < 0 || y > 1) return flattenCard();
  el.classList.add("tilting");
  // Près des bords, l'inclinaison s'efface en douceur : en entrant par un bord (ou en sortant), la carte ne saute plus
  // d'un coup de plat à penchée, que la souris vienne du centre ou de l'extérieur.
  const edge = Math.min(1, Math.min(x, 1 - x, y, 1 - y) / 0.14);
  el.style.setProperty("--ry", `${(x - 0.5) * 16 * edge}deg`);
  el.style.setProperty("--rx", `${(0.5 - y) * 14 * edge}deg`);
  el.style.setProperty("--mx", `${x * 100}%`);
  el.style.setProperty("--my", `${y * 100}%`);
  el.style.setProperty("--sx", `${(0.5 - x) * 30 * edge}px`);
  el.style.setProperty("--sy", `${(0.5 - y) * 22 * edge}px`);
});
// Zoom : pincer sur le trackpad, la souris sur la carte (Safari : événements « gesture », sinon molette + ctrl).
// Plafonné pour que la carte tienne dans la fenêtre (et ne soit jamais floue ou trop grosse pour se lire).
const ZOOM_MAX = 2.6;
// Comme dans Photos : la carte suit les doigts (une mise à jour par image), passe à plat dès le début du geste (et non
// à un seuil : c'est ce va-et-vient qui la faisait trembler), et le reste s'efface au fil du zoom.
const zoomNow = () => Number($("#flashcard").style.getPropertyValue("--zoom")) || 1;
function beginZoom() {
  const el = $("#flashcard");
  el.style.setProperty("--rx", "0deg");
  el.style.setProperty("--ry", "0deg");
  el.classList.remove("tilting");  // la carte revient ensuite à sa taille en douceur (pas au rythme rapide de l'inclinaison)
  el.classList.add("zooming", "zoomed");
  document.body.classList.add("card-zoomed", "zoom-live");
}
function zoomCard(next) {
  zoomCard.target = next;
  if (zoomCard.frame) return;
  zoomCard.frame = requestAnimationFrame(() => {
    zoomCard.frame = 0;
    const el = $("#flashcard");
    // Taille et place sans le zoom en cours (la carte peut être en pleine animation)
    const top = el.offsetParent.getBoundingClientRect().top + el.offsetTop;
    const room = Math.min((innerHeight - 40) / el.offsetHeight, (innerWidth - 24) / el.offsetWidth, ZOOM_MAX);
    const z = Math.max(1, Math.min(zoomCard.target, Math.max(1, room)));
    el.style.setProperty("--zoom", z.toFixed(4));
    // Zoomée, la carte grandit vers le milieu de la fenêtre (et non plus seulement vers le bas)
    const middle = innerHeight / 2 - (top + el.offsetHeight * z / 2);
    el.style.setProperty("--zy", `${(middle * Math.min(1, (z - 1) / 0.3)).toFixed(1)}px`);
    document.body.style.setProperty("--zp", Math.min(1, (z - 1) / 0.35).toFixed(3));
  });
}
function endZoom() {
  document.body.classList.remove("zoom-live");
  $("#flashcard").classList.remove("zooming");
  if (zoomNow() < 1.04) unzoomCard();  // à peine zoomée : elle reprend doucement sa place
}
function unzoomCard() {
  const el = $("#flashcard");
  cancelAnimationFrame(zoomCard.frame);
  zoomCard.frame = 0;
  zoomCard.target = 1;
  el.style.setProperty("--zoom", "1");
  el.style.setProperty("--zy", "0px");
  el.classList.remove("zoomed", "zooming");
  document.body.classList.remove("card-zoomed", "zoom-live");
  document.body.style.setProperty("--zp", "0");
}
let gestureStart = 1;
$("#flashcard").addEventListener("gesturestart", (e) => {
  e.preventDefault();
  gestureStart = zoomNow();
  beginZoom();
});
$("#flashcard").addEventListener("gesturechange", (e) => { e.preventDefault(); zoomCard(gestureStart * e.scale); });
$("#flashcard").addEventListener("gestureend", (e) => { e.preventDefault(); endZoom(); });
$("#flashcard").addEventListener("wheel", (e) => {
  if (!e.ctrlKey) return;  // pincer = molette + ctrl (Chrome, Firefox) ; la molette seule fait défiler la page
  e.preventDefault();
  if (!document.body.classList.contains("zoom-live")) { beginZoom(); zoomCard.target = zoomNow(); }
  zoomCard((zoomCard.target || zoomNow()) * Math.exp(-e.deltaY / 100));
  clearTimeout(zoomCard.idle);  // le geste fini, la carte reprend ses petites animations
  zoomCard.idle = setTimeout(endZoom, 160);
}, { passive: false });
$("#focus-close").addEventListener("click", () => quitByKey());
$("#zoom-veil").addEventListener("click", () => unzoomCard());
$(".tcg-table").addEventListener("pointerleave", () => {
  unzoomCard();
  flattenCard();
});

function showCardToast(text) {
  const toast = $("#tcg-toast");
  toast.hidden = true;
  toast.textContent = text;
  void toast.offsetWidth;
  toast.hidden = false;
  clearTimeout(showCardToast.timer);
  showCardToast.timer = setTimeout(() => { toast.hidden = true; }, 1100);
}

// Retourne la carte ; un nouveau clic la remet côté question (et ainsi de suite).
function flipCard() {
  const s = state.session;
  if (!s || s.items[s.index]?.kind !== "card") return;
  if (cardMode() === "type" && !s.checked) return checkTyped();
  s.flipped = !s.flipped;
  $("#flashcard").classList.toggle("flipped", s.flipped);
  if (voice.on) speakCard();
  if (!s.revealed && (s.frontier == null || s.redo)) {  // en relecture, on peut retourner la carte, pas la noter de nouveau
    s.revealed = true;
    showRatings();
  }
}

function showRatings(suggested = null) {
  document.querySelectorAll("#ratings [data-rating]").forEach((b) => b.classList.toggle("suggested", b.dataset.rating === suggested));
  $("#ratings").hidden = false;
  $("#ratings").classList.remove("locked");
}

// ---- Mode « j'écris la réponse » : comparaison souple avec le verso ----
const FILLER_WORDS = new Set(("le la les l un une des du de d au aux a à en et ou est sont qui que qu ce ces cette se "
  + "sa son ses leur leurs par pour sur dans avec il elle ils elles on ne pas plus y the of and to in is "
  + "tout toute tous toutes long cours très aussi ainsi alors donc mais comme lors entre chez sans sous vers peut "
  + "être etre fait font ont avoir c s cela ça celui celle ceux elles-mêmes même mêmes leur afin").split(" "));

function answerWords(text) {
  return normalize(text).split(" ").filter((w) => w.length > 1 && !FILLER_WORDS.has(w));
}
const stem = (w) => w.slice(0, 6);

// Part des mots importants de la réponse attendue qu'on retrouve dans la réponse écrite. Deux mots vont ensemble
// s'ils ont le même début (« fabriquent » / « fabrique ») ou si l'un commence par l'autre (« dent » / « dentine »).
const sameWord = (a, b) => stem(a) === stem(b) || (Math.min(a.length, b.length) >= 4 && (a.startsWith(b) || b.startsWith(a)));
function compareAnswer(given, expected) {
  const said = answerWords(given);
  const wanted = [...new Set(answerWords(expected))];
  if (!wanted.length) return { score: looselyEqual(given, expected) ? 1 : 0, found: new Set() };
  const found = new Set(wanted.filter((w) => said.some((x) => sameWord(w, x))));
  return { score: found.size / wanted.length, found };
}

function highlightFound(expected, found) {
  return escapeHtml(expected).replace(/[\p{L}\p{N}]+/gu, (word) => {
    const key = normalize(word);
    return key.length > 1 && found.has(key) ? `<mark>${word}</mark>` : word;
  });
}

function checkTyped() { return glideCard(checkTypedNow); }
function checkTypedNow() {
  const s = state.session;
  const given = $("#typed-answer").value.trim();
  if (!given) return $("#typed-answer").focus();
  const { card } = s.items[s.index];
  const { score, found } = compareAnswer(given, card.back);
  const verdict = score >= 0.7 ? "right" : score >= 0.4 ? "close" : "wrong";
  s.checked = { given, verdict };
  s.flipped = s.revealed = true;
  $("#typed-answer").disabled = true;
  $("#flashcard").classList.add("flipped");
  if (voice.on) speakCard();
  $("#card-back").innerHTML = highlightFound(card.back, found);
  const box = $("#typed-result");
  box.className = `typed-result ${verdict}`;
  box.innerHTML = `<strong>${{ right: "✓ C'est juste !", close: "≈ Presque", wrong: "✗ Pas tout à fait" }[verdict]}</strong>
    <span class="muted">${Math.round(score * 100)} % des mots importants de la réponse (surlignés sur la carte). À toi de juger :</span>`;
  box.hidden = false;
  showRatings({ right: "good", wrong: "again" }[verdict] || null);
  $("#ratings .suggested")?.focus();
}

$("#typed-check").addEventListener("click", checkTyped);
$("#typed-answer").addEventListener("keydown", (e) => {
  if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); e.stopPropagation(); checkTyped(); }
});

function rateCard(rating, { thrown = false } = {}) {
  const s = state.session;
  const item = s?.items[s.index];
  if (!item || item.kind !== "card" || !s.revealed || (s.frontier != null && !s.redo)) return;
  if (s.leaving) return;
  const { card } = item;
  const before = cardRarity(card).cls;
  s.results.push({ kind: "card", item, rating, given: s.checked?.given || "" });
  api(`/api/courses/${item.course_id}/cards/${card.id}/review`, jsonBody("POST", { rating }))
    .then((updated) => {
      Object.assign(card, updated);
      const own = state.deck?.course_id === item.course_id && state.deck.cards.find((c) => c.id === card.id);
      if (own && own !== card) Object.assign(own, updated);
      if (before !== "holo" && cardRarity(card).cls === "holo") showCardToast("★ Carte acquise !");
    })
    .catch(() => {});
  // La carte part (à gauche : ratée, à droite : sue), puis la suivante est tirée de la pile
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return nextItem();
  s.leaving = true;
  const el = $("#flashcard");
  leanCard(rating === "good" ? 1 : -1);
  if (thrown) {
    // Lancée à la souris : elle continue sa course depuis là où on l'a lâchée, sans s'arrêter
    const dir = rating === "good" ? 1 : -1;
    el.classList.remove("tilting", "dealing");
    el.classList.add("thrown");
    el.classList.remove("dragging");
    el.style.setProperty("--dx", `${dir * (innerWidth * 0.75 + 200)}px`);
    el.style.setProperty("--dy", `${(parseFloat(el.style.getPropertyValue("--dy")) || 0) + 40}px`);
    el.style.setProperty("--dr", `${dir * 28}deg`);
    setTimeout(() => {
      s.leaving = false;
      if (state.session === s) nextItem();
    }, 300);
    return;
  }
  el.classList.remove("tilting", "dealing", "dragging");
  el.classList.add(`fly-${rating}`);
  setTimeout(() => {
    s.leaving = false;
    el.classList.remove(`fly-${rating}`);
    if (state.session === s) nextItem();
  }, 360);
}
$("#ratings").addEventListener("click", (e) => {
  if (e.target.closest("#rating-flip")) return flipCard();
  const button = e.target.closest("[data-rating]");
  if (!button) return;
  if ($("#ratings").classList.contains("locked")) return flipCard();  // réponse pas encore vue : on la montre
  rateCard(button.dataset.rating);
});

// ---- Glisser la carte : à droite « Je savais », à gauche « Je ne savais pas » (comme Tinder) ----
// Plus la carte penche d'un côté, plus la lumière de ce côté s'allume et plus son bouton grandit et se colore.
function leanCard(lean) {
  const l = Math.max(-1, Math.min(1, lean));
  const stage = $("#card-stage");
  stage.style.setProperty("--lean-left", String(Math.max(0, -l)));
  stage.style.setProperty("--lean-right", String(Math.max(0, l)));
  document.querySelector("#ratings .again").classList.toggle("full", l <= -1);
  document.querySelector("#ratings .good").classList.toggle("full", l >= 1);
}
const SWIPE_AT = 110;  // pixels à parcourir pour lancer la carte
const swipe = { x: null, y: 0, dx: 0, moved: false };
$("#flashcard").addEventListener("pointerdown", (e) => {
  const s = state.session;
  if (e.button !== 0 || !s || s.leaving || s.items[s.index]?.kind !== "card") return;
  Object.assign(swipe, { x: e.clientX, y: e.clientY, dx: 0, moved: false, id: e.pointerId });
});
$("#flashcard").addEventListener("pointermove", (e) => {
  if (swipe.x === null || e.pointerId !== swipe.id) return;
  const s = state.session;
  let dx = e.clientX - swipe.x;
  if (!swipe.moved && Math.abs(dx) < 6) return;
  if (!swipe.moved) { swipe.moved = true; $("#flashcard").setPointerCapture(e.pointerId); window.getSelection().removeAllRanges(); }
  if (!s.revealed) dx *= 0.25;  // réponse pas encore vue : la carte résiste
  swipe.dx = dx;
  const el = $("#flashcard");
  el.classList.remove("tilting");
  el.classList.add("dragging");
  el.style.setProperty("--dx", `${dx}px`);
  el.style.setProperty("--dy", `${(e.clientY - swipe.y) * 0.25}px`);
  el.style.setProperty("--dr", `${dx / 16}deg`);
  if (s.revealed) leanCard(dx / SWIPE_AT);
});
function endSwipe() {
  if (swipe.x === null) return;
  const { dx, moved } = swipe;
  swipe.x = null;
  if (!moved) return;
  swipe.justDragged = true;  // le clic qui suit le glisser ne retourne pas la carte
  setTimeout(() => { swipe.justDragged = false; }, 0);
  const s = state.session;
  const el = $("#flashcard");
  if (s?.revealed && Math.abs(dx) >= SWIPE_AT) return rateCard(dx > 0 ? "good" : "again", { thrown: true });
  // Un clic qui a un peu bougé (pavé tactile, souris) : c'est un clic, la carte se retourne
  if (!s?.revealed && Math.abs(dx) <= 30) flipCard();
  else if (!s?.revealed) showCardToast("Retourne d'abord la carte");
  el.classList.remove("dragging");
  ["--dx", "--dy", "--dr"].forEach((v) => el.style.removeProperty(v));
  leanCard(0);
}
$("#flashcard").addEventListener("pointerup", endSwipe);
$("#flashcard").addEventListener("pointercancel", endSwipe);

// Deux doigts sur le trackpad (défilement horizontal) : la carte suit les doigts. Réponse vue : à droite « Je savais »,
// à gauche « Je ne savais pas ». Pas encore vue : un glissement la retourne. Un geste = une action (l'élan est ignoré).
// Après une action, l'élan du trackpad (le Mac continue d'envoyer des mouvements une à deux secondes) est ignoré tant
// qu'il dure : sinon il retournait, ou notait, la carte suivante.
const padSwipe = { dx: 0, done: false, idle: 0, lockUntil: 0 };
const lockPad = (ms = 900) => { padSwipe.lockUntil = Date.now() + ms; };
$("#view-cards").addEventListener("wheel", (e) => {
  const s = state.session, item = s?.items[s.index];
  if (e.ctrlKey || Math.abs(e.deltaX) <= Math.abs(e.deltaY) && !padSwipe.dx) return;  // défilement vertical : rien à voir
  if (Date.now() < padSwipe.lockUntil) {
    // L'élan continue : on attend qu'il se taise (300 ms sans mouvement) avant d'écouter un nouveau geste
    e.preventDefault();
    padSwipe.lockUntil = Math.max(padSwipe.lockUntil, Date.now() + 300);
    return;
  }
  if (item?.kind !== "card" || s.leaving || swipe.x !== null || $("#cards-done").hidden === false) return;
  e.preventDefault();
  const el = $("#flashcard");
  const reset = () => {
    padSwipe.dx = 0;
    padSwipe.done = false;
    if (state.session?.leaving) return;
    el.classList.remove("dragging");
    ["--dx", "--dy", "--dr"].forEach((v) => el.style.removeProperty(v));
    leanCard(0);
  };
  clearTimeout(padSwipe.idle);
  padSwipe.idle = setTimeout(reset, 180);  // le geste (et son élan) fini, on repart de zéro
  if (padSwipe.done) return;
  padSwipe.dx -= e.deltaX;  // doigts vers la droite = deltaX négatif
  let dx = padSwipe.dx;
  if (!s.revealed) {
    if (Math.abs(dx) >= 70) { reset(); padSwipe.done = true; lockPad(); return flipCard(); }
    dx *= 0.35;
  }
  el.classList.remove("tilting");
  el.classList.add("dragging");
  el.style.setProperty("--dx", `${dx}px`);
  el.style.setProperty("--dr", `${dx / 16}deg`);
  if (!s.revealed) return;
  leanCard(dx / SWIPE_AT);
  if (Math.abs(dx) >= SWIPE_AT) {
    padSwipe.done = true;
    lockPad();
    rateCard(dx > 0 ? "good" : "again", { thrown: true });
  }
}, { passive: false });


function nextItem() {
  const s = state.session;
  // Une question finie glisse doucement vers la gauche avant la suite (les cartes, elles, sont lancées)
  const leaving = s.items[s.index]?.kind === "question" && !$("#question-stage").hidden && !reducedMotion();
  if (leaving) {
    if (s.sliding) return;
    s.sliding = true;
    $("#question-stage").classList.add("stage-out");
    setTimeout(() => {
      $("#question-stage").classList.remove("stage-out");
      s.sliding = false;
      if (state.session === s) advance(s);
    }, 170);
    return;
  }
  advance(s);
}
function advance(s) {
  s.index += 1;
  if (s.frontier != null) {  // une réponse changée en relisant : on continue la relecture jusqu'à là où on en était
    s.redo = false;
    if (s.index < s.frontier || (s.index === s.frontier && resultOf(s, s.items[s.index]))) return showPastAnswer();
    s.frontier = null;
  }
  if (s.index < s.items.length) showItem();
  else finishSession();
}
const reducedMotion = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
// Ce qui arrive glisse depuis la droite, en fondu : questions de quiz, et la carte qui suit une question
function slideIn(el) {
  if (reducedMotion()) return;
  el.classList.remove("stage-in");
  void el.offsetWidth;
  el.classList.add("stage-in");
}

// ---- Questions de quiz dans la séance ----
function showSessionQuestion(item) {
  const q = item.question;
  $("#sq-type").textContent = (TYPE_LABELS[q.type] || q.type) + (q.kind === "cours" ? " · Question de cours" : "");
  $("#sq-text").textContent = q.question;
  showFigure("#sq-figure", q, item.course_id);
  $("#sq-feedback").hidden = true;
  $("#sq-validate").hidden = false;
  $("#sq-dunno").hidden = !isTyped(q);
  $("#sq-next").hidden = true;
  const area = $("#sq-answers");
  if (q.type === "texte_a_trous") {
    $("#sq-text").innerHTML = clozeHtml(q, "sq-short");
    area.innerHTML = "";
    $("#sq-short").focus();
  } else if (!q.choices?.length) {
    area.innerHTML = `<textarea id="sq-short" rows="2" placeholder="Ta réponse…"></textarea>`;
    $("#sq-short").focus();
  } else {
    area.innerHTML = q.choices.map((c, i) => `
      <label class="choice"><input type="radio" name="sq-choice" value="${i}"><span>${escapeHtml(c)}</span>${keyBadge(q.choices, i)}</label>`).join("");
  }
}

// ---- Apprendre pas à pas (Réglages › Révisions) ----
// Étape 1 : une carte jamais vue, ou ratée la dernière fois, arrive en QCM (sa réponse parmi celles d'autres cartes) :
// on la reconnaît. Étape 2 : la carte normale (retourner ou écrire) : on la retrouve seul. Une question de QCM réussie
// deux fois de suite revient sans les choix (réponse à écrire). Rien à regénérer : les choix viennent des autres cartes.
function learnStage(item, s) {
  if (!state.progressive || (s.frontier != null && !s.redo)) return null;
  if (item.kind === "card") {
    const card = item.card;
    if (card.mask) return null;  // un schéma à trous se voit sur le schéma, pas en QCM
    // Une séance de flashcards seulement reste en flashcards : le QCM d'abord, c'est pour les quiz mélangés
    if (!s.items.some((x) => x.kind === "question")) return null;
    if (card.reviews && card.last_rating !== "again") return null;
    const pool = (list) => [...new Set(list.filter((x) => x.kind === "card" && x.card.id !== card.id).map((x) => x.card.back)
      .filter((b) => b && b !== card.back))];
    // Les mauvaises réponses choisies par Pirouette (même chapitre, même longueur, sans redire la question) ;
    // sinon, d'autres cartes de la séance
    let others = (item.decoys || []).filter((b) => b && b !== card.back);
    if (others.length < 2) others = pool(s.items.filter((x) => x.course_id === item.course_id));
    if (others.length < 2) return null;
    const choices = shuffle([card.back, ...(item.decoys?.length >= 2 ? others : shuffle(others)).slice(0, 3)]);
    return { kind: "card-choice", label: "QCM", question: { type: "qcm", question: card.front, choices, answer: card.back, source: card.source } };
  }
  const q = item.question, st = item.stat || {};
  if (q?.type === "qcm" && q.choices?.length && (st.right || 0) >= 2 && st.last === true) {
    return { kind: "typed", label: "Réponse courte", question: { ...q, type: "reponse_courte", choices: [] } };
  }
  return null;
}
// Une carte en QCM : juste → « à moitié » (reconnue, elle revient vite en flashcard), faux → « je ne savais pas »
function recordCardChoice(item, correct, given = "") {
  // Pour la mémoire, une carte reconnue parmi des choix compte « à moitié » (elle revient vite, à retrouver seul) ;
  // pour toi, c'est une bonne réponse : la séance et la correction la comptent juste
  const rating = correct ? "hard" : "again";
  state.session.results.push({ kind: "card", item, rating: correct ? "good" : "again", given, choice: true,
    question: state.session.stage?.question });  // le QCM tel qu'il a été posé : la relecture le remontre
  api(`/api/courses/${item.course_id}/cards/${item.card.id}/review`, jsonBody("POST", { rating }))
    .then((updated) => Object.assign(item.card, updated)).catch(() => {});
}

function recordSessionAnswer(item, given, correct) {
  state.session.results.push({ kind: "question", item, given, correct });
  // Réponse changée après un retour en arrière : l'ancienne ne compte plus
  const replaces = item.replaces;
  delete item.replaces;
  api(`/api/quizzes/${item.quiz_id}/answers`, jsonBody("POST", { answers: [{ index: item.index, correct,
    ...(replaces === undefined ? {} : { replaces }) }] })).catch(() => {});
}

// « Précédent » : on revoit la carte ou la question d'avant avec sa réponse et la correction, sans pouvoir y
// répondre de nouveau (le suivi n'est donc compté qu'une fois, et la séance n'est pas faussée). « Suivant » avance
// jusqu'à la question où on en était. `s.frontier` : là où on en était ; tant qu'il est noté, on ne fait que relire.
const resultOf = (s, item) => s.results.find((r) => r.item === item);
function sessionBack() {
  const s = state.session;
  if (!s || s.index === 0 || s.leaving || s.sliding) return;
  if (s.frontier == null) s.frontier = s.index;
  s.index -= 1;
  showPastAnswer();
}
function showPastAnswer() {
  const s = state.session;
  const item = s.items[s.index];
  const r = resultOf(s, item);
  showItem();
  $("#cards-counter").textContent = `${s.index + 1} / ${s.items.length} · relecture`;
  $("#sq-keys").hidden = $("#card-keys").hidden = true;  // pas de suppression en relisant : les rangs ne bougent pas
  if (item.kind === "card" && r?.choice && r.question) {  // une carte posée en QCM : on remontre ce QCM, répondu
    s.stage = { kind: "card-choice", question: r.question };
    $("#card-stage").hidden = true;
    $("#question-stage").hidden = false;
    $("#session-mode").hidden = true;
    showSessionQuestion({ ...item, question: r.question });
  }
  if (item.kind === "question" || (item.kind === "card" && r?.choice && r.question)) {
    const q = item.kind === "card" ? r.question : (s.stage?.question || item.question);
    const area = $("#sq-answers");
    area.querySelectorAll("input, textarea").forEach((x) => { x.disabled = true; });
    if (q.choices?.length) {
      area.querySelectorAll(".choice").forEach((label, i) => {
        if (q.choices[i] === q.answer) label.classList.add("right");
        else if (r && q.choices[i] === r.given) label.classList.add("wrong");
        if (r && q.choices[i] === r.given) label.querySelector("input").checked = true;
      });
    } else if ($("#sq-short")) $("#sq-short").value = r && r.given !== DUNNO ? r.given : "";
    const mine = !r ? "" : r.given === DUNNO ? "<p><strong>Tu avais répondu :</strong> je ne sais pas</p>"
      : !q.choices?.length ? `<p><strong>Tu avais répondu :</strong> ${escapeHtml(r.given)}</p>` : "";
    const wasRight = r ? (r.kind === "card" ? r.rating === "good" || r.rating === "easy" : r.correct) : false;
    sessionFeedback(q, Boolean(wasRight), `${mine}<p><strong>Réponse attendue :</strong> ${escapeHtml(q.answer)}</p>`);
    $("#sq-next").hidden = true;
  } else {
    s.revealed = false;
    s.flipped = true;
    $("#flashcard").classList.add("flipped");
    $("#ratings").hidden = true;
    $("#typed-area").hidden = true;
  }
  $("#peek-text").textContent = !r ? "Pas encore de réponse"
    : r.kind === "card" && r.choice ? (r.rating === "good" ? "Tu avais bon" : "Tu t'étais trompé")
    : r.kind === "card" ? `Tu avais répondu : ${RATING_NAMES[r.rating] || r.rating}`
      : r.correct ? "Tu avais bon" : "Tu t'étais trompé";
  $("#peek-bar").classList.toggle("ok", Boolean(r && (r.kind === "card" ? r.rating === "good" || r.rating === "easy" : r.correct)));
  $("#peek-bar").hidden = false;
  $("#peek-next").textContent = s.index + 1 >= s.frontier ? "Reprendre" : "Suivant";
  $("#peek-next").focus();
}
function peekForward() {
  const s = state.session;
  if (!s || s.frontier == null) return;
  const next = s.index + 1;
  if (next < s.frontier || (next === s.frontier && resultOf(s, s.items[next]))) { s.index = next; return showPastAnswer(); }
  if (next > s.frontier) { s.frontier = null; $("#peek-bar").hidden = true; return advance(s); }
  s.index = next;
  s.frontier = null;
  showItem();
}
$("#peek-next").addEventListener("click", peekForward);
// « Changer ma réponse » : l'ancienne réponse est annulée (la carte retrouve son suivi d'avant, la question ne compte
// qu'une fois), on répond de nouveau ; ensuite la relecture reprend jusqu'à là où on en était.
async function redoAnswer() {
  const s = state.session;
  if (!s || s.frontier == null) return;
  const item = s.items[s.index];
  const r = resultOf(s, item);
  if (r) {
    s.results.splice(s.results.indexOf(r), 1);
    if (r.kind === "question") item.replaces = r.correct;
    else {
      const restored = await api(`/api/courses/${item.course_id}/cards/${item.card.id}/review/undo`, { method: "POST" }).catch(() => null);
      if (restored) Object.assign(item.card, restored);
    }
  }
  s.redo = true;
  showItem();
  $("#cards-counter").textContent = `${s.index + 1} / ${s.items.length} · nouvelle réponse`;
}
$("#peek-redo").addEventListener("click", redoAnswer);
$("#session-prev").addEventListener("click", sessionBack);

// Signaler ou supprimer : regroupés dans « ⋯ » sous la question (comme pour les cartes)
const SQ_DELETE = "";
const closeSqMore = () => { $("#sq-more-menu").hidden = true; $("#sq-more-btn").setAttribute("aria-expanded", "false"); };
$("#sq-more-btn").addEventListener("click", (e) => {
  e.stopPropagation();
  const open = $("#sq-more-menu").hidden;
  $("#sq-more-menu").hidden = !open;
  $("#sq-more-btn").setAttribute("aria-expanded", String(open));
});
document.addEventListener("click", (e) => { if (!e.target.closest("#sq-keys")) closeSqMore(); });
$("#sq-more-menu").addEventListener("click", closeSqMore);
// « Signaler une erreur » (cartes et questions) : la petite fenêtre du signalement s'ouvre
document.addEventListener("click", (e) => {
  if (!e.target.closest("[data-more-flag]")) return;
  setTimeout(() => $("#session-flag").click(), 0);
});
$("#sq-delete-current").addEventListener("click", async () => {
  const s = state.session;
  const item = s.items[s.index];
  if (!(await deleteQuestion(item.quiz_id, item.index))) return;
  // Sa réponse ne compte pas ; les questions suivantes du même quiz remontent d'un rang.
  if (s.results.at(-1)?.item === item) s.results.pop();
  s.items.forEach((other) => { if (other.kind === "question" && other.quiz_id === item.quiz_id && other.index > item.index) other.index -= 1; });
  showCardToast("Question supprimée");
  s.items.splice(s.index, 1);  // elle quitte la séance (le compteur aussi)
  if (s.index < s.items.length) showItem();
  else finishSession();
});

// Réponse écrite validée : un contour vert (juste) ou rouge (faux) fait le tour de la réponse, puis s'efface
// Plus de contour animé autour du champ de réponse : c'est l'encadré du verdict qui s'illumine (voir la feuille de style)
function ringAnswer() {}

// « J'avais faux » à gauche, « J'avais bon » à droite : les mêmes touches que pour noter une carte (← / → par défaut)
const gradeKeys = () => ({ again: escapeHtml(keyName(state.keys.again)), good: escapeHtml(keyName(state.keys.good)) });
document.addEventListener("keydown", (e) => {
  if (document.querySelector("dialog[open]") || e.metaKey || e.ctrlKey || e.altKey) return;
  const right = [...document.querySelectorAll("#sq-right, #self-right")].find((b) => b.offsetParent);
  if (!right) return;
  const wrong = right.id === "sq-right" ? $("#sq-wrong") : $("#self-wrong");
  if (isKey(e, "good")) { e.preventDefault(); e.stopPropagation(); right.click(); }
  else if (isKey(e, "again")) { e.preventDefault(); e.stopPropagation(); wrong.click(); }
}, true);

function sessionFeedback(q, correct, verdict = "") {
  const fb = $("#sq-feedback");
  ringAnswer(correct);
  setVerdict(fb, correct);
  const s = state.session, item = s?.items[s.index];
  const given = s?.results.at(-1)?.item === item ? s.results.at(-1).given : "";
  const ask = item ? `<p class="question-tools">${explainButton({ course_id: item.course_id, course_name: item.course_name, question: q.question, expected: q.answer, given, source: q.source, correct,
    ...(item.kind === "card" ? { card_id: item.card.id } : { quiz_id: item.quiz_id, original: item.question?.question }) })}</p>` : "";
  fb.innerHTML = `${verdict}${q.explanation ? `<p>${escapeHtml(cleanExplanation(q.explanation))}</p>` : ""}${sourceHtml(q)}${keyTermsHtml(q)}${ask}${SQ_DELETE}`;
  fb.hidden = false;
  $("#sq-validate").hidden = true;
  $("#sq-dunno").hidden = true;
  $("#sq-next").hidden = false;
  $("#sq-next").focus();
}

function validateSessionQuestion() {
  const s = state.session;
  if (s.frontier != null && !s.redo) return;
  const item = s.items[s.index];
  const q = s.stage?.question || item.question;  // apprendre pas à pas : la question telle qu'elle est présentée
  if (!q.choices?.length) {
    const input = $("#sq-short");
    const given = input.value.trim();
    if (!given) return;
    input.disabled = true;
    if (typedRight(q, given)) {
      recordSessionAnswer(item, given, true);
      return sessionFeedback(q, true, looselyEqual(given, q.answer) ? "" : `<p><strong>Réponse du cours :</strong> ${escapeHtml(q.answer)}</p>`);
    }
    const keys = keywordCheck(q, given);
    if (keys?.right) {
      recordSessionAnswer(item, given, true);
      return sessionFeedback(q, true, keywordsNote(q, keys));
    }
    ringAnswer(false);  // pas la réponse attendue (on peut quand même dire « J'avais bon »)
    const fb = $("#sq-feedback");
    fb.className = "feedback neutral";
    delete fb.dataset.word;
    fb.innerHTML = `${keys ? keywordsNote(q, keys) : `<p><strong>Réponse attendue :</strong> ${escapeHtml(q.answer)}</p>`}
      ${q.explanation ? `<p>${escapeHtml(cleanExplanation(q.explanation))}</p>` : ""}${sourceHtml(q)}
      <div class="actions self-grade"><button class="ghost" id="sq-wrong">J'avais faux <kbd class="key-hint">${gradeKeys().again}</kbd></button>
        <button class="primary" id="sq-right">J'avais bon <kbd class="key-hint on-accent">${gradeKeys().good}</kbd></button></div>${SQ_DELETE}`;
    fb.hidden = false;
    $("#sq-validate").hidden = true;
    $("#sq-dunno").hidden = true;
    const grade = (correct) => {
      if (correct) rememberAnswer(q, given, item.quiz_id, item.index ?? -1);
      recordSessionAnswer(item, given, correct); nextItem();
    };
    $("#sq-right").onclick = () => grade(true);
    $("#sq-wrong").onclick = () => grade(false);
    return;
  }
  const picked = document.querySelector("input[name=sq-choice]:checked");
  if (!picked) return;
  const given = q.choices[Number(picked.value)];
  const correct = given === q.answer;
  if (item.kind === "card") {  // apprendre pas à pas : une carte présentée en QCM
    document.querySelectorAll("#sq-answers .choice").forEach((label, i) => {
      label.querySelector("input").disabled = true;
      if (q.choices[i] === q.answer) label.classList.add("right");
      else if (i === Number(picked.value)) label.classList.add("wrong");
    });
    recordCardChoice(item, correct, given);
    return sessionFeedback(q, correct, correct ? "" : `<p><strong>La réponse :</strong> ${escapeHtml(q.answer)}</p>`);
  }
  document.querySelectorAll("#sq-answers .choice").forEach((label, i) => {
    label.querySelector("input").disabled = true;
    if (q.choices[i] === q.answer) label.classList.add("right");
    else if (i === Number(picked.value)) label.classList.add("wrong");
  });
  recordSessionAnswer(item, given, correct);
  sessionFeedback(q, correct);
}
$("#sq-validate").addEventListener("click", validateSessionQuestion);
$("#sq-dunno").addEventListener("click", () => {
  const s = state.session;
  const item = s.items[s.index];
  const asked = s.stage?.question || item?.question;
  if ($("#sq-validate").hidden || item?.kind !== "question" || !asked || !isTyped(asked) || (s.frontier != null && !s.redo)) return;
  const input = $("#sq-short");
  if (input) { input.value = ""; input.disabled = true; }
  recordSessionAnswer(item, DUNNO, false);
  sessionFeedback(asked, false, `<p><strong>Réponse attendue :</strong> ${escapeHtml(asked.answer)}</p>`);
});
$("#sq-next").addEventListener("click", nextItem);

const RATING_NAMES = { again: "Je ne savais pas", hard: "À moitié", good: "Je savais", easy: "Je savais" };
const isMistake = (r) => (r.kind === "card" ? r.rating !== "good" && r.rating !== "easy" : !r.correct);

function finishSession() {
  syncSoon();
  forgetSession();
  const s = state.session;
  if (s.params?.planned && !s.plannedDone) {  // une révision programmée : cochée pour ce jour
    s.plannedDone = true;
    api(`/api/planned/${s.params.planned}/done`, jsonBody("POST", { day: s.params.day || "" })).catch(() => {});
  }
  if (s.params?.mode === "revision" && !s.revisionSaved) { s.revisionSaved = true; state.revisionSaving = saveRevisions(s); }
  const cards = s.results.filter((r) => r.kind === "card");
  const questions = s.results.filter((r) => r.kind === "question");
  const known = cards.filter((r) => r.rating === "good" || r.rating === "easy").length;
  const half = cards.filter((r) => r.rating === "hard").length;
  const missed = cards.filter((r) => r.rating === "again").length;
  const good = questions.filter((r) => r.correct).length;
  const total = cards.length + questions.length;
  const pct = total ? Math.round((100 * (known + 0.5 * half + good)) / total) : 0;
  // Le score, en grand
  const ring = $("#end-ring");
  ring.style.setProperty("--m", `${pct}%`);
  ring.classList.toggle("done", pct === 100);
  ring.querySelector("span").textContent = total ? `${pct}%` : "✓";
  $("#end-title").textContent = !total ? "Séance terminée" : pct === 100 ? "Sans faute !" : pct >= 80 ? "Bien joué" : pct >= 50 ? "Séance terminée" : "C'est en revoyant qu'on retient";
  $("#end-sub").textContent = total ? `${plural(total, "carte ou question", "cartes et questions")} · ${s.title || ""}` : "";
  // Ce qui a été su, à moitié, pas su
  const stat = (n, label, kind) => (n ? `<div class="end-stat ${kind}"><b>${n}</b><span>${label}</span></div>` : "");
  $("#cards-summary").innerHTML = stat(known, known > 1 ? "cartes sues" : "carte sue", "ok") + stat(half, "à moitié", "half")
    + stat(missed, missed > 1 ? "pas sues" : "pas sue", "ko")
    + (questions.length ? stat(good, `${good > 1 ? "bonnes réponses" : "bonne réponse"} sur ${questions.length}`, good === questions.length ? "ok" : "half") : "")
    + (questions.length && !good ? `<div class="end-stat ko"><b>0</b><span>bonne réponse sur ${questions.length}</span></div>` : "");
  // Quand ça revient : les cartes selon leur note (le serveur a donné le délai de chaque réponse possible)
  const back = {};
  for (const r of cards) {
    const days = r.item.next?.[r.rating];
    if (days === undefined) continue;
    const when = days <= 0 ? "aujourd'hui" : days === 1 ? "demain" : days < 7 ? "cette semaine" : days < 30 ? "dans les prochaines semaines" : "dans un mois ou plus";
    back[when] = (back[when] || 0) + 1;
  }
  const order = ["aujourd'hui", "demain", "cette semaine", "dans les prochaines semaines", "dans un mois ou plus"];
  const parts = order.filter((w) => back[w]).map((w) => `<b>${back[w]}</b> ${w}`);
  $("#end-when").hidden = !parts.length;
  $("#end-when").innerHTML = parts.length ? `Tes cartes reviennent : ${parts.join(" · ")}` : "";
  $("#end-redo").hidden = !s.results.some(isMistake);
  $("#cards-bar").style.width = "100%";
  $("#session-correction-btn").hidden = !s.results.length;
  $("#card-stage").hidden = $("#question-stage").hidden = $("#session-mode").hidden = true;
  $("#session-correction").hidden = true;
  $("#session-origin").textContent = "";
  $("#session-retry").hidden = true;
  $("#session-flag").hidden = true;  // plus rien à signaler : la séance est finie
  $("#end-next").hidden = true;
  $("#session-done-back").textContent = "Terminer";
  $("#cards-done").hidden = false;
  showEndNext(s);
}

// La suite de la journée, en un clic : la prochaine révision de la file de l'Accueil (ou « tout est révisé »)
async function showEndNext(s) {
  await state.revisionSaving;  // la révision qui vient de finir est notée avant de relire la file
  const [revs, progress] = await Promise.all([api("/api/revisions").catch(() => null), api("/api/progress").catch(() => null)]);
  if (!revs || state.session !== s || $("#cards-done").hidden) return;
  state.revisions = revs;
  const box = $("#end-next");
  const next = revs.today.find((r) => quizzable(r));
  const extras = progress ? queueExtras(progress) : [];
  if (next) {
    box.innerHTML = `<span class="end-next-label">Ensuite aujourd'hui</span>
      <button class="end-next-go" type="button" data-end-go="rev" data-key="${next.course_id}:${next.file_id}" style="--c:${subjectColor(next.course_id)}">
        <i></i><b>${escapeHtml(revText(next))}</b><small>${minLabel(next.minutes)}</small><span>Continuer →</span></button>`;
  } else if (extras.length) {
    const x = extras[0];
    box.innerHTML = `<span class="end-next-label">Ensuite aujourd'hui</span>
      <button class="end-next-go" type="button" data-end-go="${x.id}" style="--c:var(--accent)">
        <i></i><b>${x.title}</b><small>${x.label} · environ ${minLabel(x.minutes)}</small><span>Continuer →</span></button>`;
  } else if (revs.done.length) {
    box.innerHTML = `<span class="end-all-done">✓ Tout est révisé pour aujourd'hui</span>`;
  } else return;
  box.hidden = false;
}
$("#end-next").addEventListener("click", (e) => {
  const b = e.target.closest("[data-end-go]");
  if (!b) return;
  const kind = b.dataset.endGo;
  if (kind === "weak") return startSession({ mode: "weak" }, { title: "À retravailler", back: "#/accueil" });
  if (kind === "due") return startSession({ mode: "today" }, { title: "Cartes à revoir", back: "#/accueil" });
  const [c, f] = b.dataset.key.split(":");
  const r = (state.revisions?.today || []).find((x) => x.course_id === c && x.file_id === f);
  startSession({ mode: "revision", pick: `${c}:${f}` }, { title: r ? revText(r) : "Révision", back: "#/accueil" });
});
$("#end-redo").addEventListener("click", () => $("#session-redo").click());

// Correction de la séance : tout, ou seulement les erreurs (cartes pas ou à moitié sues, questions ratées).
function showSessionCorrection(filter = "all") {
  const s = state.session;
  s.correctionFilter = filter;
  document.querySelectorAll("[data-correction]").forEach((b) => b.classList.toggle("active", b.dataset.correction === filter));
  const shown = s.results.filter((r) => filter === "all" || isMistake(r));
  $("#session-review").innerHTML = shown.length ? shown.map((r) => {
    const ok = !isMistake(r);
    if (r.kind === "card") {
      const { card } = r.item;
      return `<li class="${ok ? "ok" : r.rating === "hard" ? "half" : "ko"}">
        <p class="q">${escapeHtml(card.front)}</p>
        ${r.given ? `<p class="${ok ? "given-ok" : "given-ko"}">Ta réponse : ${escapeHtml(r.given)}</p>` : ""}
        <p>Réponse : <strong>${escapeHtml(card.back)}</strong></p>
        <p class="muted small-text">${r.choice ? (ok ? "Juste, parmi des choix" : "Raté, parmi des choix") : RATING_NAMES[r.rating]}</p>
        <p class="question-tools">${explainButton({ course_id: r.item.course_id, course_name: r.item.course_name, question: card.front, expected: card.back, given: r.given, source: card.source, correct: ok, card_id: card.id })}</p>
      </li>`;
    }
    const q = r.item.question;
    return `<li class="${ok ? "ok" : "ko"}">
      <p class="q">${escapeHtml(q.question)}</p>
      <p class="${ok ? "given-ok" : "given-ko"}">${ok ? "✓" : "✗"} Ta réponse : ${escapeHtml(r.given || "")}</p>
      ${ok ? "" : `<p>Bonne réponse : <strong>${escapeHtml(q.answer)}</strong></p>`}
      ${q.explanation ? `<p class="muted">${escapeHtml(cleanExplanation(q.explanation))}</p>` : ""}
      ${sourceHtml(q)}
      <p class="question-tools">${explainButton({ course_id: r.item.course_id, course_name: r.item.course_name, question: q.question, expected: q.answer, given: r.given, source: q.source, correct: ok, quiz_id: r.item.quiz_id, original: q.question })}</p>
    </li>`;
  }).join("") : `<li class="empty muted">Aucune erreur : tout était juste.</li>`;
  $("#session-redo").hidden = !s.results.some(isMistake);
  $("#cards-done").hidden = true;
  $("#session-correction").hidden = false;
  pageScroll().scrollTo(0, 0);
}

$("#session-correction-btn").addEventListener("click", () => showSessionCorrection("all"));
document.querySelectorAll("[data-correction]").forEach((b) => b.addEventListener("click", () => showSessionCorrection(b.dataset.correction)));
$("#session-redo").addEventListener("click", () => {
  const s = state.session;
  const items = s.results.filter(isMistake).map((r) => r.item);
  runSession(shuffle(items), { title: `${s.title} · mes erreurs`, back: s.back });
});
$("#session-correction-done").addEventListener("click", (e) => { state.sessionBack = state.session?.back; leaveSession(e); });

const leaveSession = (e) => {
  e?.preventDefault();
  state.session = null;
  state.deck = null;  // les cartes ont changé : relues depuis le serveur
  go(state.sessionBack || "#/cours");
};
// Fil d'Ariane d'une séance : depuis un cours (Mes cours › Cours › Flashcards › …), l'accueil ou Réviser.
function sessionCrumbs(back, title) {
  const inCourse = back.match(/^#\/cours\/([0-9a-f]{12})(?:\/([a-z]+))?/);
  if (inCourse && state.course?.id === inCourse[1]) {
    return courseCrumbs(state.course, TABS.includes(inCourse[2]) ? inCourse[2] : null, title);
  }
  if (back.startsWith("#/reviser/") && state.reviewScope) {
    return [COURSES_CRUMB, { label: state.reviewScope.name, href: back }, { label: title }];
  }
  if (back === "#/defis") return [{ label: "Défis", href: "#/defis" }, { label: title }];
  return [COURSES_CRUMB, { label: title }];
}
$("#session-done-back").addEventListener("click", (e) => { state.sessionBack = state.session?.back; leaveSession(e); });

$("#flashcard").addEventListener("click", () => {
  if (swipe.justDragged) return;
  flipCard();  // (un texte sélectionné ailleurs dans la page ne bloque plus le clic)
});
// « ⋯ » sous la carte : modifier ou supprimer la carte
const closeCardMore = () => { $("#card-more-menu").hidden = true; $("#card-more-btn").setAttribute("aria-expanded", "false"); };
$("#card-more-btn").addEventListener("click", (e) => {
  e.stopPropagation();
  const open = $("#card-more-menu").hidden;
  $("#card-more-menu").hidden = !open;
  $("#card-more-btn").setAttribute("aria-expanded", String(open));
});
document.addEventListener("click", (e) => { if (!e.target.closest("#card-keys")) closeCardMore(); });
$("#card-more-menu").addEventListener("click", closeCardMore);
// Claude relit (outil pirouette_relire) et reformule ce qui ne se comprend pas hors du cours (pirouette_corriger)
const CLARIFY_HOW = "Corrige avec pirouette_corriger celles qui ne se comprennent pas seules (« cette investigation », "
  + "« le 2e aspect »… : donne le contexte dans le recto, remplace les renvois par ce qu'ils désignent), dont le recto "
  + "n'est qu'un bout de phrase (« Invalider une loi » : fais-en une vraie question), qui sont mal "
  + "formulées ou fausses ; garde les autres telles quelles. Réponds ensuite par un résumé court.";
function clarifyRequest(course, refs = []) {
  return refs.length
    ? `Pirouette : dans mon cours « ${course.name} » (identifiant ${course.id}), cette flashcard n'est pas claire hors de son contexte. `
      + `Relis-la (pirouette_relire avec le repère ${refs.join(", ")}) et reformule-la avec pirouette_corriger : donne le contexte dans le recto, `
      + "remplace les renvois par ce qu'ils désignent, avec les mots du cours. Réponds ensuite par un résumé court."
    : `Pirouette : relis toutes les flashcards et les questions de quiz de mon cours « ${course.name} » (identifiant ${course.id}) `
      + `avec pirouette_relire (questions=true). ${CLARIFY_HOW}`;
}
$("#cards-clarify").addEventListener("click", async () => {
  setStatus("#cards-status", `${await sendToClaude(clarifyRequest(state.course))} Il reformule les cartes et questions peu claires, ton suivi est gardé.`, true);
});
$("#card-edit-current").addEventListener("click", () => {
  const s = state.session;
  const item = s.items[s.index];
  state.course = state.course?.id === item.course_id ? state.course : { id: item.course_id, cards: { total: 0, known: 0, review: 0 } };
  openCardDialog(item.card, { onSaved: () => {
    $("#card-front").textContent = $("#card-back-question").textContent = item.card.front;
    $("#card-back").textContent = item.card.back;
  } });
});

// Une carte inutile (hors sujet, simple info d'organisation du cours…) : on la supprime sans quitter la séance.
$("#card-delete-current").addEventListener("click", async () => {
  const s = state.session;
  const item = s.items[s.index];
  if (!await askConfirm("Supprimer cette carte ? Elle disparaît de la matière et de tes révisions.")) return;
  try {
    await api(`/api/courses/${item.course_id}/cards/${item.card.id}`, { method: "DELETE" });
  } catch (err) {
    return notify(err.message);
  }
  state.deck = null;
  s.items.splice(s.index, 1);
  if (s.index < s.items.length) showItem();
  else if (s.results.length) finishSession();
  else { state.sessionBack = s.back; leaveSession(); }
});

// ---------- Réviser une sélection : des cours entiers ou certains fichiers, de matières différentes ----------
// Une sélection s'écrit « cours:* » (tout le cours) ou « cours:fichierA,fichierB », séparés par « ; ».
const PICK_MODES = { today: "À revoir aujourd'hui", cards: "Flashcards", quiz: "Quiz", all: "Tout réviser" };
async function renderReviewSets() {
  const sets = await api("/api/review/sets").catch(() => []);
  const box = $("#review-sets");
  box.hidden = !sets.length;
  box.innerHTML = sets.map((set) => `
    <div class="review-set">
      <span class="review-set-head"><b>${escapeHtml(set.name)}</b>
        <button class="icon" type="button" data-set-delete="${set.id}" title="Supprimer cette sélection" aria-label="Supprimer cette sélection">${ICON_TRASH}</button></span>
      <small class="muted">${set.due ? `<b>${set.due}</b> à revoir aujourd'hui` : "À jour aujourd'hui"}</small>
      <span class="review-set-actions">
        <button class="primary small" type="button" data-set-start="${set.id}">Réviser →</button>
        <button class="ghost small" type="button" data-set-edit="${set.id}">Modifier</button></span>
    </div>`).join("") + `<button class="review-set new" type="button" id="pick-new"><b>+ Nouvelle sélection</b><small class="muted">Choisir des cours et des fichiers</small></button>`;
  state.reviewSets = sets;
}
$("#review-sets").addEventListener("click", async (e) => {
  const start = e.target.closest("[data-set-start]")?.dataset.setStart;
  const edit = e.target.closest("[data-set-edit]")?.dataset.setEdit;
  const del = e.target.closest("[data-set-delete]")?.dataset.setDelete;
  const set = (state.reviewSets || []).find((x) => x.id === (start || edit || del));
  if (start && set) return startSession({ mode: "today", pick: set.pick }, { title: set.name, back: "#/cours" });
  if (edit && set) return openPick(set);
  if (del && set) {
    if (!await askConfirm(`Supprimer la sélection « ${set.name} » ? Tes cours ne changent pas.`)) return;
    await api(`/api/review/sets/${del}`, { method: "DELETE" });
    return renderReviewSets();
  }
  if (e.target.closest("#pick-new")) openPick();
});
$("#pick-open").addEventListener("click", () => openPick());

const pickState = { catalog: [], mode: "today" };
async function openPick(set = null) {
  const { courses } = await api("/api/review/catalog");
  pickState.catalog = courses;
  // Cases cochées : celles de la sélection modifiée, sinon rien
  const chosen = {};
  for (const part of (set?.pick || "").split(";").filter(Boolean)) {
    const [cid, files = "*"] = part.split(":");
    chosen[cid] = files === "*" ? "*" : new Set(files.split(","));
  }
  const groups = [];
  for (const c of courses) {
    const key = c.folder || "Sans semestre";
    let g = groups.find((x) => x.key === key);
    if (!g) groups.push(g = { key, list: [] });
    g.list.push(c);
  }
  const counts = (x) => [x.cards ? plural(x.cards, "carte", "cartes") : "", x.questions ? `${x.questions} q.` : ""].filter(Boolean).join(" · ") || "vide";
  const total = (c) => c.files.reduce((t, f) => ({ cards: t.cards + f.cards, questions: t.questions + f.questions }), { cards: 0, questions: 0 });
  $("#pick-list").innerHTML = courses.length ? groups.map((g) => `
    <p class="pick-sem">${escapeHtml(g.key)}</p>
    ${g.list.map((c) => {
      const all = chosen[c.id] === "*";
      const some = (f) => all || (chosen[c.id] instanceof Set && chosen[c.id].has(f.id));
      return `<div class="pick-course" data-pick-course="${c.id}">
        <label class="pick-row"><input type="checkbox" data-pick-all="${c.id}" ${all ? "checked" : ""}><b>${escapeHtml(c.name)}</b>
          <small class="muted">${c.files.length > 1 ? `${c.files.length} fichiers · ` : ""}${counts(total(c))}</small></label>
        ${c.files.length > 1 ? `<div class="pick-files">${c.files.map((f) => `
          <label class="pick-row"><input type="checkbox" data-pick-file="${f.id}" ${some(f) ? "checked" : ""}>${escapeHtml(f.name)}
            <small class="muted">${counts(f)}</small></label>`).join("")}</div>` : ""}
      </div>`;
    }).join("")}`).join("") : `<p class="muted">Pas encore de cours.</p>`;
  $("#pick-save").checked = Boolean(set);
  $("#pick-name").hidden = !set;
  $("#pick-name").value = set?.name || "";
  $("#pick-status").hidden = true;
  setPickMode(pickState.mode);
  syncPick();
  $("#pick-dialog").showModal();
}
// La case d'un cours suit ses fichiers (toutes cochées, aucune, ou entre les deux)
function syncPick() {
  let cards = 0, questions = 0, due = 0;
  document.querySelectorAll("#pick-list [data-pick-course]").forEach((box) => {
    const course = pickState.catalog.find((c) => c.id === box.dataset.pickCourse);
    const files = [...box.querySelectorAll("[data-pick-file]")];
    const all = box.querySelector("[data-pick-all]");
    if (files.length) {
      const on = files.filter((x) => x.checked).length;
      all.checked = on === files.length;
      all.indeterminate = on > 0 && on < files.length;
    }
    for (const f of course.files) {
      const input = box.querySelector(`[data-pick-file="${f.id}"]`);
      if (input ? input.checked : all.checked) { cards += f.cards; questions += f.questions; due += f.due; }
    }
  });
  const mode = pickState.mode;
  $("#pick-count").textContent = mode === "today" ? plural(due, "carte à revoir", "cartes à revoir")
    : mode === "cards" ? plural(cards, "carte", "cartes") : mode === "quiz" ? plural(questions, "question", "questions")
      : `${plural(cards, "carte", "cartes")} · ${plural(questions, "question", "questions")}`;
  $("#pick-go").disabled = !pickValue();
}
function pickValue() {
  return [...document.querySelectorAll("#pick-list [data-pick-course]")].map((box) => {
    const files = [...box.querySelectorAll("[data-pick-file]")];
    const all = box.querySelector("[data-pick-all]").checked;
    if (all) return `${box.dataset.pickCourse}:*`;
    const on = files.filter((x) => x.checked).map((x) => x.dataset.pickFile);
    return on.length ? `${box.dataset.pickCourse}:${on.join(",")}` : "";
  }).filter(Boolean).join(";");
}
function setPickMode(mode) {
  pickState.mode = mode;
  document.querySelectorAll("[data-pick-mode]").forEach((b) => {
    b.classList.toggle("active", b.dataset.pickMode === mode);
    b.setAttribute("aria-checked", String(b.dataset.pickMode === mode));
  });
}
$("#pick-list").addEventListener("change", (e) => {
  const all = e.target.closest("[data-pick-all]");
  if (all) all.closest("[data-pick-course]").querySelectorAll("[data-pick-file]").forEach((x) => { x.checked = all.checked; });
  syncPick();
});
document.querySelector(".pick-modes").addEventListener("click", (e) => {
  const b = e.target.closest("[data-pick-mode]");
  if (b) { setPickMode(b.dataset.pickMode); syncPick(); }
});
$("#pick-save").addEventListener("change", () => {
  $("#pick-name").hidden = !$("#pick-save").checked;
  if ($("#pick-save").checked) $("#pick-name").focus();
});
$("#pick-cancel").addEventListener("click", () => $("#pick-dialog").close());
$("#pick-go").addEventListener("click", async () => {
  const pick = pickValue();
  if (!pick) return;
  let title = "Ma sélection";
  if ($("#pick-save").checked) {
    const name = $("#pick-name").value.trim();
    if (!name) { setStatus("#pick-status", "Donne un nom à ta sélection pour l'enregistrer.", false); return $("#pick-name").focus(); }
    try {
      await api("/api/review/sets", jsonBody("POST", { name, pick }));
    } catch (err) {
      return setStatus("#pick-status", err.message, false);
    }
    title = name;
    renderReviewSets();
  }
  const mode = pickState.mode;
  $("#pick-dialog").close();
  startSession({ mode, pick, ...(mode === "cards" ? { filter: "all" } : {}) },
    { title: mode === "today" ? title : `${PICK_MODES[mode]} · ${title}`, back: "#/cours" });
});

// … puis, pour ce choix, des onglets pour réviser : Aujourd'hui (la révision du jour), Quiz, Cartes, et Suivi (avec le
// rétroplanning). Une matière a aussi « Mes cours », à part, à droite du titre : ajouter et modifier ses cours.
const SCOPE_TABS = { "": "Aujourd'hui", quiz: "Quiz", cartes: "Cartes", suivi: "Suivi" };

async function openReviewScope(kind, id = "", sub = "") {
  if (kind === "cours" && sub === "partiel") return openPartielPrep(id);
  state.course = null;
  const folders = await api("/api/folders");
  let params = {}, name = "Toutes mes matières", owner = null, parent = null;
  state.reviewFiles = [];
  if (kind === "dossier") {
    params = { folder: id };
    name = folders.find((f) => f.id === id)?.name || "Semestre";
    owner = { folder: id };
  } else if (kind === "cours") {
    params = { course: id };
    const course = await api(`/api/courses/${id}`);
    name = course.name;
    state.reviewFiles = course.files;  // plusieurs cours (fichiers) : on peut en réviser un seul
    parent = folders.find((f) => f.id === course.folder_id) || null;
    owner = parent ? null : { course: id };  // un cours rangé dans un semestre suit le plan du semestre
  }
  const base = `#/reviser/${kind}${id ? `/${id}` : ""}`;
  const tab = sub === "planning" ? "suivi" : sub in SCOPE_TABS ? sub : "";
  if (state.reviewScope?.base !== base) state.deckChapter = null;  // autre cours : tous les chapitres
  state.reviewScope = { params, name, hash: location.hash, base, single: kind === "cours", owner, parent };
  $("#review-scope-title").textContent = name;
  // ★ : l'avancée globale (exactement le pourcentage de « Prêt pour les partiels ? »), sur tous les onglets
  // (la dernière valeur connue tout de suite, aussi en revenant de « Cours » ou « Réglages » : pas de clignement)
  const acqColor = kind === "cours" ? subjectColor(id) : "var(--accent)";
  const known = (state.readyCache ||= {})[base];
  if (known) setAcqPill($("#review-scope-acq"), known, acqColor);
  else if (state.acqBase !== base) $("#review-scope-acq").hidden = true;  // même matière : on garde la pastille
  state.acqBase = base;
  api(`/api/readiness?${new URLSearchParams(params)}`).then((r) => {
    state.readyCache[base] = r;
    if (state.reviewScope?.base === base) setAcqPill($("#review-scope-acq"), r, acqColor);
  }).catch(() => {});
  $("#review-scope-dot").hidden = kind !== "cours";
  if (kind === "cours") $("#review-scope-dot").style.background = subjectColor(id);
  // Le bandeau du jour prend la couleur de la matière (son fond, son halo au survol)
  if (kind === "cours") $("#today-hero").style.setProperty("--c", subjectColor(id));
  else $("#today-hero").style.removeProperty("--c");
  renderReviewFiles();
  $("#scope-manage-pill").hidden = kind !== "cours";
  if (kind === "cours") {
    $("#scope-manage").href = `#/cours/${id}`;
    $("#scope-settings").href = `#/cours/${id}/reglages`;
  }
  document.querySelectorAll("[data-scope-tab]").forEach((a) => {
    const t = a.dataset.scopeTab;
    a.href = base + (t ? `/${t}` : "");
    a.classList.toggle("active", t === tab);
    a.setAttribute("aria-selected", String(t === tab));
  });
  $("#scope-tabs").hidden = !owner && !parent && kind !== "cours";  // « Toutes mes matières » : pas de plan
  $("#scope-main").hidden = tab === "suivi";
  if (tab !== "suivi") setScopeMode(tab || "jour");
  $("#view-review-scope").dataset.place = tab || "jour";
  $("#scope-planning").hidden = tab !== "suivi";
  $("#scope-suivi").hidden = tab !== "suivi";
  setCardMode(cardMode());
  setCrumbs([COURSES_CRUMB, ...(tab ? [{ label: name, href: base }, { label: SCOPE_TABS[tab] }] : [{ label: name }])]);
  show("review-scope");
  if (tab === "suivi") await Promise.all([renderMemory(), renderSuiviPlan(), renderProgress(), renderRetro()]);
  else await renderScopeMain();
}

// Onglet Suivi : le plan de révision de la matière (ou du semestre) y est rangé — l'Accueil dit déjà quoi faire chaque jour
async function renderSuiviPlan() {
  const scope = state.reviewScope;
  const plan = scope.owner ? await api(`/api/plan?${new URLSearchParams(scope.owner)}`).catch(() => null) : null;
  state.scopePlan = plan;
  $("#plan-card").hidden = !plan;
  if (plan) renderPlan(plan);
}

// Onglet Suivi : « Ta mémoire ». Ce qu'on retient vraiment (FSRS estime, carte par carte, la chance de s'en souvenir
// aujourd'hui), par matière, la courbe au fil des jours, ce qui va s'effacer cette semaine, la prévision des partiels.
async function renderMemory() {
  const m = await api(`/api/memory?${new URLSearchParams(reviewScope())}`).catch(() => null);
  const card = $("#memory-card");
  card.hidden = !m || (m.pct === null && !m.exam);  // rien de vu, mais des partiels en vue : la prévision s'affiche
  if (card.hidden) return;
  state.memory = m;
  const color = state.reviewScope.single ? subjectColor(reviewScope().course) : "var(--accent)";
  const ring = $("#mem-ring");
  ring.style.setProperty("--m", `${m.pct || 0}%`);
  ring.style.setProperty("--c", color);
  ring.querySelector("span").textContent = m.pct === null ? "—" : `${m.pct} %`;
  $("#mem-title").textContent = m.pct === null ? "pas encore de carte révisée" : "de ce que tu as appris est encore en mémoire";
  const trend = m.trend === null || m.trend === undefined ? "" : m.trend === 0 ? "Stable depuis 2 semaines. " : `${m.trend > 0 ? "+" : "−"}${Math.abs(m.trend)} ${Math.abs(m.trend) > 1 ? "points" : "point"} en 2 semaines. `;
  $("#mem-sub").textContent = m.pct === null ? "Dès ta première révision, Pirouette estime ce que tu retiens, carte par carte."
    : `${trend}Estimé sur ${plural(m.seen, "carte déjà vue", "cartes déjà vues")} : la chance de te souvenir de chacune aujourd'hui.`;
  const exam = m.exam;
  $("#mem-exam").hidden = !exam;
  if (exam) {
    // Prêt à combien le jour J : sur tout le programme (les cartes jamais vues comptent 0), en suivant ses révisions
    const plan = exam.ready_plan ?? exam.if_stop, stop = exam.ready_stop ?? exam.if_stop;
    $("#mem-exam").innerHTML = `<span>Partiels ${exam.course ? `de ${escapeHtml(exam.course)} ` : ""}dans ${plural(exam.days, "jour", "jours")}</span>
      <b>Prêt à ${plan} %</b>
      <small>du programme le jour J en suivant tes révisions. Si tu arrêtais aujourd'hui : ${stop} %.${exam.unseen
        ? ` ${plural(exam.unseen, "carte n'a", "cartes n'ont")} pas encore été vue${exam.unseen > 1 ? "s" : ""}.` : ""}</small>`;
  }
  const rows = m.courses.filter((c) => c.pct !== null);
  $("#mem-rows").hidden = rows.length < 2;
  $("#mem-rows").innerHTML = rows.map((c) => `<div class="mem-row" style="--c:${subjectColor(c.id)}"><span class="mem-name"><i></i>${escapeHtml(c.name)}</span>
      <span class="mem-bar" role="img" aria-label="${c.pct} %"><i style="width:${c.pct}%"></i></span><b>${c.pct} %</b></div>`).join("");
  // La courbe : un point par jour où le pourcentage a été noté (elle se construit au fil des jours)
  const h = m.history || [];
  $("#mem-curve").hidden = h.length < 3;
  if (h.length >= 3) {
    const W = 600, H = 120, lo = Math.max(0, Math.min(...h.map((p) => p.pct)) - 10), hi = 100;
    const t0 = new Date(h[0].day), span = Math.max(1, (new Date(h[h.length - 1].day) - t0) / 86400000);
    const pts = h.map((p) => [((new Date(p.day) - t0) / 86400000 / span) * W, H - ((p.pct - lo) / (hi - lo)) * H]);
    const last = pts[pts.length - 1];
    $("#mem-curve").innerHTML = `<small class="muted">Depuis le ${new Date(h[0].day).toLocaleDateString("fr-FR", { day: "numeric", month: "long" })}</small>
      <svg viewBox="-4 -6 ${W + 8} ${H + 12}" role="img" aria-label="Évolution de ta mémoire : de ${h[0].pct} % à ${m.pct} %" preserveAspectRatio="none">
        <path d="M${pts.map((p) => p.map((v) => v.toFixed(1)).join(" ")).join(" L")}" fill="none" stroke="${color}" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round" vector-effect="non-scaling-stroke"/>
        <circle cx="${last[0].toFixed(1)}" cy="${last[1].toFixed(1)}" r="4" fill="${color}"/></svg>`;
  }
  const f = m.fading;
  $("#mem-fading").hidden = !f.count;
  $("#mem-fading-title").textContent = `${plural(f.count, "notion va", "notions vont")} s'effacer cette semaine`;
  $("#mem-fading-go").textContent = `Les revoir${f.count > f.items.length ? ` (${f.items.length} premières)` : ""} · ${f.minutes} min`;
}
$("#mem-fading-go").addEventListener("click", () => {
  const items = state.memory?.fading.items || [];
  if (items.length) runSession(items, { title: "Avant que ça s'efface", back: state.reviewScope.hash });
});

const reviewScope = () => state.reviewScope?.params || {};
const ownerQuery = () => new URLSearchParams(state.reviewScope?.owner || {});
const RHYTHM_TEXT = { 1: "une séance par jour", 2: "une séance tous les 2 jours", 3: "une séance tous les 3 jours", 7: "une séance par semaine" };
const dayShort = (iso) => new Date(`${iso}T00:00`).toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long" });
function dayWhen(iso) {
  const days = daysUntil(iso);
  return days === 0 ? "aujourd'hui" : days === 1 ? "demain" : dayShort(iso);
}

// ---- Onglet Réviser : plan (ou révision du jour), là où l'on bloque, quiz, partiel ----
async function renderScopeMain() {
  const scope = state.reviewScope;
  const [data, quizzes, plan] = await Promise.all([
    api(`/api/progress?${new URLSearchParams(reviewScope())}`),
    api("/api/quizzes"),
    scope.owner ? api(`/api/plan?${ownerQuery()}`) : null,
  ]);
  const scoped = data.courses.filter((c) => (reviewScope().course ? c.id === reviewScope().course
    : reviewScope().folder ? c.folder_id === reviewScope().folder : true));
  const ids = new Set(scoped.map((c) => c.id));
  state.scopePlan = plan;
  // L'anneau du bandeau : l'avancement de la révision du jour (déjà fait / à faire), puis ✓ quand c'est fini
  const done = data.done_today.cards + (mixQuestions() ? data.done_today.questions : 0);
  const left = data.today.cards + (mixQuestions() ? data.today.questions : 0);
  const ring = $("#hero-ring");
  ring.hidden = false;
  ring.classList.toggle("done", !left);
  const pct = left ? Math.round((100 * done) / (done + left)) : 100;
  ring.style.setProperty("--m", `${pct}%`);
  ring.style.setProperty("--c", scope.single ? subjectColor(reviewScope().course) : "var(--accent)");
  ring.querySelector("span").textContent = left ? `${pct}%` : "✓";
  ring.title = left ? `Quiz rapide : ${plural(done, "fait", "faits")} sur ${done + left} aujourd'hui` : "Quiz rapide fait pour aujourd'hui";
  $("#review-exam").hidden = true;  // les partiels sont rappelés sur la page Matières, à côté du bonjour

  // Plan de révision
  $("#plan-card").hidden = !plan;
  if (plan) renderPlan(plan);
  const { today } = data;
  $("#today-summary").innerHTML = today.cards || today.questions
    ? `<b>${today.cards}</b> carte${today.cards > 1 ? "s" : ""}${today.questions ? ` · <b>${today.questions}</b> question${today.questions > 1 ? "s" : ""} de quiz` : ""}`
    : "Tout est à jour";
  $("#start-today").disabled = !today.cards && !(today.questions && mixQuestions());
  // Le bandeau du haut : la séance du plan s'il y en a un, sinon la révision du jour
  const planned = plan?.plan;
  $("#hero-summary").innerHTML = planned
    ? `${plan.status.done_today ? "Séance du jour faite" : "Séance du plan à faire"} · ${plural(plan.session.cards, "carte", "cartes")} environ · ${planned.minutes} min`
    : (today.cards || today.questions ? `${$("#today-summary").innerHTML} · environ ${Math.max(1, Math.round(today.cards * 0.2
      + (mixQuestions() ? today.questions * 0.5 : 0)))} min` : "Tout est à jour : entraîne-toi sur ce que tu rates le plus");
  // Rien à revoir aujourd'hui : on peut quand même s'entraîner (questions tirées selon leur taux de réussite)
  state.heroPractice = !planned && $("#start-today").disabled;
  $("#hero-start").disabled = false;
  const weak = data.weak.cards + (mixQuestions() ? data.weak.questions : 0);
  $("#weak-start").hidden = !weak;
  $("#weak-count").textContent = `${plural(weak, "notion", "notions")} à retravailler`;
  $("#hero-start").textContent = planned && plan.status.done_today ? "Refaire une séance" : state.heroPractice ? "S'entraîner quand même" : "Commencer";
  if (state.reviewFile) {
    // Un seul cours de la matière : sa révision du jour (cartes à revoir et questions à reposer de ce cours)
    const peek = await api(`/api/session?${new URLSearchParams({ mode: "today", ...reviewScope(), file: state.reviewFile.id,
      questions: mixQuestions() ? "1" : "0" })}`).catch(() => ({ cards: 0, questions: 0 }));
    const n = peek.cards + peek.questions;
    $("#hero-summary").innerHTML = n ? `<b>${peek.cards}</b> carte${peek.cards > 1 ? "s" : ""}${peek.questions
      ? ` · <b>${peek.questions}</b> question${peek.questions > 1 ? "s" : ""} de quiz` : ""} à revoir dans « ${escapeHtml(fileLabel(state.reviewFile))} »`
      : `Tout est à jour dans « ${escapeHtml(fileLabel(state.reviewFile))} » : entraîne-toi sur ce que tu rates le plus`;
    state.heroPractice = !n;
    $("#hero-start").disabled = false;
    $("#hero-start").textContent = n ? "Commencer" : "S'entraîner quand même";
  }
  $("#today-note").innerHTML = scope.parent
    ? `Le plan de révision se règle sur le semestre : <a href="#/reviser/dossier/${scope.parent.id}">${escapeHtml(scope.parent.name)} →</a>`
    : "";

  // Par chapitre (quiz, cartes, tout mélangé) ; les quiz qui ne tiennent pas à un chapitre, à part.
  const fileParam = state.reviewFile ? { file: state.reviewFile.id } : {};
  const [byChapter, decks] = await Promise.all([renderMastery(),
    api(`/api/cards/decks?${new URLSearchParams({ ...reviewScope(), ...fileParam })}`)]);
  state.cardDecks = decks;
  const placed = new Set(byChapter.flatMap((c) => c.chapters.flatMap((ch) => ch.quizzes.map((q) => q.id))));
  const names = Object.fromEntries(scoped.map((c) => [c.id, c.name]));
  // Mode « Quiz » : tous les quiz du cours ou du semestre (ceux d'un chapitre d'abord)
  const all = quizzes.filter((q) => ids.has(q.course_id))
    .sort((a, b) => Number(!placed.has(a.id)) - Number(!placed.has(b.id)))
    .map((q) => ({ ...q, course_name: scope.single ? "" : names[q.course_id] }));
  state.scopeQuizzes = state.reviewFile ? all.filter((q) => ownerFile(q.scope, q.sources, state.reviewFiles)?.id === state.reviewFile.id) : all;
  renderScopeQuizzes();
  $("#mode-quiz-note").textContent = plural(state.scopeQuizzes.length, "quiz", "quiz");
  renderDecks();

  // Mode partiel : sur un cours. Depuis un semestre, on choisit le cours.
  const single = Boolean(scope.single);
  $("#partiel-pick").hidden = single;
  if (!single) {
    const pick = $("#partiel-course");
    const previous = pick.value;
    pick.innerHTML = scoped.map((c) => `<option value="${c.id}">${escapeHtml(c.name)}</option>`).join("");
    if (scoped.some((c) => c.id === previous)) pick.value = previous;
  }
  $("#start-partiel").disabled = !single && !scoped.length;
}

// Onglet Cartes : ton paquet, et la barre pour choisir combien de cartes (d'abord celles à revoir, puis celles où tu
// bloques, puis les autres). Dessous, un bouton rond déplie la grille de toutes les cartes.
function renderDecks() {
  const data = state.cardDecks;
  if (!data) return;
  state.deckChapter = null;
  $("#cards-chapters").innerHTML = "";
  const n = data.all;
  $("#mode-cartes-note").textContent = n.total ? `${plural(n.total, "carte", "cartes")}${n.due ? ` · ${n.due} à revoir` : ""}` : "aucune carte";
  $("#card-library").hidden = true;
  if (!n.total) {
    const single = state.reviewScope?.single;
    $("#card-decks").innerHTML = `<p class="muted">Pas encore de flashcards${single ? "." : " : crée-les depuis une matière."}</p>`
      + (single ? `<div class="head-actions"><a class="primary small button" href="#/cours/${state.reviewScope.params.course}/nouveau/cartes">+ Créer avec Claude</a>
        <button class="ghost small" type="button" id="grid-write">+ Écrire une carte</button></div>` : "");
    return;
  }
  $("#card-decks").innerHTML = `<div class="c1">
      <div class="c1-pile" aria-hidden="true"><i></i><i></i><i><b>${n.due || n.total}</b><small>${n.due ? "à revoir" : "cartes"}</small></i></div>
      <div class="c1-main">
        <p class="c1-lbl">Combien de cartes ?</p>
        <div class="c1-row"><div class="m1" id="deck-bar"></div><button class="primary" type="button" id="deck-go">Réviser →</button></div>
        <p class="muted small-text c1-note">${n.due ? `D'abord les ${plural(n.due, "carte", "cartes")} à revoir aujourd'hui, ` : "Tout est à jour : "}${n.weak ? `puis les ${n.weak} où tu bloques, ` : ""}puis les autres.</p>
      </div>
    </div>`;
  // Tes cartes : un bloc à part, sous la révision ; le haut des cartes dépasse jusqu'à ce qu'on fasse défiler
  $("#card-library").hidden = false;
  $("#card-library-count").textContent = `· ${n.total}`;
  $("#deck-grid").classList.add("peek");
  $("#deck-grid").style.maxHeight = "";
  $("#peek-arrow").hidden = false;
  state.grid = { items: [], filter: "all", q: "" };
  reloadCardGrid();
  const min = Math.min(5, n.total);
  state.deckCount = m1Bar($("#deck-bar"), { min, max: n.total, value: Math.min(n.total, Math.max(min, state.deckValue || n.due || 10)),
    unit: ["carte", "cartes"], onChange: (v) => { state.deckValue = v; } });
}
const deckWhere = () => ({ ...reviewScope(), ...(state.reviewFile ? { file: state.reviewFile.id } : {}) });
async function deckItems(mode) {
  return (await api(`/api/session?${new URLSearchParams({ ...deckWhere(), mode, filter: "all", questions: "0" })}`)).items;
}
["#card-decks", "#card-library"].forEach((box) => $(box).addEventListener("click", onDecksClick));
async function onDecksClick(e) {
  if (e.target.closest("#deck-go")) {
    // À revoir (dans l'ordre de la répétition espacée), puis où je bloque, puis les autres au hasard
    const [today, weak, all] = await Promise.all([deckItems("today"), deckItems("weak"), deckItems("cards")]);
    const seen = new Set(), order = [];
    for (const item of [...today, ...weak, ...shuffle(all)]) if (!seen.has(item.card.id)) { seen.add(item.card.id); order.push(item); }
    const items = order.slice(0, state.deckCount ? state.deckCount() : 10);
    if (items.length) runSession(items, { title: "Flashcards", back: state.reviewScope.hash });
  }
  if (e.target.closest("#peek-arrow, .card-grid-wrap.peek")) return revealCardGrid();
  const filter = e.target.closest("[data-grid-filter]");
  if (filter) { state.grid.filter = filter.dataset.gridFilter; drawCardGrid(); }
  // Modifier ou supprimer une carte : la même fenêtre que dans la séance, sans quitter la grille
  const edit = e.target.closest("[data-grid-edit]");
  if (edit) {
    const item = state.grid.items.find((i) => i.card.id === edit.dataset.gridEdit);
    return openCardDialog(item.card, { courseId: item.course_id, onSaved: () => drawCardGrid(),
      onDeleted: () => { state.grid.items.splice(state.grid.items.indexOf(item), 1); state.deck = null; drawCardGrid(); } });
  }
  // Ce qui était dans « Flashcards » de Mes cours : l'onglet Cartes est maintenant le seul endroit des cartes
  const act = e.target.closest("[data-grid-act]")?.dataset.gridAct;
  const course = state.reviewScope?.single ? { id: state.reviewScope.params.course, name: state.reviewScope.name } : null;
  if (act && course) {
    if (act === "clarify") {
      setStatus("#grid-status", `${await sendToClaude(clarifyRequest(course))} Il reformule les cartes et questions peu claires, ton suivi est gardé.`, true);
    }
    if (act === "import") { state.importFrom = "cartes"; $("#import-input").click(); }
    if (act === "export") exportItem("cards", course.id, "#grid-status");
    if (act === "clear" && await askConfirm("Effacer toutes les flashcards de cette matière (et leur suivi) ?")) {
      await api(`/api/courses/${course.id}/cards`, { method: "DELETE" });
      state.deck = null;
      route();
    }
    return;
  }
  if (e.target.closest("#grid-write")) {
    return openCardDialog(null, { courseId: state.reviewScope.params.course, onSaved: () => ($("#card-library").hidden ? route() : reloadCardGrid()) });
  }
  const card = e.target.closest(".gcard");
  if (card) card.classList.toggle("flipped");
  if (e.target.closest("#grid-go")) runSession(gridShown(), { title: "Flashcards", back: state.reviewScope.hash });
}
$("#card-library").addEventListener("input", (e) => {
  if (e.target.id === "grid-search") { state.grid.q = e.target.value; drawCardGrid(false); }
});

// La grille : toutes les cartes, avec leur état ; un clic retourne une carte
const cardDue = (c) => !c.reviews || (c.due ? c.due <= new Date().toISOString().slice(0, 10) : c.status !== "known");
const cardWeak = (c) => Boolean(c.reviews) && (c.last_rating === "again" || (!c.last_rating && c.status === "review"));  // comme srs.is_weak : ratée la dernière fois
const GRID_TESTS = { all: () => true, due: cardDue, weak: cardWeak, known: (c) => Boolean(c.reviews) && !cardDue(c) && !cardWeak(c) };
// La grille se dévoile : flèche, clic sur le haut des cartes, ou simplement en faisant défiler vers le bas
function revealCardGrid() {
  const box = $("#deck-grid");
  if (!box?.classList.contains("peek")) return;
  box.style.maxHeight = "150px";
  box.classList.remove("peek");
  $("#peek-arrow").hidden = true;
  requestAnimationFrame(() => { box.style.maxHeight = `${box.scrollHeight}px`; });
  box.addEventListener("transitionend", () => { box.style.maxHeight = ""; }, { once: true });
}
const peeking = () => !$("#view-review-scope").hidden && $("#deck-grid")?.classList.contains("peek") && $("#deck-grid").offsetParent;
pageScroll().addEventListener("wheel", (e) => { if (e.deltaY > 0 && peeking()) revealCardGrid(); }, { passive: true });
pageScroll().addEventListener("touchmove", () => { if (peeking()) revealCardGrid(); }, { passive: true });
document.addEventListener("keydown", (e) => {
  if (["ArrowDown", "PageDown"].includes(e.key) && !e.target.closest("input, textarea") && peeking()) revealCardGrid();
});
async function reloadCardGrid() {
  const items = await deckItems("cards");  // toujours dans le même ordre : par cours, puis comme dans le paquet
  items.sort((a, b) => a.course_name.localeCompare(b.course_name) || a.card.id.localeCompare(b.card.id));
  state.grid = { ...state.grid, items };
  state.deck = null;
  drawCardGrid();
}
function gridShown() {
  const g = state.grid, q = normalize(g.q || "");
  return g.items.filter((i) => GRID_TESTS[g.filter](i.card) && (!q || normalize(`${i.card.front} ${i.card.back}`).includes(q)));
}
function drawCardGrid(full = true) {
  const g = state.grid, shown = gridShown();
  const count = (f) => g.items.filter((i) => GRID_TESTS[f](i.card)).length;
  const several = new Set(g.items.map((i) => i.course_id)).size > 1;
  // Le même visuel que dans « Mes cours » et pendant les révisions : la plaque claire, crème ou nacrée selon où on en est
  const cards = shown.map((i) => { const r = cardRarity(i.card); return `<button type="button" class="gcard ${r.cls}" style="--c:${subjectColor(i.course_id)}" data-gcard="${i.card.id}">
      <span class="gedit" role="button" tabindex="-1" data-grid-edit="${i.card.id}" title="Modifier la carte" aria-label="Modifier la carte">${ICON_EDIT}</span>
      <span class="gface gfront"><span class="ghead">${several ? `<span class="gtag"><i></i>${escapeHtml(i.course_name)}</span>` : "<span></span>"}<span class="grarity">${r.label}</span></span>
        <span class="gtxt">${escapeHtml(plainMd(i.card.front))}</span></span>
      <span class="gface gback"><span class="gtxt">${escapeHtml(plainMd(i.card.back))}</span></span></button>`; }).join("")
    || `<p class="muted small-text">Aucune carte ici.</p>`;
  if (!full && $("#grid-cards")) { $("#grid-cards").innerHTML = cards; $("#grid-go").textContent = `Réviser ces ${plural(shown.length, "carte", "cartes")}`; return; }
  $("#deck-grid").innerHTML = `<div class="grid-head">
      <div class="filters mini">${[["all", `Toutes · ${g.items.length}`], ["due", `À revoir · ${count("due")}`], ["weak", `Je bloque · ${count("weak")}`], ["known", `Sues · ${count("known")}`]]
        .map(([f, label]) => `<button type="button" class="${g.filter === f ? "active" : ""}" data-grid-filter="${f}">${label}</button>`).join("")}</div>
      <input type="text" id="grid-search" placeholder="Rechercher…" value="${escapeHtml(g.q)}" autocomplete="off">
      ${state.reviewScope?.single ? `<button class="ghost small grid-write" type="button" id="grid-write">+ Écrire une carte</button>
      <a class="ghost small button grid-write" href="#/cours/${state.reviewScope.params.course}/nouveau/cartes">+ Créer avec Claude</a>
      ${kebab(`<button type="button" role="menuitem" data-grid-act="clarify">Relire avec Claude</button>
        <button type="button" role="menuitem" data-grid-act="import">Importer des cartes</button>
        <button type="button" role="menuitem" data-grid-act="export">Exporter les cartes</button>
        <button type="button" role="menuitem" class="danger" data-grid-act="clear">Effacer toutes les cartes</button>`, "Options des cartes")}` : ""}
      <button class="primary small" type="button" id="grid-go">Réviser ces ${plural(shown.length, "carte", "cartes")}</button>
    </div><p class="status" id="grid-status" hidden></p><div class="grid-cards" id="grid-cards">${cards}</div>`;
}
state.deckChapter = null;

// Mode Quiz : tous les quiz du cours ou du semestre
function renderScopeQuizzes() {
  const all = state.scopeQuizzes || [];
  const total = all.reduce((n, q) => n + q.count, 0);
  const size = state.quizSize || 10;
  $("#quiz-mix").hidden = !total;
  if (total) {
    const min = Math.min(QUIZ_MIN, total);
    state.mixCount = m1Bar($("#quiz-mix-bar"), { min, max: total, value: Math.min(total, Math.max(min, state.mixValue || size)),
      onChange: (n) => { state.mixValue = n; } });
  }
  const files = state.reviewFile ? [] : state.reviewFiles || [];
  if (!all.length) {
    $("#scope-quizzes").innerHTML = `<li class="empty muted">Pas encore de quiz : crée-les depuis « Cours ».</li>`;
    return;
  }
  if (files.length < 2) {
    $("#scope-quizzes").innerHTML = all.map((q) => quizItem(q, null, null, { play: true })).join("");
    return;
  }
  // Une matière à plusieurs cours (fichiers) : les quiz rangés par cours, chacun avec sa jauge « au hasard »
  const groups = files.map((f) => ({ f, quizzes: all.filter((q) => ownerFile(q.scope, q.sources, files)?.id === f.id) }))
    .filter((g) => g.quizzes.length);
  state.fileMix = {};
  $("#scope-quizzes").innerHTML = groups.map(({ f, quizzes }) => {
    const n = quizzes.reduce((sum, q) => sum + q.count, 0);
    return `<li class="quiz-file"><div class="quiz-file-head"><strong>${escapeHtml(fileLabel(f))}</strong>
        <small class="muted">${plural(quizzes.length, "quiz", "quiz")} · ${plural(n, "question", "questions")}</small></div>
      ${n >= 2 ? `<div class="quiz-mix file-mix"><div class="m1" data-file-bar="${f.id}" data-total="${n}"></div>
        <button class="ghost" type="button" data-file-mix="${f.id}">Au hasard →</button></div>` : ""}</li>`
      + quizzes.map((q) => quizItem(q, null, null, { play: true })).join("");
  }).join("");
  document.querySelectorAll("[data-file-bar]").forEach((bar) => {
    const total = Number(bar.dataset.total), min = Math.min(QUIZ_MIN, total), id = bar.dataset.fileBar;
    state.fileMix[id] = m1Bar(bar, { min, max: total, value: Math.min(total, Math.max(min, state.mixValue || size)), onChange: () => {} });
  });
}
// « Au hasard » dans un seul cours (fichier) de la matière
$("#scope-quizzes").addEventListener("click", async (e) => {
  const button = e.target.closest("[data-file-mix]");
  if (!button) return;
  const f = (state.reviewFiles || []).find((x) => x.id === button.dataset.fileMix);
  try {
    const data = await api("/api/custom-quiz", jsonBody("POST", { ...reviewScope(), file: f.id,
      questions: state.fileMix[f.id] ? state.fileMix[f.id]() : 10, cards: 0 }));
    runSession(data.items, { title: `Quiz au hasard · ${fileLabel(f)}`, back: state.reviewScope.hash });
  } catch (err) {
    notify(err.message);
  }
});

// Quelques questions au hasard dans tous les quiz du choix (un cours ou toute la matière)
$("#quiz-mix-start").addEventListener("click", async () => {
  const f = state.reviewFile;
  try {
    const data = await api("/api/custom-quiz", jsonBody("POST", { ...reviewScope(), ...(f ? { file: f.id } : {}),
      questions: state.mixCount ? state.mixCount() : 10, cards: 0 }));
    runSession(data.items, { title: `Quiz au hasard · ${f ? fileLabel(f) : state.reviewScope.name}`, back: state.reviewScope.hash });
  } catch (err) {
    notify(err.message);
  }
});

// Le bandeau « Révision du jour » : son bouton lance la séance (celle du plan s'il y en a un) ; ailleurs, il montre ses réglages
$("#hero-start").addEventListener("click", async (e) => {
  e.stopPropagation();
  const f = state.reviewFile;
  if (state.heroPractice) {  // tout est à jour : un entraînement libre (les questions ratées sortent plus souvent)
    try {
      const data = await api("/api/custom-quiz", jsonBody("POST", { ...reviewScope(), ...(f ? { file: f.id } : {}), questions: 10, cards: 5 }));
      if (!data.items?.length) return notify("Pas encore de quiz ni de flashcards ici : crée-les d'abord dans Cours.");
      return runSession(data.items, { title: `Entraînement · ${f ? fileLabel(f) : state.reviewScope.name}`, back: state.reviewScope.hash });
    } catch (err) { return notify(err.message); }
  }
  if (f) return startSession({ mode: "today", ...reviewScope(), file: f.id },
    { title: `Quiz rapide · ${fileLabel(f)}`, back: state.reviewScope.hash });
  if (state.scopePlan?.plan) $("#plan-start").click();
  else $("#start-today").click();
});
// Tout le bandeau est le bouton : un clic n'importe où lance la révision du jour
$("#today-hero").addEventListener("click", (e) => {
  if (e.target.closest("button, a") || $("#hero-start").disabled) return;
  $("#hero-start").click();
});
// Choix du cours (matière à plusieurs fichiers) : tout le Réviser suit (révision du jour, flashcards, quiz)
$("#review-files").addEventListener("click", (e) => {
  const chip = e.target.closest("[data-review-file]");
  if (!chip) return;
  const id = chip.dataset.reviewFile;
  try { localStorage.setItem(`pirouette.reviewFile.${state.reviewScope.params.course}`, id); } catch {}
  state.deckChapter = null;
  renderReviewFiles();
  renderScopeMain();
});
function renderReviewFiles() {
  const files = state.reviewFiles || [];
  const box = $("#review-files");
  box.hidden = files.length < 2;
  if (box.hidden) { state.reviewFile = null; return; }
  let id = "";
  try { id = localStorage.getItem(`pirouette.reviewFile.${state.reviewScope.params.course}`) || ""; } catch {}
  state.reviewFile = files.find((f) => f.id === id) || null;
  box.innerHTML = `<button type="button" class="${state.reviewFile ? "" : "active"}" data-review-file="">Toute la matière</button>`
    + files.map((f) => `<button type="button" class="${state.reviewFile === f ? "active" : ""}" data-review-file="${f.id}">${escapeHtml(fileLabel(f))}</button>`).join("");
}
$("#today-hero").addEventListener("keydown", (e) => {
  if ((e.key === "Enter" || e.key === " ") && e.target.id === "today-hero" && !$("#hero-start").disabled) { e.preventDefault(); $("#hero-start").click(); }
});

// Les chapitres de la matière (pour ranger ses quiz) ; ils ne s'affichent plus
async function renderMastery() {
  return api(`/api/mastery?${new URLSearchParams(reviewScope())}`).catch(() => []);
}

// Suivi : « Prêt pour les partiels ? » — un pourcentage pour tout, puis un par cours (ou par matière d'un semestre)
async function renderReadiness() {
  const data = await api(`/api/readiness?${new URLSearchParams(reviewScope())}`).catch(() => null);
  $("#mastery-card").hidden = !data?.items;
  if (!data?.items) return;
  const color = state.reviewScope.single ? subjectColor(reviewScope().course) : "var(--accent)";
  $("#prep-ring").style.setProperty("--m", `${data.pct}%`);
  $("#prep-ring").style.setProperty("--c", color);
  $("#prep-ring span").textContent = `${data.pct}%`;
  const exam = data.exam;
  $("#prep-sub").textContent = exam ? (exam.days > 0 ? `Partiels dans ${plural(exam.days, "jour", "jours")}` : "Semaine de partiels")
    : "Ce que tu maîtrises déjà, matière par matière";
  $("#mastery-list").innerHTML = data.groups.length > 1 ? data.groups.map((g) => `<li class="prep-row">
      <span class="prep-name">${escapeHtml(g.name)}</span>
      <span class="prep-bar"><i style="width:${g.pct}%;background:${color}"></i></span>
      <span class="prep-pct">${g.pct}%</span>
      <small class="muted prep-todo">${g.todo ? `${plural(g.todo, "notion", "notions")} à travailler` : "Tout est acquis"}</small></li>`).join("") : "";
}
function renderPlan(data) {
  const { plan, status } = data;
  $("#plan-setup").hidden = Boolean(plan);
  $("#plan-view").hidden = !plan;
  $("#plan-cancel").hidden = true;
  if (!plan) {
    $("#plan-save").textContent = "Lancer mon plan";
    return;
  }
  $("#plan-rhythm").textContent = `${RHYTHM_TEXT[plan.every]} · ${plan.minutes} min`;
  $("#plan-next").innerHTML = status.done_today
    ? `Séance faite. Prochaine séance : <b>${dayWhen(status.next)}</b>.`
    : plan.every > 1 && status.deadline !== status.next
      ? `<b>Séance à faire</b>, d'ici ${dayWhen(status.deadline)} · ${plural(data.session.cards, "carte", "cartes")} environ.`
      : `<b>Séance à faire aujourd'hui</b> · ${plural(data.session.cards, "carte", "cartes")} environ.`;
  $("#plan-regular").textContent = (status.total ? `${status.kept} séance${status.kept > 1 ? "s" : ""} tenue${status.kept > 1 ? "s" : ""} sur ${status.total}. ` : "")
    + status.message;
  $("#plan-start").textContent = status.done_today ? "Refaire une séance" : "Commencer la séance";
  $("#plan-start").className = status.done_today ? "ghost" : "primary";
}

$("#plan-save").addEventListener("click", async () => {
  const data = await api("/api/plan", jsonBody("PUT", {
    ...state.reviewScope.owner, every: Number($("#plan-every").value), minutes: Number($("#plan-minutes").value) }));
  state.scopePlan = data;
  renderPlan(data);
  $("#today-card").hidden = true;
});
$("#plan-edit").addEventListener("click", () => {
  const { plan } = state.scopePlan;
  $("#plan-every").value = plan.every;
  $("#plan-minutes").value = plan.minutes;
  $("#plan-setup").hidden = false;
  $("#plan-view").hidden = true;
  $("#plan-save").textContent = "Enregistrer";
  $("#plan-cancel").hidden = false;
});
$("#plan-cancel").addEventListener("click", () => renderPlan(state.scopePlan));
$("#plan-start").addEventListener("click", () => startSession(
  { mode: "plan", ...reviewScope(), minutes: state.scopePlan.plan.minutes },
  { title: "Séance du plan", back: state.reviewScope.hash }));

// ---- Onglet Rétroplanning ----
const RETRO_KINDS = { learn: "Chapitres", review: "Révision", consolidate: "Consolidation", blanc: "Partiel blanc" };

async function renderRetro() {
  const scope = state.reviewScope;
  $("#retro-elsewhere").hidden = Boolean(scope.owner);
  $("#retro-setup").hidden = $("#retro-view").hidden = true;
  if (!scope.owner) {
    $("#retro-elsewhere").innerHTML = `Le rétroplanning se construit sur le semestre de ce cours :
      <a href="#/reviser/dossier/${scope.parent.id}/planning">${escapeHtml(scope.parent.name)} →</a>`;
    return;
  }
  const [data, plan] = await Promise.all([api(`/api/retro?${ownerQuery()}`), api(`/api/plan?${ownerQuery()}`)]);
  state.retro = data;
  if (plan.plan) $("#retro-every").value = plan.plan.every;
  $("#review-exam").hidden = true;
  if (!data.retro) {
    $("#retro-setup").hidden = false;
    $("#retro-error").hidden = true;
    const future = data.exam && daysUntil(data.exam) > 0;
    $("#retro-exam").value = future ? data.exam : "";
    $("#retro-intro").textContent = future
      ? `Partiels le ${dayLong(data.exam)}, dans ${plural(daysUntil(data.exam), "jour", "jours")}. Pirouette répartit tes chapitres sur les séances, garde du temps pour consolider, puis finit par des partiels blancs.`
      : "Indique quand commence ta semaine de partiels : Pirouette répartit tes chapitres sur les séances d'ici là, garde du temps pour consolider, puis finit par des partiels blancs.";
    return;
  }
  const { retro } = data;
  $("#retro-view").hidden = false;
  const left = retro.sessions.filter((s) => !s.done && !s.past).length;
  $("#retro-summary").innerHTML = `<b>${examLabel(retro.exam)}</b> · ${RHYTHM_TEXT[retro.every]} · ${plural(left, "séance restante", "séances restantes")}`;
  $("#retro-list").innerHTML = retro.sessions.map((s) => retroItem(s)).join("");
}

function retroItem(s) {
  const when = s.today ? "Aujourd'hui" : daysUntil(s.date) === 1 ? "Demain" : dayShort(s.date);
  let body = "";
  if (s.kind === "learn") {
    body = s.units.map((u) => `<div class="retro-unit"><span>${escapeHtml(u.title)}${
      state.reviewScope.single ? "" : ` <small class="muted">· ${escapeHtml(u.course)}</small>`}</span>
      <span class="retro-actions">${u.quiz_id
        ? `<button class="${u.quiz_done ? "ghost" : "primary"} small" data-open-quiz="${u.quiz_id}">${u.quiz_done ? "Refaire le quiz" : "Quiz"}</button>`
        : ""}
        <button class="ghost small" data-retro-cards="${u.course_id}" data-title="${escapeHtml(u.title)}">Cartes</button></span></div>`).join("");
  } else if (s.kind === "blanc") {
    body = `<div class="retro-unit"><span>${escapeHtml(s.course)}</span><span class="retro-actions">
      <a class="button ghost small" href="#/reviser/cours/${s.course_id}/partiel">Préparer le partiel</a></span></div>`;
  } else {
    body = `<div class="retro-unit"><span class="muted">${s.kind === "consolidate"
      ? "Tes erreurs et les cartes où tu bloques." : "Les cartes du jour et quelques questions de tes quiz."}</span>
      <span class="retro-actions"><button class="ghost small" data-retro-start="${s.kind}">Commencer</button></span></div>`;
  }
  return `<li class="retro-item${s.done ? " done" : ""}${s.today ? " today" : ""}${s.past && !s.done ? " missed" : ""}">
    <label class="retro-check" title="Séance faite"><input type="checkbox" data-retro-check="${s.date}" ${s.done ? "checked" : ""}></label>
    <div class="retro-body"><div class="retro-when"><strong>${when}</strong><span class="muted">${RETRO_KINDS[s.kind]}</span></div>${body}</div>
  </li>`;
}

$("#retro-build").addEventListener("click", () => buildRetro(true));
$("#retro-rebuild").addEventListener("click", async () => {
  if (await askConfirm("Recalculer le rétroplanning à partir d'aujourd'hui ? Les séances faites sont gardées.")) buildRetro(false);
});
async function buildRetro(withDate) {
  try {
    await api("/api/retro", jsonBody("POST", { ...state.reviewScope.owner, every: Number($("#retro-every").value),
      exam: withDate ? $("#retro-exam").value : "" }));
  } catch (err) {
    return showError("#retro-error", err.message);
  }
  renderRetro();
}
$("#retro-delete").addEventListener("click", async () => {
  if (!await askConfirm("Supprimer le rétroplanning ?")) return;
  await api(`/api/retro?${ownerQuery()}`, { method: "DELETE" });
  renderRetro();
});
$("#retro-list").addEventListener("change", async (e) => {
  const box = e.target.closest("[data-retro-check]");
  if (!box) return;
  await api("/api/retro/session", jsonBody("PUT", { ...state.reviewScope.owner, date: box.dataset.retroCheck, done: box.checked }));
  renderRetro();
});
$("#retro-list").addEventListener("click", async (e) => {
  const cards = e.target.closest("[data-retro-cards]");
  if (cards) {
    return startSession({ mode: "chapter", course: cards.dataset.retroCards, chapter: cards.dataset.title, questions: "0" },
      { title: cards.dataset.title, back: state.reviewScope.hash });
  }
  const start = e.target.closest("[data-retro-start]");
  if (start) {
    const mode = start.dataset.retroStart === "consolidate" ? "weak" : "today";
    return startSession({ mode, ...reviewScope() },
      { title: mode === "weak" ? "Consolidation" : "Révision", back: state.reviewScope.hash });
  }
  const make = e.target.closest("[data-retro-make]");
  if (make) {
    make.disabled = true;
    const form = new FormData();
    form.append("provider", "local");
    form.append("num_questions", "0");  // tout le chapitre
    form.append("chapters", make.dataset.key);
    try {
      await api(`/api/courses/${make.dataset.retroMake}/quizzes/background`, { method: "POST", body: form });
      make.textContent = "Quiz en préparation…";
      jobsState.keepOpen = true;
      refreshJobs();
    } catch (err) {
      make.disabled = false;
      notify(err.message);
    }
  }
});

// Calendrier : une colonne par semaine (lundi en haut), plus foncé = plus de révisions.
function heatmapHtml(days) {
  const first = new Date(days[0].date);
  const pad = (first.getDay() + 6) % 7;
  const max = Math.max(1, ...days.map((d) => d.cards + d.questions));
  const level = (n) => (!n ? 0 : Math.min(4, Math.ceil((4 * n) / max)));
  return Array(pad).fill(`<span class="heat off"></span>`).join("") + days.map((d) => {
    const n = d.cards + d.questions;
    const label = `${new Date(d.date).toLocaleDateString("fr-FR", { weekday: "short", day: "numeric", month: "short" })} : `
      + (n ? `${plural(d.cards, "carte", "cartes")}, ${plural(d.questions, "question", "questions")}` : "rien");
    return `<span class="heat l${level(n)}" title="${label}"></span>`;
  }).join("");
}

// Accueil : les jours où tu as révisé (12 dernières semaines), discret, sous le bouton
async function renderHomeHeat(guiding) {
  const box = $("#home-heat");
  const data = guiding ? null : await api("/api/progress").catch(() => null);
  box.hidden = !data?.active_days;
  if (box.hidden) return;
  $("#home-heat-note").textContent = `· ${plural(data.active_days, "jour", "jours")} en 12 semaines`;
  $("#home-heatmap").innerHTML = heatmapHtml(data.days);
}

// Réviser : quatre modes (du jour, par chapitre, quiz, partiel) ; le dernier choisi est gardé
function setScopeMode(mode) {
  if (!["jour", "cartes", "quiz", "partiel"].includes(mode)) mode = mode === "chapitres" ? "cartes" : "jour";
  $("#scope-main").dataset.mode = mode;
  if (!$("#scope-main").hidden) $("#view-review-scope").dataset.place = mode;
  document.querySelectorAll("[data-scope-mode]").forEach((b) => {
    b.classList.toggle("active", b.dataset.scopeMode === mode);
    b.setAttribute("aria-selected", String(b.dataset.scopeMode === mode));
  });
}
$("#scope-modes").addEventListener("click", (e) => {
  const button = e.target.closest("[data-scope-mode]");
  if (button) setScopeMode(button.dataset.scopeMode);
});
setScopeMode("jour");

// ---- Onglet Suivi ----
async function renderProgress() {
  const [data] = await Promise.all([api(`/api/progress?${new URLSearchParams(reviewScope())}`), renderReadiness()]);
  const { week } = data;
  const pctText = (v) => (v === null ? "—" : `${v} %`);
  $("#review-exam").hidden = true;  // les partiels sont rappelés sur la page Matières, à côté du bonjour
  $("#pg-cards").textContent = week.cards;
  $("#pg-cards-success").textContent = pctText(week.cards_success);
  $("#pg-questions-success").textContent = pctText(week.questions_success);
  $("#progress-note").textContent = `· ${plural(data.active_days, "jour", "jours")} de révision`;

  $("#heatmap").innerHTML = heatmapHtml(data.days);

  const top = Math.max(1, ...data.forecast);
  const dayName = (i) => (i === 0 ? "Auj." : i === 1 ? "Dem." : new Date(Date.now() + i * 86400000).toLocaleDateString("fr-FR", { weekday: "short" }));
  $("#forecast").innerHTML = data.forecast.map((n, i) => `
    <div class="fc-col" title="${plural(n, "carte", "cartes")}"><span class="fc-num">${n || ""}</span>
      <span class="fc-bar" style="height:${Math.round((n / top) * 100)}%"></span><small>${dayName(i)}</small></div>`).join("");

  const pct = (v) => (v === null ? `<span class="muted">—</span>` : `${v} %`);
  const scope = reviewScope();
  const rows = data.courses.filter((c) => (scope.course ? c.id === scope.course : scope.folder ? c.folder_id === scope.folder : true));
  $("#course-progress-box").hidden = Boolean(state.reviewScope?.single);
  $("#course-progress").innerHTML = rows.length ? rows.map((c) => `
    <tr><td><a href="#/cours/${c.id}">${escapeHtml(c.name)}</a></td>
      <td>${c.cards ? `${c.known} / ${c.cards}` : `<span class="muted">—</span>`}</td>
      <td>${c.today || `<span class="muted">0</span>`}</td>
      <td>${c.weak ? `<b class="ko-text">${c.weak}</b>` : `<span class="muted">0</span>`}</td>
      <td>${pct(c.cards_success)}</td><td>${pct(c.questions_success)}</td>
      <td>${c.last ? formatDay(c.last) : `<span class="muted">jamais</span>`}</td></tr>`).join("")
    : `<tr><td colspan="7" class="muted">Aucune matière.</td></tr>`;
}

$("#start-today").addEventListener("click", () => startSession({ mode: "today", ...reviewScope() },
  { title: "Quiz rapide", back: state.reviewScope.hash }));
$("#start-partiel").addEventListener("click", () => {
  const id = reviewScope().course || $("#partiel-course").value;
  if (id) go(`#/reviser/cours/${id}/partiel`);
});

$("#card-ask-claude").addEventListener("click", async () => {
  const s = state.session, item = s?.items[s.index];
  if (!item || item.kind !== "card") return;
  const r = resultOf(s, item);
  const said = await sendToClaude(await tutorRequest({ course_id: item.course_id, course_name: item.course_name, question: item.card.front, expected: item.card.back,
    given: r?.given || s.checked?.given || "", source: item.card.source, card_id: item.card.id,
    correct: r ? !isMistake(r) : undefined }));
  showCardToast(said.split(":")[0]);
});
