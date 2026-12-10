"""Répétition espacée des flashcards : l'algorithme FSRS (celui d'Anki aujourd'hui).

Après chaque carte, on dit si on la savait. FSRS garde pour chaque carte deux nombres : sa **stabilité** (en jours :
le temps au bout duquel on a encore 9 chances sur 10 de s'en souvenir) et sa **difficulté** (de 1 à 10). La carte
revient quand la probabilité de s'en souvenir tombe à 90 % : au bout de « stabilité » jours. Une carte sue voit sa
stabilité grandir (d'autant plus qu'elle était facile et qu'on l'a revue tard) ; une carte oubliée revient le jour
même et repart d'une stabilité plus courte.

Champs d'une carte : `status` (new / review / known), `stability`, `difficulty`, `interval` (jours), `due` (date à
laquelle la reposer), `lapses` (fois où elle a été oubliée), `reviews`, `last_reviewed`, `last_rating`. Les cartes
d'avant FSRS (`interval` et `ease`, sans `stability`) sont converties à leur prochaine révision.

La même chose est écrite en JavaScript pour le téléphone (web/app.js) : tests/test_srs.py vérifie qu'elles s'accordent.
"""

from __future__ import annotations

import math
from datetime import date, datetime, timedelta

RATINGS = ("again", "hard", "good", "easy")
START_EASE = 2.5         # (cartes d'avant FSRS : leur « ease » sert à estimer la difficulté)
MAX_INTERVAL = 365
NEW_PER_DAY = 20         # nouvelles cartes proposées au plus chaque jour dans la révision du jour
LEGACY_INTERVAL = 3      # carte « apprise » avant la répétition espacée : reposée 3 jours après la dernière révision
# Les paramètres par défaut de FSRS-4.5 (ajustés sur des millions de révisions d'Anki)
W = (0.4872, 1.4003, 3.7145, 13.8206, 5.1618, 1.2298, 0.8975, 0.031, 1.6474, 0.1367, 1.0461, 2.1072, 0.0793, 0.3246,
     1.587, 0.2272, 2.8755)
DECAY, FACTOR = -0.5, 19 / 81   # la courbe de l'oubli : R(t) = (1 + FACTOR · t / S) ^ DECAY, qui vaut 0,9 quand t = S
RETENTION = 0.9          # on repose la carte quand il reste 90 % de chances de s'en souvenir


def _parse_day(value: str | None) -> date | None:
    if not value:
        return None
    try:
        return datetime.fromisoformat(value).date()
    except ValueError:
        return None


def due_date(card: dict, today: date) -> date:
    """Quand reposer la carte. Nouvelle ou à revoir : maintenant."""
    due = _parse_day(card.get("due"))
    if due:
        return due
    if card.get("status") == "known":
        last = _parse_day(card.get("last_reviewed")) or today
        return last + timedelta(days=LEGACY_INTERVAL)
    return today


def is_new(card: dict) -> bool:
    return not card.get("reviews")


def is_due(card: dict, today: date) -> bool:
    return due_date(card, today) <= today


def _clamp(d: float) -> float:
    return min(10.0, max(1.0, d))


def memory(card: dict) -> tuple[float, float] | None:
    """(stabilité, difficulté) de la carte, ou None si elle n'a jamais été vue. Une carte d'avant FSRS est convertie :
    son intervalle devient sa stabilité, son « ease » sa difficulté."""
    if not card.get("reviews"):
        return None
    if card.get("stability") is not None:
        return float(card["stability"]), float(card.get("difficulty") or W[4])
    interval = card.get("interval")
    if interval is None:
        interval = LEGACY_INTERVAL if card.get("status") == "known" else 0
    return max(0.5, float(interval)), _clamp(5 + (START_EASE - float(card.get("ease", START_EASE))) * 4)


def retrievability(card: dict, today: date) -> float:
    """La probabilité (0 à 1) de se souvenir de la carte aujourd'hui. 0 pour une carte jamais vue."""
    state = memory(card)
    if state is None:
        return 0.0
    last = _parse_day(card.get("last_reviewed")) or today
    return (1 + FACTOR * max(0, (today - last).days) / state[0]) ** DECAY


