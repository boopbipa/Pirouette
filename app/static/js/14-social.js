// ---------- Défis entre amis (en ligne, voir app/online.py) ----------
// Onglet Défis : visible seulement quand le service en ligne est branché dans cette version
api("/api/online").then((me) => {
  document.querySelector("[data-nav=defis]").hidden = !me.configured;
}).catch(() => { document.querySelector("[data-nav=defis]").hidden = true; });
async function openOnline() {
  state.course = null;
  setCrumbs();
  show("online");
  let me;
  try {
    me = await api("/api/online");
  } catch (err) {
    me = { configured: true, connected: false };
    setStatus("#online-pseudo-status", err.message, false);
  }
  $("#online-off").hidden = me.configured;
  $("#online-pseudo").hidden = !me.configured || Boolean(me.profile);
  // Connecté avec Google mais pas encore de pseudo : on le choisit (prérempli avec le prénom)
  const fresh = me.connected && !me.profile;
  $("#online-google-box").hidden = fresh;
  $("#online-pseudo-title").textContent = fresh ? "Dernière étape : ton pseudo" : "Choisis ton pseudo pour commencer";
  $("#online-pseudo-help").hidden = fresh;
  if (fresh && me.name && !$("#online-pseudo-input").value) $("#online-pseudo-input").value = me.name.split(" ")[0];
  $("#online-main").hidden = !me.connected || !me.profile;
  if (!me.connected || !me.profile) return;
  state.online = me;
  $("#online-hello").textContent = `Salut ${me.profile.pseudo} !`;
  $("#online-link-google").hidden = me.google;   // compte « pseudo » : on peut le relier à Google
  $("#online-logout").hidden = !me.google;       // compte Google : on peut se déconnecter (et revenir plus tard)
  $("#online-code-me").textContent = me.profile.friend_code;
  $("#social-friends-slot").append($("#online-friends-card"));  // les amis : ici tant que la page Social est ouverte
  $("#notify-on").checked = notifyWanted();
  renderOnlineQuizzes();
  renderSocialRooms();
  showSocialTab();
  await Promise.all([renderChallenges(), renderFriends()]);
  refreshSocialBadge();
}

// Les onglets de Social : le dernier ouvert (gardé sur cet ordinateur), sinon Amis
function showSocialTab(tab) {
  try { tab = tab || localStorage.getItem("pirouette.socialTab") || "amis"; } catch { tab = tab || "amis"; }
  try { localStorage.setItem("pirouette.socialTab", tab); } catch {}
  document.querySelectorAll("[data-social-tab]").forEach((a) => {
    a.classList.toggle("active", a.dataset.socialTab === tab);
    a.toggleAttribute("aria-current", a.dataset.socialTab === tab);
  });
  document.querySelectorAll("[data-social-pane]").forEach((el) => el.classList.toggle("social-off", el.dataset.socialPane !== tab));
  if (tab === "messages") renderSocialRooms();
  if (tab === "amis" && !$("#social-friends-slot").contains($("#online-friends-card"))) {
    $("#social-friends-slot").append($("#online-friends-card"));  // la bulle des messages l'avait reprise
    renderFriends();
  }
}
document.querySelectorAll("[data-social-tab]").forEach((a) => a.addEventListener("click", () => showSocialTab(a.dataset.socialTab)));
$("#social-new-chat").addEventListener("click", () => openRoomDialog());
$("#social-rooms").addEventListener("click", (e) => {
  const id = e.target.closest("[data-open-chat]")?.dataset.openChat;
  if (id) { msg.ready = true; openChat(id); }
});

// ---------- Social : jouer et partager depuis la page, la pastille du menu, les notifications ----------
async function renderSocialRooms() {
  const rooms = await api("/api/online/rooms").catch(() => []);
  msg.rooms = rooms.length ? rooms : msg.rooms;
  $("#social-room").innerHTML = rooms.length ? rooms.map((r) => `<option value="${r.id}">${escapeHtml(r.name)}${r.kind === "group" ? " (groupe)" : ""}</option>`).join("")
    : `<option value="">Pas encore de conversation : ajoute un ami, puis écris-lui</option>`;
  document.querySelectorAll("[data-social-act]").forEach((b) => { b.disabled = !rooms.length; });
  $("#social-rooms").innerHTML = rooms.length ? rooms.map((r) => `<li><button class="msg-room-item" type="button" data-open-chat="${r.id}">${avatar(r.name)}
      <span class="msg-room-text"><b>${escapeHtml(r.name)}${r.kind === "group" ? ` <small class="muted">· ${r.members.length}</small>` : ""}</b>
        <small class="muted">${r.last ? `${r.kind === "group" && !r.last.mine ? `${escapeHtml(r.last.pseudo)} : ` : r.last.mine ? "Toi : " : ""}${escapeHtml(r.last.text)}` : "Pas encore de message"}</small></span>
      ${r.unread ? `<span class="badge">${r.unread}</span>` : ""}</button></li>`).join("")
    : `<li class="muted small-text msg-none">Pas encore de conversation : « + Nouvelle conversation » pour écrire à un ami ou créer un groupe.</li>`;
}
document.addEventListener("click", async (e) => {
  const kind = e.target.closest("[data-social-act]")?.dataset.socialAct;
  const roomId = kind && $("#social-room").value;
  if (!roomId) return;
  msg.ready = true;
  openChat(roomId, { focus: false });  // la conversation s'ouvre : c'est là qu'arrivent le quiz ou les matières
  const w = msg.wins.get(roomId);
  if (w) openShare(w, kind);
});
// Me prévenir : choix gardé sur cet ordinateur (oui par défaut)
function notifyWanted() {
  try { return localStorage.getItem("pirouette.notify") !== "0"; } catch { return true; }
}
$("#notify-on").addEventListener("change", (e) => {
  try { localStorage.setItem("pirouette.notify", e.target.checked ? "1" : "0"); } catch {}
  if (e.target.checked && !window.pywebview && "Notification" in window && Notification.permission === "default") Notification.requestPermission();
});
// Une notification de l'ordinateur, seulement si Pirouette est en arrière-plan (sinon, la pastille et le petit mot suffisent)
async function systemNotify(title, text) {
  if (!notifyWanted() || document.hasFocus()) return;
  const done = await api("/api/notify", jsonBody("POST", { title, text })).catch(() => ({}));
  if (!done.shown && "Notification" in window && Notification.permission === "granted") new Notification(title, { body: text, icon: "/brand/icon.svg" });
}
// La pastille de « Social » : invitations d'amis reçues et défis d'amis pas encore faits
async function refreshSocialBadge() {
  if (!msg.ready) return;
  const [friends, challenges] = await Promise.all([api("/api/online/friends").catch(() => null), api("/api/online/challenges").catch(() => null)]);
  if (!friends) return;
  const invites = friends.received || [];
  const todo = (challenges || []).filter((c) => !c.mine && !c.done);
  const n = invites.length + todo.length;
  $("#social-badge").hidden = !n;
  $("#social-badge").textContent = n > 99 ? "99+" : String(n);
  const tabBadge = (tab, k) => {
    const b = document.querySelector(`[data-social-badge="${tab}"]`);
    if (b) { b.hidden = !k; b.textContent = String(k); }
  };
  tabBadge("amis", invites.length);
  tabBadge("defis", todo.length);
  tabBadge("messages", (msg.rooms || []).reduce((n, r) => n + (r.unread || 0), 0));
  $("#social-badge").title = [invites.length ? plural(invites.length, "invitation", "invitations") : "", todo.length ? plural(todo.length, "défi à faire", "défis à faire") : ""].filter(Boolean).join(" · ");
  // Du nouveau depuis la dernière fois : un petit mot, et une notification si Pirouette est en arrière-plan
  const seen = msg.socialSeen;
  msg.socialSeen = { invites: new Set(invites.map((f) => f.id)), todo: new Set(todo.map((c) => c.id)) };
  if (!seen) return;
  const newInvite = invites.find((f) => !seen.invites.has(f.id));
  const newChallenge = todo.find((c) => !seen.todo.has(c.id));
  if (newInvite) { notify(`${newInvite.pseudo} veut être ton ami·e : va dans Social pour accepter.`); systemNotify("Nouvelle invitation", `${newInvite.pseudo} veut être ton ami·e sur Pirouette.`); }
  if (newChallenge) { notify(`${newChallenge.author} te lance un défi : « ${newChallenge.title} ».`); systemNotify("Nouveau défi", `${newChallenge.author} te lance un défi : « ${newChallenge.title} ».`); }
}

// Connexion avec Google : le navigateur s'ouvre ; au retour, Pirouette guette la connexion quelques minutes
document.addEventListener("click", async (e) => {
  if (!e.target.closest("[data-google-login]")) return;
  const status = state.online?.profile ? "#online-me-status" : "#online-pseudo-status";
  try {
    const { url, opened } = await api("/api/online/google", { method: "POST" });
    if (!opened) window.open(url, "_blank");
    setStatus(status, "Termine la connexion dans ton navigateur, puis reviens ici.", true);
    const before = JSON.stringify(await api("/api/online").catch(() => ({})));
    clearInterval(state.googleWait);
    let tries = 0;
    state.googleWait = setInterval(async () => {
      const me = await api("/api/online").catch(() => null);
      if (++tries > 90 || (me && JSON.stringify(me) !== before)) {
        clearInterval(state.googleWait);
        if (!$("#view-online").hidden) openOnline();
      }
    }, 2000);
  } catch (err) {
    setStatus(status, err.message, false);
  }
});
$("#online-logout").addEventListener("click", async () => {
  if (!await askConfirm("Se déconnecter ? Tu retrouveras ton compte en te reconnectant avec Google.", { ok: "Se déconnecter" })) return;
  await api("/api/online/logout", { method: "POST" });
  openOnline();
});
$("#online-pseudo").addEventListener("submit", async (e) => {
  e.preventDefault();
  try {
    await api("/api/online/start", jsonBody("POST", { text: $("#online-pseudo-input").value }));
    openOnline();
  } catch (err) {
    setStatus("#online-pseudo-status", err.message, false);
  }
});
$("#online-rename").addEventListener("click", async () => {
  const pseudo = await askText("Ton nouveau pseudo", state.online?.profile?.pseudo || "");
  if (!pseudo) return;
  try {
    await api("/api/online/pseudo", jsonBody("PUT", { text: pseudo }));
    openOnline();
  } catch (err) {
    setStatus("#online-challenge-status", err.message, false);
  }
});
$("#online-copy").addEventListener("click", async () => {
  try { await navigator.clipboard.writeText($("#online-code-me").textContent); } catch {}
  $("#online-copy").textContent = "Copié ✓";
  setTimeout(() => ($("#online-copy").textContent = "Copier"), 1500);
});

