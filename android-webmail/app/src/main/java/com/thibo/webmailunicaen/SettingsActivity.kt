package com.thibo.webmailunicaen

import android.net.Uri
import android.os.Bundle
import android.text.Editable
import android.text.TextWatcher
import android.view.Gravity
import android.widget.Button
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TableLayout
import android.widget.TableRow
import android.widget.TextView
import android.widget.Toast
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.appcompat.widget.SwitchCompat
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import com.google.android.material.dialog.MaterialAlertDialogBuilder
import java.io.File

class SettingsActivity : AppCompatActivity() {

    private lateinit var store: SecureStore
    private lateinit var gridStore: GridStore

    private lateinit var inputUsername: EditText
    private lateinit var inputPassword: EditText
    private lateinit var switchDesktop: SwitchCompat
    private lateinit var gridTable: TableLayout

    private val gridCells = mutableMapOf<String, EditText>()
    private var grid: MutableMap<String, String> = mutableMapOf()

    /** Selection d'un PDF de grille ; l'URI reste valable le temps du traitement. */
    private val pickPdf = registerForActivityResult(ActivityResultContracts.OpenDocument()) { uri ->
        if (uri != null) importPdfGrid(uri)
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(R.layout.activity_settings)

        // Meme compensation edge-to-edge que MainActivity (Android 15).
        val root = findViewById<ScrollView>(R.id.root)
        ViewCompat.setOnApplyWindowInsetsListener(root) { v, insets ->
            val bars = insets.getInsets(WindowInsetsCompat.Type.systemBars())
            v.setPadding(bars.left, bars.top, bars.right, bars.bottom)
            WindowInsetsCompat.CONSUMED
        }

        store = SecureStore(this)
        gridStore = GridStore(store)
        grid = gridStore.load().toMutableMap()

        actionBar?.setDisplayHomeAsUpEnabled(true)
        title = getString(R.string.settings)

        inputUsername = findViewById(R.id.input_username)
        inputPassword = findViewById(R.id.input_password)
        switchDesktop = findViewById(R.id.switch_desktop)
        gridTable = findViewById(R.id.grid_table)

        inputUsername.setText(store.username)
        inputPassword.setText(store.password)
        switchDesktop.isChecked = store.desktopMode
        switchDesktop.setOnCheckedChangeListener { _, checked -> store.desktopMode = checked }

        buildGridEditor()

        findViewById<Button>(R.id.btn_paste_grid).setOnClickListener { showPasteDialog() }
        findViewById<Button>(R.id.btn_pdf_grid).setOnClickListener { pickPdf.launch(arrayOf("application/pdf")) }
        findViewById<Button>(R.id.btn_wipe).setOnClickListener { wipeEverything() }
    }

    // ------------------------------------------------------------------
    // Grille 8x8 editable
    // ------------------------------------------------------------------

    private fun buildGridEditor() {
        gridTable.removeAllViews()

        val head = TableRow(this)
        head.addView(headerCell(""))
        for (c in 1..8) head.addView(headerCell(c.toString()))
        gridTable.addView(head)

        gridStore.letters.forEach { letter ->
            val row = TableRow(this)
            row.addView(headerCell(letter.toString()))
            for (c in 1..8) {
                val name = "$letter$c"
                val et = EditText(this)
                et.setText(grid[name] ?: "")
                et.inputType = android.text.InputType.TYPE_CLASS_NUMBER
                et.filters = arrayOf(android.text.InputFilter.LengthFilter(6))
                et.setSingleLine(true)
                et.gravity = Gravity.CENTER
                et.textSize = 11f
                et.setPadding(2, 6, 2, 6)
                et.hint = "------"
                et.addTextChangedListener(object : TextWatcher {
                    override fun beforeTextChanged(s: CharSequence?, a: Int, b: Int, c: Int) {}
                    override fun onTextChanged(s: CharSequence?, a: Int, b: Int, c: Int) {}
                    override fun afterTextChanged(s: Editable?) {
                        val value = s?.toString()?.filter { it.isDigit() } ?: ""
                        grid[name] = value
                        saveGridSoon()
                    }
                })
                gridCells[name] = et
                row.addView(et, TableRow.LayoutParams(0, TableRow.LayoutParams.WRAP_CONTENT, 1f))
            }
            gridTable.addView(row)
        }
    }

    private fun headerCell(text: String): TextView {
        val tv = TextView(this)
        tv.text = text
        tv.textSize = 11f
        tv.gravity = Gravity.CENTER
        tv.setPadding(2, 6, 2, 6)
        tv.setTypeface(tv.typeface, android.graphics.Typeface.BOLD)
        tv.layoutParams = TableRow.LayoutParams(0, TableRow.LayoutParams.WRAP_CONTENT, 0.35f)
        return tv
    }

