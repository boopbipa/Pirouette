// ---------- Réglages ----------
// Rangés comme les Réglages du Mac : un menu à gauche, une rubrique à la fois (ses cartes), avec un en-tête
const PREF_ICON = (d) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const PREFS = [
  { id: "revisions", label: "Révisions", desc: "Ton rythme, comment tu réponds, et la voix qui lit les cartes.", cards: ["revision-card", "voice-card", "definitions-card"],
    icon: '<rect x="4" y="6" width="12" height="15" rx="2"/><path d="M8 3h10a2 2 0 0 1 2 2v12"/>' },
  { id: "agenda", label: "Agenda et OneDrive", desc: "Ton emploi du temps, ton Calendrier, et OneDrive / OneNote.", cards: ["agenda-card", "ms-card"],
    icon: '<rect x="4" y="5" width="16" height="15" rx="2"/><path d="M4 10h16M9 3v4M15 3v4"/>' },
  { id: "etat", label: "Synchronisations", desc: "Tout ce que Pirouette garde à jour, et si ça marche.", cards: ["health-card"],
    icon: '<path d="M20 11a8 8 0 0 0-14.3-4.9L4 8"/><path d="M4 3v5h5"/><path d="M4 13a8 8 0 0 0 14.3 4.9L20 16"/><path d="M20 21v-5h-5"/>' },
  { id: "claude", label: "App Claude", desc: "Branche Claude pour créer quiz et flashcards à partir de tes cours.",
    cards: ["claude-app-card", "settings-key-form", "local-ai"], icon: '<path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z"/>' },
  { id: "appareils", label: "Téléphone et tablette", desc: "Tes quiz et tes flashcards, aussi sur ton iPhone, ton iPad ou ton Android.", cards: ["devices-card"],
    icon: '<rect x="7" y="3" width="10" height="18" rx="2.5"/><path d="M11 18h2"/>' },
  { id: "clavier", label: "Clavier", desc: "Les touches pour réviser sans la souris.", cards: ["keys-card"],
    icon: '<rect x="3" y="7" width="18" height="11" rx="2"/><path d="M7 11h.01M11 11h.01M15 11h.01M8 15h8"/>' },
  { id: "donnees", label: "Sauvegarde", desc: "Tes sauvegardes, et récupérer tes anciens cours.", cards: ["data-card"],
    icon: '<path d="M12 4v10M8 10l4 4 4-4M5 19h14"/>' },
  { id: "tutoriel", label: "Tutoriel", desc: "Revoir la présentation de Pirouette, pas à pas.", cards: ["tuto-card"],
    icon: '<circle cx="12" cy="12" r="8.5"/><path d="M10 8.5v7l5.5-3.5z"/>' },
  { id: "apropos", label: "Mises à jour", desc: "La version de Pirouette et ses nouveautés.", cards: ["version-card"],
    icon: '<circle cx="12" cy="12" r="8"/><path d="M12 11v5M12 8h.01"/>' },
];
const PROFILE_PREF = { id: "profil", label: "Profil et apparence", desc: "Ton prénom, clair ou sombre, et la couleur de l'app.",
  cards: ["settings-name-form", "theme-card", "appearance-card"] };
function renderPrefsSide() {
  const name = state.profile?.name || "";
  const initials = (name || "?").split(/[\s-]+/).filter(Boolean).map((w) => w[0]).join("").slice(0, 2).toUpperCase();
  $("#prefs-side").innerHTML = `<button type="button" class="pref-item pref-me" data-pref="profil"><span class="pref-avatar">${escapeHtml(initials)}</span>
      <span><b>${escapeHtml(name || "Ton prénom")}</b><small>Prénom et apparence</small></span></button>`
    + PREFS.map((x) => `<button type="button" class="pref-item" data-pref="${x.id}"><span class="pref-ic">${PREF_ICON(x.icon)}</span>${x.label}</button>`).join("");
}
function showPref(id) {
  let saved = null;
  try { saved = localStorage.getItem("pirouette.prefs"); } catch {}
  if (id === "apparence" || saved === "apparence") id = "profil";  // l'apparence a rejoint le profil
  const pref = [PROFILE_PREF, ...PREFS].find((x) => x.id === id) || [PROFILE_PREF, ...PREFS].find((x) => x.id === saved) || PREFS[0];
  try { localStorage.setItem("pirouette.prefs", pref.id); } catch {}
  renderPrefsSide();
  document.querySelectorAll("#prefs-side [data-pref]").forEach((b) => b.classList.toggle("on", b.dataset.pref === pref.id));
  const all = [PROFILE_PREF, ...PREFS].flatMap((x) => x.cards);
  all.forEach((card) => $(`#${card}`)?.classList.toggle("pref-off", !pref.cards.includes(card)));
  if (pref.id === "clavier") $("#keys-card").open = true;
  if (pref.id === "revisions") renderVoiceSettings();
  if (pref.id === "agenda") renderAgendaSettings();
  if (pref.id === "etat") renderHealth();
  // Le titre d'une carte qui répète celui de la rubrique (« Révisions » dans Révisions) est masqué
  pref.cards.forEach((card) => {
    const h2 = $(`#${card}`)?.querySelector("h2, summary h2");
    if (h2) h2.classList.toggle("pref-dup", pref.cards.filter((x) => !$(`#${x}`)?.hidden).length === 1
      || h2.textContent.trim().toLowerCase() === pref.label.toLowerCase());
  });
  $("#prefs-head").innerHTML = pref.icon ? `<span class="prefs-head-ic">${PREF_ICON(pref.icon)}</span><h2>${pref.label}</h2><p>${pref.desc}</p>`
    : `<h2>${pref.label}</h2><p>${pref.desc}</p>`;
}
$("#prefs-side").addEventListener("click", (e) => {
  const item = e.target.closest("[data-pref]");
  if (!item) return;
  history.replaceState(null, "", `#/reglages/${item.dataset.pref}`);
  showPref(item.dataset.pref);
  // Toujours depuis le haut : la colonne et le titre restent à la même place d'une rubrique à l'autre
  pageScroll().scrollTo({ top: 0 });
});

