package com.thibo.webmailunicaen

import android.annotation.SuppressLint
import android.app.Activity
import android.content.Intent
import android.graphics.Color
import android.net.Uri
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.util.Log
import android.view.Menu
import android.view.MenuItem
import android.view.View
import android.webkit.CookieManager
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Button
import android.widget.TextView
import androidx.appcompat.app.AppCompatActivity
import androidx.appcompat.widget.Toolbar
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import org.json.JSONObject

class MainActivity : AppCompatActivity() {

    companion object {
        private const val TAG = "WebmailUnicaen"
        private const val REQ_SETTINGS = 1001
        private const val DESKTOP_UA =
            "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36"
    }

    private lateinit var webView: WebView
    private lateinit var statusView: TextView
    private lateinit var store: SecureStore
    private lateinit var gridStore: GridStore

    private var grid: Map<String, String> = emptyMap()

    /** Nombre d'envois de formulaire de connexion effectues (anti-boucle). */
    private var loginTries = 0
    /** Nombre de codes de grille automatiquement soumis (anti-boucle). */
    private var codeTries = 0
    /** Cellule pour laquelle un code a ete injecte (evite de re-injecter en boucle). */
    private var lastFilledCell: String? = null
    /** Horodatage du dernier envoi de formulaire de connexion. */
    private var lastLoginAt = 0L
    /** Horodatage du dernier code de grille injecte. */
    private var lastFillAt = 0L
    /** Numero de la page en cours (incremente a chaque navigation). */
    private var pageGen = 0
    /** Page sur laquelle le formulaire de connexion a deja ete envoye. */
    private var lastLoginGen = -1
    /** Page sur laquelle un code de grille a deja ete injecte. */
    private var lastCodeGen = -1
    /** Page sur laquelle le selecteur de grille a deja ete propose. */
    private var lastPickerGen = -1
    /** Page sur laquelle une re-lecture differee a deja ete lancee. */
    private var lastNoCellGen = -1
    /** Cases deja envoyees dans cette session (evite de re-soumettre un code refuse). */
    private val attemptedCells = mutableSetOf<String>()

    private val handler = Handler(Looper.getMainLooper())

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(R.layout.activity_main)

        // Android 15 (targetSdk 35) impose l'affichage edge-to-edge : le contenu
        // se dessine sous la barre d'etat. On compense en ecartant le contenu
        // de la hauteur des barres systeme (zero effet sur Android < 15).
        val root = findViewById<android.widget.LinearLayout>(R.id.root)
        ViewCompat.setOnApplyWindowInsetsListener(root) { v, insets ->
            val bars = insets.getInsets(WindowInsetsCompat.Type.systemBars())
            v.setPadding(bars.left, bars.top, bars.right, bars.bottom)
            WindowInsetsCompat.CONSUMED
        }

        store = SecureStore(this)
        gridStore = GridStore(store)
        grid = gridStore.load()

        // Variante de test uniquement : identifiants de demonstration.
        val mock = BuildConfig.MOCK_CREDENTIALS
        if (mock.isNotEmpty() && !store.hasCredentials()) {
            val parts = mock.split(':', limit = 2)
            if (parts.size == 2) {
                store.username = parts[0]
                store.password = parts[1]
            }
        }

        val toolbar = findViewById<Toolbar>(R.id.toolbar)
        setSupportActionBar(toolbar)
        toolbar.title = getString(R.string.app_name)

        statusView = findViewById(R.id.status)
        webView = findViewById(R.id.webview)

        setupWebView()

