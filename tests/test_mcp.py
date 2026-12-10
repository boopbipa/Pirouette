import io
import json
import os
import subprocess
import sys
from pathlib import Path

from app import claude_desktop, mcp_server
from app.storage import Store

TEXT = ("Chapitre 1 : Le neurone\nLe neurone est la cellule de base du système nerveux. "
        "Il transmet l'influx nerveux grâce à la synapse chimique.\n\n"
        "Chapitre 2 : La myéline\nLa gaine de myéline accélère la conduction de l'influx nerveux le long de l'axone.\n")


def _store(tmp_path):
    store = Store(tmp_path / "data")
    course = store.create_course("Neuro")
    store.add_file(course["id"], "neuro.txt", TEXT.encode(), TEXT,
                   [{"title": "Chapitre 1 : Le neurone", "line": 0}, {"title": "Chapitre 2 : La myéline", "line": 3}], 2)
    return store, course["id"]


def _talk(store, messages):
    out = io.BytesIO()
    mcp_server.serve(store, io.BytesIO(b"".join(json.dumps(m).encode() + b"\n" for m in messages)), out)
    return [json.loads(line) for line in out.getvalue().splitlines()]


def _call(store, name, **arguments):
    reply = _talk(store, [{"jsonrpc": "2.0", "id": 1, "method": "tools/call", "params": {"name": name, "arguments": arguments}}])[0]
    result = reply["result"]
    return result["content"][0]["text"], result["isError"]


def test_handshake_and_tool_list(tmp_path):
    store, _ = _store(tmp_path)
    replies = _talk(store, [
        {"jsonrpc": "2.0", "id": 1, "method": "initialize", "params": {"protocolVersion": "2025-06-18", "capabilities": {}}},
        {"jsonrpc": "2.0", "method": "notifications/initialized"},
        {"jsonrpc": "2.0", "id": 2, "method": "tools/list"},
        {"jsonrpc": "2.0", "id": 3, "method": "ping"},
        {"jsonrpc": "2.0", "id": 4, "method": "resources/list"},
    ])
    assert [r["id"] for r in replies] == [1, 2, 3, 4]  # pas de réponse à la notification
    assert replies[0]["result"]["protocolVersion"] == "2025-06-18"
    assert replies[0]["result"]["serverInfo"]["name"] == "pirouette"
    names = [t["name"] for t in replies[1]["result"]["tools"]]
    assert names == ["pirouette_cours", "pirouette_lire", "pirouette_decouper", "pirouette_creer_quiz", "pirouette_ajouter_cartes", "pirouette_mise_a_jour", "pirouette_corriger", "pirouette_relire", "pirouette_figure", "pirouette_proposer_schema", "pirouette_difficultes"]
    assert replies[3]["error"]["code"] == -32601


def test_list_and_read(tmp_path):
    store, cid = _store(tmp_path)
    listing, error = _call(store, "pirouette_cours")
    fid = store.get_course(cid)["files"][0]["id"]
    assert not error and cid in listing and f"clé {fid}-1" in listing and "Sans semestre" in listing
    text, error = _call(store, "pirouette_lire", cours=cid, chapitres=[f"{fid}-1"])
    assert not error and "myéline" in text and "synapse" not in text
    missing, error = _call(store, "pirouette_lire", cours="000000000000")
    assert error and "introuvable" in missing


def test_create_quiz_checks_every_question(tmp_path):
    store, cid = _store(tmp_path)
    fid = store.get_course(cid)["files"][0]["id"]
    good = {"type": "qcm", "kind": "cours", "question": "Quel est le rôle de la gaine de myéline ?",
            "choices": ["Accélérer la conduction", "Produire l'ATP", "Stocker le calcium", "Relier deux neurones"],
            "answer": "Accélérer la conduction", "explanation": "Elle accélère l'influx le long de l'axone.",
            "source": "La gaine de myéline accélère la conduction de l'influx nerveux le long de l'axone."}
    invented = dict(good, question="Quelle maladie détruit la myéline ?", answer="La sclérose en plaques",
                    choices=["La sclérose en plaques", "Le diabète", "L'asthme", "La grippe"],
                    source="La sclérose en plaques est une maladie auto-immune qui détruit la myéline.")
    broken = dict(good, question="Question sans bonne réponse ?", answer="Rien de tout ça")
    text, error = _call(store, "pirouette_creer_quiz", cours=cid, titre="La myéline", chapitres=[f"{fid}-1"],
                        questions=[good, invented, broken])
    assert not error and "1 question." in text
    assert "question 2" in text and "n'est pas une phrase du cours" in text and "question 3" in text
    quiz = store.get_quiz(store.list_quizzes(cid)[0]["id"])
    assert quiz["title"] == "La myéline" and quiz["provider"] == "claude-app" and quiz["scope"] == ["Chapitre 2 : La myéline"]
    # La même question dans un nouveau quiz : doublon
    again, error = _call(store, "pirouette_creer_quiz", cours=cid, titre="Encore", questions=[good])
    assert error and "déjà posée" in again


