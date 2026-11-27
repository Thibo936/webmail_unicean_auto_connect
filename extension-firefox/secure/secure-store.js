/**
 * Portage du SecureStore.kt (Android Keystore + AES-GCM) pour l'extension :
 * WebCrypto PBKDF2 + AES-GCM.
 *
 * Modèle :
 *  - au repos, storage.local ne contient QUE du chiffré :
 *      "coffre"  = { v, iterations, salt, verifier, wrappedKey }   (code PIN -> KEK)
 *      "donnees" = { iv, ct }  chiffrement AES-GCM des données (clé "cleDonnees")
 *  - le code PIN (4 chiffres) n'est JAMAIS écrit sur disque ;
 *  - une fois déverrouillé, la clé de données vit dans storage.session
 *    (mémoire vive du navigateur, vidée à la fermeture) — l'équivalent du
 *    Keystore de l'application Android : tant que le navigateur n'est pas
 *    redémarré, l'assistance fonctionne sans re-saisie.
 *  - l'entropie d'un PIN à 4 chiffres étant faible, la dérivation coûte
 *    cher (600 000 itérations PBKDF2), chaque code PIN erroné entraîne une
 *    attente de 3 s (DELAI_ERREUR_MS) avant la réponse, et les échecs
 *    répétés déclenchent un blocage progressif (anti-essais) stocké à côté
 *    du coffre.
 *
 * Module sans dépendance : constructeur
 * `creerSecureStore(zoneLocale, zoneSession, options)` pour pouvoir tester
 * sous Node avec un stockage factice.
 */