// Mes quiz, pour lancer un défi
// Un défi se fait à partir d'un cours entier (les questions de tous ses quiz) ou d'un seul quiz
async function renderOnlineQuizzes() {
  const [all, known] = await Promise.all([api("/api/quizzes").catch(() => []), api("/api/courses").catch(() => [])]);
  const names = Object.fromEntries(known.map((c) => [c.id, c.name]));
  const quizzes = all.filter((q) => q.count >= 3).map((q) => ({ ...q, course_name: names[q.course_id] || q.course_name }));
  const courses = new Map();
  quizzes.forEach((q) => {
    if (!q.course_id || !names[q.course_id]) return;
    const c = courses.get(q.course_id) || { name: names[q.course_id], count: 0 };
    c.count += q.count;
    courses.set(q.course_id, c);
  });
  $("#online-quiz").innerHTML = quizzes.length
    ? `<optgroup label="Toute une matière">${[...courses].map(([id, c]) =>
        `<option value="course:${id}">${escapeHtml(c.name)} (${c.count} questions)</option>`).join("")}</optgroup>
       <optgroup label="Un quiz">${quizzes.map((q) =>
        `<option value="quiz:${q.id}">${escapeHtml(q.course_name ? `${q.course_name} · ${q.title}` : q.title)}</option>`).join("")}</optgroup>`
    : `<option value="">Pas encore de quiz</option>`;
  $("#online-launch").disabled = !quizzes.length;
}
$("#online-launch").addEventListener("click", async () => {
  const [kind, id] = $("#online-quiz").value.split(":");
  if (!id) return;
  try {
    await api("/api/online/challenges", jsonBody("POST", {
      [kind === "course" ? "course_id" : "quiz_id"]: id,
      size: Number($("#online-size").value), time_limit: Number($("#online-time").value) || null }));
    setStatus("#online-challenge-status", "Défi lancé : tes amis le voient dans leur onglet Défis.", true);
    renderChallenges();
  } catch (err) {
    setStatus("#online-challenge-status", err.message, false);
  }
});

async function renderChallenges() {
  let list = [];
  try {
    list = await api("/api/online/challenges");
  } catch (err) {
    return setStatus("#online-challenge-status", err.message, false);
  }
  const time = (s) => (s == null ? "" : ` · ${Math.floor(s / 60)} min ${String(s % 60).padStart(2, "0")}`);
  $("#online-challenges").innerHTML = list.length ? list.map((c) => `
    <li class="challenge">
      <div class="challenge-head">
        <span><strong>${escapeHtml(c.title)}</strong>
          <small class="muted">${c.mine ? "Ton défi" : `Défi de ${escapeHtml(c.author)}`}${c.subject ? ` · ${escapeHtml(c.subject)}` : ""} · ${c.count} questions${c.time_limit ? ` · ${ICON_TIMER} ${Math.round(c.time_limit / 60)} min` : ""} · ${formatDate(c.created_at)}</small></span>
        ${c.done ? `<span class="badge">Fait</span>` : `<button class="primary small" type="button" data-play-challenge="${c.id}">Jouer</button>`}
      </div>
      ${c.done ? `<ol class="leaderboard">${c.scores.map((s) => `<li class="${s.me ? "me" : ""}">
        <span>${escapeHtml(s.pseudo)}</span><b>${s.score} / ${s.total}</b><small class="muted">${time(s.seconds)}</small></li>`).join("")}</ol>` : ""}
    </li>`).join("") : `<li class="empty muted">Pas encore de défi cette semaine : lance le premier !</li>`;
}
$("#online-challenges").addEventListener("click", async (e) => {
  const play = e.target.closest("[data-play-challenge]");
  if (!play) return;
  try {
    await playChallenge(play.dataset.playChallenge, "#/defis");
  } catch (err) {
    setStatus("#online-challenge-status", err.message, false);
  }
});
async function playChallenge(id, back) {
  const c = await api(`/api/online/challenges/${id}`);
  if (c.time_limit && !await askConfirm(`Ce défi se joue en ${Math.round(c.time_limit / 60)} min chrono, en une seule fois. Prêt ?`,
    { ok: "C'est parti" })) return;
  const quiz = { id: null, online: c.id, started: Date.now(), title: `Défi · ${c.title}`, questions: c.questions,
                 course_name: c.subject || "", timeLimit: c.time_limit || null };
  startQuiz(quiz, shuffle(c.questions), { back });
}

// Les amis : en haut les invitations reçues, puis une ligne courte par ami (un clic : lui écrire ; ⋯ : le retirer),
// et les invitations envoyées sur une seule ligne. Au-delà de 6 amis, une recherche.
async function renderFriends() {
  let data;
  try {
    data = await api("/api/online/friends");
  } catch (err) {
    return setStatus("#online-friend-status", err.message, false);
  }
  state.friendsData = data;
  const code = msg.me?.friend_code || state.online?.profile?.friend_code;
  $("#friend-my-code").textContent = code || "";
  $("#friend-my-code-line").hidden = !code;
  $("#friend-search").hidden = data.friends.length <= 6;
  drawFriends();
}
function drawFriends() {
  const data = state.friendsData;
  if (!data) return;
  const q = $("#friend-search").hidden ? "" : $("#friend-search").value.trim().toLowerCase();
  const friends = data.friends.filter((f) => f.pseudo.toLowerCase().includes(q))
    .sort((a, b) => a.pseudo.localeCompare(b.pseudo, "fr"));
  const parts = [];
  if (data.received.length && !q) {
    parts.push(`<li class="friend-head">Invitations · ${data.received.length}</li>`,
      ...data.received.map((f) => `<li class="friend-row asks">${avatar(f.pseudo)}<span class="friend-name">${escapeHtml(f.pseudo)}</span>
        <button class="primary small" type="button" data-accept-friend="${f.id}">Accepter</button></li>`));
  }
  if (data.friends.length) {
    if (data.received.length && !q) parts.push(`<li class="friend-head">Amis · ${data.friends.length}</li>`);
    parts.push(...friends.map((f) => `<li class="friend-row">
      <button class="friend-open" type="button" data-chat-friend="${f.id}" title="Écrire à ${escapeHtml(f.pseudo)}">${avatar(f.pseudo)}<span class="friend-name">${escapeHtml(f.pseudo)}</span></button>
      <button class="icon friend-more" type="button" data-remove-friend="${f.id}" title="Retirer de mes amis" aria-label="Retirer ${escapeHtml(f.pseudo)}">${ICON_TRASH}</button></li>`));
    if (q && !friends.length) parts.push(`<li class="empty muted">Personne ne s'appelle comme ça.</li>`);
  }
  if (data.sent.length && !q) {
    parts.push(`<li class="friend-sent muted">En attente : ${data.sent.map((f) => escapeHtml(f.pseudo)).join(", ")}</li>`);
  }
  $("#online-friends").innerHTML = parts.join("") || `<li class="empty muted">Pas encore d'amis : envoie-leur ton code ami.</li>`;
}
$("#friend-search").addEventListener("input", drawFriends);
$("#online-friend-code").addEventListener("keydown", (e) => { if (e.key === "Enter") $("#online-add").click(); });
$("#friend-copy").addEventListener("click", async () => {
  await copyText($("#friend-my-code").textContent);
  $("#friend-copy").textContent = "Copié ✓";
  setTimeout(() => ($("#friend-copy").textContent = "Copier"), 1500);
});
$("#online-add").addEventListener("click", async () => {
  try {
    const r = await api("/api/online/friends", jsonBody("POST", { text: $("#online-friend-code").value }));
    $("#online-friend-code").value = "";
    setStatus("#online-friend-status", r.status === "accepted" ? `Tu es maintenant ami avec ${r.pseudo}.`
      : `Invitation envoyée à ${r.pseudo} : elle compte dès qu'il ou elle t'ajoute aussi (ou accepte).`, true);
    renderFriends();
  } catch (err) {
    setStatus("#online-friend-status", err.message, false);
  }
});
$("#online-friends").addEventListener("click", async (e) => {
  const accept = e.target.closest("[data-accept-friend]");
  const remove = e.target.closest("[data-remove-friend]");
  if (accept) await api(`/api/online/friends/${accept.dataset.acceptFriend}/accept`, { method: "POST" }).catch(() => {});
  if (remove) {
    if (!await askConfirm("Retirer cet ami ? Vous ne verrez plus vos défis.", { ok: "Retirer" })) return;
    await api(`/api/online/friends/${remove.dataset.removeFriend}`, { method: "DELETE" }).catch(() => {});
  }
  if (accept || remove) { renderFriends(); renderChallenges(); refreshSocialBadge(); }
});


