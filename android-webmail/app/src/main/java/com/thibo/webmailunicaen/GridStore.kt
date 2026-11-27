package com.thibo.webmailunicaen

/**
 * Grille de codes 8x8 : lignes A..H, colonnes 1..8.
 * Chaque case contient un code de 6 chiffres (conserve comme chaine pour
 * preserver les zeros initiaux, ex. "047900").
 * La grille vit uniquement dans le stockage chiffre ([SecureStore]) : aucune
 * grille n'est embarquee dans l'APK, elle est importee par l'utilisateur
 * (PDF, texte colle) au premier lancement.
 */
class GridStore(private val store: SecureStore) {

    val letters: List<Char> get() = GridParser.letters
    val columns: Int get() = GridParser.columns

    fun cells(): List<String> = GridParser.cells()

    /** Grille courante (stockee), vide tant qu'aucun import n'a ete fait. */
    fun load(): Map<String, String> {
        val stored = store.gridJson
        if (stored.isNotBlank()) {
            decode(stored)?.let { return it }
        }
        return emptyMap()
    }

    fun save(grid: Map<String, String>) {
        store.gridJson = encode(grid)
    }

    fun code(grid: Map<String, String>, cell: String): String? = grid[cell.uppercase()]

    fun parse(text: String): GridParser.ParseResult = GridParser.parse(text)

    /** Grille a partir d'un texte extrait de PDF (jetons disperses ou non). */
    fun parsePdfText(text: String): GridParser.ParseResult =
        GridParser.parse(GridParser.normalizeExtracted(text))

    // ------------------------------------------------------------------

    private fun encode(grid: Map<String, String>): String {
        val obj = org.json.JSONObject()
        cells().forEach { c -> grid[c]?.let { obj.put(c, it) } }
        return obj.toString()
    }

    private fun decode(json: String): Map<String, String>? {
        return try {
            val obj = org.json.JSONObject(json)
            val map = mutableMapOf<String, String>()
            cells().forEach { c -> if (obj.has(c)) map[c] = obj.getString(c) }
            if (map.isEmpty()) null else map
        } catch (t: Throwable) {
            null
        }
    }
}
