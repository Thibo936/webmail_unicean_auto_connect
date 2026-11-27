# Webmail Unicaen

Petite application Android qui ouvre le webmail de l'université de Caen Normandie
(`https://webmail.unicaen.fr/`) et **remplit toute seule** :

1. l'identifiant et le mot de passe sur la page CAS (`cas.unicaen.fr`) ;
2. le code à 6 chiffres de la **grille de codes** quand l'université le demande
   (« … au croisement de la ligne B et de la colonne 2 … »).

Tout reste dans l'app : la messagerie s'affiche dans une WebView intégrée.

## Installation

```bash
adb install app/build/outputs/apk/release/app-release.apk
```

Ou copiez le `.apk` sur le téléphone et ouvrez-le (Android demandera d'autoriser
les « sources inconnues » pour l'application qui l'ouvre).

L'APK release est signé avec la clé `~/.android/webmail-unicaen.jks`.
Le chemin et les mots de passe de cette clé ne sont **pas dans le projet** :
ils vivent dans `~/.gradle/gradle.properties` (clés `webmailKeystoreFile`,
`webmailKeystoreStorePassword`, `webmailKeystoreAlias`,
`webmailKeystoreKeyPassword`). Sans eux, l'APK release sort simplement non
signé. Gardez le keystore et ce fichier : ils permettent de publier des mises
à jour sans désinstaller l'app.

## Utilisation

1. Au premier lancement, allez dans **⋮ → Réglages** :
   - saisissez votre **identifiant** et votre **mot de passe** ;
   - importez votre **grille de codes** (8×8, lignes A–H, colonnes 1–8) :
     le bouton « Importer le PDF de la grille » sélectionne le PDF officiel
     dans vos fichiers et remplit les 64 cases tout seul ; « Coller une
     grille » accepte aussi le texte copié depuis un mail ou un tableur ;
   - option « Vue large (bureau) » si le rendu mobile vous gêne.
2. Revenez à l'écran principal : la connexion démarre toute seule.
3. Quand l'université demande un code de grille, l'app affiche
   `Code demandé : case B2 → 709722` et le saisit à votre place.
   Si la case demandée n'a pas pu être lue dans la page, une fenêtre avec la
   grille s'ouvre : touchez la case demandée.

Menu **⋮** :

| Action | Effet |
|---|---|
| Réglages | identifiants, grille, options |
| Recharger | relance la connexion |
| Voir la grille | affiche les 64 codes |
| Se déconnecter | efface la session CAS **et** les identifiants enregistrés |

## Sécurité

* Identifiant, mot de passe et grille sont stockés **chiffrés** sur le téléphone
  (Android Keystore + AES-GCM, `EncryptedSharedPreferences`).
* **Aucune grille n'est embarquée dans l'APK** : la grille n'existe que dans
  le stockage chiffré du téléphone, après import du PDF ou collage du texte.
* Aucune donnée n'est envoyée ailleurs qu'à `cas.unicaen.fr` /
  `webmail.unicaen.fr`.
* Si vous installez l'app sur un téléphone partagé, utilisez « Se déconnecter ».

## Recompiler

Le SDK Android a été installé dans `~/Android/Sdk` et Gradle dans `~/opt/gradle-8.7`.

```bash
cd android-webmail
export ANDROID_HOME=$HOME/Android/Sdk
./gradlew assembleRelease   # APK signé (si ~/.gradle/gradle.properties est renseigné)
./gradlew assembleDebug     # APK de debug
./gradlew testDebugUnitTest # tests du parseur de grille
```

Avec le wrapper fourni (`./gradlew assembleRelease`), ou en ouvrant le dossier
dans Android Studio. Le build release est minifié et obfusqué (R8) ; les règles
de conservation sont dans `app/proguard-rules.pro`.

### Variante de test « mock »

`./gradlew assembleMock` produit une variante qui pointe vers un faux serveur
local (`http://10.0.2.2:8099/login.html`) et utilise des identifiants de
démonstration. Elle sert à vérifier l'auto-remplissage hors ligne, sans toucher
au vrai site.

## Arborescence

```
app/src/main/java/com/thibo/webmailunicaen/
├── MainActivity.kt      WebView, machine à états, injection JS
├── SettingsActivity.kt  identifiants, éditeur de grille 8×8, import PDF et texte
├── GridParser.kt        parseur et normalisation de grille (pur JVM, testé)
├── GridStore.kt         modèle de grille (stockage chiffré uniquement)
├── PdfGrid.kt           extraction de texte PDF (pdfbox-android)
├── SecureStore.kt       stockage chiffré (Keystore)
└── Js.kt                scripts injectés dans la WebView
app/src/test/            tests unitaires du parseur
```
