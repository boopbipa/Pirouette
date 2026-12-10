from datetime import date, datetime, timedelta

from fastapi.testclient import TestClient

from app import main, revplan
from app.storage import Store


class FakeCalendar:
    """Le Calendrier du Mac, pour les tests : des événements qu'on peut déplacer ou supprimer « à la main »."""

    def __init__(self):
        self.items, self.n = {}, 0

    def events(self, start, end):
        return [{"id": i, "key": revplan.key_in(e["notes"]), "title": e["title"], "notes": e["notes"], "start": e["start"], "end": e["end"]}
                for i, e in self.items.items() if start.isoformat() <= e["start"].date().isoformat() < end.isoformat()]

    def create(self, slot):
        self.n += 1
        self.items[str(self.n)] = {"title": slot.title, "notes": slot.notes, "start": slot.start, "end": slot.end}
        return str(self.n)

    def retitle(self, event_id, title):
        self.items[event_id]["title"] = title

    def move(self, event_id, start, end):
        self.items[event_id]["start"], self.items[event_id]["end"] = start, end

    def resize(self, event_id, end):
        self.items[event_id]["end"] = end

    def renote(self, event_id, notes):
        self.items[event_id]["notes"] = notes

    def delete(self, event_id):
        self.items.pop(event_id, None)

    def by_key(self, key):
        return next((i, e) for i, e in self.items.items() if revplan.key_in(e["notes"]) == key)


def test_placed_at_the_chosen_hour_after_classes():
    now = datetime(2026, 11, 9, 8, 0)
    items = [{"course_id": "a" * 12, "file_id": "b" * 8, "day": "2026-11-09", "course": "Neuro", "title": "CM1", "minutes": 12, "reason": "J+1"},
             {"course_id": "c" * 12, "file_id": "d" * 8, "day": "2026-11-09", "course": "Psycho", "title": "CM2", "minutes": 4, "reason": "J+3"}]
    busy = [(datetime(2026, 11, 9, 17, 30), datetime(2026, 11, 9, 19, 0))]
    a, b = revplan.place(items, busy, "18:00", now)
    assert a.start == datetime(2026, 11, 9, 19, 5) and a.end == datetime(2026, 11, 9, 19, 15)
    assert b.start == datetime(2026, 11, 9, 19, 20) and (b.end - b.start) == timedelta(minutes=5)
    assert revplan.key_in(a.notes) == a.key


def _setup(tmp_path, monkeypatch, mode="detail"):
    store = Store(tmp_path)
    monkeypatch.setattr(main, "store", store)
    # Pas de mise à jour en arrière-plan vers le vrai Calendrier (sur le Mac des tests, elle attendrait une autorisation)
    monkeypatch.setattr(main, "_calendar_soon", lambda: None)
    course = store.create_course("Neurosciences")
    store.add_file(course["id"], "CM1.pdf", b"%PDF", "texte")
    store.add_card(course["id"], "Q", "R")
    fid = store.get_course(course["id"])["files"][0]["id"]
    state = main._calendar_state()
    state["enabled"] = True
    state["mode"] = mode
    main._calendar_save(state)
    return store, course["id"], fid


def test_sync_creates_marks_done_and_respects_moves(tmp_path, monkeypatch):
    store, cid, fid = _setup(tmp_path, monkeypatch)
    cal = FakeCalendar()
    today = date.today()
    now = datetime.combine(today, datetime.min.time()) + timedelta(hours=9)
    main._calendar_sync(now, cal)
    key = revplan.key_of(cid, fid, today.isoformat())
    event_id, event = cal.by_key(key)
    assert event["title"] == "Réviser Neurosciences" and event["start"].hour == 18
    # Tu la déplaces à 21 h : Pirouette ne la remet pas à 18 h
    event["start"] = event["start"].replace(hour=21)
    main._calendar_sync(now, cal)
    assert cal.by_key(key)[1]["start"].hour == 21 and len(cal.items) == 1
    # Faite : cochée, et la suivante (J+1) est ajoutée
    TestClient(main.app).post(f"/api/revisions/{cid}/{fid}/done", json={"score": 1})
    main._calendar_sync(now, cal)
    assert cal.by_key(key)[1]["title"].startswith("✓ ")
    assert cal.by_key(revplan.key_of(cid, fid, (today + timedelta(days=1)).isoformat()))


