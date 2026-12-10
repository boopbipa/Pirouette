"""Les révisions dans l'agenda du Mac (calendrier « Pirouette ») : à quelle heure les placer, et comment garder
l'agenda à jour sans jamais défaire ce que tu y as changé.

- Chaque révision a une clé « matière:cours:date » (« …:avant » pour celle de la veille d'un cours), écrite dans la
  note de l'événement : c'est comme ça que Pirouette retrouve les siens.
- Placement : à l'heure choisie (18 h par défaut), après les cours de l'école s'ils débordent, les unes après les
  autres. Aujourd'hui : pas avant maintenant.
- Tu déplaces un événement dans Calendrier : Pirouette ne le remet jamais à sa place ; à un autre jour, Pirouette
  suit (la révision est prévue ce jour-là, dans l'accueil et le planning aussi). Tu le renommes : il garde ton titre.
- Tu le supprimes : la révision est remise au lendemain (et elle n'est pas recréée).
- Faite : l'événement reste, coché « ✓ ». Plus prévue (le rythme a changé) : supprimée, si elle n'est pas passée."""

from __future__ import annotations

import re
from dataclasses import dataclass, field
from datetime import date, datetime, timedelta

MARK = re.compile(r"\[pirouette:([0-9a-f]{12}):([0-9a-f]{8}):(\d{4}-\d{2}-\d{2})(:avant)?\]")
GAP = timedelta(minutes=5)
MASS_DELETE = 4  # tant d'événements disparus d'un coup : le calendrier a été supprimé ou vidé, pas des choix un à un


@dataclass
class Slot:
    key: str
    title: str
    notes: str
    start: datetime
    end: datetime
    fixed: bool = False  # heure choisie (déplacée dans le planning de Pirouette ou dans Calendrier)
    parts: list = field(default_factory=list)  # un bloc du jour : les révisions (clés) qu'il regroupe


def key_of(course_id: str, file_id: str, day: str, before: bool = False) -> str:
    return f"{course_id}:{file_id}:{day}" + (":avant" if before else "")


def parse_key(key: str) -> tuple[str, str, str, bool]:
    parts = key.split(":")
    return parts[0], parts[1], parts[2], len(parts) > 3


def marker(key: str) -> str:
    return f"[pirouette:{key}]"


DAY_MARK = re.compile(r"\[pirouette:jour:(\d{4}-\d{2}-\d{2})\]")


def day_key(day: str) -> str:
    return f"jour:{day}"


def key_in(notes: str | None) -> str | None:
    d = DAY_MARK.search(notes or "")
    if d:
        return day_key(d.group(1))
    m = MARK.search(notes or "")
    return f"{m.group(1)}:{m.group(2)}:{m.group(3)}{m.group(4) or ''}" if m else None


def _round_up(moment: datetime, step: int = 5) -> datetime:
    moment = moment.replace(second=0, microsecond=0)
    extra = (-moment.minute) % step
    return moment + timedelta(minutes=extra)


