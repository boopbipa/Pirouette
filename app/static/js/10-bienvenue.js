// ---------- Cartons de bienvenue (premier lancement) et « Quoi de neuf » (après une mise à jour) ----------
const LOGO_SVG = `<svg aria-hidden="true"><use href="#logo"/></svg>`;
const APP_ICON_SVG = `<svg viewBox="0 0 100 100" aria-hidden="true"><use href="#app-icon"/></svg>`;  // l'icône actuelle de l'app
const WELCOME_VERSION = "2";  // à augmenter quand l'interface change beaucoup : la présentation se remontre une fois
const WELCOME = [
  { art: `<span class="w-spark" style="left:30%;top:24%">✦</span><span class="w-spark" style="right:30%;bottom:22%">✦</span>
          <div class="w-logo app-logo">${APP_ICON_SVG}</div>`,
    title: "Bienvenue dans Pirouette",
    text: "Tes cours deviennent des <b>quiz</b> et des <b>flashcards</b>, et Pirouette organise tes révisions jusqu'aux partiels." },
  { art: `<div class="w-col"><div class="w-plus">+</div><div class="w-pills"><span>Un cours</span><span>Un semestre</span></div></div>`,
    title: "Ajoute tes cours",
    text: "Dans <b>Matières</b>, le petit <b>+</b> en bas : un cours (PDF, Word, PowerPoint, Pages, Keynote) ou un semestre pour les ranger. Pirouette le <b>découpe en chapitres</b>." },
  { art: `<div class="w-col"><div class="w-bubble"><div class="w-who"><i></i>À coller dans l'app Claude</div>
          Pirouette : crée un quiz qui couvre tout le chapitre « L'ADN » du cours « Biologie »…<span class="w-copy">Copier la demande</span></div>
          <span class="w-check">✓ Chaque question vérifiée dans ton cours</span></div>`,
    title: "Des quiz faits par Claude",
    text: "Branche l'app Claude (Réglages), puis dans <b>Cours</b> : <b>Créer</b> → <b>Copier la demande</b> → colle-la dans Claude. Il lit le chapitre et range le quiz dans Pirouette." },
  { art: `<div class="w-col"><div class="w-tabs"><span class="on">Aujourd'hui</span><span>Quiz</span><span>Cartes</span><span>Suivi</span></div>
          <div class="w-today"><i></i><b>Révision du jour</b><span>Commencer</span></div></div>`,
    title: "Une matière, quatre onglets",
    text: "<b>Aujourd'hui</b> : ta révision du jour. <b>Quiz</b> et <b>Cartes</b> : tu choisis combien en faire, en glissant dans la barre orange. <b>Suivi</b> : ta progression et ton rétroplanning. Pour organiser tes cours : <b>Cours</b> ; pour le nom, le semestre, les partiels : <b>⚙ Réglages</b>, à droite des onglets." },
  { art: `<div class="w-cards"><div class="w-mini silver"><div>◇ NOUVELLE<em>L'ADN ?</em><span>001</span></div></div>
          <div class="w-mini gold"><div>◆◆ EN COURS<em>La mitochondrie ?</em><span>002</span></div></div>
          <div class="w-mini holo"><div>★ ACQUISE<em>Le neurone ?</em><span>003</span></div></div></div>`,
    title: "Un peu chaque jour",
    text: "Tes flashcards reviennent <b>au bon moment</b>, avec des questions de tes quiz. Chaque carte gagne en rareté quand tu la sais : argent, or, puis <b>holographique</b>." },
  { art: `<div class="w-col"><div class="w-phone"><i></i><b>Ta séance du jour</b><span>Commencer</span></div>
          <span class="w-check">✓ Même hors connexion</span></div>`,
    title: "Aussi sur ton téléphone",
    text: "<b>Réglages › Téléphone et tablette</b> : scanne le code avec ton iPhone, ton iPad ou ton Android, et révise partout. Tes réponses reviennent sur ton ordinateur." },
  { art: `<div class="w-col"><div class="w-cal">${"l1 . l2 l1 . l3 . l2 l1 . l3 l2 . l1 . l2 l3 l1 l2 exam exam".split(" ").map((c) => `<i class="${c === "." ? "" : c}"></i>`).join("")}</div>
          <span class="w-flag">Partiels dans <b>26 jours</b></span></div>`,
    title: "Prêt le jour J",
    text: "Indique ta <b>semaine de partiels</b> : les révisions s'organisent pour que tout soit revu à temps, et tu t'entraînes avec des <b>partiels blancs</b> notés sur 20.",
    last: "Importer un cours" },
];
// Les nouveautés de chaque version (le carton « Quoi de neuf » ne s'affiche que si la version en a)
const WHATS_NEW = {
  "0.78.3": [
    ["👥", "Social en onglets", "Amis · Messages · Défis · Quiz en direct · Mon compte, avec une pastille sur ce qui t'attend"],
  ],
  "0.78.2": [
    ["▶", "Le tutoriel en entier", "En le revoyant, chaque étape est là : celles déjà faites le disent, avec « Suivant » (ou les refaire)"],
  ],
  "0.78.1": [
    ["▶", "Revoir le tutoriel", "Réglages → Tutoriel : la présentation du début, en plein écran, quand tu veux"],
    ["≡", "Réglages plus stables", "La colonne de gauche ne saute plus quand on passe d'une rubrique à l'autre (Mises à jour…)"],
  ],
  "0.78.0": [
    ["👥", "« Social »", "Le menu Défis devient Social : tes amis, tes défis, les quiz en direct et les partages au même endroit, avec une pastille quand on t'invite ou te défie"],
    ["🔔", "Me prévenir", "Une notification de l'ordinateur quand on t'écrit, t'invite ou te défie (Social → Me prévenir)"],
    ["📱", "Ton téléphone", "Sur la page Matières, Pirouette te propose de connecter ton téléphone pour réviser partout"],
    ["⚙", "Cours | Réglages à droite", "Le groupe « Cours | Réglages » d'une matière est rangé à droite des onglets"],
    ["🩺", "Brancher Claude", "Le diagnostic de l'app Claude dit maintenant quoi faire (connexion expirée, Claude à relancer…)"],
  ],
  "0.77.0": [
    ["📚", "Envoie toutes tes matières d'un coup", "Dans une conversation, « + » → « Envoyer des matières » : coche celles que tu veux, ou « Tout »"],
    ["✦", "« Tout ajouter »", "Tu as reçu plusieurs matières ? Un bouton les ajoute toutes, chacune dans ta matière du même nom"],
    ["🔍", "Comparer avant d'ajouter", "Une carte ou une question que tu as déjà, avec une autre réponse : garde la tienne, prends la sienne, les deux, ou signale le problème"],
    ["●", "L'icône à ta couleur", "La couleur choisie dans Réglages colore aussi l'icône du chat, dans l'app et dans le Dock"],
  ],
  "0.76.0": [
    ["⚙", "« Cours » et « Réglages »", "À droite des onglets d'une matière : « Cours » pour tes fichiers, quiz et flashcards, « ⚙ Réglages » pour son nom, son semestre et ses partiels"],
    ["✎", "Le crayon du semestre", "Son nom, et la liste de ses matières : un clic t'emmène dans les réglages de la matière"],
    ["✦", "Des icônes qu'on voit", "Les icônes des semestres restent visibles, discrètes, et ressortent au survol"],
  ],
  "0.75.0": [
    ["⇅", "Range tes matières comme tu veux", "Attrape une matière et glisse-la : les autres s'écartent pour lui faire place, dans son semestre ou un autre. L'ordre est gardé"],
    ["⚙", "« Gérer » une matière", "« Mes cours » s'appelle « Gérer » ; les réglages de la matière (nom, semestre, partiels, import) sont en bas de la page, plus de menu Options caché"],
    ["✎", "Des cartes plus claires", "Claude écrit chaque recto comme une vraie question, avec son contexte, et le relit avant de l'enregistrer"],
    ["←", "Revenir en arrière", "Glisse à deux doigts vers la droite sur le trackpad (hors quiz et révisions) pour revenir à la page précédente"],
    ["🃏", "Sur le téléphone", "Séances de 30 et « Une autre série » sur tout le semestre, paquet de cartes, cartes qui se retournent en glissant"],
  ],
  "0.74.7": [
    ["✦", "Une lumière plus douce", "Au survol de la révision du jour, la couleur naît sous « Commencer » et s'élargit en douceur, sans bord net"],
  ],
  "0.74.6": [
    ["→", "Des bandeaux qui invitent à commencer", "Passe la souris sur la révision du jour : la couleur de « Commencer » s'étend sur tout le bandeau"],
  ],
  "0.74.5": [
    ["★", "Un seul pourcentage d'avancée", "La pastille ★ et « Prêt pour les partiels ? » donnent le même chiffre : tes cartes et tes quiz réunis"],
  ],
  "0.74.4": [
    ["◔", "Les mêmes chiffres partout", "Le rond d'une matière dans la liste et celui de sa révision du jour comptent la même chose ; ronds un peu plus grands"],
    ["✦", "Bandeau du jour cliquable", "Sur Mes matières, tout le bandeau lance la révision du jour, avec le reflet au survol"],
  ],
  "0.74.3": [
    ["✓", "La révision du jour se termine vraiment", "Toutes tes cartes et tes questions du jour passées une fois (justes ou fausses) : 100 %, puis ✓"],
    ["🐱", "Petites retouches", "« Quitter la révision ? » avec la nouvelle icône, « Clair / Sombre » pendant les quiz, plus de crayon sur les matières"],
  ],
  "0.74.2": [
    ["◔", "L'avancement du jour", "Les ronds se remplissent au fil de ta révision du jour (en %), puis ✓ quand c'est fini"],
    ["★", "Ce que tu sais déjà", "La pastille ★ à côté de chaque matière : la part de cartes acquises (passe dessus pour le détail)"],
  ],
  "0.74.1": [
    ["◔", "L'avancement du jour", "Le rond de « Révision du jour » se remplit au fil de ta révision (en %), puis ✓ quand c'est fini"],
  ],
  "0.74.0": [
    ["⤢", "Un zoom tout doux", "Pince la carte : elle suit tes doigts comme une photo, sans trembler ni flou, et le reste s'efface autour"],
    ["↓", "Les flèches dans les quiz", "↓ et ↑ passent d'une réponse à l'autre, Entrée valide"],
    ["✓", "Des boutons qui restent calmes", "« Je savais » ne grossit plus quand tu réponds, et rester appuyé ne sélectionne plus le texte"],
  ],
  "0.73.5": [
    ["▢", "Un bouton plus discret", "« Retourner la carte » est un petit bouton au centre ; les deux réponses en sortent une fois la carte retournée"],
  ],
  "0.73.4": [
    ["〰", "Des crans plus serrés", "La barre « Combien de cartes ? » vibre deux fois plus souvent en glissant, toujours discrètement"],
  ],
  "0.73.3": [
    ["⚙︎", "Réglages", "Le titre reste avec le menu quand tu fais défiler ; la couleur de l'app, roue à gauche et réglages à droite"],
    ["〰", "Un retour plus discret", "La barre « Combien de cartes ? » ne fait plus vibrer le trackpad qu'à chaque palier, comme un cran"],
  ],
  "0.73.2": [
    ["✓", "Révision du jour d'un seul cours", "Choisir un cours de la matière (« Le rêve »…) propose bien ses cartes du jour"],
    ["✎", "Mise à jour avec Claude", "L'encart « Ton cours a changé » disparaît dès que Claude a mis le cours à jour"],
    ["↔", "Plus fluide", "Passer de Réviser à Mes cours ne recharge plus toute la page : le titre et les onglets restent en place"],
  ],
  "0.73.1": [
    ["▢", "Tes cartes à part", "Dans Cartes : d'un côté « Réviser tes cartes », de l'autre ta collection, pour les voir et les modifier"],
  ],
  "0.73.0": [
    ["▢", "Toutes tes cartes dans Cartes", "Elles dépassent sous la barre : fais défiler pour les voir. Le crayon pour modifier, « + Écrire une carte » pour en ajouter"],
    ["≡", "Mes cours en accordéon", "Un clic sur un cours le déplie juste en dessous, un second le replie"],
    ["+", "Ajouter un cours", "Le petit « + » au bout de la liste (tu peux aussi y glisser un fichier)"],
  ],
  "0.72.0": [
    ["✎", "Mes cours à côté des onglets", "Un clic pour y aller, un clic pour revenir à Aujourd'hui, Quiz, Cartes ou Suivi"],
    ["☾", "Jour ou nuit pendant les quiz", "Choisis-le dans Réglages, ou « Automatique » pour suivre ton ordinateur"],
    ["▢", "Des cartes plus simples", "Le nom de la matière au-dessus, et « Retourner la carte » (Espace) avant de répondre"],
  ],
  "0.71.0": [
    ["✦", "Plus simple, plus léger", "Plus de chapitres ni de découpe : tout se range par cours. Les options secondaires sont dans « ⋯ »"],
    ["◎", "Prêt pour les partiels ?", "Dans Suivi : où tu en es pour la matière, et cours par cours"],
    ["▤", "Le téléphone à niveau", "Retourner ou écrire la réponse, la grille des cartes, et « ✓ Juste / ✗ Faux » bien visible"],
  ],
  "0.70.3": [
    ["→", "Un clic suffit", "Tout le bandeau « Révision du jour » lance la révision, n'importe où"],
  ],
  "0.70.2": [
    ["✦", "Tes cartes, partout pareilles", "Dans « Mes cours », les flashcards ont le même visuel que pendant les révisions"],
  ],
  "0.70.1": [
    ["✓", "Juste ou faux, sans hésiter", "Une pastille « ✓ Juste » ou « ✗ Faux » et une couleur plus franche après chaque réponse"],
  ],
  "0.70.0": [
    ["▤", "Quiz rangés par cours", "Dans une matière à plusieurs cours, chaque cours a ses quiz et sa jauge « au hasard »"],
    ["☾", "Jour / nuit sur le téléphone", "L'interrupteur soleil / lune en haut des quiz et des cartes, aussi sur ton téléphone"],
  ],
  "0.69.11": [
    ["⤢", "Plein écran", "Sur un Mac à encoche, le haut de la page n'est plus caché sous la barre"],
  ],
  "0.69.10": [
    ["⇆", "« J'avais bon / faux » au clavier", "Flèche gauche : j'avais faux · flèche droite : j'avais bon (comme pour les cartes)"],
  ],
  "0.69.9": [
    ["◯", "Juste ou faux, d'un coup d'œil", "Quand tu valides une réponse écrite, un contour vert ou rouge en fait le tour puis s'efface"],
    ["⤢", "Zoom sur une carte", "La carte reste claire : seul le reste de l'écran s'efface"],
  ],
  "0.69.8": [
    ["●", "La matière en contexte", "Pendant les quiz, le nom de la matière revient discrètement au-dessus de la question"],
  ],
  "0.69.7": [
    ["⤢", "Zoom plus fluide", "La carte suit tes doigts sans effet de flou quand tu zoomes vite"],
  ],
  "0.69.6": [
    ["☾", "Jour / nuit en haut à droite", "L'interrupteur se voit bien, même sur le noir"],
  ],
  "0.69.5": [
    ["−", "Onglet Cartes allégé", "Retourner ou écrire la réponse : ça se choisit pendant la révision, en haut à droite"],
  ],
  "0.69.4": [
    ["≋", "La jauge suit ton doigt", "Un petit clic du trackpad à chaque nombre (de 5 en 5 avec Maj)"],
  ],
  "0.69.3": [
    ["○", "Bandeau du jour plus sobre", "Fond uni : la couleur n'apparaît qu'au passage de la souris"],
  ],
  "0.69.2": [
    ["●", "Révision du jour à ta couleur", "Au survol, le bandeau s'éclaire de la couleur de la matière, comme sur l'accueil"],
  ],
  "0.69.1": [
    ["⤢", "Zoom sur une carte", "La carte reste nette (seul le fond se floute) et vient au milieu de la fenêtre"],
  ],
  "0.69.0": [
    ["✎", "Claude relit tes cartes", "« Relire avec Claude » (Cours › Flashcards) ou « ⋯ › Clarifier avec Claude » : il reformule ce qui ne se comprend pas sorti du cours"],
    ["✦", "Des cartes qui se comprennent seules", "Les nouvelles cartes et questions donnent leur contexte (plus de « cette investigation » sans dire laquelle)"],
    ["−", "Plus épuré", "Moins d'étiquettes au-dessus des questions, et la révision du jour mêle toujours cartes et quiz"],
  ],
  "0.68.1": [
    ["◉", "Ta réponse bien visible", "La réponse choisie se remplit de couleur et le reste, même quand la souris s'en va"],
  ],
  "0.68.0": [
    ["▦", "Tes flashcards en un coup d'œil", "Choisis combien de cartes réviser, et déplie la grille de tout ton paquet"],
    ["☾", "Mode jour ou nuit", "Un petit interrupteur en haut des quiz et des séances"],
    ["⋯", "Des cartes plus épurées", "Plus de texte d'aide ; « ⋯ » pour modifier ou supprimer une carte"],
    ["⇧", "De 5 en 5", "Garde Maj enfoncée en glissant la jauge"],
  ],
  "0.67.1": [
    ["☺", "Amis plus clairs", "Une poubelle pour retirer un ami, et l'ajout par code toujours visible"],
  ],
  "0.67.0": [
    ["✦", "Une présentation à jour", "Elle se remontre une fois : le « + », les onglets d'une matière, le téléphone"],
    ["+", "Le « + » plus précis", "Il s'ouvre seulement quand la souris est dessus, et devient orange"],
  ],
  "0.66.5": [
    ["〰", "Un tic plus discret", "La barre orange ne fait plus « tic » à chaque nombre, seulement aux repères (5, 10, 15…)"],
  ],
  "0.66.6": [
    ["+", "Un « + » bien centré", "Il tourne pile sur son centre"],
  ],
  "0.66.4": [
    ["+", "Le « + » des matières", "Il fait un quart de tour, et les choix sortent dessous"],
    ["▯", "Le téléphone, plus simple", "Une seule séance du jour, préparée pour toi (cartes et questions de toutes tes matières), et une barre en bas : Aujourd'hui · Matières · Réglages"],
  ],
  "0.66.3": [
    ["+", "Matières plus légères", "Plus de boutons en haut : un petit « + » en bas pour ajouter un cours ou un semestre. Les messages verts disparaissent tout seuls"],
  ],
  "0.66.2": [
    ["〰", "Un petit « tic » sous le doigt", "Sur Mac avec un trackpad, la barre orange fait un tic très léger à chaque nombre"],
    ["▭", "Cartes, sur le téléphone", "Choisis combien de cartes réviser avec la barre : d'abord celles à revoir, puis celles où tu bloques"],
  ],
  "0.66.1": [
    ["●", "Une bulle toute ronde", "Dans le bouton des messages, la bulle prend la forme du chat (sans les oreilles)"],
  ],
  "0.66.0": [
    ["☀︎", "Une matière, quatre onglets", "Aujourd'hui (ta révision du jour), Quiz, Cartes et Suivi (avec le rétroplanning). Moins de choses à l'écran, chaque bouton fait ce qu'il dit"],
    ["✎", "« Mes cours », à part", "À droite du nom de la matière : ajouter, modifier ou réorganiser ses cours, chapitres, quiz et flashcards"],
    ["▬", "Une barre à faire glisser", "Pour choisir combien de questions : glisse dans la barre orange. Aussi sur le téléphone, qui a maintenant les mêmes onglets"],
  ],
  "0.65.4": [
    ["☰", "Des quiz plus lisibles", "Réviser › Quiz : juste le titre et le nombre de questions ; un clic, et tu choisis combien en faire (de 5 au quiz entier)"],
    ["●", "Les partiels à côté du bonjour", "Sur la page Matières, en un coup d'œil"],
  ],
  "0.65.3": [
    ["▣", "QR code bien centré", "Le code à scanner pour ajouter un téléphone est centré, avec sa marge : l'appareil photo le trouve tout de suite"],
  ],
  "0.65.2": [
    ["?", "Faire un quiz à la carte", "Dans une matière, onglet Quiz › Choisir… : toute la matière ou certains chapitres, le nombre de questions, et des flashcards en plus si tu veux"],
    ["▯", "Téléphone et tablette", "La page marche aussi sur Android et sur les tablettes Windows. Sur le téléphone : la carte se retourne autant qu'on veut, et quitter un quiz demande confirmation"],
  ],
  "0.65.1": [
    ["☾", "Une nouvelle icône", "Le chat qui fait la sieste : dans le Dock, sur Windows, dans l'app et sur ton iPhone"],
  ],
  "0.65.0": [
    ["▯", "Sur ton iPhone et ton iPad", "Réglages › iPhone et iPad : scanne le code avec ton téléphone, et révise tes flashcards et tes quiz partout, même hors connexion. Tes réponses reviennent sur ton Mac"],
    ["⚖", "Le poids de tes révisions", "Réglages › Sauvegarde : combien pèsent tes quiz et tes flashcards"],
  ],
  "0.64.2": [
    ["●", "Une couleur par matière", "Chaque matière a maintenant sa propre couleur (elles ne se répètent qu'au-delà de 10 matières)"],
    ["☺", "Amis plus clairs", "Une ligne courte par ami (un clic pour lui écrire), une recherche quand la liste s'allonge, et l'ajout rangé derrière « + Ajouter »"],
  ],
  "0.64.1": [
    ["＋", "Des captures dans tes retours", "Feedback : joins des captures d'écran ou des fichiers (glisse-les, choisis-les, ou colle une capture avec ⌘V)"],
  ],
  "0.64.0": [
    ["⏱", "Quiz en direct", "Dans une conversation : + → Quiz en direct. Tout le monde a la même question en même temps, 20 secondes, le plus rapide marque le plus de points"],
  ],
  "0.63.0": [
    ["✦", "Un nouveau design", "La police du Mac, un fond crème, des cartes qui flottent, des onglets en verre : plus sobre, plus net"],
    ["▦", "Plus d'accueil", "Pirouette s'ouvre sur tes matières, avec ta révision du jour en haut ; une couleur douce par matière"],
    ["▤", "Séances en mode concentration", "Fond noir, rien que la carte : plaque blanche en mode clair, graphite en mode sombre ; elle s'incline sous la souris et passe devant tout quand tu zoomes"],
    ["✓", "Réponses plus douces", "Au clic, la couleur part de l'endroit cliqué : vert sauge si c'est juste, rose brique sinon"],
    ["≡", "Gérer et Réglages rangés", "Une ligne par cours dans Gérer ; les Réglages ont un menu à gauche, comme sur Mac"],
    ["💬", "Aperçu des messages", "Passe la souris sur la bulle : tes messages non lus s'affichent sans rien ouvrir"],
  ],
  "0.62.2": [
    ["✎", "Ton prénom dans Réglages", "Une fois enregistré, il s'affiche simplement, avec un crayon pour le changer"],
  ],
  "0.62.1": [
    ["≡", "Onglets toujours à la même place", "Réviser · Rétroplanning · Suivi · Gérer, juste sous le titre de la matière"],
    ["✦", "En-tête de « Gérer » allégé", "Le semestre se change dans Options ; la date des partiels n'encombre plus le haut"],
  ],
  "0.62.0": [
    ["▦", "Matières : réviser et gérer au même endroit", "« Mes cours » et « Réviser » ne font plus qu'un. Un clic sur une matière : on révise ; l'onglet « Gérer » (ou le crayon) pour ses cours, quiz et flashcards"],
    ["✎", "Matière › cours", "Une matière (Neurosciences…) contient des cours : un fichier déposé = un cours"],
    ["✦", "« Créer avec Claude »", "Un cours tout juste ajouté : un seul bouton, Claude le découpe puis crée quiz et flashcards"],
    ["≡", "Plus léger", "Moins de texte partout, et des tuiles qui réagissent au survol"],
  ],
  "0.61.2": [
    ["✦", "Bulle des messages plus simple", "Une bulle toute simple, sans oreilles ni points"],
    ["⇩", "Demande pour Claude plus courte", "La boîte de la demande ne prend plus toute la place : le bouton Copier est visible sans faire défiler"],
  ],
  "0.61.1": [
    ["＋", "Nouveau cours bien rangé", "Il est proposé d'office dans le dernier semestre où tu as rangé un cours"],
    ["✓", "Cartes plus justes", "Claude vérifie que le verso répond bien au recto (et la réponse à la question)"],
    ["✦", "Cartes plus calmes", "La carte ne tremble plus sur un coin, et « Carte acquise ! » s'affiche en haut, brièvement"],
  ],
  "0.61.0": [
    ["⟳", "Claude met ton cours à jour", "Nouvelle version d'un fichier : « Mettre à jour avec Claude » ajoute des questions et des cartes sur les nouveautés, et corrige ou supprime celles qui sont dépassées"],
    ["✎", "Le suivi est gardé", "Une carte ou une question corrigée garde ses révisions ; « Vérifier moi-même » reste possible"],
  ],
  "0.60.1": [
    ["🐱", "La bulle aux couleurs de Pirouette", "En bas à droite : la tête du chat qui parle, comme l'icône de l'app"],
    ["✦", "Icônes plus sobres", "Les emojis en couleur laissent la place à des icônes au trait, dans les menus, les nouveautés et le chrono"],
  ],
  "0.60.0": [
    ["💬", "La bulle des messages", "En bas à droite, sur toutes les pages : tes conversations et tes amis ; chaque conversation s'ouvre dans une petite fenêtre qu'on réduit ou ferme"],
    ["⚔️", "L'onglet Défis revient", "Rien que les défis et ton compte ; les amis sont dans la bulle des messages"],
  ],
  "0.59.0": [
    ["✎", "Modifier ou supprimer un message", "Sous tes messages : « Modifier » (le texte) et « Supprimer » (il disparaît aussi chez les autres)"],
    ["🔔", "Notification de message", "Pastille sur Social et sur Messages, et un petit mot en bas de l'écran quand un message arrive"],
    ["📚", "Envoyer un cours entier", "La liste ne montre plus que les cours, avec tous leurs fichiers"],
  ],
  "0.58.4": [
    ["👥", "Onglet Social", "Messages, défis et amis réunis dans un seul onglet, en haut de l'app"],
  ],
  "0.58.3": [
    ["⟳", "Mises à jour sans quitter (Windows)", "La nouvelle version se télécharge seule et s'installe quand tu fermes Pirouette, comme d'habitude"],
  ],
  "0.58.2": [
    ["🔔", "Recherche régulière", "Pirouette regarde s'il y a une nouvelle version au lancement, puis toutes les 3 heures"],
  ],
  "0.58.1": [
    ["🔌", "App Claude 2026 sous Windows", "Pirouette s'inscrit aussi dans le nouveau dossier de l'app Claude (AppData\\Local\\Claude)"],
  ],
  "0.58.0": [
    ["◐", "Clair ou sombre", "Réglages → « Clair ou sombre » : automatique comme ton ordinateur, ou toujours clair, ou toujours sombre"],
  ],
  "0.57.2": [
    ["🩺", "Diagnostic plus complet", "Il dit aussi quelle app Claude est ouverte, et ce que contiennent ses dossiers"],
  ],
  "0.57.1": [
    ["🩺", "Diagnostic de l'app Claude", "Réglages → App Claude → « Brancher à la main » : où Pirouette a écrit, et ce que disent les journaux de Claude"],
  ],
  "0.57.0": [
    ["💬", "Messages", "Écris à tes amis, crée des groupes de révision, et envoie-leur tes quiz, flashcards, cours ou défis"],
    ["🏁", "Scores partagés", "Quand un ami fait le quiz que tu lui as envoyé, son score s'affiche dans la conversation"],
  ],
  "0.56.1": [
    ["⇩", "Windows sans installation", "Ordinateur d'établissement qui bloque l'installateur : une version à dézipper, Pirouette-Windows-Portable.zip"],
  ],
  "0.56.0": [
    ["☑", "Réviser plusieurs cours d'un coup", "Réviser → « Choisir des cours… » : des cours entiers ou certains fichiers, de matières différentes"],
    ["★", "Sélections enregistrées", "Donne un nom à ta sélection (« Partiel Psycha ») : elle t'attend en haut de Réviser"],
  ],
  "0.55.2": [
    ["✎", "Renommer un cours", "Le crayon à côté de son titre (ou double-clic sur l'onglet) ; sans renommer, plus de « .pages » ni de « _ »"],
  ],
  "0.55.1": [
    ["⟳", "Mises à jour sous Windows", "Quitter Pirouette installe vraiment la nouvelle version, puis la rouvre ; si ça coince, l'installateur s'ouvre"],
  ],
  "0.55.0": [
    ["＋", "Nouveau cours plus simple", "Range ton fichier dans un cours qui existe déjà, ou crée-en un ; le dernier semestre choisi est proposé d'office"],
    ["⇄", "Déplacer un fichier", "Dans « Modifier » : vers un autre cours, avec ses quiz et flashcards si tu veux"],
    ["✦", "« Tout préparer » à sa place", "En haut du cours, seulement tant qu'il n'a ni quiz ni flashcards"],
  ],
  "0.54.1": [
    ["🔌", "App Claude sous Windows", "Le branchement marche aussi avec l'app Claude récente pour Windows (elle lisait un autre fichier)"],
    ["✎", "Brancher à la main", "Réglages → App Claude : le texte à coller et le fichier où le coller, si jamais"],
  ],
  "0.54.0": [
    ["✦", "Tout passe par l'app Claude", "L'IA locale n'est plus proposée : moins de boutons, une seule façon de créer quiz et cartes"],
    ["≡", "Page du cours allégée", "« Créer » seulement sur les chapitres vides (sinon dans « … »), « Tout préparer » seulement s'il reste à faire"],
  ],
  "0.53.0": [
    ["📚", "Défi sur tout un cours", "Dans Défis : un quiz ou tout un cours, de 5 à 20 questions"],
    ["⏱", "Défis chronométrés", "2, 5, 10 ou 15 minutes pour tout le défi ; à zéro, les questions sans réponse comptent fausses"],
  ],
  "0.52.0": [
    ["G", "Se connecter avec Google", "Dans Défis : ton compte (amis, scores) te suit sur tous tes ordinateurs"],
  ],
  "0.51.0": [
    ["🏆", "Défis entre amis", "Onglet Défis : un pseudo, tes amis par leur code, et 10 questions de tes quiz à faire chacun, avec classement"],
  ],
  "0.50.0": [
    ["🪟", "Pirouette pour Windows", "Une version Windows (bêta) est disponible : à partager avec tes amis sur PC"],
  ],
  "0.49.0": [
    ["←", "Revenir en arrière", "« ← Précédent » dans les révisions : reviens sur une carte ou une question et change ta réponse"],
    ["🔍", "Zoomer sur une carte", "Pince le trackpad, la souris sur la flashcard : elle grandit par-dessus la page"],
    ["🎲", "Réponses mélangées", "La bonne réponse d'un QCM n'est plus souvent la première"],
    ["⏱", "Révision du jour plus courte", "30 cartes et questions au plus (réglable), sans doublon ; le reste attend demain"],
    ["🦙", "IA locale en option", "Plus demandée au démarrage : à activer dans Réglages si tu la veux"],
  ],
  "0.48.0": [
    ["⇩", "Importer dans un cours", "« Gérer le cours » → « Importer quiz et flashcards » : un paquet .zip ou un .txt, directement dans ce cours"],
  ],
  "0.47.0": [
    ["✂", "Claude découpe ton cours", "Un cours pas encore découpé ? « Avec l'app Claude » : il trouve les chapitres, puis crée quiz et flashcards"],
    ["↻", "Toujours à jour", "En revenant dans Pirouette, la page du cours montre ce que Claude vient d'ajouter"],
  ],
  "0.46.0": [
    ["🎲", "10 questions au hasard", "Dans Réviser → Quiz, un tirage dans tous les quiz du cours, tous chapitres confondus"],
    ["⇄", "Quiz entier ou 10 questions", "Un grand quiz se fait en entier ou sur 10 questions, au choix"],
  ],
  "0.45.1": [
    ["🔀", "Révision du jour mélangée", "Cartes et questions arrivent dans le désordre, plus dans l'ordre des chapitres"],
  ],
  "0.45.0": [
    ["●", "Réponse choisie en couleur", "Dans un quiz, la réponse sélectionnée se colore de ta couleur d'accent au lieu d'un contour noir"],
    ["🐱", "Fenêtres de confirmation Pirouette", "« Tu es sûr de vouloir quitter ? », « Supprimer ? »… s'affichent dans un panneau aux couleurs de l'app"],
  ],
  "0.44.0": [
    ["✂", "Découper quand tu veux", "Un cours importé reste d'un bloc : Pirouette propose de le découper (IA, rapide ou pas du tout)"],
    ["⌫", "Effacer les chapitres", "Dans « Modifier », un fichier peut redevenir un seul bloc (quiz et cartes gardés)"],
    ["◌", "Barre en verre", "La barre du haut laisse voir la page en transparence"],
  ],
  "0.43.0": [
    ["📚", "Un onglet par cours", "Dans une matière, chaque cours (fichier) a son onglet : ses chapitres, quiz et flashcards à part"],
    ["🎯", "Réviser un seul cours", "Dans Réviser, choisis « Toute la matière » ou un cours ; « Tout réviser » mélange cartes et quiz"],
  ],
  "0.42.0": [
    ["📚", "Une matière, plusieurs cours", "« + Ajouter un cours » : chaque fichier a ses chapitres, quiz et flashcards, sans mélange"],
    ["⇆", "Flashcards : Mélanger", "Rebats les cartes qui restent, à tout moment de la séance"],
    ["▾", "Page du cours plus courte", "Chapitres, quiz et flashcards se replient d'un coup"],
  ],
  "0.41.0": [
    ["🂠", "Flashcards dans Réviser", "Un accès rien que pour les cartes : à revoir, là où je bloque ou tout le paquet, par chapitre"],
    ["?", "Quiz par chapitre", "Dans Réviser → Quiz, filtre les quiz d'un chapitre ; la maîtrise par chapitre passe dans Suivi"],
    ["🐱", "Pirouette sur tes cartes", "La tête du chat, à la couleur que tu as choisie"],
  ],
  "0.40.0": [
    ["⇆", "Flashcards à glisser", "Retourne la carte, puis lance-la à droite si tu savais, à gauche sinon (ou ← / →)"],
    ["?", "« Je ne sais pas »", "Pour les réponses à écrire : comptée fausse tout de suite, sans taper un mot au hasard"],
    ["🦙", "Tuto IA locale", "Réglages → IA locale : installer Ollama pas à pas, en cartons"],
  ],
  "0.39.0": [
    ["⌨", "Tout au clavier", "Quiz, révisions et partiels sans la souris ; touches réglables dans Réglages"],
    ["✦", "Cartons de bienvenue", "Pirouette se présente en 5 cartons (à revoir depuis Réglages)"],
    ["▦", "Mes cours et Réviser se ressemblent", "Même grille ; Réviser montre ta maîtrise"],
  ],
};