def _after(card: dict, rating: str, today: date) -> tuple[float, float]:
    """(stabilité, difficulté) après cette réponse."""
    g = RATINGS.index(rating) + 1
    state = memory(card)
    if state is None:  # première fois
        return W[g - 1], _clamp(W[4] - (g - 3) * W[5])
    s, d = state
    r = retrievability(card, today)
    new_d = _clamp(W[7] * W[4] + (1 - W[7]) * (d - W[6] * (g - 3)))
    if g == 1:  # oubliée : une stabilité plus courte (jamais plus longue qu'avant)
        new_s = min(s, W[11] * d ** -W[12] * ((s + 1) ** W[13] - 1) * math.exp(W[14] * (1 - r)))
    else:
        new_s = s * (1 + math.exp(W[8]) * (11 - d) * s ** -W[9] * (math.exp(W[10] * (1 - r)) - 1)
                     * (W[15] if g == 2 else 1) * (W[16] if g == 4 else 1))
    return max(0.1, new_s), new_d


def _days(stability: float) -> int:
    """Dans combien de jours la carte retombe à 90 % : sa stabilité, arrondie."""
    return max(1, min(MAX_INTERVAL, round(stability / FACTOR * (RETENTION ** (1 / DECAY) - 1))))


def _intervals(card: dict, today: date | None = None) -> dict[str, int]:
    today = today or date.today()
    hard, good, easy = (_days(_after(card, r, today)[0]) for r in ("hard", "good", "easy"))
    good = max(good, hard)
    return {"again": 0, "hard": hard, "good": good, "easy": max(easy, good)}


def preview(card: dict, today: date | None = None) -> dict[str, int]:
    """Dans combien de jours la carte reviendra, selon la réponse (pour l'afficher sur les boutons)."""
    return _intervals(card, today)


def exam_cap(days: int, today: date, exam: date | None) -> int:
    """Semaine des partiels : la carte doit revenir avant. À l'approche (2 semaines), les rappels se resserrent
    pour que tout soit revu plusieurs fois ; pendant la semaine, chaque jour."""
    if exam is None or days <= 0:
        return days
    left = (exam - today).days
    if left <= 0:
        return 1 if left > -7 else days  # semaine en cours : tous les jours ; passée : plus de contrainte
    if left <= 14:
        return min(days, max(1, round(left / 3)))
    return min(days, left - 1)


def schedule(card: dict, rating: str, now: datetime | None = None, exam: date | None = None) -> dict:
    """Met à jour la carte après une réponse. Renvoie la carte. `exam` : début de la semaine des partiels."""
    if rating not in RATINGS:
        raise ValueError(rating)
    now = now or datetime.now()
    today = now.date()
    stability, difficulty = _after(card, rating, today)
    days = exam_cap(_intervals(card, today)[rating], today, exam)
    if rating == "again":
        card["lapses"] = card.get("lapses", 0) + (0 if is_new(card) else 1)
    card.update(
        status="review" if rating == "again" else "known",
        stability=round(stability, 4),
        difficulty=round(difficulty, 4),
        interval=days,
        due=(today + timedelta(days=days)).isoformat(),
        reviews=card.get("reviews", 0) + 1,
        last_reviewed=now.isoformat(timespec="seconds"),
        last_rating=rating,
    )
    return card


def is_weak(card: dict) -> bool:
    """À retravailler : ratée à la dernière révision. Une fois sue, elle sort de la liste (si elle a souvent été
    oubliée, ses intervalles restent plus courts : elle revient plus tôt dans les révisions normales)."""
    if not card.get("reviews"):
        return False
    rating = card.get("last_rating")
    return rating == "again" or (rating is None and card.get("status") == "review")  # cartes d'avant : « à revoir »


def weakness(card: dict) -> tuple:
    """Pour trier les points faibles : les plus oubliées d'abord."""
    return (-card.get("lapses", 0), -(memory(card) or (0, 0))[1], card.get("last_reviewed") or "")