def test_deleting_a_revision_postpones_it_to_tomorrow(tmp_path, monkeypatch):
    store, cid, fid = _setup(tmp_path, monkeypatch)
    cal = FakeCalendar()
    today = date.today()
    now = datetime.combine(today, datetime.min.time()) + timedelta(hours=9)
    main._calendar_sync(now, cal)
    key = revplan.key_of(cid, fid, today.isoformat())
    cal.delete(cal.by_key(key)[0])
    state = main._calendar_sync(now, cal)
    assert state["postponed"] == 1
    assert store.get_course(cid)["files"][0]["rev"]["due"] == (today + timedelta(days=1)).isoformat()
    assert not any(revplan.key_in(e["notes"]) == key for e in cal.items.values())  # pas recréée
    assert cal.by_key(revplan.key_of(cid, fid, (today + timedelta(days=1)).isoformat()))


def test_a_deleted_calendar_is_not_a_mass_postponement(tmp_path, monkeypatch):
    store, cid, fid = _setup(tmp_path, monkeypatch)
    for name in ("CM2.pdf", "CM3.pdf", "CM4.pdf"):
        store.add_file(cid, name, b"%PDF", "texte")
    cal = FakeCalendar()
    now = datetime.combine(date.today(), datetime.min.time()) + timedelta(hours=9)
    main._calendar_sync(now, cal)
    assert len(cal.items) == 4
    cal.items.clear()
    state = main._calendar_sync(now, cal)
    assert state["postponed"] == 0 and len(cal.items) == 4


def test_calendar_settings(tmp_path, monkeypatch):
    from app import apple_calendar
    store = Store(tmp_path)
    monkeypatch.setattr(main, "store", store)
    monkeypatch.setattr(apple_calendar, "available", lambda: False)  # (sur le Mac des tests : pas de vrai Calendrier)
    client = TestClient(main.app)
    view = client.put("/api/calendar", json={"hour": "19:30"}).json()
    assert view["hour"] == "19:30" and not view["enabled"] and view["available"] is False
    assert client.put("/api/calendar", json={"hour": "25:00"}).status_code == 400
    view = client.put("/api/calendar", json={"enabled": True}).json()
    assert view["enabled"] and "pas disponible" in view["error"]


def test_moving_a_revision_to_another_day_moves_it_in_pirouette(tmp_path, monkeypatch):
    store, cid, fid = _setup(tmp_path, monkeypatch)
    cal = FakeCalendar()
    today = date.today()
    now = datetime.combine(today, datetime.min.time()) + timedelta(hours=9)
    main._calendar_sync(now, cal)
    event_id, event = cal.by_key(revplan.key_of(cid, fid, today.isoformat()))
    later = today + timedelta(days=2)
    event["start"] = datetime.combine(later, datetime.min.time()) + timedelta(hours=20)
    event["title"] = "Neuro avant le sport"  # renommée aussi
    state = main._calendar_sync(now, cal)
    assert state["moved"] == 1 and len(cal.items) == 1  # pas de doublon
    assert store.get_course(cid)["files"][0]["rev"]["due"] == later.isoformat()  # l'accueil et le planning suivent
    assert revplan.key_in(cal.items[event_id]["notes"]) == revplan.key_of(cid, fid, later.isoformat())
    assert cal.items[event_id]["title"] == "Neuro avant le sport"  # ton titre est gardé
    # Le lendemain : toujours un seul événement, au jour choisi
    main._calendar_sync(now + timedelta(days=1), cal)
    assert len(cal.items) == 1 and cal.items[event_id]["start"].date() == later


def test_durations_both_ways(tmp_path, monkeypatch):
    store, cid, fid = _setup(tmp_path, monkeypatch)
    cal = FakeCalendar()
    today = date.today()
    now = datetime.combine(today, datetime.min.time()) + timedelta(hours=9)
    client = TestClient(main.app)
    client.put("/api/rev-minutes", json={"minutes": 20})  # toutes les révisions : 20 min
    main._calendar_sync(now, cal)
    event_id, event = cal.by_key(revplan.key_of(cid, fid, today.isoformat()))
    assert event["end"] - event["start"] == timedelta(minutes=20)
    client.put(f"/api/courses/{cid}/rev-minutes", json={"minutes": 30})  # cette matière : 30 min
    main._calendar_sync(now, cal)
    assert cal.items[event_id]["end"] - cal.items[event_id]["start"] == timedelta(minutes=30)
    # Étirée dans Pirouette (planning) : l'agenda suit
    client.put(f"/api/revisions/{cid}/{fid}/minutes", json={"minutes": 45, "day": today.isoformat()})
    main._calendar_sync(now, cal)
    assert cal.items[event_id]["end"] - cal.items[event_id]["start"] == timedelta(minutes=45)
    # Étirée dans Calendrier : Pirouette suit (et le quiz s'allonge)
    cal.items[event_id]["end"] = cal.items[event_id]["start"] + timedelta(minutes=60)
    main._calendar_sync(now, cal)
    assert store.get_course(cid)["files"][0]["rev"]["len"] == {"day": today.isoformat(), "minutes": 60}
    assert main._revisions(today, now)["today"][0]["minutes"] == 60
    main._calendar_sync(now, cal)
    assert cal.items[event_id]["end"] - cal.items[event_id]["start"] == timedelta(minutes=60)


