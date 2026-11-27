/**
 * Tests du coffre chiffré : node --test tests/secure-store.test.js
 * Exécution dans Node (WebCrypto natif), stockage en mémoire.
 */
const require2 = require('node:module').createRequire(__filename);
require2('../secure/secure-store.js');

const { test } = require('node:test');
const assert = require('node:assert');
const { creerSecureStore, pinValide, dureeBlocageMs, DELAI_ERREUR_MS } = globalThis.WebmailSecureStore;

/** Stockage factice (Map en mémoire), même interface que storage.local/session. */
function zoneFactice() {
  const m = new Map();
  return {
    async get(k) { return m.has(k) ? m.get(k) : null; },
    async set(k, v) { m.set(k, v); },
    async remove(k) { m.delete(k); },
    brut: m
  };
}

const DONNEES = {
  username: 'prenom.nom',
  password: 'mot-de-passe-fictif',
  grid: { A1: '000011', A2: '000012', H8: '000088' }
};

// --- validation du PIN ---------------------------------------------------

test('pinValide : exactement 4 chiffres', () => {
  assert.strictEqual(pinValide('1234'), true);
  assert.strictEqual(pinValide('0000'), true);
  assert.strictEqual(pinValide('123'), false);
  assert.strictEqual(pinValide('12345'), false);
  assert.strictEqual(pinValide('12a4'), false);
  assert.strictEqual(pinValide(''), false);
  assert.strictEqual(pinValide(null), false);
});

test('dureeBlocageMs : nul avant 3 échecs, progressif, plafonné', () => {
  assert.strictEqual(dureeBlocageMs(0), 0);
  assert.strictEqual(dureeBlocageMs(2), 0);
  assert.strictEqual(dureeBlocageMs(3), 30000);
  assert.strictEqual(dureeBlocageMs(5), 30000);
  assert.strictEqual(dureeBlocageMs(6), 60000);
  assert.strictEqual(dureeBlocageMs(9), 120000);
  assert.strictEqual(dureeBlocageMs(15), 480000);
  assert.strictEqual(dureeBlocageMs(18), 900000); // plafond 15 minutes
  assert.strictEqual(dureeBlocageMs(90), 900000);
});

// --- vie du coffre ------------------------------------------------------

test('initialiser puis déverrouiller avec le bon PIN', async () => {
  const loc = zoneFactice();
  const ses = zoneFactice();
  const s = creerSecureStore(loc, ses, { delaiErreurMs: 0 });
  assert.strictEqual(await s.coffreInitialise(), false);
  assert.strictEqual(await s.coffreHerite(), false);
  await s.initialiser('1234');
  assert.strictEqual(await s.coffreInitialise(), true);
  assert.strictEqual(await s.estVerrouille(), false); // initialiser déverrouille
  await s.verrouiller();
  assert.strictEqual(await s.deverrouiller('1234'), true);
  assert.strictEqual(await s.estVerrouille(), false);
});

test('initialiser refuse les PIN invalides et un second coffre', async () => {
  const s = creerSecureStore(zoneFactice(), zoneFactice(), { delaiErreurMs: 0 });
  await assert.rejects(() => s.initialiser('123'), /pin invalide/);
  await assert.rejects(() => s.initialiser('12a4'), /pin invalide/);
  assert.strictEqual(await s.coffreInitialise(), false);
  await s.initialiser('1234');
  await assert.rejects(() => s.initialiser('5678'), /deja initialise/);
});

test('mauvais PIN : refusé, rien ne fuit', async () => {
  const s = creerSecureStore(zoneFactice(), zoneFactice(), { delaiErreurMs: 0 });
  await s.initialiser('1234');
  await s.verrouiller();
  assert.strictEqual(await s.deverrouiller('5678'), false);
  assert.strictEqual(await s.estVerrouille(), true);
  assert.strictEqual(await s.lireDonnees(), null);
});

test('PIN au mauvais format : refusé sans compter d’essai', async () => {
  const s = creerSecureStore(zoneFactice(), zoneFactice(), { delaiErreurMs: 0 });
  await s.initialiser('1234');
  await s.verrouiller();
  for (const mauvais of ['abc', '12', '12345']) {
    assert.strictEqual(await s.deverrouiller(mauvais), false);
  }
  assert.strictEqual(await s.blocageRestanteMs(), 0);
});

test('rien en clair dans storage.local', async () => {
  const loc = zoneFactice();
  const s = creerSecureStore(loc, zoneFactice(), { delaiErreurMs: 0 });
  await s.initialiser('1234');
  await s.enregistrerDonnees(DONNEES);
  const brut = JSON.stringify([...loc.brut.values()]);
  assert.ok(!brut.includes('prenom.nom'), 'identifiant en clair !');
  assert.ok(!brut.includes('mot-de-passe-fictif'), 'mot de passe en clair !');
  assert.ok(!brut.includes('000011'), 'code de grille en clair !');
});

test('aller-retour enregistrer / lire / verrouiller', async () => {
  const s = creerSecureStore(zoneFactice(), zoneFactice(), { delaiErreurMs: 0 });
  await s.initialiser('1234');
  await s.enregistrerDonnees(DONNEES);
  assert.deepStrictEqual(await s.lireDonnees(), DONNEES);
  await s.verrouiller();
  assert.strictEqual(await s.lireDonnees(), null);
  assert.strictEqual(await s.deverrouiller('1234'), true);
  assert.deepStrictEqual(await s.lireDonnees(), DONNEES);
});

