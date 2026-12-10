"""En ligne : compte, amis, défis, copie pour le téléphone, messages et quiz en direct.

Ces routes viennent de main.py (découpé par domaine). Ce qui reste dans main (le stockage, les fonctions
partagées) est lu par « m.… » au moment de l'appel."""

from __future__ import annotations

from datetime import datetime
from fastapi import HTTPException
from fastapi import Request
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import HTMLResponse
from html import escape as html_escape
from pathlib import Path
from pydantic import BaseModel
import asyncio
import os
import unicodedata
import uuid
from .. import online
from .. import reminder
from .. import sync

from fastapi import APIRouter

from .. import main as m

router = APIRouter()


async def _online_call(coro):
    try:
        return await coro
    except online.OnlineError as exc:
        raise HTTPException(400, str(exc)) from exc


class OnlineTextIn(BaseModel):
    text: str


class ChallengeIn(BaseModel):
    quiz_id: str = ""           # un de mes quiz…
    course_id: str = ""         # …ou tout un cours (les questions de tous ses quiz)
    size: int = online.CHALLENGE_SIZE
    time_limit: int | None = None  # chrono pour tout le défi, en secondes


class ChallengeScoreIn(BaseModel):
    score: int
    total: int
    seconds: int | None = None


@router.get("/api/online")
async def online_me() -> dict:
    return await _online_call(m._online().me())


@router.post("/api/online/start")
async def online_start(body: OnlineTextIn) -> dict:
    """Premier pas : un pseudo, et le compte (anonyme) est créé sur cet ordinateur."""
    return await _online_call(m._online().start(body.text))


@router.post("/api/online/logout")
async def online_logout() -> dict:
    m._online().logout()
    return {"connected": False, "configured": online.configured()}


# ---------- iPhone et iPad : la copie en ligne des quiz et des cartes (voir app/sync.py) ----------
_SYNC_LOCK = asyncio.Lock()


class SyncIn(BaseModel):
    on: bool


@router.get("/api/sync")
async def sync_status() -> dict:
    session = m._online()._session()
    size = await run_in_threadpool(sync.data_size, m.store)
    state = sync.Sync(m._online()).status()
    return {"configured": online.configured(), "connected": bool(session.get("user_id")), "on": bool(state.get("on")),
            "last": state.get("last"), "error": state.get("error") or "", "size": size, "web": sync.WEB_URL}


@router.post("/api/sync")
async def sync_switch(body: SyncIn) -> dict:
    sync.Sync(m._online())._save(on=body.on)
    if body.on:
        await sync_now()
    return await sync_status()


@router.post("/api/sync/now")
async def sync_now() -> dict:
    """Lancé par l'app au démarrage, toutes les quelques minutes et après une séance (si la synchro est activée)."""
    syncer = sync.Sync(m._online())
    if not syncer.status().get("on") or not online.configured():
        return {"skipped": True}
    if _SYNC_LOCK.locked():
        return {"skipped": True, "busy": True}
    async with _SYNC_LOCK:
        return await _online_call(syncer.run())


@router.post("/api/sync/pair")
async def sync_pair() -> dict:
    syncer = sync.Sync(m._online())
    result = await _online_call(syncer.pair())
    if not syncer.status().get("on"):
        syncer._save(on=True)
    await sync_now()
    return result


@router.get("/api/sync/devices")
async def sync_devices() -> list[dict]:
    return await _online_call(sync.Sync(m._online()).devices())


@router.delete("/api/sync/devices/{device}")
async def sync_forget_device(device: str) -> dict:
    await _online_call(sync.Sync(m._online()).remove_device(device))
    return {"ok": True}


@router.put("/api/online/pseudo")
async def online_pseudo(body: OnlineTextIn) -> dict:
    return await _online_call(m._online().set_pseudo(body.text))