// ---------- Téléphone et tablette : une copie en ligne des quiz et des cartes (voir app/sync.py et web/) ----------
const octets = (n) => n < 1e6 ? `${Math.max(1, Math.round(n / 1000))} Ko` : `${(n / 1e6).toFixed(1).replace(".", ",")} Mo`;
function sinceText(iso) {
  const minutes = Math.round((Date.now() - new Date(iso)) / 60000);
  return minutes < 1 ? "à l'instant" : minutes < 60 ? `il y a ${minutes} min` : minutes < 1440 ? `il y a ${Math.round(minutes / 60)} h`
    : `le ${new Date(iso).toLocaleDateString("fr-FR", { day: "numeric", month: "long" })}`;
}
async function renderSync() {
  let s;
  try { s = await api("/api/sync"); } catch { return; }
  const size = s.size;
  $("#data-weight").textContent = `Tes quiz et tes flashcards pèsent ${octets(size.bytes)} : ${plural(size.cards, "carte", "cartes")}, `
    + `${plural(size.quizzes, "quiz", "quiz")} (${plural(size.questions, "question", "questions")}).`;
  $("#sync-closed").hidden = s.configured;
  $("#sync-login").hidden = !s.configured || s.connected;
  $("#sync-main").hidden = !s.configured || !s.connected;
  if (!s.configured || !s.connected) return;
  $("#sync-on").checked = s.on;
  $("#sync-state").innerHTML = !s.on ? `${octets(size.bytes)} à copier : c'est très peu, le compte gratuit en garde bien plus.`
    : s.error ? `<span class="ko-text">${escapeHtml(s.error)}</span>`
    : s.last ? `Copie à jour ${sinceText(s.last)} · ${octets(size.bytes)}` : "Première copie en cours…";
  renderDevices();
}
async function renderDevices() {
  let list = [];
  try {
    list = await api("/api/sync/devices");
  } catch (err) {
    // Liste illisible (session en ligne expirée, réseau…) : on le dit, plutôt que « aucun appareil »
    $("#device-list").innerHTML = "";
    $("#sync-state").innerHTML = `<span class="ko-text">Impossible de lister tes appareils pour l'instant : ${escapeHtml(err.message)}</span>`;
    return;
  }
  // Sans appareil : pas de case « aussi sur mon téléphone » (décochée, elle intriguait) ; jumeler l'active toute seule
  const none = !list.length && !$("#sync-on").checked;
  $("#sync-on").closest(".toggle-row").hidden = none;
  if (none) $("#sync-state").textContent = "Ajoute ton téléphone ou ta tablette : tes quiz et tes flashcards y arrivent tout seuls, "
    + "et ce que tu révises là-bas revient ici.";
  $("#sync-pair").classList.toggle("ghost", !none);
  $("#sync-pair").classList.toggle("primary", none);
  $("#device-list").innerHTML = list.map((d) => `<li><span class="device-ic">${PREF_ICON('<rect x="7" y="3" width="10" height="18" rx="2.5"/><path d="M11 18h2"/>')}</span>
    <span><b>${escapeHtml(d.name || "Appareil")}</b><small class="muted">jumelé le ${new Date(d.created_at).toLocaleDateString("fr-FR", { day: "numeric", month: "long" })}</small></span>
    <button class="link-button" type="button" data-unpair="${escapeHtml(d.device)}">Retirer</button></li>`).join("");
}
$("#sync-on").addEventListener("change", async (e) => {
  try {
    await api("/api/sync", jsonBody("POST", { on: e.target.checked }));
  } catch (err) {
    setStatus("#sync-status", err.message, false);
  }
  renderSync();
});
$("#sync-pair").addEventListener("click", async () => {
  const button = $("#sync-pair");
  button.disabled = true;
  try {
    const p = await api("/api/sync/pair", { method: "POST" });
    $("#pair-qr").innerHTML = p.qr;
    $("#pair-code").textContent = p.code;
    $("#pair-web").textContent = p.web.replace(/^https:\/\//, "");
    $("#pair-box").hidden = false;
    $("#sync-status").hidden = true;
    clearInterval(state.pairWatch);
    // On guette l'arrivée du nouvel appareil (2 s, pendant 15 min)
    const before = $("#device-list").children.length;
    let tries = 0;
    state.pairWatch = setInterval(async () => {
      tries += 1;
      if (tries > 450 || !$("#pair-box") || $("#view-settings").hidden) return clearInterval(state.pairWatch);
      await renderDevices();
      if ($("#device-list").children.length > before) {
        clearInterval(state.pairWatch);
        $("#pair-box").hidden = true;
        setStatus("#sync-status", "C'est jumelé ! Tes quiz et tes flashcards arrivent sur l'appareil.", true);
        renderSync();
      }
    }, 2000);
  } catch (err) {
    setStatus("#sync-status", err.message, false);
  }
  button.disabled = false;
  renderSync();
});
$("#device-list").addEventListener("click", async (e) => {
  const id = e.target.closest("[data-unpair]")?.dataset.unpair;
  if (!id || !await askConfirm("Retirer cet appareil ? Il ne verra plus tes quiz ni tes flashcards.", { ok: "Retirer" })) return;
  await api(`/api/sync/devices/${id}`, { method: "DELETE" }).catch((err) => setStatus("#sync-status", err.message, false));
  renderDevices();
});
// La copie se tient à jour toute seule : à l'ouverture, toutes les 3 minutes, et peu après une séance
const syncSoon = (() => {
  let timer;
  return (ms = 20000) => { clearTimeout(timer); timer = setTimeout(() => api("/api/sync/now", { method: "POST" }).catch(() => {}), ms); };
})();
syncSoon(4000);
setInterval(() => syncSoon(0), 180000);

// ---------- Messages entre amis : une bulle en bas à droite, et des fenêtres de discussion (voir app/online.py) ----------
// Comme une messagerie de réseau social : la bulle 💬 (sur toutes les pages) ouvre la liste des conversations et des
// amis ; chaque conversation s'ouvre dans une petite fenêtre en bas de l'écran, qu'on réduit ou ferme, et qui reste
// ouverte quand on change de page. Les nouveaux messages arrivent toutes les 4 s dans les fenêtres ouvertes.
const msg = { rooms: [], wins: new Map(), ready: false, me: null, unreadSeen: null, tick: 0 };
const MSG_KINDS = { quiz: "Quiz", cards: "Flashcards", course: "Matière", challenge: "Défi", result: "Résultat", live: "Quiz en direct" };
const MAX_WINDOWS = 3;
const avatarColor = (text) => ["#B4532A", "#2F7D4F", "#5B6CB5", "#8A6D3B", "#9C4F8F", "#3E7F8C"][
  [...String(text)].reduce((n, c) => n + c.charCodeAt(0), 0) % 6];
const avatar = (name) => `<span class="msg-avatar" style="background:${avatarColor(name)}">${escapeHtml((name || "?").slice(0, 2).toUpperCase())}</span>`;
const msgTime = (at) => {
  const d = new Date(at);
  return new Date().toDateString() === d.toDateString() ? d.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })
    : d.toLocaleDateString("fr-FR", { day: "numeric", month: "short" });
};

// Fenêtres ouvertes, gardées d'une ouverture de Pirouette à l'autre : [{ id, min }]
function savedWindows() { try { return JSON.parse(localStorage.getItem("pirouette.chats") || "[]"); } catch { return []; } }
function saveWindows() {
  try { localStorage.setItem("pirouette.chats", JSON.stringify([...msg.wins.values()].map((w) => ({ id: w.id, min: w.min })))); } catch {}
}

// Au lancement : la bulle n'apparaît que si les défis en ligne sont ouverts dans cette version
async function startDock() {
  const me = await api("/api/online").catch(() => ({}));
  $("#chat-dock").hidden = !me.configured;
  if (!me.configured) return;
  msg.me = me.profile;
  msg.ready = Boolean(me.connected && me.profile);
  if (!msg.ready) return;
  await loadRooms();
  msg.unreadSeen = msg.rooms.reduce((n, r) => n + r.unread, 0);  // déjà là au lancement : la pastille suffit
  refreshSocialBadge();
  for (const w of savedWindows()) if (msg.rooms.some((r) => r.id === w.id)) openChat(w.id, { min: w.min, focus: false });
}
setTimeout(startDock, 1200);

// ---------- La bulle et son panneau : conversations / amis ----------
$("#chat-bubble").addEventListener("click", () => togglePanel());
// Survol de la bulle : un aperçu des messages non lus, sans rien ouvrir ; un clic sur l'un ouvre sa conversation
const ago = (iso) => {
  const min = Math.round((Date.now() - new Date(iso)) / 60000);
  return min < 1 ? "maintenant" : min < 60 ? `il y a ${min} min` : min < 1440 ? `il y a ${Math.round(min / 60)} h` : formatDate(iso);
};
function showPeek() {
  clearTimeout(showPeek.hide);
  if (!$("#chat-panel").hidden) return;
  const open = new Set([...msg.wins.values()].filter((w) => !w.min).map((w) => w.id));
  const unread = (msg.rooms || []).filter((r) => r.unread && r.last && !open.has(r.id)).slice(0, 3);
  $("#chat-peek").hidden = !unread.length;
  $("#chat-peek").innerHTML = unread.map((r) => `<button type="button" class="peek-note" data-peek="${r.id}">${avatar(r.name)}
    <span class="peek-text"><b>${escapeHtml(r.kind === "group" && !r.last.mine ? `${r.name} · ${r.last.pseudo}` : r.name)}</b>
      <span class="peek-when">${r.last.at ? ago(r.last.at) : ""}</span><small>${escapeHtml(r.last.text)}</small></span></button>`).join("");
}
function hidePeek() { showPeek.hide = setTimeout(() => { $("#chat-peek").hidden = true; }, 250); }
$("#chat-bubble").addEventListener("mouseenter", showPeek);
$("#chat-bubble").addEventListener("mouseleave", hidePeek);
$("#chat-peek").addEventListener("mouseenter", () => clearTimeout(showPeek.hide));
$("#chat-peek").addEventListener("mouseleave", hidePeek);
$("#chat-peek").addEventListener("click", (e) => {
  const id = e.target.closest("[data-peek]")?.dataset.peek;
  if (!id) return;
  $("#chat-peek").hidden = true;
  openChat(id);
});
async function togglePanel(open = $("#chat-panel").hidden) {
  $("#chat-panel").hidden = !open;
  if (!open) return;
  const me = await api("/api/online").catch(() => ({}));
  msg.me = me.profile;
  msg.ready = Boolean(me.connected && me.profile);
  $("#chat-panel-off").hidden = msg.ready;
  $("#chat-panel-on").hidden = !msg.ready;
  if (msg.ready) { await loadRooms(); if (panelTab() === "amis") renderFriends(); }
}
const panelTab = () => document.querySelector("[data-panel-tab].active")?.dataset.panelTab || "convs";
document.querySelectorAll("[data-panel-tab]").forEach((b) => b.addEventListener("click", () => {
  document.querySelectorAll("[data-panel-tab]").forEach((x) => x.classList.toggle("active", x === b));
  $("#chat-convs").hidden = b.dataset.panelTab !== "convs";
  $("#chat-friends").hidden = b.dataset.panelTab !== "amis";
  if (b.dataset.panelTab === "amis") { $("#chat-friends").append($("#online-friends-card")); renderFriends(); }
}));
$("#chat-panel-close").addEventListener("click", () => togglePanel(false));
// Un clic ailleurs (hors de la bulle, de son panneau et des fenêtres qu'elle ouvre) referme le panneau
document.addEventListener("pointerdown", (e) => {
  if ($("#chat-panel").hidden || e.target.closest("#chat-dock, dialog, .modal, #msg-toast")) return;
  togglePanel(false);
});
$("#chat-panel-login").addEventListener("click", () => { togglePanel(false); location.hash = "#/defis"; });
// La carte « Amis » de la page Défis vit maintenant dans le panneau
$("#chat-friends").append($("#online-friends-card"));