test('deux enregistrements identiques donnent des blocs distincts (IV aléatoire)', async () => {
  const loc = zoneFactice();
  const s = creerSecureStore(loc, zoneFactice(), { delaiErreurMs: 0 });
  await s.initialiser('1234');
  await s.enregistrerDonnees(DONNEES);
  const bloc1 = JSON.stringify(loc.brut.get('donnees'));
  await s.enregistrerDonnees(DONNEES);
  const bloc2 = JSON.stringify(loc.brut.get('donnees'));
  assert.notStrictEqual(bloc1, bloc2);
});

// --- attente après un PIN erroné ----------------------------------------

test('DELAI_ERREUR_MS vaut 3000 ms par défaut', () => {
  assert.strictEqual(DELAI_ERREUR_MS, 3000);
});

test('un mauvais PIN entraîne une attente d’au moins delaiErreurMs', async () => {
  const s = creerSecureStore(zoneFactice(), zoneFactice(), { delaiErreurMs: 150 });
  await s.initialiser('1234');
  await s.verrouiller();
  const t0 = Date.now();
  assert.strictEqual(await s.deverrouiller('5678'), false);
  assert.ok(Date.now() - t0 >= 150, 'attente non respectée après un mauvais PIN');
});

test('un PIN au mauvais format entraîne aussi l’attente', async () => {
  const s = creerSecureStore(zoneFactice(), zoneFactice(), { delaiErreurMs: 150 });
  await s.initialiser('1234');
  await s.verrouiller();
  const t0 = Date.now();
  assert.strictEqual(await s.deverrouiller('12'), false);
  assert.ok(Date.now() - t0 >= 150, 'attente non respectée après un PIN mal formé');
});

test('un bon PIN ne subit pas l’attente d’erreur', async () => {
  const s = creerSecureStore(zoneFactice(), zoneFactice(), { delaiErreurMs: 5000 });
  await s.initialiser('1234');
  await s.verrouiller();
  const t0 = Date.now();
  assert.strictEqual(await s.deverrouiller('1234'), true);
  assert.ok(Date.now() - t0 < 5000, 'le bon PIN ne doit pas attendre');
});

// --- anti-essais --------------------------------------------------------

test('3 mauvais PIN déclenchent un blocage qui refuse même le bon PIN', async () => {
  const s = creerSecureStore(zoneFactice(), zoneFactice(), { delaiErreurMs: 0 });
  await s.initialiser('1234');
  await s.verrouiller();
  for (let i = 0; i < 3; i++) {
    assert.strictEqual(await s.deverrouiller('0000'), false);
  }
  assert.ok((await s.blocageRestanteMs()) > 0, 'blocage attendu après 3 échecs');
  assert.strictEqual(await s.deverrouiller('1234'), false, 'le bon PIN doit être refusé pendant le blocage');
});

test('un déverrouillage réussi remet le compteur à zéro', async () => {
  const loc = zoneFactice();
  const s = creerSecureStore(loc, zoneFactice(), { delaiErreurMs: 0 });
  await s.initialiser('1234');
  await s.verrouiller();
  assert.strictEqual(await s.deverrouiller('0000'), false);
  assert.strictEqual(await s.deverrouiller('0000'), false); // 2 échecs : pas de blocage
  assert.strictEqual(await s.blocageRestanteMs(), 0);
  assert.strictEqual(await s.deverrouiller('1234'), true);
  assert.strictEqual(await s.blocageRestanteMs(), 0);
  assert.ok(!loc.brut.has('antiBruteforce'), 'compteur anti-essais non effacé');
});

// --- changement de PIN, effacement --------------------------------------

test('changer le PIN invalide l’ancien et garde les données', async () => {
  const s = creerSecureStore(zoneFactice(), zoneFactice(), { delaiErreurMs: 0 });
  await s.initialiser('1234');
  await s.enregistrerDonnees(DONNEES);
  await s.changerPin('5678');
  await s.verrouiller();
  assert.strictEqual(await s.deverrouiller('1234'), false);
  assert.strictEqual(await s.deverrouiller('5678'), true);
  assert.deepStrictEqual(await s.lireDonnees(), DONNEES);
});

test('changerPin exige un PIN valide et le coffre déverrouillé', async () => {
  const s = creerSecureStore(zoneFactice(), zoneFactice(), { delaiErreurMs: 0 });
  await s.initialiser('1234');
  await assert.rejects(() => s.changerPin('12'), /pin invalide/);
  await s.verrouiller();
  await assert.rejects(() => s.changerPin('5678'), /verrouille/);
});

test('effacer tout supprime coffre, données, session et compteur', async () => {
  const loc = zoneFactice();
  const ses = zoneFactice();
  const s = creerSecureStore(loc, ses, { delaiErreurMs: 0 });
  await s.initialiser('1234');
  await s.enregistrerDonnees(DONNEES);
  await s.verrouiller();
  await s.deverrouiller('0000'); // crée le compteur anti-essais
  await s.effacerTout();
  assert.strictEqual(await s.coffreInitialise(), false);
  assert.strictEqual(await s.lireDonnees(), null);
  assert.strictEqual(loc.brut.size, 0);
  assert.strictEqual(ses.brut.size, 0);
});

// --- coffre hérité (phrase maître, v1) ----------------------------------

test('coffre v1 (phrase maître) : signalé, déverrouillage impossible', async () => {
  const loc = zoneFactice();
  const s = creerSecureStore(loc, zoneFactice(), { delaiErreurMs: 0 });
  loc.brut.set('coffre', { v: 1, salt: 'x', verifier: {}, enveloppe: {} });
  assert.strictEqual(await s.coffreInitialise(), true);
  assert.strictEqual(await s.coffreHerite(), true);
  await assert.rejects(() => s.deverrouiller('1234'), /coffre herite/);
});
