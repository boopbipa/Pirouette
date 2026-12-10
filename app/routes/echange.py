"""S'échanger quiz et flashcards (fichier texte) et paquets (.zip) d'un cours ou d'un semestre.

Ces routes viennent de main.py (découpé par domaine). Ce qui reste dans main (le stockage, les fonctions
partagées) est lu par « m.… » au moment de l'appel."""

from __future__ import annotations

from datetime import datetime
from fastapi import File
from fastapi import HTTPException
from fastapi import UploadFile
from fastapi.responses import Response
from pathlib import Path
from pydantic import BaseModel
import json
import os
import re
import urllib.parse
from .. import exchange
from ..revision import normalize_cards

from fastapi import APIRouter

from .. import main as m

router = APIRouter()


# ---------- S'échanger des quiz et des flashcards (fichier texte) ----------

def _safe_name(name: str) -> str:
    return re.sub(r"[\\/:*?\"<>|]+", "-", name).strip(" .-")[:80] or "Pirouette"


EXPORT_KINDS = {"quiz", "cards", "course", "folder"}


def _export(kind: str, item_id: str) -> tuple[str, str | bytes]:
    """(nom du fichier, contenu) d'un quiz (`quiz`), des flashcards d'un cours (`cards`), ou d'un paquet .zip avec
    tous les quiz et flashcards d'un cours (`course`) ou d'un semestre (`folder`)."""
    if kind in {"course", "folder"}:
        if kind == "course":
            owner = m.store.get_course(item_id)
            courses = [owner]
        else:
            owner = m.store.get_folder(item_id)
            courses = [c for c in m.store.list_courses() if c.get("folder_id") == item_id]
        pack = _pack_courses(courses)
        if not any(c["quizzes"] or c["cards"] for c in pack):
            raise HTTPException(400, "Rien à exporter : pas encore de quiz ni de flashcards.")
        return f"{_safe_name('Pirouette - ' + owner['name'])}.zip", exchange.build_pack(pack)
    if kind == "quiz":
        quiz = m.store.get_quiz(item_id)
        course = quiz.get("course_name") or ""
        return f"{_safe_name('Quiz - ' + (quiz.get('custom_title') or quiz['title']))}.txt", exchange.quiz_to_text(quiz, course)
    course = m.store.get_course(item_id)
    cards = (m.store.get_doc(item_id, "cards") or {}).get("cards", [])
    if not cards:
        raise HTTPException(400, "Ce cours n'a pas encore de flashcards.")
    return f"{_safe_name('Flashcards - ' + course['name'])}.txt", exchange.cards_to_text(cards, course["name"])


@router.get("/api/export/{kind}/{item_id}")
async def export_file(kind: str, item_id: str) -> Response:
    """Téléchargement (dans un navigateur)."""
    if kind not in EXPORT_KINDS:
        raise HTTPException(404, "Export inconnu.")
    name, content = _export(kind, item_id)
    media = "application/zip" if isinstance(content, bytes) else "text/plain; charset=utf-8"
    return Response(content, media_type=media,
                    headers={"Content-Disposition": f"attachment; filename*=UTF-8''{urllib.parse.quote(name)}"})


@router.post("/api/export/{kind}/{item_id}")
async def export_to_downloads(kind: str, item_id: str) -> dict:
    """App Mac : enregistre le fichier dans Téléchargements et le montre dans le Finder."""
    if kind not in EXPORT_KINDS:
        raise HTTPException(404, "Export inconnu.")
    name, content = _export(kind, item_id)
    folder = Path.home() / "Downloads"
    folder.mkdir(parents=True, exist_ok=True)
    path = folder / name
    for n in range(2, 100):
        if not path.exists():
            break
        path = folder / f"{Path(name).stem} ({n}){Path(name).suffix}"
    if isinstance(content, bytes):
        path.write_bytes(content)
    else:
        path.write_text(content, encoding="utf-8")
    m.reveal(path, select=True)
    return {"path": str(path), "name": path.name}


@router.post("/api/courses/{course_id}/import")
async def import_file(course_id: str, file: UploadFile = File(...)) -> dict:
    """Un quiz ou des flashcards reçus en .txt (de Pirouette, écrits à la main, d'Anki, de Quizlet…)."""
    course = m.store.get_course(course_id)
    raw = await file.read()
    try:
        text = raw.decode("utf-8")
    except UnicodeDecodeError:
        text = raw.decode("latin-1")
    result = _import_text(course, text, file.filename or "Quiz")
    if result is None:
        raise HTTPException(400, "Rien de reconnu dans ce fichier : il faut un quiz Pirouette, des questions numérotées "
                                 "avec leurs propositions, ou des flashcards « recto ; verso » (une par ligne).")
    if result["kind"] == "quiz" and not result["added"] and not result.get("merged"):
        raise HTTPException(400, "Aucune question lisible dans ce fichier.")
    return result


