/**
 * Tests du parseur de grille (port des GridParserTest.kt).
 * Les codes utilises sont FICTIFS. Commande : node --test tests/
 */
const { createRequire } = require('node:module');
const require_ = createRequire(__filename);
require_('../lib/grid-parser.js');

const { test } = require('node:test');
const assert = require('node:assert');
const P = globalThis.WebmailGridParser;

/** Génère 8 codes de 6 chiffres à partir d'un numéro (ex. 7 -> "000007"). */
function codes(row) {
  const out = [];
  for (let c = 1; c <= 8; c++) out.push(String(row * 10 + c).padStart(6, '0'));
  return out;
}

function fullGridText() {
  const lines = [];
  ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'].forEach((l, i) => {
    lines.push(l + ' ' + codes(i + 1).join(' '));
  });
  return lines.join('\n');
}

test('parseGrilleComplete', () => {
  const res = P.parse(fullGridText());
  assert.strictEqual(Object.keys(res.grid).length, 64);
  assert.strictEqual(res.rows, 8);
  assert.strictEqual(res.problems.length, 0);
  assert.strictEqual(res.grid['A1'], '000011');
  assert.strictEqual(res.grid['A8'], '000018'); // zeros initiaux conservés
});

test('parseIgnoreEnTetes', () => {
  const text = 'Grille de codes\n1/1 11/07/2026\n1    2    3    4    5    6    7    8\n' + fullGridText();
  const res = P.parse(text);
  assert.strictEqual(Object.keys(res.grid).length, 64);
  assert.strictEqual(res.problems.length, 0);
});

test('parseCellulesIsolees', () => {
  const res = P.parse('A1 111111\nA2: 222222\nB3=333333\nb4 444444');
  assert.strictEqual(Object.keys(res.grid).length, 4);
  assert.strictEqual(res.grid['A1'], '111111');
  assert.strictEqual(res.grid['A2'], '222222');
  assert.strictEqual(res.grid['B3'], '333333');
  assert.strictEqual(res.grid['B4'], '444444');
});

test('parseLigneIncompleteSignalee', () => {
  const res = P.parse('A 111111 222222 333333');
  assert.strictEqual(Object.keys(res.grid).length, 0);
  assert.ok(res.problems.length > 0);
});

test('parseTexteSansGrille', () => {
  const res = P.parse("Bonjour, ceci n'est pas une grille.");
  assert.strictEqual(Object.keys(res.grid).length, 0);
  assert.ok(res.problems.some((p) => p.includes('Aucun code')));
});

test('normalizeJetonsUnParLigne', () => {
  // Sortie type extracteur PDF : un jeton par ligne, lettres et codes séparés.
  let raw = 'Grille de codes\n\n1/1\n\n';
  ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'].forEach((l, i) => {
    raw += l + '\n';
    codes(i + 1).forEach((c) => { raw += c + '\n'; });
  });
  const res = P.parse(P.normalizeExtracted(raw));
  assert.strictEqual(Object.keys(res.grid).length, 64);
  assert.strictEqual(res.grid['A1'], '000011');
  assert.strictEqual(res.grid['H8'], '000088');
  assert.strictEqual(res.problems.length, 0);
});

test('normalizeLigneDejaEnFormee', () => {
  // Extraction avec mise en page conservée ("A   000011   000012 ...").
  const raw = '      A   ' + codes(1).join('   ') + '\n';
  const res = P.parse(P.normalizeExtracted(raw));
  assert.strictEqual(Object.keys(res.grid).length, 8);
  assert.strictEqual(res.grid['A1'], '000011');
  assert.strictEqual(res.grid['A8'], '000018');
});

test('normalizeCelluleIsoleeParJetons', () => {
  const res = P.parse(P.normalizeExtracted('A1\n\n000111\n'));
  assert.strictEqual(Object.keys(res.grid).length, 1);
  assert.strictEqual(res.grid['A1'], '000111');
});

test('parseNeConfondPasLettresDansLesMots', () => {
  // "bonjour" : le "b" n'est pas suivi d'un espace, donc pas une ligne
  // de grille ; aucune cellule ne doit être extraite.
  const res = P.parse('bonjour 123456 234567 345678 456789 567890 678901 789012 890123');
  assert.strictEqual(Object.keys(res.grid).length, 0);
});

test('code : lecture insensible à la casse et valeurs absentes', () => {
  const grid = P.parse(fullGridText()).grid;
  assert.strictEqual(P.code(grid, 'b2'), '000022');
  assert.strictEqual(P.code(grid, 'B2'), '000022');
  assert.strictEqual(P.code(grid, 'Z9'), null);
  assert.strictEqual(P.code({}, 'A1'), null);
  assert.strictEqual(P.code(null, 'A1'), null);
});