def test_add_cards_and_difficulties(tmp_path):
    store, cid = _store(tmp_path)
    cards = [{"recto": "Rôle de la myéline ?", "verso": "Accélérer la conduction de l'influx nerveux",
              "source": "La gaine de myéline accélère la conduction de l'influx nerveux le long de l'axone."},
             {"recto": "Inventée ?", "verso": "Le cervelet coordonne les mouvements",
              "source": "Le cervelet coordonne les mouvements volontaires."}]
    text, error = _call(store, "pirouette_ajouter_cartes", cours=cid, cartes=cards)
    assert not error and text.startswith("1 flashcard ajoutée") and "Inventée" in text
    assert store.get_doc(cid, "cards")["cards"][0]["front"] == "Rôle de la myéline ?"
    text, error = _call(store, "pirouette_difficultes", cours=cid)
    assert not error and "Rien de difficile" in text


def test_review_and_clarify_cards(tmp_path):
    store, cid = _store(tmp_path)
    source = "La gaine de myéline accélère la conduction de l'influx nerveux le long de l'axone."
    _call(store, "pirouette_ajouter_cartes", cours=cid, cartes=[{"recto": "Son rôle ?", "verso": "Accélérer la conduction",
                                                                   "source": source}])
    hand = store.add_card(cid, "Ce dernier ?", "Le neurone")
    card = store.get_doc(cid, "cards")["cards"][0]
    store.review_card(cid, card["id"], rating="good")
    text, error = _call(store, "pirouette_relire", cours=cid)
    assert not error and f"c:{card['id']}" in text and "Son rôle ?" in text and "(écrite à la main)" in text
    text, error = _call(store, "pirouette_relire", cours=cid, reperes=[f"c:{hand['id']}"])
    assert not error and "Son rôle ?" not in text and "Ce dernier ?" in text
    text, error = _call(store, "pirouette_corriger", cours=cid, elements=[
        {"repere": f"c:{card['id']}", "action": "modifier", "recto": "Quel est le rôle de la gaine de myéline ?",
         "verso": "Accélérer la conduction de l'influx nerveux", "source": source},
        {"repere": f"c:{hand['id']}", "action": "modifier", "recto": "Quelle est la cellule de base du système nerveux ?",
         "verso": "Le neurone", "source": ""}])
    assert not error and text.startswith("2 changements")
    cards = {c["id"]: c for c in store.get_doc(cid, "cards")["cards"]}
    assert cards[card["id"]]["front"].startswith("Quel est le rôle") and cards[card["id"]]["reviews"] == 1  # suivi gardé
    assert cards[hand["id"]]["front"].startswith("Quelle est la cellule")


def test_claude_desktop_config_keeps_other_tools(tmp_path):
    path = tmp_path / "Claude" / "claude_desktop_config.json"
    path.parent.mkdir()
    path.write_text(json.dumps({"mcpServers": {"autre": {"command": "x"}}, "theme": "dark"}))
    assert claude_desktop.status(path) == {"installed": False, "claude_found": True, "config": str(path)}
    assert claude_desktop.install(path)["installed"]
    data = json.loads(path.read_text())
    assert data["theme"] == "dark" and data["mcpServers"]["autre"] == {"command": "x"}
    assert data["mcpServers"]["pirouette"]["args"][-1] == "--mcp"
    assert not claude_desktop.uninstall(path)["installed"]
    assert json.loads(path.read_text())["mcpServers"] == {"autre": {"command": "x"}}
    path.write_text("{pas du json")
    try:
        claude_desktop.install(path)
        raise AssertionError("un fichier illisible ne doit pas être écrasé")
    except ValueError:
        assert path.read_text() == "{pas du json"


