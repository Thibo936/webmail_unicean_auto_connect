/**
 * Serveur de vérification « mock » : réplique simplifiée des pages de
 * l'université (login CAS -> demande de code de grille -> webmail).
 * Identifiants de démonstration : testuser / testpass.
 * Grille de démonstration (FICTIVE) : case ligne R colonne C = pad6(R*10+C).
 *
 * Usage :  node mock/server.mjs            (127.0.0.1:8199)
 * Puis ouvrir http://127.0.0.1:8199/login.html — l'extension doit enchaîner
 * login puis code de grille toute seule.
 *
 * Les requêtes sont logguées : le flux attendu est
 *   POST /cas/login   (testuser/testpass)
 *   GET  /otp.html?cell=...
 *   POST /otp/valide  (bon code) et enfin GET /mail.html
 */
import http from 'node:http';
import { URL } from 'node:url';

const PORT = 8199;
const HOST = '127.0.0.1';
const USER = 'testuser';
const PASS = 'testpass';

/** Grille fictive, même convention que les tests. */
function code(ligne, colonne) {
  return String((ligne + 1) * 10 + colonne).padStart(6, '0');
}

function lireCorps(req) {
  return new Promise((resoudre) => {
    let data = '';
    req.on('data', (d) => { data += d; });
    req.on('end', () => resoudre(data));
  });
}

function params(corps) {
  const p = new URLSearchParams(corps);
  return { username: p.get('username') || '', password: p.get('password') || '', code: p.get('code') || '', cellule: p.get('cellule') || '' };
}

const page = (titre, corps) => `<!DOCTYPE html>
<html lang="fr"><head><meta charset="utf-8"><title>${titre}</title>
<style>
  body { font: 15px/1.6 system-ui, sans-serif; max-width: 560px; margin: 40px auto; color: #0F172A; }
  .carte { border: 1px solid #CBD5E1; border-radius: 10px; padding: 20px 24px; }
  label { display: block; margin: 12px 0 4px; color: #475569; font-size: 13px; }
  input { padding: 8px; border: 1px solid #CBD5E1; border-radius: 6px; width: 240px; font: inherit; }
  button { margin-top: 16px; padding: 9px 18px; background: #1D4ED8; border: 0; color: #fff; border-radius: 6px; font: inherit; }
  .erreur { color: #B91C1C; }
  .consigne { background: #FEF3C7; border: 1px solid #FDE68A; border-radius: 8px; padding: 10px 14px; }
</style></head><body><h1>${titre}</h1><div class="carte">${corps}</div></body></html>`;

const serveur = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${HOST}:${PORT}`);
  const journal = `${req.method} ${url.pathname}${url.search}`;
  console.log(`[mock] ${journal}`);

  // --- 1. Login CAS -----------------------------------------------------
  if (url.pathname === '/cas/login' && req.method === 'POST') {
    const { username, password } = params(await lireCorps(req));
    console.log(`[mock]   login : user="${username}" pass=${password === '' ? '(vide)' : '(fourni)'}`);
    if (username === USER && password === PASS) {
      // Case demandée au hasard (comme l'université) ; `next` force une case.
      const cellule = url.searchParams.get('next') ||
        'ABCDEFGH'[Math.floor(Math.random() * 8)] + (1 + Math.floor(Math.random() * 8));
      res.writeHead(302, { Location: `/otp.html?cell=${cellule}` });
      res.end();
      return;
    }
    console.log('[mock]   -> identifiants refuses');
    res.writeHead(302, { Location: '/login.html?erreur=1' });
    res.end();
    return;
  }

  if (url.pathname === '/login.html') {
    const err = url.searchParams.get('erreur') === '1'
      ? '<p class="erreur">Identifiant ou mot de passe incorrect.</p>' : '';
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(page('Connexion CAS — Université de Caen Normandie', `
      <p>Authentification centrale (page de démonstration).</p>${err}
      <form action="/cas/login" method="post">
        <label for="username">Identifiant</label>
        <input id="username" name="username" type="text" autocomplete="off">
        <label for="password">Mot de passe</label>
        <input id="password" name="password" type="password">
        <button id="submitBtn" type="submit">Se connecter</button>
      </form>`));
    return;
  }

  // --- 2. Demande de code de grille --------------------------------------
  if (url.pathname === '/otp/valide' && req.method === 'POST') {
    const { code: saisi, cellule } = params(await lireCorps(req));
    const [lettre, colonne] = [cellule.charAt(0).toUpperCase().charCodeAt(0) - 65, parseInt(cellule.charAt(1), 10) || 0];
    const attendu = code(lettre, colonne);
    console.log(`[mock]   code pour ${cellule} : saisi="${saisi}" attendu="${attendu}" -> ${saisi === attendu ? 'OK' : 'REFUS'}`);
    if (saisi === attendu) {
      res.writeHead(302, { Location: '/mail.html' });
      res.end();
      return;
    }
    res.writeHead(302, { Location: `/otp.html?cell=${cellule}&erreur=1` });
    res.end();
    return;
  }

  if (url.pathname === '/otp.html') {
    const cellule = (url.searchParams.get('cell') || 'B2').toUpperCase().slice(0, 2);
    const lettre = cellule.charAt(0);
    const colonne = parseInt(cellule.charAt(1), 10);
    const nom = { 1: '1', 2: '2', 3: '3', 4: '4', 5: '5', 6: '6', 7: '7', 8: '8' }[colonne];
    const err = url.searchParams.get('erreur') === '1'
      ? '<p class="erreur">Code incorrect.</p>'
      : '<p>Pour valider cette connexion, il faut s’authentifier de façon renforcée.</p>';
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(page('Authentification renforcée — grille de codes', `
      ${err}
      <p class="consigne"><b>Grille de codes :</b> veuillez saisir le code
      correspondant au <b>croisement de la ligne ${lettre} et de la colonne ${nom}</b>
      de votre grille de codes.</p>
      <p class="consigne" hidden>Exemple : la case A1 — ne pas saisir cet exemple.</p>
      <form action="/otp/valide" method="post">
        <input type="hidden" name="cellule" value="${cellule}">
        <label for="code">Code de la grille</label>
        <input id="code" name="code" type="text" maxlength="6" inputmode="numeric">
        <button type="submit">Valider</button>
      </form>`));
    return;
  }

  // --- 3. Messagerie atteinte ---------------------------------------------
  if (url.pathname === '/mail.html') {
    console.log('[mock]   >>> BOITE MAIL ATTEINTE : chaîne login + grille complète <<<');
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(page('Zimbra — Boîte de réception', `
      <p>Bienvenue dans la messagerie (page de démonstration).
      L'assistance de connexion est <b>arrivée au bout</b> de la chaîne.</p>`));
    return;
  }

  if (url.pathname === '/') {
    res.writeHead(302, { Location: '/login.html' });
    res.end();
    return;
  }

  res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
  res.end('Page mock inconnue : ' + url.pathname);
});

serveur.listen(PORT, HOST, () => {
  console.log(`[mock] serveur de démonstration sur http://${HOST}:${PORT}/login.html`);
  console.log(`[mock] identifiants : ${USER} / ${PASS} — grille fictive code(R,C)=pad6(R*10+C)`);
});
