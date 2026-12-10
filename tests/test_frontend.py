"""Garde-fous sur l'interface (app.js) : deux fonctions du même nom, et la seconde remplace la première sans
prévenir (c'est arrivé : cliquer une flashcard de la grille ne la retournait plus)."""

import re
from collections import Counter
from pathlib import Path

STATIC = Path(__file__).resolve().parent.parent / "app" / "static"
SCRIPTS = sorted((STATIC / "js").glob("*.js"))  # l'interface, un fichier par écran (chargés dans cet ordre)


class _AppJs:
    """L'interface entière, comme si c'était un seul script (les fichiers partagent leurs fonctions)."""
    parent = STATIC

    @staticmethod
    def read_text(encoding="utf-8"):
        return "\n".join(p.read_text(encoding=encoding) for p in SCRIPTS)


APP_JS = _AppJs()


def test_the_page_loads_every_script_in_order():
    html = (STATIC / "index.html").read_text(encoding="utf-8")
    loaded = re.findall(r'<script src="/static/js/([\w.-]+)"></script>', html)
    assert loaded == [p.name for p in SCRIPTS] and len(loaded) > 5


def test_no_duplicate_top_level_names():
    source = APP_JS.read_text(encoding="utf-8")
    names = re.findall(r"^(?:async )?function (\w+)|^(?:const|let) (\w+)", source, re.MULTILINE)
    counts = Counter(a or b for a, b in names)
    assert [name for name, n in counts.items() if n > 1] == []


def test_every_id_used_in_app_js_exists_in_the_page():
    html = (APP_JS.parent / "index.html").read_text(encoding="utf-8")
    source = APP_JS.read_text(encoding="utf-8")
    ids = set(re.findall(r'id="([\w-]+)"', html + source))  # la page, et les éléments créés par app.js
    used = set(re.findall(r'\$\("#([\w-]+)"\)', source))
    assert sorted(used - ids) == []


def test_no_duplicate_ids_in_the_page():
    """Deux éléments avec le même id : $("#…") ne trouve que le premier (le nombre de cartes à créer était ignoré)."""
    html = (APP_JS.parent / "index.html").read_text(encoding="utf-8")
    counts = Counter(re.findall(r'\sid="([\w-]+)"', html))
    assert [name for name, n in counts.items() if n > 1] == []
