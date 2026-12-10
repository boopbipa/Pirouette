from datetime import date, datetime, timedelta

import pytest
from fastapi.testclient import TestClient

from app import main, srs
from app.storage import Store

NOW = datetime(2026, 9, 27, 18, 0)


def card(**fields):
    return {"id": "c1", "front": "Q ?", "back": "R.", "status": "new", "reviews": 0, "last_reviewed": None} | fields


def test_intervals_grow_when_the_card_is_known():
    c = card()
    assert srs.is_due(c, NOW.date()) and srs.preview(c, NOW.date()) == {"again": 0, "hard": 1, "good": 4, "easy": 14}
    srs.schedule(c, "good", NOW)
    assert c["status"] == "known" and c["due"] == "2026-10-01" and not srs.is_due(c, NOW.date())
    assert c["stability"] == 3.7145  # FSRS : la stabilité d'une première réponse « bien »
    seen, when = [c["interval"]], NOW
    for _ in range(3):  # revue à chaque fois le jour prévu : les intervalles grandissent
        when += timedelta(days=c["interval"])
        srs.schedule(c, "good", when)
        seen.append(c["interval"])
    assert seen == [4, 15, 49, 146]
    assert abs(srs.retrievability(c, when.date() + timedelta(days=c["interval"])) - 0.9) < 0.01  # reposée à 90 %


def test_forgotten_card_comes_back_today_and_grows_slower():
    c = card(status="known", interval=10, ease=2.5, reviews=4, due="2026-09-27", last_reviewed="2026-09-17T10:00:00")
    assert srs.memory(c) == (10.0, 5.0) and srs.preview(c, NOW.date())["good"] == 35  # carte d'avant FSRS, convertie
    srs.schedule(c, "again", NOW)
    assert c["status"] == "review" and c["due"] == "2026-09-27" and c["lapses"] == 1
    assert c["stability"] < 4 and c["difficulty"] > 5 and srs.is_weak(c)  # stabilité bien plus courte, carte plus difficile
    srs.schedule(c, "good", NOW)
    assert 1 <= c["interval"] <= 4 and not srs.is_weak(c)


def test_a_card_reviewed_late_and_still_known_gains_more():
    on_time = card(status="known", reviews=3, stability=10, difficulty=5, last_reviewed="2026-09-17T10:00:00")
    late = card(status="known", reviews=3, stability=10, difficulty=5, last_reviewed="2026-08-28T10:00:00")
    srs.schedule(on_time, "good", NOW)
    srs.schedule(late, "good", NOW)
    assert late["stability"] > on_time["stability"] > 10


def test_cards_from_before_spaced_repetition():
    known = card(status="known", reviews=1, last_reviewed="2026-09-20T10:00:00")
    assert srs.due_date(known, NOW.date()) == date(2026, 9, 23) and srs.is_due(known, NOW.date())
    assert srs.memory(known) == (3.0, 5.0) and srs.preview(known, NOW.date())["good"] > 3
    review = card(status="review", reviews=1, last_reviewed="2026-09-26T10:00:00")
    assert srs.is_due(review, NOW.date()) and srs.is_weak(review)


def test_the_phone_schedules_exactly_like_the_computer(tmp_path):
    """Le téléphone a sa copie de FSRS (web/app.js) : mêmes réponses, mêmes dates que srs.py."""
    import json
    import random
    import shutil
    import subprocess
    from pathlib import Path

    if not shutil.which("node"):
        pytest.skip("node n'est pas installé")
    source = (Path(__file__).resolve().parent.parent / "web" / "app.js").read_text(encoding="utf-8")
    start = source.index("const SRS = {")
    end = source.index("// ---------- Réponses tapées")
    helpers = """
      const parseDay = (s) => (s ? new Date(String(s).slice(0, 10) + "T00:00:00Z") : null);
      const dayOf = (d) => d.toISOString().slice(0, 10);
      const addDays = (d, n) => new Date(d.getTime() + n * 86400000);
      const daysBetween = (a, b) => Math.round((b - a) / 86400000);
    """
    script = helpers + source[start:end] + """
      const cases = JSON.parse(require("fs").readFileSync(process.argv[2], "utf8"));
      console.log(JSON.stringify(cases.map(({ card, steps }) => { for (const [rating, at] of steps) schedule(card, rating, at, null); return card; })));
    """
    rng = random.Random(7)
    cases = []
    for i in range(40):
        c = card(id=f"c{i}") if i % 3 else card(id=f"c{i}", status="known", reviews=3, interval=rng.choice([1, 4, 12, 40]),
                                                 ease=rng.choice([1.3, 2.1, 2.5, 3.0]), last_reviewed="2026-09-01T10:00:00")
        when, steps = NOW, []
        for _ in range(rng.randint(1, 7)):
            steps.append([rng.choice(["again", "hard", "good", "good", "good", "easy"]), when.isoformat(timespec="seconds") + "Z"])
            when += timedelta(days=rng.choice([0, 1, 3, 9, 30]))
        cases.append({"card": c, "steps": steps})
    (tmp_path / "cases.json").write_text(json.dumps(cases))
    (tmp_path / "run.js").write_text(script)
    phone = json.loads(subprocess.run(["node", str(tmp_path / "run.js"), str(tmp_path / "cases.json")], capture_output=True, text=True, check=True).stdout)
    for case, theirs in zip(cases, phone):
        mine = dict(case["card"])
        for rating, at in case["steps"]:
            srs.schedule(mine, rating, datetime.fromisoformat(at.rstrip("Z")))
        assert (mine["interval"], mine["due"], mine["status"], mine.get("lapses", 0)) == \
               (theirs["interval"], theirs["due"], theirs["status"], theirs.get("lapses", 0)), (case, mine, theirs)
        assert abs(mine["stability"] - theirs["stability"]) < 1e-3 and abs(mine["difficulty"] - theirs["difficulty"]) < 1e-3