function openWelcome(slides, { onDone = null } = {}) {
  state.welcome = { slides, index: 0, onDone };
  renderWelcome();
  $("#welcome-dialog").showModal();
  $("#welcome-next").focus();
}
function renderWelcome() {
  const { slides, index } = state.welcome;
  const slide = slides[index];
  const last = index === slides.length - 1;
  $("#welcome-art").className = `welcome-art${slide.small ? " small" : ""}`;
  $("#welcome-art").innerHTML = slide.art;
  $("#welcome-body").innerHTML = `<h2>${slide.title}</h2>${slide.text ? `<p>${slide.text}</p>` : ""}${
    slide.tips ? `<ul class="w-tips">${slide.tips.map((t) => `<li>${t}</li>`).join("")}</ul>` : ""}${slide.html || ""}`;
  $("#welcome-dots").innerHTML = slides.length > 1 ? slides.map((_, i) => `<i class="${i === index ? "on" : ""}"></i>`).join("") : "";
  $("#welcome-skip").hidden = last;
  $("#welcome-next").textContent = last ? (slide.last && !state.welcome.hasCourses ? slide.last : slide.done || "C'est parti") : "Suivant";
}
function closeWelcome(finished) {
  const { onDone, slides, index } = state.welcome || {};
  $("#welcome-dialog").close();
  if (onDone) onDone(finished && index === slides.length - 1);
}
$("#welcome-next").addEventListener("click", () => {
  const w = state.welcome;
  if (w.index < w.slides.length - 1) { w.index += 1; return renderWelcome(); }
  closeWelcome(true);
});
$("#welcome-skip").addEventListener("click", () => closeWelcome(false));
$("#welcome-dialog").addEventListener("keydown", (e) => {
  const w = state.welcome;
  if (e.key === "ArrowRight") { e.preventDefault(); $("#welcome-next").click(); }
  if (e.key === "ArrowLeft" && w.index > 0) { e.preventDefault(); w.index -= 1; renderWelcome(); }
});
$("#welcome-dialog").addEventListener("cancel", () => closeWelcome(false));  // Échap

