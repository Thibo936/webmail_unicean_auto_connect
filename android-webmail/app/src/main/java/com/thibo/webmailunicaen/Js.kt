package com.thibo.webmailunicaen

/**
 * Scripts JavaScript injectes dans la WebView.
 *
 * Contraintes :
 *  - chaque script doit s'evaluer en une expression et retourner un OBJET
 *    (evaluateJavascript renvoie alors directement du JSON, sans double encodage) ;
 *  - aucune dépendance externe.
 */
object Js {

    /** Décrit la page courante pour que Kotlin décide quoi faire. */
    val PROBE = """
(function(){
  function q(sel){ try { return document.querySelector(sel); } catch(e){ return null; } }
  function norm(s){ return String(s || '').replace(/[\u00a0\u200b\u202f\s]+/g, ' ').trim(); }
  var t = '';
  try {
    if (document.body) t = norm(document.body.innerText) + ' ' + norm(document.body.textContent);
    t += ' ' + norm(document.title);
  } catch(e){}

  // --- 1. Ecran de connexion CAS (identifiant + mot de passe) -------------
  var u = q('#username') || q('input[name="username"]');
  var p = q('#password') || q('input[name="password"]');
  if (u && p) {
    var err = '';
    if (/incorrect|erron|invalid|failed|échec/i.test(t)) err = 'credentials';
    return { type: 'login', url: location.href, error: err };
  }

  // --- 2. Page "Authentification renforcee" (grille de codes) -------------
  var gridish = /grille\s+de\s+codes|authentification\s+renforc|croisement/i.test(t);

  function isTextish(el){
    var ty = (el.type || 'text').toLowerCase();
    return !(ty === 'hidden' || ty === 'checkbox' || ty === 'radio' ||
             ty === 'password' || ty === 'submit' || ty === 'button' ||
             ty === 'reset' || ty === 'file');
  }
  function ident(el){
    return ((el.id||'') + ' ' + (el.name||'') + ' ' + (el.getAttribute('placeholder')||'') +
            ' ' + (el.getAttribute('aria-label')||'') + ' ' + (el.getAttribute('class')||'')).toLowerCase();
  }

  var inputs = document.getElementsByTagName('input');
  var codeEl = null, i, el, cands = [];
  for (i = 0; i < inputs.length; i++) {
    el = inputs[i];
    if (!isTextish(el)) continue;
    cands.push(el);
    if (codeEl === null && /code|grille|otp|grid|secret/.test(ident(el))) codeEl = el;
  }
  if (codeEl === null && gridish && cands.length === 1) codeEl = cands[0];

  if (codeEl) {
    var cell = null, m;
    // Zones prioritaires : le voisinage de "croisement" (la vraie demande),
    // pour ne pas se faire pieger par un exemple dans les instructions.
    var zones = [];
    var ci = t.indexOf('croisement');
    if (ci >= 0) zones.push(t.substring(Math.max(0, ci - 140), ci + 220));
    function tryZone(z){
      m = /ligne\s*[:\-]?\s*([A-H])\b[\s\S]{0,200}?colonne\s*[:\-]?\s*([1-8])\b/i.exec(z);
      if (m) return m[1].toUpperCase() + m[2];
      m = /colonne\s*[:\-]?\s*([1-8])\b[\s\S]{0,200}?ligne\s*[:\-]?\s*([A-H])\b/i.exec(z);
      if (m) return m[2].toUpperCase() + m[1];
      m = /\bcase\s*[:\-]?\s*([A-H])\s*[-–]?\s*([1-8])\b/i.exec(z);
      if (m) return m[1].toUpperCase() + m[2];
      return null;
    }
    for (var zi = 0; zi < zones.length; zi++) { var c2 = tryZone(zones[zi]); if (c2) { cell = c2; break; } }
    if (!cell) cell = tryZone(t);
    if (!cell) { m = /\b([A-H])\s*[-–]\s*([1-8])\b/.exec(t);        if (m) cell = m[1].toUpperCase() + m[2]; }
    if (!cell) { m = /\b([A-H])([1-8])\b/.exec(t);                   if (m) cell = m[1].toUpperCase() + m[2]; }

    var hasBtn = false;
    var bs = document.querySelectorAll('button, input[type=submit]');
    for (i = 0; i < bs.length; i++) {
      var bt = (bs[i].innerText || bs[i].value || '').trim().toLowerCase();
      if (/valider|confirmer|continuer|soumettre|envoyer|valider le code|se connecter/.test(bt)) { hasBtn = true; break; }
    }
    var snip = '';
    var sm = /croisement|ligne\s+[A-H]\b|colonne\s+[1-8]\b/i.exec(t);
    if (sm) snip = t.substring(Math.max(0, sm.index - 10), sm.index + 130);
    return { type: 'code', url: location.href, cell: cell, snippet: snip, gridish: gridish, hasBtn: hasBtn };
  }

  // --- 3. Page de messagerie ---------------------------------------------
  var onMail = /webmail\.unicaen\.fr/i.test(location.href) && !/cas\.unicaen\.fr/i.test(location.href);
  return { type: onMail ? 'mail' : 'other', url: location.href, title: document.title };
})()
"""