def test_desktop_mcp_mode_speaks_only_json(tmp_path):
    """Lancé par l'app Claude : la sortie standard ne doit contenir que les réponses (sinon la connexion casse)."""
    store, _ = _store(tmp_path)
    root = Path(__file__).resolve().parent.parent
    messages = [{"jsonrpc": "2.0", "id": 1, "method": "initialize", "params": {"protocolVersion": "2025-06-18"}},
                {"jsonrpc": "2.0", "id": 2, "method": "tools/call", "params": {"name": "pirouette_cours", "arguments": {}}}]
    run = subprocess.run([sys.executable, str(root / "desktop.py"), "--mcp"], cwd=root, timeout=60,
                         input="".join(json.dumps(m) + "\n" for m in messages).encode(), capture_output=True,
                         env=os.environ | {"QUIZZ_DATA_DIR": str(store.root)})
    lines = run.stdout.decode().splitlines()
    assert len(lines) == 2, run.stderr.decode()
    assert "Neuro" in json.loads(lines[1])["result"]["content"][0]["text"]


def test_complete_an_existing_quiz(tmp_path):
    store, cid = _store(tmp_path)
    first = {"type": "reponse_courte", "kind": "cours", "question": "Quelle cellule est la base du système nerveux ?",
             "choices": [], "answer": "Le neurone", "explanation": "", "source": "Le neurone est la cellule de base du système nerveux."}
    text, error = _call(store, "pirouette_creer_quiz", cours=cid, titre="Tout le cours", questions=[first])
    quiz_id = store.list_quizzes(cid)[0]["id"]
    assert not error and f"Identifiant du quiz : {quiz_id}" in text
    second = {"type": "reponse_courte", "kind": "cours", "question": "Qu'accélère la gaine de myéline ?", "choices": [],
              "answer": "La conduction de l'influx nerveux", "explanation": "",
              "source": "La gaine de myéline accélère la conduction de l'influx nerveux le long de l'axone."}
    text, error = _call(store, "pirouette_creer_quiz", cours=cid, titre="x", questions=[second], quiz=quiz_id)
    assert not error and "1 question ajoutée" in text and "2 questions en tout" in text
    assert len(store.list_quizzes(cid)) == 1
    missing, error = _call(store, "pirouette_creer_quiz", cours=cid, titre="x", questions=[second], quiz="000000000000")
    assert error and "introuvable" in missing


def test_claude_splits_an_unsplit_file(tmp_path):
    store = Store(tmp_path / "data")
    cid = store.create_course("Neuro")["id"]
    store.add_file(cid, "neuro.txt", TEXT.encode(), TEXT, [], 1, chapters_by="none")
    fid = store.get_course(cid)["files"][0]["id"]
    listing, _ = _call(store, "pirouette_cours")
    assert f"pas encore découpé en chapitres : pirouette_decouper) — clé {fid}" in listing
    # Une ligne de début qui n'existe pas : rien n'est enregistré
    _, error = _call(store, "pirouette_decouper", cours=cid, fichier=fid,
                     chapitres=[{"titre": "Le neurone", "debut": "Chapitre 1 : Le neurone"}, {"titre": "X", "debut": "Chapitre 9"}])
    assert error and store.get_course(cid)["files"][0]["chapters_by"] == "none"
    # Lignes recopiées (ponctuation et casse près) : les chapitres sont enregistrés, avec leurs clés
    text, error = _call(store, "pirouette_decouper", cours=cid, fichier=fid,
                        chapitres=[{"titre": "Le neurone", "debut": "Chapitre 1 : Le neurone"},
                                   {"titre": "La myéline", "debut": "chapitre 2 - la myéline"}])
    entry = store.get_course(cid)["files"][0]
    assert not error and f"{fid}-1 : La myéline" in text
    assert entry["chapters_by"] == "ai" and [c["title"] for c in entry["chapters"]] == ["Le neurone", "La myéline"]
    read, _ = _call(store, "pirouette_lire", cours=cid, chapitres=[f"{fid}-1"])
    assert "myéline" in read and "synapse" not in read
    # Déjà découpé : on garde ses chapitres
    again, error = _call(store, "pirouette_decouper", cours=cid, fichier=fid,
                         chapitres=[{"titre": "A", "debut": "Chapitre 1 : Le neurone"}, {"titre": "B", "debut": "Chapitre 2 : La myéline"}])
    assert error and "déjà découpé" in again


