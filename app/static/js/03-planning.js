// ---------- Planning : la semaine ----------
const hourText = (iso) => { const h = Number(iso.slice(11, 13)), m = iso.slice(14, 16); return m === "00" ? `${h} h` : `${h} h ${m}`; };
const PLAN_FROM = 8, PLAN_TO = 22;
let PLAN_H = 700;  // la hauteur de la grille : ajustée à la fenêtre (toute la journée visible sans défiler)
// Les révisions d'un jour, à leur heure ; si deux se touchent à l'écran, la suivante est posée juste en dessous
// (une révision de 5 min ferait sinon 4 px de haut, sous la suivante : impossible à attraper)
function wkBlocks(revs) {
  const px = (iso) => {
    const h = Number(iso.slice(11, 13)) + Number(iso.slice(14, 16)) / 60;
    return Math.max(0, Math.min(PLAN_H, ((h - PLAN_FROM) / (PLAN_TO - PLAN_FROM)) * PLAN_H));
  };
  let bottom = -1;
  const blocks = revs.filter((r) => r.start).sort((a, b) => a.start.localeCompare(b.start)).map((r) => {
    const top = Math.max(px(r.start), bottom + 2);
    const height = Math.max(26, px(r.end) - px(r.start));
    bottom = top + height;
    return { ...r, top, height };
  });
  // Trop de révisions le même soir : la pile remonte pour rester dans la grille (elle débordait sous le planning)
  const over = Math.min(bottom - PLAN_H, blocks[0]?.top ?? 0);
  return over > 0 ? blocks.map((b) => ({ ...b, top: b.top - over })) : blocks;
}  // heures montrées (les séances hors de ces heures sont collées au bord)
// La charge d'un jour, sous sa date : le temps de révision qui reste (et les heures de cours, au survol)
function wkLoad(revs, classes) {
  const left = revs.filter((r) => r.state !== "done").reduce((n, r) => n + (r.minutes || 0), 0);
  const done = revs.length && revs.every((r) => r.state === "done");
  const school = classes.filter((c) => !c.cancelled).reduce((n, c) => n + (new Date(c.end) - new Date(c.start)) / 60000, 0);
  if (!left && !done) return `<small class="wk-load none">&nbsp;</small>`;
  const tip = `${left ? `${minLabel(left)} de révisions` : "Révisions faites"}${school ? ` · ${minLabel(Math.round(school))} de cours` : ""}`;
  return `<small class="wk-load${done ? " done" : left >= 90 ? " heavy" : ""}" title="${tip}">${done ? "✓ fait" : minLabel(left)}</small>`;
}
function isoDay(d) { return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; }
async function openPlanning(start = state.planStart, keepScroll = false) {
  const scrolled = keepScroll ? pageScroll().scrollTop : 0;
  const data = await api(`/api/agenda/week${start ? `?start=${start}` : ""}`);
  // Les révisions programmées (« tous les jours cette semaine, mon glossaire »)
  const sunday = new Date(`${data.monday}T12:00:00`); sunday.setDate(sunday.getDate() + 6);
  const planned = (await api(`/api/planned?start=${data.monday}&end=${isoDay(sunday)}`).catch(() => ({ days: {} }))).days || {};
  state.plannedWeek = planned;
  // La journée entière tient dans la fenêtre : la grille prend la hauteur qui reste sous les en-têtes des jours
  PLAN_H = Math.round(Math.max(380, Math.min(760, window.innerHeight - 300)));
  $("#wk-week").style.setProperty("--wk-h", `${PLAN_H}px`);
  state.planStart = data.monday;
  setCrumbs();
  const monday = new Date(`${data.monday}T12:00:00`);
  const days = [...Array(7)].map((_, i) => { const d = new Date(monday); d.setDate(d.getDate() + i); return d; });
  const today = isoDay(new Date());
  const hasSunday = data.classes.some((c) => c.start.startsWith(isoDay(days[6]))) || (data.revisions[isoDay(days[6])] || []).length
    || (planned[isoDay(days[6])] || []).length;
  const shown = hasSunday ? days : days.slice(0, 6);
  const last = days[6];
  $("#wk-sub").textContent = `Du ${monday.toLocaleDateString("fr-FR", { day: "numeric", month: "long" })} au ${last.toLocaleDateString("fr-FR", { day: "numeric", month: "long" })}`
    + (data.error ? ` · emploi du temps pas relu : ${data.error}` : "");
  $("#wk-empty").hidden = data.url;
  noteColors(Object.values(data.revisions).flat().map((r) => ({ id: r.course_id, color: r.color })));
  noteColors(data.classes.filter((c) => c.course_id).map((c) => ({ id: c.course_id, color: c.color })));
  const span = PLAN_TO - PLAN_FROM;
  const pos = (iso) => {
    const h = Number(iso.slice(11, 13)) + Number(iso.slice(14, 16)) / 60;
    return Math.max(0, Math.min(100, ((h - PLAN_FROM) / span) * 100));
  };
  $("#wk-week").style.setProperty("--days", shown.length);
  $("#wk-week").innerHTML = `<div class="wk-hours">${[...Array(span / 2 + 1)].map((_, i) => `<span style="top:${(i * 2 / span) * 100}%">${PLAN_FROM + i * 2} h</span>`).join("")}</div>`
    + shown.map((d) => {
      const key = isoDay(d);
      const revs = data.revisions[key] || [];
      const cls = data.classes.filter((c) => c.start.startsWith(key));
      const plans = planned[key] || [];
      const planChip = (p) => `<button type="button" class="wk-rev is-planned${p.done ? " is-done" : ""}" style="--c:${subjectColor(p.course_id)}" data-planned="${p.id}" data-day="${key}"
        title="${escapeHtml(`Programmé : ${p.course} · ${p.title}`)}">${p.done ? "✓ " : "★ "}${escapeHtml(p.kind === "course" ? p.course : p.title)}</button>`;
      const planBlock = (p) => `<div class="wk-block is-planned${p.done ? " is-done" : ""}" style="top:${pos(p.start)}%;height:${Math.max(4, pos(p.end) - pos(p.start))}%;--c:${subjectColor(p.course_id)}"
        data-planned="${p.id}" data-day="${key}" title="${escapeHtml(`Programmé : ${p.course} · ${p.title}`)}"><b>★ ${escapeHtml(p.course)}</b><small class="wk-rev-file">${escapeHtml(p.title)}</small></div>`;
      return `<div class="wk-day${key === today ? " now" : ""}${key < today ? " past" : ""}" data-day="${key}">
        <div class="wk-dayhd">${d.toLocaleDateString("fr-FR", { weekday: "short" }).replace(".", "")}<b>${d.getDate()}</b>${wkLoad(revs, cls)}</div>
        <div class="wk-revs">${plans.filter((p) => !p.start).map(planChip).join("")}${revs.filter((r) => !r.start).map((r) => `<button type="button" class="wk-rev is-${r.state}" style="--c:${subjectColor(r.course_id)}" data-wk-rev="${r.course_id}:${r.file_id}" title="${escapeHtml(`${r.course} · ${r.title} — ${r.reason}`)}">${r.state === "done" ? "✓ " : ""}${escapeHtml(r.title)}</button>`).join("")}</div>
        <div class="wk-col">${cls.map((c) => `<div class="wk-class${c.cancelled ? " cancelled" : ""}${c.course_id ? "" : " other"}" style="top:${pos(c.start)}%;height:${Math.max(4, pos(c.end) - pos(c.start))}%;${c.course_id ? `--c:${subjectColor(c.course_id)}` : ""}">
            <span class="wk-kind">Cours</span><b>${c.cancelled ? "Annulé · " : ""}${escapeHtml(c.summary)}</b><small>${hourText(c.start)}${c.location ? ` · ${escapeHtml(c.location)}` : ""}</small></div>`).join("")}
          ${wkBlocks(revs).map((r) => `<div class="wk-block is-${r.state}${r.height < 36 ? " tiny" : ""}" style="top:${r.top}px;height:${r.height}px;--c:${subjectColor(r.course_id)}"
              data-wk-rev="${r.course_id}:${r.file_id}" data-day="${key}" data-minutes="${r.minutes}"${r.before ? ' data-before="1"' : ""} title="${escapeHtml(`${r.course} · ${r.title} — ${r.reason}`)}">
              <b><span class="wk-rev-ic" aria-hidden="true">↻</span>${escapeHtml(r.course)}</b>${r.title && r.title.trim().toLowerCase() !== r.course.trim().toLowerCase() ? `<small class="wk-rev-file">${escapeHtml(r.title)}</small>` : ""}<small><span class="wk-len">${minLabel(r.minutes)}</span></small>
              <span class="wk-grip" aria-hidden="true"></span></div>`).join("")}${plans.filter((p) => p.start).map(planBlock).join("")}</div>
      </div>`;
    }).join("");
  if (!keepScroll || $("#view-planning").hidden) show("planning");  // déjà affiché : juste redessiné, sans remonter
  if (keepScroll) pageScroll().scrollTop = scrolled;  // après un déplacement : on reste où on était
}
$("#wk-prev").addEventListener("click", () => { const d = new Date(`${state.planStart}T12:00:00`); d.setDate(d.getDate() - 7); openPlanning(isoDay(d)); });
$("#wk-next").addEventListener("click", () => { const d = new Date(`${state.planStart}T12:00:00`); d.setDate(d.getDate() + 7); openPlanning(isoDay(d)); });
$("#wk-today").addEventListener("click", () => openPlanning(isoDay(new Date())));
$("#wk-week").addEventListener("click", (e) => {
  if (wkDrag.justResized) return;
  const b = e.target.closest("[data-wk-rev]");
  if (b && b.classList.contains("is-today")) askRevision(b);
});
// « Lancer la révision de Neurosciences ? » : une petite bulle à côté de la révision
function askRevision(el) {
  document.querySelector(".wk-ask")?.remove();
  const name = el.querySelector("b")?.textContent || el.textContent.trim();
  const ask = document.createElement("div");
  ask.className = "wk-ask";
  ask.innerHTML = `<p>Lancer la révision de <b>${escapeHtml(name)}</b> ?</p>
    <div><button class="primary small" type="button" data-ask="go">Lancer</button><button class="ghost small" type="button" data-ask="no">Plus tard</button></div>`;
  document.body.append(ask);
  const box = el.getBoundingClientRect(), w = ask.offsetWidth, h = ask.offsetHeight;
  const left = box.right + 8 + w < window.innerWidth ? box.right + 8 : Math.max(8, box.left - w - 8);
  Object.assign(ask.style, { left: `${left}px`, top: `${Math.max(8, Math.min(window.innerHeight - h - 8, box.top))}px` });
  const close = () => { ask.remove(); document.removeEventListener("pointerdown", outside, true); document.removeEventListener("keydown", esc); };
  const outside = (e) => { if (!ask.contains(e.target)) close(); };
  const esc = (e) => { if (e.key === "Escape") close(); };
  setTimeout(() => { document.addEventListener("pointerdown", outside, true); document.addEventListener("keydown", esc); });
  ask.addEventListener("click", (e) => {
    const b = e.target.closest("[data-ask]");
    if (!b) return;
    close();
    if (b.dataset.ask === "go") startSession({ mode: "revision", pick: el.dataset.wkRev }, { title: name, back: "#/planning" });
  });
  ask.querySelector("[data-ask=go]").focus();
}
// Étirer une révision (sa poignée en bas) : sa durée change, dans Pirouette et dans l'agenda du Mac
const wkDrag = { justResized: false };
// Déplacer une révision (en la faisant glisser) : à une autre heure, ou à un autre jour. La souris est « tenue » dès
// l'appui (sinon, sortie du bloc avant d'avoir assez bougé, le geste se perdait et il fallait recommencer).
$("#wk-week").addEventListener("pointerdown", (e) => {
  const block = e.target.closest(".wk-block:not(.is-planned)");  // une révision programmée se gère d'un clic
  if (!block || e.target.closest(".wk-grip") || e.button !== 0 || e.pointerType === "touch") return;
  e.preventDefault();  // pas de sélection de texte ni de glisser-déposer du navigateur (l'écran « sautait »)
  block.setPointerCapture(e.pointerId);
  const col = block.parentElement;
  const perMinute = col.getBoundingClientRect().height / ((PLAN_TO - PLAN_FROM) * 60);
  const x0 = e.clientX, y0 = e.clientY, top0 = block.getBoundingClientRect().top;
  let dragging = false, target = null;
  const where = (ev) => {
    const under = document.elementsFromPoint(ev.clientX, ev.clientY).find((el) => !block.contains(el) && el.closest?.(".wk-day[data-day]"));
    const day = under?.closest(".wk-day[data-day]");
    if (!day) return null;
    const box = day.querySelector(".wk-col").getBoundingClientRect();
    let minutes = PLAN_FROM * 60 + Math.round((top0 + ev.clientY - y0 - box.top) / perMinute / 5) * 5;
    minutes = Math.max(PLAN_FROM * 60, Math.min(PLAN_TO * 60 - 5, minutes));
    const time = `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
    return { day: block.dataset.before ? block.dataset.day : day.dataset.day, time, past: day.classList.contains("past") };
  };
  const move = (ev) => {
    if (!dragging && Math.hypot(ev.clientX - x0, ev.clientY - y0) < 4) return;
    if (!dragging) { dragging = true; block.classList.add("moving"); }
    block.style.transform = `translate(${block.dataset.before ? 0 : ev.clientX - x0}px, ${ev.clientY - y0}px)`;
    target = where(ev);
    const label = block.querySelector(".wk-len");
    if (target && label) label.textContent = target.past ? "jour passé" : target.time.replace(":", " h ").replace(" h 00", " h");
  };
  const up = async () => {
    block.removeEventListener("pointermove", move);
    block.removeEventListener("pointerup", up);
    block.removeEventListener("pointercancel", up);
    wkDrag.justResized = true;  // le « clic » qui suit est déjà traité ici
    setTimeout(() => { wkDrag.justResized = false; }, 250);
    if (!dragging) {  // un simple clic : on demande avant de lancer la révision
      if (block.classList.contains("is-today")) askRevision(block);
      return;
    }
    block.classList.remove("moving");
    if (!target || target.past) return openPlanning(undefined, true);
    const [c, f] = block.dataset.wkRev.split(":");
    try { await api(`/api/revisions/${c}/${f}/move`, jsonBody("PUT", { from_day: block.dataset.day, day: target.day, time: target.time })); }
    catch (err) { notify(err.message); }
    openPlanning(undefined, true);
  };
  block.addEventListener("pointermove", move);
  block.addEventListener("pointerup", up);
  block.addEventListener("pointercancel", up);
});
$("#wk-week").addEventListener("pointerdown", (e) => {
  const grip = e.target.closest(".wk-grip");
  if (!grip) return;
  e.preventDefault();
  const block = grip.closest(".wk-block"), col = block.parentElement;
  const perMinute = col.getBoundingClientRect().height / ((PLAN_TO - PLAN_FROM) * 60);
  const from = Number(block.dataset.minutes), startY = e.clientY, startH = from * perMinute;
  let minutes = from;
  grip.setPointerCapture(e.pointerId);
  block.classList.add("resizing");
  const move = (ev) => {
    minutes = Math.max(5, Math.min(240, Math.round((startH + ev.clientY - startY) / perMinute / 5) * 5));
    block.style.height = `${Math.max(26, minutes * perMinute)}px`;
    block.querySelector(".wk-len").textContent = minLabel(minutes);
  };
  const up = async () => {
    grip.removeEventListener("pointermove", move);
    block.classList.remove("resizing");
    wkDrag.justResized = true;
    setTimeout(() => { wkDrag.justResized = false; }, 250);
    if (minutes === from) return;
    const [c, f] = block.dataset.wkRev.split(":");
    try { await api(`/api/revisions/${c}/${f}/minutes`, jsonBody("PUT", { minutes, day: block.dataset.day })); }
    catch (err) { notify(err.message); }
    openPlanning(undefined, true);
  };
  grip.addEventListener("pointermove", move);
  grip.addEventListener("pointerup", up, { once: true });
  grip.addEventListener("pointercancel", up, { once: true });
});

// Fin d'une révision de cours : chaque cours révisé est noté (cartes sues, réponses justes) et sa prochaine date fixée
function saveRevisions(s) {
  const by = {};
  for (const r of s.results) {
    const key = r.item.revision;
    if (!key) continue;
    const point = r.kind === "card" ? ({ easy: 1, good: 1, hard: 0.5 }[r.rating] || 0) : (r.correct ? 1 : 0);
    (by[key] ||= []).push(point);
  }
  return Promise.all(Object.entries(by).map(([key, points]) => {
    const [c, f] = key.split(":");
    const extra = Boolean(state.revisions?.today.find((x) => `${x.course_id}:${x.file_id}` === key)?.extra);
    return api(`/api/revisions/${c}/${f}/done`, jsonBody("POST", { score: points.reduce((a, b) => a + b, 0) / points.length, extra })).catch(() => {});
  }));
}
// Une couleur par matière, adoucie : le serveur donne à chaque nouvelle matière la couleur la moins prise
// (autant de couleurs que storage.SUBJECT_COLORS). Sans numéro connu, on la tire de l'identifiant.
const SUBJECT_COLORS = ["#B4532A", "#5B7A99", "#6E8B6A", "#8E7499", "#A88A5C", "#4F8A8B", "#A0606E", "#8A8A45", "#5F649C", "#7D6B5D"];
const courseColors = {};
function noteColors(data) {
  for (const c of Array.isArray(data) ? data : [data]) {
    if (c && typeof c === "object" && c.id && Number.isInteger(c.color)) courseColors[c.id] = SUBJECT_COLORS[c.color % SUBJECT_COLORS.length];
  }
}
function subjectColor(id) {
  if (courseColors[id]) return courseColors[id];
  let h = 0;
  for (const ch of String(id || "")) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return SUBJECT_COLORS[h % SUBJECT_COLORS.length];
}

// L'avancée globale d'une matière : une pastille « ★ 34 % » (la même que « Prêt pour les partiels ? » dans Suivi :
// cartes et questions de quiz, en comptant ce qui est en bonne voie) ; au survol, « acquis » apparaît et elle prend la
// couleur de la matière. Le rond, lui, reste pour la révision du jour.
const ACQ_TITLE = "Ton avancée : cartes et quiz réunis (comme « Prêt pour les partiels ? »)";
function acqPill(pct) {
  return `<span class="acq-pill" title="${ACQ_TITLE}"><span class="acq-star">★</span> ${pct} %<span class="acq-word">&nbsp;acquis</span></span>`;
}
function setAcqPill(el, ready, color) {
  el.hidden = !ready?.items;
  if (el.hidden) return;
  el.title = ACQ_TITLE;
  el.style.setProperty("--c", color);
  el.innerHTML = `<span class="acq-star">★</span> ${ready.pct} %<span class="acq-word">&nbsp;acquis</span>`;
}
// L'avancement du jour d'un rond : déjà fait / (fait + à faire), en %, ou ✓ quand il ne reste rien
function todayRing(done, left) {
  const pct = left ? Math.round((100 * done) / (done + left)) : 100;
  return { pct, text: left ? `${pct}%` : "✓", title: left ? `Révision du jour : ${pct} % fait` : "Révision du jour faite" };
}

// La pastille d'une matière : à réviser aujourd'hui (et combien de temps), en retard, ou fait. Rien si rien n'est prévu.
function revStatusBySubject(revs) {
  const by = {};
  for (const r of revs.today || []) {
    const s = (by[r.course_id] ||= { minutes: 0, late: false, done: false, left: 0 });
    s.minutes += r.minutes || 0;
    s.left += 1;
    if (r.late && !r.extra) s.late = true;
  }
  for (const r of revs.done || []) (by[r.course_id] ||= { minutes: 0, late: false, done: false, left: 0 }).done = true;
  return by;
}
function revPill(id) {
  const s = state.revStatus?.[id];
  if (!s) return "";
  if (s.late) return `<span class="rev-pill is-late" title="Une révision de cette matière n'a pas été faite à temps : elle t'attend en tête de ta file, sur l'Accueil.">En retard</span>`;
  if (s.left) return `<span class="rev-pill is-due" title="${s.left > 1 ? `${s.left} cours de cette matière sont` : "Un cours de cette matière est"} à réviser aujourd'hui (environ ${minLabel(s.minutes)}) : ${s.left > 1 ? "ils sont" : "il est"} dans ta file, sur l’Accueil.">Aujourd'hui · ${minLabel(s.minutes)}</span>`;
  return `<span class="rev-pill is-done" title="Tout ce qui était prévu aujourd'hui dans cette matière est révisé.">✓ Fait</span>`;
}

// Une matière : une seule ligne utile (ce qui est à revoir) et un anneau de maîtrise. Un clic : réviser (vide :
// la page où l'on importe son premier cours) ;
// le crayon : la gérer (ses cours, chapitres, quiz et flashcards).
const MEMORY_TITLE = "Ce que tu as appris et qui est encore en mémoire aujourd'hui (détail dans l'onglet Suivi)";
function courseCard(c) {
  const p = state.courseProgress?.[c.id];
  const empty = !c.files.length && !c.card_count && !c.quiz_count;
  const status = empty ? "Vide : ajoute un cours"
    : p?.today ? `<b>${p.today}</b> à revoir` : p?.cards ? "À jour" : c.quiz_count ? plural(c.quiz_count, "quiz", "quiz") : "Rien à réviser encore";
  return `
    <a class="course-card" href="${empty ? `#/cours/${c.id}` : `#/reviser/cours/${c.id}`}" draggable="false" data-course-card="${c.id}" style="--c:${subjectColor(c.id)}">
      <span class="subject-dot" aria-hidden="true"></span>
      <span class="course-main">
        <strong>${escapeHtml(c.name)}</strong>
        <small>${status}</small>
      </span>
      ${revPill(c.id)}
      ${empty ? "" : `${p?.memory != null ? `<span class="course-meter" title="${MEMORY_TITLE}"><i style="width:${p.memory}%"></i></span>` : ""}
      <span class="course-facts">${p?.memory != null ? `<span title="${MEMORY_TITLE}"><b>${p.memory} %</b> retenu</span>` : ""}<span>${plural(c.files.length, "cours", "cours")}</span>${c.card_count ? `<span>${plural(c.card_count, "carte", "cartes")}</span>` : ""}${c.quiz_count ? `<span>${plural(c.quiz_count, "quiz", "quiz")}</span>` : ""}</span>`}
      <span class="card-glare" aria-hidden="true"></span>
    </a>`;
}

// « Révise aussi sur ton téléphone » : dès qu'il y a de quoi réviser, tant qu'aucun appareil n'est jumelé
// (« Plus tard » le range 2 semaines)
async function renderPhoneHint(courses) {
  const box = $("#phone-hint");
  let later = 0;
  try { later = Number(localStorage.getItem("pirouette.phoneHintLater") || 0); } catch {}
  const content = courses.some((c) => c.quiz_count || c.card_count);
  if (!content || Date.now() < later) { box.hidden = true; return; }
  const s = await api("/api/sync").catch(() => null);
  // La copie vers le téléphone déjà active (un appareil a été jumelé) : rien à proposer
  if (!s?.configured || s.on) { box.hidden = true; return; }
  // Pas de liste (compte en ligne déconnecté, réseau…) : dans le doute, on ne dit pas « connecte ton téléphone »
  const devices = s.connected ? await api("/api/sync/devices").catch(() => null) : [];
  box.hidden = devices === null || devices.length > 0;
}
const hidePhoneHint = (until) => {
  try { localStorage.setItem("pirouette.phoneHintLater", String(until)); } catch {}
  $("#phone-hint").hidden = true;
};
$("#phone-hint-close").addEventListener("click", () => hidePhoneHint(Date.now() + 14 * 86400000));
$("#phone-hint-never").addEventListener("click", () => hidePhoneHint(8.64e15));  // pour toujours
$("#phone-hint-go").addEventListener("click", () => { location.hash = "#/reglages/appareils"; });

// ---------- Révisions programmées : un quiz, un cours ou une matière, certains jours ----------
const WEEKDAYS = ["L", "M", "M", "J", "V", "S", "D"];
async function openPlanDialog(pre = {}) {
  const courses = (await api("/api/courses").catch(() => [])).filter((c) => !c.archived);
  if (!courses.length) return notify("Crée d'abord une matière avec des quiz ou des cartes.");
  $("#prog-course").innerHTML = courses.map((c) => `<option value="${c.id}">${escapeHtml(c.name)}</option>`).join("");
  $("#prog-course").value = pre.course_id && courses.some((c) => c.id === pre.course_id) ? pre.course_id : courses[0].id;
  const today = new Date(), week = new Date(); week.setDate(week.getDate() + 6);
  $("#prog-start").value = isoDay(today);
  $("#prog-end").value = isoDay(week);
  $("#prog-days").innerHTML = WEEKDAYS.map((d, i) => `<button type="button" class="plan-day on" data-wd="${i}" aria-pressed="true">${d}</button>`).join("");
  $("#prog-time").value = "";
  $("#prog-minutes").innerHTML = [10, 15, 20, 30, 45, 60].map((n) => `<option value="${n}"${n === 20 ? " selected" : ""}>${minLabel(n)}</option>`).join("");
  showError("#prog-error", "");
  await fillPlanWhat(pre);
  $("#prog-dialog").showModal();
}
async function fillPlanWhat(pre = {}) {
  const course = await api(`/api/courses/${$("#prog-course").value}`).catch(() => null);
  if (!course) return;
  const opts = [`<option value="course:">Toute la matière (cartes et questions)</option>`]
    .concat(course.files.length > 1 ? course.files.map((f) => `<option value="file:${f.id}">Cours · ${escapeHtml(fileLabel(f))}</option>`) : [])
    .concat(course.quizzes.map((q) => `<option value="quiz:${q.id}">Quiz · ${escapeHtml(q.title)}</option>`));
  $("#prog-what").innerHTML = opts.join("");
  if (pre.kind) $("#prog-what").value = `${pre.kind}:${pre.quiz_id || pre.file_id || ""}`;
}
$("#wk-plan").addEventListener("click", () => openPlanDialog());
$("#prog-course").addEventListener("change", () => fillPlanWhat());
$("#prog-cancel").addEventListener("click", () => $("#prog-dialog").close());
$("#prog-days").addEventListener("click", (e) => {
  const b = e.target.closest("[data-wd]");
  if (!b) return;
  b.classList.toggle("on");
  b.setAttribute("aria-pressed", String(b.classList.contains("on")));
});
document.querySelectorAll("[data-plan-days]").forEach((link) => link.addEventListener("click", () => {
  const on = link.dataset.planDays.split(",");
  $("#prog-days").querySelectorAll("[data-wd]").forEach((b) => { b.classList.toggle("on", on.includes(b.dataset.wd)); b.setAttribute("aria-pressed", String(on.includes(b.dataset.wd))); });
}));
$("#prog-save").addEventListener("click", async () => {
  const [kind, ref] = $("#prog-what").value.split(":");
  const weekdays = [...$("#prog-days").querySelectorAll(".on")].map((b) => Number(b.dataset.wd));
  try {
    await api("/api/planned", jsonBody("POST", { kind, course_id: $("#prog-course").value, file_id: kind === "file" ? ref : "",
      quiz_id: kind === "quiz" ? ref : "", start: $("#prog-start").value, end: $("#prog-end").value, weekdays,
      time: $("#prog-time").value, minutes: Number($("#prog-minutes").value) }));
    $("#prog-dialog").close();
    if (!$("#view-planning").hidden) openPlanning(state.planStart, true);
    else if (!$("#view-accueil").hidden) openAccueil();
    else showCardToast?.("Programmé : c'est dans ton Planning et ton Accueil");
  } catch (err) { showError("#prog-error", err.message); }
});
// Lancer une révision programmée : 20 questions du quiz, ou un mélange de cartes et de questions du cours / de la matière
async function startPlanned(p) {
  const back = location.hash || "#/accueil";
  const params = { planned: p.id, day: p.day };
  try {
    if (p.kind === "quiz") {
      const quiz = await api(`/api/quizzes/${p.quiz_id}`);
      const stats = quiz.stats || {};
      const items = drawQuestions(quiz, 20).map((question) => { const index = quiz.questions.indexOf(question);
        return { kind: "question", course_id: quiz.course_id, course_name: quiz.course_name || p.course, quiz_id: quiz.id, index, question, stat: stats[String(index)] || null }; });
      return runSession(items, { title: `${p.course} · ${p.title}`, back, params });
    }
    const data = await api("/api/custom-quiz", jsonBody("POST", { course: p.course_id, ...(p.kind === "file" ? { file: p.file_id } : {}), questions: 12, cards: 13 }));
    if (!data.items?.length) return notify("Pas encore de quiz ni de cartes ici : crée-les d'abord.");
    runSession(data.items, { title: p.kind === "course" ? p.course : `${p.course} · ${p.title}`, back, params });
  } catch (err) { notify(err.message); }
}
// Dans le Planning : une révision programmée → la commencer, la cocher, ou supprimer la série
$("#wk-week").addEventListener("click", (e) => {
  const el = e.target.closest("[data-planned]");
  if (!el) return;
  e.stopPropagation();
  const p = (state.plannedWeek?.[el.dataset.day] || []).find((x) => x.id === el.dataset.planned);
  if (!p) return;
  document.querySelector(".wk-ask")?.remove();
  const ask = document.createElement("div");
  ask.className = "wk-ask q-later";
  ask.innerHTML = `<p><b>${escapeHtml(p.course)}</b> · ${escapeHtml(p.title)}</p>
    <div class="q-days"><button class="primary small" type="button" data-pa="go">Commencer</button>
      ${p.done ? "" : `<button class="ghost small" type="button" data-pa="done">C'est fait</button>`}</div>
    <div><button class="link-button small-text" type="button" data-pa="drop">Supprimer cette série</button></div>`;
  document.body.append(ask);
  const box = el.getBoundingClientRect();
  Object.assign(ask.style, { left: `${Math.max(8, Math.min(window.innerWidth - ask.offsetWidth - 8, box.left))}px`,
    top: `${Math.min(window.innerHeight - ask.offsetHeight - 8, box.bottom + 6)}px` });
  const close = () => { ask.remove(); document.removeEventListener("pointerdown", outside, true); };
  const outside = (ev) => { if (!ask.contains(ev.target)) close(); };
  setTimeout(() => document.addEventListener("pointerdown", outside, true));
  ask.addEventListener("click", async (ev) => {
    const a = ev.target.closest("[data-pa]")?.dataset.pa;
    if (!a) return;
    close();
    if (a === "go") return startPlanned(p);
    if (a === "done") await api(`/api/planned/${p.id}/done`, jsonBody("POST", { day: p.day })).catch(() => {});
    if (a === "drop" && await askConfirm("Supprimer cette série programmée ? Les jours déjà faits ne changent pas.", { ok: "Supprimer", danger: true })) {
      await api(`/api/planned/${p.id}`, { method: "DELETE" }).catch(() => {});
    }
    openPlanning(state.planStart, true);
  });
}, true);
