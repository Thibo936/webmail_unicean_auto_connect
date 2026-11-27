/**
 * Script d'arrière-plan (page d'événements MV3) : le coffre chiffré et le
 * cerveau de décision, équivalent de MainActivity.kt côté application.
 *
 * Aucune donnée sensible n'est logguée : uniquement le type de page et le
 * host (l'URL complète peut contenir un ticket CAS).
 */
'use strict';

const coffre = WebmailSecureStore.creerSecureStore(
  { // storage.local — persiste, chiffré uniquement
    get: (k) => browser.storage.local.get(k).then((o) => (k in o ? o[k] : null)),
    set: (k, v) => browser.storage.local.set({ [k]: v }),
    remove: (k) => browser.storage.local.remove(k)
  },
  { // storage.session — mémoire vive, vidée à la fermeture du navigateur
    get: (k) => browser.storage.session.get(k).then((o) => (k in o ? o[k] : null)),
    set: (k, v) => browser.storage.session.set({ [k]: v }),
    remove: (k) => browser.storage.session.remove(k)
  }
);

/** État anti-boucle par onglet (port de champs de MainActivity). */
const etats = new Map();

function etatDe(tabId) {
  if (!etats.has(tabId)) etats.set(tabId, WebmailDecisions.nouvelEtat());
  return etats.get(tabId);
}

// --- badges -------------------------------------------------------------

const BADGES = {
  verrouille: { texte: '!', couleur: '#B45309', titre: 'Webmail Unicaen : code PIN à saisir (cliquez)' },
  reglages:   { texte: 'R', couleur: '#B45309', titre: 'Webmail Unicaen : réglages incomplets (cliquez)' },
  refuse:     { texte: '!!', couleur: '#B91C1C', titre: 'Webmail Unicaen : connexion refusée (cliquez)' },
  manuel:     { texte: 'G', couleur: '#B45309', titre: 'Webmail Unicaen : code à saisir à la main (cliquez)' },
  ok:         { texte: '', couleur: '#15803D', titre: 'Webmail Unicaen' }
};

function badge(nom) {
  const b = BADGES[nom] || BADGES.ok;
  try {
    browser.action.setBadgeText({ text: b.texte });
    if (b.texte) browser.action.setBadgeBackgroundColor({ color: b.couleur });
    browser.action.setTitle({ title: b.titre });
  } catch (e) { /* sans conséquence */ }
}

// --- défis de page ------------------------------------------------------

async function contexteAutoRemplissage() {
  if (!(await coffre.coffreInitialise())) {
    return { etat: 'non-initialise' };
  }
  if (await coffre.coffreHerite()) {
    // Coffre créé avec l'ancienne phrase maître (v1) : pas de migration,
    // il faut effacer puis recréer avec un code PIN.
    return { etat: 'herite' };
  }
  if (await coffre.estVerrouille()) {
    return { etat: 'verrouille' };
  }
  const donnees = (await coffre.lireDonnees()) || {};
  const aIdentifiants = Boolean((donnees.username || '').trim()) && Boolean(donnees.password || '');
  return {
    etat: 'pret',
    aIdentifiants,
    username: donnees.username || '',
    password: donnees.password || '',
    grille: donnees.grid || {}
  };
}

/**
 * Variante "mock" (même principe que MOCK_CREDENTIALS de l'app Android) :
 * sur le serveur de vérification local uniquement (127.0.0.1:8199), le coffre
 * s'initialise tout seul avec des identifiants et une grille de démonstration.
 * Ne s'applique JAMAIS aux vrais sites de l'université.
 */
const DEMO = (() => {
  const grille = {};
  for (let r = 0; r < 8; r++) {
    for (let c = 1; c <= 8; c++) {
      grille['ABCDEFGH'[r] + c] = String((r + 1) * 10 + c).padStart(6, '0');
    }
  }
  return { pin: '1234', username: 'testuser', password: 'testpass', grid: grille };
})();

function estMock(url) {
  try { return new URL(url).hostname === '127.0.0.1' || new URL(url).hostname === 'localhost'; }
  catch (e) { return false; }
}