@router.post("/api/online/google")
async def online_google(request: Request) -> dict:
    """Ouvre la page de connexion Google dans le navigateur ; Supabase renverra vers le retour ci-dessous."""
    callback = str(request.base_url).rstrip("/") + "/api/online/google/callback"
    url = await _online_call(m._online().google_url(callback))
    opened = False
    if os.getenv("PIROUETTE_DESKTOP") == "1":
        import webbrowser

        opened = webbrowser.open(url)
    return {"url": url, "opened": opened}


@router.get("/api/online/google/callback")
async def online_google_callback(code: str = "", error_description: str = "", error: str = "") -> HTMLResponse:
    """Retour de Google (dans le navigateur) : on termine la connexion et on invite à revenir dans Pirouette."""
    if code:
        try:
            me = await m._online().google_finish(code)
            title, text = "C'est bon !", ("Tu es connecté avec Google" + (f" ({me['email']})" if me.get("email") else "")
                                           + ". Tu peux fermer cet onglet et revenir dans Pirouette.")
        except online.OnlineError as exc:
            title, text = "Connexion impossible", str(exc)
        except Exception as exc:  # imprévu : on montre le détail (à envoyer pour qu'on corrige)
            title = "Connexion impossible"
            text = f"Erreur inattendue de Pirouette : {type(exc).__name__}: {exc}"
    else:
        title = "Connexion impossible"
        text = ("Google n'a pas autorisé la connexion" + (f" ({error_description or error})" if error_description or error else "")
                + ". Si tu n'es pas dans la liste des testeurs de l'app, demande à être ajouté.")
    page = f"""<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>Pirouette</title>
<meta name="viewport" content="width=device-width, initial-scale=1">
<style>body{{font-family:-apple-system,system-ui,sans-serif;background:#FAF8F3;color:#2b211c;display:grid;place-items:center;
min-height:100vh;margin:0}}main{{max-width:420px;padding:32px;text-align:center}}h1{{color:#B4532A}}</style></head>
<body><main><h1>{html_escape(title)}</h1><p>{html_escape(text)}</p></main></body></html>"""
    return HTMLResponse(page)


@router.get("/api/online/friends")
async def online_friends() -> dict:
    return await _online_call(m._online().friends())


@router.post("/api/online/friends")
async def online_add_friend(body: OnlineTextIn) -> dict:
    return await _online_call(m._online().add_friend(body.text))


@router.post("/api/online/friends/{friend_id}/accept")
async def online_accept(friend_id: str) -> dict:
    await _online_call(m._online().accept(friend_id))
    return {"ok": True}


@router.delete("/api/online/friends/{friend_id}")
async def online_remove_friend(friend_id: str) -> dict:
    await _online_call(m._online().remove_friend(friend_id))
    return {"ok": True}


@router.get("/api/online/challenges")
async def online_challenges() -> list[dict]:
    return await _online_call(m._online().challenges())


@router.post("/api/online/challenges")
async def online_new_challenge(body: ChallengeIn) -> dict:
    if body.course_id:
        course = m.store.get_course(body.course_id)
        questions = [q for summary in m.store.list_quizzes(body.course_id)
                     for q in m.store.get_quiz(summary["id"]).get("questions", [])]
        source = {"title": course["name"], "course_name": course["name"], "questions": questions}
    else:
        source = m.store.get_quiz(body.quiz_id)
    return await _online_call(m._online().create_challenge(source, body.size, body.time_limit))


@router.get("/api/online/challenges/{challenge_id}")
async def online_challenge(challenge_id: str) -> dict:
    return await _online_call(m._online().challenge(challenge_id))


@router.post("/api/online/challenges/{challenge_id}/score")
async def online_score(challenge_id: str, body: ChallengeScoreIn) -> dict:
    await _online_call(m._online().submit(challenge_id, body.score, body.total, body.seconds))
    return {"ok": True}


# ---------- Messages entre amis : conversations, groupes, quiz et flashcards envoyés ----------

class RoomIn(BaseModel):
    friend_id: str = ""            # conversation à deux…
    name: str = ""                 # …ou groupe : son nom et ses membres
    members: list[str] = []