    /** Remplit identifiant + mot de passe et clique sur "Se connecter". */
    val FILL_LOGIN = """
(function(u, p){
  function setval(el, v){
    try {
      var proto = (el.tagName === 'TEXTAREA') ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
      var d = Object.getOwnPropertyDescriptor(proto, 'value');
      d.set.call(el, v);
    } catch(e) { el.value = v; }
    el.dispatchEvent(new Event('input',  { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
    el.dispatchEvent(new Event('keyup',  { bubbles: true }));
  }
  var ue = document.querySelector('#username') || document.querySelector('input[name="username"]');
  var pe = document.querySelector('#password') || document.querySelector('input[name="password"]');
  if (!ue || !pe) return { ok: false, reason: 'champs absents' };
  if (ue.value !== u) setval(ue, u);
  if (pe.value !== p) setval(pe, p);

  var btn = document.querySelector('#submitBtn');
  if (!btn) {
    var bs = document.querySelectorAll('button, input[type=submit]');
    for (var i = 0; i < bs.length; i++) {
      var t = (bs[i].innerText || bs[i].value || '').trim().toLowerCase();
      if (t.indexOf('connect') >= 0 || t.indexOf('valider') >= 0 || t.indexOf('connexion') >= 0) { btn = bs[i]; break; }
    }
  }
  if (btn) { btn.click(); return { ok: true, action: 'clic sur ' + (btn.innerText || 'Valider') }; }
  return { ok: true, action: 'rempli (pas de bouton)' };
})(%s, %s)
"""

    /** Ecrit le code de la grille dans le champ, SANS valider (validation faite apres). */
    val FILL_CODE = """
(function(code){
  function setval(el, v){
    try {
      var d = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');
      d.set.call(el, v);
    } catch(e) { el.value = v; }
    el.dispatchEvent(new Event('input',  { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
    el.dispatchEvent(new Event('keyup',  { bubbles: true }));
  }
  function isTextish(el){
    var ty = (el.type || 'text').toLowerCase();
    return !(ty === 'hidden' || ty === 'checkbox' || ty === 'radio' ||
             ty === 'password' || ty === 'submit' || ty === 'button' ||
             ty === 'reset' || ty === 'file');
  }
  var inputs = document.getElementsByTagName('input');
  var codeEl = null;
  for (var i = 0; i < inputs.length; i++) {
    var el = inputs[i];
    if (!isTextish(el)) continue;
    var id = ((el.id||'') + ' ' + (el.name||'') + ' ' + (el.getAttribute('placeholder')||'') +
              ' ' + (el.getAttribute('aria-label')||'') + ' ' + (el.getAttribute('class')||'')).toLowerCase();
    if (/code|grille|otp|grid|secret/.test(id)) { codeEl = el; break; }
  }
  if (!codeEl) return { ok: false, reason: 'aucun champ code' };
  setval(codeEl, code);
  return { ok: true, action: 'code ecrit' };
})(%s)
"""

    /** Indique si le champ code contient encore la valeur injectee. */
    val CHECK_VALUE = """
(function(expected){
  function isTextish(el){
    var ty = (el.type || 'text').toLowerCase();
    return !(ty === 'hidden' || ty === 'checkbox' || ty === 'radio' ||
             ty === 'password' || ty === 'submit' || ty === 'button');
  }
  var inputs = document.getElementsByTagName('input');
  for (var i = 0; i < inputs.length; i++) {
    var el = inputs[i];
    if (!isTextish(el)) continue;
    var id = ((el.id||'') + ' ' + (el.name||'') + ' ' + (el.getAttribute('placeholder')||'') + ' ' +
              (el.getAttribute('aria-label')||'') + ' ' + (el.getAttribute('class')||'')).toLowerCase();
    if (/code|grille|otp|grid|secret/.test(id)) {
      return { contains: el.value === expected, value: el.value };
    }
  }
  return { contains: false, value: null };
})(%s)
"""

    /** Clique le bouton de validation de la page "grille de codes". */
    val SUBMIT_CODE = """
(function(){
  var bs = document.querySelectorAll('button, input[type=submit]');
  var btn = null, fallback = null;
  for (var i = 0; i < bs.length; i++) {
    var t = (bs[i].innerText || bs[i].value || '').trim().toLowerCase();
    if (!t) continue;
    if (/valider|confirmer|continuer|soumettre|envoyer|valider le code/.test(t)) { btn = bs[i]; break; }
    if (t.indexOf('se connecter') >= 0) fallback = bs[i];
  }
  if (!btn) btn = fallback;
  if (btn) { btn.click(); return { ok: true, action: 'validation' }; }
  var inputs = document.getElementsByTagName('input');
  for (var j = 0; j < inputs.length; j++) {
    var el = inputs[j], ty = (el.type || 'text').toLowerCase();
    if (ty === 'submit' || ty === 'button') { el.click(); return { ok: true, action: 'validation' }; }
  }
  // Dernier recours : touche Entree dans le champ code, puis envoi du formulaire.
  var codeEl = null;
  for (var k = 0; k < inputs.length; k++) {
    var e = inputs[k], t2 = (e.type || 'text').toLowerCase();
    if (t2 === 'hidden' || t2 === 'checkbox' || t2 === 'radio' || t2 === 'password') continue;
    var id = ((e.id||'') + ' ' + (e.name||'') + ' ' + (e.getAttribute('placeholder')||'') + ' ' +
              (e.getAttribute('aria-label')||'') + ' ' + (e.getAttribute('class')||'')).toLowerCase();
    if (/code|grille|otp|grid|secret/.test(id)) { codeEl = e; break; }
  }
  if (codeEl) {
    ['keydown','keypress','keyup'].forEach(function(t){
      codeEl.dispatchEvent(new KeyboardEvent(t, { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true }));
    });
    if (codeEl.form) { try { codeEl.form.submit(); return { ok: true, action: 'formulaire envoye' }; } catch(e) {} }
    return { ok: true, action: 'touche entree' };
  }
  return { ok: false, reason: 'aucun bouton de validation' };
})()
"""
}