(function (global) {
  'use strict';

  const VERSION = 2;
  const ITERATIONS = 600000; // OWASP 2023 ×2 : compensation de la faible entropie du PIN
  const MARQUE_VERIF = 'webmail-unicaen-coffre-verifie-v' + VERSION;

  /** Attente minimale après un code PIN erroné (ralentit les essais en ligne). */
  const DELAI_ERREUR_MS = 3000;

  const PIN_RE = /^\d{4}$/;

  /** Un code PIN valide : exactement 4 chiffres. */
  function pinValide(pin) {
    return PIN_RE.test(String(pin || ''));
  }

  /**
   * Durée de blocage après `echecs` tentatives ratées (politique pure,
   * testée sous Node) : 30 s à partir de 3 échecs, doublement toutes les
   * 3 nouvelles tentatives, plafond 15 minutes.
   */
  function dureeBlocageMs(echecs) {
    if (!Number.isFinite(echecs) || echecs < 3) return 0;
    return Math.min(900000, 30000 * Math.pow(2, Math.floor((echecs - 3) / 3)));
  }

  // --- codage base64 -----------------------------------------------------
  function versB64(bytes) {
    let s = '';
    const arr = new Uint8Array(bytes);
    for (let i = 0; i < arr.length; i++) s += String.fromCharCode(arr[i]);
    return btoa(s);
  }
  function depuisB64(s) {
    const raw = atob(String(s));
    const out = new Uint8Array(raw.length);
    for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
    return out;
  }

  function aleatoire(nb) {
    const t = new Uint8Array(nb);
    crypto.getRandomValues(t);
    return t;
  }

  function attendre(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  const enc = new TextEncoder();
  const dec = new TextDecoder();

  async function cleGcm(brut, usages) {
    return crypto.subtle.importKey('raw', brut, 'AES-GCM', usages.includes('exportKey'), usages);
  }

  async function chiffrer(cle, texte) {
    const iv = aleatoire(12);
    const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, cle, enc.encode(texte));
    return { iv: versB64(iv), ct: versB64(ct) };
  }

  async function dechiffrer(cle, bloc) {
    const octets = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: depuisB64(bloc.iv) },
      cle,
      depuisB64(bloc.ct)
    );
    return dec.decode(octets);
  }

  async function deriveKek(secret, salt, iterations) {
    const base = await crypto.subtle.importKey('raw', enc.encode(secret), 'PBKDF2', false, ['deriveKey']);
    return crypto.subtle.deriveKey(
      { name: 'PBKDF2', salt, iterations, hash: 'SHA-256' },
      base,
      { name: 'AES-GCM', length: 256 },
      false,
      ['encrypt', 'decrypt']
    );
  }

  /**
   * Fabrique l'objet sécurisé.
   * @param zoneLocale   get/set/remove (storage.local côté extension)
   * @param zoneSession  get/set/remove (storage.session côté extension)
   * @param options      { delaiErreurMs } : attente après un PIN erroné,
   *                     3000 ms par défaut (surchargeable pour les tests)
   */
  function creerSecureStore(zoneLocale, zoneSession, options) {
    const delaiErreurMs = options && Number.isFinite(options.delaiErreurMs)
      ? options.delaiErreurMs
      : DELAI_ERREUR_MS;
    const K = {
      coffre: 'coffre',
      donnees: 'donnees',
      antiBruteforce: 'antiBruteforce',
      cleSession: 'cleDonnees',
      cacheSession: 'donneesSabot'
    };

    async function getCleDonnees() {
      const b64 = await zoneSession.get(K.cleSession);
      if (!b64) return null;
      try {
        return await cleGcm(depuisB64(b64), ['encrypt', 'decrypt']);
      } catch (e) {
        return null;
      }
    }

    async function coffreInitialise() {
      return (await zoneLocale.get(K.coffre)) != null;
    }

    /** Coffre créé par une version antérieure (phrase maître, v1). */
    async function coffreHerite() {
      const coffre = await zoneLocale.get(K.coffre);
      return coffre != null && coffre.v !== VERSION;
    }

    async function estVerrouille() {
      return (await zoneSession.get(K.cleSession)) == null;
    }

    /** Crée le coffre avec un code PIN à 4 chiffres. Échoue s'il existe déjà. */
    async function initialiser(pin) {
      if (await coffreInitialise()) throw new Error('coffre deja initialise');
      if (!pinValide(pin)) throw new Error('pin invalide : 4 chiffres attendus');
      const salt = aleatoire(16);
      const kek = await deriveKek(pin, salt, ITERATIONS);
      let brutCle = aleatoire(32);
      const verifier = await chiffrer(kek, MARQUE_VERIF);
      const enveloppe = await chiffrer(kek, versB64(brutCle));
      await zoneLocale.set(K.coffre, { v: VERSION, iterations: ITERATIONS, salt: versB64(salt), verifier, enveloppe });
      await zoneSession.set(K.cleSession, versB64(brutCle));
      brutCle.fill(0);
    }

    // --- anti-essais ---------------------------------------------------

    async function lireAntiBruteforce() {
      const ab = await zoneLocale.get(K.antiBruteforce);
      return ab || { echecs: 0, blocageJusque: 0 };
    }

    /** Millisecondes de blocage restantes (0 si aucune). */
    async function blocageRestanteMs() {
      const ab = await lireAntiBruteforce();
      return Math.max(0, ab.blocageJusque - Date.now());
    }

    async function enregistrerEchec() {
      const ab = await lireAntiBruteforce();
      ab.echecs = (ab.echecs || 0) + 1;
      const duree = dureeBlocageMs(ab.echecs);
      if (duree > 0) ab.blocageJusque = Date.now() + duree;
      await zoneLocale.set(K.antiBruteforce, ab);
    }

    /**
     * Déverrouille pour la session en cours avec le code PIN.
     * Retourne true si le PIN est bon ; false sinon (y compris pendant
     * un blocage anti-essais — voir blocageRestanteMs). Toute tentative
     * erronée est précédée d'une attente de `delaiErreurMs` (3 s par
     * défaut) pour ralentir les essais en ligne.
     */
    async function deverrouiller(pin) {
      const coffre = await zoneLocale.get(K.coffre);
      if (!coffre) throw new Error('coffre non initialise');
      if (coffre.v !== VERSION) throw new Error('coffre herite : effacez-le puis recreez-le avec un code PIN');
      if ((await blocageRestanteMs()) > 0) return false;
      if (!pinValide(pin)) { await attendre(delaiErreurMs); return false; }
      const kek = await deriveKek(pin, depuisB64(coffre.salt), coffre.iterations || ITERATIONS);
      let ok = false;
      try {
        ok = (await dechiffrer(kek, coffre.verifier)) === MARQUE_VERIF;
      } catch (e) {
        ok = false;
      }
      if (!ok) {
        await enregistrerEchec();
        await attendre(delaiErreurMs);
        return false;
      }
      let brutCle;
      try {
        brutCle = depuisB64(await dechiffrer(kek, coffre.enveloppe));
      } catch (e) {
        await enregistrerEchec();
        await attendre(delaiErreurMs);
        return false;
      }
      await zoneSession.set(K.cleSession, versB64(brutCle));
      brutCle.fill(0);
      await zoneSession.remove(K.cacheSession);
      await zoneLocale.remove(K.antiBruteforce);
      return true;
    }

    async function verrouiller() {
      await zoneSession.remove(K.cleSession);
      await zoneSession.remove(K.cacheSession);
    }

    /**
     * Lit les données déchiffrées { username, password, grid }, ou null si
     * verrouillé / inexistant.
     */
    async function lireDonnees() {
      // Cache de session (évite de rechiffrer/déchiffrer à chaque page).
      const cache = await zoneSession.get(K.cacheSession);
      if (cache) return cache;
      const cle = await getCleDonnees();
      if (!cle) return null;
      const bloc = await zoneLocale.get(K.donnees);
      if (!bloc) return null;
      let obj;
      try {
        obj = JSON.parse(await dechiffrer(cle, bloc));
      } catch (e) {
        return null;
      }
      await zoneSession.set(K.cacheSession, obj);
      return obj;
    }

    /** Enregistre les données (doit être déverrouillé). */
    async function enregistrerDonnees(donnees) {
      const cle = await getCleDonnees();
      if (!cle) throw new Error('verrouille');
      await zoneLocale.set(K.donnees, await chiffrer(cle, JSON.stringify(donnees)));
      await zoneSession.set(K.cacheSession, donnees);
    }

    /** Change le code PIN du coffre (il faut être déverrouillé). */
    async function changerPin(nouveau) {
      const brut = await zoneSession.get(K.cleSession);
      if (!brut) throw new Error('verrouille');
      if (!pinValide(nouveau)) throw new Error('pin invalide : 4 chiffres attendus');
      const salt = aleatoire(16);
      const kek = await deriveKek(nouveau, salt, ITERATIONS);
      const verifier = await chiffrer(kek, MARQUE_VERIF);
      const enveloppe = await chiffrer(kek, brut);
      await zoneLocale.set(K.coffre, { v: VERSION, iterations: ITERATIONS, salt: versB64(salt), verifier, enveloppe });
    }

    /** Efface coffre, données (chiffrées) et compteur anti-essais. */
    async function effacerTout() {
      await zoneLocale.remove(K.coffre);
      await zoneLocale.remove(K.donnees);
      await zoneLocale.remove(K.antiBruteforce);
      await zoneSession.remove(K.cleSession);
      await zoneSession.remove(K.cacheSession);
    }

    return {
      coffreInitialise,
      coffreHerite,
      estVerrouille,
      initialiser,
      deverrouiller,
      verrouiller,
      blocageRestanteMs,
      lireDonnees,
      enregistrerDonnees,
      changerPin,
      effacerTout
    };
  }

  global.WebmailSecureStore = { creerSecureStore, pinValide, dureeBlocageMs, DELAI_ERREUR_MS };
})(typeof globalThis !== 'undefined' ? globalThis : this);
