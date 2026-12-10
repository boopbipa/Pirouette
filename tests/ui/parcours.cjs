// Tests de parcours de l'interface (vraie page, vrai serveur, données d'exemple) : node tests/ui/parcours.cjs
// Chaque parcours est une chose qu'un étudiant fait vraiment : ouvrir chaque page, réviser, retourner une carte,
// signaler une erreur. Une erreur JavaScript sur n'importe quelle page fait échouer le test.
const { chromium } = require("playwright");
const { spawn, execFileSync } = require("child_process");
const fs = require("fs"), os = require("os"), path = require("path");

const ROOT = path.resolve(__dirname, "..", "..");
const PORT = 8900 + Math.floor(Math.random() * 90);
const BASE = `http://127.0.0.1:${PORT}`;
const PY = process.env.PYTHON || "python3";
const results = [];
let page, errors = [];

async function step(name, run) {
  errors = [];
  try {
    await run();
    if (errors.length) throw new Error(`erreur JavaScript : ${errors[0]}`);
    results.push([true, name]);
  } catch (err) {
    results.push([false, `${name} — ${String(err.message).split("\n")[0]}`]);
    // Une capture de l'écran au moment de l'échec (tests/ui/echecs/), pour comprendre sans relancer
    const shots = path.join(__dirname, "echecs");
    fs.mkdirSync(shots, { recursive: true });
    await page.screenshot({ path: path.join(shots, `${results.length}.png`) }).catch(() => {});
  }
}
const expect = (ok, what) => { if (!ok) throw new Error(what); };
const go = async (hash, wait = 900) => { await page.goto(`${BASE}/${hash}`); await page.waitForTimeout(wait); };
const flipped = () => page.evaluate(() => document.querySelector("#flashcard").classList.contains("flipped"));

