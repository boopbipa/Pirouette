from datetime import date, timedelta

from fastapi.testclient import TestClient

from app import main
from app.storage import Store


def test_a_week_of_glossary_every_day(tmp_path, monkeypatch):
    """« Toute cette semaine, mon glossaire » : une séance par jour, au Planning et à l'Accueil, qui se coche."""
    store = Store(tmp_path)
    monkeypatch.setattr(main, "store", store)
    client = TestClient(main.app)
    course = store.create_course("Psychanalyse")
    store.add_file(course["id"], "Glossaire.pdf", b"x", "texte")
    fid = store.get_course(course["id"])["files"][0]["id"]
    today = date.today()
    task = client.post("/api/planned", json={"kind": "file", "course_id": course["id"], "file_id": fid,
                                             "start": today.isoformat(), "end": (today + timedelta(days=6)).isoformat(),
                                             "time": "19:00", "minutes": 20}).json()
    assert task["title"] == "Glossaire"
    week = client.get("/api/planned", params={"start": today.isoformat()}).json()["days"]
    assert len(week) == 7 and week[today.isoformat()][0]["start"] == f"{today.isoformat()}T19:00"
    assert week[today.isoformat()][0]["end"] == f"{today.isoformat()}T19:20"
    home = client.get("/api/home").json()["planned"]
    assert home[0]["title"] == "Glossaire" and not home[0]["done"]
    client.post(f"/api/planned/{task['id']}/done", json={})
    assert client.get("/api/home").json()["planned"][0]["done"]
    # Seulement le mardi et le jeudi
    two = client.post("/api/planned", json={"kind": "course", "course_id": course["id"], "start": today.isoformat(),
                                            "end": (today + timedelta(days=13)).isoformat(), "weekdays": [1, 3]}).json()
    days = client.get("/api/planned", params={"start": today.isoformat(), "end": (today + timedelta(days=13)).isoformat()}).json()["days"]
    assert sum(1 for items in days.values() for i in items if i["id"] == two["id"]) == 4
    assert client.post("/api/planned", json={"kind": "course", "course_id": course["id"], "start": today.isoformat(),
                                             "end": today.isoformat(), "weekdays": []}).status_code == 400
    client.delete(f"/api/planned/{two['id']}")
    assert len(client.get("/api/planned").json()["tasks"]) == 1