class RoomEditIn(BaseModel):
    name: str | None = None
    pinned: str | None = None
    unpin: bool = False
    add: list[str] = []


class MessageIn(BaseModel):
    text: str = ""
    kind: str = "text"             # text, quiz, cards, course, challenge, result, live (quiz en direct)
    quiz_id: str = ""
    course_id: str = ""
    file_id: str = ""              # flashcards / cours : seulement ce fichier de la matière
    size: int = online.CHALLENGE_SIZE
    time_limit: int | None = None
    score: int = 0                 # résultat d'un quiz reçu
    total: int = 0
    seconds: int | None = None
    title: str = ""


class ImportIn(BaseModel):
    course_id: str = ""            # un de mes cours…
    new_course: str = ""           # …ou un nouveau cours, de ce nom
    # Les différences avec ce que j'ai déjà (voir /compare) : par repère (« c:… » carte, « q:… » question),
    # « mine » (garder le mien, par défaut), « theirs » (prendre le sien à la place) ou « both » (garder les deux)
    choices: dict[str, str] = {}


def _norm(text) -> str:
    """Pour comparer deux textes : sans majuscules, accents, ponctuation ni espaces en trop."""
    import unicodedata
    text = unicodedata.normalize("NFD", str(text or "").lower())
    text = "".join(ch for ch in text if unicodedata.category(ch) != "Mn")
    return " ".join("".join(ch if ch.isalnum() else " " for ch in text).split())


def _received(message: dict) -> tuple[list[dict], list[dict]]:
    """Les quiz et les cartes d'un message reçu."""
    payload = message.get("payload") or {}
    if message.get("kind") not in ("quiz", "cards", "course") or not payload:
        raise HTTPException(400, "Rien à ajouter dans ce message.")
    quizzes = [payload] if message["kind"] == "quiz" else payload.get("quizzes") or []
    return quizzes, payload.get("cards") or []


def _compare(course_id: str, quizzes: list[dict], cards: list[dict]) -> dict:
    """Ce qui est nouveau, déjà là à l'identique, ou déjà là mais différent (même question, autre réponse)."""
    mine_cards = {_norm(c.get("front")): c for c in (m.store.get_doc(course_id, "cards") or {}).get("cards", [])} if course_id else {}
    mine_questions = {}
    if course_id:
        for summary in m.store.list_quizzes(course_id):
            quiz = m.store.get_quiz(summary["id"])
            for index, q in enumerate(quiz.get("questions", [])):
                mine_questions.setdefault(_norm(q.get("question")), (quiz, index, q))
    result = {"new_cards": 0, "same_cards": 0, "new_questions": 0, "same_questions": 0, "conflicts": []}
    for i, card in enumerate(cards):
        mine = mine_cards.get(_norm(card.get("front")))
        if not _norm(card.get("front")):
            continue
        if not mine:
            result["new_cards"] += 1
        elif _norm(mine.get("back")) == _norm(card.get("back")):
            result["same_cards"] += 1
        else:
            result["conflicts"].append({"ref": f"c:{i}", "kind": "card", "front": mine.get("front"),
                                        "mine": mine.get("back", ""), "theirs": card.get("back", "")})
    for qi, quiz in enumerate(quizzes):
        for i, q in enumerate(quiz.get("questions") or []):
            key = _norm(q.get("question"))
            if not key:
                continue
            found = mine_questions.get(key)
            if not found:
                result["new_questions"] += 1
            elif _norm(found[2].get("answer")) == _norm(q.get("answer")):
                result["same_questions"] += 1
            else:
                result["conflicts"].append({"ref": f"q:{qi}:{i}", "kind": "question", "front": found[2].get("question"),
                                            "mine": found[2].get("answer", ""), "theirs": q.get("answer", ""),
                                            "quiz": found[0].get("title", "")})
    return result


_SHARED_QUESTION = ("type", "kind", "question", "choices", "answer", "explanation", "source", "key_terms")
_SHARED_CARD = ("front", "back", "source", "scope")


