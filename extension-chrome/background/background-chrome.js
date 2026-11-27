/**
 * Point d'entrée du service worker Chrome (MV3) : contrairement à Firefox,
 * Chrome n'accepte qu'UN seul script d'arrière-plan et pas de liste
 * `background.scripts`. Ce fichier charge donc les modules partagés, dans
 * l'ordre (pont d'API, coffre, décisions, arrière-plan).
 *
 * Le premier chargé, lib/api-shim.js, crée l'alias `browser` -> `chrome` :
 * le reste du code est ensuite identique à la version Firefox.
 */
'use strict';

importScripts(
  '../lib/api-shim.js',
  '../secure/secure-store.js',
  'decisions.js',
  'background.js'
);