async function loadRooms() {
  try {
    msg.rooms = await api("/api/online/rooms");
  } catch (err) {
    return setStatus("#chat-panel-status", err.message, false);
  }
  const openIds = new Set([...msg.wins.values()].filter((w) => !w.min).map((w) => w.id));
  setUnread(msg.rooms.reduce((n, r) => n + (openIds.has(r.id) ? 0 : r.unread), 0));
  $("#chat-rooms").innerHTML = msg.rooms.length ? msg.rooms.map((r) => `
    <li><button class="msg-room-item" type="button" data-open-chat="${r.id}">
      ${avatar(r.name)}
      <span class="msg-room-text"><b>${escapeHtml(r.name)}${r.kind === "group" ? ` <small class="muted">· ${r.members.length}</small>` : ""}</b>
        <small class="muted">${r.last ? `${r.kind === "group" && !r.last.mine ? `${escapeHtml(r.last.pseudo)} : ` : r.last.mine ? "Toi : " : ""}${escapeHtml(r.last.text)}` : "Pas encore de message"}</small></span>
      ${r.unread && !openIds.has(r.id) ? `<span class="badge">${r.unread}</span>` : ""}
    </button></li>`).join("")
    : `<li class="muted small-text msg-none">Pas encore de conversation : « + Nouvelle » pour écrire à un ami ou créer un groupe.</li>`;
  for (const w of msg.wins.values()) {  // le nom d'un groupe, ses membres ou son épinglé ont pu changer
    const room = msg.rooms.find((r) => r.id === w.id);
    if (room) { w.room = room; renderWinHead(w); }
  }
}
$("#chat-rooms").addEventListener("click", (e) => {
  const id = e.target.closest("[data-open-chat]")?.dataset.openChat;
  if (id) { openChat(id); togglePanel(false); }
});
$("#chat-new").addEventListener("click", () => openRoomDialog());

function setUnread(unread) {
  $("#chat-badge").hidden = !unread;
  $("#chat-badge").textContent = unread > 99 ? "99+" : String(unread);
}
// Un message arrive dans une conversation qui n'est pas ouverte : la pastille, et un petit mot cliquable
async function checkUnread() {
  if (!msg.ready) return;
  await loadRooms();
  const openIds = new Set([...msg.wins.values()].filter((w) => !w.min).map((w) => w.id));
  const unread = msg.rooms.reduce((n, r) => n + (openIds.has(r.id) ? 0 : r.unread), 0);
  if (msg.unreadSeen !== null && unread > msg.unreadSeen) {
    const room = msg.rooms.find((r) => r.unread && !openIds.has(r.id));
    if (room?.last) {
      notifyMessage(room);
      systemNotify(room.kind === "group" ? `${room.last.pseudo} · ${room.name}` : room.name, room.last.text);
    }
  }
  msg.unreadSeen = unread;
}
function notifyMessage(room) {
  const box = $("#msg-toast");
  box.innerHTML = `${icon("msg")} <b>${escapeHtml(room.kind === "group" ? `${room.last.pseudo} · ${room.name}` : room.name)}</b> : ${escapeHtml(room.last.text)}`;
  box.dataset.room = room.id;
  box.hidden = false;
  clearTimeout(msg.toastTimer);
  msg.toastTimer = setTimeout(() => { box.hidden = true; }, 8000);
}
$("#msg-toast").addEventListener("click", () => { $("#msg-toast").hidden = true; openChat($("#msg-toast").dataset.room); });

// Une seule horloge : les fenêtres ouvertes toutes les 4 s (tout relu toutes les 20 s : modifications, suppressions),
// les conversations et la pastille toutes les 12 s
setInterval(async () => {
  if (!msg.ready) return;
  msg.tick += 1;
  for (const w of msg.wins.values()) {
    if (!w.min) await (msg.tick % 5 === 0 ? reloadWin(w) : pullWin(w)).catch(() => {});
  }
  if (msg.tick % 3 === 0) await checkUnread().catch(() => {});
  if (msg.tick % 9 === 0) await refreshSocialBadge().catch(() => {});
}, 4000);

// ---------- Les fenêtres de discussion ----------
function openChat(roomId, { min = false, focus = true } = {}) {
  const room = msg.rooms.find((r) => r.id === roomId);
  if (!room) return;
  let w = msg.wins.get(roomId);
  if (!w) {
    // Trop de fenêtres : la plus ancienne se ferme
    if (msg.wins.size >= MAX_WINDOWS) closeChat([...msg.wins.keys()][0]);
    const el = document.createElement("section");
    el.className = "chat-win";
    el.dataset.room = roomId;
    el.innerHTML = `
      <header class="chat-head">
        <button class="chat-title" type="button" data-win="toggle"><span class="chat-av"></span><span class="chat-name"></span></button>
        <button class="icon" type="button" data-win="group" title="Groupe" aria-label="Menu du groupe" hidden>⋯</button>
        <button class="icon" type="button" data-win="toggle" title="Réduire" aria-label="Réduire">–</button>
        <button class="icon" type="button" data-win="close" title="Fermer" aria-label="Fermer">×</button>
        <div class="plus-menu more-menu chat-group-pop" role="menu" hidden>
          <button type="button" role="menuitem" data-room-action="add"><strong>Ajouter des amis</strong></button>
          <button type="button" role="menuitem" data-room-action="rename"><strong>Renommer le groupe</strong></button>
          <button type="button" role="menuitem" data-room-action="leave" class="danger"><strong>Quitter le groupe</strong></button>
        </div>
      </header>
      <div class="chat-body">
        <div class="msg-pinned" hidden></div>
        <div class="msg-takeall" hidden></div>
        <div class="msg-list"></div>
        <form class="msg-compose">
          <div class="msg-attach-wrap">
            <button class="msg-plus" type="button" data-win="attach" aria-label="Envoyer un quiz, des flashcards…">+</button>
            <div class="plus-menu msg-attach-pop" role="menu" hidden>
              <button type="button" role="menuitem" data-attach="quiz"><strong>${icon("note")} Envoyer un quiz</strong></button>
              <button type="button" role="menuitem" data-attach="cards"><strong>${icon("cards")} Envoyer des flashcards</strong></button>
              <button type="button" role="menuitem" data-attach="course"><strong>${icon("book")} Envoyer des matières</strong><small>une, plusieurs ou toutes, avec leurs quiz et flashcards</small></button>
              <button type="button" role="menuitem" data-attach="challenge"><strong>${icon("swords")} Lancer un défi</strong></button>
              <button type="button" role="menuitem" data-attach="live"><strong>${icon("timer")} Quiz en direct</strong><small>la même question pour tous, en même temps</small></button>
            </div>
          </div>
          <input type="text" maxlength="2000" placeholder="Écris un message…" autocomplete="off">
          <button class="primary small" type="submit">Envoyer</button>
        </form>
      </div>`;
    $("#chat-windows").prepend(el);
    w = { id: roomId, room, el, min, last: "", byId: {}, html: "" };
    msg.wins.set(roomId, w);
    renderWinHead(w);
    reloadWin(w).catch(() => {});
  }
  setMin(w, min);
  saveWindows();
  if (focus && !min) w.el.querySelector(".msg-compose input").focus();
}
function closeChat(roomId) {
  const w = msg.wins.get(roomId);
  if (!w) return;
  w.el.remove();
  msg.wins.delete(roomId);
  saveWindows();
}
function setMin(w, min) {
  w.min = min;
  w.el.classList.toggle("min", min);
  if (!min) { reloadWin(w).catch(() => {}); loadRooms(); }
  saveWindows();
}
function renderWinHead(w) {
  w.el.querySelector(".chat-av").innerHTML = avatar(w.room.name);
  w.el.querySelector(".chat-name").textContent = w.room.name;
  w.el.querySelector("[data-win=group]").hidden = w.room.kind !== "group";
  const unread = w.min && w.room.unread;
  w.el.classList.toggle("has-unread", Boolean(unread));
  renderPinned(w);
}

async function pullWin(w) {
  const { messages } = await api(`/api/online/rooms/${w.id}/messages${w.last ? `?after=${encodeURIComponent(w.last)}` : ""}`);
  if (!messages.length || !msg.wins.has(w.id)) return;
  const list = w.el.querySelector(".msg-list");
  const atBottom = list.scrollHeight - list.scrollTop - list.clientHeight < 80;
  w.last = messages[messages.length - 1].created_at;
  messages.forEach((m) => { w.byId[m.id] = m; });
  list.insertAdjacentHTML("beforeend", messages.map((m) => messageHtml(m, w)).join(""));
  w.html = list.innerHTML;
  if (atBottom || messages.some((m) => m.mine)) list.scrollTop = list.scrollHeight;
  renderPinned(w);
}
async function reloadWin(w) {
  const { messages } = await api(`/api/online/rooms/${w.id}/messages`);
  if (!msg.wins.has(w.id)) return;
  const list = w.el.querySelector(".msg-list");
  const html = messages.map((m) => messageHtml(m, w)).join("")
    || `<p class="muted small-text msg-none">Écris le premier message, ou envoie un quiz avec +.</p>`;
  w.byId = Object.fromEntries(messages.map((m) => [m.id, m]));
  w.last = messages.length ? messages[messages.length - 1].created_at : "";
  renderPinned(w);
  if (html === w.html) return;
  const first = !w.html;
  const atBottom = list.scrollHeight - list.scrollTop - list.clientHeight < 80;
  list.innerHTML = w.html = html;
  if (first || atBottom) list.scrollTop = list.scrollHeight;
}