function showWelcome(settings, { replay = false } = {}) {
  api("/api/courses").then((courses) => {
    openWelcome(WELCOME, { onDone: (finished) => {
      if (!replay) api("/api/settings", jsonBody("PUT", { welcome_seen: WELCOME_VERSION })).catch(() => {});
      // Dernier carton, sans cours encore : on crée le premier
      if (finished && !courses.length) { go("#/cours"); setTimeout(() => $("#new-course-btn")?.click(), 300); }
    } });
    state.welcome.hasCourses = courses.length > 0;
    renderWelcome();
  }).catch(() => {});
}
function showWhatsNew(version) {
  const items = WHATS_NEW[version];
  openWelcome([{ small: true, art: `<span class="w-new">VERSION ${escapeHtml(version.replace(/\.0$/, ""))}</span><div class="w-logo small app-logo">${APP_ICON_SVG}</div>`,
    title: "Quoi de neuf", done: "C'est parti",
    html: `<ul class="w-whatsnew">${items.map(([icon, title, text]) => `<li><span class="w-ic">${icon === "🐱" ? LOGO_SVG : NEWS_ICONS[icon] ? svgIcon(ICONS[NEWS_ICONS[icon]]) : icon}</span><div>${title}<small>${text}</small></div></li>`).join("")}</ul>` }],
  { onDone: () => api("/api/settings", jsonBody("PUT", { welcome_seen: version })).catch(() => {}) });
}
// Tuto de l'IA locale (Réglages) : installer Ollama, télécharger un modèle (ici ou au Terminal), vérifier
const cmd = (text) => `<div class="w-cmd"><code>${escapeHtml(text)}</code><button class="ghost small" type="button" data-copy="${escapeHtml(text)}">Copier</button></div>`;
function localTutoSlides(st) {
  const model = st?.recommended || "qwen3.5:4b";
  const ram = st?.ram_gb ? `${String(st.ram_gb).replace(".", ",")} Go` : null;
  const size = st?.options?.find((o) => o.name === model)?.size_gb;
  return [
    { art: `<div class="w-col"><div class="w-mac"><span class="w-llama">🦙</span><span>Ollama</span></div>
            <span class="w-check">✓ Gratuit · hors ligne · sur ton Mac</span></div>`,
      title: "L'IA locale, c'est quoi ?",
      text: "Une IA qui tourne <b>directement sur ton Mac</b>, grâce à l'app gratuite <b>Ollama</b> : pas d'internet, pas de forfait. "
        + "Pirouette s'en sert pour découper tes cours en chapitres, et peut aussi créer quiz et flashcards avec.",
      tips: [ram ? `Ton Mac a ${ram} de mémoire${st.enough_ram ? " : c'est bon" : " : c'est trop juste (il faut au moins 8 Go)"}` : "Il faut au moins 8 Go de mémoire (16 Go, c'est mieux)",
        "Environ 10 minutes, dont surtout du téléchargement", "Sans IA locale, l'app Claude crée quand même tes quiz"] },
    { art: `<div class="w-file w-dmg"><b>OLLAMA</b><span>🦙</span></div><span class="w-arrow">→</span>
            <div class="w-file w-dmg"><b>APPLICATIONS</b><span>📁</span></div>`,
      title: "1. Installe Ollama",
      text: "Télécharge Ollama, ouvre le fichier téléchargé et <b>glisse Ollama dans Applications</b>. Lance-le ensuite depuis tes Applications (la première fois, macOS demande de confirmer : clique sur « Ouvrir »).",
      html: `<div class="actions"><a class="button primary small" href="https://ollama.com/download" target="_blank" rel="noopener">Télécharger Ollama ↗</a></div>` },
    { art: `<div class="w-col"><div class="w-menubar"><span></span><span>🦙</span><span>📶</span><span>🔋</span><span>10:42</span></div>
            <span class="w-check">✓ Ollama est ouvert</span></div>`,
      title: "2. Vérifie qu'il est ouvert",
      text: "Quand Ollama tourne, un <b>petit lama</b> apparaît en haut de l'écran, dans la barre des menus. Pirouette le détecte toute seule : dans Réglages → IA locale, l'étape 1 passe au vert.",
      tips: ["Pas de lama ? Relance Ollama depuis tes Applications", "Il peut se lancer tout seul à l'ouverture de ton Mac"] },
    { art: `<div class="w-col"><div class="w-bubble"><div class="w-who"><i></i>Réglages › IA locale</div>
            ◉ ${escapeHtml(model)}${size ? ` · ${String(size).replace(".", ",")} Go` : ""}<span class="w-copy">Télécharger le modèle</span></div></div>`,
      title: "3. Télécharge un modèle",
      text: `Le modèle, c'est le « cerveau » de l'IA. Le plus simple : dans <b>Réglages → IA locale</b>, choisis <b>${escapeHtml(model)}</b> (conseillé pour ton Mac) puis « Télécharger le modèle ». Ça prend quelques minutes.`,
      tips: ["Un seul modèle suffit", "Pas besoin de régler la « mémoire de lecture » dans Ollama : Pirouette s'en occupe"] },
    { art: `<div class="w-term"><div class="w-term-bar"><i></i><i></i><i></i></div>
            <p><span>~ %</span> ollama pull ${escapeHtml(model)}</p><p class="dim">pulling manifest… 100%</p><p class="dim">success</p>
            <p><span>~ %</span> ollama list</p><p class="dim">${escapeHtml(model)}</p></div>`,
      title: "Ou par le Terminal",
      text: "Si tu préfères : ouvre le <b>Terminal</b> (⌘ + Espace, tape « Terminal », Entrée), colle cette commande puis Entrée :",
      html: `${cmd(`ollama pull ${model}`)}<p class="small-text">Pour vérifier ce qui est installé :</p>${cmd("ollama list")}
        <p class="small-text muted">Évite les modèles dont le nom finit par <b>-cloud</b> : ils tournent sur les serveurs d'Ollama, pas sur ton Mac.
        Inutile de lancer « ollama run » : Pirouette parle à Ollama toute seule.</p>` },
    { art: `<div class="w-chaps w-steps"><div>✓ <span>Installer et ouvrir Ollama</span></div><div>✓ <span>Télécharger un modèle</span></div>
            <div>✓ <span>Mémoire de lecture</span></div><div>✓ <span>C'est prêt</span></div></div>`,
      title: "C'est prêt !",
      text: "Dans <b>Réglages → IA locale</b>, les 4 étapes sont au vert. Le bouton « IA locale » de « Tout préparer » n'est plus grisé.",
      tips: ["Pirouette ne trouve pas Ollama ? Quitte-le (lama › Quit Ollama) puis rouvre-le", "Le Mac chauffe pendant la création : c'est normal, ferme les apps gourmandes"],
      done: "Voir l'IA locale" },
  ];
}
async function showLocalTuto() {
  const st = await api("/api/ollama/status").catch(() => null);
  openWelcome(localTutoSlides(st), { onDone: (finished) => {
    if (!finished) return;
    go("#/reglages");
    setTimeout(() => { $("#local-ai")?.scrollIntoView({ behavior: "smooth", block: "start" }); refreshLocalAi(); }, 300);
  } });
}
$("#welcome-body").addEventListener("click", async (e) => {
  const button = e.target.closest("[data-copy]");
  if (!button) return;
  await copyText(button.dataset.copy);
  button.textContent = "Copié ✓";
  setTimeout(() => { button.textContent = "Copier"; }, 1500);
});
$("#local-tuto").addEventListener("click", showLocalTuto);
$("#prepare-local-off").addEventListener("click", (e) => {
  if (!e.target.closest("[data-local-tuto]")) return;
  $("#prepare-panel").close();
  showLocalTuto();
});

