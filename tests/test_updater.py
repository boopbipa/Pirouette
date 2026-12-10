from pathlib import Path

import httpx
import pytest
from fastapi.testclient import TestClient

from app import __version__, main, updater
from app.storage import Store

REAL_CLIENT = httpx.AsyncClient


def test_versions_and_script():
    assert updater.parse_version("v0.17.0") < updater.parse_version("0.18.0") < updater.parse_version("1.0")
    assert updater.parse_version("0.10.0") > updater.parse_version("0.9.9")
    script = updater.swap_script(Path("/Applications/Pirouette.app"), Path("/Applications/Pirouette.app.nouvelle"))
    assert "while app_ouverte '/Applications/Pirouette.app/Contents/MacOS/'" in script
    # Le Pirouette sans fenêtre de l'app Claude (--mcp) et le rappel n'empêchent pas la mise à jour : arrêtés au remplacement
    assert "grep -v -e ' --mcp' -e ' --remind'" in script and "kill $pids" in script
    assert "open " not in script  # l'app ne se relance pas toute seule : l'utilisateur la rouvre
    assert "mv '/Applications/Pirouette.app.nouvelle' '/Applications/Pirouette.app'" in script
    assert updater.app_bundle() is None  # pas l'app empaquetée : pas d'installation automatique
    assert updater.pending_app() is None


def test_pending_app(tmp_path):
    bundle = tmp_path / "Pirouette.app"
    assert updater.pending_app(bundle) is None
    (tmp_path / "Pirouette.app.nouvelle" / "Contents").mkdir(parents=True)
    assert updater.pending_app(bundle) == tmp_path / "Pirouette.app.nouvelle"


@pytest.fixture
def client(tmp_path, monkeypatch):
    monkeypatch.setattr(main, "store", Store(tmp_path))
    return TestClient(main.app)


def fake_github(monkeypatch, status, payload=None):
    def handler(request):
        return httpx.Response(status, json=payload or {})
    def patched(*args, **kwargs):
        kwargs["transport"] = httpx.MockTransport(handler)
        return REAL_CLIENT(*args, **kwargs)
    monkeypatch.setattr(updater.httpx, "AsyncClient", patched)


def test_update_check(client, monkeypatch):
    fake_github(monkeypatch, 200, {"tag_name": "v99.0.0", "html_url": "https://github.com/x/releases/v99.0.0", "assets": [
        {"name": updater.asset_name(), "browser_download_url": "https://github.com/x/Pirouette.dmg"}]})
    info = client.get("/api/update").json()
    assert info["available"] and info["latest"] == "99.0.0" and info["current"] == __version__
    assert info["url"] == "https://github.com/x/Pirouette.dmg" and info["can_install"] is False

    fake_github(monkeypatch, 200, {"tag_name": f"v{__version__}", "assets": []})
    assert client.get("/api/update").json()["available"] is False
    fake_github(monkeypatch, 404)
    assert client.get("/api/update").json()["error"] == "private"
    assert client.post("/api/update/install", json={"url": "https://exemple.com/x.dmg"}).status_code == 400


def test_quit_stops_the_desktop_app(client, monkeypatch):
    started = []
    monkeypatch.setattr(main.threading, "Timer", lambda delay, fn: type("T", (), {"start": lambda self: started.append(delay)})())
    monkeypatch.delenv("PIROUETTE_DESKTOP", raising=False)
    assert client.post("/api/quit").status_code == 400 and not started  # pas dans un navigateur
    monkeypatch.setenv("PIROUETTE_DESKTOP", "1")
    assert client.post("/api/quit").json() == {"quitting": True} and started == [0.4]