def _shared_quiz(quiz: dict) -> dict:
    return {"title": quiz.get("title") or "Quiz", "course_name": quiz.get("course_name") or "",
            "scope": quiz.get("scope") or [],
            "questions": [{k: q.get(k) for k in _SHARED_QUESTION if q.get(k) is not None} for q in quiz.get("questions", [])]}


def _shared_cards(course: dict, file_id: str = "") -> list[dict]:
    cards = (m.store.get_doc(course["id"], "cards") or {}).get("cards", [])
    if file_id:
        cards = [c for c in cards if m._file_of(course, c) == file_id]
    return [{k: c.get(k) for k in _SHARED_CARD if c.get(k)} for c in cards]


def _shared_label(course: dict, file_id: str) -> str:
    f = next((x for x in course["files"] if x["id"] == file_id), None) if file_id else None
    return (f.get("title") or Path(f["name"]).stem) if f else course["name"]


@router.get("/api/online/rooms")
async def online_rooms() -> list[dict]:
    return await _online_call(m._online().rooms())


@router.get("/api/online/unread")
async def online_unread() -> dict:
    if not online.configured():
        return {"unread": 0}
    return {"unread": await m._online().unread()}


@router.post("/api/online/rooms")
async def online_new_room(body: RoomIn) -> dict:
    if body.friend_id:
        return await _online_call(m._online().direct(body.friend_id))
    return await _online_call(m._online().group(body.name, body.members))


@router.put("/api/online/rooms/{room_id}")
async def online_edit_room(room_id: str, body: RoomEditIn) -> dict:
    client = m._online()
    await _online_call(client.update_room(room_id, body.name, body.pinned, body.unpin))
    if body.add:
        await _online_call(client.add_members(room_id, body.add))
    return {"ok": True}


@router.delete("/api/online/rooms/{room_id}")
async def online_leave_room(room_id: str) -> dict:
    await _online_call(m._online().leave(room_id))
    return {"ok": True}


@router.get("/api/online/rooms/{room_id}/messages")
async def online_messages(room_id: str, after: str = "") -> dict:
    return await _online_call(m._online().messages(room_id, after))


@router.post("/api/online/rooms/{room_id}/messages")
async def online_send(room_id: str, body: MessageIn) -> dict:
    """Un message : du texte, ou un de mes quiz, mes flashcards, tout un cours, un défi, un résultat."""
    client = m._online()
    if body.kind == "text":
        return await _online_call(client.send(room_id, body.text))
    if body.kind == "quiz":
        quiz = _shared_quiz(m.store.get_quiz(body.quiz_id))
        if not quiz["questions"]:
            raise HTTPException(400, "Ce quiz n'a pas de questions.")
        return await _online_call(client.send(room_id, body.text, "quiz", quiz["title"],
                                              {"count": len(quiz["questions"]), "course": quiz["course_name"]}, quiz))
    if body.kind in ("cards", "course"):
        course = m.store.get_course(body.course_id)
        label = _shared_label(course, body.file_id)
        cards = _shared_cards(course, body.file_id)
        quizzes = []
        if body.kind == "course":
            quizzes = [_shared_quiz(m.store.get_quiz(q["id"])) for q in m.store.list_quizzes(body.course_id)
                       if not body.file_id or m._file_of(course, q) == body.file_id]
        if not cards and not quizzes:
            raise HTTPException(400, "Rien à envoyer : ce cours n'a pas encore de flashcards ni de quiz.")
        meta = {"cards": len(cards), "quizzes": len(quizzes), "questions": sum(len(q["questions"]) for q in quizzes),
                "course": course["name"]}
        return await _online_call(client.send(room_id, body.text, body.kind, label, meta,
                                              {"course_name": label, "cards": cards, "quizzes": quizzes}))
    if body.kind == "challenge":
        if body.course_id:
            course = m.store.get_course(body.course_id)
            source = {"title": course["name"], "course_name": course["name"],
                      "questions": [q for summary in m.store.list_quizzes(body.course_id)
                                    for q in m.store.get_quiz(summary["id"]).get("questions", [])]}
        else:
            source = m.store.get_quiz(body.quiz_id)
        challenge = await _online_call(client.create_challenge(source, body.size, body.time_limit))
        meta = {"challenge_id": challenge.get("id"), "count": len(challenge.get("questions") or []),
                "time_limit": challenge.get("time_limit"), "course": source.get("course_name") or ""}
        return await _online_call(client.send(room_id, body.text, "challenge", challenge.get("title") or "Défi", meta))
    if body.kind == "live":
        if body.course_id:
            course = m.store.get_course(body.course_id)
            source = {"title": course["name"], "questions": [q for summary in m.store.list_quizzes(body.course_id)
                                                             for q in m.store.get_quiz(summary["id"]).get("questions", [])]}
        else:
            source = m.store.get_quiz(body.quiz_id)
        game = await _online_call(client.create_live(room_id, source, body.size))
        meta = {"game_id": game.get("id"), "count": len(game.get("questions") or [])}
        return await _online_call(client.send(room_id, body.text, "live", game.get("title") or "Quiz en direct", meta))
    if body.kind == "result":
        meta = {"score": body.score, "total": body.total, "seconds": body.seconds}
        return await _online_call(client.send(room_id, "", "result", body.title, meta))
    raise HTTPException(400, "Type de message inconnu.")