def test_moving_in_pirouette_and_in_calendar(tmp_path, monkeypatch):
    store, cid, fid = _setup(tmp_path, monkeypatch)
    cal = FakeCalendar()
    today = date.today()
    now = datetime.combine(today, datetime.min.time()) + timedelta(hours=9)
    client = TestClient(main.app)
    main._calendar_sync(now, cal)
    event_id, event = cal.by_key(revplan.key_of(cid, fid, today.isoformat()))
    # Déplacée dans le planning de Pirouette : à 20 h 30 le surlendemain → l'agenda suit (un seul événement)
    later = today + timedelta(days=2)
    r = client.put(f"/api/revisions/{cid}/{fid}/move", json={"from_day": today.isoformat(), "day": later.isoformat(), "time": "20:30"})
    assert r.status_code == 200
    main._calendar_sync(now, cal)
    assert len(cal.items) == 1
    _, event = cal.by_key(revplan.key_of(cid, fid, later.isoformat()))
    assert event["start"] == datetime.combine(later, datetime.min.time()) + timedelta(hours=20, minutes=30)
    assert store.get_course(cid)["files"][0]["rev"]["due"] == later.isoformat()
    # Déplacée à 7 h dans Calendrier : Pirouette garde 7 h
    event_id, event = cal.by_key(revplan.key_of(cid, fid, later.isoformat()))
    length = event["end"] - event["start"]
    event["start"] = datetime.combine(later, datetime.min.time()) + timedelta(hours=7)
    event["end"] = event["start"] + length
    main._calendar_sync(now, cal)
    assert store.get_course(cid)["files"][0]["rev"]["at"] == {"day": later.isoformat(), "time": "07:00"}
    main._calendar_sync(now, cal)
    assert cal.items[event_id]["start"].hour == 7 and len(cal.items) == 1
    week = client.get(f"/api/agenda/week?start={later.isoformat()}").json()
    assert any(r["start"].endswith("07:00") for r in week["revisions"].get(later.isoformat(), []))
    assert client.put(f"/api/revisions/{cid}/{fid}/move", json={"from_day": later.isoformat(), "day": "2000-01-01", "time": "10:00"}).status_code == 400


def test_a_missed_revision_moves_its_event_instead_of_duplicating_it(tmp_path, monkeypatch):
    store, cid, fid = _setup(tmp_path, monkeypatch)
    cal = FakeCalendar()
    today = date.today()
    main._calendar_sync(datetime.combine(today, datetime.min.time()) + timedelta(hours=9), cal)
    assert len(cal.items) == 1
    # Pas faite : le lendemain, elle est en retard ; son événement part au nouveau jour (pas de second événement)
    tomorrow = today + timedelta(days=1)
    main._calendar_sync(datetime.combine(tomorrow, datetime.min.time()) + timedelta(hours=9), cal)
    [event] = cal.items.values()
    assert event["start"].date() == tomorrow and revplan.key_in(event["notes"]).endswith(tomorrow.isoformat())


def test_an_existing_duplicate_of_a_missed_revision_is_removed():
    cal = FakeCalendar()
    now = datetime(2026, 11, 10, 9, 0)
    a, f = "a" * 12, "b" * 8
    old = revplan.Slot(revplan.key_of(a, f, "2026-11-09"), "Réviser Neuro", revplan.marker(revplan.key_of(a, f, "2026-11-09")),
                       datetime(2026, 11, 9, 18), datetime(2026, 11, 9, 18, 30))
    new = revplan.Slot(revplan.key_of(a, f, "2026-11-11"), "Réviser Neuro", revplan.marker(revplan.key_of(a, f, "2026-11-11")),
                       datetime(2026, 11, 11, 18), datetime(2026, 11, 11, 18, 30))
    cal.create(old), cal.create(new)
    revplan.sync(cal, [new], {}, lambda k: False, now)
    assert [e["start"].date().isoformat() for e in cal.items.values()] == ["2026-11-11"]


def test_a_revision_done_today_never_breaks_the_week(tmp_path, monkeypatch):
    from fastapi.testclient import TestClient
    store, cid, fid = _setup(tmp_path, monkeypatch)
    client = TestClient(main.app)
    client.post(f"/api/revisions/{cid}/{fid}/done", json={"score": 1})
    done = [r for r in client.get("/api/agenda/week").json()["revisions"][date.today().isoformat()] if r["state"] == "done"]
    assert done and all(("start" in r) == ("end" in r) for r in done)  # une heure complète, ou pas d'heure du tout
    assert all("T" in r["start"] for r in done if "start" in r)