def place(items: list[dict], busy: list[tuple[datetime, datetime]], hour: str, now: datetime,
          hours: dict | None = None) -> list[Slot]:
    """Les horaires des révisions. `items` : {course_id, file_id, day, before, course, title, minutes, reason}.
    `busy` : les cours de l'école (début, fin). `hours` : l'heure choisie d'un jour (un bloc déplacé), à laquelle ses
    révisions commencent, même si c'est passé ou pendant un cours."""
    out: list[Slot] = []
    by_day: dict[str, list[dict]] = {}
    for item in items:
        by_day.setdefault(item["day"], []).append(item)
    for day, todo in sorted(by_day.items()):
        h, m = (int(x) for x in ((hours or {}).get(day) or hour).split(":"))
        midnight = datetime.combine(date.fromisoformat(day), datetime.min.time())
        cursor = midnight.replace(hour=h, minute=m)
        chosen = bool((hours or {}).get(day))
        if day == now.date().isoformat() and not chosen:
            cursor = max(cursor, _round_up(now + GAP))
        todo.sort(key=lambda i: (not i.get("at"), not i.get("before"), i["course"], i["title"]))
        taken = [] if chosen else list(busy)
        for item in todo:
            length = timedelta(minutes=max(5, 5 * round(max(item["minutes"], 1) / 5)))
            key = key_of(item["course_id"], item["file_id"], day, item.get("before", False))
            title = f"Réviser {item['course']}"
            notes = f"{item['reason']} · environ {item['minutes']} min. Ouvre Pirouette pour faire le quiz.\n\n{marker(key)}"
            if item.get("at"):  # à l'heure choisie : les autres se rangent autour
                ah, am = (int(x) for x in item["at"].split(":"))
                start = midnight.replace(hour=ah, minute=am)
                out.append(Slot(key, title, notes, start, start + length, fixed=True))
                taken.append((start, start + length))
                continue
            moved = True
            while moved:  # après les cours (et les révisions placées à la main) qui chevauchent
                moved = False
                for start, end in taken:
                    if start < cursor + length and end > cursor:
                        cursor, moved = _round_up(end + GAP), True
            out.append(Slot(key, title, notes, cursor, cursor + length))
            cursor = cursor + length + GAP
    return out


DONE = "✓ "


