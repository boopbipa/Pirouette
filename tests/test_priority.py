import random
from collections import Counter
from datetime import date

from app import priority

TODAY = date(2026, 11, 12)


def test_the_better_a_question_is_known_the_less_it_comes_back():
    never = None
    failed = {"right": 1, "wrong": 2, "last": False, "date": "2026-11-11"}
    shaky = {"right": 1, "wrong": 1, "last": True, "date": "2026-11-11"}
    solid = {"right": 9, "wrong": 0, "last": True, "date": "2026-11-11"}
    w = lambda s: priority.weight(s, TODAY)  # noqa: E731
    assert w(failed) > w(never) > w(shaky) > w(solid) > 0
    assert priority.rate(never) is None and priority.rate(solid) > 0.9 > priority.rate({"right": 2, "wrong": 0}) > 0.7
    # pas revue depuis longtemps : elle remonte un peu, sans dépasser une question jamais posée
    old = dict(solid, date="2026-08-01")
    assert w(solid) < w(old) < w(never)


def test_the_draw_favours_failed_and_unseen_questions_but_everything_can_come_up():
    entries = ([{"id": f"raté{i}", "stat": {"right": 0, "wrong": 2, "last": False, "date": "2026-11-10"}} for i in range(10)]
               + [{"id": f"neuf{i}", "stat": None} for i in range(10)]
               + [{"id": f"su{i}", "stat": {"right": 8, "wrong": 0, "last": True, "date": "2026-11-10"}} for i in range(80)])
    rng = random.Random(1)
    seen = Counter()
    for _ in range(300):
        for e in priority.pick(entries, 10, rng=rng, today=TODAY):
            seen[e["id"][:2]] += 1
    per_question = {kind: seen[kind] / (10 if kind != "su" else 80) for kind in ("ra", "ne", "su")}
    assert per_question["ra"] > per_question["ne"] > 4 * per_question["su"] > 0  # les sues sortent aussi, mais rarement
    assert len(priority.pick(entries, 500, rng=rng)) == 100 and priority.pick(entries, 0) == []