function messageHtml(m, w) {
  const group = w.room.kind === "group";
  const who = group && !m.mine ? `<p class="msg-who">${escapeHtml(m.pseudo)}</p>` : "";
  const tools = m.mine ? ` <span class="msg-tools">${m.kind === "text" ? `<button class="link-button" type="button" data-msg-edit="${m.id}">Modifier</button> · ` : ""}`
    + `<button class="link-button" type="button" data-msg-delete="${m.id}">Supprimer</button></span>` : "";
  const at = `<small class="msg-at">${msgTime(m.created_at)}${m.edited_at ? " · modifié" : ""}${tools}</small>`;
  const line = (inner) => `<div class="msg-line ${m.mine ? "me" : "them"}">${who}${inner}${at}</div>`;
  if (m.kind === "text") return line(`<div class="msg-bubble">${escapeHtml(m.body || "")}</div>`);
  const meta = m.meta || {};
  if (m.kind === "result") {
    const time = meta.seconds != null ? ` · ${Math.floor(meta.seconds / 60)} min ${String(meta.seconds % 60).padStart(2, "0")}` : "";
    return line(`<div class="msg-card result"><span class="msg-kind">Résultat</span>
      <b>${m.mine ? "Tu as" : `${escapeHtml(m.pseudo)} a`} fait « ${escapeHtml(m.title || "le quiz")} »</b>
      <span class="msg-score">${meta.score} / ${meta.total}${time}</span></div>`);
  }
  const details = m.kind === "quiz" ? `${plural(meta.count || 0, "question", "questions")}${meta.course ? ` · ${escapeHtml(meta.course)}` : ""}`
    : m.kind === "challenge" ? `${plural(meta.count || 0, "question", "questions")}${meta.time_limit ? ` · ${ICON_TIMER} ${Math.round(meta.time_limit / 60)} min` : ""}`
    : m.kind === "live" ? `${plural(meta.count || 0, "question", "questions")} · 20 secondes chacune`
      : [meta.quizzes ? plural(meta.quizzes, "quiz", "quiz") : "", meta.cards ? plural(meta.cards, "flashcard", "flashcards") : ""].filter(Boolean).join(" · ");
  const actions = [];
  if (m.kind === "quiz") actions.push(`<button class="primary small" type="button" data-msg-play="${m.id}">Faire le quiz</button>`);
  if (m.kind === "live") actions.push(`<button class="primary small" type="button" data-live-join="${meta.game_id}">${m.mine ? "Ouvrir la partie" : "Rejoindre"}</button>`);
  if (m.kind === "challenge") actions.push(`<button class="primary small" type="button" data-msg-challenge="${meta.challenge_id}">Faire le défi</button>`,
    `<a class="button ghost small" href="#/defis">Classement</a>`);
  if (["quiz", "cards", "course"].includes(m.kind) && !m.mine) actions.push(taken().has(m.id)
    ? `<button class="ghost small taken" type="button" data-msg-take="${m.id}" title="Déjà ajouté ; un clic pour l'ajouter encore (les différences te seront montrées)">${icon("check")} Ajouté</button>`
    : `<button class="${m.kind === "quiz" ? "ghost" : "primary"} small" type="button" data-msg-take="${m.id}">Ajouter à mes matières</button>`);
  if (group) actions.push(`<button class="icon msg-pin" type="button" data-msg-pin="${m.id}" title="Épingler en haut du groupe" aria-label="Épingler">${icon("pin")}</button>`);
  return line(`<div class="msg-card ${m.kind}"><span class="msg-kind">${MSG_KINDS[m.kind] || ""}</span><b>${escapeHtml(m.title || "")}</b>
    <small class="muted">${details}</small>${m.body ? `<p class="msg-note">« ${escapeHtml(m.body)} »</p>` : ""}
    <span class="msg-actions">${actions.join("")}</span></div>`);
}

// « Tout ajouter » : en haut d'une conversation où l'on m'a envoyé au moins deux cours pas encore ajoutés
function renderTakeAll(w) {
  const box = w.el.querySelector(".msg-takeall");
  const waiting = Object.values(w.byId || {}).filter((m) => !m.mine && ["cards", "course", "quiz"].includes(m.kind) && !taken().has(m.id));
  box.hidden = waiting.length < 2;
  if (box.hidden) return;
  box.innerHTML = `${icon("book")} <span><b>${plural(waiting.length, "partage reçu", "partages reçus")}</b> pas encore dans tes matières</span>
    <button class="primary small" type="button" data-take-all>Tout ajouter</button>`;
}

function renderPinned(w) {
  renderTakeAll(w);
  const box = w.el.querySelector(".msg-pinned");
  const pin = w.room.kind === "group" && w.room.pinned ? w.byId[w.room.pinned] : null;
  box.hidden = !pin;
  if (!pin) return;
  box.innerHTML = `${icon("pin")} <b>${escapeHtml(MSG_KINDS[pin.kind] || "Épinglé")} :</b> <span>${escapeHtml(pin.title || pin.body || "")}</span>
    ${pin.kind === "quiz" ? `<button class="ghost small" type="button" data-msg-play="${pin.id}">Faire le quiz</button>` : ""}
    ${["quiz", "cards", "course"].includes(pin.kind) && !pin.mine ? `<button class="ghost small" type="button" data-msg-take="${pin.id}">Ajouter</button>` : ""}
    <button class="icon" type="button" data-msg-unpin title="Désépingler" aria-label="Désépingler">✕</button>`;
}

// Écrire
$("#chat-windows").addEventListener("submit", async (e) => {
  e.preventDefault();
  const w = msg.wins.get(e.target.closest(".chat-win")?.dataset.room);
  const input = e.target.querySelector("input");
  const text = input.value.trim();
  if (!w || !text) return;
  input.value = "";
  try {
    await api(`/api/online/rooms/${w.id}/messages`, jsonBody("POST", { text }));
    await pullWin(w);
  } catch (err) {
    input.value = text;
    notify(err.message);
  }
});

// Tout ce qu'on clique dans une fenêtre : réduire, fermer, menus, et les actions des messages
$("#chat-windows").addEventListener("click", async (e) => {
  const win = e.target.closest(".chat-win");
  const w = win && msg.wins.get(win.dataset.room);
  if (!w) return;
  const control = e.target.closest("[data-win]")?.dataset.win;
  if (control === "toggle") return setMin(w, !w.min);
  if (control === "close") return closeChat(w.id);
  if (control === "group") { const pop = win.querySelector(".chat-group-pop"); pop.hidden = !pop.hidden; return; }
  if (control === "attach") { const pop = win.querySelector(".msg-attach-pop"); pop.hidden = !pop.hidden; return; }
  const kind = e.target.closest("[data-attach]")?.dataset.attach;
  if (kind) { win.querySelector(".msg-attach-pop").hidden = true; return openShare(w, kind); }
  const roomAction = e.target.closest("[data-room-action]")?.dataset.roomAction;
  if (roomAction) { win.querySelector(".chat-group-pop").hidden = true; return groupAction(w, roomAction); }
  const play = e.target.closest("[data-msg-play]")?.dataset.msgPlay;
  const challenge = e.target.closest("[data-msg-challenge]")?.dataset.msgChallenge;
  const take = e.target.closest("[data-msg-take]")?.dataset.msgTake;
  const pin = e.target.closest("[data-msg-pin]")?.dataset.msgPin;
  const edit = e.target.closest("[data-msg-edit]")?.dataset.msgEdit;
  const del = e.target.closest("[data-msg-delete]")?.dataset.msgDelete;
  try {
    if (play) {
      const m = await api(`/api/online/messages/${play}`);
      const questions = (m.payload?.questions || []).map((q) => ({ ...q }));
      if (!questions.length) return notify("Ce quiz est vide.");
      setMin(w, true);  // la fenêtre se range pendant le quiz
      const quiz = { id: null, shared: { room: w.id, title: m.title }, started: Date.now(), title: m.title || "Quiz reçu",
                     questions, course_name: m.payload?.course_name || "" };
      return startQuiz(quiz, shuffle(questions), { back: location.hash || "#/" });
    }
    if (challenge) { setMin(w, true); return await playChallenge(challenge, location.hash || "#/"); }
    const liveGame = e.target.closest("[data-live-join]")?.dataset.liveJoin;
    if (liveGame) { setMin(w, true); live.back = location.hash || "#/cours"; return go(`#/direct/${liveGame}`); }
    if (take) return openTake(w, take);
    if (e.target.closest("[data-take-all]")) return takeAll(w);
    if (pin) { await api(`/api/online/rooms/${w.id}`, jsonBody("PUT", { pinned: pin })); w.room.pinned = pin; return renderPinned(w); }
    if (e.target.closest("[data-msg-unpin]")) { await api(`/api/online/rooms/${w.id}`, jsonBody("PUT", { unpin: true })); w.room.pinned = null; return renderPinned(w); }
    if (edit) {
      const text = await askText("Modifier le message", w.byId[edit]?.body || "");
      if (!text) return;
      await api(`/api/online/messages/${edit}`, jsonBody("PUT", { text }));
      return reloadWin(w);
    }
    if (del) {
      if (!await askConfirm("Supprimer ce message ? Il disparaît aussi chez les autres.")) return;
      await api(`/api/online/messages/${del}`, { method: "DELETE" });
      await reloadWin(w);
      return loadRooms();
    }
  } catch (err) {
    notify(err.message);
  }
});
document.addEventListener("click", (e) => {
  document.querySelectorAll(".chat-win .msg-attach-pop, .chat-win .chat-group-pop").forEach((pop) => {
    if (!pop.parentElement.contains(e.target)) pop.hidden = true;
  });
});