        if (!store.hasCredentials()) {
            setStatus(getString(R.string.status_no_credentials), Color.parseColor("#B45309"))
        }
        loadMail()
    }

    // ------------------------------------------------------------------
    // WebView
    // ------------------------------------------------------------------

    @SuppressLint("SetJavaScriptEnabled")
    private fun setupWebView() {
        val ctx: android.content.Context = this
        webView.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            databaseEnabled = true
            // Pas d'acces aux fichiers locaux depuis une page web.
            allowFileAccess = false
            allowContentAccess = false
            useWideViewPort = true
            loadWithOverviewMode = true
            builtInZoomControls = true
            displayZoomControls = false
            userAgentString = if (store.desktopMode) DESKTOP_UA
            else android.webkit.WebSettings.getDefaultUserAgent(ctx)
        }
        CookieManager.getInstance().setAcceptCookie(true)
        CookieManager.getInstance().setAcceptThirdPartyCookies(webView, false)

        webView.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                val url = request.url
                val host = url.host ?: return false
                return if (isInternalHost(host)) {
                    false
                } else {
                    // Seuls les liens http/https quittent l'app vers le navigateur ;
                    // les autres schemas (intent:, market:...) venus de la page sont ignores.
                    if (url.scheme == "http" || url.scheme == "https") {
                        try {
                            startActivity(Intent(Intent.ACTION_VIEW, url))
                        } catch (e: Exception) {
                            // ignore
                        }
                    }
                    true
                }
            }

            override fun onPageStarted(view: WebView, url: String, favicon: android.graphics.Bitmap?) {
                pageGen++
            }

            override fun onPageFinished(view: WebView, url: String) {
                probe()
            }
        }
    }

    /** Les sites de l'universite restent dans l'app, les autres s'ouvrent dans le navigateur. */
    private fun isInternalHost(host: String): Boolean {
        return host == "unicaen.fr" || host.endsWith(".unicaen.fr") ||
                host == "localhost" || host == "127.0.0.1" || host == "10.0.2.2"
    }

    private fun loadMail() {
        loginTries = 0
        codeTries = 0
        lastFilledCell = null
        lastLoginAt = 0L
        lastFillAt = 0L
        lastLoginGen = -1
        lastCodeGen = -1
        lastPickerGen = -1
        lastNoCellGen = -1
        attemptedCells.clear()
        setStatus(getString(R.string.status_loading), Color.parseColor("#1D4ED8"))
        webView.loadUrl(BuildConfig.WEBMAIL_URL)
    }

    // ------------------------------------------------------------------
    // Machine a etats : on regarde la page, puis on agit
    // ------------------------------------------------------------------

    private fun probe() {
        webView.evaluateJavascript(Js.PROBE) { raw ->
            val info = parseJson(raw) ?: return@evaluateJavascript
            // On ne loggue que le host : l'URL complete peut contenir un ticket CAS en query.
            val host = runCatching { Uri.parse(info.optString("url")).host }.getOrNull() ?: ""
            Log.i(TAG, "page detectee : ${info.optString("type")} $host")
            when (info.optString("type")) {
                "login" -> onLoginPage(info)
                "code" -> onCodePage(info)
                "mail" -> setStatus(getString(R.string.status_connected), Color.parseColor("#15803D"))
                else -> setStatus(getString(R.string.status_loading), Color.parseColor("#1D4ED8"))
            }
        }
    }

    private fun onLoginPage(info: JSONObject) {
        if (!store.hasCredentials()) {
            setStatus(getString(R.string.status_no_credentials), Color.parseColor("#B45309"))
            return
        }
        if (lastLoginGen == pageGen) {
            // Le formulaire a deja ete envoye sur cette page : on attend.
            if (loginTries >= 2) setStatus(getString(R.string.status_bad_credentials), Color.parseColor("#B91C1C"))
            return
        }
        if (loginTries >= 2) {
            setStatus(getString(R.string.status_bad_credentials), Color.parseColor("#B91C1C"))
            return
        }
        lastLoginGen = pageGen
        loginTries++
        lastLoginAt = System.currentTimeMillis()
        setStatus(getString(R.string.status_logging_in), Color.parseColor("#1D4ED8"))
        val u = JSONObject.quote(store.username)
        val p = JSONObject.quote(store.password)
        webView.evaluateJavascript(String.format(Js.FILL_LOGIN, u, p)) { raw ->
            val res = parseJson(raw)
            val action = res?.optString("action") ?: ""
            Log.i(TAG, "remplissage login : $action")
            setStatus(getString(R.string.status_logging_in2), Color.parseColor("#1D4ED8"))
        }
    }

    /** Lit la cellule demandee. Un JSON null ne doit pas devenir le texte "null". */
    private fun readCell(info: JSONObject): String? {
        if (info.isNull("cell")) return null
        return info.optString("cell").trim().uppercase().ifBlank { null }
    }

    /** Affiche le message et propose la grille une seule fois par page (pas de fenetres en boucle). */
    private fun offerGrid(message: String, color: Int) {
        setStatus(message, color)
        if (lastPickerGen != pageGen) {
            lastPickerGen = pageGen
            showGridPicker(fillOnClick = true, hint = message)
        }
    }

    private fun onCodePage(info: JSONObject) {
        val cell = readCell(info)

        if (cell == null) {
            // La demande de case se charge parfois apres onPageFinished : on
            // relit la page une fois, 1,2 s plus tard, avant d'ouvrir la grille.
            if (lastNoCellGen != pageGen) {
                lastNoCellGen = pageGen
                val gen = pageGen
                handler.postDelayed({ if (pageGen == gen) probe() }, 1200)
                return
            }
            val snippet = if (info.isNull("snippet")) "" else info.optString("snippet").take(120)
            val hint = if (snippet.isNotBlank()) "\n" + getString(R.string.status_text_read, snippet) else ""
            offerGrid(getString(R.string.status_code_unknown_cell) + hint, Color.parseColor("#B45309"))
            return
        }

        val code = gridStore.code(grid, cell)
        if (code.isNullOrBlank()) {
            offerGrid(getString(R.string.status_cell_missing, cell), Color.parseColor("#B91C1C"))
            return
        }

        if (lastCodeGen == pageGen) {
            // Code deja injecte sur cette page : on tente juste la validation.
            handler.postDelayed({ validateIfStillThere(cell, code) }, 800)
            return
        }

        if (cell in attemptedCells) {
            // Une page de code revient apres une tentative : on n'envoie pas le meme code en boucle.
            offerGrid(getString(R.string.status_code_refused, cell), Color.parseColor("#B91C1C"))
            return
        }

        if (codeTries >= 3) {
            offerGrid(getString(R.string.status_code_manual, cell), Color.parseColor("#B45309"))
            return
        }

        lastCodeGen = pageGen
        codeTries++
        attemptedCells.add(cell)
        lastFilledCell = cell
        lastFillAt = System.currentTimeMillis()
        setStatus(getString(R.string.status_code_found, cell, code), Color.parseColor("#1D4ED8"))
        // Ne jamais logger la valeur du code : uniquement la case demandee.
        Log.i(TAG, "code demande : case $cell")
        webView.evaluateJavascript(String.format(Js.FILL_CODE, JSONObject.quote(code))) { raw ->
            val res = parseJson(raw)
            if (res != null && !res.optBoolean("ok")) {
                offerGrid(getString(R.string.status_code_failed), Color.parseColor("#B91C1C"))
                return@evaluateJavascript
            }
            // La page peut valider seule a 6 chiffres : on attend avant de forcer.
            handler.postDelayed({ validateIfStillThere(cell, code) }, 1800)
        }
    }

    /** Valide le code seulement si la page n'a pas deja validé toute seule. */
    private fun validateIfStillThere(cell: String, code: String) {
        webView.evaluateJavascript(Js.PROBE) { raw ->
            val info = parseJson(raw) ?: return@evaluateJavascript
            if (info.optString("type") != "code") return@evaluateJavascript
            webView.evaluateJavascript(String.format(Js.CHECK_VALUE, JSONObject.quote(code))) { vraw ->
                val v = parseJson(vraw)
                if (v != null && v.optBoolean("contains")) submitCode(cell)
            }
        }
    }

    private fun submitCode(cell: String) {
        webView.evaluateJavascript(Js.SUBMIT_CODE) { raw ->
            val res = parseJson(raw)
            if (res != null && !res.optBoolean("ok")) {
                setStatus(getString(R.string.status_code_submit_failed), Color.parseColor("#B45309"))
                showGridPicker(fillOnClick = true)
            }
        }
    }

    /** Injecte un code choisi manuellement dans la grille affichee. */
    private fun fillCodeManually(cell: String) {
        val code = gridStore.code(grid, cell)
        if (code.isNullOrBlank()) {
            setStatus(getString(R.string.status_cell_missing, cell), Color.parseColor("#B91C1C"))
            return
        }
        attemptedCells.add(cell)
        setStatus(getString(R.string.status_code_found, cell, code), Color.parseColor("#1D4ED8"))
        webView.evaluateJavascript(String.format(Js.FILL_CODE, JSONObject.quote(code))) {
            handler.postDelayed({ validateIfStillThere(cell, code) }, 1800)
        }
    }

    // ------------------------------------------------------------------
    // Grille de codes (affichage + saisie manuelle)
    // ------------------------------------------------------------------

    /**
     * Grille de codes (affichage + saisie manuelle).
     * Ancree en bas d'ecran (pas en centre) pour laisser visible la page qui
     * indique la case demandee. `hint` re-paste le texte de la demande lu sur
     * la page, pour le cas ou la page serait recouverte.
     */
    private fun showGridPicker(fillOnClick: Boolean, hint: String? = null) {
        val dlg = android.app.Dialog(this)

        val root = android.widget.LinearLayout(this).apply {
            orientation = android.widget.LinearLayout.VERTICAL
        }
        hint?.takeIf { it.isNotBlank() }?.let { text ->
            val tv = TextView(this).apply {
                setText(text)
                textSize = 13f
                setPadding(24, 16, 24, 8)
                setTextColor(Color.parseColor("#B45309"))
            }
            root.addView(tv)
        }

        val scroll = android.widget.ScrollView(this)
        val table = android.widget.TableLayout(this)
        table.setStretchAllColumns(true)
        scroll.addView(table)
        root.addView(scroll)

        val close = Button(this).apply {
            setText(R.string.action_close)
            setOnClickListener { dlg.dismiss() }
        }
        root.addView(close)

        // Entete des colonnes
        val head = android.widget.TableRow(this)
        head.addView(cellLabel(""))
        for (c in 1..8) head.addView(cellLabel(c.toString()))
        table.addView(head)

        gridStore.letters.forEach { letter ->
            val row = android.widget.TableRow(this)
            row.addView(cellLabel(letter.toString()))
            for (c in 1..8) {
                val name = "$letter$c"
                val code = gridStore.code(grid, name) ?: ""
                val tv = android.widget.TextView(this)
                tv.text = code
                tv.textSize = 9.5f
                tv.gravity = android.view.Gravity.CENTER
                tv.setSingleLine(true)
                tv.setPadding(1, 8, 1, 8)
                tv.setTextColor(Color.parseColor("#0F172A"))
                if (fillOnClick) {
                    tv.setBackgroundColor(Color.parseColor("#DBEAFE"))
                    tv.setOnClickListener {
                        fillCodeManually(name)
                        dlg.dismiss()
                    }
                }
                val lp = android.widget.TableRow.LayoutParams(0, android.widget.TableRow.LayoutParams.WRAP_CONTENT, 1f)
                row.addView(tv, lp)
            }
            table.addView(row)
        }

        dlg.setContentView(root)
        dlg.setTitle(getString(R.string.grid_title))
        dlg.show()
        // Fenetre ancree en bas, au plus ~55 % de la hauteur : la page et la
        // barre d'etat restent visibles au-dessus, assombrissement leger.
        dlg.window?.let { w ->
            val lp = w.attributes
            lp.gravity = android.view.Gravity.BOTTOM
            lp.width = android.view.ViewGroup.LayoutParams.MATCH_PARENT
            lp.height = (resources.displayMetrics.heightPixels * 0.55).toInt()
            lp.dimAmount = 0.15f
            w.attributes = lp
        }
    }

    private fun cellLabel(text: String): TextView {
        val tv = TextView(this)
        tv.text = text
        tv.textSize = 12f
        tv.gravity = android.view.Gravity.CENTER
        tv.setPadding(4, 8, 4, 8)
        tv.setTextColor(Color.parseColor("#475569"))
        tv.setTypeface(tv.typeface, android.graphics.Typeface.BOLD)
        val lp = android.widget.TableRow.LayoutParams(0, android.widget.TableRow.LayoutParams.WRAP_CONTENT, 0.4f)
        tv.layoutParams = lp
        return tv
    }

    // ------------------------------------------------------------------
    // Menu
    // ------------------------------------------------------------------

    override fun onCreateOptionsMenu(menu: Menu): Boolean {
        menuInflater.inflate(R.menu.main_menu, menu)
        return true
    }

    override fun onOptionsItemSelected(item: MenuItem): Boolean {
        when (item.itemId) {
            R.id.action_settings -> {
                startActivityForResult(Intent(this, SettingsActivity::class.java), REQ_SETTINGS)
                return true
            }
            R.id.action_reload -> {
                loadMail()
                return true
            }
            R.id.action_grid -> {
                grid = gridStore.load()
                showGridPicker(fillOnClick = false)
                return true
            }
            R.id.action_logout -> {
                CookieManager.getInstance().removeAllCookies(null)
                CookieManager.getInstance().flush()
                store.clearAll()
                grid = gridStore.load()
                setStatus(getString(R.string.status_logged_out), Color.parseColor("#B45309"))
                loadMail()
                return true
            }
        }
        return super.onOptionsItemSelected(item)
    }

    @Deprecated("Deprecated in Java")
    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        super.onActivityResult(requestCode, resultCode, data)
        if (requestCode == REQ_SETTINGS) {
            grid = gridStore.load()
            loadMail()
        }
    }

    // ------------------------------------------------------------------

    private fun setStatus(text: String, color: Int) {
        statusView.text = text
        statusView.setTextColor(color)
    }

    private fun parseJson(raw: String?): JSONObject? {
        if (raw.isNullOrBlank() || raw == "null") return null
        return try {
            JSONObject(raw)
        } catch (t: Throwable) {
            null
        }
    }
}
