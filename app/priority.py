"""Quelles questions de quiz poser en premier : chaque question a un taux de réussite, et plus il est haut, moins
elle repasse. Pas de date de retour (il y a souvent trop de questions pour toutes les voir) : un tirage au sort où
les questions ratées ou jamais vues ont beaucoup plus de chances de sortir que celles qu'on réussit toujours.

Poids d'une question (sa « part » dans le tirage) :
- ratée la dernière fois : 4 (et un peu plus si elle a souvent été ratée) ;
- jamais posée : 3 ;
- sinon, de 2,75 (taux de réussite proche de 0) à 0,25 (proche de 100 %), avec un petit bonus si elle n'a pas été
  posée depuis longtemps.

Le taux compte les réponses justes et fausses, avec une réponse juste et une fausse d'avance : une seule bonne
réponse ne fait pas d'une question une question « sue » (2 justes sur 2 → 75 %, 9 sur 10 → 83 %).

La même règle est écrite en JavaScript pour le tirage d'un quiz (static/js/09-quiz.js)."""

from __future__ import annotations

import random
from datetime import date


def rate(stat: dict | None) -> float | None:
    """Le taux de réussite (0 à 1), lissé ; None si la question n'a jamais été posée."""
    if not stat or not (stat.get("right", 0) + stat.get("wrong", 0)):
        return None
    return (stat.get("right", 0) + 1) / (stat.get("right", 0) + stat.get("wrong", 0) + 2)


def weight(stat: dict | None, today: date | None = None) -> float:
    known = rate(stat)
    if known is None:
        return 3.0
    if stat.get("last") is False:
        return 4.0 + min(1.0, 0.25 * stat.get("wrong", 0))
    value = 0.25 + 2.5 * (1 - known)
    try:
        days = ((today or date.today()) - date.fromisoformat(str(stat.get("date") or "")[:10])).days
    except ValueError:
        days = 30
    return value + min(0.5, max(0, days) / 60)


def pick(entries: list, count: int, stat_of=lambda e: e.get("stat"), rng: random.Random | None = None,
         today: date | None = None) -> list:
    """Tire `count` éléments sans remise, chacun avec une chance proportionnelle à son poids. L'ordre rendu est
    celui du tirage (les plus prioritaires ont tendance à sortir en premier)."""
    rng = rng or random
    if count <= 0:
        return []
    keyed = [(rng.random() ** (1 / weight(stat_of(e), today)), i, e) for i, e in enumerate(entries)]
    keyed.sort(key=lambda k: (-k[0], k[1]))
    return [e for _, _, e in keyed[:count]]