class LiveAnswerIn(BaseModel):
    q: int
    choice: str
    ms: int = 0


class LiveAdvanceIn(BaseModel):
    state: str
    current: int = 0


@router.get("/api/online/live/{game_id}")
async def online_live(game_id: str) -> dict:
    """Où en est un quiz en direct : la question, les joueurs, les points."""
    return await _online_call(m._online().live(game_id))


@router.post("/api/online/live/{game_id}/join")
async def online_live_join(game_id: str) -> dict:
    await _online_call(m._online().join_live(game_id))
    return {"ok": True}


@router.post("/api/online/live/{game_id}/answer")
async def online_live_answer(game_id: str, body: LiveAnswerIn) -> dict:
    return await _online_call(m._online().answer_live(game_id, body.q, body.choice, body.ms))


@router.post("/api/online/live/{game_id}/advance")
async def online_live_advance(game_id: str, body: LiveAdvanceIn) -> dict:
    await _online_call(m._online().advance_live(game_id, body.state, body.current))
    return {"ok": True}


@router.put("/api/online/messages/{message_id}")
async def online_edit_message(message_id: str, body: OnlineTextIn) -> dict:
    await _online_call(m._online().edit_message(message_id, body.text))
    return {"ok": True}


@router.delete("/api/online/messages/{message_id}")
async def online_delete_message(message_id: str) -> dict:
    await _online_call(m._online().delete_message(message_id))
    return {"ok": True}


@router.get("/api/online/messages/{message_id}")
async def online_message(message_id: str) -> dict:
    """Le contenu d'un quiz, de flashcards ou d'un cours reçus (pour faire le quiz ou l'ajouter à ses cours)."""
    return await _online_call(m._online().payload(message_id))


@router.post("/api/online/messages/{message_id}/compare")
async def online_compare(message_id: str, body: ImportIn) -> dict:
    """Avant d'ajouter : ce qui est nouveau, déjà là, ou différent de ce que j'ai (pour choisir, ou signaler)."""
    message = await _online_call(m._online().payload(message_id))
    quizzes, cards = _received(message)
    return _compare(body.course_id, quizzes, cards)


