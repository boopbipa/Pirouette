"""« Tout préparer » : les cours qui n'ont encore ni quiz ni flashcards, et une seule demande pour que Claude les
prépare tous, l'un après l'autre. Aussi : où en est chaque matière avec OneDrive / OneNote (Réglages)."""

from __future__ import annotations

from fastapi import APIRouter
from fastapi.concurrency import run_in_threadpool

from .. import main as m
from .. import microsoft

router = APIRouter()

REQUEST_ROOM = 5200  # le lien qui ouvre l'app Claude coupe au-delà de 6000 caractères : la suite passe par « Continuer »

HOW = ("Va droit au but : ne liste pas les cours et ne demande pas de confirmation. Traite les cours dans l'ordre, un par "
       "un, en finissant un cours avant le suivant. Un cours « à découper » : lis-le en entier (pirouette_lire avec sa "
       "clé, toutes les parties), repère ses grandes parties (chapitres, parties, CM : pas chaque sous-titre) et "
       "enregistre-les avec pirouette_decouper (titre + ligne de début recopiée mot pour mot) ; Pirouette te donne la "
       "clé de chaque chapitre. Puis, pour chaque chapitre : lis-le (pirouette_lire avec sa clé, inutile de relire un "
       "texte que tu as déjà), crée un quiz qui couvre tout le chapitre (pirouette_creer_quiz) puis des flashcards qui "
       "couvrent tout le chapitre (pirouette_ajouter_cartes), avec la clé du chapitre dans « chapitres ». Si le texte "
       "signale un schéma légendé (« [Figure …] » près de noms de parties), regarde-le (pirouette_figure) et propose un "
       "schéma à trous (pirouette_proposer_schema) ; l'étudiant le vérifiera. À la fin, réponds par un résumé court.")


def _pending(only: str | None = None) -> list[dict]:
    """Par matière : ses cours (fichiers) sans aucun quiz ni flashcard."""
    out = []
    active = set(m.store.active_course_ids())
    for listed in m.store.list_courses():
        if listed["id"] not in active or not listed.get("files") or (only and listed["id"] != only):
            continue
        course = m.store.get_course(listed["id"])
        made = {m._file_of(course, q) for q in m.store.list_quizzes(course["id"])}
        made |= {m._file_of(course, c) for c in (m.store.get_doc(course["id"], "cards") or {}).get("cards", [])}
        files = [{"id": f["id"], "label": m.store_file_label(f), "split": f.get("chapters_by") != "none",
                  "chapters": [{"key": f"{f['id']}-{i}", "title": c["title"]} for i, c in enumerate(f.get("chapters") or [])]}
                 for f in course["files"] if f["id"] not in made]
        if files:
            out.append({"id": course["id"], "name": course["name"], "color": course.get("color"),
                        "notes": (course.get("claude_notes") or "").strip(), "files": files})
    return out


def _request(pending: list[dict]) -> tuple[str, int]:
    """La demande pour Claude, et le nombre de cours qu'elle couvre (ce qui tient dans le lien ; le reste suivra)."""
    lines, taken = [], 0
    room = REQUEST_ROOM - len(HOW)
    for course in pending:
        head = f"Matière « {course['name']} » ({course['id']})" + (f" — consignes de l'étudiant, à respecter : « {course['notes']} »" if course["notes"] else "") + " :"
        block = []
        for f in course["files"]:
            what = ("chapitres : " + ", ".join(f"{c['key']} ({c['title'][:40]})" for c in f["chapters"])) if f["split"] and f["chapters"] \
                else f"clé {f['id']}" + ("" if f["split"] else ", à découper")
            line = f"- « {f['label']} » · {what}"
            if taken and sum(map(len, lines + block)) + len(head) + len(line) > room:
                break
            block.append(line)
            taken += 1
        if block:
            lines += [head, *block]
        if len(block) < len(course["files"]):
            break
    total = sum(len(c["files"]) for c in pending)
    intro = "Pirouette : prépare ces cours, qui n'ont pas encore de quiz ni de flashcards." if taken == total \
        else f"Pirouette : prépare ces {taken} cours, qui n'ont pas encore de quiz ni de flashcards (les autres suivront)."
    return "\n".join([intro, *lines, HOW]), taken


@router.get("/api/pending")
async def pending(course: str = "") -> dict:
    """Les cours qui attendent leurs quiz (toutes les matières, ou une seule) et la demande qui les prépare tous."""
    def build() -> dict:
        found = _pending(course or None)
        text, covered = _request(found) if found else ("", 0)
        return {"courses": [{k: v for k, v in c.items() if k != "notes"} for c in found],
                "total": sum(len(c["files"]) for c in found), "request": text, "covered": covered}
    return await run_in_threadpool(build)


@router.get("/api/microsoft/overview")
async def microsoft_overview() -> dict:
    """Réglages › OneDrive et OneNote : le compte, et pour chaque matière ce qu'elle suit et où elle en est."""
    def build() -> dict:
        waiting = {c["id"]: len(c["files"]) for c in _pending()}
        active = set(m.store.active_course_ids())
        courses = [{"id": c["id"], "name": c["name"], "color": c.get("color"), "cloud": m._cloud_view(c),
                    "folder": bool(c.get("watch")), "files": len(c.get("files") or []), "pending": waiting.get(c["id"], 0)}
                   for c in m.store.list_courses() if c["id"] in active]
        return microsoft.status(m.store) | {"courses": courses}
    return await run_in_threadpool(build)