def test_claude_for_windows_reads_its_msix_copy(tmp_path, monkeypatch):
    # L'app Claude « MSIX » lit sa copie dans Packages\Claude_…\LocalCache : Pirouette écrit là aussi
    monkeypatch.setattr(claude_desktop.sys, "platform", "win32")
    monkeypatch.setenv("APPDATA", str(tmp_path / "Roaming"))
    monkeypatch.setenv("LOCALAPPDATA", str(tmp_path / "Local"))
    (tmp_path / "Local" / "Packages" / "Claude_pzs8sxrjxfjjc" / "LocalCache").mkdir(parents=True)
    (tmp_path / "Local" / "Packages" / "Microsoft.Autre_123" / "LocalCache").mkdir(parents=True)
    paths = claude_desktop.config_paths()
    assert [p.parts[-5] if "Packages" in p.parts else p.parts[-3] for p in paths] == ["Claude_pzs8sxrjxfjjc", "Local", "Roaming"]
    # Branchée par une ancienne version (seulement le fichier classique) : relancer Pirouette complète les autres
    claude_desktop.install(paths[-1])
    assert claude_desktop.needs_refresh()
    claude_desktop.install()
    assert not claude_desktop.needs_refresh()
    assert all(json.loads(p.read_text())["mcpServers"]["pirouette"]["args"][-1] == "--mcp" for p in paths)
    assert '"pirouette"' in claude_desktop.snippet() and "\\\\" not in claude_desktop.snippet()
    assert not claude_desktop.uninstall()["installed"]


def test_claude_link_diagnostic_on_windows(tmp_path, monkeypatch):
    monkeypatch.setattr(claude_desktop.sys, "platform", "win32")
    monkeypatch.setenv("APPDATA", str(tmp_path / "Roaming"))
    monkeypatch.setenv("LOCALAPPDATA", str(tmp_path / "Local"))
    # Un paquet au nom inattendu, mais qui a bien un dossier Claude : il compte aussi
    logs = tmp_path / "Local" / "Packages" / "AnthropicPBC.App_1" / "LocalCache" / "Roaming" / "Claude" / "logs"
    logs.mkdir(parents=True)
    (logs / "mcp.log").write_text("ok\n[pirouette] Server started\nautre ligne\n[x] error: boom\n", encoding="utf-8")
    claude_desktop.install()
    report = claude_desktop.diagnose()
    assert [f["pirouette"] and f["same_command"] for f in report["files"]] == [True, True, True]
    assert report["logs"][0]["lines"] == ["ok", "[pirouette] Server started", "autre ligne", "[x] error: boom"]  # mcp.log en entier

    # Comme chez une utilisatrice Windows : connexion de l'app Claude expirée, et Pirouette jamais lancée
    # (mcp.log plus ancien que le branchement, pas de mcp-server-pirouette.log)
    (logs / "main.log").write_text("[info] oauth failed: authorize returned 403 <json error=permission_error "
                                   "code=session_stale_relogin len=238>\n", encoding="utf-8")
    import os
    os.utime(logs / "mcp.log", (1, 1))
    advice = claude_desktop.diagnose()["advice"]
    assert any("déconnecte-toi" in a for a in advice) and any("jamais lancé Pirouette" in a for a in advice)
    # Une fois lancée : son journal passe en premier, et plus de conseil « jamais lancé »
    (logs / "mcp-server-pirouette.log").write_text("[pirouette] Server started and connected successfully\n", encoding="utf-8")
    report = claude_desktop.diagnose()
    assert report["logs"][0]["path"].endswith("mcp-server-pirouette.log")
    assert not any("jamais lancé" in a for a in report["advice"])