// ---------- Accueil des nouveaux, en plein écran ----------
// Un écran de bienvenue (la liste de ce qu'on va faire), une carte d'essai à retourner, puis une vraie action par
// étape : prénom, semestre et partiels, premier cours, Claude, amis (Google), téléphone. « Plus tard » est en bas de
// chaque étape (on ne saute pas tout d'un coup) ; ce qui est déjà fait est coché et passé.
const ONBOARD_VERSION = "3";
const ob = { steps: [], i: 0, info: {} };
const OB_STEPS = {
  card: { label: "Essayer une carte", min: "20 s", ic: "🃏" },
  name: { label: "Ton prénom", ic: "👋" },
  semester: { label: "Ton semestre et tes partiels", min: "1 min", ic: "📅" },
  course: { label: "Ton premier cours", min: "1 min", ic: "📄" },
  update: { label: "Quand ton cours change", min: "10 s", ic: "🔄" },
  claude: { label: "Brancher Claude", ic: "✨" },
  friends: { label: "Retrouver tes amis", ic: "👥" },
  phone: { label: "Ton téléphone", ic: "📱" },
};
// Étapes à montrer à chaque fois (rien à « avoir déjà fait ») : l'essai d'une carte, les nouvelles versions d'un cours
const OB_INFO = new Set(["card", "update"]);
async function openOnboard({ fromSettings = false } = {}) {
  const [profile, folders, stats, claude, online, sync] = await Promise.all([
    api("/api/profile").catch(() => ({})), api("/api/folders").catch(() => []), api("/api/stats").catch(() => ({})),
    api("/api/claude-app").catch(() => ({ supported: false })), api("/api/online").catch(() => ({})), api("/api/sync").catch(() => null)]);
  const devices = sync?.connected ? await api("/api/sync/devices").catch(() => []) : [];
  ob.info = { profile, folders, stats, claude, online, sync, devices };
  ob.done = new Set([profile.name && "name", folders.length && "semester", stats.courses && "course",
    claude.installed && "claude", online.connected && online.profile && "friends", devices.length && "phone"].filter(Boolean));
  ob.redo = new Set();  // les étapes déjà faites qu'on a choisi de refaire
  ob.pseudoTried = false;
  const all = ["card", "name", "semester", "course", "update", ...(claude.supported ? ["claude"] : []),
    ...(online.configured ? ["friends"] : []), ...(sync?.configured ? ["phone"] : [])];
  // Au premier lancement : l'essentiel seulement (essayer une carte, son prénom, son premier cours, brancher Claude).
  // Le reste (semestre, mises à jour d'un cours, amis, téléphone) est proposé à la fin, sans obligation ; revu
  // depuis les Réglages, toute la visite.
  const ESSENTIAL = ["card", "name", "course", "claude"];
  ob.steps = fromSettings ? all : all.filter((k) => ESSENTIAL.includes(k));
  ob.extra = all.filter((k) => !ob.steps.includes(k));
  ob.i = -1;  // -1 : l'écran de bienvenue
  $("#ob-close").hidden = !fromSettings;  // revu depuis les Réglages : on peut en sortir (la première fois, non)
  $("#onboard").showModal();
  drawOnboard();
}
$("#onboard").addEventListener("cancel", (e) => e.preventDefault());  // Échap ne ferme pas : « Plus tard » étape par étape
function obNext(markDone = true) {
  if (markDone && ob.i >= 0) ob.done.add(ob.steps[ob.i]);
  ob.i += 1;  // rien n'est sauté : une étape déjà faite le dit, avec « Suivant »
  drawOnboard();
}
function drawOnboard() {
  const stage = $("#ob-stage");
  // Segments façon « stories » : faits pleins, celui en cours à moitié ; les mêmes éléments d'un écran à l'autre,
  // pour que le remplissage glisse au lieu de sauter
  const bar = $("#ob-progress");
  if (bar.children.length !== ob.steps.length) bar.innerHTML = ob.steps.map(() => "<i></i>").join("");
  bar.hidden = ob.i < 0;
  [...bar.children].forEach((seg, j) => seg.style.setProperty("--f",
    j < ob.i || (ob.done.has(ob.steps[j]) && j !== ob.i) ? "100%" : j === ob.i ? "45%" : "0%"));
  const later = `<button class="ob-later" type="button" data-ob="later">Plus tard</button>`;
  if (ob.i < 0) {  // la bienvenue : l'icône, une phrase, trois cartes qui s'étalent, et le chemin des étapes en pictos
    stage.innerHTML = obScreen(`<div class="ob-icon ob-hello-ic">${APP_ICON_SVG}</div>
      <h1 class="ob-hello">Bienvenue dans Pirouette</h1>
      <p>Tes cours deviennent des quiz et des flashcards, et Pirouette t'aide à tout revoir avant les partiels. Deux minutes et c'est prêt.</p>
      <div class="ob-fan" aria-hidden="true"><span>Qu'est-ce que la pulpe dentaire ?</span><span>Combien d'observations pour invalider une loi ?</span><span>Définis l'hypothèse théorique</span></div>
      <ol class="ob-path">${ob.steps.map((k, j) => `${j ? "<i></i>" : ""}<li class="${ob.done.has(k) && !OB_INFO.has(k) ? "done" : ""}" title="${OB_STEPS[k].label}">${OB_STEPS[k].ic}</li>`).join("")}</ol>`,
      `<button class="primary" type="button" data-ob="start">Commencer</button>`);
    return;
  }
  if (ob.i >= ob.steps.length) {
    stage.innerHTML = obScreen(`<div class="ob-icon small">${APP_ICON_SVG}</div><h2>C'est prêt${ob.info.profile?.name ? `, ${escapeHtml(ob.info.profile.name)}` : ""} !</h2>
      <p>Tes matières t'attendent. Ce que tu as laissé pour plus tard se retrouve dans Réglages et dans Social.</p>
      ${ob.extra?.length ? `<div class="ob-extra"><span>Quand tu veux, aussi :</span>${ob.extra.map((k) => `<i>${OB_STEPS[k].ic} ${OB_STEPS[k].label}</i>`).join("")}</div>` : ""}`,
      `<button class="primary" type="button" data-ob="finish">Aller à mes matières</button>`,
      ob.extra?.length ? `<button class="ob-later" type="button" data-ob="more">Continuer la visite (${plural(ob.extra.length, "étape", "étapes")})</button>` : "");
    return;
  }
  const step = ob.steps[ob.i];
  const info = ob.info;
  // Déjà fait : on le dit, avec « Suivant » ; « Le refaire » montre l'étape comme la première fois
  if (!OB_INFO.has(step) && ob.done.has(step) && !ob.redo.has(step)) {
    const folder = info.folders?.at(-1);
    const what = {
      name: [`Tu t'appelles <b>${escapeHtml(info.profile?.name || "")}</b>.`, "Changer de prénom"],
      semester: [`${info.folders?.length > 1 ? `Tes semestres : <b>${info.folders.map((f) => escapeHtml(f.name)).join(", ")}</b>` : `Ton semestre : <b>${escapeHtml(folder?.name || "")}</b>`}`
        + `${folder?.exam_week ? `, ${examLabel(folder.exam_week).toLowerCase()}` : ""}.`, "En créer un autre"],
      course: [`Tu as déjà <b>${plural(info.stats?.courses || 0, "matière", "matières")}</b>.`, "Ajouter un cours"],
      claude: ["L'app Claude est <b>branchée</b> à Pirouette.", "Rebrancher"],
      friends: [`Tu es connecté·e en tant que <b>${escapeHtml(info.online?.profile?.pseudo || "")}</b>.`, "Voir l'étape"],
      phone: [`<b>${plural(info.devices?.length || 0, "appareil jumelé", "appareils jumelés")}</b> : tes quiz et tes cartes y sont déjà.`, "Ajouter un appareil"],
    }[step];
    stage.innerHTML = obScreen(`<span class="ob-done-ic" aria-hidden="true">✓</span><h2>${OB_STEPS[step].label}</h2>
      <p class="ob-done">C'est déjà fait. ${what[0]}</p>`,
      `<button class="primary" type="button" data-ob="next">Suivant</button>`, `<button class="ob-later" type="button" data-ob="redo">${what[1]}</button>`);
    return;
  }
  if (step === "card") {  // « Continuer » attend sa place (invisible) jusqu'à la récompense
    stage.innerHTML = obScreen(`<h2>Essaie : retourne la carte</h2><p>Clique dessus (ou Espace). C'est comme ça qu'on révise ses flashcards.</p>
      <button class="ob-flash" type="button" data-ob="flip" aria-label="Retourner la carte"><span class="ob-face ob-front">Combien d'observations suffisent pour invalider une loi&nbsp;?</span>
        <span class="ob-face ob-back">Une seule observation contraire suffit</span></button>
      <div class="ob-rate" hidden><button class="ghost" type="button" data-ob="rate">Je ne savais pas</button><button class="primary" type="button" data-ob="rate">Je savais</button></div>
      <div class="ob-reward" hidden><p><b>Bien joué !</b> Plus tu sais une carte, plus elle revient tard… et plus elle devient rare :</p>
        <div class="ob-rarity"><span>Nouvelle</span><span class="rare">En cours</span><span class="holo">★ Acquise</span></div></div>`,
      `<button class="primary ob-wait" type="button" data-ob="next" id="ob-card-next">Continuer</button>`, later);
    return;
  }
  if (step === "name") {
    stage.innerHTML = obScreen(`<h2>Comment tu t'appelles ?</h2><p>Pour te dire bonjour (rien d'autre, ça reste sur cet ordinateur).</p>
      <form class="ob-form" id="ob-form" data-ob-form="name"><input type="text" id="ob-name" maxlength="40" placeholder="Ton prénom" value="${escapeHtml(info.profile?.name || "")}" required></form>`,
      `<button class="primary" type="submit" form="ob-form">C'est moi</button>`, later);
    setTimeout(() => $("#ob-name")?.focus(), 50);
    return;
  }
  if (step === "semester") {
    stage.innerHTML = obScreen(`<h2>Ton semestre</h2><p>Tes matières s'y rangent. Avec la date de tes partiels, tes révisions s'organisent pour que tout soit revu à temps.</p>
      <form class="ob-form column" id="ob-form" data-ob-form="semester"><label>Nom <input type="text" id="ob-sem" maxlength="60" value="Semestre 1" required></label>
      <label>Premier jour des partiels <small>(si tu le sais)</small><input type="date" id="ob-exam"></label></form>`,
      `<button class="primary" type="submit" form="ob-form">Créer mon semestre</button>`, later);
    return;
  }
  if (step === "course") {
    setTimeout(() => { const zone = $(".ob-drop"); if (zone) dropTarget(zone, (files) => obAddCourse([...files])); });
    stage.innerHTML = obScreen(`<h2>Dépose ton premier cours</h2><p>Un PDF, un Word, un PowerPoint, un Pages… Pirouette le découpe en chapitres et le range dans sa matière.</p>
      <button class="ob-drop" type="button" data-ob="course"><b>Glisse ton cours ici</b><small>ou clique pour le choisir</small></button>`,
      `<button class="primary" type="button" data-ob="course">Choisir mon cours</button>`, later);
    return;
  }
  if (step === "update") {  // une nouvelle version du même fichier remplace l'ancienne, rien n'est perdu
    stage.innerHTML = obScreen(`<h2>Ton cours change ? Redépose-le</h2>
      <p>Le prof a mis en ligne une nouvelle version ? Dépose-la dans la même matière : elle remplace l'ancienne. Même sous un autre nom, Pirouette la reconnaît et te propose de remplacer.</p>
      <div class="ob-update" aria-hidden="true">
        <span class="ob-file old">CM1.pdf<small>version 1</small></span><span class="ob-arrow">→</span>
        <span class="ob-file new">CM1.pdf<small>version 2</small></span></div>
      <p class="ob-small">Tes quiz, tes cartes et ta progression restent. Pirouette repère ce qui a changé ; Claude ajoute des questions sur les nouveautés et corrige celles qui sont dépassées.</p>`,
      `<button class="primary" type="button" data-ob="next">Compris</button>`, later);
    return;
  }
  if (step === "claude") {
    // Claude, l'IA d'Anthropic : c'est elle qui crée les quiz et les flashcards. Sans l'app sur l'ordinateur, rien à brancher.
    const found = info.claude?.claude_found;
    stage.innerHTML = found
      ? obScreen(`<h2>Branche Claude</h2><p><b>C'est Claude qui crée tes quiz et tes flashcards</b> : il lit tes cours et les prépare dans Pirouette, avec ton abonnement Claude. Un clic pour les relier, puis tu quittes et rouvres l'app Claude.</p>
      <p class="ob-note" id="ob-claude-note" hidden></p>`,
      `<button class="primary" type="button" data-ob="claude">Brancher l'app Claude</button>`, later)
      : obScreen(`<h2>Installe Claude</h2><p><b>C'est Claude qui crée tes quiz et tes flashcards</b> : il lit tes cours et les prépare dans Pirouette. Il faut l'app Claude sur cet ordinateur (gratuite au téléchargement, avec un compte Claude).</p>
      <p>1. Télécharge-la sur <a href="https://claude.ai/download" target="_blank" rel="noopener">claude.ai/download</a> et ouvre-la une fois.<br>2. Reviens ici : Pirouette la branchera.</p>
      <p class="ob-note" id="ob-claude-note" hidden></p>`,
      `<button class="primary" type="button" data-ob="claude-check">C'est installé</button>`, later);
    return;
  }
  if (step === "friends") {
    const fresh = info.online?.connected && !info.online?.profile;
    if (fresh && info.profile?.name && !ob.pseudoTried) {  // connecté·e, pas encore de pseudo : le prénom du début
      stage.innerHTML = obScreen(`<h2>Retrouve tes amis</h2><p>Un instant…</p>`, `<button class="primary" type="button" disabled>Connexion…</button>`);
      obAutoPseudo();
      return;
    }
    stage.innerHTML = fresh ? obScreen(`<h2>Ton pseudo</h2><p>C'est ce que verront tes amis.</p>
      <form class="ob-form" id="ob-form" data-ob-form="pseudo"><input type="text" id="ob-pseudo" maxlength="24" value="${escapeHtml((info.online?.name || info.profile?.name || "").split(" ")[0])}" required></form>`,
      `<button class="primary" type="submit" form="ob-form">Valider</button>`, later)
      : obScreen(`<h2>Retrouve tes amis</h2><p>Connecte-toi avec Google pour discuter, vous envoyer des matières et des quiz, et vous lancer des défis.</p>
      <p class="ob-note" id="ob-google-note" hidden></p>`,
      `<button class="google-btn" type="button" data-ob="google">${$("[data-google-login]")?.querySelector("svg")?.outerHTML || ""} Se connecter avec Google</button>`, later);
    return;
  }
  if (step === "phone") {
    stage.innerHTML = info.online?.connected ? obScreen(`<h2>Révise aussi dans le bus</h2><p>Scanne ce code avec l'appareil photo de ton téléphone : tes quiz et tes cartes y arrivent tout seuls.</p>
      <div class="ob-qr" id="ob-qr"><span class="muted small-text">Préparation du code…</span></div><div class="pair-code" id="ob-code"></div>`,
      `<button class="primary" type="button" data-ob="next">C'est fait</button>`, later)
      : obScreen(`<h2>Ton téléphone</h2><p>Pour retrouver tes quiz et tes cartes sur ton téléphone, il faut d'abord un compte (l'étape « Retrouver tes amis »). Tu pourras le faire plus tard dans Réglages.</p>`,
      `<button class="primary" type="button" data-ob="next">Continuer</button>`, later);
    if (info.online?.connected) {
      api("/api/sync/pair", { method: "POST" }).then((p) => { $("#ob-qr").innerHTML = p.qr; $("#ob-code").textContent = p.code; })
        .catch((err) => { $("#ob-qr").innerHTML = `<span class="ko-text small-text">${escapeHtml(err.message)}</span>`; });
    }
  }
}
// Un écran : une carte de hauteur fixe, puis dessous, toujours au même endroit, le bouton pour passer à la suite et
// « Plus tard » (la souris n'a pas à bouger d'une étape à l'autre)
const obScreen = (box, primary, second = "", kind = "ob-card") => `<div class="ob-screen">
  <div class="ob-box ${kind}">${box}</div>
  <div class="ob-foot">${primary}${second || `<span class="ob-later ob-ph" aria-hidden="true"></span>`}</div></div>`;

