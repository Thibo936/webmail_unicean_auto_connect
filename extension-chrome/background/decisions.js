/**
 * Portage de la machine à états de MainActivity.kt : décision à appliquer
 * à partir de la page détectée, SANS boucler (anti-boucle).
 *
 * Correspondances avec l'application Android :
 *  - loginTries        : max 2 envois de formulaire de connexion par session ;
 *  - codeTries         : max 3 codes envoyés par session ;
 *  - attemptedCells    : cases déjà envoyées, jamais re-soumises ;
 *  - lastLoginGen / lastCodeGen / lastNoCellGen : une seule action par page
 *    (ici, un identifiant de navigation par instance du script de contenu) ;
 *  - page "mail" atteinte : tout est remis à zéro (nouvelle session).
 *
 * Module PUR (aucune API navigateur) pour rester testable sous Node.
 */
(function (global) {
  'use strict';

  const MAX_LOGIN = 2;
  const MAX_CODES = 3;

  function nouvelEtat() {
    return {
      loginEssais: 0,
      codeEssais: 0,
      cellulesTentees: [],
      navIdsLogin: [],
      navIdsCode: [],
      navIdsRelecture: []
    };
  }

  /** Remet tous les compteurs de session à zéro (en place). */
  function reinitialiser(etat) {
    etat.loginEssais = 0;
    etat.codeEssais = 0;
    etat.cellulesTentees.length = 0;
    etat.navIdsLogin.length = 0;
    etat.navIdsCode.length = 0;
    etat.navIdsRelecture.length = 0;
    return etat;
  }

  function lireCode(grille, cellule) {
    if (!grille || !cellule) return null;
    const v = grille[String(cellule).toUpperCase()];
    return v === undefined || v === null ? null : String(v);
  }

  /**
   * Décide quoi faire sur la page courante.
   * @param etat   état de l'onglet (muté par la fonction)
   * @param navId  identifiant de la navigation courante (une nouvelle instance
   *               de script de contenu = une navigation = un navId)
   * @param info   résultat du "probe" de la page { type, error, cell, snippet }
   * @param ctx    { aIdentifiants: boolean, grille: {A1: "code", ...} }
   * @returns une commande { cmd, ... }
   */
  function decide(etat, navId, info, ctx) {
    const type = info && info.type;

    if (type === 'mail') {
      reinitialiser(etat);
      return { cmd: 'connecte' };
    }

    if (type === 'login') {
      if (!ctx.aIdentifiants) {
        return { cmd: 'reglages', motif: 'Identifiant et mot de passe non renseignés (Réglages de l’extension).' };
      }
      if (etat.navIdsLogin.indexOf(navId) >= 0 || etat.loginEssais >= MAX_LOGIN) {
        // Formulaire déjà envoyé sur cette page (ou quota épuisé) : on attend.
        if (etat.loginEssais >= MAX_LOGIN) {
          return { cmd: 'refuse', motif: 'Mot de passe refusé : vérifiez vos identifiants dans les Réglages.' };
        }
        return { cmd: 'rien' };
      }
      etat.navIdsLogin.push(navId);
      etat.loginEssais++;
      return { cmd: 'remplirLogin', username: ctx.username, password: ctx.password };
    }

    if (type === 'code') {
      const cellule = info.cell ? String(info.cell).trim().toUpperCase() : null;

      if (!cellule) {
        // La demande de case se charge parfois après le chargement de la page :
        // une relecture unique, 1,2 s plus tard, avant d'abandonner.
        if (etat.navIdsRelecture.indexOf(navId) < 0) {
          etat.navIdsRelecture.push(navId);
          return { cmd: 'relire' };
        }
        return { cmd: 'manuel', motif: 'Case demandée non lue sur la page — saisissez le code à la main.' };
      }

      const code = lireCode(ctx.grille, cellule);
      if (!code) {
        return { cmd: 'manuel', motif: 'Case ' + cellule + ' absente de la grille enregistrée.', cellule };
      }

      if (etat.navIdsCode.indexOf(navId) >= 0) {
        // Code déjà injecté sur cette page : simplement re-tenter la validation.
        return { cmd: 'revalider', code, cellule };
      }
      if (etat.cellulesTentees.indexOf(cellule) >= 0) {
        return { cmd: 'refuse', motif: 'Code de la case ' + cellule + ' déjà proposé et refusé.', cellule };
      }
      if (etat.codeEssais >= MAX_CODES) {
        return { cmd: 'manuel', motif: 'Trop de tentatives : saisissez le code à la main.', cellule };
      }

      etat.navIdsCode.push(navId);
      etat.codeEssais++;
      etat.cellulesTentees.push(cellule);
      return { cmd: 'remplirCode', code, cellule };
    }

    return { cmd: 'rien' };
  }

  global.WebmailDecisions = {
    MAX_LOGIN,
    MAX_CODES,
    nouvelEtat,
    reinitialiser,
    decide,
    lireCode
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