async function groupAction(w, action) {
  try {
    if (action === "rename") {
      const name = await askText("Nom du groupe", w.room.name);
      if (!name) return;
      await api(`/api/online/rooms/${w.id}`, jsonBody("PUT", { name }));
      w.room.name = name;
      renderWinHead(w);
      return loadRooms();
    }
    if (action === "leave") {
      if (!await askConfirm(`Quitter le groupe « ${w.room.name} » ? Tu ne verras plus ses messages.`)) return;
      await api(`/api/online/rooms/${w.id}`, { method: "DELETE" });
      closeChat(w.id);
      return loadRooms();
    }
    if (action === "add") return openRoomDialog(w.room);
  } catch (err) {
    notify(err.message);
  }
}

// Nouvelle conversation : un ami coché → conversation à deux ; plusieurs → groupe (avec un nom)
async function openRoomDialog(addTo = null, preselect = "") {
  let friends = [];
  try {
    friends = (await api("/api/online/friends")).friends;
  } catch (err) {
    return notify(err.message);
  }
  const inside = new Set((addTo?.members || []).map((m) => m.id));
  const choices = friends.filter((f) => !inside.has(f.id));
  msg.addTo = addTo;
  $("#room-dialog-title").textContent = addTo ? `Ajouter à « ${addTo.name} »` : "Nouvelle conversation";
  $("#room-dialog-help").textContent = addTo ? "Coche les amis à ajouter au groupe."
    : "Coche un ami pour lui écrire, ou plusieurs pour créer un groupe de révision.";
  $("#room-friends").innerHTML = choices.length ? choices.map((f) => `
    <label class="pick-row room-friend"><input type="checkbox" value="${f.id}" ${f.id === preselect ? "checked" : ""}>${avatar(f.pseudo)}<b>${escapeHtml(f.pseudo)}</b></label>`).join("")
    : `<p class="muted">${friends.length ? "Tous tes amis sont déjà dans ce groupe." : "Pas encore d'amis : ajoute-les avec leur code ami (onglet « Amis » de la bulle des messages)."}</p>`;
  $("#room-name").value = "";
  $("#room-status").hidden = true;
  syncRoomDialog();
  $("#room-dialog").showModal();
}
function syncRoomDialog() {
  const n = $("#room-friends").querySelectorAll("input:checked").length;
  $("#room-name-field").hidden = Boolean(msg.addTo) || n < 2;
  $("#room-go").textContent = msg.addTo ? "Ajouter" : n > 1 ? "Créer le groupe" : "Écrire";
  $("#room-go").disabled = !n;
}
$("#room-friends").addEventListener("change", syncRoomDialog);
$("#room-cancel").addEventListener("click", () => $("#room-dialog").close());
$("#room-go").addEventListener("click", async () => {
  const ids = [...$("#room-friends").querySelectorAll("input:checked")].map((x) => x.value);
  if (!ids.length) return;
  try {
    if (msg.addTo) {
      await api(`/api/online/rooms/${msg.addTo.id}`, jsonBody("PUT", { add: ids }));
      $("#room-dialog").close();
      return loadRooms();
    }
    const name = $("#room-name").value.trim();
    if (ids.length > 1 && !name) return setStatus("#room-status", "Donne un nom au groupe.", false);
    const room = await api("/api/online/rooms", jsonBody("POST", ids.length > 1 ? { name, members: ids } : { friend_id: ids[0] }));
    $("#room-dialog").close();
    await loadRooms();
    togglePanel(false);
    openChat(room.id);
  } catch (err) {
    setStatus("#room-status", err.message, false);
  }
});
// « Écrire » à côté d'un ami (onglet Amis) : sa conversation s'ouvre
document.addEventListener("click", async (e) => {
  const id = e.target.closest("[data-chat-friend]")?.dataset.chatFriend;
  if (!id) return;
  try {
    const room = await api("/api/online/rooms", jsonBody("POST", { friend_id: id }));
    await loadRooms();
    togglePanel(false);
    openChat(room.id);
  } catch (err) {
    notify(err.message);
  }
});

// Envoyer un quiz, des flashcards, un cours entier ou un défi (dans la fenêtre d'où l'on clique)
async function openShare(w, kind) {
  const [quizzes, courses] = await Promise.all([api("/api/quizzes").catch(() => []), api("/api/courses").catch(() => [])]);
  const names = Object.fromEntries(courses.map((c) => [c.id, c.name]));
  const quizOptions = quizzes.filter((q) => q.count).map((q) => `<option value="quiz:${q.id}">${escapeHtml(names[q.course_id] ? `${names[q.course_id]} · ${q.title}` : q.title)} (${q.count})</option>`).join("");
  const courseOptions = courses.map((c) => `<option value="course:${c.id}:">${escapeHtml(c.name)}${c.files.length > 1 ? ` (${c.files.length} fichiers)` : ""}</option>`
    + (kind === "cards" && c.files.length > 1 ? c.files.map((f) => `<option value="course:${c.id}:${f.id}">   ${escapeHtml(c.name)} · ${escapeHtml(fileLabel(f))}</option>`).join("") : "")).join("");
  msg.share = { w, kind };
  $("#share-title").textContent = { quiz: "Envoyer un quiz", cards: "Envoyer des flashcards", course: "Envoyer des matières",
    challenge: "Lancer un défi", live: "Lancer un quiz en direct" }[kind];
  $("#share-go").textContent = kind === "live" ? "Créer la partie" : "Envoyer";
  const asChallenge = kind === "challenge" || kind === "live";
  $("#share-source-label").textContent = kind === "quiz" ? "Quel quiz ?" : asChallenge ? "Sur quoi ?" : "Quelle matière ?";
  $("#share-source").innerHTML = kind === "quiz" ? quizOptions || `<option value="">Pas encore de quiz</option>`
    : asChallenge ? `<optgroup label="Toute une matière">${courses.map((c) => `<option value="course:${c.id}:">${escapeHtml(c.name)}</option>`).join("")}</optgroup><optgroup label="Un quiz">${quizOptions}</optgroup>`
      : courseOptions || `<option value="">Pas encore de matière</option>`;
  $("#share-challenge-opts").hidden = !asChallenge;
  // Des cours entiers : une liste à cocher, rangée par semestre, avec « Tout »
  const many = kind === "course";
  $("#share-one").hidden = many;
  $("#share-many").hidden = !many;
  if (many) {
    const folders = await api("/api/folders").catch(() => []);
    const groups = [...folders.filter((f) => !f.archived).map((f) => ({ name: f.name, list: courses.filter((c) => c.folder_id === f.id) })),
      { name: folders.length ? "Hors semestre" : "", list: courses.filter((c) => !folders.some((f) => !f.archived && f.id === c.folder_id)) }]
      .filter((g) => g.list.length);
    $("#share-list").innerHTML = groups.map((g) => `${g.name ? `<p class="share-group">${escapeHtml(g.name)}</p>` : ""}${g.list.map((c) => `
      <label class="pick-row share-pick" style="--c:${subjectColor(c.id)}"><input type="checkbox" value="${c.id}"><span class="subject-dot" aria-hidden="true"></span>
        <b>${escapeHtml(c.name)}</b><small class="muted">${[c.quiz_count ? plural(c.quiz_count, "quiz", "quiz") : "", c.card_count ? plural(c.card_count, "carte", "cartes") : ""].filter(Boolean).join(" · ") || "vide"}</small></label>`).join("")}`).join("")
      || `<p class="muted">Pas encore de matière.</p>`;
    $("#share-all").checked = false;
    syncShareMany();
  }
  $("#share-time").hidden = kind === "live";  // en direct : 20 secondes par question, pas de chrono global
  $("#share-text").value = "";
  $("#share-status").hidden = true;
  $("#share-dialog").showModal();
}
$("#share-cancel").addEventListener("click", () => $("#share-dialog").close());
function syncShareMany() {
  const boxes = [...$("#share-list").querySelectorAll("input")], n = boxes.filter((b) => b.checked).length;
  $("#share-all").checked = n && n === boxes.length;
  $("#share-all").indeterminate = n > 0 && n < boxes.length;
  if (msg.share?.kind === "course") $("#share-go").textContent = n > 1 ? `Envoyer ${n} matières` : "Envoyer";
}
$("#share-list").addEventListener("change", syncShareMany);
$("#share-all").addEventListener("change", (e) => {
  $("#share-list").querySelectorAll("input").forEach((b) => { b.checked = e.target.checked; });
  syncShareMany();
});
// Plusieurs matières : un message par matière (chacun s'ajoute à part, ou tous d'un coup avec « Tout ajouter »)
async function shareCourses(w) {
  const ids = [...$("#share-list").querySelectorAll("input:checked")].map((b) => b.value);
  if (!ids.length) return setStatus("#share-status", "Coche au moins une matière.", false);
  const text = $("#share-text").value.trim();
  let sent = 0;
  const empty = [];
  for (const [i, id] of ids.entries()) {
    setStatus("#share-status", `Envoi… ${i + 1} / ${ids.length}`, true);
    try {
      await api(`/api/online/rooms/${w.id}/messages`, jsonBody("POST", { kind: "course", course_id: id, text: i ? "" : text }));
      sent += 1;
    } catch {
      empty.push($("#share-list").querySelector(`input[value="${id}"]`)?.closest("label")?.querySelector("b")?.textContent || "une matière");
    }
  }
  await pullWin(w);
  if (!empty.length) return $("#share-dialog").close();
  setStatus("#share-status", `${plural(sent, "matière envoyée", "matières envoyées")}. Pas envoyé${empty.length > 1 ? "s" : ""} (rien dedans encore) : ${empty.join(", ")}.`, !sent);
}
$("#share-go").addEventListener("click", async () => {
  const [type, id, file = ""] = $("#share-source").value.split(":");
  const { w, kind } = msg.share || {};
  if (kind === "course" && w) {
    $("#share-go").disabled = true;
    try { await shareCourses(w); } finally { $("#share-go").disabled = false; }
    return;
  }
  if (!id || !w) return;
  const body = { kind, text: $("#share-text").value.trim(), ...(type === "quiz" ? { quiz_id: id } : { course_id: id, file_id: file }) };
  if (kind === "challenge") Object.assign(body, { size: Number($("#share-size").value), time_limit: Number($("#share-time").value) || null });
  if (kind === "live") body.size = Number($("#share-size").value);
  $("#share-go").disabled = true;
  try {
    const sent = await api(`/api/online/rooms/${w.id}/messages`, jsonBody("POST", body));
    $("#share-dialog").close();
    await pullWin(w);
    if (kind === "live" && sent.meta?.game_id) { setMin(w, true); live.back = location.hash || "#/cours"; go(`#/direct/${sent.meta.game_id}`); }
  } catch (err) {
    setStatus("#share-status", err.message, false);
  } finally {
    $("#share-go").disabled = false;
  }
});