async function traiterProbe(msg, sender) {
  const tabId = sender.tab ? sender.tab.id : null;
  const host = (() => { try { return new URL(msg.info.url).host; } catch (e) { return ''; } })();
  // On ne loggue que le type de page et le host.
  console.log('[webmail-unicaen] page detectee :', msg.info.type, host);

  if (!(await coffre.coffreInitialise())) {
    if (msg.info.url && estMock(msg.info.url)) {
      await coffre.initialiser(DEMO.pin);
      await coffre.enregistrerDonnees({ username: DEMO.username, password: DEMO.password, grid: DEMO.grid });
      console.log('[webmail-unicaen] coffre de demonstration initialise (mock)');
    }
  }

  const ctxInit = await contexteAutoRemplissage();
  if (ctxInit.etat === 'non-initialise') {
    badge('reglages');
    return { cmd: 'reglages', motif: 'Extension non configurée : ouvrez ses Réglages.' };
  }
  if (ctxInit.etat === 'herite') {
    badge('reglages');
    return {
      cmd: 'reglages',
      motif: 'Coffre créé avec une ancienne version (phrase maître) : ouvrez les Réglages, effacez toutes les données, puis recréez le coffre avec votre code PIN.'
    };
  }
  if (ctxInit.etat === 'verrouille') {
    badge('verrouille');
    proposerPopupVerrouillage();
    return { cmd: 'verrouille', motif: 'Verrouillé : saisissez le code PIN (icône de l’extension), puis rechargez la page.' };
  }

  const cmd = WebmailDecisions.decide(etatDe(tabId), msg.navId, msg.info, {
    aIdentifiants: ctxInit.aIdentifiants,
    username: ctxInit.username,
    password: ctxInit.password,
    grille: ctxInit.grille
  });

  switch (cmd.cmd) {
    case 'connecte': badge('ok'); break;
    case 'refuse': badge('refuse'); break;
    case 'reglages': badge('reglages'); break;
    case 'manuel': badge('manuel'); break;
    default: break;
  }

  if (tabId !== null) memoStatut(tabId, cmd);
  return cmd;
}

async function proposerPopupVerrouillage() {
  // Une seule proposition par session de navigateur.
  let propose = false;
  try {
    const o = await browser.storage.session.get('popupPropose');
    propose = Boolean(o.popupPropose);
  } catch (e) { /* sans importance */ }
  if (propose) return;
  try {
    await browser.storage.session.set({ popupPropose: true });
    await browser.action.openPopup();
  } catch (e) {
    // openPopup peut être refusé hors geste utilisateur : le badge reste.
  }
}

/** Dernier statut par onglet, affiché dans le popup. */
const stats = new Map();
function memoStatut(tabId, cmd) {
  stats.set(tabId, { cmd: cmd.cmd, motif: cmd.motif || '', cellule: cmd.cellule || '', ts: Date.now() });
}

// --- écouteur principal -------------------------------------------------

browser.runtime.onMessage.addListener((message, sender) => {
  switch (message.kind) {
    case 'probe':
      return traiterProbe(message, sender);
    case 'statut':
      // Étapes locales du script de contenu (remplissage, validation).
      if (sender.tab && sender.tab.id != null) {
        memoStatut(sender.tab.id, { cmd: 'statut:' + (message.etape || '?'), motif: message.motif || '' });
      }
      return Promise.resolve(true);
    case 'coffre:etat':
      return etatCoffre();
    case 'onglet:statut':
      return Promise.resolve({ statut: stats.get(message.tabId) || null });
    case 'coffre:initialiser':
      return coffre.initialiser(String(message.pin || '')).then(() => ({ ok: true }))
        .catch((e) => ({ ok: false, erreur: String(e.message || e) }));
    case 'coffre:deverrouiller':
      return coffre.deverrouiller(String(message.pin || '')).then(async (ok) => ({
        ok,
        blocageMs: ok ? 0 : await coffre.blocageRestanteMs()
      }))
        .catch((e) => ({ ok: false, erreur: String(e.message || e) }));
    case 'coffre:verrouiller':
      return coffre.verrouiller().then(() => ({ ok: true }));
    case 'coffre:lire':
      return coffre.lireDonnees().then((d) => ({ ok: true, donnees: d }));
    case 'coffre:enregistrer':
      return coffre.enregistrerDonnees(message.donnees || {}).then(() => ({ ok: true }))
        .catch((e) => ({ ok: false, erreur: String(e.message || e) }));
    case 'coffre:changerPin':
      return coffre.changerPin(String(message.pin || '')).then(() => ({ ok: true }))
        .catch((e) => ({ ok: false, erreur: String(e.message || e) }));
    case 'coffre:effacer':
      return coffre.effacerTout().then(() => { badge('reglages'); return { ok: true }; });
    default:
      return Promise.resolve(null);
  }
});

async function etatCoffre() {
  const initialise = await coffre.coffreInitialise();
  if (!initialise) return { initialise: false, verrouille: true, herite: false, blocageMs: 0, donnees: null };
  const herite = await coffre.coffreHerite();
  if (herite) return { initialise: true, verrouille: true, herite: true, blocageMs: 0, donnees: null };
  const verrouille = await coffre.estVerrouille();
  const donnees = verrouille ? null : await coffre.lireDonnees();
  return { initialise, verrouille, herite: false, blocageMs: await coffre.blocageRestanteMs(), donnees };
}

// --- cycle de vie des onglets -------------------------------------------

browser.tabs.onRemoved.addListener((tabId) => {
  etats.delete(tabId);
  stats.delete(tabId);
});
