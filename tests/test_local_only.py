from fastapi.testclient import TestClient

from app import main
from app.storage import Store


def test_only_pirouette_itself_can_talk_to_the_server(tmp_path, monkeypatch):
    monkeypatch.setattr(main, "store", Store(tmp_path))
    client = TestClient(main.app)
    assert client.get("/api/settings").status_code == 200
    assert client.get("/api/settings", headers={"Host": "127.0.0.1:51234"}).status_code == 200
    assert client.get("/api/settings", headers={"Host": "localhost:51234"}).status_code == 200
    # Un site qui fait pointer son nom vers 127.0.0.1 (« DNS rebinding ») : refusé
    assert client.get("/api/settings", headers={"Host": "evil.example.com"}).status_code == 403
    assert client.get("/", headers={"Host": "127.0.0.1.evil.example.com:8000"}).status_code == 403
    # Une action lancée depuis une autre page : refusée ; depuis Pirouette : acceptée
    assert client.post("/api/microsoft/disconnect", headers={"Origin": "https://evil.example.com"}).status_code == 403
    assert client.post("/api/microsoft/disconnect", headers={"Sec-Fetch-Site": "cross-site"}).status_code == 403
    assert client.post("/api/microsoft/disconnect", headers={"Origin": "http://127.0.0.1:51234"}).status_code == 200
    assert client.post("/api/microsoft/disconnect").status_code == 200


def test_updates_only_come_from_pirouette_repositories(tmp_path, monkeypatch):
    monkeypatch.setattr(main, "store", Store(tmp_path))
    client = TestClient(main.app)
    bad = client.post("/api/update/install", json={"url": "https://github.com/quelquun/autre/releases/download/v1/Pirouette-Apple-Silicon.dmg"})
    assert bad.status_code == 400
    assert client.post("/api/update/install", json={"url": "https://objects.githubusercontent.com/x.dmg"}).status_code == 400