// Ajouter à mes cours ce qu'on m'a envoyé : dans un de mes cours, ou un nouveau
async function openTake(w, messageId) {
  const m = w.byId[messageId];
  const courses = await api("/api/courses").catch(() => []);
  const guess = (m?.meta?.course || m?.title || "").toLowerCase();
  const best = courses.find((c) => guess && (c.name.toLowerCase() === guess || guess.includes(c.name.toLowerCase())));
  msg.taking = m;
  msg.takingWin = w;
  $("#take-title").textContent = `Ajouter « ${m?.title || "ce partage"} » à mes matières`;
  $("#take-course").innerHTML = `<option value="">Une nouvelle matière « ${escapeHtml(m?.meta?.course || m?.title || "Matière reçue")} »</option>`
    + courses.map((c) => `<option value="${c.id}" ${best?.id === c.id ? "selected" : ""}>${escapeHtml(c.name)}</option>`).join("");
  $("#take-status").hidden = true;
  $("#take-dialog").showModal();
}
$("#take-cancel").addEventListener("click", () => $("#take-dialog").close());
$("#take-go").addEventListener("click", async () => {
  const m = msg.taking, course = $("#take-course").value;
  $("#take-dialog").close();
  await takeMessages(msg.takingWin, [{ m, course_id: course, new_course: course ? "" : m?.meta?.course || m?.title || "Matière reçue" }]);
});

// Ce qu'on a déjà ajouté (sur cet ordinateur) : « Ajouté ✓ » et pas de « Tout ajouter » pour ça
function taken() {
  try { return new Set(JSON.parse(localStorage.getItem("pirouette.taken") || "[]")); } catch { return new Set(); }
}
function markTaken(ids) {
  const all = taken();
  ids.forEach((id) => all.add(id));
  try { localStorage.setItem("pirouette.taken", JSON.stringify([...all].slice(-2000))); } catch {}
}
// Tous les partages pas encore ajoutés : chacun dans la matière du même nom, sinon une nouvelle
async function takeAll(w) {
  const courses = await api("/api/courses").catch(() => []);
  const byName = new Map(courses.map((c) => [c.name.trim().toLowerCase(), c.id]));
  const items = Object.values(w.byId).filter((m) => !m.mine && ["cards", "course", "quiz"].includes(m.kind) && !taken().has(m.id))
    .map((m) => {
      const name = (m.meta?.course || m.title || "Matière reçue").trim();
      const id = byName.get(name.toLowerCase());
      if (!id) byName.set(name.toLowerCase(), null);  // plusieurs partages du même cours : une seule nouvelle matière
      return { m, course_id: id || "", new_course: id ? "" : name };
    });
  await takeMessages(w, items);
}
// Ajouter : d'abord comparer avec ce que j'ai ; s'il y a des différences, je choisis (ou je signale) avant d'ajouter
async function takeMessages(w, items) {
  if (!items.length) return;
  const created = new Map();  // nouvelle matière déjà créée pour ce nom (plusieurs partages du même cours)
  const diffs = [];
  try {
    for (const item of items) {
      if (!item.course_id) continue;  // nouvelle matière : rien à comparer
      const d = await api(`/api/online/messages/${item.m.id}/compare`, jsonBody("POST", { course_id: item.course_id }));
      d.conflicts.forEach((c) => diffs.push({ ...c, item }));
    }
  } catch (err) {
    return notify(err.message);
  }
  const choices = diffs.length ? await chooseDiffs(w, diffs) : new Map();
  if (!choices) return;  // annulé
  const totals = { questions: 0, cards: 0, replaced: 0 }, names = new Set();
  try {
    for (const item of items) {
      const target = item.course_id || created.get(item.new_course);
      const body = target ? { course_id: target } : { new_course: item.new_course };
      body.choices = Object.fromEntries(diffs.filter((d) => d.item === item).map((d) => [d.ref, choices.get(d) || "mine"]));
      const done = await api(`/api/online/messages/${item.m.id}/import`, jsonBody("POST", body));
      if (!target) created.set(item.new_course, done.course_id);
      totals.questions += done.questions; totals.cards += done.cards; totals.replaced += done.replaced || 0;
      names.add(done.course_name);
      markTaken([item.m.id]);
    }
  } catch (err) {
    notify(err.message);
  }
  if (w) reloadWin(w).then(() => renderTakeAll(w)).catch(() => {});
  const parts = [totals.questions ? plural(totals.questions, "question", "questions") : "", totals.cards ? plural(totals.cards, "flashcard", "flashcards") : "",
    totals.replaced ? `${plural(totals.replaced, "réponse remplacée", "réponses remplacées")}` : ""].filter(Boolean);
  const where = names.size > 1 ? plural(names.size, "matière", "matières") : `« ${[...names][0] || ""} »`;
  notify(parts.length ? `Ajouté dans ${where} : ${parts.join(", ")}.` : `Rien de nouveau : tout était déjà dans ${where}.`);
  if (location.hash === "#/cours") loadCourses().catch(() => {});  // la liste des matières montre les nouvelles
}
// Les différences : pour chacune, garder le mien, prendre le sien, ou les deux ; ou signaler (un message à l'envoyeur)
function chooseDiffs(w, diffs) {
  const dialog = $("#diff-dialog");
  $("#diff-intro").textContent = `${plural(diffs.length, "question ou carte existe", "questions ou cartes existent")} déjà chez toi avec une autre réponse. `
    + "Choisis ce que tu gardes ; s'il y a une erreur, signale-la, le message part dans la conversation.";
  const ask = (d) => `${d.kind === "card" ? "Carte" : "Question"} « ${d.front} » : j'ai « ${d.mine} », toi « ${d.theirs} ». Laquelle est juste ?`;
  $("#diff-list").innerHTML = diffs.map((d, i) => `<div class="diff-row" data-diff="${i}">
      <p class="diff-front"><span class="msg-kind">${d.kind === "card" ? "Carte" : "Question"}</span> ${escapeHtml(d.front)}</p>
      <div class="diff-sides">
        <label class="diff-side"><input type="radio" name="diff-${i}" value="mine" checked><span><small>Chez toi</small>${escapeHtml(d.mine || "—")}</span></label>
        <label class="diff-side"><input type="radio" name="diff-${i}" value="theirs"><span><small>Reçu${d.item.m.pseudo ? ` de ${escapeHtml(d.item.m.pseudo)}` : ""}</small>${escapeHtml(d.theirs || "—")}</span></label>
      </div>
      <div class="diff-more"><label><input type="checkbox" data-both="${i}"> Garder les deux</label>
        ${w ? `<button class="link-button" type="button" data-report="${i}">${icon("alert")} Signaler un problème</button>` : ""}</div>
    </div>`).join("");
  $("#diff-status").hidden = true;
  dialog.showModal();
  return new Promise((resolve) => {
    const onClick = async (e) => {
      const report = e.target.closest("[data-report]");
      if (!report) return;
      const d = diffs[Number(report.dataset.report)];
      try {
        await api(`/api/online/rooms/${w.id}/messages`, jsonBody("POST", { text: ask(d) }));
        report.outerHTML = `<span class="diff-reported">${icon("check")} Signalé dans la conversation</span>`;
        pullWin(w).catch(() => {});
      } catch (err) {
        setStatus("#diff-status", err.message, false);
      }
    };
    let done = false;
    const finish = (ok) => {
      if (done) return;
      done = true;
      $("#diff-list").removeEventListener("click", onClick);
      $("#diff-go").onclick = $("#diff-cancel").onclick = null;
      const picked = ok ? new Map(diffs.map((d, i) => [d, $(`#diff-list [data-both="${i}"]`).checked ? "both"
        : $(`#diff-list input[name="diff-${i}"]:checked`).value])) : null;
      if (dialog.open) dialog.close();
      resolve(picked);
    };
    $("#diff-list").addEventListener("click", onClick);
    $("#diff-go").onclick = () => finish(true);
    $("#diff-cancel").onclick = () => finish(false);
    dialog.addEventListener("close", () => finish(false), { once: true });  // la croix, Échap : comme Annuler
  });
}

// ---------- Clair ou sombre : automatique (comme l'ordinateur), ou choisi ----------
function applyTheme(theme) {
  if (theme === "light" || theme === "dark") document.documentElement.dataset.theme = theme;
  else delete document.documentElement.dataset.theme;
}
function renderThemeChoice(theme) {
  document.querySelectorAll("[data-theme-choice]").forEach((b) => {
    b.classList.toggle("active", b.dataset.themeChoice === theme);
    b.setAttribute("aria-checked", String(b.dataset.themeChoice === theme));
  });
}
// Pendant une séance ou un quiz : un petit interrupteur soleil / lune, pour passer en mode jour ou en mode nuit
// (la séance seulement : le reste de l'app garde son apparence)
const SUN_MOON = '<span class="dn-knob"><svg class="dn-sun" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>'
  + '<svg class="dn-moon" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z"/></svg></span>';
