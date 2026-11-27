package com.thibo.webmailunicaen

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * Tests du parseur de grille. Les codes utilises sont FICTIFS.
 */
class GridParserTest {

    /** Genere 8 codes de 6 chiffres à partir d'un numero (ex. 7 -> "000007"). */
    private fun codes(row: Int): List<String> = (1..8).map { c -> String.format("%06d", row * 10 + c) }

    private fun fullGridText(): String = ('A'..'H').mapIndexed { i, l ->
        "$l " + codes(i + 1).joinToString(" ")
    }.joinToString("\n")

    @Test
    fun parseGrilleComplete() {
        val res = GridParser.parse(fullGridText())
        assertEquals(64, res.grid.size)
        assertEquals(8, res.rows)
        assertTrue(res.problems.isEmpty())
        assertEquals("000011", res.grid["A1"])
        assertEquals("000018", res.grid["A8"]) // zeros initiaux conserves
    }

    @Test
    fun parseIgnoreEnTetes() {
        val text = """
            Grille de codes
            1/1 11/07/2026
            1    2    3    4    5    6    7    8
        """.trimIndent() + "\n" + fullGridText()

        val res = GridParser.parse(text)
        assertEquals(64, res.grid.size)
        assertTrue(res.problems.isEmpty())
    }

    @Test
    fun parseCellulesIsolees() {
        val res = GridParser.parse("A1 111111\nA2: 222222\nB3=333333\nb4 444444")
        assertEquals(4, res.grid.size)
        assertEquals("111111", res.grid["A1"])
        assertEquals("222222", res.grid["A2"])
        assertEquals("333333", res.grid["B3"])
        assertEquals("444444", res.grid["B4"])
    }

    @Test
    fun parseLigneIncompleteSignalee() {
        val res = GridParser.parse("A 111111 222222 333333")
        assertTrue(res.grid.isEmpty())
        assertTrue(res.problems.isNotEmpty())
    }

    @Test
    fun parseTexteSansGrille() {
        val res = GridParser.parse("Bonjour, ceci n'est pas une grille.")
        assertTrue(res.grid.isEmpty())
        assertTrue(res.problems.any { it.contains("Aucun code") })
    }

    @Test
    fun normalizeJetonsUnParLigne() {
        // Sortie type extracteur PDF : un jeton par ligne, lettres et codes separes.
        val raw = StringBuilder("Grille de codes\n\n1/1\n\n")
        ('A'..'H').forEachIndexed { i, l ->
            raw.append(l).append('\n')
            codes(i + 1).forEach { raw.append(it).append('\n') }
        }
        val normalized = GridParser.normalizeExtracted(raw.toString())
        val res = GridParser.parse(normalized)
        assertEquals(64, res.grid.size)
        assertEquals("000011", res.grid["A1"])
        assertEquals("000088", res.grid["H8"])
        assertTrue(res.problems.isEmpty())
    }

    @Test
    fun normalizeLigneDejaEnFormee() {
        // Extraction avec mise en page conservee ("A   000011   000012 ...").
        val raw = "      A   " + codes(1).joinToString("   ") + "\n"
        val res = GridParser.parse(GridParser.normalizeExtracted(raw))
        assertEquals(8, res.grid.size)
        assertEquals("000011", res.grid["A1"])
        assertEquals("000018", res.grid["A8"])
    }

    @Test
    fun normalizeCelluleIsoleeParJetons() {
        val res = GridParser.parse(GridParser.normalizeExtracted("A1\n\n000111\n"))
        assertEquals(1, res.grid.size)
        assertEquals("000111", res.grid["A1"])
    }

    @Test
    fun parseNeConfondPasLettresDansLesMots() {
        // "bonjour" : le "b" n'est pas suivi d'un espace, donc pas une ligne
        // de grille ; aucune cellule ne doit etre extraite.
        val res = GridParser.parse("bonjour 123456 234567 345678 456789 567890 678901 789012 890123")
        assertTrue(res.grid.isEmpty())
    }
}
