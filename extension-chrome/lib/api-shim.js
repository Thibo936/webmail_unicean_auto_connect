/**
 * Pont d'API navigateur : sous Chrome, la globale `browser` n'existe pas
 * (seul `chrome` est défini) ; on l'alias pour que le même code tourne sur
 * Firefox et Chrome. Sous Firefox, ce fichier ne fait rien.
 *
 * Doit être chargé AVANT tout autre script de l'extension
 * (scripts d'arrière-plan, scripts de contenu, popup, réglages).
 */
(function (global) {
  'use strict';
  if (typeof global.browser === 'undefined' && typeof global.chrome !== 'undefined') {
    global.browser = global.chrome;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