def sync(calendar, slots: list[Slot], state: dict, is_done, now: datetime) -> dict:
    """Met l'agenda en accord avec les révisions prévues. `calendar` : events(début, fin) → [{id, key, title, notes,
    start}], create(slot) → id, retitle(id, titre), renote(id, note), delete(id). `state` : {"created": {clé: début},
    "skipped": [clés]}. Renvoie {"postponed": [clés supprimées à la main], "moved": [(clé, nouveau jour)], …} :
    à Pirouette de reporter ou de suivre (puis de relancer un tour pour que tout concorde)."""
    today = now.date()
    # Large : une révision déplacée loin (dans un mois) ne doit pas passer pour supprimée
    found = {}
    for e in calendar.events(today - timedelta(days=31), today + timedelta(days=62)):
        if not e.get("key"):
            continue
        if e["key"].startswith("jour:"):  # un bloc du jour (l'autre façon) : remplacé par une révision par cours
            if e["start"] > now and not e["title"].startswith(DONE):
                calendar.delete(e["id"])
            continue
        found[e["key"]] = e
    created: dict = state.setdefault("created", {})
    skipped: list = state.setdefault("skipped", [])
    stats = {"postponed": [], "moved": [], "resized": [], "retimed": [], "created": 0, "deleted": 0, "done": 0}
    starts: dict = state.setdefault("starts", {})  # heure de début de chaque révision la dernière fois qu'on l'a vue
    lens: dict = state.setdefault("lens", {})  # durée (min) de chaque révision la dernière fois qu'on l'a vue

    # Déplacée à un autre jour dans Calendrier : Pirouette suit (la révision est prévue ce jour-là), et l'événement
    # prend la clé de son nouveau jour (sinon Pirouette en créerait un second)
    for k, event in list(found.items()):
        course_id, file_id, day, before = parse_key(k)
        new_day = event["start"].date().isoformat()
        if new_day == day or is_done(k):
            continue
        new_key = key_of(course_id, file_id, new_day, before)
        calendar.renote(event["id"], (event.get("notes") or "").replace(marker(k), marker(new_key)))
        found[new_key] = found.pop(k)
        if k in lens:
            lens[new_key] = lens.pop(k)
        starts.pop(k, None)
        created.pop(k, None)
        created[new_key] = event["start"].isoformat(timespec="minutes")
        if new_key in skipped:
            skipped.remove(new_key)
        stats["moved"].append((k, new_day))

    gone = [k for k in created if k not in found and parse_key(k)[2] >= (today - timedelta(days=1)).isoformat()]
    if len(gone) >= MASS_DELETE:  # calendrier supprimé ou vidé : on repart de zéro, sans rien reporter
        for k in gone:
            created.pop(k, None)
        gone = []
    for k in gone:
        created.pop(k, None)
        if parse_key(k)[2] >= today.isoformat() and not is_done(k):
            stats["postponed"].append(k)
            skipped.append(k)
    if stats["moved"] or stats["postponed"]:  # Pirouette ajuste d'abord ses dates, puis un nouveau tour écrit le reste
        state["skipped"] = skipped[-300:]
        return stats

    wanted = {s.key for s in slots}
    # Une révision pas faite qui change de jour (en retard, reportée) : on déplace son événement plutôt que d'en créer
    # un second (sinon : un la veille, pas fait, et un nouveau le jour d'après)
    def same(k):
        course_id, file_id, _, before = parse_key(k)
        return course_id, file_id, before
    stale: dict = {}
    for k, event in found.items():
        if k not in wanted and not is_done(k):
            stale.setdefault(same(k), []).append(k)
    for keys in stale.values():
        keys.sort(key=lambda k: found[k]["start"])
    for slot in slots:
        if slot.key in skipped:
            continue
        event = found.get(slot.key)
        if event:  # déjà là : le titre n'est pas touché (tu as pu le changer)
            # L'heure : déplacée dans Calendrier → Pirouette suit ; déplacée dans le planning de Pirouette → l'événement suit
            at = event["start"].strftime("%H:%M")
            if slot.key in starts and at != starts[slot.key]:
                stats["retimed"].append((slot.key, at))
            elif slot.fixed and event["start"] != slot.start:
                calendar.move(event["id"], slot.start, slot.start + (event["end"] - event["start"]))
                event["end"] = slot.start + (event["end"] - event["start"])
                event["start"] = slot.start
                at = slot.start.strftime("%H:%M")
            starts[slot.key] = at
            created[slot.key] = event["start"].isoformat(timespec="minutes")
            # La durée : étirée dans Calendrier → Pirouette suit ; changée dans Pirouette → l'événement suit
            in_calendar = round((event["end"] - event["start"]).total_seconds() / 60)
            wanted_len = round((slot.end - slot.start).total_seconds() / 60)
            if slot.key in lens and in_calendar != lens[slot.key]:
                stats["resized"].append((slot.key, in_calendar))
            elif in_calendar != wanted_len:
                calendar.resize(event["id"], event["start"] + (slot.end - slot.start))
                in_calendar = wanted_len
            lens[slot.key] = in_calendar
            continue
        old = stale.get(same(slot.key))
        if old:  # l'événement d'avant (le plus récent) part au nouveau jour, avec la nouvelle clé
            k = old.pop()
            event = found.pop(k)
            calendar.move(event["id"], slot.start, slot.end)
            calendar.renote(event["id"], (event.get("notes") or "").replace(marker(k), marker(slot.key)))
            event.update(start=slot.start, end=slot.end)
            found[slot.key] = event
            for book in (created, starts, lens):
                book.pop(k, None)
            starts[slot.key] = slot.start.strftime("%H:%M")
            lens[slot.key] = round((slot.end - slot.start).total_seconds() / 60)
            created[slot.key] = slot.start.isoformat(timespec="minutes")
            stats["moved_late"] = stats.get("moved_late", 0) + 1
            continue
        calendar.create(slot)
        starts[slot.key] = slot.start.strftime("%H:%M")
        lens[slot.key] = round((slot.end - slot.start).total_seconds() / 60)
        created[slot.key] = slot.start.isoformat(timespec="minutes")
        stats["created"] += 1
    wanted_files = {same(w) for w in wanted}
    # Les doublons déjà là (révision pas faite restée à son ancien jour alors qu'elle a un événement ailleurs) : retirés
    for keys in stale.values():
        for k in keys:
            if same(k) in wanted_files and k in found:
                calendar.delete(found.pop(k)["id"])
                for book in (created, starts, lens):
                    book.pop(k, None)
                stats["deleted"] += 1
    for k, event in found.items():
        if k in wanted:
            continue
        if is_done(k):
            if not event["title"].startswith(DONE):
                calendar.retitle(event["id"], DONE + event["title"])
                stats["done"] += 1
        elif event["start"] > now and parse_key(k)[2] <= (today + timedelta(days=16)).isoformat():
            calendar.delete(event["id"])  # plus prévue (le rythme a changé)
            created.pop(k, None)
            stats["deleted"] += 1
    state["skipped"] = skipped[-300:]
    for k in [k for k in lens if k not in found and k not in wanted]:
        lens.pop(k, None)
    for k in [k for k in starts if k not in found and k not in wanted]:
        starts.pop(k, None)
    return stats


