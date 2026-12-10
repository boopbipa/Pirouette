"""Ta mémoire (ce qui est retenu, FSRS) et l'état des synchronisations.

Ces routes viennent de main.py (découpé par domaine). Ce qui reste dans main (le stockage, les fonctions
partagées) est lu par « m.… » au moment de l'appel."""

from __future__ import annotations

from datetime import date
from datetime import datetime
from datetime import timedelta
from fastapi.concurrency import run_in_threadpool
from pathlib import Path
import hashlib
import json
from .. import microsoft
from .. import srs
from .. import sync

from fastapi import APIRouter

from .. import main as m

router = APIRouter()


# ---------- Ta mémoire : ce que tu retiens vraiment (FSRS), pas ce que tu as déjà vu ----------
FADING_AT = 0.85   # sous 85 % de chances de s'en souvenir d'ici une semaine : « va s'effacer »


def _memory(ids: list[str], today: date | None = None) -> dict:
    """Pour chaque carte déjà vue, FSRS donne la probabilité de s'en souvenir aujourd'hui. Leur moyenne : la part de
    ce qu'on a appris qui est encore en mémoire. Par matière, ce qui va s'effacer cette semaine (les cartes dont la
    probabilité passe sous 85 % avant 7 jours), et la prévision pour les partiels si on arrêtait de réviser."""
    today = today or date.today()
    week = today + timedelta(days=7)
    courses, fading, all_now, exams = [], [], [], []
    for course, cards in m.store._decks(ids):
        seen = [c for c in cards if c.get("reviews")]
        exam = m.store.exam_date(course["id"])
        if not seen and cards and exam and exam > today:  # rien de vu encore : la prévision dit quand même où ça mène
            ready_plan, ready_stop = _readiness(cards, today, exam, m.store.new_per_day())
            exams.append({"course": course["name"], "date": exam.isoformat(), "days": (exam - today).days, "if_stop": 0,
                          "ready_plan": ready_plan, "ready_stop": ready_stop, "cards": len(cards), "unseen": len(cards)})
        if not seen:
            courses.append({"id": course["id"], "name": course["name"], "color": course.get("color"), "pct": None,
                            "seen": 0, "cards": len(cards)})
            continue
        now = [srs.retrievability(c, today) for c in seen]
        all_now += now
        at_exam = None
        if exam and exam > today:
            at_exam = round(100 * sum(srs.retrievability(c, exam) for c in seen) / len(seen))
            ready_plan, ready_stop = _readiness(cards, today, exam, m.store.new_per_day())
            exams.append({"course": course["name"], "date": exam.isoformat(), "days": (exam - today).days, "if_stop": at_exam,
                          "ready_plan": ready_plan, "ready_stop": ready_stop, "cards": len(cards),
                          "unseen": len(cards) - len(seen)})
        courses.append({"id": course["id"], "name": course["name"], "color": course.get("color"),
                        "pct": round(100 * sum(now) / len(now)), "seen": len(seen), "cards": len(cards), "at_exam": at_exam})
        for card in seen:
            soon = srs.retrievability(card, week)
            if soon < FADING_AT:
                fading.append((soon, {"course": course, "card": card}))
    fading.sort(key=lambda pair: pair[0])
    pct = round(100 * sum(all_now) / len(all_now)) if all_now else None
    history = _memory_history(ids, pct, today)
    return {"pct": pct, "seen": len(all_now), "courses": courses, "history": history,
            "trend": _memory_trend(history, today),
            "fading": {"count": len(fading), "items": [m._card_item(e) for _, e in fading[:20]],
                       "minutes": max(1, round(min(len(fading), 20) * 0.2))},
            "exam": min(exams, key=lambda e: e["days"]) if exams else None}