$("#ob-stage").addEventListener("click", async (e) => {
  const act = e.target.closest("[data-ob]")?.dataset.ob;
  if (!act) return;
  if (act === "start") return obNext(false);
  if (act === "redo") { ob.redo.add(ob.steps[ob.i]); return drawOnboard(); }
  if (act === "later" || act === "next") return obNext(act === "next");
  if (act === "finish") return finishOnboard();
  if (act === "more") {  // la suite de la visite, à la demande
    ob.steps = [...ob.steps, ...ob.extra];
    ob.extra = [];
    $("#ob-progress").innerHTML = "";
    return drawOnboard();
  }
  if (act === "flip") {
    const card = e.target.closest(".ob-flash");
    card.classList.toggle("flipped");
    $("#ob-stage .ob-rate").hidden = $("#ob-stage .ob-reward").hidden === false;
    return;
  }
  if (act === "rate") {
    $("#ob-stage .ob-rate").hidden = true;
    $("#ob-stage .ob-flash").classList.add("away");
    $("#ob-stage .ob-reward").hidden = false;
    $("#ob-card-next")?.classList.remove("ob-wait");
    return;
  }
  if (act === "course") return obAddCourse();
  if (act === "claude-check") {
    ob.info.claude = await api("/api/claude-app").catch(() => ob.info.claude);
    if (ob.info.claude?.claude_found) return drawOnboard();
    $("#ob-claude-note").hidden = false;
    $("#ob-claude-note").textContent = "Pirouette ne trouve pas encore l'app Claude : installe-la, ouvre-la une fois, puis réessaie (ou passe pour l'instant : c'est aussi dans Réglages).";
    return;
  }
  if (act === "claude") {
    try {
      const info = await api("/api/claude-app", { method: "POST" });
      $("#ob-claude-note").hidden = false;
      $("#ob-claude-note").textContent = info.installed ? "C'est branché ! Quitte l'app Claude et rouvre-la pour qu'elle trouve Pirouette."
        : "L'app Claude n'est pas installée sur cet ordinateur : tu pourras la brancher plus tard dans Réglages.";
      e.target.closest("[data-ob]").outerHTML = `<button class="primary" type="button" data-ob="next">Continuer</button>`;  // même place
    } catch (err) {
      $("#ob-claude-note").hidden = false;
      $("#ob-claude-note").textContent = err.message;
    }
    return;
  }
  if (act === "google") {
    try {
      const { url, opened } = await api("/api/online/google", { method: "POST" });
      if (!opened) window.open(url, "_blank");
      $("#ob-google-note").hidden = false;
      $("#ob-google-note").textContent = "Termine la connexion dans ton navigateur, puis reviens ici.";
      clearInterval(ob.wait);
      let tries = 0;
      ob.wait = setInterval(async () => {
        const me = await api("/api/online").catch(() => null);
        if (++tries > 120 || !$("#onboard").open) return clearInterval(ob.wait);
        if (me?.connected) { clearInterval(ob.wait); ob.info.online = me; if (me.profile) obNext(); else obAutoPseudo(); }
      }, 2000);
    } catch (err) {
      $("#ob-google-note").hidden = false;
      $("#ob-google-note").textContent = err.message;
    }
  }
});
// Le premier cours : « Ajouter un cours » s'ouvre (avec le fichier s'il a été glissé dans la zone du tuto) ; une fois
// la matière créée, on passe à la suite
async function obAddCourse(files = null) {
  await openNewCourse({ folder: (await api("/api/folders").catch(() => [])).at(-1)?.id || "" });
  if (files?.length) addNewCourseFiles(files);
  $("#new-course-dialog").addEventListener("close", async () => {
    const stats = await api("/api/stats").catch(() => ({}));
    if (stats.courses) { ob.info.stats = stats; obNext(); }
  }, { once: true });
}
// Retrouver ses amis : le prénom donné au début sert de pseudo (on ne le redemande pas) ; s'il est déjà pris, ou
// s'il n'y en a pas, on demande
async function obAutoPseudo() {
  const name = (ob.info.profile?.name || "").trim().split(/\s+/)[0];
  if (!name || ob.pseudoTried) return drawOnboard();
  ob.pseudoTried = true;
  try {
    await api("/api/online/start", jsonBody("POST", { text: name }));
    ob.info.online = await api("/api/online").catch(() => ob.info.online);
    startDock();
    obNext();
  } catch {
    drawOnboard();  // le formulaire du pseudo, prérempli
  }
}