def _import_text(course: dict, text: str, filename: str) -> dict | None:
    """Importe un quiz ou des flashcards (texte) dans un cours ; None si rien n'est reconnu."""
    course_id = course["id"]
    found = exchange.parse(text)
    if found["kind"] == "quiz":
        if not found["questions"]:
            return {"kind": "quiz", "added": 0, "skipped": found["skipped"], "merged": False}
        # Chapitres du fichier retrouvés dans ce cours : le quiz s'y rattache (et rejoint le quiz de ces chapitres).
        titles = [title for _, title in m._units(course, "")]
        scope = [t for t in titles if any(m._same_title(t, [c]) for c in found["chapters"])]
        quiz = {"title": found["title"] or Path(filename).stem, "questions": found["questions"],
                "provider": "import", "model": "", "language": "français", "course_id": course_id,
                "course_name": course["name"], "course_version": course["version"], "sources": [], "scope": scope,
                "difficulty": "moyen"}
        key = m.store.chapter_key(quiz)
        existing = m.store.chapter_quiz(key) if key else None
        if existing is None:  # même titre dans ce cours (quiz sur tout le cours) : on complète plutôt que doubler
            existing = next((m.store.get_quiz(q["id"]) for q in m.store.list_quizzes(course_id)
                             if exchange.name_key(q.get("custom_title") or q["title"]) == exchange.name_key(quiz["title"])), None)
        if existing:
            merged, added = m.store.add_to_quiz(existing["id"], quiz["questions"])
            return {"kind": "quiz", "quiz_id": merged["id"], "title": merged["title"], "added": added,
                    "skipped": found["skipped"] + len(quiz["questions"]) - added, "merged": True}
        saved = m.store.save_quiz(quiz)
        return {"kind": "quiz", "quiz_id": saved["id"], "title": saved["title"], "added": len(saved["questions"]),
                "skipped": found["skipped"], "merged": False}
    if found["kind"] == "cards":
        deck = m.store.get_doc(course_id, "cards") or {"cards": []}
        new = normalize_cards([{"cards": found["cards"]}], 1000, deck["cards"])
        now = datetime.now().isoformat(timespec="seconds")
        for card in new:
            card.update(scope=[], created_at=now)
        deck.update(course_name=course["name"], course_id=course_id, cards=[*deck["cards"], *new])
        m.store.save_doc(course_id, "cards", deck)
        return {"kind": "cards", "added": len(new), "skipped": found["skipped"] + len(found["cards"]) - len(new)}
    return None


# ---------- Paquets : tous les quiz et flashcards d'un cours ou d'un semestre ----------

_PACKS: dict[str, list[dict]] = {}  # paquets lus, en attente de confirmation (jeton → contenu)


def _pack_courses(courses: list[dict]) -> list[dict]:
    folders = {f["id"]: f["name"] for f in m.store.list_folders()}
    return [{"name": c["name"], "folder": folders.get(c.get("folder_id"), ""),
             "quizzes": [m.store.get_quiz(q["id"]) for q in reversed(m.store.list_quizzes(c["id"]))],
             "cards": (m.store.get_doc(c["id"], "cards") or {}).get("cards", [])} for c in courses]


@router.post("/api/pack/preview")
async def pack_preview(file: UploadFile = File(...)) -> dict:
    """Lit un paquet et propose, pour chacun de ses cours, le cours de Pirouette où l'importer."""
    try:
        courses = exchange.read_pack(await file.read())
    except (ValueError, KeyError, json.JSONDecodeError) as exc:
        raise HTTPException(400, str(exc) if isinstance(exc, ValueError) else "Paquet illisible.") from exc
    if not courses:
        raise HTTPException(400, "Ce paquet ne contient aucun quiz ni aucune flashcard.")
    token = os.urandom(8).hex()
    _PACKS.clear()  # un seul paquet à la fois
    _PACKS[token] = courses
    existing = m.store.list_courses()
    rows = []
    for c in courses:
        match = exchange.best_match(c["name"], existing)
        cards = exchange.parse(c["cards"]).get("cards", []) if c["cards"] else []
        rows.append({"name": c["name"], "folder": c["folder"], "quizzes": len(c["quizzes"]), "cards": len(cards),
                     "match": {"id": match["id"], "name": match["name"]} if match else None})
    return {"token": token, "courses": rows,
            "existing": [{"id": c["id"], "name": c["name"]} for c in sorted(existing, key=lambda c: c["name"].lower())]}


class PackImportIn(BaseModel):
    token: str
    targets: list[str]  # pour chaque cours du paquet : identifiant d'un cours, "new" (le créer) ou "" (l'ignorer)


@router.post("/api/pack/import")
async def pack_import(body: PackImportIn) -> dict:
    courses = _PACKS.get(body.token)
    if courses is None:
        raise HTTPException(400, "Ce paquet n'est plus en attente : choisis-le de nouveau.")
    folders = {exchange.name_key(f["name"]): f["id"] for f in m.store.list_folders()}
    done = {"courses": 0, "created": 0, "quizzes": 0, "questions": 0, "cards": 0}
    for pack_course, target in zip(courses, body.targets):
        if not target:
            continue
        if target == "new":
            course = m.store.create_course(pack_course["name"])
            folder = pack_course["folder"]
            if folder:  # rangé dans le semestre du même nom (créé s'il n'existe pas)
                key = exchange.name_key(folder)
                if key not in folders:
                    folders[key] = m.store.create_folder(folder)["id"]
                m.store.move_course(course["id"], folders[key])
            done["created"] += 1
        else:
            course = m.store.get_course(target)
        done["courses"] += 1
        for filename, text in pack_course["quizzes"]:
            result = _import_text(m.store.get_course(course["id"]), text, filename)
            if result and result["kind"] == "quiz" and result["added"]:
                done["quizzes"] += 0 if result.get("merged") else 1
                done["questions"] += result["added"]
        if pack_course["cards"]:
            result = _import_text(m.store.get_course(course["id"]), pack_course["cards"], "Flashcards.txt")
            if result and result["kind"] == "cards":
                done["cards"] += result["added"]
    _PACKS.pop(body.token, None)
    return done
