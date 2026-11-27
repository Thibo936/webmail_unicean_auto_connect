# Webmail Unicaen — extension Chrome

Jumelle Chrome de l'extension Firefox : remplit toute seule

1. l'identifiant et le mot de passe sur la page CAS (`cas.unicaen.fr`) ;
2. le code à 6 chiffres de la **grille de codes** 8×8 quand l'université
   le demande (« … au croisement de la ligne B et de la colonne 2 … »).

La messagerie s'affiche dans l'onglet normal du navigateur — l'extension
n'embarque ni iframe ni réseau propre.

## Installation (Chrome)

```text
chrome://extensions  →  activer « Mode développeur » (en haut à droite)
→  « Charger l'extension non empaquetée »  →  choisir le dossier
extension-chrome/
```

Pour un usage quotidien sans dossier, « Empaqueter l'extension » produit un
`.crx` installable localement (l'extension n'est pas publiée sur le Web
Store : usage strictement personnel).

## Utilisation

1. Cliquez sur l'icône de l'extension (popup) : choisissez un **code PIN à
   4 chiffres** — il crée le coffre chiffré. C'est la seule chose à retenir.
2. **Réglages** (bouton du popup) : renseignez identifiant et mot de passe,
   puis importez la grille — collage du texte ou import direct du **PDF**
   officiel (pdf.js empaqueté, aucune requête distante).
3. Ouvrez le webmail : le login CAS, puis le code de grille, sont saisis
   automatiquement. Une bannière discrète en bas de page raconte chaque étape.

L'icône porte un badge quand une action de votre part est attendue :

| Badge | Signification |
|---|---|
| `!`  | coffre verrouillé : saisissez le code PIN dans le popup |
| `R`  | extension non configurée (identifiants / grille manquants) |
| `G`  | saisie manuelle nécessaire (case non lue, trop d'essais…) |
| `!!` | identifiants ou code refusés — relancez via « Recharger » |

## Sécurité

* Identifiant, mot de passe et grille sont **toujours chiffrés au repos**
  (PBKDF2-SHA256, 600 000 itérations + AES-GCM via WebCrypto). Le stockage
  `storage.local` ne contient que du chiffré.
* Le code PIN n'est jamais écrit sur disque. une fois le coffre déverrouillé,
  la clé de données vit dans `storage.session` (mémoire vive) : elle
  disparaît à la fermeture du navigateur, il faut ressaisir le PIN.
* Un PIN à 4 chiffres a une entropie faible : c'est un compromis **assumé
  de confort** (usage strictement personnel, machine de confiance). Trois
  limites en atténuent les risques : une dérivation coûteuse (600 000
  itérations, ×2 la recommandation OWASP), une **attente de 3 s après chaque
  code PIN erroné**, et un **blocage progressif** après
  3 échecs (30 s, puis 60 s, 120 s… plafond 15 min, remis à zéro par un
  déverrouillage réussi). Un accès physique au disque contourne le blocage :
  ne partagez pas la machine, ou gardez un coffre effacé.
* **Aucune grille n'est embarquée** : identiques à l'app Android, les codes
  ne vivent que dans le coffre, après import. Les tests utilisent des codes
  fictifs.
* Aucune donnée n'est envoyée ailleurs qu'à `*.unicaen.fr` ; aucune
  télémétrie, aucun log sensible (seuls le type de page et le host sont
  affichés dans la console du service worker).

## Différences avec la version Firefox

Le code métier (`secure/`, `background/`, `content/`, `popup/`, `options/`,
`lib/`, `tests/`, `mock/`) est **identique fichier pour fichier** ; seuls
diffèrent :

| Élément | Firefox | Chrome |
|---|---|---|
| Arrière-plan | `background.scripts` (liste) | `service_worker` unique : `background/background-chrome.js` charge les autres via `importScripts` |
| API navigateur | globale `browser` | `lib/api-shim.js` alias `browser` → `chrome` (chargé en premier partout) |
| Icônes | SVG (`icons/icon-96.svg`) | PNG uniquement (Chrome ne charge pas les SVG) : `icon-48.png`, `icon-128.png` |
| Manifeste | `browser_specific_settings.gecko` | absent, `minimum_chrome_version: 102` |

**Conséquence** : toute correction dans un fichier partagé doit être
reportée dans l'autre dossier (pas de dépôt git ici, pas de fichier
synchronisé automatiquement).

## Tests

Unitaires (parseur de grille, décisions anti-boucle, coffre chiffré) —
sans dépendance, uniquement Node :

```bash
cd extension-chrome
for f in tests/*.test.js; do node --test "$f"; done
```

## Vérification « mock »

Ne jamais tester l'auto-remplissage contre le vrai site. Le serveur local
réplique le flux login → code de grille → webmail avec des identifiants de
démonstration (testuser / testpass) et la grille fictive
`code(ligne R, colonne C) = pad6(R*10+C)` :

```bash
node mock/server.mjs     # http://127.0.0.1:8199/login.html
```

Ouvrez `http://127.0.0.1:8199/login.html` : l'extension initialise un coffre
de démonstration toute seule (PIN `1234`), enchaîne login, lit la case
demandée (tirée au hasard à chaque connexion), saisit le code et atteint
la fausse messagerie.

## Arborescence

```
extension-chrome/
├── manifest.json         MV3, service worker
├── content/content.js    probe de page + remplissage + validation (port de Js.kt)
├── background/
│   ├── background-chrome.js  point d'entrée du service worker (importScripts)
│   ├── background.js     coffre + réception des probes + badges
│   └── decisions.js      machine à états anti-boucle (module pur, testé)
├── secure/secure-store.js  WebCrypto PBKDF2 + AES-GCM (port de SecureStore.kt)
├── lib/grid-parser.js    parseur de grille (port de GridParser.kt, testé)
├── lib/api-shim.js       pont `browser`/`chrome`
├── options/              réglages : coffre, identifiants, import grille (texte / PDF)
├── popup/                état du coffre, déverrouillage, mini-grille
├── icons/                PNG (Chrome ne charge pas les SVG)
├── mock/server.mjs       serveur de vérification local (127.0.0.1:8199)
├── vendor/               pdf.js empaqueté (aucun CDN, aucune requête distante)
└── tests/                tests Node sans dépendance
```