@router.post("/api/online/messages/{message_id}/import")
async def online_import(message_id: str, body: ImportIn) -> dict:
    """Ajoute à mes cours un quiz, des flashcards ou un cours reçus : seulement ce qui est nouveau ; pour ce qui
    diffère de ce que j'ai déjà, selon `choices` (garder le mien par défaut, prendre le sien, ou garder les deux)."""
    message = await _online_call(m._online().payload(message_id))
    payload = message.get("payload") or {}
    quizzes, cards = _received(message)
    if body.course_id:
        course = m.store.get_course(body.course_id)
    else:
        course = m.store.create_course(" ".join(body.new_course.split())[:120] or payload.get("course_name") or message.get("title") or "Cours reçu")
    choice = lambda ref: body.choices.get(ref, "mine")  # noqa: E731
    # Mes questions et mes cartes, pour ne rien ajouter deux fois et appliquer les choix
    mine_questions = {}
    for summary in m.store.list_quizzes(course["id"]):
        quiz = m.store.get_quiz(summary["id"])
        for index, q in enumerate(quiz.get("questions", [])):
            mine_questions.setdefault(_norm(q.get("question")), (quiz["id"], index))
    added_q = replaced = 0
    for qi, quiz in enumerate(quizzes):
        questions = []
        for i, q in enumerate(quiz.get("questions") or []):
            key = _norm(q.get("question"))
            if not key:
                continue
            found = mine_questions.get(key)
            if found and choice(f"q:{qi}:{i}") == "theirs":
                mine = m.store.get_quiz(found[0])
                old = mine["questions"][found[1]]
                if _norm(old.get("answer")) != _norm(q.get("answer")):
                    mine["questions"][found[1]] = {**old, **{k: q[k] for k in ("answer", "choices", "explanation") if k in q}}
                    m.store.save_quiz(mine)
                    replaced += 1
                continue
            if found and choice(f"q:{qi}:{i}") != "both":
                continue  # déjà là (à l'identique, ou je garde la mienne)
            mine_questions.setdefault(key, None)
            questions.append(q)
        if not questions:
            continue
        m.store.save_quiz({"course_id": course["id"], "course_name": course["name"], "course_version": course["version"],
                         "title": str(quiz.get("title") or "Quiz reçu")[:120], "custom_title": True,
                         "scope": quiz.get("scope") or [], "sources": [], "provider": "partage", "difficulty": "moyen",
                         "questions": questions})
        added_q += len(questions)
    added_c = 0
    if cards:
        deck = m.store.get_doc(course["id"], "cards") or {"course_id": course["id"], "course_name": course["name"], "cards": []}
        known = {_norm(c.get("front")): c for c in deck["cards"]}
        for i, card in enumerate(cards):
            front = str(card.get("front", "")).strip()
            key = _norm(front)
            if not key:
                continue
            mine = known.get(key)
            if mine is not None:
                how = choice(f"c:{i}")
                if how == "theirs" and _norm(mine.get("back")) != _norm(card.get("back")):
                    mine["back"] = str(card.get("back", ""))  # le suivi de révision de la carte est gardé
                    replaced += 1
                if how != "both":
                    continue
            known[key] = card
            deck["cards"].append({"id": uuid.uuid4().hex[:8], "front": front, "back": str(card.get("back", "")),
                                  "source": card.get("source", ""), "scope": card.get("scope") or [], "status": "new",
                                  "reviews": 0, "last_reviewed": None, "created_at": datetime.now().isoformat(timespec="seconds")})
            added_c += 1
        m.store.save_doc(course["id"], "cards", deck)
    return {"course_id": course["id"], "course_name": course["name"], "questions": added_q, "cards": added_c,
            "replaced": replaced}


class NotifyIn(BaseModel):
    title: str = "Pirouette"
    text: str


@router.post("/api/notify")
async def system_notify(body: NotifyIn) -> dict:
    """Une notification de l'ordinateur (un message, une invitation reçus quand Pirouette est en arrière-plan)."""
    if os.getenv("PIROUETTE_DESKTOP") != "1":
        return {"shown": False}  # dans un navigateur : la page s'en charge elle-même
    shown = await asyncio.to_thread(reminder.notify, body.text[:240], body.title[:80] or "Pirouette")
    return {"shown": shown}
