/**
 * Popup : état du coffre, déverrouillage de session, mini-grille, raccourcis.
 * Toute la logique sensible vit dans l'arrière-plan : on passe des messages.
 */
'use strict';

const EL = (id) => document.getElementById(id);

/** Un code PIN : exactement 4 chiffres. */
const PIN_RE = /^\d{4}$/;

function envoyer(message) {
  return browser.runtime.sendMessage(message);
}

async function ongletActifId() {
  try {
    const onglets = await browser.tabs.query({ active: true, currentWindow: true });
    return onglets.length ? onglets[0].id : null;
  } catch (e) {
    return null;
  }
}

function afficherStatut(onglet) {
  return async () => {
    if (!onglet) return;
    const reponse = await envoyer({ kind: 'onglet:statut', tabId: onglet });
    const el = EL('statut-onglet');
    const s = reponse && reponse.statut;
    if (!s || !s.cmd) { el.textContent = ''; return; }
    const libelles = {
      'connecte': 'Onglet : connecté à la messagerie.',
      'remplirLogin': 'Onglet : connexion en cours…',
      'remplirCode': 'Onglet : code ' + (s.cellule || '') + ' rempli.',
      'revalider': 'Onglet : validation du code…',
      'relire': 'Onglet : nouvelle lecture de la page…',
      'manuel': 'Onglet : ' + (s.motif || 'saisie manuelle nécessaire.'),
      'refuse': 'Onglet : ' + (s.motif || 'tentative interrompue.'),
      'reglages': 'Onglet : réglages incomplets.',
      'verrouille': 'Onglet : extension verrouillée.'
    };
    el.textContent = libelles[s.cmd] || (s.motif ? 'Onglet : ' + s.motif : '');
    el.className = 'statut ' + ((s.cmd === 'refuse') ? 'erreur' : (s.cmd === 'manuel' ? 'alerte' : (s.cmd === 'connecte' ? 'ok' : '')));
  };
}

function rendreMiniGrille(grid) {
  const table = EL('mini-grille');
  table.innerHTML = '';
  const lettres = WebmailGridParser.letters;
  const entete = table.insertRow();
  entete.insertCell();
  for (let c = 1; c <= 8; c++) {
    entete.insertCell().textContent = c;
  }
  for (const l of lettres) {
    const ligne = table.insertRow();
    ligne.insertCell().textContent = l; // (stocké en gras via CSS ? th en entete seulement)
    for (let c = 1; c <= 8; c++) {
      const cellule = ligne.insertCell();
      cellule.textContent = grid[l + c] || '·';
    }
  }
}

function info(etat) {
  let classe = '';
  let texte = '';
  if (!etat.initialise) { texte = 'non configuré'; classe = 'orange'; }
  else if (etat.herite) { texte = 'à recréer'; classe = 'orange'; }
  else if (etat.verrouille) { texte = 'verrouillé'; classe = 'orange'; }
  else { texte = 'déverrouillé'; classe = 'vert'; }
  EL('etat').textContent = texte;
  EL('etat').className = 'badge ' + classe;
}

async function rafraichir() {
  const etat = await envoyer({ kind: 'coffre:etat' });
  if (!etat) return;
  info(etat);

  EL('zone-initialiser').hidden = etat.initialise;
  EL('zone-herite').hidden = !etat.herite;
  EL('zone-verrouillage').hidden = !(etat.initialise && etat.verrouille && !etat.herite);
  EL('zone-ok').hidden = Boolean(etat.initialise && etat.verrouille) || !etat.initialise;

  if (etat.initialise && !etat.verrouille && etat.donnees) {
    EL('identifiant').textContent = etat.donnees.username || '—';
    const grille = etat.donnees.grid || {};
    const nombre = Object.keys(grille).length;
    EL('grille-info').textContent = nombre === 64 ? '8×8 complète' : (nombre + ' case(s) sur 64');
    rendreMiniGrille(grille);
  }

  await afficherStatut(await ongletActifId())();
}

// --- boutons ------------------------------------------------------------

EL('btn-initialiser').addEventListener('click', async () => {
  const a = EL('pin-nouvelle').value;
  const b = EL('pin-confirm').value;
  const msg = EL('message');
  if (!PIN_RE.test(a)) { msg.textContent = 'Le code PIN doit compter exactement 4 chiffres.'; msg.className = 'statut erreur'; return; }
  if (a !== b) { msg.textContent = 'Les deux codes PIN ne correspondent pas.'; msg.className = 'statut erreur'; return; }
  const r = await envoyer({ kind: 'coffre:initialiser', pin: a });
  if (r && r.ok) {
    EL('pin-nouvelle').value = '';
    EL('pin-confirm').value = '';
    msg.textContent = 'Coffre créé. Renseignez vos identifiants dans les Réglages.';
    msg.className = 'statut ok';
  } else {
    msg.textContent = 'Échec : ' + (r && r.erreur || 'opération impossible.');
    msg.className = 'statut erreur';
  }
  await rafraichir();
});

EL('btn-deverrouiller').addEventListener('click', async () => {
  const msg = EL('message');
  const r = await envoyer({ kind: 'coffre:deverrouiller', pin: EL('pin').value });
  if (r && r.ok) {
    EL('pin').value = '';
    msg.textContent = 'Déverrouillé pour cette session de navigateur.';
    msg.className = 'statut ok';
  } else if (r && r.blocageMs > 0) {
    msg.textContent = 'Trop d’essais ratés : réessayez dans ' + Math.ceil(r.blocageMs / 1000) + ' s.';
    msg.className = 'statut erreur';
  } else {
    msg.textContent = 'Code PIN incorrect.';
    msg.className = 'statut erreur';
  }
  await rafraichir();
});

EL('btn-effacer-herite').addEventListener('click', async () => {
  if (!confirm('Effacer l’ancien coffre (identifiants, mot de passe et grille) pour en recréer un avec un code PIN ?')) return;
  await envoyer({ kind: 'coffre:effacer' });
  await rafraichir();
});

EL('btn-verrouiller').addEventListener('click', async () => {
  await envoyer({ kind: 'coffre:verrouiller' });
  await rafraichir();
});

EL('btn-reglages').addEventListener('click', async () => {
  await browser.runtime.openOptionsPage();
  window.close();
});

EL('btn-recharger').addEventListener('click', async () => {
  const onglet = await ongletActifId();
  if (onglet != null) await browser.tabs.reload(onglet);
  window.close();
});

// La touche Entrée valide directement les champs PIN.
EL('pin').addEventListener('keydown', (e) => { if (e.key === 'Enter') EL('btn-deverrouiller').click(); });
EL('pin-nouvelle').addEventListener('keydown', (e) => { if (e.key === 'Enter') EL('btn-initialiser').click(); });
EL('pin-confirm').addEventListener('keydown', (e) => { if (e.key === 'Enter') EL('btn-initialiser').click(); });

rafraichir();