(async () => {
  const data = fs.mkdtempSync(path.join(os.tmpdir(), "pirouette-ui-"));
  const [neuro, , stats] = execFileSync(PY, [path.join(__dirname, "seed.py"), data], { cwd: ROOT }).toString().trim().split(" ");
  const server = spawn(PY, ["-m", "uvicorn", "app.main:app", "--port", String(PORT), "--log-level", "warning"],
    { cwd: ROOT, env: { ...process.env, QUIZZ_DATA_DIR: data }, stdio: "inherit" });
  let browser;
  try {
    for (let i = 0; i < 60; i++) {  // le serveur démarre
      try { if ((await fetch(`${BASE}/api/config`)).ok) break; } catch {}
      await new Promise((r) => setTimeout(r, 250));
    }
    // Les parcours suivent les cartes en flashcard classique : « Apprendre pas à pas » coupé (il a son propre parcours)
    await fetch(`${BASE}/api/settings`, { method: "PUT", headers: { "Content-Type": "application/json", Origin: BASE }, body: JSON.stringify({ progressive: false }) });
    // PW_CHANNEL=chrome : le Chrome déjà installé sur la machine (celles de GitHub), sans rien télécharger
    browser = await chromium.launch(process.env.PW_CHANNEL ? { channel: process.env.PW_CHANNEL } : {});
    page = await browser.newPage({ viewport: { width: 1200, height: 850 } });
    page.on("pageerror", (e) => errors.push(e.message));

    await step("Chaque page s'ouvre sans erreur", async () => {
      const pages = ["#/accueil", "#/cours", "#/planning", `#/reviser/cours/${neuro}`, `#/reviser/cours/${neuro}/quiz`,
        `#/reviser/cours/${neuro}/cartes`, `#/reviser/cours/${neuro}/suivi`, `#/cours/${neuro}`, `#/cours/${neuro}/reglages`,
        ...["profil", "revisions", "agenda", "etat", "claude", "appareils", "clavier", "donnees", "apropos"].map((p) => `#/reglages/${p}`)];
      for (const hash of pages) {
        await go(hash, 700);
        expect(await page.evaluate(() => [...document.querySelectorAll("main .view, section.view")].some((v) => !v.hidden)), `page vide : ${hash}`);
        const alert = await page.evaluate(() => document.querySelector("dialog[open]")?.textContent.trim().replace(/\s+/g, " ").slice(0, 120));
        expect(!alert, `message d'erreur sur ${hash} : ${alert}`);
      }
    });

    await step("Accueil : la révision du moment, puis « Ensuite aujourd'hui »", async () => {
      await go("#/accueil", 1500);
      expect((await page.textContent("#rev-queue .q-hero h2")).includes("Neurosciences"), "la grande carte n'est pas Neurosciences");
      const list = await page.textContent("#rev-queue .q-list");
      expect(list.includes("Ensuite aujourd'hui") && list.includes("Cartes à revoir") && list.includes("À retravailler"), "liste « Ensuite aujourd'hui » incomplète");
      expect((await page.textContent("#rev-queue .q-done")).includes("Psychologie sociale"), "la révision faite n'est pas montrée");
    });

    await step("Matières : la pastille du jour et son explication au survol", async () => {
      await go("#/cours", 1500);
      const pills = await page.$$eval(".rev-pill", (els) => els.map((e) => [e.textContent, e.title]));
      expect(pills.some(([t, tip]) => t.startsWith("Aujourd'hui") && tip.includes("Accueil")), "pas de pastille « Aujourd'hui »");
      expect(pills.some(([t]) => t.includes("Fait")), "pas de pastille « Fait »");
    });

    await step("Réviser : la carte se retourne (clic, Espace, flèches) et se note", async () => {
      await go(`#/reviser/cours/${stats}`, 1500);
      await page.click("#weak-start", { timeout: 5000 });
      await page.waitForTimeout(900);
      expect((await page.textContent("#cards-counter")).trim() === "1 / 2", "la séance « À retravailler » n'a pas 2 cartes");
      expect((await page.textContent("#session-retry")).includes("Ratée la dernière fois"), "pas d'étiquette « Ratée la dernière fois »");
      await page.click("#flashcard"); await page.waitForTimeout(250);
      expect(await flipped(), "le clic ne retourne pas la carte");
      await page.keyboard.press(" "); await page.waitForTimeout(250);
      expect(!(await flipped()), "Espace ne retourne pas la carte");
      await page.keyboard.press("ArrowUp"); await page.waitForTimeout(250);
      expect(await flipped(), "↑ ne retourne pas la carte");
      await page.keyboard.press("ArrowRight"); await page.waitForTimeout(900);
      expect((await page.textContent("#cards-counter")).trim() === "2 / 2", "« Je savais » ne passe pas à la carte suivante");
    });

    await step("Signaler une erreur : la carte sort de la séance et la séance se termine", async () => {
      // « ⋯ » sous la carte › Signaler une erreur
      await page.click("#card-more-btn"); await page.waitForTimeout(150);
      await page.click("#card-more-menu [data-more-flag]"); await page.waitForTimeout(250);
      await page.fill("#flag-note", "réponse fausse");
      await page.keyboard.press("Enter"); await page.waitForTimeout(900);
      expect(!(await page.isHidden("#cards-done")), "l'écran de fin de séance n'apparaît pas");
      const course = await (await fetch(`${BASE}/api/courses/${stats}`)).json();
      expect(course.flagged === 1, "la carte n'est pas signalée");
    });

    await step("Une carte réussie quitte « À retravailler »", async () => {
      const progress = await (await fetch(`${BASE}/api/progress?course=${stats}`)).json();
      expect(progress.weak.cards === 1, `il devrait rester 1 notion à retravailler (la signalée), pas ${progress.weak.cards}`);
    });

    await step("Fin de séance : le score, le détail et la suite de la journée", async () => {
      await go(`#/reviser/cours/${neuro}/cartes`, 1500);
      // (apprendre pas à pas coupé : ce parcours suit les cartes en flashcard ; le mode a son propre parcours)
      await page.evaluate((id) => { state.progressive = false; startSession({ mode: "cards", course: id }, { title: "Flashcards", back: location.hash }); }, neuro);  // les 6 cartes, sans question de quiz
      await page.waitForTimeout(900);
      for (let i = 0; i < 6; i++) {
        await page.keyboard.press(" "); await page.waitForTimeout(200);
        await page.keyboard.press(i ? "ArrowRight" : "ArrowLeft"); await page.waitForTimeout(650);
      }
      await page.waitForTimeout(1200);
      expect(!(await page.isHidden("#cards-done")), "l'écran de fin n'apparaît pas");
      expect((await page.textContent("#end-ring")).trim() === "83%", `score attendu 83 %, lu ${(await page.textContent("#end-ring")).trim()}`);
      const stats = await page.textContent("#cards-summary");
      expect(stats.includes("5") && stats.includes("cartes sues") && stats.includes("pas sue"), "détail de la séance incomplet");
      expect((await page.textContent("#end-when")).includes("reviennent"), "« quand ça revient » manque");
      expect((await page.textContent("#end-next")).includes("Neurosciences"), "la suite de la journée n'est pas proposée");
    });

    await step("Apprendre pas à pas : une carte nouvelle arrive en QCM, reconnue elle compte juste", async () => {
      await page.evaluate(() => { state.progressive = true; state.session = null; });
      await page.evaluate(async (id) => { const data = await api("/api/custom-quiz", jsonBody("POST", { course: id, questions: 1, cards: 6 }));
        const only = data.items.filter((i) => i.kind === "card");
        only.forEach((i) => { i.card.reviews = 0; });
        runSession(only, { title: "Flashcards", back: "#/accueil" }); }, neuro);
      await page.waitForTimeout(700);
      expect(await page.evaluate(() => !state.session.stage && !document.querySelector("#view-cards").hidden),
        "une séance de flashcards seulement passe en QCM");
      await page.evaluate(() => { state.session = null; });
      await page.evaluate(async (id) => { const data = await api("/api/custom-quiz", jsonBody("POST", { course: id, questions: 1, cards: 6 }));
        data.items = [...data.items.filter((i) => i.kind === "card"), ...data.items.filter((i) => i.kind === "question")];
        data.items.forEach((i) => { if (i.card) i.card.reviews = 0; }); runSession(data.items, { title: "Apprendre", back: "#/accueil" }); }, neuro);
      await page.waitForTimeout(700);
      const dbg = await page.evaluate(() => ({ stage: state.session?.stage?.kind, prog: state.progressive, kind: state.session?.items[0]?.kind, rev: state.session?.items[0]?.card?.reviews, n: state.session?.items.length, view: !document.querySelector("#view-cards").hidden }));
      expect(await page.isVisible("#question-stage"), "la carte nouvelle n'arrive pas en QCM " + JSON.stringify(dbg));
      expect(await page.evaluate(() => state.session.stage?.kind === "card-choice"), "la carte n'est pas présentée en QCM");
      const n = await page.locator("#sq-answers .choice").count();
      expect(n >= 3, `pas assez de choix (${n})`);
      await page.evaluate(() => { const s = state.session; const q = s.stage.question; const i = q.choices.indexOf(q.answer);
        document.querySelectorAll("#sq-answers input")[i].checked = true; validateSessionQuestion(); });
      await page.waitForTimeout(300);
      expect(await page.isVisible("#sq-feedback"), "pas de correction après la réponse");
      const r = await page.evaluate(() => state.session.results.at(-1));
      expect(r.kind === "card" && r.rating === "good" && r.choice, `réponse mal comptée : ${JSON.stringify(r)}`);
      await page.evaluate(() => { state.session = null; });
    });

    await step("Quiz : répondre au clavier, voir la correction, passer à la suite", async () => {
      await page.evaluate(async () => { const q = (await api("/api/quizzes"))[0]; const full = await api(`/api/quizzes/${q.id}`); startQuiz(full, full.questions, { back: "#/accueil" }); });
      await page.waitForTimeout(900);
      expect((await page.textContent("#question-text")).length > 5, "la question ne s'affiche pas");
      await page.keyboard.press("1"); await page.waitForTimeout(250);
      await page.keyboard.press("Enter"); await page.waitForTimeout(600);
      expect(await page.isVisible("#feedback"), "pas de correction après la réponse");
    });

    await step("Planning : les cours, les révisions et la charge du jour", async () => {
      await go("#/planning", 1500);
      expect(await page.isVisible(".wk-day.now .wk-load"), "pas de charge affichée sous la date du jour");
      expect((await page.$$(".wk-block, .wk-rev")).length > 0, "aucune révision dans la semaine");
    });

    await step("Accueil : « Commencer » lance la révision du cours", async () => {
      await go("#/accueil", 1500);
      await page.click("#rev-queue [data-q=go]");
      await page.waitForTimeout(1000);
      expect(!(await page.isHidden("#view-cards")), "la séance ne s'ouvre pas");
      expect((await page.textContent("#cards-title")).includes("Neurosciences"), "ce n'est pas la révision de Neurosciences");
    });
  } finally {
    if (browser) await browser.close();
    server.kill();
    fs.rmSync(data, { recursive: true, force: true });
  }
  for (const [ok, name] of results) console.log(`${ok ? "✓" : "✗"} ${name}`);
  const failed = results.filter(([ok]) => !ok).length;
  console.log(failed ? `\n${failed} parcours en échec sur ${results.length}` : `\n${results.length} parcours réussis`);
  process.exit(failed || !results.length ? 1 : 0);
})();