def _second_course(store, today):
    other = store.create_course("Psychologie")
    store.add_file(other["id"], "CM2.pdf", b"%PDF", "texte")
    store.add_card(other["id"], "Q2", "R2")
    return other["id"], store.get_course(other["id"])["files"][0]["id"]


def test_daily_one_block_per_day(tmp_path, monkeypatch):
    store, cid, fid = _setup(tmp_path, monkeypatch, mode="daily")
    today = date.today()
    _second_course(store, today)
    cal = FakeCalendar()
    now = datetime.combine(today, datetime.min.time()) + timedelta(hours=9)
    main._calendar_sync(now, cal)
    todays = [e for e in cal.items.values() if e["start"].date() == today]
    assert len(todays) == 1, "un seul bloc pour la journée"
    block = todays[0]
    assert block["start"].hour == 18 and "Neurosciences" in block["title"] and "Psychologie" in block["title"]
    assert "Neurosciences" in block["notes"] and "Psychologie" in block["notes"]
    assert revplan.key_in(block["notes"]) == revplan.day_key(today.isoformat())
    # Le planning de Pirouette montre les deux révisions dans le bloc, l'une après l'autre
    days = main._timed_revisions(main._agenda().load(), main._agenda(), store.list_courses())
    revs = sorted(days[today.isoformat()], key=lambda r: r["start"])
    assert revs[0]["start"].endswith("18:00") and revs[1]["start"] > revs[0]["start"]


def test_daily_block_moved_in_calendar_moves_the_day(tmp_path, monkeypatch):
    store, cid, fid = _setup(tmp_path, monkeypatch, mode="daily")
    today = date.today()
    oid, ofid = _second_course(store, today)
    cal = FakeCalendar()
    now = datetime.combine(today, datetime.min.time()) + timedelta(hours=9)
    main._calendar_sync(now, cal)
    eid, block = cal.by_key(revplan.day_key(today.isoformat()))
    # À 20 h 30 : tout le jour suit, et Pirouette ne le remet pas à 18 h
    cal.move(eid, block["start"].replace(hour=20, minute=30), block["start"].replace(hour=20, minute=30) + (block["end"] - block["start"]))
    main._calendar_sync(now, cal)
    main._calendar_sync(now, cal)
    assert cal.items[eid]["start"].hour == 20 and cal.items[eid]["start"].minute == 30
    days = main._timed_revisions(main._agenda().load(), main._agenda(), store.list_courses())
    assert min(r["start"] for r in days[today.isoformat()]).endswith("20:30")
    # Au lendemain : les deux révisions y passent
    tomorrow = today + timedelta(days=1)
    cal.move(eid, cal.items[eid]["start"] + timedelta(days=1), cal.items[eid]["end"] + timedelta(days=1))
    main._calendar_sync(now, cal)
    for course_id in (cid, oid):
        entry = store.get_course(course_id)["files"][0]
        assert entry["rev"]["due"] == tomorrow.isoformat()
    assert len([e for e in cal.items.values() if e["start"].date() == tomorrow]) == 1
    assert not [e for e in cal.items.values() if e["start"].date() == today]


def test_daily_block_deleted_postpones_and_old_events_are_replaced(tmp_path, monkeypatch):
    store, cid, fid = _setup(tmp_path, monkeypatch, mode="detail")
    today = date.today()
    cal = FakeCalendar()
    now = datetime.combine(today, datetime.min.time()) + timedelta(hours=9)
    main._calendar_sync(now, cal)
    assert cal.by_key(revplan.key_of(cid, fid, today.isoformat()))
    # On passe au bloc par jour : l'ancien événement par cours est remplacé
    state = main._calendar_state()
    state["mode"] = "daily"
    main._calendar_save(state)
    main._calendar_sync(now, cal)
    keys = [revplan.key_in(e["notes"]) for e in cal.items.values()]
    assert revplan.day_key(today.isoformat()) in keys and revplan.key_of(cid, fid, today.isoformat()) not in keys
    # Supprimé à la main : la révision passe au lendemain, et le bloc n'est pas recréé aujourd'hui
    eid, _ = cal.by_key(revplan.day_key(today.isoformat()))
    cal.delete(eid)
    main._calendar_sync(now, cal)
    assert store.get_course(cid)["files"][0]["rev"]["due"] == (today + timedelta(days=1)).isoformat()
    assert not [e for e in cal.items.values() if e["start"].date() == today]
