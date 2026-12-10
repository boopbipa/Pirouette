"""Séances programmées : réviser un quiz, un cours ou toute une matière, à des jours choisis (« tous les jours cette
semaine, mon glossaire de psychanalyse »). Elles s'ajoutent au Planning et à l'Accueil comme une tâche à faire, et se
cochent une fois faites. Gardées dans planned.json, à côté des données."""

from __future__ import annotations

import json
import uuid
from datetime import date, timedelta

from fastapi import APIRouter, HTTPException
from fastapi.concurrency import run_in_threadpool
from pydantic import BaseModel

from .. import main as m

router = APIRouter()
MAX_DAYS = 120  # une série dure au plus 4 mois


def _path():
    return m.store.root / "planned.json"


def _load() -> list[dict]:
    try:
        return json.loads(_path().read_text(encoding="utf-8")).get("tasks", [])
    except (OSError, json.JSONDecodeError):
        return []


def _save(tasks: list[dict]) -> None:
    _path().write_text(json.dumps({"tasks": tasks}, ensure_ascii=False), encoding="utf-8")


def _days(task: dict, start: date, end: date) -> list[date]:
    """Les jours de la série entre start et end (inclus)."""
    first, last = date.fromisoformat(task["start"]), date.fromisoformat(task["end"])
    day, out = max(first, start), []
    while day <= min(last, end):
        if day.weekday() in task.get("weekdays", list(range(7))):
            out.append(day)
        day += timedelta(days=1)
    return out


def _title(kind: str, course: dict, file_id: str, quiz_id: str) -> str:
    if kind == "quiz":
        quiz = next((q for q in m.store.list_quizzes(course["id"]) if q["id"] == quiz_id), None)
        if quiz is None:
            raise HTTPException(404, "Quiz introuvable.")
        return quiz["title"]
    if kind == "file":
        entry = next((f for f in course["files"] if f["id"] == file_id), None)
        if entry is None:
            raise HTTPException(404, "Cours introuvable.")
        return m.store_file_label(entry)
    return "Toute la matière"


def occurrences(start: date, end: date) -> dict[str, list[dict]]:
    """Par jour : les séances programmées, avec ce qu'il faut pour les lancer et si elles sont faites."""
    out: dict[str, list[dict]] = {}
    names = {c["id"]: c for c in m.store.list_courses()}
    for task in _load():
        course = names.get(task["course_id"])
        if course is None:
            continue
        for day in _days(task, start, end):
            key = day.isoformat()
            item = {k: task.get(k) for k in ("id", "kind", "course_id", "file_id", "quiz_id", "title", "minutes", "time")}
            item.update(day=key, course=course["name"], color=course.get("color"), done=key in task.get("done", []),
                        start=f"{key}T{task['time']}" if task.get("time") else None)
            if item["start"]:
                h, mi = map(int, task["time"].split(":"))
                total = h * 60 + mi + int(task.get("minutes") or 30)
                item["end"] = f"{key}T{min(total // 60, 23):02d}:{total % 60:02d}"
            out.setdefault(key, []).append(item)
    return out


class PlannedIn(BaseModel):
    kind: str            # « quiz », « file » (un cours de la matière) ou « course » (toute la matière)
    course_id: str
    file_id: str = ""
    quiz_id: str = ""
    start: str           # premier jour (AAAA-MM-JJ)
    end: str             # dernier jour
    weekdays: list[int] = [0, 1, 2, 3, 4, 5, 6]  # 0 = lundi
    time: str = ""       # « HH:MM » ; vide : dans la journée
    minutes: int = 20


@router.get("/api/planned")
async def planned(start: str = "", end: str = "") -> dict:
    first = date.fromisoformat(start) if start else date.today()
    last = date.fromisoformat(end) if end else first + timedelta(days=6)
    return {"tasks": _load(), "days": await run_in_threadpool(occurrences, first, last)}


@router.post("/api/planned")
async def add_planned(body: PlannedIn) -> dict:
    if body.kind not in ("quiz", "file", "course"):
        raise HTTPException(400, "Choisis un quiz, un cours ou une matière.")
    try:
        first, last = date.fromisoformat(body.start), date.fromisoformat(body.end)
    except ValueError:
        raise HTTPException(400, "Dates invalides.")
    if last < first or (last - first).days > MAX_DAYS:
        raise HTTPException(400, "Choisis une fin après le début, et au plus 4 mois plus tard.")
    days = sorted({d for d in body.weekdays if 0 <= d <= 6})
    if not days:
        raise HTTPException(400, "Choisis au moins un jour de la semaine.")
    if body.time and not (len(body.time) == 5 and body.time[2] == ":" and body.time.replace(":", "").isdigit()):
        raise HTTPException(400, "Heure invalide.")
    course = m.store.get_course(body.course_id)
    task = {"id": uuid.uuid4().hex[:10], "kind": body.kind, "course_id": course["id"], "file_id": body.file_id,
            "quiz_id": body.quiz_id, "title": _title(body.kind, course, body.file_id, body.quiz_id),
            "start": first.isoformat(), "end": last.isoformat(), "weekdays": days, "time": body.time,
            "minutes": max(5, min(int(body.minutes), 240)), "done": []}
    if not _days(task, first, last):
        raise HTTPException(400, "Aucun des jours choisis ne tombe entre ces deux dates.")
    _save([*_load(), task])
    return task


@router.delete("/api/planned/{task_id}")
async def delete_planned(task_id: str) -> dict:
    _save([t for t in _load() if t["id"] != task_id])
    return {"ok": True}


class DoneIn(BaseModel):
    day: str = ""


@router.post("/api/planned/{task_id}/done")
async def planned_done(task_id: str, body: DoneIn) -> dict:
    day = body.day or date.today().isoformat()
    tasks = _load()
    for t in tasks:
        if t["id"] == task_id and day not in t["done"]:
            t["done"].append(day)
    _save(tasks)
    return {"ok": True}
