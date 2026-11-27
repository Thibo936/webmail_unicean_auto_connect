/**
 * Script de contenu : portage des scripts de Js.kt (probe / fill / submit)
 * en fonction natives du monde isolé, plus l'orchestration locale qui vivait
 * dans MainActivity.kt (temporisations 1,2 s / 1,8 s).
 *
 * Le cerveau (décisions anti-boucle, coffre chiffré) reste dans le script
 * d'arrière-plan : chaque page envoie un "probe", reçoit une commande.
 */
(function () {
  'use strict';

  /** Identifiant de navigation : une nouvelle injection = une nouvelle page. */
  const NAV_ID = genererNavId();

  const DELAI_RELECTURE = 1200;   // page de code dont la demande arrive tard
  const DELAI_VALIDATION = 1800;  // délai avant de forcer la validation

  function genererNavId() {
    try { return crypto.randomUUID(); } catch (e) { return 'nav-' + Date.now() + '-' + Math.floor(Math.random() * 1e9); }
  }

  function normaliser(s) {
    return String(s || '').replace(/[\u00a0\u200b\u202f\s]+/g, ' ').trim();
  }

  function q(sel) {
    try { return document.querySelector(sel); } catch (e) { return null; }
  }

  // ------------------------------------------------------------------
  // Probe : décrit la page courante (port de Js.PROBE)
  // ------------------------------------------------------------------

  function estTexte(el) {
    const ty = (el.type || 'text').toLowerCase();
    return !(ty === 'hidden' || ty === 'checkbox' || ty === 'radio' ||
             ty === 'password' || ty === 'submit' || ty === 'button' ||
             ty === 'reset' || ty === 'file');
  }

  function identifiantChamp(el) {
    return ((el.id || '') + ' ' + (el.name || '') + ' ' + (el.getAttribute('placeholder') || '') +
            ' ' + (el.getAttribute('aria-label') || '') + ' ' + (el.getAttribute('class') || '')).toLowerCase();
  }

  function trouverChampCode() {
    const entrees = document.getElementsByTagName('input');
    let codeEl = null;
    let candidats = 0;
    for (let i = 0; i < entrees.length; i++) {
      const el = entrees[i];
      if (!estTexte(el)) continue;
      candidats++;
      if (codeEl === null && /code|grille|otp|grid|secret/.test(identifiantChamp(el))) codeEl = el;
    }
    if (codeEl === null && /grille\s+de\s+codes|authentification\s+renforc|croisement/i.test(textePage()) && candidats === 1) {
      // unique champ texte d'une page de grille : c'est lui
      for (let i = 0; i < entrees.length; i++) {
        if (estTexte(entrees[i])) return entrees[i];
      }
    }
    return codeEl;
  }

  let textePageCachee = '';
  function textePage() {
    try {
      if (document.body) {
        textePageCachee = normaliser(document.body.innerText) + ' ' + normaliser(document.body.textContent);
      }
      textePageCachee += ' ' + normaliser(document.title);
    } catch (e) { /* page sans corps */ }
    return textePageCachee;
  }

  function lireCelluleDemandee() {
    const t = textePage();
    const zones = [];
    const ci = t.indexOf('croisement');
    if (ci >= 0) zones.push(t.substring(Math.max(0, ci - 140), ci + 220));
    function essaiZone(z) {
      let m = /ligne\s*[:\-]?\s*([A-H])\b[\s\S]{0,200}?colonne\s*[:\-]?\s*([1-8])\b/i.exec(z);
      if (m) return m[1].toUpperCase() + m[2];
      m = /colonne\s*[:\-]?\s*([1-8])\b[\s\S]{0,200}?ligne\s*[:\-]?\s*([A-H])\b/i.exec(z);
      if (m) return m[2].toUpperCase() + m[1];
      m = /\bcase\s*[:\-]?\s*([A-H])\s*[-–]?\s*([1-8])\b/i.exec(z);
      if (m) return m[1].toUpperCase() + m[2];
      return null;
    }
    for (let i = 0; i < zones.length; i++) {
      const c = essaiZone(zones[i]);
      if (c) return c;
    }
    let c = essaiZone(t);
    if (c) return c;
    let m = /\b([A-H])\s*[-–]\s*([1-8])\b/.exec(t);
    if (m) return m[1].toUpperCase() + m[2];
    m = /\b([A-H])([1-8])\b/.exec(t);
    if (m) return m[1].toUpperCase() + m[2];
    return null;
  }

  function probe() {
    const t = textePage();

    // --- 1. Écran de connexion CAS (identifiant + mot de passe) ---
    const u = q('#username') || q('input[name="username"]');
    const p = q('#password') || q('input[name="password"]');
    if (u && p) {
      let err = '';
      if (/incorrect|erron|invalid|failed|échec/i.test(t)) err = 'credentials';
      return { type: 'login', url: location.href, error: err };
    }

    // --- 2. Page "Authentification renforcée" (grille de codes) ---
    const champCode = trouverChampCode();
    if (champCode) {
      const cellule = lireCelluleDemandee();
      const gridish = /grille\s+de\s+codes|authentification\s+renforc|croisement/i.test(t);
      let hasBtn = false;
      const bs = document.querySelectorAll('button, input[type=submit]');
      for (let i = 0; i < bs.length; i++) {
        const bt = (bs[i].innerText || bs[i].value || '').trim().toLowerCase();
        if (/valider|confirmer|continuer|soumettre|envoyer|valider le code|se connecter/.test(bt)) { hasBtn = true; break; }
      }
      let snippet = '';
      const sm = /croisement|ligne\s+[A-H]\b|colonne\s+[1-8]\b/i.exec(t);
      if (sm) snippet = t.substring(Math.max(0, sm.index - 10), sm.index + 130);
      return { type: 'code', url: location.href, cell: cellule, snippet, gridish, hasBtn };
    }

    // --- 3. Page de messagerie (ou page mock d'arrivée) ---
    const estMock = /(^|\.)(127\.0\.0\.1|localhost)$/.test(location.hostname);
    const onMail = estMock
      ? /mail\.html$/i.test(location.pathname)
      : /webmail\.unicaen\.fr/i.test(location.href) && !/cas\.unicaen\.fr/i.test(location.href);
    return { type: onMail ? 'mail' : 'other', url: location.href, title: document.title };
  }

  // ------------------------------------------------------------------
  // Remplissages (ports de Js.FILL_LOGIN / FILL_CODE / CHECK_VALUE / SUBMIT_CODE)
  // ------------------------------------------------------------------

  function ecrireValeur(el, v) {
    const proto = (el.tagName === 'TEXTAREA') ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    try {
      const d = Object.getOwnPropertyDescriptor(proto, 'value');
      d.set.call(el, v);
    } catch (e) {
      el.value = v;
    }
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
    el.dispatchEvent(new Event('keyup', { bubbles: true }));
  }

  function trouverBoutonConnexion() {
    let btn = q('#submitBtn');
    if (!btn) {
      const bs = document.querySelectorAll('button, input[type=submit]');
      for (let i = 0; i < bs.length; i++) {
        const t = (bs[i].innerText || bs[i].value || '').trim().toLowerCase();
        if (t.indexOf('connect') >= 0 || t.indexOf('valider') >= 0 || t.indexOf('connexion') >= 0) { btn = bs[i]; break; }
      }
    }
    return btn;
  }

  function remplirLogin(u, p) {
    const ue = q('#username') || q('input[name="username"]');
    const pe = q('#password') || q('input[name="password"]');
    if (!ue || !pe) return { ok: false, raison: 'champs absents' };
    if (ue.value !== u) ecrireValeur(ue, u);
    if (pe.value !== p) ecrireValeur(pe, p);
    const btn = trouverBoutonConnexion();
    if (btn) { btn.click(); return { ok: true, action: 'clic sur ' + (btn.innerText || 'Valider') }; }
    return { ok: true, action: 'rempli (pas de bouton)' };
  }

  function remplirCode(code) {
    const codeEl = trouverChampCode();
    if (!codeEl) return { ok: false, raison: 'aucun champ code' };
    ecrireValeur(codeEl, code);
    return { ok: true, action: 'code ecrit' };
  }

  function valeurToujoursLa(code) {
    const codeEl = trouverChampCode();
    if (!codeEl) return { contient: false, valeur: null };
    return { contient: codeEl.value === code, valeur: codeEl.value };
  }

  function soumettreCode() {
    const bs = document.querySelectorAll('button, input[type=submit]');
    let btn = null, secours = null;
    for (let i = 0; i < bs.length; i++) {
      const t = (bs[i].innerText || bs[i].value || '').trim().toLowerCase();
      if (!t) continue;
      if (/valider|confirmer|continuer|soumettre|envoyer|valider le code/.test(t)) { btn = bs[i]; break; }
      if (t.indexOf('se connecter') >= 0) secours = bs[i];
    }
    if (!btn) btn = secours;
    if (btn) { btn.click(); return { ok: true, action: 'validation' }; }

    const entrees = document.getElementsByTagName('input');
    for (let i = 0; i < entrees.length; i++) {
      const el = entrees[i];
      const ty = (el.type || 'text').toLowerCase();
      if (ty === 'submit' || ty === 'button') { el.click(); return { ok: true, action: 'validation' }; }
    }
    // Dernier recours : touche Entrée dans le champ code, puis envoi du formulaire.
    const codeEl = trouverChampCode();
    if (codeEl) {
      ['keydown', 'keypress', 'keyup'].forEach(function (t) {
        codeEl.dispatchEvent(new KeyboardEvent(t, { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true }));
      });
      if (codeEl.form) { try { codeEl.form.submit(); return { ok: true, action: 'formulaire envoye' }; } catch (e) {} }
      return { ok: true, action: 'touche entree' };
    }
    return { ok: false, raison: 'aucun bouton de validation' };
  }

  // ------------------------------------------------------------------
  // Bannière discrète en bas d'écran (équivalent de la barre de statut)
  // ------------------------------------------------------------------

  function banniere(texte, type) {
    try {
      const id = 'wbm-unicaen-banniere';
      let el = document.getElementById(id);
      if (!el) {
        el = document.createElement('div');
        el.id = id;
        el.setAttribute('role', 'status');
        el.style.cssText = 'position:fixed;left:12px;bottom:12px;z-index:2147483647;' +
          'max-width:420px;padding:8px 14px;border-radius:8px;font:13px/1.4 sans-serif;' +
          'color:#fff;box-shadow:0 2px 8px rgba(0,0,0,.35);pointer-events:none;transition:opacity .4s;';
        (document.body || document.documentElement).appendChild(el);
      }
      const couleurs = { info: '#1D4ED8', ok: '#15803D', alerte: '#B45309', erreur: '#B91C1C' };
      el.style.background = couleurs[type] || couleurs.info;
      el.style.opacity = '1';
      el.textContent = texte;
      clearTimeout(el._timer);
      el._timer = setTimeout(function () { el.style.opacity = '0'; }, 6000);
    } catch (e) { /* jamais de crash pour une bannière */ }
  }

  // ------------------------------------------------------------------
  // Orchestration : probe -> commande d'arrière-plan -> action
  // ------------------------------------------------------------------

  function envoyer(message) {
    return browser.runtime.sendMessage(Object.assign({ navId: NAV_ID }, message)).catch(function (e) {
      // Arrière-plan momentanément indisponible : on retentera à la prochaine page.
      return null;
    });
  }

  function cycle() {
    return envoyer({ kind: 'probe', info: probe() }).then(function (cmd) {
      if (cmd) traiter(cmd);
    });
  }

  function traiter(cmd) {
    switch (cmd.cmd) {
      case 'remplirLogin': {
        const r = remplirLogin(cmd.username, cmd.password);
        banniere(r.ok ? 'Connexion en cours…' : 'Formulaire non trouvé', r.ok ? 'info' : 'erreur');
        break;
      }
      case 'remplirCode': {
        const r = remplirCode(cmd.code);
        if (!r.ok) { banniere('Impossible d’écrire le code', 'erreur'); envoyer({ kind: 'statut', etape: 'code', ok: false, motif: r.raison }); return; }
        banniere('Code demandé : case ' + cmd.cellule + ' rempli (' + cmd.code + ')', 'info');
        setTimeout(function () { verrouSiToujoursLa(cmd.code); }, DELAI_VALIDATION);
        break;
      }
      case 'revalider':
        setTimeout(function () { verrouSiToujoursLa(cmd.code); }, 800);
        break;
      case 'relire':
        setTimeout(cycle, DELAI_RELECTURE);
        break;
      case 'connecte':
        banniere('Connecté à la messagerie.', 'ok');
        break;
      case 'reglages':
        banniere('Webmail Unicaen : renseignez identifiant, mot de passe et grille (icône de l’extension → Réglages).', 'alerte');
        break;
      case 'verrouille':
        banniere(cmd.motif || 'Extension verrouillée : cliquez sur son icône pour saisir le code PIN.', 'alerte');
        break;
      case 'refuse':
        banniere(cmd.motif || 'Tentative interrompue.', 'erreur');
        break;
      case 'manuel':
        banniere((cmd.motif || 'Saisie manuelle nécessaire.') + (cmd.snippet ? ' « ' + cmd.snippet + ' »' : ''), 'alerte');
        break;
      default:
        break;
    }
  }

  /** Valide le code seulement si la page ne s'est pas déjà validée toute seule. */
  function verrouSiToujoursLa(code) {
    const info = probe();
    if (info.type !== 'code') return;
    const etat = valeurToujoursLa(code);
    if (etat.contient) {
      soumettreCode();
      envoyer({ kind: 'statut', etape: 'code', codeValide: true });
    }
  }

  cycle();
})();