    private val saveGridRunnable = Runnable { gridStore.save(grid) }

    private fun saveGridSoon() {
        // ecriture differee pour eviter 64 sauvegardes pendant la saisie
        gridTable.removeCallbacks(saveGridRunnable)
        gridTable.postDelayed(saveGridRunnable, 800)
    }

    // ------------------------------------------------------------------
    // Actions
    // ------------------------------------------------------------------

    private fun showPasteDialog() {
        val scroll = ScrollView(this)
        val input = EditText(this)
        input.hint = getString(R.string.paste_hint)
        input.setSingleLine(false)
        input.minLines = 8
        input.maxLines = 16
        input.setPadding(24, 16, 24, 16)
        scroll.addView(input)

        MaterialAlertDialogBuilder(this)
            .setTitle(R.string.paste_title)
            .setView(scroll)
            .setPositiveButton(R.string.action_import) { _, _ ->
                applyParsedResult(gridStore.parse(input.text.toString()))
            }
            .setNegativeButton(android.R.string.cancel, null)
            .show()
    }

    // ------------------------------------------------------------------
    // Import d'un PDF de grille
    // ------------------------------------------------------------------

    private fun importPdfGrid(uri: Uri) {
        PdfGrid.init(this)
        Thread {
            var tmp: File? = null
            val res: GridParser.ParseResult? = try {
                // Copie vers un fichier temporaire : pdfbox-android charge
                // depuis un File, et l'URI du sélecteur reste temporaire.
                tmp = File.createTempFile("grid", ".pdf", cacheDir)
                contentResolver.openInputStream(uri)?.use { input ->
                    tmp!!.outputStream().use { input.copyTo(it) }
                }
                val text = PdfGrid.extractText(tmp!!)
                if (text != null) gridStore.parsePdfText(text) else null
            } catch (t: Throwable) {
                null
            } finally {
                tmp?.delete()
            }
            runOnUiThread {
                if (res == null) {
                    MaterialAlertDialogBuilder(this)
                        .setTitle(R.string.pdf_failed)
                        .setMessage(R.string.pdf_error)
                        .setPositiveButton(android.R.string.ok, null)
                        .show()
                } else {
                    applyParsedResult(res)
                }
            }
        }.start()
    }

    /** Applique le resultat d'un import (PDF ou texte colle) : fusion, sauvegarde, rapport. */
    private fun applyParsedResult(res: GridParser.ParseResult) {
        if (res.grid.isEmpty()) {
            MaterialAlertDialogBuilder(this)
                .setTitle(R.string.paste_failed)
                .setMessage(res.problems.joinToString("\n\n"))
                .setPositiveButton(android.R.string.ok, null)
                .show()
            return
        }
        // On ne remplace que les cases trouvees, on garde le reste.
        val merged = grid.toMutableMap()
        merged.putAll(res.grid)
        grid = merged
        gridCells.forEach { (k, v) -> if (!grid[k].isNullOrBlank()) v.setText(grid[k]) }
        gridStore.save(grid)

        val msg = if (res.problems.isEmpty()) {
            getString(R.string.paste_ok, res.grid.size)
        } else {
            getString(R.string.paste_partial, res.grid.size) + "\n\n" + res.problems.joinToString("\n")
        }
        MaterialAlertDialogBuilder(this)
            .setTitle(R.string.paste_result)
            .setMessage(msg)
            .setPositiveButton(android.R.string.ok, null)
            .show()
    }

    private fun wipeEverything() {
        MaterialAlertDialogBuilder(this)
            .setTitle(R.string.wipe_title)
            .setMessage(R.string.wipe_message)
            .setPositiveButton(R.string.wipe_confirm) { _, _ ->
                store.clearAll()
                grid = mutableMapOf()
                inputUsername.setText("")
                inputPassword.setText("")
                gridCells.forEach { (k, v) -> v.setText("") }
                Toast.makeText(this, R.string.wipe_done, Toast.LENGTH_SHORT).show()
            }
            .setNegativeButton(android.R.string.cancel, null)
            .show()
    }

    override fun onPause() {
        super.onPause()
        store.username = inputUsername.text.toString().trim()
        store.password = inputPassword.text.toString()
        gridCells.forEach { (k, v) -> grid[k] = v.text.toString().filter { it.isDigit() } }
        gridStore.save(grid)
        setResult(RESULT_OK)
    }

    override fun onSupportNavigateUp(): Boolean {
        finish()
        return true
    }
}
