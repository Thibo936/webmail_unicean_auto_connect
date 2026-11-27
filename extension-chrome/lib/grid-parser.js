/**
 * Portage JavaScript de GridParser.kt (application Android).
 * Analyse un bloc texte et en extrait les 64 codes de la grille 8x8.
 * Module sans dépendance : utilisable comme script classique (script de
 * contenu / pages d'extension) et en Node pour les tests.
 *
 * Formats acceptes :
 *   "A 000001 000002 000003 ..."     (ligne de la grille, codes fictifs)
 *   "A1 000001" / "A1:000001"        (cellule isolee)
 * Les en-tetes ("Grille de codes", "1/1 11/07/2026", "1 2 3 ... 8") sont ignores.
 */
(function (global) {
  'use strict';

  var COLONNES = 8;
  var LETTRES = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'];
  var RE_LIGNE = /^([A-Ha-h])\s+(.*)$/;
  var RE_CODE = /\b\d{6}\b/g;
  var RE_CELLULE = /\b([A-Ha-h])\s?([1-8])\b\s*[:=\-]?\s*(\d{6})\b/g;
  var RE_JETON_CODE = /^\d{6}$/;
  var RE_CELLULE_SEULE = /^[A-H][1-8]$/;

  function cells() {
    var out = [];
    for (var i = 0; i < LETTRES.length; i++) {
      for (var c = 1; c <= COLONNES; c++) out.push(LETTRES[i] + c);
    }
    return out;
  }

  /**
   * Analyse un bloc texte. Retourne :
   *   { grid: {"A1": "000011", ...}, problems: ["..."], rows: 8 }
   */
  function parse(text) {
    var grid = {};
    var problems = [];
    var rowsSeen = 0;

    var lignes = String(text || '').split(/[\n\r]/);
    for (var li = 0; li < lignes.length; li++) {
      var line = lignes[li].trim();
      if (line.length === 0) continue;
      if (line.charAt(0) === '#') continue;

      RE_CODE.lastIndex = 0;

      // Lignes du type "A 000001 000002 ..." (au moins 2 codes)
      var rowMatch = RE_LIGNE.exec(line);
      if (rowMatch) {
        var letter = rowMatch[1].toUpperCase();
        var codes = (rowMatch[2].match(/\b\d{6}\b/g) || []);
        if (codes.length >= 2) {
          if (codes.length >= COLONNES) {
            rowsSeen++;
            for (var i = 0; i < COLONNES; i++) grid[letter + (i + 1)] = codes[i];
          } else {
            problems.push('Ligne ' + letter + ' : ' + codes.length + ' code(s) au lieu de 8, ignoree');
          }
        }
        continue;
      }

      // Cellules isolees : "A1 000001", "A1: 000001", "A1=000001"
      RE_CELLULE.lastIndex = 0;
      var m;
      while ((m = RE_CELLULE.exec(line)) !== null) {
        grid[m[1].toUpperCase() + m[2]] = m[3];
        if (m.index === RE_CELLULE.lastIndex) RE_CELLULE.lastIndex++;
      }
    }

    if (Object.keys(grid).length === 0) {
      problems.push('Aucun code reconnu dans le texte colle');
    }

    var toutes = cells();
    var missing = toutes.filter(function (c) { return !grid[c]; });
    if (missing.length > 0) {
      var noms = missing.slice(0, 8).join(', ') + (missing.length > 8 ? '…' : '');
      problems.push(missing.length + ' case(s) manquante(s) : ' + noms);
    }

    return { grid: grid, problems: problems, rows: rowsSeen };
  }

  /**
   * Normalise un texte extrait d'un PDF : les extracteurs renvoient souvent
   * un jeton par ligne ("A" / "000001" / "000002" ...) ou une mise en page
   * decalee. Reconstruit des lignes "A 000001 ..." (et "A1 000001") que
   * parse() sait lire.
   */
  function normalizeExtracted(text) {
    var tokens = String(text || '').split(/\s+/).filter(function (t) { return t.length > 0; });
    var out = [];
    var i = 0;
    while (i < tokens.length) {
      var t = tokens[i];

      // Ligne de grille : lettre seule suivie de ses codes
      if (t.length === 1 && t >= 'A' && t <= 'H') {
        var codes = [];
        var j = i + 1;
        while (j < tokens.length && codes.length < COLONNES && RE_JETON_CODE.test(tokens[j])) {
          codes.push(tokens[j]);
          j++;
        }
        if (codes.length >= 2) {
          out.push(t + ' ' + codes.join(' '));
          i = j;
          continue;
        }
      }

      // Cellule isolee : "A1" suivie de son code
      if (RE_CELLULE_SEULE.test(t) && i + 1 < tokens.length && RE_JETON_CODE.test(tokens[i + 1])) {
        out.push(t + ' ' + tokens[i + 1]);
        i += 2;
        continue;
      }

      i++;
    }
    return out.join('\n');
  }

  /** Code d'une case, ou null. */
  function code(grid, cell) {
    if (!grid) return null;
    var v = grid[String(cell).toUpperCase()];
    return (v === undefined || v === null) ? null : String(v);
  }

  global.WebmailGridParser = {
    letters: LETTRES,
    columns: COLONNES,
    cells: cells,
    parse: parse,
    normalizeExtracted: normalizeExtracted,
    code: code
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