function setFocusLight(light) {
  document.body.classList.toggle("day", light);
  document.querySelectorAll(".day-night").forEach((b) => {
    b.setAttribute("aria-checked", String(!light));
    b.title = light ? "Passer en mode nuit" : "Passer en mode jour";
  });
}
document.querySelectorAll("#view-cards .quiz-head, #view-quiz .quiz-head").forEach((head) => {
  const pills = head.querySelector(".quiz-head-pills") || head.querySelector(".pill");
  const button = Object.assign(document.createElement("button"), { type: "button", className: "day-night", innerHTML: SUN_MOON });
  button.setAttribute("role", "switch");
  button.setAttribute("aria-label", "Mode nuit");
  pills.before(button);
  button.addEventListener("click", () => setFocusLight(!document.body.classList.contains("day")));
});
// Jour ou nuit par défaut pendant les quiz : choisi, ou automatique (comme l'ordinateur)
state.focusTheme = "dark";
const systemLight = matchMedia("(prefers-color-scheme: light)");
function applyFocusTheme() {
  setFocusLight(state.focusTheme === "auto" ? matchMedia("(prefers-color-scheme: light)").matches : state.focusTheme === "light");
}
systemLight.addEventListener("change", () => { if (state.focusTheme === "auto") applyFocusTheme(); });
function renderFocusChoice() {
  document.querySelectorAll("[data-focus-choice]").forEach((b) => {
    b.classList.toggle("active", b.dataset.focusChoice === state.focusTheme);
    b.setAttribute("aria-checked", String(b.dataset.focusChoice === state.focusTheme));
  });
}
document.querySelector(".focus-choice").addEventListener("click", async (e) => {
  const choice = e.target.closest("[data-focus-choice]")?.dataset.focusChoice;
  if (!choice) return;
  state.focusTheme = choice;
  renderFocusChoice();
  applyFocusTheme();
  await api("/api/settings", jsonBody("PUT", { focus_theme: choice })).catch(() => {});
});
applyFocusTheme();
document.querySelector(".theme-choice").addEventListener("click", async (e) => {
  const theme = e.target.closest("[data-theme-choice]")?.dataset.themeChoice;
  if (!theme) return;
  applyTheme(theme);  // tout de suite, sans attendre
  renderThemeChoice(theme);
  await api("/api/settings", jsonBody("PUT", { theme })).catch(() => {});
});

// Réponses (QCM, vrai / faux) : un halo de la couleur de l'app suit la souris, et au clic la couleur de la réponse
// (juste ou fausse) se propage depuis l'endroit cliqué.
document.addEventListener("pointermove", (e) => {
  const choice = e.target.closest?.(".choice");
  if (!choice) return;
  const box = choice.getBoundingClientRect();
  choice.style.setProperty("--hx", `${e.clientX - box.left}px`);
  choice.style.setProperty("--hy", `${e.clientY - box.top}px`);
});
document.addEventListener("pointerdown", (e) => {
  const choice = e.target.closest?.(".choice");
  if (!choice) return;
  const box = choice.getBoundingClientRect();
  choice.style.setProperty("--px", `${e.clientX - box.left}px`);
  choice.style.setProperty("--py", `${e.clientY - box.top}px`);
});

// ---------- Quiz en direct : la même question pour tous, 20 secondes, le plus rapide marque le plus ----------
// Chacun interroge la partie chaque seconde ; l'hôte la fait avancer (question → correction → question suivante).
const LIVE_SECONDS = 20, LIVE_REVEAL = 4500;
const live = { id: null, timer: null, data: null, shown: "", qStart: 0, hostAt: {}, sending: false, back: "#/cours" };
async function openLive(id) {
  stopLive();
  Object.assign(live, { id, data: null, shown: "", hostAt: {}, back: live.back || "#/cours" });
  await api(`/api/online/live/${id}/join`, { method: "POST" }).catch(() => {});
  setCrumbs();
  show("live");
  $("#live-intro").hidden = true;
  const settings = await api("/api/settings").catch(() => ({ live_intro: true }));
  $("#live-intro").hidden = Boolean(settings.live_intro);  // l'explication, une seule fois
  await pollLive();
  live.timer = setInterval(pollLive, 1000);
}
function stopLive() { clearInterval(live.timer); live.timer = null; }
$("#live-intro-ok").addEventListener("click", () => {
  $("#live-intro").hidden = true;
  api("/api/settings", jsonBody("PUT", { live_intro: true })).catch(() => {});
});
async function pollLive() {
  if (!live.id || $("#view-live").hidden) return;
  let data;
  try { data = await api(`/api/online/live/${live.id}`); } catch (err) { return setStatus("#live-status", err.message, false); }
  live.data = data;
  renderLive(data);
  if (data.game.me_host) hostLive(data);
}
// L'hôte : lance la question suivante quand tout le monde a répondu (ou au bout des 20 secondes), après la correction
async function hostLive(data) {
  const { game, players } = data;
  const key = `${game.state}:${game.current}`;
  live.hostAt[key] ??= Date.now();
  const since = Date.now() - live.hostAt[key];
  const advance = (state, current) => api(`/api/online/live/${live.id}/advance`, jsonBody("POST", { state, current })).then(pollLive).catch(() => {});
  if (game.state === "question" && (players.every((p) => p.answered) || since > (LIVE_SECONDS + 1.5) * 1000)) return advance("reveal", game.current);
  if (game.state === "reveal" && since > LIVE_REVEAL) {
    return game.current + 1 < game.count ? advance("question", game.current + 1) : advance("done", game.current);
  }
}
$("#live-start").addEventListener("click", () => api(`/api/online/live/${live.id}/advance`, jsonBody("POST", { state: "question", current: 0 })).then(pollLive));
$("#live-leave").addEventListener("click", () => go(live.back || "#/cours"));
const livePlayer = (p) => `<span class="live-player${p.answered ? " done" : ""}${p.me ? " me" : ""}" title="${escapeHtml(p.pseudo)}">${avatar(p.pseudo)}</span>`;
function renderLive(data) {
  const { game, question, players, mine } = data;
  $("#live-title").textContent = game.title;
  $("#live-count").textContent = game.state === "lobby" ? plural(game.count, "question", "questions")
    : game.state === "done" ? "Terminé" : `${game.current + 1} / ${game.count}`;
  $("#live-bar").style.width = `${game.state === "done" ? 100 : (100 * (game.current + (game.state === "lobby" ? 0 : 1))) / game.count}%`;
  $("#live-lobby").hidden = game.state !== "lobby";
  $("#live-play").hidden = !["question", "reveal"].includes(game.state);
  $("#live-board").hidden = !["reveal", "done"].includes(game.state);
  if (game.state === "lobby") {
    $("#live-players").innerHTML = players.map((p) => `<span class="live-chip">${avatar(p.pseudo)}${escapeHtml(p.me ? `${p.pseudo} (toi)` : p.pseudo)}</span>`).join("");
    $("#live-start").hidden = !game.me_host;
    $("#live-wait").hidden = game.me_host;
    $("#live-wait").textContent = `En attente que ${game.host_pseudo} lance la partie…`;
    return;
  }
  if (question && ["question", "reveal"].includes(game.state)) {
    const key = `${game.current}`;
    if (live.shown !== key) {  // nouvelle question : on la pose, chacun a ses 20 secondes depuis qu'il la voit
      live.shown = key;
      live.qStart = Date.now();
      $("#live-question").textContent = question.question;
      $("#live-choices").innerHTML = question.choices.map((c, i) => `<button type="button" class="choice live-choice" data-live-choice="${escapeHtml(c)}">
        <span class="live-letter">${"ABCDEFGH"[i]}</span><span>${escapeHtml(c)}</span></button>`).join("");
      $("#live-expl").hidden = true;
    }
    const left = Math.max(0, LIVE_SECONDS - (Date.now() - live.qStart) / 1000);
    const timer = $("#live-timer");
    timer.style.setProperty("--t", `${(100 * left) / LIVE_SECONDS}%`);
    timer.querySelector("b").textContent = game.state === "question" ? Math.ceil(left) : "";
    timer.style.visibility = game.state === "question" ? "visible" : "hidden";
    const locked = game.state !== "question" || Boolean(mine) || left <= 0;
    document.querySelectorAll("[data-live-choice]").forEach((b) => {
      const c = b.dataset.liveChoice;
      b.disabled = locked;
      b.classList.toggle("picked", mine?.choice === c && game.state === "question");
      if (game.state === "reveal") {
        b.classList.toggle("right", c === question.answer);
        b.classList.toggle("wrong", mine?.choice === c && c !== question.answer);
        b.classList.toggle("dim", c !== question.answer && mine?.choice !== c);
      }
    });
    $("#live-answered").innerHTML = players.map(livePlayer).join("")
      + `<small class="muted">${game.state === "question" ? `${players.filter((p) => p.answered).length} / ${players.length} ont répondu` : ""}</small>`;
    if (game.state === "reveal" && question.explanation) { $("#live-expl").hidden = false; $("#live-expl").textContent = question.explanation; }
  }
  if (["reveal", "done"].includes(game.state)) {
    $("#live-board-title").textContent = game.state === "done" ? "Classement final" : "Classement";
    $("#live-ranking").innerHTML = players.map((p, i) => `<li class="${p.me ? "me" : ""}"><span class="rk">${i + 1}</span>${avatar(p.pseudo)}
      <b>${escapeHtml(p.me ? "Toi" : p.pseudo)}</b>${p.gained && game.state === "reveal" ? `<small class="gain">+${p.gained}</small>` : ""}<span class="pts">${p.score}</span></li>`).join("");
    $("#live-leave").hidden = game.state !== "done";
  }
}
$("#live-choices").addEventListener("click", async (e) => {
  const b = e.target.closest("[data-live-choice]");
  const data = live.data;
  if (!b || b.disabled || !data || data.game.state !== "question" || data.mine || live.sending) return;
  live.sending = true;
  b.classList.add("picked");
  document.querySelectorAll("[data-live-choice]").forEach((x) => { x.disabled = true; });
  try {
    await api(`/api/online/live/${live.id}/answer`, jsonBody("POST", { q: data.game.current, choice: b.dataset.liveChoice, ms: Date.now() - live.qStart }));
  } catch (err) {
    setStatus("#live-status", err.message, false);
  } finally {
    live.sending = false;
    pollLive();
  }
});

// Matières : le petit « + » en bas, pour ajouter un cours ou un semestre
$("#add-fab-btn").addEventListener("click", () => {
  const open = !$("#add-fab").classList.contains("open");
  $("#add-fab").classList.toggle("open", open);
  $("#add-fab-btn").setAttribute("aria-expanded", String(open));
});
$("#add-fab").addEventListener("click", (e) => {
  const b = e.target.closest("[data-add]");
  if (!b) return;
  $("#add-fab").classList.remove("open");
  (b.dataset.add === "course" ? $("#new-course-btn") : $("#new-folder")).click();
});
$("#add-fab").addEventListener("mouseleave", () => $("#add-fab").classList.remove("open"));