@pytest.fixture
def client(tmp_path, monkeypatch):
    monkeypatch.setattr(main, "store", Store(tmp_path))
    return TestClient(main.app)


def test_daily_session_mixes_due_cards_and_quiz_questions(client):
    store = main.store
    bio = store.create_course("Bio")["id"]
    old = store.create_course("Ancien semestre")["id"]
    cards = [card(id=f"n{i}", front=f"Q{i} ?") for i in range(25)]
    cards.append(card(id="late", status="known", reviews=3, interval=4, due="2026-01-01"))
    cards.append(card(id="later", status="known", reviews=3, interval=4, due="2099-01-01"))
    store.save_doc(bio, "cards", {"cards": cards})
    store.save_doc(old, "cards", {"cards": [card(id="o1")]})
    folder = store.create_folder("S0")
    store.move_course(old, folder["id"])
    store.update_folder(folder["id"], archived=True)
    questions = [{"type": "qcm", "question": f"Question {i} ?", "choices": ["a", "b"], "answer": "a"} for i in range(4)]
    quiz = store.save_quiz({"title": "Quiz", "questions": questions, "course_id": bio, "course_name": "Bio"})
    client.post(f"/api/quizzes/{quiz['id']}/answers", json={"answers": [{"index": 1, "correct": False},
                                                                        {"index": 2, "correct": True}]})

    today = client.get("/api/session?mode=today").json()
    kinds = [i["kind"] for i in today["items"]]
    # La carte en retard et 20 nouvelles cartes au plus, mélangées ; pas l'ancien semestre archivé.
    assert today["cards"] == 21 and "late" in {i["card"]["id"] for i in today["items"] if i["kind"] == "card"}
    assert all(i["course_id"] == bio for i in today["items"])
    # Questions : la ratée, puis celles jamais répondues (pas la réussie à l'instant)
    assert today["questions"] == 3 and kinds.count("question") == 3 and kinds[-1] == "card"
    assert {i["index"] for i in today["items"] if i["kind"] == "question"} == {0, 1, 3}

    # Nouvelles cartes vues aujourd'hui : le quota du jour baisse
    client.post(f"/api/courses/{bio}/cards/n0/review", json={"rating": "good"})
    assert client.get("/api/session?mode=today").json()["cards"] == 20
    # Un cours archivé reste révisable à la demande
    assert client.get(f"/api/session?mode=today&course={old}").json()["cards"] == 1

    client.post(f"/api/courses/{bio}/cards/n1/review", json={"rating": "again"})
    weak = client.get("/api/session?mode=weak").json()
    assert weak["cards"] == 1 and weak["questions"] == 1
    assert client.get(f"/api/courses/{bio}").json()["revision"]["weak"] == 2

    progress = client.get("/api/progress").json()
    assert progress["days"][-1]["cards"] == 2 and progress["days"][-1]["questions"] == 2
    assert progress["week"]["cards_success"] == 50 and progress["weak"] == {"cards": 1, "questions": 1}
    bio_row = next(c for c in progress["courses"] if c["id"] == bio)
    assert bio_row["questions_success"] == 50 and bio_row["cards"] == 27

    assert client.post(f"/api/courses/{bio}/cards/n2/review", json={"rating": "bof"}).status_code == 400
    assert client.get("/api/session?mode=cards&course=" + bio + "&filter=known").json()["cards"] == 3