$("#ob-stage").addEventListener("submit", async (e) => {
  e.preventDefault();
  const form = e.target.dataset.obForm;
  try {
    if (form === "name") {
      ob.info.profile = await api("/api/profile", jsonBody("PUT", { name: $("#ob-name").value.trim() }));
      state.profile = ob.info.profile;
    }
    if (form === "semester") {
      const folder = await api("/api/folders", jsonBody("POST", { name: $("#ob-sem").value.trim() }));
      if ($("#ob-exam").value) await api(`/api/folders/${folder.id}`, jsonBody("PATCH", { exam_week: $("#ob-exam").value }));
    }
    if (form === "pseudo") {
      await api("/api/online/start", jsonBody("POST", { text: $("#ob-pseudo").value.trim() }));
      ob.info.online = await api("/api/online").catch(() => ob.info.online);
      startDock();
    }
    obNext();
  } catch (err) {
    notify(err.message);
  }
});
document.addEventListener("keydown", (e) => {
  if (!$("#onboard").open || e.key !== " " || e.target.matches("input, textarea")) return;
  const card = $("#ob-stage .ob-flash");
  if (card) { e.preventDefault(); card.click(); }
});
function finishOnboard() {
  api("/api/settings", jsonBody("PUT", { welcome_seen: ONBOARD_VERSION })).catch(() => {});
  $("#onboard").close();
  go("#/cours");
  loadCourses().catch(() => {});
}

