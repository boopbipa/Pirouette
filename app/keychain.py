"""Les secrets de Pirouette (jeton Microsoft, clé Claude, jeton des versions bêta) dans le Trousseau du Mac, au lieu
du fichier de réglages : chiffrés avec la session de l'utilisateur, absents des sauvegardes et des copies du dossier.

Un seul élément du Trousseau (service « fr.pirouette.app »), qui contient les secrets en JSON (encodé en base64 :
du texte simple, que l'outil `security` rend tel quel). On passe par /usr/bin/security, présent sur tous les Mac :
aucune fenêtre d'autorisation, puisque c'est lui qui a créé l'élément. Seulement dans l'app Mac ; ailleurs (Windows,
tests, lancement depuis le code), les secrets restent dans settings.json, comme avant."""

from __future__ import annotations

import base64
import hashlib
import json
import os
import subprocess
import sys
from pathlib import Path

SERVICE = "fr.pirouette.app"
SECURITY = "/usr/bin/security"
NOT_FOUND = 44  # code de retour de `security` quand l'élément n'existe pas
LAST = {"error": ""}  # la dernière erreur d'écriture, pour comprendre un refus (tests, journal)


def enabled() -> bool:
    """Dans l'app Mac (ou, pour les tests sur Mac, avec un trousseau à part dans PIROUETTE_KEYCHAIN)."""
    if sys.platform != "darwin" or not Path(SECURITY).exists():
        return False
    return os.getenv("PIROUETTE_DESKTOP") == "1" or bool(os.getenv("PIROUETTE_KEYCHAIN"))


def _where() -> list[str]:
    path = os.getenv("PIROUETTE_KEYCHAIN")
    return [path] if path else []


def account(root: Path) -> str:
    """Un élément par dossier de données : une Pirouette lancée sur un autre dossier (tests) ne touche pas aux vrais."""
    return "secrets-" + hashlib.sha1(str(Path(root).resolve()).encode()).hexdigest()[:10]


def read(root: Path) -> dict | None:
    """Les secrets enregistrés ({} s'il n'y en a pas), ou None si le Trousseau ne répond pas (verrouillé, erreur)."""
    try:
        done = subprocess.run([SECURITY, "find-generic-password", "-a", account(root), "-s", SERVICE, "-w", *_where()],
                              capture_output=True, text=True, timeout=15)
    except (OSError, subprocess.SubprocessError):
        return None
    if done.returncode == NOT_FOUND:
        return {}
    if done.returncode != 0:
        return None
    try:
        data = json.loads(base64.b64decode(done.stdout.strip()).decode("utf-8"))
    except (ValueError, UnicodeDecodeError):
        return None
    return data if isinstance(data, dict) else None


def write(root: Path, secrets: dict) -> bool:
    """Enregistre (ou efface, si vide) les secrets. Vrai seulement si on les relit ensuite à l'identique."""
    name = account(root)
    try:
        if not secrets:
            subprocess.run([SECURITY, "delete-generic-password", "-a", name, "-s", SERVICE, *_where()],
                           capture_output=True, timeout=15)
            return read(root) == {}
        value = base64.b64encode(json.dumps(secrets, ensure_ascii=False, sort_keys=True).encode("utf-8")).decode("ascii")
        # En argument (le mode « security -i », par l'entrée standard, n'a pas marché sur les Mac de test). Le secret
        # n'est visible qu'un instant, et seulement des programmes de cette session, qui peuvent de toute façon le
        # demander au Trousseau.
        done = subprocess.run([SECURITY, "add-generic-password", "-U", "-a", name, "-s", SERVICE, "-w", value, *_where()],
                              capture_output=True, text=True, timeout=15)
        LAST["error"] = "" if done.returncode == 0 else f"security a répondu {done.returncode} : {done.stderr.strip()[:200]}"
    except (OSError, subprocess.SubprocessError) as exc:
        LAST["error"] = repr(exc)
        return False
    back = read(root)
    if back != secrets and not LAST["error"]:
        LAST["error"] = "le Trousseau ne répond pas" if back is None else "le Trousseau a rendu autre chose que ce qui a été écrit"
    return back == secrets