async function openSettings() {
  const settings = await api("/api/settings");
  state.course = null;
  renderThemeChoice(settings.theme || "auto");
  $("#settings-name").value = settings.name;
  showSettingsName(settings.name);
  state.profile = { ...(state.profile || {}), name: settings.name };
  const claude = settings.claude;
  $("#settings-key-state").innerHTML = claude.configured
    ? `<span class="ok-text">✓ Clé enregistrée</span> <span class="muted">(${escapeHtml(claude.hint)} · modèle ${escapeHtml(claude.model)})</span>`
    : `<span class="muted">Aucune clé pour l'instant.</span>`;
  $("#settings-key-test").hidden = !claude.configured;
  $("#settings-key-remove").hidden = !claude.saved_in_app;
  $("#settings-key-form").hidden = !settings.claude_enabled;  // Claude est mis de côté pour l'instant
  $("#local-thinking").checked = settings.local_thinking;
  renderLocalChoice();
  renderDefinitionRule(settings.definition_rule);
  renderReminder(settings);
  $("#calib-result").hidden = $("#calib-status").hidden = true;
  $("#local-thinking-status").hidden = true;
  $("#settings-data-dir").textContent = settings.data_dir;
  renderBackup(settings);
  renderSync();
  loadClaudeApp();
  $("#settings-import").hidden = !settings.desktop;
  ["#settings-name-status", "#settings-key-status", "#settings-import-status"].forEach((id) => ($(id).hidden = true));

  state.config = null;  // la page d'un cours relira l'état des moteurs
  $("#app-version").textContent = settings.version;
  document.body.classList.toggle("is-beta", /beta/.test(settings.version));  // logo inversé + pastille « bêta »
  if (/beta/.test(settings.version)) { $("#beta-box").hidden = false; renderBeta(); }
  $("#update-status").hidden = true;
  setCrumbs();
  show("settings");
  openAppearance(settings.appearance);
  renderPrefsSide();  // le menu de gauche tout de suite (il attendait la recherche de l'IA locale, lente sur certains PC)
  refreshLocalAi();   // en arrière-plan : la page n'attend plus
}

$("#local-thinking").addEventListener("change", async (e) => {
  try {
    await api("/api/settings", jsonBody("PUT", { local_thinking: e.target.checked }));
    setStatus("#local-thinking-status", e.target.checked
      ? "Réflexion activée : les modèles comme qwen3 réfléchiront avant de répondre (plus long)."
      : "Réflexion désactivée : les modèles comme qwen3 répondront directement (plus rapide).", true);
  } catch (err) {
    e.target.checked = !e.target.checked;
    setStatus("#local-thinking-status", err.message, false);
  }
});