def test_claude_updates_a_course_after_a_new_version(tmp_path):
    store, cid = _store(tmp_path)
    old = "La gaine de myéline accélère la conduction de l'influx nerveux le long de l'axone."
    question = {"type": "qcm", "kind": "cours", "question": "Quel est le rôle de la gaine de myéline ?",
                "choices": ["Accélérer la conduction", "Produire l'ATP", "Stocker le calcium", "Relier deux neurones"],
                "answer": "Accélérer la conduction", "explanation": "Elle accélère l'influx.", "source": old}
    _call(store, "pirouette_creer_quiz", cours=cid, titre="Myéline", questions=[question])
    _call(store, "pirouette_ajouter_cartes", cours=cid, cartes=[
        {"recto": "Rôle de la myéline ?", "verso": "Accélérer la conduction de l'influx nerveux", "source": old}])
    text, error = _call(store, "pirouette_mise_a_jour", cours=cid)
    assert not error and "Rien à mettre à jour" in text

    new = "La gaine de myéline, produite par les oligodendrocytes, isole l'axone et rend la conduction saltatoire."
    added = "Les nœuds de Ranvier sont les interruptions de la gaine de myéline entre deux segments."
    version = TEXT.replace(old, f"{new} {added}")
    store.add_file(cid, "neuro.txt", version.encode(), version,
                   [{"title": "Chapitre 1 : Le neurone", "line": 0}, {"title": "Chapitre 2 : La myéline", "line": 3}], 2)
    fid = store.get_course(cid)["files"][0]["id"]
    text, error = _call(store, "pirouette_mise_a_jour", cours=cid)
    assert not error and "Ranvier" in text and f"clé {fid}-1" in text and "accélère la conduction" in text
    card_id = store.get_doc(cid, "cards")["cards"][0]["id"]
    quiz_id = store.list_quizzes(cid)[0]["id"]
    q_ref = next(w for w in text.split() if w.startswith(f"q:{quiz_id}:"))
    assert f"c:{card_id}" in text

    text, error = _call(store, "pirouette_corriger", cours=cid, elements=[
        {"repere": f"c:{card_id}", "action": "modifier", "recto": "Rôle de la myéline ?",
         "verso": "Isoler l'axone, conduction saltatoire", "source": new},
        {"repere": q_ref, "action": "supprimer"},
        {"repere": "c:zzzzzzzz", "action": "supprimer"},
    ])
    assert not error and "carte modifiée" in text and "question supprimée" in text and "introuvable" in text
    card = store.get_doc(cid, "cards")["cards"][0]
    assert card["id"] == card_id and card["back"] == "Isoler l'axone, conduction saltatoire" and card["source"] == new
    assert store.list_quizzes(cid) == []  # quiz vidé : supprimé
    invented, error = _call(store, "pirouette_corriger", cours=cid, elements=[
        {"repere": f"c:{card_id}", "action": "modifier", "recto": "x", "verso": "y", "source": "Phrase inventée de toutes pièces."}])
    assert error and "pas une phrase du cours" in invented
    text, error = _call(store, "pirouette_corriger", cours=cid, fini=True)
    assert not error and "terminée" in text
    assert store.previous_text(cid, fid) is None and store.outdated_items(cid) == {"questions": [], "cards": []}


def test_news_card_goes_away_once_claude_adds_to_the_course(tmp_path):
    # Claude a fait la mise à jour (cartes ajoutées) sans terminer par fini=true : l'encart ne doit pas rester
    store, cid = _store(tmp_path)
    added = "Les nœuds de Ranvier sont les interruptions de la gaine de myéline entre deux segments."
    version = TEXT + "\n" + added
    store.add_file(cid, "neuro.txt", version.encode(), version, [{"title": "Chapitre 1 : Le neurone", "line": 0}], 2)
    fid = store.get_course(cid)["files"][0]["id"]
    assert store.previous_text(cid, fid) is not None
    _, error = _call(store, "pirouette_ajouter_cartes", cours=cid, cartes=[
        {"recto": "Nœuds de Ranvier ?", "verso": "Les interruptions de la gaine de myéline", "source": added}])
    assert not error and store.previous_text(cid, fid) is None
