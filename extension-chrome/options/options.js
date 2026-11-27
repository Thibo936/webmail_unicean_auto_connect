/**
 * Réglages : coffre, identifiants, grille (texte collé, PDF via pdf.js,
 * éditeur 8×8). Tout est envoyé à l'arrière-plan, seul détenteur du coffre.
 */
'use strict';

const EL = (id) => document.getElementById(id);

/** Un code PIN : exactement 4 chiffres. */
const PIN_RE = /^\d{4}$/;

function envoyer(message) {
  return browser.runtime.sendMessage(message);
}

let etatCourant = null;

function message(texte, classe) {
  const el = EL('message');
  el.textContent = texte;
  el.className = 'statut ' + (classe || '');
}

function afficherSections() {
  if (!etatCourant) return;
  if (!etatCourant.initialise) {
    EL('etat-coffre').textContent = 'Aucun coffre : créez votre code PIN pour commencer.';
  } else if (etatCourant.herite) {
    EL('etat-coffre').textContent = 'Coffre créé avec une ancienne version (phrase maître) : il n’est pas convertible. Effacez toutes les données ci-dessous, puis recréez le coffre avec votre code PIN.';
  } else if (etatCourant.verrouille) {
    EL('etat-coffre').textContent = 'Coffre verrouillé : saisissez le code PIN ci-dessous.';
  } else {
    EL('etat-coffre').textContent = 'Coffre déverrouillé pour cette session de navigateur.';
  }
  EL('bloc-creation').hidden = etatCourant.initialise;
  EL('bloc-verrou').hidden = !etatCourant.initialise || etatCourant.herite || !etatCourant.verrouille;
  EL('bloc-deverrouille').hidden = !etatCourant.initialise || etatCourant.herite || etatCourant.verrouille;
  EL('bloc-changer-pin').hidden = etatCourant.herite;

  const deverrouille = etatCourant.initialise && !etatCourant.herite && !etatCourant.verrouille;
  EL('section-identifiants').hidden = !deverrouille;
  EL('section-grille').hidden = !deverrouille;
  if (deverrouille) peuplerIdentifiants();
}

async function rafraichir() {
  etatCourant = await envoyer({ kind: 'coffre:etat' });
  afficherSections();
}

// ------------------------------------------------------------------
// Coffre
// ------------------------------------------------------------------

EL('btn-initialiser').addEventListener('click', async () => {
  const a = EL('pin-nouvelle').value;
  const b = EL('pin-confirm').value;
  if (!PIN_RE.test(a)) { message('Le code PIN doit compter exactement 4 chiffres.', 'erreur'); return; }
  if (a !== b) { message('Les deux codes PIN ne correspondent pas.', 'erreur'); return; }
  const r = await envoyer({ kind: 'coffre:initialiser', pin: a });
  if (r && r.ok) {
    EL('pin-nouvelle').value = '';
    EL('pin-confirm').value = '';
    message('Coffre créé : renseignez maintenant vos identifiants et votre grille.', 'ok');
  } else {
    message('Échec de la création : ' + ((r && r.erreur) || 'opération impossible.'), 'erreur');
  }
  await rafraichir();
});

EL('btn-deverrouiller').addEventListener('click', async () => {
  const r = await envoyer({ kind: 'coffre:deverrouiller', pin: EL('pin').value });
  if (r && r.ok) {
    EL('pin').value = '';
    message('Coffre déverrouillé.', 'ok');
  } else if (r && r.blocageMs > 0) {
    message('Trop d’essais ratés : réessayez dans ' + Math.ceil(r.blocageMs / 1000) + ' s.', 'erreur');
  } else {
    message('Code PIN incorrect.', 'erreur');
  }
  await rafraichir();
});

EL('btn-verrouiller').addEventListener('click', async () => {
  await envoyer({ kind: 'coffre:verrouiller' });
  message('Coffre verrouillé.', 'ok');
  await rafraichir();
});

