

def test_courses_of_a_subject_can_be_reordered(tmp_path):
    from app.storage import Store
    store = Store(tmp_path)
    course = store.create_course("Neuro")
    for name in ["Neuro C2.pdf", "Neuro C10.pdf", "Neuro C1.pdf"]:   # rangés par nom au fil de l'ajout
        store.add_file(course["id"], name, b"x", "texte")
    names = lambda: [f["name"] for f in store.get_course(course["id"])["files"]]
    assert names() == ["Neuro C1.pdf", "Neuro C2.pdf", "Neuro C10.pdf"]
    ids = [f["id"] for f in store.get_course(course["id"])["files"]]
    store.order_files(course["id"], [ids[2], ids[0], ids[1]])           # ordre choisi à la main…
    store.add_file(course["id"], "Neuro C3.pdf", b"x", "texte")         # … respecté : le nouveau va à la fin
    assert names() == ["Neuro C10.pdf", "Neuro C1.pdf", "Neuro C2.pdf", "Neuro C3.pdf"]
    store.order_files(course["id"])                                      # « Ranger par nom »
    assert names() == ["Neuro C1.pdf", "Neuro C2.pdf", "Neuro C3.pdf", "Neuro C10.pdf"]
