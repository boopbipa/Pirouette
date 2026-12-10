"""Des données d'exemple pour les tests de parcours de l'interface : python tests/ui/seed.py <dossier>."""

import sys
from datetime import date, timedelta
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))

from app.storage import Store  # noqa: E402

store = Store(Path(sys.argv[1]))
neuro = store.create_course("Neurosciences")
psycho = store.create_course("Psychologie sociale")
stats = store.create_course("Statistiques")
store.add_file(neuro["id"], "CM3 Le potentiel d'action.pdf", b"%PDF", "Le potentiel d'action est un signal électrique.")
store.add_file(psycho["id"], "CM2 L'influence sociale.pdf", b"%PDF", "L'influence sociale.")
for i in range(6):
    store.add_card(neuro["id"], f"Neuro {i} ?", f"Réponse {i}")
for i in range(4):
    store.add_card(stats["id"], f"Stats {i} ?", f"Réponse {i}")
deck = store.get_doc(stats["id"], "cards")
for card in deck["cards"][:2]:  # deux cartes ratées la dernière fois
    card.update(reviews=2, last_rating="again", status="review", lapses=1, interval=0, due=date.today().isoformat())
store.save_doc(stats["id"], "cards", deck)
course = store.get_course(psycho["id"])  # une révision déjà faite aujourd'hui
today = date.today()
course["files"][0]["rev"] = {"start": today.isoformat(), "step": 1, "due": (today + timedelta(days=1)).isoformat(),
                             "last": today.isoformat(), "score": 90}
store._save_course(course)
# Un quiz sur le cours de neurosciences (QCM, vrai/faux, réponse courte)
file_id = store.get_course(neuro["id"])["files"][0]["id"]
store.save_quiz({"title": "Le potentiel d'action", "course_id": neuro["id"], "course_name": "Neurosciences", "sources": [file_id],
                 "questions": [
                     {"type": "qcm", "question": "Qu'est-ce que le potentiel d'action ?", "choices": ["Un signal électrique", "Une hormone", "Un neurotransmetteur", "Une protéine"],
                      "answer": "Un signal électrique", "explanation": "C'est un signal électrique.", "source": "Le potentiel d'action est un signal électrique."},
                     {"type": "vrai_faux", "question": "Le potentiel d'action est un signal chimique.", "choices": ["Vrai", "Faux"], "answer": "Faux",
                      "explanation": "Il est électrique.", "source": "Le potentiel d'action est un signal électrique."},
                     {"type": "qcm", "question": "Le potentiel d'action est…", "choices": ["électrique", "mécanique", "thermique"], "answer": "électrique",
                      "explanation": "", "source": "Le potentiel d'action est un signal électrique."}]})
store.save_profile("Test")
print(neuro["id"], psycho["id"], stats["id"])