EL('btn-changer-pin').addEventListener('click', async () => {
  const r = await envoyer({ kind: 'coffre:deverrouiller', pin: EL('pin-actuelle').value });
  if (!r || !r.ok) {
    message(r && r.blocageMs > 0
      ? 'Trop d’essais ratés : réessayez dans ' + Math.ceil(r.blocageMs / 1000) + ' s.'
      : 'Code PIN actuel incorrect.', 'erreur');
    return;
  }
  const nouvelle = EL('pin-nouvelle-changement').value;
  if (!PIN_RE.test(nouvelle)) { message('Le nouveau code PIN doit compter exactement 4 chiffres.', 'erreur'); return; }
  if (nouvelle !== EL('pin-confirm-changement').value) { message('Les deux codes PIN ne correspondent pas.', 'erreur'); return; }
  const c = await envoyer({ kind: 'coffre:changerPin', pin: nouvelle });
  if (c && c.ok) {
    EL('pin-actuelle').value = '';
    EL('pin-nouvelle-changement').value = '';
    EL('pin-confirm-changement').value = '';
    message('Code PIN changé. Les données sont conservées.', 'ok');
  } else {
    message('Échec du changement : ' + ((c && c.erreur) || 'opération impossible.'), 'erreur');
  }
});

EL('btn-effacer').addEventListener('click', async () => {
  if (!confirm('Effacer identifiants, mot de passe et grille enregistrés ?')) return;
  await envoyer({ kind: 'coffre:effacer' });
  message('Données effacées.', 'ok');
  await rafraichir();
});

// ------------------------------------------------------------------
// Identifiants
// ------------------------------------------------------------------

async function peuplerIdentifiants() {
  const r = await envoyer({ kind: 'coffre:lire' });
  const donnees = (r && r.donnees) || {};
  if (!EL('username').value) EL('username').value = donnees.username || '';
  if (!EL('password').value) EL('password').value = donnees.password || '';
  peuplerGrille(donnees.grid || {});
}

EL('btn-identifiants').addEventListener('click', async () => {
  const username = EL('username').value.trim();
  const password = EL('password').value;
  if (!username || !password) { message('Identifiant et mot de passe requis.', 'erreur'); return; }
  const r = await envoyer({ kind: 'coffre:lire' });
  const grille = (r && r.donnees && r.donnees.grid) || {};
  const s = await envoyer({ kind: 'coffre:enregistrer', donnees: { username, password, grid: grille } });
  message(s && s.ok ? 'Identifiants enregistrés.' : 'Échec de l’enregistrement.', s && s.ok ? 'ok' : 'erreur');
});

// ------------------------------------------------------------------
// Grille : éditeur 8x8
// ------------------------------------------------------------------

function construireEditeur() {
  const table = EL('editeur-grille');
  table.innerHTML = '';
  const entete = table.insertRow();
  entete.className = 'entete';
  const caseVide = entete.insertCell();
  caseVide.className = 'lettre';
  for (let c = 1; c <= 8; c++) {
    entete.insertCell().textContent = c;
  }
  for (const l of WebmailGridParser.letters) {
    const ligne = table.insertRow();
    const th = ligne.insertCell();
    th.className = 'lettre';
    th.textContent = l;
    for (let c = 1; c <= 8; c++) {
      const td = ligne.insertCell();
      const input = document.createElement('input');
      input.type = 'text';
      input.inputMode = 'numeric';
      input.maxLength = 6;
      input.id = 'case-' + l + c;
      input.setAttribute('aria-label', 'case ' + l + c);
      td.appendChild(input);
    }
  }
}

function peuplerGrille(grid) {
  for (const cellule of WebmailGridParser.cells()) {
    const input = EL('case-' + cellule);
    if (input) input.value = grid[cellule] || '';
  }
}

function lireEditeur() {
  const grid = {};
  let nombre = 0;
  for (const cellule of WebmailGridParser.cells()) {
    const input = EL('case-' + cellule);
    const v = input.value.replace(/\D/g, '');
    if (v) { grid[cellule] = v; nombre++; }
  }
  return { grid, nombre };
}

/** Applique un résultat de parse à l'éditeur + affiche les problèmes. */
function appliquerResultat(res, origine) {
  peuplerGrille(res.grid);
  const el = EL('resultat-analyse');
  const parts = [];
  parts.push(res.rows + (res.rows > 1 ? ' lignes complètes reconnues' : ' ligne complète reconnue'));
  parts.push(Object.keys(res.grid).length + ' case(s) sur 64 remplies');
  if (res.problems.length > 0) {
    el.textContent = origine + ' : ' + parts.join(' — ') + '. Problèmes : ' + res.problems.join(' ; ');
    el.className = 'statut ' + (Object.keys(res.grid).length > 0 ? 'alerte' : 'erreur');
  } else {
    el.textContent = origine + ' : ' + parts.join(' — ') + '.';
    el.className = 'statut ok';
  }
}