def test_daily_reminder(client, monkeypatch, tmp_path):
    import plistlib

    from app import reminder

    assert client.put("/api/settings", json={"reminder_time": "19:00"}).status_code == 400  # hors de l'app Mac
    calls = []
    monkeypatch.setattr(reminder, "supported", lambda: True)
    monkeypatch.setattr(reminder, "install", lambda h, m: calls.append(("install", h, m)))
    monkeypatch.setattr(reminder, "uninstall", lambda: calls.append(("uninstall",)))
    assert client.put("/api/settings", json={"reminder_time": "25:00"}).status_code == 400
    assert client.put("/api/settings", json={"reminder_time": "19:05"}).json()["reminder_time"] == "19:05"
    assert client.put("/api/settings", json={"reminder_time": ""}).json()["reminder_time"] == ""
    assert calls == [("install", 19, 5), ("uninstall",)]
    assert client.put("/api/settings", json={"new_per_day": 10}).json()["new_per_day"] == 10

    data = plistlib.loads(reminder.plist(19, 5, ["/Applications/Pirouette.app/Contents/MacOS/Pirouette", "--remind"]))
    assert data["StartCalendarInterval"] == {"Hour": 19, "Minute": 5} and data["ProgramArguments"][-1] == "--remind"
    assert reminder.message(0) is None and reminder.message(1) == "1 carte t'attend aujourd'hui. On révise ?"
    assert reminder._quote('Dis "bonjour"') == '"Dis \\"bonjour\\""'


def test_partiel_and_question_removal(client, monkeypatch):
    from app.providers import ollama_provider

    store = main.store
    cid = store.create_course("Neuro")["id"]
    make = lambda i: {"type": "qcm", "question": f"Q{i} ?", "choices": ["a", "b"], "answer": "a"}  # noqa: E731
    q1 = store.save_quiz({"title": "A", "questions": [make(i) for i in range(5)], "course_id": cid})
    q2 = store.save_quiz({"title": "B", "questions": [make(10 + i) for i in range(2)], "course_id": cid})
    store.save_doc(cid, "cards", {"cards": [card(id=f"c{i}") for i in range(4)]})
    data = client.get(f"/api/courses/{cid}/partiel?questions=4&cards=10").json()
    kinds = [i["kind"] for i in data["items"]]
    assert kinds.count("question") == 4 and kinds.count("card") == 4
    assert data["available"] == {"questions": 7, "cards": 4}
    # Réparties entre les deux quiz
    assert {i["quiz_id"] for i in data["items"] if i["kind"] == "question"} == {q1["id"], q2["id"]}

    # Supprimer une question décale le suivi des suivantes
    client.post(f"/api/quizzes/{q1['id']}/answers", json={"answers": [{"index": 1, "correct": False},
                                                                     {"index": 3, "correct": True}]})
    assert client.delete(f"/api/quizzes/{q1['id']}/questions/1").json() == {"questions": 4}
    quiz = client.get(f"/api/quizzes/{q1['id']}").json()
    assert [q["question"] for q in quiz["questions"]] == ["Q0 ?", "Q2 ?", "Q3 ?", "Q4 ?"]
    assert set(quiz["stats"]) == {"2"} and quiz["stats"]["2"]["right"] == 1
    assert client.delete(f"/api/quizzes/{q1['id']}/questions/9").status_code == 404

    # Nom complet modifiable
    client.patch(f"/api/quizzes/{q2['id']}", json={"title": "Mon quiz de révision"})
    summary = next(q for q in client.get(f"/api/courses/{cid}").json()["quizzes"] if q["id"] == q2["id"])
    assert summary["custom_title"] is True and summary["title"] == "Mon quiz de révision"

    # Correction par l'IA
    async def fake_ask(system, schema, prompt, model=None):
        assert "Réponse de l'étudiant : cellule nerveuse" in prompt
        return {"grades": [{"number": 1, "verdict": "juste", "reason": "Même idée."}, {"number": 9, "verdict": "faux", "reason": ""}]}
    monkeypatch.setattr(ollama_provider, "ask", fake_ask)
    graded = client.post("/api/partiel/grade", json={"items": [
        {"question": "Qu'est-ce qu'un neurone ?", "expected": "La cellule du système nerveux.", "given": "cellule nerveuse"},
        {"question": "Autre ?", "expected": "x", "given": ""}]}).json()
    assert graded["grades"] == [{"verdict": "juste", "reason": "Même idée."}, None]

    saved = client.post(f"/api/courses/{cid}/partiels", json={"score": 12.5, "points": 5, "total": 8, "duration": 600}).json()
    client.post(f"/api/courses/{cid}/partiels", json={"id": saved["id"], "score": 15, "points": 6, "total": 8})
    history = client.get(f"/api/courses/{cid}/partiel").json()["history"]
    assert len(history) == 1 and history[0]["score"] == 15 and history[0]["duration"] == 600


