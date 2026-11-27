/**
 * Tests de la machine à états (portage des comportements de MainActivity.kt).
 * node --test tests/decisions.test.js
 */
const require2 = require('node:module').createRequire(__filename);
require2('../background/decisions.js');

const { test } = require('node:test');
const assert = require('node:assert');
const D = globalThis.WebmailDecisions;

const CTX_PLEIN = {
  aIdentifiants: true,
  username: 'utilisateur-fictif',
  password: 'mot-de-passe-fictif',
  grille: { A1: '111111', B2: '222222', C3: '333333' }
};

const LOGIN = { type: 'login', url: 'https://cas.unicaen.fr/login', error: '' };
const MAIL = { type: 'mail', url: 'https://webmail.unicaen.fr/' };

function pageCode(cellule) {
  return { type: 'code', url: 'https://webmail.unicaen.fr/otp', cell: cellule, error: '' };
}

test('page de connexion : premier passage -> remplirLogin', () => {
  const etat = D.nouvelEtat();
  const c = D.decide(etat, 'nav1', LOGIN, CTX_PLEIN);
  assert.strictEqual(c.cmd, 'remplirLogin');
  assert.strictEqual(c.username, 'utilisateur-fictif');
  assert.strictEqual(etat.loginEssais, 1);
});

test('même page (navId identique) : on ne renvoie pas le formulaire', () => {
  const etat = D.nouvelEtat();
  D.decide(etat, 'nav1', LOGIN, CTX_PLEIN);
  assert.strictEqual(D.decide(etat, 'nav1', LOGIN, CTX_PLEIN).cmd, 'rien');
});

test('identifiants refusés deux fois : stop + motif', () => {
  const etat = D.nouvelEtat();
  D.decide(etat, 'nav1', LOGIN, CTX_PLEIN);
  D.decide(etat, 'nav2', LOGIN, CTX_PLEIN);
  const c = D.decide(etat, 'nav3', LOGIN, CTX_PLEIN);
  assert.strictEqual(c.cmd, 'refuse');
  assert.ok(c.motif.includes('Mot de passe refusé'));
  // Même une nouvelle page ne tente plus.
  assert.strictEqual(D.decide(etat, 'nav4', LOGIN, CTX_PLEIN).cmd, 'refuse');
});

test('identification manquante -> aller aux réglages', () => {
  const etat = D.nouvelEtat();
  const c = D.decide(etat, 'nav1', LOGIN, { aIdentifiants: false, grille: {} });
  assert.strictEqual(c.cmd, 'reglages');
});

test('code demandé : remplirCode une seule fois par page', () => {
  const etat = D.nouvelEtat();
  const c = D.decide(etat, 'nav1', pageCode('b2'), CTX_PLEIN);
  assert.strictEqual(c.cmd, 'remplirCode');
  assert.strictEqual(c.cellule, 'B2'); // normalisé en majuscule
  assert.strictEqual(c.code, '222222');
  const c2 = D.decide(etat, 'nav1', pageCode('B2'), CTX_PLEIN);
  assert.strictEqual(c2.cmd, 'revalider');
  assert.strictEqual(c2.code, '222222');
});

test('même cellule re-demandée après refus : jamais re-soumise', () => {
  const etat = D.nouvelEtat();
  D.decide(etat, 'nav1', pageCode('A1'), CTX_PLEIN);
  const c = D.decide(etat, 'nav2', pageCode('A1'), CTX_PLEIN);
  assert.strictEqual(c.cmd, 'refuse');
});

test('trois codes maximum par session', () => {
  const etat = D.nouvelEtat();
  const grille = { A1: '1', B2: '2', C3: '3', D4: '4' };
  const ctx = Object.assign({}, CTX_PLEIN, { grille });
  assert.strictEqual(D.decide(etat, 'n1', pageCode('A1'), ctx).cmd, 'remplirCode');
  assert.strictEqual(D.decide(etat, 'n2', pageCode('B2'), ctx).cmd, 'remplirCode');
  assert.strictEqual(D.decide(etat, 'n3', pageCode('C3'), ctx).cmd, 'remplirCode');
  assert.strictEqual(D.decide(etat, 'n4', pageCode('D4'), ctx).cmd, 'manuel');
});

test('cellule non lue : une relecture à 1,2 s puis saisie manuelle', () => {
  const etat = D.nouvelEtat();
  assert.strictEqual(D.decide(etat, 'n1', pageCode(null), CTX_PLEIN).cmd, 'relire');
  const c = D.decide(etat, 'n1', pageCode(null), CTX_PLEIN);
  assert.strictEqual(c.cmd, 'manuel');
});

test('case absente de la grille', () => {
  const etat = D.nouvelEtat();
  const c = D.decide(etat, 'n1', pageCode('H8'), CTX_PLEIN);
  assert.strictEqual(c.cmd, 'manuel');
  assert.ok(c.motif.includes('absente'));
});

test('page mail : remise à zéro complète', () => {
  const etat = D.nouvelEtat();
  D.decide(etat, 'n1', LOGIN, CTX_PLEIN);
  D.decide(etat, 'n2', pageCode('A1'), CTX_PLEIN);
  assert.strictEqual(D.decide(etat, 'n3', MAIL, CTX_PLEIN).cmd, 'connecte');
  assert.strictEqual(etat.loginEssais, 0);
  assert.strictEqual(etat.codeEssais, 0);
  // La cellule A1 redevient tentable sur une nouvelle demande.
  const apres = { type: 'login', url: 'x', error: '' };
  assert.strictEqual(D.decide(etat, 'n4', apres, CTX_PLEIN).cmd, 'remplirLogin');
});

test('page inconnue : rien', () => {
  const etat = D.nouvelEtat();
  assert.strictEqual(D.decide(etat, 'n1', { type: 'other', url: 'x' }, CTX_PLEIN).cmd, 'rien');
});