def test_swap_waits_for_the_window_only(tmp_path):
    """Pour de vrai : l'app ouverte bloque le remplacement ; le Pirouette de l'app Claude (--mcp) ne le bloque pas
    et il est arrêté quand l'app est fermée."""
    import shutil
    import subprocess
    import time

    if not shutil.which("ps") or not shutil.which("bash"):
        pytest.skip("ps et bash nécessaires")
    bundle, new_app = tmp_path / "Pirouette.app", tmp_path / "Pirouette.app.nouvelle"
    (bundle / "Contents" / "MacOS").mkdir(parents=True)
    (new_app / "Contents").mkdir(parents=True)
    (new_app / "Contents" / "version").write_text("nouvelle")
    # Un faux Pirouette : un petit script rangé dans l'app (sa ligne de commande contient le chemin de l'app)
    program = bundle / "Contents" / "MacOS" / "Pirouette"
    program.write_text("#!/bin/bash\nsleep 60 &\nwait\n")
    program.chmod(0o755)

    def launch(*extra):
        return subprocess.Popen([str(program), *extra])

    window, claude = launch(), launch("--mcp")
    time.sleep(1)  # le temps que les deux programmes démarrent
    script = tmp_path / "remplacer.sh"
    script.write_text(updater.swap_script(bundle, new_app))
    swap = subprocess.Popen(["bash", str(script)])
    try:
        time.sleep(2.5)
        assert swap.poll() is None and not (bundle / "Contents" / "version").exists()  # fenêtre ouverte : on attend
        window.terminate()
        window.wait(timeout=10)
        swap.wait(timeout=20)
        assert (bundle / "Contents" / "version").read_text() == "nouvelle"
        assert claude.wait(timeout=10) is not None  # le Pirouette de l'app Claude a été arrêté
        assert not new_app.exists() and not (tmp_path / "Pirouette.app.ancienne").exists()
    finally:
        for proc in (window, claude, swap):
            if proc.poll() is None:
                proc.kill()


def test_beta_versions_sort_before_their_final_version():
    k = updater.version_key
    assert k("0.93.0") < k("0.94.0-beta.3") < k("0.94.0-beta.12") < k("v0.94.0") < k("0.94.1-beta.1")


def test_betas_come_from_the_private_repo_only_with_a_token(monkeypatch):
    import asyncio

    class Response:
        def __init__(self, data, status=200):
            self._data, self.status_code = data, status

        def json(self):
            return self._data

        def raise_for_status(self):
            pass

    calls = []

    class Client:
        def __init__(self, *a, **k):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, *a):
            return False

        async def get(self, url, params=None, headers=None):
            calls.append((url, (headers or {}).get("Authorization")))
            if "releases/latest" in url:
                return Response({"tag_name": "v0.93.0", "assets": [{"name": updater.asset_name(), "browser_download_url": "https://github.com/x.dmg"}]})
            return Response([{"tag_name": "v0.94.0-beta.4", "assets": [{"name": updater.asset_name(), "url": "https://api.github.com/repos/boopbipa/Quizz-AI/releases/assets/9"}]},
                             {"tag_name": "v0.94.0-beta.2", "assets": [{"name": updater.asset_name(), "url": "u"}]}])

    monkeypatch.setattr(updater.httpx, "AsyncClient", Client)
    monkeypatch.setattr(updater, "__version__", "0.93.0")
    monkeypatch.setattr(updater, "WINDOWS", False)
    plain = asyncio.run(updater.check())
    assert plain["latest"] == "0.93.0" and not plain["available"] and len(calls) == 1
    beta = asyncio.run(updater.check("jeton"))
    assert beta["latest"] == "0.94.0-beta.4" and beta["available"] and beta["beta"]
    assert beta["url"].startswith("https://api.github.com/repos/boopbipa/Quizz-AI/") and calls[-1][1] == "Bearer jeton"


def test_an_update_signed_by_someone_else_is_refused(tmp_path, monkeypatch):
    calls = []

    def run(command, **kwargs):
        calls.append(command)
        class Done:
            stdout, stderr, returncode = "", "", 0
        done = Done()
        if command[:2] == ["codesign", "-d"]:
            done.stderr = 'designated => identifier "fr.pirouette.app" and certificate leaf = H"abc"'
        elif "autre" in command[-1]:
            done.returncode = 3
        return done

    monkeypatch.setattr(updater.subprocess, "run", run)
    assert updater.signature_problem(tmp_path / "Pirouette.app", tmp_path / "Pirouette.app.nouvelle") is None
    assert calls[-1][3] == '-R=identifier "fr.pirouette.app" and certificate leaf = H"abc"'
    assert "pas signée par Pirouette" in updater.signature_problem(tmp_path / "Pirouette.app", tmp_path / "autre.app")
