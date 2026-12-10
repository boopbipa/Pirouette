from fastapi.testclient import TestClient

from app import main
from app.routes import preparer
from app.storage import Store


def test_one_request_prepares_every_course_without_a_quiz(tmp_path, monkeypatch):
    store = Store(tmp_path)
    monkeypatch.setattr(main, "store", store)
    client = TestClient(main.app)
    assert client.get("/api/pending").json() == {"courses": [], "total": 0, "request": "", "covered": 0}
    neuro, stats = store.create_course("Neurosciences"), store.create_course("Statistiques")
    for name in ["Neuro C1.pdf", "Neuro C2.pdf"]:
        store.add_file(neuro["id"], name, b"x", "texte", chapters_by="none")
    store.add_file(stats["id"], "Stats C1.pdf", b"x", "texte", chapters=[{"title": "Moyenne", "start": 0}, {"title": "Variance", "start": 2}])
    store.set_course_notes(neuro["id"], "pas de dates")
    data = client.get("/api/pending").json()
    assert data["total"] == 3 and data["covered"] == 3
    text = data["request"]
    assert "« Neuro C1 »" in text and "à découper" in text and "pas de dates" in text      # tout tient dans une demande
    fid = store.get_course(stats["id"])["files"][0]["id"]
    assert f"{fid}-0 (Moyenne)" in text and f"{fid}-1 (Variance)" in text
    assert "pirouette_creer_quiz" in text and "pirouette_ajouter_cartes" in text
    # Une seule matière ; et un cours qui a reçu ses cartes n'attend plus
    assert client.get(f"/api/pending?course={stats['id']}").json()["total"] == 1
    first = store.get_course(neuro["id"])["files"][0]
    store.save_doc(neuro["id"], "cards", {"cards": [{"id": "c1", "front": "Q", "back": "R", "origin": [first["name"]]}]})
    left = client.get("/api/pending").json()
    assert left["total"] == 2 and "« Neuro C1 »" not in left["request"]


def test_a_long_list_is_cut_and_says_the_rest_follows(tmp_path, monkeypatch):
    store = Store(tmp_path)
    monkeypatch.setattr(main, "store", store)
    course = store.create_course("Psychologie")
    for i in range(80):
        store.add_file(course["id"], f"Un cours au titre assez long pour remplir la demande, numéro {i}.pdf", b"x", "t", chapters_by="none")
    data = TestClient(main.app).get("/api/pending").json()
    assert data["total"] == 80 and 0 < data["covered"] < 80
    assert len(data["request"]) < 6000 and "les autres suivront" in data["request"]


def test_microsoft_overview_lists_each_subject(tmp_path, monkeypatch):
    store = Store(tmp_path)
    monkeypatch.setattr(main, "store", store)
    a, b = store.create_course("Neurosciences"), store.create_course("Anglais")
    c = store.get_course(a["id"])
    c["cloud"] = {"kind": "onenote", "id": "s1", "name": "Neuro S1", "known": {}, "ignored": []}
    store._save_course(c)
    store.add_file(a["id"], "Page 1.md", b"x", "texte")
    rows = {r["name"]: r for r in TestClient(main.app).get("/api/microsoft/overview").json()["courses"]}
    assert rows["Neurosciences"]["cloud"] == {"kind": "onenote", "name": "Neuro S1"}
    assert rows["Neurosciences"]["files"] == 1 and rows["Neurosciences"]["pending"] == 1
    assert rows["Anglais"]["cloud"] is None and rows["Anglais"]["pending"] == 0
    assert preparer.REQUEST_ROOM < 6000