// ---------- L'app Claude : Pirouette comme outil de Claude (MCP) ----------
function renderClaudeApp(info) {
  // Déjà branchée : le bouton reste là pour « rebrancher » (réécrire partout, avec le bon chemin)
  $("#claude-app-install").hidden = !info.supported;
  $("#claude-app-install").textContent = info.installed ? "Rebrancher" : "Brancher l'app Claude";
  $("#claude-app-remove").hidden = !info.installed;
  $("#claude-app-state").innerHTML = !info.supported
    ? "Disponible dans l'app Pirouette pour Mac."
    : info.installed
      ? "<b>Branchée.</b> Il n'y a plus qu'à demander à Claude, dans n'importe quelle conversation."
      : info.claude_found ? "Pas encore branchée."
        : `L'app Claude n'est pas encore installée sur ce Mac : <a href="https://claude.ai/download" target="_blank" rel="noopener">claude.ai/download</a>.`;
  // Branchement à la main : le texte à coller, et les fichiers où le coller (sous Windows, la copie « MSIX » d'abord)
  $("#claude-manual").hidden = !info.supported || !info.snippet;
  if (!info.snippet) return;
  $("#claude-manual-snippet").textContent = info.snippet;
  const configs = info.configs || [];
  $("#claude-manual-files").innerHTML = configs.map((path, i) => `<span class="manual-file">
      <code>${escapeHtml(path)}</code>
      <button class="ghost small" type="button" data-claude-reveal="${i}">Ouvrir le dossier</button></span>`).join("")
    + (configs.length > 1 ? `<small class="muted">Plusieurs fichiers : colle le texte dans chacun.</small>` : "");
}
// Diagnostic : à envoyer quand le branchement ne marche pas (où Pirouette a écrit, ce que disent les journaux de Claude)
$("#claude-diag").addEventListener("click", async () => {
  const d = await api("/api/claude-app/diagnostic").catch((err) => ({ error: err.message }));
  if (d.error) return setStatus("#claude-app-status", d.error, false);
  const yes = (v) => (v ? "oui" : "non");
  const lines = [`Pirouette : ${d.command.join(" ")} (${d.command_exists ? "trouvée" : "INTROUVABLE"})`, ""];
  if (d.advice?.length) lines.unshift("À faire :", ...d.advice.map((a) => `→ ${a}`), "");
  if (d.platform === "win32") {
    lines.push(d.claude_running.length ? `App Claude ouverte : ${d.claude_running.join(" ; ")}`
      : "App Claude pour ordinateur : AUCUNE en cours (ouvre-la avant le diagnostic ; si elle est ouverte, c'est peut-être la version web)", "");
  }
  for (const f of d.files) {
    lines.push(f.path, `  existe : ${yes(f.exists)} · lisible : ${yes(f.readable)} · contient Pirouette : ${yes(f.pirouette)}`
      + (f.pirouette ? ` · bon chemin : ${yes(f.same_command)}` : "") + (f.error ? ` · erreur : ${f.error}` : ""),
      `  dans ce dossier : ${(f.neighbours || []).join(", ") || "rien"}`);
  }
  lines.push("");
  if (!d.logs.length) lines.push("Aucun journal de l'app Claude trouvé (l'app Claude n'a peut-être jamais été ouverte ici).");
  for (const log of d.logs) {
    lines.push(`Journal ${log.path} (modifié le ${new Date(log.modified * 1000).toLocaleString("fr-FR")}) :`);
    lines.push(...(log.lines.length ? log.lines.map((l) => `  ${l}`) : ["  (rien sur Pirouette)"]));
  }
  $("#claude-diag-out").textContent = lines.join("\n");
  if (d.advice?.length) setStatus("#claude-app-status", d.advice[0], false);
  $("#claude-diag-out").hidden = false;
  $("#claude-diag-copy").hidden = false;
});
$("#claude-diag-copy").addEventListener("click", async () => {
  await copyText($("#claude-diag-out").textContent);
  setStatus("#claude-app-status", "Diagnostic copié : colle-le dans ta conversation avec Claude.", true);
});
$("#claude-manual-copy").addEventListener("click", async () => {
  await copyText($("#claude-manual-snippet").textContent);
  setStatus("#claude-app-status", "Texte copié : colle-le dans le fichier de l'app Claude.", true);
});
document.addEventListener("click", (e) => {
  const reveal = e.target.closest("[data-claude-reveal]");
  if (reveal) api(`/api/claude-app/reveal?index=${reveal.dataset.claudeReveal}`, { method: "POST" }).catch((err) => setStatus("#claude-app-status", err.message, false));
});
async function loadClaudeApp() {
  renderClaudeApp(await api("/api/claude-app").catch(() => ({ supported: false })));
}
$("#claude-app-install").addEventListener("click", async () => {
  try {
    const info = await api("/api/claude-app", { method: "POST" });
    renderClaudeApp(info);
    $("#claude-manual").open = ON_WINDOWS;  // sous Windows : on montre où Pirouette a écrit (et le diagnostic)
    setStatus("#claude-app-status", "C'est branché. Quitte l'app Claude (⌘Q) et rouvre-la, puis pose-lui simplement ta demande.", true);
  } catch (err) {
    setStatus("#claude-app-status", err.message, false);
  }
});
$("#claude-app-remove").addEventListener("click", async () => {
  try {
    renderClaudeApp(await api("/api/claude-app", { method: "DELETE" }));
    setStatus("#claude-app-status", "Débranchée. Rouvre l'app Claude pour qu'elle en tienne compte.", true);
  } catch (err) {
    setStatus("#claude-app-status", err.message, false);
  }
});

// ---------- Sauvegardes : copie de tout + CSV, à l'ouverture, chaque semaine ou jamais ----------
function renderBackup(settings) {
  $("#backup-mode").value = settings.backup_mode;
  $("#backup-dir").textContent = settings.backup_dir.replace(/^\/Users\/[^/]+/, "~");
  $("#backup-last").textContent = settings.last_backup
    ? `Dernière sauvegarde : ${formatDate(settings.last_backup)}.` : "Pas encore de sauvegarde.";
  $("#backup-open").hidden = !settings.desktop;
}
$("#backup-mode").addEventListener("change", async (e) => {
  renderBackup(await api("/api/settings", jsonBody("PUT", { backup_mode: e.target.value })));
});
$("#backup-now").addEventListener("click", async () => {
  $("#backup-now").disabled = true;
  try {
    const result = await api("/api/backup", { method: "POST" });
    renderBackup(result);
    setStatus("#backup-status", "Sauvegarde faite.", true);
  } catch (err) {
    setStatus("#backup-status", err.message, false);
  }
  $("#backup-now").disabled = false;
});
$("#backup-open").addEventListener("click", () => api("/api/backup/open", { method: "POST" }).catch(() => {}));

// ---------- Révisions : rappel quotidien, nouvelles cartes par jour ----------
function renderReminder(settings) {
  $("#reminder-on").checked = Boolean(settings.reminder_time);
  $("#reminder-on").disabled = !settings.reminder_supported;
  $("#reminder-time").value = settings.reminder_time || "19:00";
  $("#reminder-time-row").hidden = !settings.reminder_time;
  $("#reminder-help").textContent = settings.reminder_supported
    ? "Une notification du Mac à l'heure choisie, même app fermée : les jours de séance de ton plan de révision (sans plan, s'il y a des cartes du jour)."
    : "Disponible dans l'app Mac (Pirouette.app).";
  $("#new-per-day").value = settings.new_per_day;
  $("#quiz-size").value = settings.quiz_size;
  $("#daily-size").value = settings.daily_size;
  applyShortcuts(settings);
  renderKeysSettings();
  $("#revision-status").hidden = true;
}

