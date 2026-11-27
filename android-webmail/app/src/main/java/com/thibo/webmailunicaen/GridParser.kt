package com.thibo.webmailunicaen

/**
 * Analyse un bloc texte et en extrait les 64 codes de la grille 8x8.
 * Object pur, sans dependance Android, pour rester testable en JVM.
 */
object GridParser {

    val letters: List<Char> = ('A'..'H').toList()
    const val columns = 8

    fun cells(): List<String> = letters.flatMap { l -> (1..columns).map { c -> "${l}$c" } }

    /**
     * Analyse un bloc texte et en extrait les 64 codes.
     * Formats acceptes :
     *   "A 000001 000002 000003 ..."     (ligne de la grille, codes fictifs)
     *   "A1 000001" / "A1:000001"        (cellule isolee)
     * Les en-tetes ("Grille de codes", "1/1 11/07/2026", "1 2 3 ... 8") sont ignores.
     */
    fun parse(text: String): ParseResult {
        val result = mutableMapOf<String, String>()
        val problems = mutableListOf<String>()
        var rowsSeen = 0

        for (rawLine in text.split('\n', '\r')) {
            val line = rawLine.trim()
            if (line.isEmpty()) continue
            if (line.startsWith("#")) continue

            // Lignes du type "A 000001 000002 ..." (au moins 2 codes)
            val rowMatch = Regex("^([A-Ha-h])\\s+(.*)$").find(line)
            if (rowMatch != null) {
                val letter = rowMatch.groupValues[1].uppercase()
                val codes = Regex("\\b\\d{6}\\b").findAll(rowMatch.groupValues[2]).map { it.value }.toList()
                if (codes.size >= 2) {
                    if (codes.size >= columns) {
                        rowsSeen++
                        for (i in 0 until columns) result["$letter${i + 1}"] = codes[i]
                    } else {
                        problems.add("Ligne $letter : ${codes.size} code(s) au lieu de 8, ignoree")
                    }
                }
                continue
            }

            // Cellules isolees : "A1 000001", "A1: 000001", "A1=000001"
            var m = Regex("\\b([A-Ha-h])\\s?([1-8])\\b\\s*[:=\\-]?\\s*(\\d{6})\\b").find(line)
            while (m != null) {
                result[m.groupValues[1].uppercase() + m.groupValues[2]] = m.groupValues[3]
                m = Regex("\\b([A-Ha-h])\\s?([1-8])\\b\\s*[:=\\-]?\\s*(\\d{6})\\b").find(line, m.range.last + 1)
            }
        }

        if (result.isEmpty()) problems.add("Aucun code reconnu dans le texte colle")

        val missing = cells().filter { !result.containsKey(it) }
        if (missing.isNotEmpty()) {
            problems.add("${missing.size} case(s) manquante(s) : ${missing.take(8).joinToString(", ")}" +
                (if (missing.size > 8) "…" else ""))
        }

        return ParseResult(result, problems, rowsSeen)
    }

    /**
     * Normalise un texte extrait d'un PDF : les extracteurs renvoient souvent
     * un jeton par ligne ("A" / "000001" / "000002" ...) ou une mise en page
     * decalee. Reconstruit des lignes "A 000001 ..." (et "A1 000001") que
     * parse() sait lire.
     */
    fun normalizeExtracted(text: String): String {
        val tokens = text.split(Regex("\\s+")).filter { it.isNotEmpty() }
        val out = StringBuilder()
        var i = 0
        while (i < tokens.size) {
            val t = tokens[i]

            // Ligne de grille : lettre seule suivie de ses codes
            if (t.length == 1 && t[0] in 'A'..'H') {
                val codes = mutableListOf<String>()
                var j = i + 1
                while (j < tokens.size && codes.size < columns) {
                    if (Regex("^\\d{6}$").matches(tokens[j])) { codes.add(tokens[j]); j++ } else break
                }
                if (codes.size >= 2) {
                    out.append(t[0]).append(' ').append(codes.joinToString(" ")).append('\n')
                    i = j
                    continue
                }
            }

            // Cellule isolee : "A1" suivie de son code
            if (Regex("^[A-H][1-8]$").matches(t) && i + 1 < tokens.size && Regex("^\\d{6}$").matches(tokens[i + 1])) {
                out.append(t).append(' ').append(tokens[i + 1]).append('\n')
                i += 2
                continue
            }

            i++
        }
        return out.toString()
    }

    data class ParseResult(
        val grid: Map<String, String>,
        val problems: List<String>,
        val rows: Int
    )
}