# ---------- Un seul bloc par jour ----------
# « Révisions · 45 min » dans Calendrier, à une heure libre ; le détail (quels cours) est dans Pirouette et dans la note
# de l'événement. Déplacé à une autre heure : toutes les révisions du jour suivent. À un autre jour : elles y passent.
# Supprimé : elles sont remises au lendemain. Faites : le bloc reste, coché « ✓ ».

def daily_items(items: list[dict]) -> tuple[list[dict], dict, set]:
    """Pour les placer en un bloc : l'heure choisie d'une révision devient celle de tout son jour (la plus tôt),
    et les révisions du jour se suivent. Renvoie (révisions, heure de chaque jour, jours à heure choisie)."""
    hours: dict[str, str] = {}
    for item in items:
        if item.get("at") and (item["day"] not in hours or item["at"] < hours[item["day"]]):
            hours[item["day"]] = item["at"]
    return [{**i, "at": None} for i in items], hours, set(hours)


def daily(slots: list[Slot], items: dict, fixed_days: set = frozenset()) -> list[Slot]:
    """Les révisions placées (`slots`), regroupées en un bloc par jour. `items` : clé → révision."""
    by_day: dict[str, list[Slot]] = {}
    for slot in slots:
        by_day.setdefault(parse_key(slot.key)[2], []).append(slot)
    out = []
    for day, group in sorted(by_day.items()):
        group.sort(key=lambda s: s.start)
        start, end = group[0].start, max(s.end for s in group)
        minutes = round((end - start).total_seconds() / 60)
        courses = list(dict.fromkeys(items[s.key]["course"] for s in group))
        title = f"Réviser {courses[0]}" if len(courses) == 1 else (
            f"Révisions · {courses[0]}, {courses[1]}" if len(courses) == 2 else f"Révisions · {len(courses)} cours")
        lines = [f"• {items[s.key]['course']} : {items[s.key]['title']} ({round((s.end - s.start).total_seconds() / 60)} min)"
                 for s in group]
        notes = (f"Environ {minutes} min.\n" + "\n".join(lines) + "\n\nOuvre Pirouette pour faire les quiz."
                 f"\n\n[pirouette:{day_key(day)}]")
        out.append(Slot(day_key(day), title, notes, start, end, fixed=day in fixed_days, parts=[s.key for s in group]))
    return out