async function saveReminder() {
  const time = $("#reminder-on").checked ? $("#reminder-time").value || "19:00" : "";
  try {
    const settings = await api("/api/settings", jsonBody("PUT", { reminder_time: time }));
    renderReminder(settings);
    setStatus("#revision-status", time
      ? `C'est noté : rappel à ${time.replace(":", " h ")} les jours de séance (ou de cartes à réviser). La première fois, macOS peut demander d'autoriser les notifications (de « Éditeur de script »).`
      : "Rappel arrêté.", true);
  } catch (err) {
    $("#reminder-on").checked = !$("#reminder-on").checked;
    setStatus("#revision-status", err.message, false);
  }
}
$("#reminder-on").addEventListener("change", saveReminder);
$("#reminder-time").addEventListener("change", saveReminder);
$("#reminder-test").addEventListener("click", async () => {
  try {
    const result = await api("/api/reminder/test", { method: "POST" });
    setStatus("#revision-status", result.shown ? `Notification envoyée : « ${result.message} »`
      : "La notification n'a pas pu s'afficher : vérifie Réglages Système → Notifications.", result.shown);
  } catch (err) {
    setStatus("#revision-status", err.message, false);
  }
});
$("#quiz-size").addEventListener("change", async (e) => {
  const settings = await api("/api/settings", jsonBody("PUT", { quiz_size: Number(e.target.value) || 0 }));
  e.target.value = state.quizSize = settings.quiz_size;
  setStatus("#revision-status", settings.quiz_size
    ? `Un quiz de plus de ${settings.quiz_size} questions en tire ${settings.quiz_size} à chaque lancement.`
    : "Chaque quiz se fait en entier.", true);
});
// IA locale en option : décochée, ses réglages se replient et Pirouette ne la propose plus nulle part
function renderLocalChoice() {
  api("/api/config").then((config) => {
    state.config = config;
  }).catch(() => {});
}
$("#local-ai-on").addEventListener("change", async (e) => {
  await api("/api/settings", jsonBody("PUT", { local_ai: e.target.checked }));
  $("#local-ai-body").hidden = !e.target.checked;
  state.config = null;
  if (e.target.checked) refreshLocalAi(); else clearTimeout(aiSetup.timer);
});
$("#daily-size").addEventListener("change", async (e) => {
  const settings = await api("/api/settings", jsonBody("PUT", { daily_size: Number(e.target.value) || 30 }));
  e.target.value = settings.daily_size;
  setStatus("#revision-status", `La révision du jour compte ${settings.daily_size} cartes et questions au plus : les plus urgentes d'abord, le reste attend demain.`, true);
});
$("#new-per-day").addEventListener("change", async (e) => {
  const settings = await api("/api/settings", jsonBody("PUT", { new_per_day: Number(e.target.value) || 0 }));
  e.target.value = settings.new_per_day;
  setStatus("#revision-status", `${plural(settings.new_per_day, "nouvelle carte", "nouvelles cartes")} au plus chaque jour dans la révision du jour.`, true);
});

// ---------- Tes définitions : calibrer le repérage ----------
const RULE_NAMES = {
  gras_italique: "un titre en gras et italique, puis sa définition",
  gras: "un titre en gras, puis sa définition",
  italique: "un titre en italique, puis sa définition",
  deux_points: "« Terme : définition »",
  auto: "automatique (Pirouette devine d'après chaque fichier)",
  aucune: "désactivé",
};

function renderDefinitionRule(rule) {
  $("#definitions-current").innerHTML = rule === "auto"
    ? `<span class="muted">Repérage : ${RULE_NAMES.auto}.</span>`
    : `<span class="ok-text">✓ Tes définitions : ${escapeHtml(RULE_NAMES[rule] || rule)}.</span>`;
  $("#calib-auto").hidden = rule === "auto";
}

// Un passage collé (depuis Pages, Word…) garde sa mise en forme : on la traduit en **gras** / *italique*.
function pastedToMarkdown(root) {
  const lines = [[]];
  const newLine = () => lines.push([]);
  const walk = (node) => {
    for (const child of node.childNodes) {
      if (child.nodeType === Node.TEXT_NODE) {
        if (!child.textContent.trim() && child.textContent.includes("\n")) continue;  // indentation du HTML collé
        const style = getComputedStyle(child.parentElement);
        lines[lines.length - 1].push({ text: child.textContent, bold: Number(style.fontWeight) >= 600, italic: style.fontStyle === "italic" });
      } else if (child.nodeName === "BR") {
        newLine();
      } else if (child.nodeType === Node.ELEMENT_NODE) {
        const block = /^(DIV|P|LI|H[1-6]|TR|UL|OL|TABLE)$/.test(child.nodeName);
        if (block && lines[lines.length - 1].length) newLine();
        walk(child);
        if (block) newLine();
      }
    }
  };
  walk(root);
  const wrap = (text, bold, italic) => {
    const marker = bold && italic ? "***" : bold ? "**" : italic ? "*" : "";
    const core = text.trim();
    return marker && core ? text.replace(core, `${marker}${core}${marker}`) : text;
  };
  return lines.map((segments) => {
    const visible = segments.filter((seg) => seg.text.trim());
    if (visible.length && visible.every((seg) => seg.bold === visible[0].bold && seg.italic === visible[0].italic)) {
      return wrap(segments.map((seg) => seg.text).join(""), visible[0].bold, visible[0].italic);
    }
    return segments.map((seg) => wrap(seg.text, seg.bold, seg.italic)).join("");
  }).join("\n").replace(/\n{3,}/g, "\n\n");
}

async function analyseDefinitions(form) {
  setStatus("#calib-status", "Analyse du passage…", true);
  try {
    const result = await api("/api/definitions/analyse", { method: "POST", body: form });
    state.calibration = result;
    const select = $("#calib-rule");
    select.innerHTML = result.rules.map((r) => `<option value="${r.id}">${escapeHtml(r.label)} · ${
      r.definitions.length} trouvée${r.definitions.length > 1 ? "s" : ""}</option>`).join("");
    select.value = result.best || result.rules[0].id;
    renderCalibrationList();
    $("#calib-result").hidden = false;
    setStatus("#calib-status", result.best
      ? "Vérifie la liste ci-dessus : si ce sont bien tes définitions, valide."
      : "Aucune définition repérée dans ce passage : essaie un passage plus long, avec au moins deux définitions.", Boolean(result.best));
  } catch (err) {
    setStatus("#calib-status", err.message, false);
  }
}

