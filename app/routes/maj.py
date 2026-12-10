"""Quitter l'app et mises à jour (versions publiques et bêta).

Ces routes viennent de main.py (découpé par domaine). Ce qui reste dans main (le stockage, les fonctions
partagées) est lu par « m.… » au moment de l'appel."""

from __future__ import annotations

from fastapi import HTTPException
from fastapi.responses import StreamingResponse
from pydantic import BaseModel
import asyncio
import json
import os
import threading
from .. import updater

from fastapi import APIRouter

from .. import main as m

router = APIRouter()


@router.post("/api/quit")
async def quit_app(reopen: bool = False) -> dict:
    """Arrête l'app Mac (après une mise à jour). Réponse d'abord, puis arrêt net un instant plus tard : les données
    sont déjà sur le disque, et rien ne peut plus bloquer la fermeture."""
    if os.getenv("PIROUETTE_DESKTOP") != "1":
        raise HTTPException(400, "Seulement dans l'app Mac.")
    if reopen:
        updater.ask_reopen()
    threading.Timer(0.4, lambda: os._exit(0)).start()
    return {"quitting": True}


def _beta() -> dict:
    return m.store.get_settings().get("beta") or {}


@router.get("/api/update")
async def update_check() -> dict:
    beta = _beta()
    token = beta.get("token", "") if beta.get("on") else ""
    return await updater.check(token) | {"desktop": os.getenv("PIROUETTE_DESKTOP") == "1",
                                         "beta": {"on": bool(beta.get("on")), "has_token": bool(beta.get("token"))}}


class BetaIn(BaseModel):
    on: bool
    token: str | None = None  # absent : on garde celui déjà enregistré


@router.put("/api/update/beta")
async def update_beta(body: BetaIn) -> dict:
    """Réglage caché : recevoir les versions bêta (dépôt privé), avec un jeton GitHub en lecture seule."""
    beta = _beta()
    if body.token is not None:
        beta["token"] = body.token.strip()
    beta["on"] = body.on and bool(beta.get("token"))
    m.store.save_settings(beta=beta)
    return {"on": beta["on"], "has_token": bool(beta.get("token"))}


class InstallIn(BaseModel):
    url: str


@router.post("/api/update/install")
async def update_install(body: InstallIn) -> StreamingResponse:
    """Télécharge et prépare la nouvelle version ; elle remplacera l'ancienne quand Pirouette sera quittée."""
    # Seulement les fichiers publiés par Pirouette : son dépôt public, ou celui des bêtas (jamais un autre dépôt GitHub)
    beta_url = body.url.startswith(f"https://api.github.com/repos/{updater.BETA_REPO}/releases/assets/")
    if not beta_url and not body.url.lower().startswith(f"https://github.com/{updater.REPO}/releases/download/".lower()):
        raise HTTPException(400, "Adresse de mise à jour inattendue.")
    token = _beta().get("token", "") if beta_url else ""

    async def events():
        queue: asyncio.Queue = asyncio.Queue()

        async def on_progress(event: dict) -> None:
            await queue.put(event)

        async def run() -> None:
            try:
                await updater.install(body.url, on_progress, token)
                await queue.put({"type": "done"})
            except Exception as exc:  # téléchargement coupé, disque plein, droits…
                await queue.put({"type": "error", "message": f"La mise à jour n'a pas pu se faire : {exc}"})

        task = asyncio.create_task(run())
        try:
            while True:
                event = await queue.get()
                yield json.dumps(event, ensure_ascii=False) + "\n"
                if event["type"] in {"done", "error"}:
                    break
            await task
        finally:
            if not task.done():  # « Annuler » (la page a coupé la connexion) : on arrête la création, rien n'est gardé
                task.cancel()

    return StreamingResponse(events(), media_type="application/x-ndjson")