def sync_daily(calendar, slots: list[Slot], state: dict, is_done, now: datetime) -> dict:
    """Comme `sync`, pour les blocs du jour. `state["days"]` : jour → {parts, start, len, title} tels que vus la
    dernière fois. Renvoie {"postponed": [clés], "moved": [(clé, nouveau jour)], "retimed": [(clé, HH:MM)], …}."""
    today = now.date()
    found = {}
    stats = {"postponed": [], "moved": [], "retimed": [], "resized": [], "created": 0, "deleted": 0, "done": 0}
    for event in calendar.events(today - timedelta(days=31), today + timedelta(days=62)):
        k = event.get("key")
        if not k:
            continue
        if not k.startswith("jour:"):  # une révision par cours (avant) : remplacée par les blocs, sauf faite ou passée
            if event["start"] > now and not is_done(k):
                calendar.delete(event["id"])
                stats["deleted"] += 1
            continue
        if k in found:  # deux blocs pour un jour : on n'en garde qu'un
            calendar.delete(event["id"])
            continue
        found[k] = event
    days: dict = state.setdefault("days", {})
    skipped: list = state.setdefault("skipped_days", [])
    all_done = lambda day: bool(days.get(day, {}).get("parts")) and all(is_done(p) for p in days[day]["parts"])

    # Déplacé à un autre jour : ses révisions y passent
    for k, event in list(found.items()):
        day, new_day = k[5:], event["start"].date().isoformat()
        if new_day == day or all_done(day):
            continue
        info = days.pop(day, {})
        stats["moved"] += [(p, new_day) for p in info.get("parts", []) if not is_done(p)]
        calendar.renote(event["id"], (event.get("notes") or "").replace(f"[pirouette:{k}]", f"[pirouette:{day_key(new_day)}]"))
        other = found.pop(day_key(new_day), None)
        if other:  # il y avait déjà un bloc ce jour-là : celui que tu as déplacé le remplace
            calendar.delete(other["id"])
        found[day_key(new_day)] = found.pop(k)
        merged = list(dict.fromkeys(days.get(new_day, {}).get("parts", []) + info.get("parts", [])))
        days[new_day] = {**info, "parts": merged, "start": event["start"].isoformat(timespec="minutes")}
        if new_day in skipped:
            skipped.remove(new_day)
    # Supprimé à la main : ses révisions passent au lendemain
    gone = [d for d in days if day_key(d) not in found and d >= today.isoformat()]
    if len(gone) >= MASS_DELETE:  # calendrier supprimé ou vidé : on repart de zéro
        for d in gone:
            days.pop(d, None)
        gone = []
    for d in gone:
        info = days.pop(d)
        if not all(is_done(p) for p in info.get("parts", [])):
            stats["postponed"] += [p for p in info.get("parts", []) if not is_done(p)]
            skipped.append(d)
    if stats["moved"] or stats["postponed"]:
        state["skipped_days"] = skipped[-60:]
        return stats

    wanted = {s.key for s in slots}
    for slot in slots:
        day = slot.key[5:]
        if day in skipped:
            continue
        event = found.get(slot.key)
        info = days.get(day) or {}
        length = round((slot.end - slot.start).total_seconds() / 60)
        if event is None:
            calendar.create(slot)
            days[day] = {"parts": slot.parts, "start": slot.start.isoformat(timespec="minutes"), "len": length, "title": slot.title}
            stats["created"] += 1
            continue
        start = event["start"]
        if info.get("start") and start.isoformat(timespec="minutes") != info["start"]:
            # Déplacé à une autre heure dans Calendrier : tout le jour suit
            stats["retimed"] += [(p, start.strftime("%H:%M")) for p in slot.parts]
        elif slot.fixed and start != slot.start:  # heure choisie dans Pirouette : le bloc suit
            calendar.move(event["id"], slot.start, slot.start + (event["end"] - event["start"]))
            event["end"], start = slot.start + (event["end"] - event["start"]), slot.start
        in_cal = round((event["end"] - event["start"]).total_seconds() / 60)
        if (not info.get("len") or in_cal == info["len"]) and in_cal != length and day != today.isoformat():
            calendar.resize(event["id"], start + (slot.end - slot.start))  # le contenu du jour a changé
            in_cal = length
        title = event["title"]
        if (not info.get("title") or title == info["title"]) and title != slot.title:
            calendar.retitle(event["id"], slot.title)  # tu ne l'as pas renommé : il dit ce qu'il y a à faire
            title = slot.title
        if (event.get("notes") or "") != slot.notes:
            calendar.renote(event["id"], slot.notes)
        days[day] = {"parts": list(dict.fromkeys(info.get("parts", []) + slot.parts)),
                     "start": start.isoformat(timespec="minutes"), "len": in_cal, "title": title}
    for k, event in found.items():
        day = k[5:]
        if k in wanted:
            continue
        if all_done(day):
            if not event["title"].startswith(DONE):
                calendar.retitle(event["id"], DONE + event["title"])
                days[day]["title"] = DONE + event["title"]
                stats["done"] += 1
        elif event["start"] > now:
            calendar.delete(event["id"])  # plus rien à réviser ce jour-là
            days.pop(day, None)
            stats["deleted"] += 1
    for d in [d for d in days if d < (today - timedelta(days=31)).isoformat()]:
        days.pop(d, None)
    state["skipped_days"] = skipped[-60:]
    return stats