function renderCalibrationList() {
  const rule = state.calibration.rules.find((r) => r.id === $("#calib-rule").value);
  $("#calib-list").innerHTML = rule.definitions.length
    ? rule.definitions.slice(0, 12).map((d) => `<li><strong>${escapeHtml(d.term)}</strong>
        <span class="muted">${escapeHtml(d.definition.length > 180 ? d.definition.slice(0, 180) + "…" : d.definition)}</span></li>`).join("")
    : `<li class="muted">Rien trouvé avec cette règle.</li>`;
  $("#calib-save").disabled = !rule.definitions.length;
}

$("#calib-file").addEventListener("change", (e) => {
  if (!e.target.files.length) return;
  const form = new FormData();
  form.append("file", e.target.files[0]);
  e.target.value = "";
  analyseDefinitions(form);
});
$("#calib-analyse").addEventListener("click", () => {
  const form = new FormData();
  form.append("text", pastedToMarkdown($("#calib-paste")));
  analyseDefinitions(form);
});
$("#calib-rule").addEventListener("change", renderCalibrationList);
$("#calib-save").addEventListener("click", async () => {
  const settings = await api("/api/settings", jsonBody("PUT", { definition_rule: $("#calib-rule").value }));
  renderDefinitionRule(settings.definition_rule);
  $("#calib-result").hidden = true;
  setStatus("#calib-status", "C'est noté : Pirouette repérera tes définitions de cette façon dans tous tes cours.", true);
});
$("#calib-auto").addEventListener("click", async () => {
  const settings = await api("/api/settings", jsonBody("PUT", { definition_rule: "auto" }));
  renderDefinitionRule(settings.definition_rule);
  setStatus("#calib-status", "Repérage automatique rétabli.", true);
});

// ---------- Couleur de l'app (roue chromatique) ----------
const DEFAULT_ACCENT = "#B4532A";
const PRESETS = [
  ["Terre cuite", "#B4532A"], ["Chocolat", "#6B4430"], ["Pétrole", "#0E6E7E"], ["Sapin", "#1E6B52"], ["Cobalt", "#2F4BE0"],
  ["Moutarde", "#E0A100"], ["Framboise", "#D12F62"], ["Orange", "#F2541B"],
];
const PAPER = "#FAF8F3";
const NIGHT = "#1D1512";

const hexToRgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const rgbToHex = (rgb) => "#" + rgb.map((c) => Math.round(Math.min(255, Math.max(0, c))).toString(16).padStart(2, "0")).join("").toUpperCase();

