package com.thibo.webmailunicaen

import android.content.Context
import android.content.SharedPreferences
import androidx.security.crypto.EncryptedSharedPreferences
import androidx.security.crypto.MasterKeys

/**
 * Stockage local chiffre (Android Keystore + AES-GCM).
 * Si le keystore est indisponible (ROM changee, sauvegarde restauree...), on ne
 * degrade JAMAIS vers un stockage en clair : les secrets ne restent qu'en
 * memoire vive pour la session en cours et devront etre ressaisis.
 */
class SecureStore(context: Context) {

    private val prefs: SharedPreferences? = try {
        val masterKey = MasterKeys.getOrCreate(MasterKeys.AES256_GCM_SPEC)
        EncryptedSharedPreferences.create(
            "webmail_unicaen_secure",
            masterKey,
            context,
            EncryptedSharedPreferences.PrefKeyEncryptionScheme.AES256_SIV,
            EncryptedSharedPreferences.PrefValueEncryptionScheme.AES256_GCM
        )
    } catch (t: Throwable) {
        null
    }

    /** Secours en memoire vive uniquement : jamais ecrit sur disque en clair. */
    private val memoire = HashMap<String, Any?>()

    /** Vrai si le stockage chiffre est indisponible : rien ne persiste alors. */
    val chiffrementIndisponible: Boolean get() = prefs == null

    var username: String
        get() = getString(KEY_USERNAME)
        set(value) = putString(KEY_USERNAME, value)

    var password: String
        get() = getString(KEY_PASSWORD)
        set(value) = putString(KEY_PASSWORD, value)

    var gridJson: String
        get() = getString(KEY_GRID)
        set(value) = putString(KEY_GRID, value)

    var desktopMode: Boolean
        get() = getBoolean(KEY_DESKTOP, false)
        set(value) = putBoolean(KEY_DESKTOP, value)

    fun hasCredentials(): Boolean = username.isNotBlank() && password.isNotBlank()

    fun clearAll() {
        prefs?.edit()?.clear()?.apply()
        memoire.clear()
    }

    private fun getString(key: String): String =
        prefs?.getString(key, null) ?: (memoire[key] as? String) ?: ""

    private fun putString(key: String, value: String) {
        val p = prefs
        if (p != null) p.edit().putString(key, value).apply() else memoire[key] = value
    }

    private fun getBoolean(key: String, def: Boolean): Boolean =
        prefs?.getBoolean(key, def) ?: (memoire[key] as? Boolean) ?: def

    private fun putBoolean(key: String, value: Boolean) {
        val p = prefs
        if (p != null) p.edit().putBoolean(key, value).apply() else memoire[key] = value
    }

    companion object {
        private const val KEY_USERNAME = "username"
        private const val KEY_PASSWORD = "password"
        private const val KEY_GRID = "grid_json"
        private const val KEY_DESKTOP = "desktop_mode"
    }
}
