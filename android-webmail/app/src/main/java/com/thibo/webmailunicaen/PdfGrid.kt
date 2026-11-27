package com.thibo.webmailunicaen

import android.content.Context
import com.tom_roush.pdfbox.android.PDFBoxResourceLoader
import com.tom_roush.pdfbox.pdmodel.PDDocument
import com.tom_roush.pdfbox.text.PDFTextStripper
import java.io.File

/**
 * Extraction du texte d'un PDF via pdfbox-android.
 * Aucune API Android native n'extrait du texte PDF (PdfRenderer ne fait
 * que du rendu image, qui exigerait de l'OCR).
 */
object PdfGrid {

    @Volatile
    private var initialized = false

    /** A appeler une fois avant la premiere extraction (chargement des polices). */
    fun init(context: Context) {
        if (!initialized) {
            synchronized(this) {
                if (!initialized) {
                    PDFBoxResourceLoader.init(context.applicationContext)
                    initialized = true
                }
            }
        }
    }

    /** Texte brut du PDF, ou null si le fichier est illisible. */
    fun extractText(file: File): String? {
        return try {
            PDDocument.load(file).use { doc ->
                PDFTextStripper().getText(doc)
            }
        } catch (t: Throwable) {
            null
        }
    }
}