// Au lancement : l'accueil plein écran pour les nouveaux, puis le « Quoi de neuf » de chaque version qui en a
api("/api/settings").then(async (settings) => {
  if (settings.welcome_seen !== ONBOARD_VERSION && settings.welcome_seen !== WELCOME_VERSION) {
    // Nouveau (rien vu encore) : l'accueil ; déjà des matières (ancienne version) : rien de plus à présenter
    const courses = await api("/api/courses").catch(() => []);
    if (!courses.length) return openOnboard();
    api("/api/settings", jsonBody("PUT", { welcome_seen: ONBOARD_VERSION })).catch(() => {});
  }
  if (settings.news_seen !== settings.version && WHATS_NEW[settings.version]) return showWhatsNew(settings.version);
}).catch(() => {});
$("#welcome-replay").addEventListener("click", () => openOnboard({ fromSettings: true }));
$("#ob-close").addEventListener("click", () => { clearInterval(ob.wait); $("#onboard").close(); });

function quizKeys(e) {
  const typing = e.target.matches?.("textarea, input[type=text]");
  const q = state.questions[state.index];
  if (isKey(e, "validate") && !e.shiftKey) {
    e.preventDefault();
    if (!$("#validate-btn").hidden) validate();
    else if (!$("#next-btn").hidden) next();
    return;
  }
  if (isKey(e, "quit")) { e.preventDefault(); return quitByKey(); }
  if (typing) return;  // on écrit une réponse : les lettres et les flèches restent au champ
  if (isKey(e, "previous") && !$("#prev-btn").hidden) { e.preventDefault(); return $("#prev-btn").click(); }
  if (isKey(e, "next") && state.answered && !$("#next-btn").hidden) { e.preventDefault(); return next(); }
  if (state.answered) return;
  if (arrowChoice(e, "input[name=choice]")) return;
  const index = pickedChoice(e, q?.choices);
  if (index >= 0) { e.preventDefault(); chooseByKey("input[name=choice]", index, validate); }
}

const FLIP_KEYS = [" ", "ArrowUp", "ArrowDown"];

// ⚑ « Cette carte / cette question est fausse » : elle quitte la séance et n'est plus posée ; Claude la corrigera
function closeFlag() { $("#flag-pop").hidden = true; $("#session-flag").setAttribute("aria-expanded", "false"); }
$("#session-flag").addEventListener("click", (e) => {
  e.stopPropagation();
  const open = $("#flag-pop").hidden;
  $("#flag-pop").hidden = !open;
  $("#session-flag").setAttribute("aria-expanded", String(open));
  if (open) { $("#flag-note").value = ""; $("#flag-note").focus(); }
});
$("#flag-cancel").addEventListener("click", closeFlag);
$("#flag-send").addEventListener("click", () => sendFlag());
document.addEventListener("pointerdown", (e) => {
  if (!$("#flag-pop").hidden && !e.target.closest("#flag-pop, #session-flag")) closeFlag();
});
async function sendFlag() {
  const s = state.session;
  const item = s?.items[s.index];
  if (!item) return closeFlag();
  const body = item.kind === "card" ? { kind: "card", card_id: item.card.id }
    : { kind: "question", quiz_id: item.quiz_id, index: item.index };
  try {
    await api(`/api/courses/${item.course_id}/flag`, jsonBody("POST", { ...body, note: $("#flag-note").value.trim() }));
  } catch (err) { return notify(err.message); }
  closeFlag();
  stopSpeaking();
  showCardToast("Signalée : elle ne sera plus posée");  // un petit mot, sans interrompre la séance
  s.items.splice(s.index, 1);
  if (s.index < s.items.length) showItem();
  else finishSession();
}
function sessionKeys(e) {
  const s = state.session;
  const item = s?.items[s.index];
  if (!item || e.metaKey || e.ctrlKey) return;
  if (e.target.closest?.("#flag-pop")) {  // on écrit ce qui ne va pas : les touches restent au champ
    if (e.key === "Escape") { e.preventDefault(); closeFlag(); }
    else if (e.key === "Enter") { e.preventDefault(); sendFlag(); }
    return;
  }
  if (isKey(e, "quit")) { e.preventDefault(); return quitByKey(); }
  if (!$("#cards-done").hidden) return;
  // Relecture d'une réponse d'avant : Entrée ou → avance, rien d'autre ne répond (sauf retourner la carte)
  if (s.frontier != null && !s.redo && !e.target.closest?.("#flag-pop")) {
    if (pressedKey(e) === "Enter" || pressedKey(e) === "ArrowRight") { e.preventDefault(); return peekForward(); }
    if (pressedKey(e) === "ArrowLeft") { e.preventDefault(); return sessionBack(); }
    if (item.kind !== "card") return;
  }
  if (item.kind === "card" && !s.stage) {
    if (e.target.id === "typed-answer") return;
    if (isKey(e, "speak")) { e.preventDefault(); return speakCard(); }
    // Plusieurs touches retournent la carte : celle des réglages (Espace), ↑, ↓, et Entrée tant que la réponse est cachée
    const flip = isKey(e, "flip") || FLIP_KEYS.includes(pressedKey(e)) || (isKey(e, "validate") && !s.revealed);
    // Même si un bouton a gardé la main (après un clic sur « Je savais »…) : Espace retourne la carte, pas le bouton
    if (flip && !e.target.closest?.("dialog, #card-more-menu, input, textarea")) {
      e.preventDefault();
      if (e.target.closest?.("button")) e.target.blur();
      return flipCard();
    }
    // Les flèches et 1 / 2 marchent toujours, en plus des touches réglées
    const rating = ["again", "good"].find((r) => isKey(e, r))
      || { ArrowLeft: "again", 1: "again", ArrowRight: "good", 2: "good" }[pressedKey(e)];
    if (s.revealed && rating) { e.preventDefault(); rateCard(rating); }
    return;
  }
  const typing = e.target.matches?.("textarea, input[type=text]");
  if (isKey(e, "validate") && !e.shiftKey && !e.target.closest?.("button")) {
    e.preventDefault();
    if (!$("#sq-validate").hidden) validateSessionQuestion();
    else if (!$("#sq-next").hidden) nextItem();
    return;
  }
  if (typing) return;
  if (isKey(e, "next") && !$("#sq-next").hidden) { e.preventDefault(); return nextItem(); }
  if ($("#sq-validate").hidden) return;
  if (arrowChoice(e, "input[name=sq-choice]")) return;
  const index = pickedChoice(e, (s.stage?.question || item.question).choices);
  if (index >= 0) { e.preventDefault(); chooseByKey("input[name=sq-choice]", index, validateSessionQuestion); }
}

function examKeys(e) {
  const exam = state.exam;
  if (!exam?.running) return;
  if (isKey(e, "quit")) { e.preventDefault(); return quitByKey(); }
  if (e.target.matches?.("textarea, input[type=text]")) return;
  if ((isKey(e, "previous")) && !$("#exam-prev").disabled && !$("#exam-prev").hidden) { e.preventDefault(); return $("#exam-prev").click(); }
  if ((isKey(e, "next") || isKey(e, "validate")) && !$("#exam-next").disabled && !$("#exam-next").hidden) { e.preventDefault(); return $("#exam-next").click(); }
  const item = exam.items[exam.index];
  if (arrowChoice(e, "input[name=exam-choice]")) return;
  const index = pickedChoice(e, item?.question?.choices);
  if (index >= 0) { e.preventDefault(); chooseByKey("input[name=exam-choice]", index, null); }
}

$("#validate-btn").addEventListener("click", validate);
// « Je ne sais pas » (réponse à écrire) : compté faux tout de suite, sans taper un mot au hasard
$("#dunno-btn").addEventListener("click", () => {
  const q = state.questions[state.index];
  if (state.answered || !isTyped(q)) return;
  document.querySelectorAll("#short-answer").forEach((input) => { input.value = ""; input.disabled = true; });
  record(q, DUNNO, false);
});
$("#next-btn").addEventListener("click", next);
document.addEventListener("keydown", (e) => {
  if (document.querySelector("dialog[open]") || state.capturingKey) return;  // une fenêtre ouverte, ou on règle une touche
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  if (!$("#view-cards").hidden) return sessionKeys(e);
  if (!$("#view-exam").hidden) return examKeys(e);
  if (!$("#view-quiz").hidden) return quizKeys(e);
});

