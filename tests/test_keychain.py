import json
import subprocess
import sys

import pytest

from app import keychain
from app.storage import Store


class FakeKeychain:
    def __init__(self, works=True):
        self.items, self.works = {}, works

    def enabled(self):
        return True

    def read(self, root):
        return dict(self.items) if self.works else None

    def write(self, root, secrets):
        if self.works:
            self.items = dict(secrets)
        return self.works


def _fake(monkeypatch, fake):
    for name in ("enabled", "read", "write"):
        monkeypatch.setattr(keychain, name, getattr(fake, name))


def test_secrets_move_from_the_settings_file_to_the_keychain(tmp_path, monkeypatch):
    Store(tmp_path).save_settings(anthropic_api_key="sk-secret", microsoft={"refresh_token": "r"}, daily_size=20)
    on_disk = lambda: json.loads((tmp_path / "settings.json").read_text())  # noqa: E731
    assert on_disk()["anthropic_api_key"] == "sk-secret"  # sans Trousseau (Windows, tests) : dans le fichier
    fake = FakeKeychain()
    _fake(monkeypatch, fake)
    store = Store(tmp_path)  # l'app Mac : au premier lancement, les secrets passent dans le Trousseau
    settings = store.get_settings()
    assert settings["anthropic_api_key"] == "sk-secret" and settings["microsoft"] == {"refresh_token": "r"} and settings["daily_size"] == 20
    assert on_disk() == {"daily_size": 20} and fake.items["anthropic_api_key"] == "sk-secret"
    store.save_settings(beta={"on": True, "token": "github_pat_x"}, daily_size=30)
    assert on_disk() == {"daily_size": 30} and fake.items["beta"]["token"] == "github_pat_x"
    store.save_settings(microsoft={})  # déconnexion : effacé du Trousseau
    assert not fake.items.get("microsoft") and not Store(tmp_path).get_settings().get("microsoft")
    # Un réglage ordinaire ne réécrit pas le Trousseau (un autre programme de Pirouette n'écrase pas un jeton plus récent)
    fake.items["beta"] = {"on": True, "token": "plus-récent"}
    store.save_settings(daily_size=10)
    assert fake.items["beta"]["token"] == "plus-récent"


def test_a_keychain_that_refuses_never_loses_a_secret(tmp_path, monkeypatch):
    Store(tmp_path).save_settings(anthropic_api_key="sk-secret")
    _fake(monkeypatch, FakeKeychain(works=False))
    store = Store(tmp_path)
    assert store.get_settings()["anthropic_api_key"] == "sk-secret"  # resté dans le fichier
    store.save_settings(microsoft={"refresh_token": "r"})
    assert json.loads((tmp_path / "settings.json").read_text())["microsoft"] == {"refresh_token": "r"}


@pytest.mark.skipif(sys.platform != "darwin", reason="le vrai Trousseau : seulement sur Mac")
def test_the_real_mac_keychain_round_trip(tmp_path, monkeypatch):
    path = tmp_path / "essai.keychain-db"
    subprocess.run(["security", "create-keychain", "-p", "essai", str(path)], check=True)
    try:
        subprocess.run(["security", "unlock-keychain", "-p", "essai", str(path)], check=True)
        monkeypatch.setenv("PIROUETTE_KEYCHAIN", str(path))
        assert keychain.enabled() and keychain.read(tmp_path) == {}
        secrets = {"anthropic_api_key": "sk-é", "microsoft": {"refresh_token": "r" * 3000, "account": "élève@école.fr"}}
        assert keychain.write(tmp_path, secrets), keychain.LAST["error"]
        assert keychain.read(tmp_path) == secrets
        assert keychain.write(tmp_path, {"beta": {"token": "t"}}) and keychain.read(tmp_path) == {"beta": {"token": "t"}}
        assert keychain.write(tmp_path, {}) and keychain.read(tmp_path) == {}
    finally:
        subprocess.run(["security", "delete-keychain", str(path)], capture_output=True)