def test_exam_week_orients_revisions(client):
    from datetime import date, timedelta

    today = date.today()
    # Loin des partiels : intervalle normal, mais jamais après le début de la semaine
    assert srs.exam_cap(40, today, today + timedelta(days=100)) == 40
    assert srs.exam_cap(40, today, today + timedelta(days=30)) == 29
    # Deux dernières semaines : rappels resserrés ; pendant la semaine : chaque jour
    assert srs.exam_cap(8, today, today + timedelta(days=9)) == 3
    assert srs.exam_cap(8, today, today - timedelta(days=2)) == 1
    assert srs.exam_cap(8, today, today - timedelta(days=20)) == 8
    assert srs.exam_cap(0, today, today + timedelta(days=9)) == 0

    store = main.store
    cid = store.create_course("Neuro")["id"]
    other = store.create_course("Bio")["id"]
    folder = client.post("/api/folders", json={"name": "S1"}).json()
    client.put(f"/api/courses/{cid}/folder", json={"folder_id": folder["id"]})
    week = (today + timedelta(days=12)).isoformat()
    assert client.patch(f"/api/folders/{folder['id']}", json={"exam_week": "demain"}).status_code == 400
    client.patch(f"/api/folders/{folder['id']}", json={"exam_week": week})
    exam = client.get(f"/api/courses/{cid}").json()["exam"]
    assert exam == {"date": week, "days": 12, "from": "dossier"}
    assert client.get("/api/stats").json()["next_exam"]["days"] == 12
    # Un cours peut avoir sa propre date
    own = (today + timedelta(days=5)).isoformat()
    assert client.put(f"/api/courses/{other}/exam", json={"date": own}).json()["exam"]["from"] == "cours"
    assert client.get("/api/stats").json()["next_exam"]["course"] == "Bio"

    # Carte sue juste avant les partiels : elle revient avant la semaine
    store.save_doc(cid, "cards", {"cards": [card(id=f"n{i}") for i in range(60)]})
    reviewed = client.post(f"/api/courses/{cid}/cards/n0/review", json={"rating": "easy"}).json()
    assert reviewed["interval"] <= 4
    # 59 nouvelles cartes en 10 jours : 6 par jour, moins que les 20 habituelles (déjà 1 vue aujourd'hui)
    assert len(store.today_cards([cid])) == 19
    # Partiels dans 4 jours : il faut en voir 30 par jour, le quota monte
    client.put(f"/api/courses/{cid}/exam", json={"date": (today + timedelta(days=4)).isoformat()})
    assert len(store.today_cards([cid])) == 29


def test_daily_session_is_capped_and_without_twins(client):
    store = main.store
    bio = store.create_course("Bio")["id"]
    cards = [card(id=f"n{i}", front=f"Définition numéro {i} ?", back=f"Réponse {i}") for i in range(60)]
    cards.append(card(id="twin", front="Définition numéro 0 ?", back="Réponse 0"))  # la même carte, deux fois
    store.save_doc(bio, "cards", {"cards": cards})
    store.save_settings(new_per_day=100)
    questions = [{"type": "qcm", "question": "Définition numéro 1 ?", "choices": ["Réponse 1", "b"], "answer": "Réponse 1"},
                 {"type": "qcm", "question": "Autre chose ?", "choices": ["a", "b"], "answer": "a"}]
    store.save_quiz({"title": "Quiz", "questions": questions, "course_id": bio, "course_name": "Bio"})
    today = client.get("/api/session?mode=today").json()
    assert len(today["items"]) <= 30  # au plus 30 éléments par défaut, le reste attend
    fronts = [i["card"]["front"] for i in today["items"] if i["kind"] == "card"]
    assert len(fronts) == len(set(fronts))
    asked = [i["question"]["question"] for i in today["items"] if i["kind"] == "question"]
    assert "Autre chose ?" in asked and ("Définition numéro 1 ?" not in asked or "Définition numéro 1 ?" not in fronts)
    client.put("/api/settings", json={"daily_size": 15})
    assert len(client.get("/api/session?mode=today").json()["items"]) <= 15