function hsvToRgb(h, s, v) {
  const f = (n) => {
    const k = (n + h / 60) % 6;
    return v - v * s * Math.max(0, Math.min(k, 4 - k, 1));
  };
  return [f(5) * 255, f(3) * 255, f(1) * 255];
}
function rgbToHsv([r, g, b]) {
  [r, g, b] = [r / 255, g / 255, b / 255];
  const max = Math.max(r, g, b), d = max - Math.min(r, g, b);
  let h = 0;
  if (d) h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [(h * 60 + 360) % 360, max ? d / max : 0, max];
}
function luminance(hex) {
  const lin = hexToRgb(hex).map((c) => { c /= 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2];
}
function contrast(a, b) {
  const [x, y] = [luminance(a), luminance(b)].sort((m, n) => n - m);
  return (x + 0.05) / (y + 0.05);
}
const mix = (a, b, t) => rgbToHex(hexToRgb(a).map((c, i) => c * t + hexToRgb(b)[i] * (1 - t)));

// Assombrit (vers le noir) ou éclaircit (vers le blanc) jusqu'au contraste voulu avec le fond.
function untilContrast(hex, background, target, towards) {
  let color = hex;
  for (let t = 0; contrast(color, background) < target && t <= 1; t += 0.04) color = mix(towards, hex, t);
  return color;
}

// À partir d'une seule couleur, toutes les teintes utilisées par l'app (modes clair et sombre).
function derivePalette(hex) {
  return {
    accent: hex,
    ink: untilContrast(hex, PAPER, 4.5, "#000000"),       // texte lisible sur le papier
    soft: mix(hex, PAPER, 0.12),                           // fonds légers (pastilles, badges)
    d_accent: untilContrast(hex, NIGHT, 3.2, "#FFFFFF"),
    d_ink: untilContrast(hex, NIGHT, 5.5, "#FFFFFF"),
    d_soft: mix(hex, NIGHT, 0.22),
  };
}


const picker = { h: 0, s: 0, v: 1, saved: DEFAULT_ACCENT, ready: false };

function setupPicker() {
  if (picker.ready) return;
  picker.ready = true;
  const canvas = $("#color-wheel");
  const ratio = window.devicePixelRatio || 1;
  canvas.width = canvas.height = 220 * ratio;
  $("#color-presets").innerHTML = PRESETS.map(([name, hex]) =>
    `<button type="button" class="preset" data-hex="${hex}" title="${name}" aria-label="${name}" style="background:${hex}"></button>`).join("");

  const pick = (e) => {
    const rect = canvas.getBoundingClientRect();
    const dx = e.clientX - rect.left - rect.width / 2;
    const dy = e.clientY - rect.top - rect.height / 2;
    picker.h = (Math.atan2(dy, dx) * 180 / Math.PI + 360) % 360;
    picker.s = Math.min(1, Math.hypot(dx, dy) / (rect.width / 2));
    updatePicker();
  };
  canvas.addEventListener("pointerdown", (e) => { canvas.setPointerCapture(e.pointerId); pick(e); });
  canvas.addEventListener("pointermove", (e) => { if (canvas.hasPointerCapture(e.pointerId)) pick(e); });
  $("#color-value").addEventListener("input", (e) => { picker.v = e.target.value / 100; drawWheel(); updatePicker(); });
  $("#color-hex").addEventListener("input", (e) => {
    const value = e.target.value.trim().replace(/^([^#])/, "#$1");
    if (/^#[0-9a-fA-F]{6}$/.test(value)) setPickerColor(value.toUpperCase(), { keepHex: true });
  });
  $("#color-presets").addEventListener("click", (e) => {
    const hex = e.target.closest("[data-hex]")?.dataset.hex;
    if (hex) setPickerColor(hex);
  });
  $("#color-save").addEventListener("click", saveAppearance);
  $("#color-reset").addEventListener("click", resetAppearance);
}

function drawWheel() {
  const canvas = $("#color-wheel");
  const ctx = canvas.getContext("2d");
  const size = canvas.width, r = size / 2;
  const image = ctx.createImageData(size, size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = x - r + 0.5, dy = y - r + 0.5, dist = Math.hypot(dx, dy);
      if (dist > r) continue;
      const [red, green, blue] = hsvToRgb((Math.atan2(dy, dx) * 180 / Math.PI + 360) % 360, dist / r, picker.v);
      const i = (y * size + x) * 4;
      image.data[i] = red; image.data[i + 1] = green; image.data[i + 2] = blue;
      image.data[i + 3] = dist > r - 1 ? (r - dist) * 255 : 255;  // bord adouci
    }
  }
  ctx.putImageData(image, 0, 0);
}

function currentHex() {
  return rgbToHex(hsvToRgb(picker.h, picker.s, picker.v));
}

function setPickerColor(hex, { keepHex = false } = {}) {
  [picker.h, picker.s, picker.v] = rgbToHsv(hexToRgb(hex));
  $("#color-value").value = Math.round(Math.max(0.3, picker.v) * 100);
  drawWheel();
  updatePicker({ keepHex, hex });
}

function updatePicker({ keepHex = false, hex = null } = {}) {
  hex = hex || currentHex();
  const angle = picker.h * Math.PI / 180;
  const handle = $("#wheel-handle");
  handle.style.left = `${110 + Math.cos(angle) * picker.s * 110}px`;
  handle.style.top = `${110 + Math.sin(angle) * picker.s * 110}px`;
  handle.style.background = hex;
  $("#hex-swatch").style.background = hex;
  if (!keepHex) $("#color-hex").value = hex;
  document.querySelectorAll(".preset").forEach((b) => b.classList.toggle("selected", b.dataset.hex === hex));
  picker.current = hex;
  $("#color-save").disabled = hex === picker.saved;
}

function openAppearance(saved) {
  setupPicker();
  picker.saved = saved?.accent || DEFAULT_ACCENT;
  $("#color-status").hidden = true;
  setPickerColor(picker.saved);
}

// L'icône suit la couleur choisie : l'onglet du navigateur, et le Dock du Mac (pendant que Pirouette est ouverte)
async function syncAppIcon(custom = picker.saved !== DEFAULT_ACCENT) {
  $("#favicon")?.setAttribute("href", `/brand/icon.svg?v=${Date.now()}`);
  const desktop = window.pywebview?.api?.set_icon;
  if (!desktop) return;
  if (!custom) return desktop(null);  // l'icône d'origine
  const img = new Image();
  img.src = `/brand/icon.svg?v=${Date.now()}`;
  await img.decode().catch(() => null);
  if (!img.naturalWidth) return;
  const canvas = Object.assign(document.createElement("canvas"), { width: 512, height: 512 });
  // Comme les icônes du Mac : un peu de marge autour du carré arrondi
  canvas.getContext("2d").drawImage(img, 50, 50, 412, 412);
  desktop(canvas.toDataURL("image/png"));
}
// Au lancement de l'app Mac : l'icône du Dock reprend la couleur choisie
async function syncAppIconAtStart() {
  const accent = (await api("/api/settings").catch(() => ({}))).appearance?.accent;
  if (accent && accent !== DEFAULT_ACCENT) syncAppIcon(true);
}
if (window.pywebview?.api) syncAppIconAtStart();
else window.addEventListener("pywebviewready", syncAppIconAtStart, { once: true });

async function saveAppearance() {
  const palette = derivePalette(picker.current);
  const result = await api("/api/appearance", jsonBody("PUT", { palette }));
  $("#appearance-style").textContent = result.css;
  syncAppIcon(picker.current !== DEFAULT_ACCENT);
  picker.saved = picker.current;
  $("#color-save").disabled = true;
  setStatus("#color-status", "Couleur appliquée à toute l'app.", true);
}

async function resetAppearance() {
  const result = await api("/api/appearance", jsonBody("PUT", { palette: null }));
  $("#appearance-style").textContent = result.css;
  syncAppIcon(false);
  picker.saved = DEFAULT_ACCENT;
  setPickerColor(DEFAULT_ACCENT);
  setStatus("#color-status", "Couleur d'origine (terre cuite) rétablie.", true);
}

// ---------- Assistant IA locale ----------
// Étapes : 1. Ollama installé et ouvert → 2. un modèle téléchargé → 3. prêt.
// Tant qu'Ollama n'est pas ouvert, on revérifie toutes les 3 s (l'utilisateur est en train de l'installer).
const aiSetup = { timer: null, downloading: false };

async function refreshLocalAi() {
  clearTimeout(aiSetup.timer);
  if ($("#view-settings").hidden || $("#local-ai-body").hidden) return;  // IA locale désactivée : rien à surveiller
  const status = await api("/api/ollama/status");
  renderLocalAi(status);
  if (!status.running) aiSetup.timer = setTimeout(refreshLocalAi, 3000);
}

function setStep(selector, step) {
  $(selector).classList.toggle("active", step === "active");
  $(selector).classList.toggle("done", step === "done");
}

function renderLocalAi(st) {
  const hasModel = st.models.length > 0;

  if (st.running) {
    setStep("#step-install", "done");
    $("#step-install-body").innerHTML = `<p class="muted">Ollama est ouvert.</p>`;
  } else {
    setStep("#step-install", "active");
    $("#step-install-body").innerHTML = (st.installed
      ? (st.can_open
        ? `<p>Ollama est installé mais pas ouvert.</p>
           <div class="actions"><button class="primary small" type="button" id="ollama-open">Ouvrir Ollama</button></div>`
        : `<p>Ollama est installé mais pas ouvert : lance-le depuis tes Applications.</p>`)
      : `<p>Ollama est l'app gratuite qui fait tourner l'IA sur ton ordinateur.</p>
         <div class="actions"><a class="button primary small" href="https://ollama.com/download" target="_blank" rel="noopener">Télécharger Ollama ↗</a></div>
         <p class="muted small-text">Ouvre le fichier téléchargé, glisse Ollama dans Applications, puis lance-le.</p>`)
      + `<p class="muted small-text waiting">En attente d'Ollama… Pirouette le détectera toute seule.</p>`;
  }

  if (!st.running) {
    setStep("#step-model", "");
    $("#step-model-body").innerHTML = "";
  } else if (!aiSetup.downloading) {
    setStep("#step-model", hasModel ? "done" : "active");
    if (!st.enough_ram) {
      $("#step-model-body").innerHTML = `<p class="warn">Cet ordinateur a ${st.ram_gb} Go de mémoire : c'est trop juste pour une IA locale
        (il faut au moins 8 Go) : la génération risque d'être très lente.</p>`;
    } else {
      const ram = st.ram_gb ? ` (${String(st.ram_gb).replace(".", ",")} Go de mémoire)` : "";
      const recommendedMissing = st.options.find((o) => o.name === st.recommended && !o.installed);
      const choice = recommendedMissing
        || st.options.find((o) => !o.installed && o.min_ram_gb <= (st.ram_gb || 16) + 1);
      $("#step-model-body").innerHTML = `
        ${hasModel ? `<p class="muted">Installé : ${st.models.map(escapeHtml).join(", ")}.</p>` : `<p>Choisis un modèle (un seul suffit) :</p>`}
        ${hasModel && recommendedMissing ? `<p class="setup-hint">Conseillé pour ton Mac : <strong>${escapeHtml(st.recommended)}</strong>
          (${String(recommendedMissing.size_gb).replace(".", ",")} Go), plus récent et meilleur en français. Choisis-le ci-dessous puis « Télécharger ».</p>` : ""}
        <details ${hasModel && !recommendedMissing ? "" : "open"}><summary class="small-text">${hasModel ? "Télécharger un autre modèle" : "Modèles disponibles"}</summary>
        <div class="model-options">${st.options.map((o) => `
          <label class="model-option">
            <input type="radio" name="ai-model" value="${o.name}" ${o.installed ? "disabled" : ""} ${choice && o.name === choice.name ? "checked" : ""}>
            <span><strong>${o.label} <small>· ${o.name} · ${String(o.size_gb).replace(".", ",")} Go</small></strong>
              <small>${o.name === st.recommended ? `<b class="ok-text">Conseillé pour cet ordinateur${ram}.</b> ` : ""}${o.installed ? "✓ Déjà installé. " : ""}${o.note}</small></span>
          </label>`).join("")}</div>
        <div class="actions"><button class="primary small" type="button" id="model-download" ${choice ? "" : "disabled"}>Télécharger le modèle</button></div>
        </details>
        <div class="download" id="model-download-progress" hidden>
          <div class="progress"><div></div></div><small></small>
        </div>`;
    }
  }

  renderContextStep(st);
  setStep("#step-ready", st.running && hasModel ? "done" : "");
  $("#step-ready-body").innerHTML = st.running && hasModel
    ? `<p class="ok-text">L'IA locale est prête : dans un cours, clique sur + pour créer un quiz ou des flashcards.</p>`
    : "";
}

// Étape 3 : la mémoire de lecture (contexte), réglée d'office selon la mémoire du Mac et modifiable.
const formatTokens = (n) => n.toLocaleString("fr-FR");
const pagesFor = (tokens) => Math.round((tokens * 1.5) / 1800);  // ~1 800 caractères par page de cours

function renderContextStep(st) {
  const ready = st.running && st.models.length > 0;
  setStep("#step-context", ready ? "done" : "");
  if (!ready) { $("#step-context-body").innerHTML = ""; return; }
  const ctx = st.context;
  const ram = st.ram_gb ? `${String(st.ram_gb).replace(".", ",")} Go de mémoire` : "cet ordinateur";
  $("#step-context-body").innerHTML = `
    <p>La quantité de cours que l'IA lit d'un coup. Plus elle est grande, moins Pirouette découpe ton cours
      (questions mieux réparties), mais plus le Mac utilise de mémoire. Pas besoin de Terminal : Pirouette
      l'applique à chaque demande.</p>
    <label class="field context-field">Mémoire de lecture
      <select id="context-select">
        <option value="0" ${ctx.chosen ? "" : "selected"}>Automatique : ${formatTokens(ctx.auto)} tokens (conseillé pour ${ram})</option>
        ${ctx.options.map((o) => `<option value="${o.tokens}" ${ctx.chosen === o.tokens ? "selected" : ""}>
          ${formatTokens(o.tokens)} tokens · environ ${pagesFor(o.tokens)} pages d'un coup${o.too_big ? " · trop pour cette mémoire" : ""}</option>`).join("")}
      </select>
    </label>
    <p class="muted small-text">Utilisé en ce moment : ${formatTokens(ctx.used)} tokens, soit environ ${pagesFor(ctx.used)} pages de cours par passage.</p>
    <p class="status" id="context-status" hidden></p>`;
}

document.addEventListener("change", async (e) => {
  if (e.target.id !== "context-select") return;
  try {
    await api("/api/settings", jsonBody("PUT", { local_context: Number(e.target.value) }));
    const st = await api("/api/ollama/status");
    renderContextStep(st);
    setStatus("#context-status", `Enregistré : ${formatTokens(st.context.used)} tokens.`, true);
  } catch (err) {
    setStatus("#context-status", err.message, false);
  }
});

document.addEventListener("click", async (e) => {
  if (e.target.id === "ollama-open") {
    e.target.disabled = true;
    e.target.textContent = "Ouverture…";
    await api("/api/ollama/open", { method: "POST" });
    setTimeout(refreshLocalAi, 2000);
  }
  if (e.target.id === "model-download") {
    const model = document.querySelector("input[name=ai-model]:checked")?.value;
    if (model) downloadModel(model);
  }
});

async function downloadModel(model) {
  aiSetup.downloading = true;
  document.querySelectorAll("input[name=ai-model], #model-download").forEach((el) => (el.disabled = true));
  const box = $("#model-download-progress");
  const bar = box.querySelector(".progress div");
  const text = box.querySelector("small");
  box.hidden = false;
  text.textContent = "Préparation du téléchargement…";
  const gb = (bytes) => (bytes / 1e9).toFixed(1).replace(".", ",");  // même unité que les tailles annoncées
  try {
    const response = await fetch("/api/ollama/pull", jsonBody("POST", { model }));
    if (!response.ok) throw new Error((await response.json().catch(() => ({}))).detail || `Erreur ${response.status}`);
    for await (const event of ndjson(response)) {
      if (event.type === "progress") {
        if (event.percent !== null) {
          bar.style.width = `${event.percent}%`;
          text.textContent = `${gb(event.completed)} / ${gb(event.total)} Go · ${Math.floor(event.percent)} % — garde Pirouette ouverte`;
        } else {
          text.textContent = event.status === "verifying sha256 digest" ? "Vérification…" : "Préparation…";
        }
      }
      if (event.type === "error") throw new Error(event.message);
      if (event.type === "done") {
        bar.style.width = "100%";
        text.textContent = "Téléchargement terminé !";
      }
    }
  } catch (err) {
    text.textContent = err.message;
    text.className = "error-text";
  } finally {
    aiSetup.downloading = false;
    state.config = null;
    setTimeout(refreshLocalAi, 1200);
  }
}

// Lit une réponse en NDJSON (une ligne JSON par événement), au fur et à mesure qu'elle arrive.
async function* ndjson(response) {
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split("\n");
    buffer = lines.pop();
    for (const line of lines) if (line.trim()) yield JSON.parse(line);
  }
}

function setStatus(selector, message, ok) {
  const el = $(selector);
  el.textContent = message;
  el.className = `status ${ok ? "ok" : "ko"}`;
  el.hidden = !message;
  // Un message de réussite s'en va tout seul ; une erreur reste jusqu'à la prochaine action
  clearTimeout(el._hide);
  if (ok && message) el._hide = setTimeout(() => { el.hidden = true; }, 7000);
}

$("#settings-name-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const settings = await api("/api/settings", jsonBody("PUT", { name: $("#settings-name").value }));
  state.profile = { name: settings.name, asked: true };
  showSettingsName(settings.name);
  setStatus("#settings-name-status", settings.name ? `Enchanté, ${settings.name} !` : "Prénom retiré.", true);
  renderPrefsSide();
  document.querySelector('#prefs-side [data-pref="profil"]')?.classList.add("on");
});
function showSettingsName(name) {
  $("#settings-name-show").hidden = !name;
  $("#settings-name-row").hidden = Boolean(name);
  $("#settings-name-text").textContent = name || "";
}
$("#settings-name-edit").innerHTML = ICON_EDIT;
$("#settings-name-edit").addEventListener("click", () => {
  $("#settings-name-show").hidden = true;
  $("#settings-name-row").hidden = false;
  $("#settings-name-status").hidden = true;
  $("#settings-name").focus();
  $("#settings-name").select();
});

$("#settings-key-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const key = $("#settings-key").value.trim();
  if (!key) return;
  try {
    await api("/api/settings", jsonBody("PUT", { api_key: key }));
    $("#settings-key").value = "";
    await openSettings();
    await testKey();
  } catch (err) {
    setStatus("#settings-key-status", err.message, false);
  }
});

async function testKey() {
  setStatus("#settings-key-status", "Vérification…", true);
  try {
    setStatus("#settings-key-status", (await api("/api/settings/test-claude", { method: "POST" })).message, true);
  } catch (err) {
    setStatus("#settings-key-status", err.message, false);
  }
}
$("#settings-key-test").addEventListener("click", testKey);

$("#settings-key-remove").addEventListener("click", async () => {
  if (!await askConfirm("Supprimer la clé API enregistrée dans Pirouette ?")) return;
  await api("/api/settings", jsonBody("PUT", { api_key: "" }));
  await openSettings();
  setStatus("#settings-key-status", "Clé supprimée.", true);
});

$("#settings-import-btn").addEventListener("click", async () => {
  const result = await window.pywebview.api.import_legacy_data();
  if (result.message) setStatus("#settings-import-status", result.message, result.ok);
});

// « Apprendre pas à pas » (mode apprendre) : activé par défaut
$("#progressive-on").addEventListener("change", async (e) => {
  state.progressive = e.target.checked;
  await api("/api/settings", jsonBody("PUT", { progressive: e.target.checked })).catch((err) => notify(err.message));
  setStatus("#revision-status", e.target.checked ? "Apprendre pas à pas : activé." : "Apprendre pas à pas : désactivé, les cartes et les questions arrivent comme avant.", true);
});