// Texte à trous : la phrase du cours avec un champ à la place du trou.
function clozeHtml(q, inputId) {
  const [before, after = ""] = q.question.split(BLANK);
  const width = Math.max(6, Math.min(28, q.answer.length + 3));
  return `<span class="cloze">${escapeHtml(before)}<input type="text" id="${inputId}" class="cloze-input" style="width:${width}ch"
    autocomplete="off" spellcheck="false" aria-label="Mot manquant">${escapeHtml(after)}</span>`;
}

// Juste ou faux : un mot en couleur, qui change d'une réponse à l'autre (affiché par la feuille de style, ::before)
const VERDICT_WORDS = { ok: ["Exact", "Bien vu", "C'est ça", "Juste", "Parfait"], ko: ["Raté", "Pas tout à fait", "Pas cette fois", "Faux"] };
function setVerdict(fb, correct) {
  fb.className = `feedback ${correct ? "ok" : "ko"}`;
  const words = VERDICT_WORDS[correct ? "ok" : "ko"];
  fb.dataset.word = words[Math.floor(Math.random() * words.length)];
}

// Réponse écrite (réponse courte) : les mots importants de la réponse attendue qu'on retrouve dans la sienne, sans
// tenir compte des accents, des petits mots ni des terminaisons. Au moins 70 % : juste ; sinon on s'auto-évalue,
// avec les mots retrouvés surlignés dans la réponse attendue.
const KEYWORDS_RIGHT = 0.7, KEYWORDS_CLOSE = 0.4;
// Ce qu'on affiche : la réponse attendue, avec les mots-clés retrouvés surlignés (sans explication)
function keywordsNote(q, keys) {
  return `<p><strong>Réponse attendue :</strong> <span class="keywords">${highlightFound(q.answer, keys.found)}</span></p>`;
}
function keywordCheck(q, given) {
  if (q.type !== "reponse_courte") return null;
  const { score, found } = compareAnswer(given, q.answer);
  // Une réponse que l'étudiant a déjà fait accepter (« J'avais bon ») compte aussi
  const accepted = (q.accepted || []).some((a) => typedIsRight(given, a) || compareAnswer(given, a).score >= KEYWORDS_RIGHT);
  return { score, found, right: accepted || score >= KEYWORDS_RIGHT, close: score >= KEYWORDS_CLOSE };
}
// « J'avais bon » sur une réponse écrite : Pirouette retient la formulation pour cette question, la prochaine fois
// elle est comptée juste toute seule
function rememberAnswer(q, given, quizId, index) {
  if (!given || given === DUNNO || index < 0 || !quizId) return;
  q.accepted = [...new Set([...(q.accepted || []), given])];
  api(`/api/quizzes/${quizId}/accepted`, jsonBody("POST", { index, answer: given })).catch(() => {});
}

// Juste : la réponse attendue, ou une formulation déjà acceptée par l'étudiant, à quelques détails près
const typedRight = (q, given) => [q.answer, ...(q.accepted || [])].some((a) => typedIsRight(given, a));

// Réponse tapée juste : identique à quelques détails près (accents, articles, majuscules, faute de frappe).
function typedIsRight(given, expected) {
  if (looselyEqual(given, expected)) return true;
  const a = normalize(given), b = normalize(expected);
  return b.length >= 5 && editDistance(a, b) <= Math.floor(b.length / 6);
}
function editDistance(a, b) {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    row = next;
  }
  return row[b.length];
}

// Les questions où l'on écrit sa réponse (réponse courte, texte à trous)
const isTyped = (q) => q.type === "reponse_courte" || q.type === "texte_a_trous" || !q.choices?.length;
const DUNNO = "Je ne savais pas";

function validate() {
  const q = state.questions[state.index];
  if (q.type === "reponse_courte" || q.type === "texte_a_trous") return validateShort(q);

  const picked = document.querySelector("input[name=choice]:checked");
  if (!picked) return;
  const given = q.choices[Number(picked.value)];
  const correct = given === q.answer;
  document.querySelectorAll(".choice").forEach((label, i) => {
    label.querySelector("input").disabled = true;
    if (q.choices[i] === q.answer) label.classList.add("right");
    else if (i === Number(picked.value)) label.classList.add("wrong");
  });
  record(q, given, correct);
}

function validateShort(q) {
  const input = $("#short-answer");
  const given = input.value.trim();
  if (!given) return;
  input.disabled = true;
  if (typedRight(q, given)) return record(q, given, true);
  const keys = keywordCheck(q, given);
  if (keys?.right) return record(q, given, true, keywordsNote(q, keys));

  // Réponse libre : on montre la réponse attendue et l'utilisateur s'auto-évalue.
  state.answered = true;
  showReportButton(q, given);
  const fb = $("#feedback");
  fb.className = "feedback neutral";
  delete fb.dataset.word;
  fb.innerHTML = `${keys ? keywordsNote(q, keys) : `<p><strong>Réponse attendue :</strong> ${escapeHtml(q.answer)}</p>`}
    ${q.explanation ? `<p>${escapeHtml(cleanExplanation(q.explanation))}</p>` : ""}
    ${sourceHtml(q)}
    ${keyTermsHtml(q)}
    <div class="actions self-grade"><button class="ghost" id="self-wrong">J'avais faux <kbd class="key-hint">${gradeKeys().again}</kbd></button>
      <button class="primary" id="self-right">J'avais bon <kbd class="key-hint on-accent">${gradeKeys().good}</kbd></button></div>
`;
  fb.hidden = false;
  $("#validate-btn").hidden = true;
  $("#dunno-btn").hidden = true;
  // La réponse attendue et l'explication sont déjà affichées : on passe directement à la suite.
  const selfGrade = (correct) => {
    if (correct && !state.quiz.online && !state.quiz.shared) rememberAnswer(q, given, state.quiz.id, state.quiz.questions.indexOf(q));
    saveAnswer(q, correct); state.results.push({ question: q, given, correct }); markTrail(correct); next();
  };
  $("#self-right").onclick = () => selfGrade(true);
  $("#self-wrong").onclick = () => selfGrade(false);
}

// Chaque réponse compte pour le suivi et les points faibles (même si on ne va pas au bout du quiz).
function saveAnswer(q, correct) {
  if (state.quiz.online || state.quiz.shared) return;  // défi ou quiz reçu : pas de statistiques sur un quiz de l'ordinateur
  const index = state.quiz.questions.indexOf(q);
  const replaces = q.replaces;
  delete q.replaces;
  if (index >= 0) api(`/api/quizzes/${state.quiz.id}/answers`, jsonBody("POST", { answers: [{ index, correct,
    ...(replaces === undefined ? {} : { replaces }) }] })).catch(() => {});
}

function record(q, given, correct, note = "") {
  saveAnswer(q, correct);
  state.answered = true;
  showReportButton(q, given);
  state.results.push({ question: q, given, correct }); markTrail(correct);
  const fb = $("#feedback");
  ringAnswer(correct);
  setVerdict(fb, correct);
  // QCM et vrai/faux : la bonne réponse est déjà surlignée en vert, inutile de la répéter.
  const verdict = note || (!isTyped(q) ? ""
    : correct ? (looselyEqual(given, q.answer) ? "" : `<p><strong>Réponse du cours :</strong> ${escapeHtml(q.answer)}</p>`)
    : `<p><strong>Réponse attendue :</strong> ${escapeHtml(q.answer)}</p>`);
  fb.innerHTML = `${verdict}
    ${q.explanation ? `<p>${escapeHtml(cleanExplanation(q.explanation))}</p>` : ""}
    ${sourceHtml(q)}
    ${keyTermsHtml(q)}
`;
  fb.hidden = false;
  $("#validate-btn").hidden = true;
  $("#dunno-btn").hidden = true;
  $("#next-btn").hidden = false;
  $("#next-btn").textContent = state.index + 1 < state.questions.length ? "Question suivante" : "Voir le résultat";
  $("#next-btn").focus();
}

// La phrase du cours d'où vient la question (vérifiée à la création du quiz).
// Sans les marques de gras / italique du cours (« ***GABA*** » → « GABA »).
function plainMd(text) {
  // Sans « lookbehind » (regarder en arrière dans une regex) : les Mac restés sur un ancien macOS (Safari avant 16.4) refusaient tout le script
  return String(text ?? "").replace(/\*{2,3}(\S(?:.*?\S)?)\*{2,3}/g, "$1")
    .replace(/(^|[^\w*])\*([^*\s](?:[^*\n]*?[^*\s])?)\*(?![\w*])/g, "$1$2");
}

// Explications déjà enregistrées : sans « Le cours précise que… » (on sait que tout vient du cours).
function cleanExplanation(text) {
  const raw = plainMd(text);
  const rest = raw.replace(/^(?:(?:selon|d['’]après|dans) (?:le|ton|ce) cours,?\s*|(?:le|ton|ce) cours (?:précise|indique|explique|dit|stipule|mentionne|affirme|souligne|décrit|définit|rappelle|montre|note)(?: bien)? (?:que |qu['’]|:\s*)?)/i, "").trim();
  return rest && rest !== raw ? rest[0].toUpperCase() + rest.slice(1) : raw;
}

function sourceHtml(item) {
  return item?.source ? `<p class="source"><span>Dans ton cours</span>« ${escapeHtml(plainMd(item.source))} »</p>` : "";
}

function keyTermsHtml(q) {
  if (!q.key_terms?.length) return "";
  return `<details class="key-terms"><summary>Mots-clés (${q.key_terms.length})</summary><dl>
    ${q.key_terms.map((t) => `<dt>${escapeHtml(t.term)}</dt><dd>${escapeHtml(t.definition)}</dd>`).join("")}
  </dl></details>`;
}

function next() {
  state.index += 1;
  if (state.index < state.questions.length) renderQuestion();
  else showResults();
}

// Chrono d'un défi : pour tout le quiz ; à zéro, les questions sans réponse comptent fausses et c'est fini
function startQuizTimer(quiz) {
  clearInterval(state.quizTimer);
  const timer = $("#quiz-timer");
  timer.hidden = !quiz.timeLimit;
  if (!quiz.timeLimit) return;
  const end = Date.now() + quiz.timeLimit * 1000;
  const tick = () => {
    const left = Math.max(0, Math.round((end - Date.now()) / 1000));
    timer.innerHTML = `${ICON_TIMER} ${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}`;
    timer.classList.toggle("urgent", left <= 30);
    if (left > 0 || state.quiz !== quiz) return;
    clearInterval(state.quizTimer);
    if ($("#view-quiz").hidden) return;
    notify("Temps écoulé ! Les questions sans réponse comptent comme fausses.");
    showResults();
  };
  tick();
  state.quizTimer = setInterval(tick, 500);
}