def test_undo_a_card_review_and_change_a_quiz_answer(client):
    store = main.store
    bio = store.create_course("Bio")["id"]
    store.save_doc(bio, "cards", {"cards": [card(id="c1", front="Mitose ?", back="Division")]})
    before = store.get_doc(bio, "cards")["cards"][0].copy()
    client.post(f"/api/courses/{bio}/cards/c1/review", json={"rating": "again"})
    assert store.get_doc(bio, "cards")["cards"][0]["status"] != before["status"] or store.get_doc(bio, "cards")["cards"][0]["reviews"] == 1
    undone = client.post(f"/api/courses/{bio}/cards/c1/review/undo").json()
    assert undone["reviews"] == 0 and undone["status"] == "new" and "undo" not in undone and undone["front"] == "Mitose ?"
    day = date.today().isoformat()
    assert store.activity()[day][bio]["cards"] == 0
    client.post(f"/api/courses/{bio}/cards/c1/review", json={"rating": "good"})
    assert store.get_doc(bio, "cards")["cards"][0]["reviews"] == 1
    # Une question : ratée, puis réponse changée en juste
    quiz = store.save_quiz({"title": "Q", "course_id": bio, "questions": [
        {"type": "qcm", "question": "?", "choices": ["a", "b"], "answer": "a"}]})
    client.post(f"/api/quizzes/{quiz['id']}/answers", json={"answers": [{"index": 0, "correct": False}]})
    stats = client.post(f"/api/quizzes/{quiz['id']}/answers", json={"answers": [{"index": 0, "correct": True, "replaces": False}]}).json()
    assert stats["0"]["right"] == 1 and stats["0"]["wrong"] == 0 and stats["0"]["last"] is True


def test_a_weak_card_leaves_the_list_once_known_again():
    c = card(status="known", interval=10, ease=2.5, reviews=4, due="2026-09-27")
    for _ in range(3):
        srs.schedule(c, "again", NOW)
    assert srs.is_weak(c) and c["lapses"] == 3
    srs.schedule(c, "good", NOW)
    assert not srs.is_weak(c)  # sue : plus « à retravailler », même souvent oubliée avant


def test_memory_view_says_what_is_still_remembered(client):
    store = main.store
    bio = store.create_course("Bio")["id"]
    today = date.today()
    fresh = card(id="a", status="known", reviews=3, stability=30, difficulty=5, last_reviewed=today.isoformat() + "T08:00:00", last_rating="good")
    fading = card(id="b", status="known", reviews=3, stability=4, difficulty=5, last_reviewed=(today - timedelta(days=6)).isoformat() + "T08:00:00", last_rating="good")
    store.save_doc(bio, "cards", {"cards": [fresh, fading, card(id="c")]})
    m = client.get(f"/api/memory?course={bio}").json()
    assert m["seen"] == 2 and 85 <= m["pct"] <= 97          # la carte jamais vue ne compte pas
    assert m["fading"]["count"] == 1 and m["fading"]["items"][0]["card"]["id"] == "b"
    assert m["history"][-1] == {"day": today.isoformat(), "pct": m["pct"]} and m["trend"] is None
    assert client.get(f"/api/progress?course={bio}").json()["courses"][0]["memory"] == m["pct"]
    empty = store.create_course("Vide")["id"]
    assert client.get(f"/api/memory?course={empty}").json()["pct"] is None


def test_readiness_for_the_exam():
    """Prêt à combien le jour des partiels : en suivant les révisions bien plus qu'en arrêtant ; une carte jamais vue
    compte 0 si on arrête, et apprise si elle arrive à temps."""
    from datetime import date, timedelta
    from app.routes.suivi import _readiness
    today = date(2026, 11, 2)
    seen = {"id": "a", "front": "?", "back": "!", "reviews": 2, "stability": 4.0, "difficulty": 5.0,
            "last_reviewed": "2026-11-01T10:00:00", "due": "2026-11-05", "status": "known"}
    new = {"id": "b", "front": "?", "back": "!"}
    plan, stop = _readiness([seen, new], today, today + timedelta(days=30), 20)
    assert 0 < stop < 50 < plan <= 100          # arrêter : la carte vue s'efface, la nouvelle reste à 0
    late, _ = _readiness([new] * 10, today, today + timedelta(days=2), 1)
    assert late < 50                             # 1 nouvelle carte par jour, partiels dans 2 jours : pas le temps
