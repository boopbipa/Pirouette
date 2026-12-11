const $ = (sel) => document.querySelector(sel);
const TYPE_LABELS = { qcm: "QCM", vrai_faux: "Vrai / Faux", reponse_courte: "Réponse courte", texte_a_trous: "Texte à trous" };
const BLANK = "_____";
// Sous Windows : les textes écrits pour le Mac (« ton Mac », ⌘Q, Finder…) sont reformulés à l'affichage,
// y compris ceux ajoutés plus tard par l'interface.
const ON_WINDOWS = /Windows/.test(navigator.userAgent);
const WINDOWS_WORDS = [
  [/quitte l'app Claude \(⌘Q\)/g, "ferme complètement l'app Claude (clic droit sur son icône près de l'horloge → Quitter)"],
  [/\(⌘Q\)/g, "(clic droit sur son icône près de l'horloge → Quitter)"],
  [/glisse Ollama dans Applications/g, "installe-le (Suivant, Suivant…)"],
  [/depuis tes Applications/g, "depuis le menu Démarrer"],
  [/la barre des menus/g, "la barre des tâches, près de l'horloge"],
  [/\bFinder\b/g, "Explorateur"],
  [/\bmacOS\b/g, "Windows"],
  [/pour Mac\b/g, "pour Windows"],
  [/l'app Mac( \(Pirouette\.app\))?/g, "l'app installée"],
  [/\b(ton|ce|le|du|un|au|sur|son) Mac\b/g, "$1 PC"],
];
function windowsText(node) {
  let text = node.nodeValue;
  if (!text || !/Mac|⌘|Finder|Applications|barre des menus/.test(text)) return;
  for (const [pattern, words] of WINDOWS_WORDS) text = text.replace(pattern, words);
  if (text !== node.nodeValue) node.nodeValue = text;
}
function windowsTexts(root) {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) windowsText(node);
}
if (ON_WINDOWS) {
  document.documentElement.classList.add("windows");
  windowsTexts(document.body);
  new MutationObserver((changes) => changes.forEach((change) => {
    if (change.type === "characterData") windowsText(change.target);
    change.addedNodes.forEach((node) => (node.nodeType === 3 ? windowsText(node) : node.nodeType === 1 && windowsTexts(node)));
  })).observe(document.body, { childList: true, subtree: true, characterData: true });
}

// Petites icônes dessinées (pas d'emoji dans l'app).
const svgIcon = (path) => `<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${path}</svg>`;
const ICON_EDIT = svgIcon('<path d="M4 20h4L19 9l-4-4L4 16z"/><path d="m13.5 6.5 4 4"/>');
const ICON_GEAR = svgIcon('<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>');
const ICON_CALENDAR = svgIcon('<rect x="3.5" y="5" width="17" height="15" rx="2"/><path d="M3.5 10h17M8 3v4M16 3v4"/>');
const ICON_ALERT = svgIcon('<path d="M4 5.5A1.5 1.5 0 0 1 5.5 4h13A1.5 1.5 0 0 1 20 5.5v9a1.5 1.5 0 0 1-1.5 1.5H10l-4.5 4v-4A1.5 1.5 0 0 1 4 14.5z"/><path d="M12 7.5v3.5M12 13.6h.01"/>');
// La petite bulle « Un problème avec cette question ? » (ses clics sont gérés dans 13-systeme.js)
function qtoolsHtml(items) {
  return `<span class="qtools">
    <button class="icon qtools-btn" type="button" aria-label="Un problème avec cette question ?" title="Un problème avec cette question ?">${ICON_ALERT}</button>
    <span class="plus-menu qtools-menu" hidden>${items.join("")}</span>
  </span>`;
}
const ICON_FILE = svgIcon('<path d="M14 3H6.5A1.5 1.5 0 0 0 5 4.5v15A1.5 1.5 0 0 0 6.5 21h11a1.5 1.5 0 0 0 1.5-1.5V8z"/><path d="M14 3v5h5M9 13h6M9 17h4"/>');
const ICON_TRASH = svgIcon('<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>');
// Icônes au trait, comme le reste de l'app : elles remplacent les emojis en couleur (menus, nouveautés, chrono…)
const ICONS = {
  msg: '<path d="M5 5h14a1.5 1.5 0 0 1 1.5 1.5v9A1.5 1.5 0 0 1 19 17h-8l-4.5 3.5V17H5a1.5 1.5 0 0 1-1.5-1.5v-9A1.5 1.5 0 0 1 5 5z"/>',
  book: '<path d="M12 7v13"/><path d="M3.5 5.5A1.5 1.5 0 0 1 5 4h3.5A3.5 3.5 0 0 1 12 7.5 3.5 3.5 0 0 1 15.5 4H19a1.5 1.5 0 0 1 1.5 1.5v11A1.5 1.5 0 0 1 19 18h-4.5a2.5 2.5 0 0 0-2.5 2.5A2.5 2.5 0 0 0 9.5 18H5a1.5 1.5 0 0 1-1.5-1.5z"/>',
  swords: '<path d="M14.5 17.5 3 6V3h3l11.5 11.5M13 19l6-6M16 16l4 4M19 21l2-2M14.5 6.5 18 3h3v3l-3.5 3.5M5 14l4 4M7 17l-3 3M3 19l2 2"/>',
  bell: '<path d="M6 9a6 6 0 0 1 12 0c0 6 2.5 8 2.5 8h-17S6 15 6 9"/><path d="M10.3 20.5a2 2 0 0 0 3.4 0"/>',
  plug: '<path d="M12 21v-4M9 8V3M15 8V3M18 8v4a5 5 0 0 1-5 5h-2a5 5 0 0 1-5-5V8z"/>',
  pulse: '<path d="M21 12h-4l-3 8-4-16-3 8H3"/>',
  dice: '<rect x="3.5" y="3.5" width="17" height="17" rx="3"/><path d="M8.5 8.5h.01M12 12h.01M15.5 15.5h.01" stroke-width="2.6"/>',
  users: '<path d="M15.5 20v-1.5a4 4 0 0 0-4-4h-5a4 4 0 0 0-4 4V20"/><circle cx="9" cy="7.5" r="3.5"/><path d="M21.5 20v-1.5a4 4 0 0 0-3-3.9M15.5 4.1a3.5 3.5 0 0 1 0 6.8"/>',
  flag: '<path d="M5 21V4M5 15s1-1 4-1 5 2 8 2 3-1 3-1V4s-1 1-3 1-5-2-8-2-4 1-4 1"/>',
  trophy: '<path d="M8 21h8M12 16.5V21M7 4h10v5a5 5 0 0 1-10 0z"/><path d="M17 5.5h3V7a3 3 0 0 1-3 3M7 5.5H4V7a3 3 0 0 0 3 3"/>',
  window: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 9h18M12 9v11"/>',
  search: '<circle cx="11" cy="11" r="6.5"/><path d="m20 20-4.4-4.4"/>',
  shuffle: '<path d="M3 17h2.5a4 4 0 0 0 3.3-1.7l5.4-7.6A4 4 0 0 1 17.5 6H21M18 3l3 3-3 3M3 7h2.5a4 4 0 0 1 3 1.4M21 18h-3.5a4 4 0 0 1-3-1.4M18 15l3 3-3 3"/>',
  target: '<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1.5"/>',
  note: '<path d="M14 3H6.5A1.5 1.5 0 0 0 5 4.5v15A1.5 1.5 0 0 0 6.5 21h11a1.5 1.5 0 0 0 1.5-1.5V8z"/><path d="M14 3v5h5M9 13h6M9 17h4"/>',
  cards: '<rect x="3" y="6" width="12" height="15" rx="2"/><path d="M8 3h11a2 2 0 0 1 2 2v12"/>',
  scissors: '<circle cx="6" cy="6" r="3"/><circle cx="6" cy="18" r="3"/><path d="M20 4 8.1 15.9M14.5 14.5 20 20M8.1 8.1 12 12"/>',
  timer: '<circle cx="12" cy="13.5" r="7.5"/><path d="M12 10v3.5l2.2 2.2M10 2.5h4"/>',
  pin: '<path d="M12 16.5V22M9 4h6l-1 5 3.5 3.5v2h-11v-2L10 9z"/>',
  check: '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
  alert: '<path d="M12 4 2.8 19.5h18.4z"/><path d="M12 10v4M12 17h.01"/>',
  chip: '<rect x="6" y="6" width="12" height="12" rx="2"/><path d="M9.5 2.5V6M14.5 2.5V6M9.5 18v3.5M14.5 18v3.5M2.5 9.5H6M2.5 14.5H6M18 9.5h3.5M18 14.5h3.5"/>',
};
const icon = (name) => svgIcon(ICONS[name]);
const ICON_TIMER = icon("timer");
// Les nouveautés gardent leurs emojis dans WHATS_NEW (lisibles dans le code) : on les affiche en icônes au trait
const NEWS_ICONS = { "👥": "users", "🔔": "bell", "📱": "chip", "🩺": "pulse", "💬": "msg", "📚": "book", "⚔️": "swords", "🔔": "bell", "🔌": "plug", "🩺": "pulse", "🎲": "dice", "👥": "users",
  "🏁": "flag", "🏆": "trophy", "🪟": "window", "🔍": "search", "🔀": "shuffle", "🎯": "target", "📝": "note", "🃏": "cards", "✂": "scissors",
  "⏱": "timer", "📌": "pin", "🦙": "chip" };

const state = {
  config: null,
  configTimer: null,
  course: null,     // cours affiché
  quiz: null,       // quiz complet en cours
  questions: [],    // questions de la session en cours
  index: 0,
  results: [],      // { question, given, correct }
  answered: false,  // la question affichée a-t-elle été validée ?
  fullRun: false,   // session sur toutes les questions (compte dans l'historique des scores)
  deck: null,       // paquet de flashcards du cours affiché
  newCards: null,   // cartes qui viennent d'être ajoutées (repérées dans la grille)
  tab: null,        // entrée du cours affichée : quiz, cartes ou fichiers
  createKind: null, // page de création : "quiz" ou "cartes"
  keepSelection: false, // garder les chapitres cochés en ouvrant la page de création
  cards: null,      // session de flashcards en cours
  profile: null,    // prénom affiché sur l'accueil
  excluded: {},     // par cours : chapitres décochés (tout le reste est coché, y compris les nouveaux)
  detecting: false, // l'IA est en train de repérer des chapitres
};

// Suivi des créations en arrière-plan (voir plus bas) : déclaré ici, la navigation s'en sert dès le démarrage.
const jobsState = { list: [], timer: null, open: false, keepOpen: false, seen: new Set() };

// ---------- Navigation ----------
// La page défile dans #page-scroll (la barre du haut reste fixe, même quand la page rebondit en fin de défilement)
const pageScroll = () => document.getElementById("page-scroll");
function show(view) {
  // Réviser ↔ Mes cours d'une matière : le titre et les onglets restent à leur place, seul le dessous apparaît
  // (sinon toute la page refait son entrée, comme si on changeait d'endroit)
  const before = document.querySelector(".view:not([hidden])")?.id;
  const pair = ["view-review-scope", "view-course"];
  document.body.classList.toggle("same-subject", pair.includes(before) && pair.includes(`view-${view}`));
  document.querySelectorAll(".view").forEach((v) => (v.hidden = v.id !== `view-${view}`));
  document.body.classList.toggle("on-home", view === "home");  // l'accueil a déjà son grand logo au centre
  // Séances, quiz et partiels : mode concentration (fond noir, rien que la carte ou la question)
  const focus = ["cards", "quiz", "exam", "live"].includes(view);
  // En entrant dans une séance ou un quiz : le mode jour ou nuit choisi dans les Réglages (l'interrupteur ne vaut que pour la séance)
  if (focus && !document.body.classList.contains("focus")) applyFocusTheme();
  document.body.classList.toggle("focus", focus);
  if (view !== "live") stopLive();
  if (view !== "cards") document.body.classList.remove("card-zoomed");
  pageScroll().scrollTo(0, 0);
  // Flèches, Page bas, Espace : c'est ce cadre qui défile (sauf si on écrit dans un champ)
  if (document.activeElement === document.body) pageScroll().focus({ preventScroll: true });
}

// #/ accueil · #/cours mes cours · #/cours/<id> un cours · #/cours/<id>/quiz|cartes|fichiers une partie du cours
// #/cours/<id>/nouveau/quiz|cartes création · #/reviser (choix) · #/reviser/tout|dossier/<id>|cours/<id> · #/reglages
async function route() {
  const hash = location.hash;
  stopSpeaking();
  // Le suivi des créations se replie quand on change de page (sauf juste après avoir lancé une création).
  if (jobsState.keepOpen) jobsState.keepOpen = false;
  else foldJobs();
  const match = hash.match(/^#\/cours\/([0-9a-f]{12})(?:\/(nouveau\/)?([a-z]+))?/);
  // Lien actif du menu du haut
  const section = !hash || hash === "#/" ? "accueil"
    : hash.startsWith("#/cours") || hash.startsWith("#/nouveau-cours") || hash.startsWith("#/reviser") ? "cours"
      : hash.startsWith("#/social/defis") ? "defis" : hash.slice(2).split("/")[0];
  document.querySelectorAll("[data-nav]").forEach((a) => a.classList.toggle("on", a.dataset.nav === section));
  try {
    if (match && match[2]) await openCreate(match[1], match[3] === "quiz" ? "quiz" : "cartes");
    else if (match) await openCourse(match[1], match[3]);
    else if (hash.startsWith("#/direct/")) await openLive(hash.split("/")[2]);
    else if (hash.startsWith("#/reglages")) { await openSettings(); showPref(hash.split("/")[2]); }
    else if (hash.startsWith("#/defis") || hash.startsWith("#/social/defis")) await openOnline();
    // Anciens liens des messages : la conversation s'ouvre dans sa fenêtre (en bas à droite), sur l'accueil
    else if (hash.startsWith("#/messages") || hash.startsWith("#/social")) {
      const room = hash.split("/")[2];
      history.replaceState(null, "", "#/");
      await openHome();
      if (room) { await loadRooms(); openChat(room); } else togglePanel(true);
    }
    else if (hash.match(/^#\/reviser\/(tout|dossier|cours)/)) await openReviewScope(...hash.slice(10).split("/"));
    else if (hash.startsWith("#/reviser")) {  // l'ancienne page Réviser : c'est maintenant la liste des matières
      history.replaceState(null, "", "#/cours");
      await loadCourses();
    }
    else if (hash.startsWith("#/nouveau-cours")) {
      await loadCourses();
      history.replaceState(null, "", "#/cours");
      openNewCourse();
    }
    else if (hash.startsWith("#/cours")) await loadCourses();
    else if (hash.startsWith("#/accueil")) {
      await openAccueil();
      // Depuis la barre des menus du Mac : le quiz du jour (#/accueil/quiz) ou une révision (#/accueil/r/<cours>)
      const [, , go, pick] = hash.slice(1).split("/");
      if (go === "quiz" || go === "r") {
        history.replaceState(null, "", "#/accueil");
        if (go === "quiz") $("#rev-queue [data-q=go], #rev-queue [data-q=quiz]")?.click();
        else if (go === "r" && pick) {
          const r = (state.revisions?.today || []).find((x) => `${x.course_id}:${x.file_id}` === pick);
          startSession({ mode: "revision", pick }, { title: r ? `${r.course} · ${r.title}` : "Révision", back: "#/accueil" });
        }
      }
    }
    else if (hash.startsWith("#/planning")) await openPlanning();
    else await openStart();
  } catch (err) {
    notify(err.message);
    location.hash = "#/cours";
  }
}

// ---------- Les menus en pastille : la pastille qui suit l'onglet (« liquid glass ») ----------
// Barre du haut, onglets d'une matière (Aujourd'hui, Quiz…), Cours | Réglages, Social : une seule pastille par menu.
// En changeant d'onglet, elle s'étire jusqu'au nouveau (en couvrant les deux), s'aplatit un peu, puis se rétracte
// dessus avec un léger rebond — comme une goutte. On peut aussi l'attraper à la souris et la faire glisser : en la
// lâchant sur un onglet, on y va.
function liquidNav(nav, { items, active }) {
  let glider = nav.querySelector(":scope > .nav-glider");
  if (!glider) {
    glider = Object.assign(document.createElement("span"), { className: "nav-glider" });
    glider.setAttribute("aria-hidden", "true");
    nav.prepend(glider);
  }
  nav.classList.add("liquid");
  const list = () => [...nav.querySelectorAll(items)].filter((a) => !a.hidden && a.offsetWidth);
  const current = () => list().find((a) => a.matches(active));
  let at = null, drag = null, swallowClick = false;
  const place = (x, w, y, h) => Object.assign(glider.style, { left: `${x}px`, width: `${w}px`, top: `${y}px`, height: `${h}px` });
  function move() {
    if (drag) return;
    const on = current();
    nav.classList.toggle("glide", Boolean(on));
    if (!on) { at = null; return; }
    const x = on.offsetLeft, w = on.offsetWidth, y = on.offsetTop, h = on.offsetHeight;
    if (at && (at.x !== x || at.w !== w) && !matchMedia("(prefers-reduced-motion: reduce)").matches) {
      const left = Math.min(at.x, x), right = Math.max(at.x + at.w, x + w), dir = x > at.x ? 1 : -1;
      glider.animate([
        { left: `${at.x}px`, width: `${at.w}px`, transform: "scaleY(1)" },
        { left: `${left}px`, width: `${right - left}px`, transform: "scaleY(.84)", offset: .45 },
        { left: `${x + dir * 3}px`, width: `${w}px`, transform: "scaleY(1.05)", offset: .8 },
        { left: `${x}px`, width: `${w}px`, transform: "scaleY(1)" },
      ], { duration: 520, easing: "cubic-bezier(.3, .7, .3, 1)" });
    }
    place(x, w, y, h);
    at = { x, w };
  }
  const settle = () => { at = null; move(); };  // sans animation (menu qui apparaît, fenêtre redimensionnée)
  new MutationObserver(() => requestAnimationFrame(move)).observe(nav, { subtree: true, attributes: true, attributeFilter: ["class", "hidden"] });
  new ResizeObserver(() => requestAnimationFrame(settle)).observe(nav);
  // Attraper la pastille : elle suit la souris, s'ajuste à l'onglet survolé ; lâchée, on va sur cet onglet
  const under = (clientX) => {
    const box = nav.getBoundingClientRect(), x = clientX - box.left;
    return list().reduce((best, a) => Math.abs(a.offsetLeft + a.offsetWidth / 2 - x) < Math.abs(best.offsetLeft + best.offsetWidth / 2 - x) ? a : best);
  };
  nav.addEventListener("pointerdown", (e) => {
    const on = current();
    if (!on || e.button !== 0 || e.pointerType === "touch" || !on.contains(e.target)) return;
    drag = { x0: e.clientX, grab: e.clientX - nav.getBoundingClientRect().left - on.offsetLeft, moved: false, over: on, id: e.pointerId };
  });
  nav.addEventListener("pointermove", (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    if (!drag.moved && Math.abs(e.clientX - drag.x0) < 5) return;
    if (!drag.moved) { drag.moved = true; nav.setPointerCapture(e.pointerId); nav.classList.add("dragging"); drag.over.classList.add("glide-over"); }
    const over = under(e.clientX), box = nav.getBoundingClientRect();
    const first = list()[0], last = list().at(-1);
    const x = Math.min(Math.max(e.clientX - box.left - drag.grab, first.offsetLeft), last.offsetLeft + last.offsetWidth - over.offsetWidth);
    glider.style.transition = "width .18s ease";
    place(x, over.offsetWidth, over.offsetTop, over.offsetHeight);
    if (over !== drag.over) { drag.over?.classList.remove("glide-over"); over.classList.add("glide-over"); drag.over = over; }
  });
  const drop = (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    const { moved, over } = drag;
    drag = null;
    nav.classList.remove("dragging");
    glider.style.transition = "";
    over?.classList.remove("glide-over");
    if (!moved) return;
    at = { x: glider.offsetLeft, w: glider.offsetWidth };
    if (over && !over.matches(active)) over.click();
    swallowClick = true;  // le clic que le navigateur envoie après le relâchement ne compte pas
    setTimeout(() => { swallowClick = false; }, 0);
    requestAnimationFrame(move);
  };
  // Un lien se glisse tout seul (glisser-déposer du navigateur), ce qui annulerait le geste : pas dans ces menus
  nav.addEventListener("dragstart", (e) => e.preventDefault());
  nav.addEventListener("pointerup", drop);
  nav.addEventListener("pointercancel", drop);
  nav.addEventListener("click", (e) => { if (swallowClick) { e.preventDefault(); e.stopImmediatePropagation(); } }, true);
  addEventListener("resize", settle);
  document.fonts?.ready.then(settle);
  settle();
}
liquidNav($(".nav-pill"), { items: "a[data-nav]", active: ".on" });
document.querySelectorAll(".scope-tabs").forEach((nav) => liquidNav(nav, { items: ":scope > a", active: ".active" }));

// ---------- Fil d'Ariane : où je suis, et un clic pour remonter ----------
// crumbs : [{ label, href }] ; le dernier est la page affichée (pas de lien).
function setCrumbs(crumbs = []) {
  const nav = $("#crumbs");
  nav.hidden = crumbs.length < 2;
  nav.innerHTML = crumbs.map((c, i) => i < crumbs.length - 1
    ? `<a href="${c.href}">${escapeHtml(c.label)}</a><span class="sep" aria-hidden="true">›</span>`
    : `<span class="here" aria-current="page">${escapeHtml(c.label)}</span>`).join("");
}
const COURSES_CRUMB = { label: "Mes matières", href: "#/cours" };
const TAB_NAMES = { chapitres: "Chapitres", quiz: "Quiz", cartes: "Flashcards", fichiers: "Fichiers" };
function courseCrumbs(course, tab = null, ...more) {
  const list = [COURSES_CRUMB, { label: course.name, href: `#/reviser/cours/${course.id}` }, { label: "Cours", href: `#/cours/${course.id}` }];
  if (tab) list.push({ label: TAB_NAMES[tab], href: `#/cours/${course.id}/${tab}` });
  return [...list, ...more.map((label) => ({ label }))];
}
window.addEventListener("hashchange", () => pageLoaded.then(route));  // pas avant que tous les fichiers soient lus

// Glisser à deux doigts vers la droite sur le trackpad : page précédente, comme dans Safari (une petite flèche
// apparaît au bord gauche et suit le geste). Jamais pendant un quiz, une séance ou un partiel, ni dans une fenêtre
// ouverte ou une zone qui défile de côté.
const swipeBack = { x: 0, done: false, idle: null, el: null };
function sideScroller(el) {
  for (; el && el !== document.body; el = el.parentElement) {
    if (el.scrollWidth > el.clientWidth + 1 && el.scrollLeft > 0 && /auto|scroll/.test(getComputedStyle(el).overflowX)) return true;
  }
  return false;
}
function showSwipeBack(progress) {
  if (!swipeBack.el) {
    swipeBack.el = Object.assign(document.createElement("div"), { className: "swipe-back", textContent: "‹" });
    swipeBack.el.setAttribute("aria-hidden", "true");
    document.body.append(swipeBack.el);
  }
  swipeBack.el.style.setProperty("--p", Math.min(1, progress).toFixed(3));
  swipeBack.el.classList.toggle("ready", progress >= 1);
}
window.addEventListener("wheel", (e) => {
  const reset = () => { swipeBack.x = 0; swipeBack.done = false; showSwipeBack(0); };
  clearTimeout(swipeBack.idle);
  swipeBack.idle = setTimeout(reset, 220);  // le geste (et son élan) fini, on repart de zéro
  if (swipeBack.done) return;
  if (e.ctrlKey || document.body.classList.contains("focus") || document.querySelector("dialog[open]") || sideScroller(e.target)) {
    if (swipeBack.x) reset();
    return;
  }
  if (Math.abs(e.deltaX) <= Math.abs(e.deltaY)) return;  // on fait défiler la page : rien à voir
  swipeBack.x = Math.min(0, swipeBack.x + e.deltaX);  // doigts vers la droite = deltaX négatif
  const progress = -swipeBack.x / 160;
  showSwipeBack(progress);
  if (progress >= 1) {
    swipeBack.done = true;
    history.back();
    setTimeout(() => showSwipeBack(0), 180);
  }
}, { passive: true });

// Utilisé partout (dès les premières réponses du serveur) : ici, dans le premier fichier chargé
function escapeHtml(s) {
  return String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}
// Les fichiers de l'interface se chargent l'un après l'autre : sur un PC lent, une réponse du serveur arrivait parfois
// avant que les derniers soient lus (« escapeHtml is not defined »). Toute réponse attend donc qu'ils le soient tous.
const pageLoaded = document.readyState === "loading"
  ? new Promise((resolve) => document.addEventListener("DOMContentLoaded", resolve, { once: true })) : Promise.resolve();
async function api(url, options = {}) {
  await pageLoaded;
  const response = await fetch(url, options);
  if (!response.ok) {
    const body = await response.json().catch(() => ({}));
    throw new Error(body.detail || `Erreur ${response.status}`);
  }
  const data = await response.json();
  if (url.startsWith("/api/courses")) noteColors(data);
  return data;
}
// Zone où déposer des fichiers. Le compteur évite le clignotement : « dragleave » part aussi quand on passe
// d'un enfant à l'autre de la zone. `glow` : l'élément qui s'éclaire (la zone elle-même par défaut).
function dropTarget(zone, onFiles, glow = zone) {
  let depth = 0;
  const hasFiles = (e) => [...(e.dataTransfer?.types || [])].includes("Files");
  zone.addEventListener("dragenter", (e) => { if (!hasFiles(e)) return; e.preventDefault(); depth += 1; glow.classList.add("over"); });
  zone.addEventListener("dragover", (e) => { if (!hasFiles(e)) return; e.preventDefault(); e.dataTransfer.dropEffect = "copy"; });
  zone.addEventListener("dragleave", () => { depth = Math.max(0, depth - 1); if (!depth) glow.classList.remove("over"); });
  zone.addEventListener("drop", (e) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    e.stopPropagation();
    depth = 0;
    glow.classList.remove("over");
    if (e.dataTransfer.files.length) onFiles(e.dataTransfer.files);
  });
}
// Un fichier lâché à côté d'une zone ne doit pas ouvrir le PDF à la place de Pirouette.
["dragover", "drop"].forEach((ev) => window.addEventListener(ev, (e) => {
  if ([...(e.dataTransfer?.types || [])].includes("Files")) e.preventDefault();
}));
const jsonBody = (method, data) => ({ method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(data) });