def _readiness(cards: list[dict], today: date, exam: date, new_per_day: int) -> tuple[int, int]:
    """Prêt à combien le jour des partiels ? Sur TOUTES les cartes de la matière (une carte jamais vue compte 0) :
    (en suivant ses révisions, en arrêtant aujourd'hui). « En suivant » : chaque carte est revue à sa date (réponse
    « je savais »), les nouvelles arrivent au rythme des nouvelles cartes par jour ; FSRS dit ce qui en reste le jour J."""
    import copy
    if not cards:
        return 0, 0
    plan, stop = [], []
    fresh = 0
    for card in cards:
        if card.get("reviews"):
            stop.append(srs.retrievability(card, exam))
        else:
            stop.append(0.0)
        c = copy.deepcopy(card)
        if c.get("reviews"):
            day = srs.due_date(c, today)
        else:
            day = today + timedelta(days=fresh // max(1, new_per_day))
            fresh += 1
        for _ in range(60):  # au plus 60 révisions simulées par carte
            if day >= exam:
                break
            srs.schedule(c, "good", now=datetime.combine(max(day, today), datetime.min.time()))
            day = srs.due_date(c, day)
        plan.append(srs.retrievability(c, exam) if c.get("reviews") else 0.0)
    return round(100 * sum(plan) / len(plan)), round(100 * sum(stop) / len(stop))


def _memory_history(ids: list[str], pct: int | None, today: date) -> list[dict]:
    """Le pourcentage du jour est noté (un par jour et par ensemble de matières) : la courbe se construit au fil
    des jours. Renvoie les 120 derniers jours notés."""
    path = m.store.root / "memory.json"
    try:
        log = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        log = {}
    key = hashlib.sha1(",".join(sorted(ids)).encode()).hexdigest()[:10]
    series = log.setdefault(key, {})
    if pct is not None and series.get(today.isoformat()) != pct:
        series[today.isoformat()] = pct
        for old in sorted(series)[:-120]:
            del series[old]
        try:
            path.write_text(json.dumps(log), encoding="utf-8")
        except OSError:
            pass
    return [{"day": day, "pct": value} for day, value in sorted(series.items())]


def _memory_trend(history: list[dict], today: date) -> int | None:
    """L'évolution sur 2 semaines (en points), si un pourcentage a été noté il y a 10 à 21 jours."""
    past = [h for h in history if 10 <= (today - date.fromisoformat(h["day"])).days <= 21]
    return history[-1]["pct"] - past[-1]["pct"] if past and history else None


@router.get("/api/memory")
async def memory_view(course: str = "", folder: str = "") -> dict:
    return await run_in_threadpool(_memory, m._scope(course, folder))


# ---------- État des synchronisations : tout ce que Pirouette garde à jour, et si ça marche ----------
def _ago_ok(at: str | None, hours: float, now: datetime) -> bool:
    try:
        return bool(at) and now - datetime.fromisoformat(str(at).replace("Z", "+00:00")).replace(tzinfo=None) < timedelta(hours=hours)
    except ValueError:
        return False


def _health(now: datetime | None = None) -> list[dict]:
    """Une ligne par synchronisation en service : {id, label, state (ok / late / error), detail, at, pref}.
    « late » : pas de mise à jour depuis longtemps (l'app fermée, le Mac en veille…), sans erreur."""
    now = now or datetime.now()
    rows = []

    def row(id_, label, error, at, hours, ok_text, pref):
        state = "error" if error else ("ok" if _ago_ok(at, hours, now) else "late")
        rows.append({"id": id_, "label": label, "state": state, "detail": error or ok_text, "at": at, "pref": pref})

    agenda = m._agenda().load()
    if agenda.get("url"):
        row("agenda", "Emploi du temps", agenda.get("error") or "", agenda.get("fetched_at"), 3,
            f"{plural_fr(len(agenda.get('events') or []), 'séance')} lues", "agenda")
    cal = m._calendar_state()
    if cal.get("enabled"):
        row("calendar", "Calendrier", cal.get("error") or "", cal.get("synced_at"), 3,
            f"{plural_fr(cal.get('count', 0), 'révision')} dans le calendrier « Pirouette »", "agenda")
    try:
        phone = sync.Sync(m._online()).status()
    except Exception:  # noqa: BLE001 — service en ligne absent : pas de ligne
        phone = {}
    if phone.get("on"):
        row("phone", "Téléphone et tablette", phone.get("error") or "", phone.get("last"), 48,
            "Tes révisions et tes cartes sont sur ton téléphone", "appareils")
    ms = microsoft.status(m.store)
    for course in m.store.list_courses():
        full = m.store.get_course(course["id"])
        if full.get("watch"):
            folder = full["watch"].get("path") or ""
            missing = not Path(folder).is_dir()
            rows.append({"id": f"watch:{course['id']}", "label": f"Dossier suivi · {course['name']}",
                         "state": "error" if missing else "ok", "at": None, "pref": f"cours:{course['id']}",
                         "detail": "Dossier introuvable (déplacé, renommé, ou disque débranché) : choisis-le de nouveau"
                         if missing else folder.replace(str(Path.home()), "~")})
        if full.get("cloud"):
            cloud = full["cloud"]
            where = "OneNote" if cloud.get("kind") == "onenote" else "OneDrive"
            rows.append({"id": f"cloud:{course['id']}", "label": f"{where} · {course['name']}",
                         "state": "ok" if ms.get("connected") else "error", "at": None, "pref": f"cours:{course['id']}",
                         "detail": cloud.get("name", "") if ms.get("connected")
                         else "Compte Microsoft déconnecté : reconnecte-le dans Réglages › Agenda et OneDrive"})
    return rows


def plural_fr(n: int, word: str) -> str:
    return f"{n} {word}{'s' if n > 1 else ''}"


@router.get("/api/health")
async def health() -> dict:
    rows = await run_in_threadpool(_health)
    return {"rows": rows, "errors": sum(r["state"] == "error" for r in rows)}