EL('btn-analyser').addEventListener('click', () => {
  const texte = EL('texte-grille').value;
  if (!texte.trim()) { message('Colez d’abord le texte de la grille.', 'alerte'); return; }
  appliquerResultat(WebmailGridParser.parse(texte), 'Texte collé');
});

EL('btn-grille').addEventListener('click', async () => {
  const { grid, nombre } = lireEditeur();
  if (nombre < 8) { message('Trop peu de codes (' + nombre + ' / 64) : vérifiez la grille.', 'erreur'); return; }
  const r = await envoyer({ kind: 'coffre:lire' });
  const donnees = (r && r.donnees) || {};
  const s = await envoyer({
    kind: 'coffre:enregistrer',
    donnees: { username: donnees.username || '', password: donnees.password || '', grid }
  });
  message(s && s.ok ? 'Grille enregistrée (' + nombre + ' codes).' : 'Échec de l’enregistrement de la grille.', s && s.ok ? 'ok' : 'erreur');
});

// ------------------------------------------------------------------
// Import PDF (pdf.js empaqueté, aucun code distant)
// ------------------------------------------------------------------

let pdfjs = null;
async function chargerPdfjs() {
  if (!pdfjs) {
    pdfjs = await import('../vendor/pdf.min.mjs');
    pdfjs.GlobalWorkerOptions.workerSrc = browser.runtime.getURL('vendor/pdf.worker.min.mjs');
  }
  return pdfjs;
}

EL('fichier-pdf').addEventListener('change', async (ev) => {
  const fichier = ev.target.files && ev.target.files[0];
  if (!fichier) return;
  message('Lecture du PDF…');
  try {
    const buf = await fichier.arrayBuffer();
    const lib = await chargerPdfjs();
    const doc = await lib.getDocument({ data: buf }).promise;
    if (doc.numPages > 5) { message('Le PDF compte ' + doc.numPages + ' pages : seules les 5 premières seront lues. Est-ce bien le PDF de la grille ?', 'alerte'); }
    let texte = '';
    const max = Math.min(doc.numPages, 5);
    for (let i = 1; i <= max; i++) {
      const page = await doc.getPage(i);
      const contenu = await page.getTextContent();
      texte += contenu.items.map((it) => it.str).join(' ') + '\n';
    }
    if (!texte.trim()) { message('Aucun texte extrait du PDF (grille en image ?). Passez par « coller le texte » après l’avoir copié.', 'erreur'); return; }
    appliquerResultat(WebmailGridParser.parse(WebmailGridParser.normalizeExtracted(texte)), 'PDF ' + fichier.name);
  } catch (e) {
    message('Erreur de lecture du PDF : ' + (e.message || e), 'erreur');
  }
});

// ------------------------------------------------------------------
// Démarrage : réglage des hôtes (MV3 demande l'accès explicitement)
// ------------------------------------------------------------------

async function verifierPermissions() {
  try {
    const besoin = ['*://*.unicaen.fr/*'];
    const accorde = await browser.permissions.contains({ origins: besoin });
    if (!accorde) {
      if (!document.getElementById('bloc-permissions')) {
        const carte = document.createElement('section');
        carte.id = 'bloc-permissions';
        carte.className = 'carte';
        carte.innerHTML = '<h2>Accès aux sites de l’université</h2>' +
          '<p>L’extension a besoin d’une autorisation pour agir sur ' +
          '<code>*.unicaen.fr</code>. Octroyez-la pour activer l’assistance.</p>';
        const btn = document.createElement('button');
        btn.className = 'principal';
        btn.textContent = 'Autoriser l’accès à unicaen.fr';
        btn.addEventListener('click', async () => {
          const ok = await browser.permissions.request({ origins: besoin });
          if (ok) { carte.remove(); message('Accès accordé.', 'ok'); }
        });
        carte.appendChild(btn);
        document.querySelector('main').prepend(carte);
      }
    }
  } catch (e) {
    // permissions indisponible : rien à faire
  }
}

construireEditeur();
rafraichir();
verifierPermissions();

// La touche Entrée valide directement les champs PIN principaux.
EL('pin').addEventListener('keydown', (e) => { if (e.key === 'Enter') EL('btn-deverrouiller').click(); });
EL('pin-nouvelle').addEventListener('keydown', (e) => { if (e.key === 'Enter') EL('btn-initialiser').click(); });
EL('pin-confirm').addEventListener('keydown', (e) => { if (e.key === 'Enter') EL('btn-initialiser').click(); });
