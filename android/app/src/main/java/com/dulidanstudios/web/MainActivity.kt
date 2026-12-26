package com.dulidanstudios.web

/* Dulidan Web Android · Hauptaktivität
   Aufbau: Ebenen · Tabs/WebViews · Navigation mit Partikel-Morph · Startseite (Brücke) · Leiste/Vorschläge · Tab-Übersicht · Menü · System */

import org.json.JSONObject
import android.annotation.SuppressLint
import android.app.Activity
import android.app.DownloadManager
import android.app.SearchManager
import android.content.ActivityNotFoundException
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.LinearGradient
import android.graphics.Paint
import android.graphics.Shader
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Environment
import android.os.Handler
import android.os.Looper
import android.speech.RecognizerIntent
import android.view.Gravity
import android.view.KeyEvent
import android.view.View
import android.view.ViewGroup
import android.view.WindowInsets
import android.view.WindowManager
import android.view.inputmethod.EditorInfo
import android.view.inputmethod.InputMethodManager
import android.webkit.CookieManager
import android.webkit.GeolocationPermissions
import android.webkit.JavascriptInterface
import android.webkit.PermissionRequest
import android.webkit.URLUtil
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import androidx.webkit.WebSettingsCompat
import androidx.webkit.WebViewFeature
import java.io.ByteArrayInputStream
import java.util.concurrent.atomic.AtomicInteger
import kotlin.concurrent.thread

class Tab(val id: Int) {
    var web: WebView? = null
    var url = ""
    var title = ""
    var home = true
    var progress = 0
    val blocked = AtomicInteger(0)
    var thumb: Bitmap? = null
    var desktop = false
    /* Zeitreise: Lesestelle der aktuellen Seite (CSS-Pixel) und laufende Aufnahme */
    var readUrl: String? = null
    var readY = 0
    var readH = 0
    var recSeq = 0
}

class MainActivity : Activity() {
    private lateinit var store: Store
    private lateinit var root: FrameLayout
    private lateinit var pages: FrameLayout
    private lateinit var home: WebView
    private lateinit var morphFx: FxView
    private lateinit var topFx: FxView
    private lateinit var bar: BottomBar
    private lateinit var suggest: SuggestPanel
    private lateinit var switcher: SwitcherView
    private lateinit var menu: MenuSheet
    private lateinit var calc: CalcPanel
    private lateinit var toaster: Toaster
    private lateinit var updPill: UpdatePill
    private lateinit var updater: Updater
    private val ui = Handler(Looper.getMainLooper())

    private val tabs = ArrayList<Tab>()
    private var active: Tab? = null
    private var nextId = 1
    private var insetTop = 0
    private var insetBottom = 0
    private var barH = 0
    private var homeReady = false
    @Volatile private var adblockOn = true
    private var morph: FxView.Morph? = null
    private var morphTab: Tab? = null
    private var fullView: View? = null
    private var fullCb: WebChromeClient.CustomViewCallback? = null
    private var fileCb: ValueCallback<Array<Uri>>? = null
    private var suggestSeq = 0
    private var timeLayer: WebView? = null
    private var tgLayer: WebView? = null
    private var rmLayer: WebView? = null
    private var wrLayer: WebView? = null
    /* Was Freunde sehen dürfen (Raum, Seite) – vom Hauptthread gepflegt, vom Freunde-Thread gelesen */
    @Volatile private var actInfo = JSONObject()

    /* ===================== Aufbau ===================== */
    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(saved: Bundle?) {
        super.onCreate(saved)
        Dw.init(this); Haptic.init(this)
        store = Store(this)
        Dw.apply(store.accent, store.customColor); Dw.anim = store.anim; adblockOn = store.adblock
        edgeToEdge()
        AdBlock.init(this)
        /* Dulidan-Konto: Sync läuft im Hintergrund, Änderungen vom Konto landen hier */
        Account.init(this, store)
        Account.onSettings = { Dw.apply(store.accent, store.customColor); Dw.anim = store.anim; bar.pill.resetShader(); bar.invalidate(); homeThumbCache = null; pushHome(); SearchWidget.refresh(this); toast("☁ Einstellungen vom Konto übernommen") }
        Account.onOpen = { newTab(it) }
        /* Freunde: Herzschlag/Abruf (Friends.kt), Meldungen als Toast, „Beitreten“ öffnet den Raum */
        Friends.init(this)
        Friends.onNote = { toast(it); Haptic.play("fire") }
        Friends.onJoin = { joinRoom(it) }
        Friends.activity = { actInfo }
        /* Gerade angemeldet (Sync läuft nach dem Anmelden) → Freunde sofort holen */
        var accIn = Account.signedIn()
        Account.onState = { val now = Account.signedIn(); if (now && !accIn) Friends.kick(); accIn = now }
        /* Zeitreise: Stände speichern, Aktionen aus der Zeitreise-Ebene */
        TimeTravel.init(this)
        TimeTravel.onClose = { closeTime() }
        TimeTravel.onHaptic = { Haptic.play("shock") }
        TimeTravel.onOpen = { u -> closeTime(); active?.web?.let { it.loadUrl(u); toast("⏪ Internet Archive") } }
        TimeTravel.onScroll = { y -> closeTime(); active?.web?.let { it.evaluateJavascript("scrollTo({top:$y,behavior:'smooth'})", null); toast("↧ Zurück an deine Lesestelle") } }

        root = FrameLayout(this).apply { setBackgroundColor(Dw.BG) }
        pages = FrameLayout(this)
        home = makeHome()
        morphFx = FxView(this)
        topFx = FxView(this)
        bar = BottomBar(this)
        suggest = SuggestPanel(this) { pickSuggestion(it) }
        switcher = SwitcherView(this, topFx, object : SwitcherView.Callbacks {
            override fun open(id: Int) { tabs.find { it.id == id }?.let { activate(it, reveal = false) } }
            override fun close(id: Int) { tabs.find { it.id == id }?.let { closeTab(it, fromSwitcher = true) } }
            override fun newTab() { switcher.hide(); newTab(null) }
            override fun dismissed() {}
        }).apply { visibility = View.INVISIBLE }
        menu = MenuSheet(this, store) { menuAction(it) }
        calc = CalcPanel(this, topFx) { toast(it) }

        val mp = ViewGroup.LayoutParams.MATCH_PARENT
        root.addView(pages, FrameLayout.LayoutParams(mp, mp))
        root.addView(home, FrameLayout.LayoutParams(mp, mp))
        root.addView(morphFx, FrameLayout.LayoutParams(mp, mp))
        root.addView(bar, FrameLayout.LayoutParams(mp, ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.BOTTOM))
        root.addView(suggest, FrameLayout.LayoutParams(mp, ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.BOTTOM).apply { leftMargin = dp(10).toInt(); rightMargin = dp(10).toInt() })
        root.addView(switcher, FrameLayout.LayoutParams(mp, mp))
        root.addView(menu, FrameLayout.LayoutParams(mp, mp))
        root.addView(calc, FrameLayout.LayoutParams(mp, mp))
        root.addView(topFx, FrameLayout.LayoutParams(mp, mp))
        toaster = Toaster(root)
        updPill = UpdatePill(root)
        updater = Updater(this) { onUpdate(it) }
        setContentView(root)
        morphFx.isClickable = false; topFx.isClickable = false

        wireBar()
        root.setOnApplyWindowInsetsListener { _, ins -> applyInsets(ins); ins }

        /* Sitzung wiederherstellen oder frisch starten */
        val s = store.session()
        if (s != null && s.first.any { it.isNotEmpty() }) {
            /* Nur der aktive Tab lädt sofort, die anderen beim Antippen – sonst laden 30 Seiten gleichzeitig */
            for (u in s.first.take(30)) { val t = createTab(); if (u.isNotEmpty()) { t.home = false; t.url = u } }
            activate(tabs[s.second.coerceIn(0, tabs.size - 1)], reveal = false)
            toast("↺ ${tabs.size} ${if (tabs.size == 1) "Tab" else "Tabs"} wiederhergestellt")
        } else newTab(null, intro = false)
        handleIntent(intent)

        if (!store.booted) playBoot()
        ui.postDelayed({ updater.check() }, 6000)
        if (Build.VERSION.SDK_INT >= 33) {
            onBackInvokedDispatcher.registerOnBackInvokedCallback(android.window.OnBackInvokedDispatcher.PRIORITY_DEFAULT) {
                if (!handleBack()) moveTaskToBack(true)
            }
        }
    }

    /* Startseite (lokal, mit Brücke). Stirbt ihr Renderer, wird sie neu gebaut statt die App zu beenden */
    private fun makeHome(): WebView = WebView(this).apply {
        setBackgroundColor(Dw.BG)
        settings.javaScriptEnabled = true
        settings.domStorageEnabled = true
        settings.mediaPlaybackRequiresUserGesture = true
        isVerticalScrollBarEnabled = false; overScrollMode = View.OVER_SCROLL_NEVER
        addJavascriptInterface(HomeBridge(), "Dulidan")       /* nur auf der lokalen Startseite, nie in fremden Seiten */
        webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(v: WebView, r: WebResourceRequest): Boolean { go(r.url.toString()); return true }
            override fun onRenderProcessGone(v: WebView, d: android.webkit.RenderProcessGoneDetail): Boolean {
                val i = root.indexOfChild(v)
                root.removeView(v); v.destroy(); homeReady = false
                home = makeHome()
                root.addView(home, i.coerceAtLeast(0), FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
                home.visibility = if (active?.home == true) View.VISIBLE else View.GONE
                return true
            }
        }
        loadUrl("file:///android_asset/home/index.html")
    }

    private fun playBoot() {
        lateinit var boot: BootView
        boot = BootView(this) { store.booted = true; root.removeView(boot); homeJs("dwIntro()") }
        root.addView(boot, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
    }

    private fun edgeToEdge() {
        window.addFlags(WindowManager.LayoutParams.FLAG_DRAWS_SYSTEM_BAR_BACKGROUNDS)
        window.statusBarColor = Color.TRANSPARENT
        window.navigationBarColor = Color.TRANSPARENT
        if (Build.VERSION.SDK_INT >= 30) window.setDecorFitsSystemWindows(false)
        else @Suppress("DEPRECATION") {
            window.decorView.systemUiVisibility = View.SYSTEM_UI_FLAG_LAYOUT_STABLE or View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION or View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
        }
    }

    /* Statusleiste oben, Navigationsleiste/Tastatur unten: Leiste rutscht über die Tastatur */
    private fun applyInsets(ins: WindowInsets) {
        val top: Int; val bottom: Int
        if (Build.VERSION.SDK_INT >= 30) {
            top = ins.getInsets(WindowInsets.Type.statusBars() or WindowInsets.Type.displayCutout()).top
            bottom = ins.getInsets(WindowInsets.Type.navigationBars() or WindowInsets.Type.ime()).bottom
        } else @Suppress("DEPRECATION") { top = ins.systemWindowInsetTop; bottom = ins.systemWindowInsetBottom }
        insetTop = top; insetBottom = bottom
        bar.setPadding(bar.paddingLeft, dp(10).toInt(), bar.paddingRight, dp(10).toInt() + bottom)
        bar.post {
            barH = bar.height
            (pages.layoutParams as FrameLayout.LayoutParams).apply { topMargin = insetTop; bottomMargin = barH }
            pages.requestLayout()
            (suggest.layoutParams as FrameLayout.LayoutParams).bottomMargin = barH + dp(6).toInt(); suggest.requestLayout()
            switcher.contentTop = insetTop.toFloat(); switcher.contentBottom = (root.height - barH).toFloat(); switcher.bottomInset = barH.toFloat()
            menu.bottomInset = bottom
            calc.topInset = insetTop
            toaster.bottom = barH
            updPill.top = insetTop
            pushHome()
        }
    }

    /* ===================== Tabs ===================== */
    private fun createTab(): Tab { val t = Tab(nextId++); tabs.add(t); return t }

    private fun newTab(url: String?, intro: Boolean = true) {
        store.bump("tabs")
        val t = createTab()
        activate(t, reveal = false)
        if (url != null) navigate(t, url) else if (intro) { homeJs("dwClear();dwIntro()") }
        bar.tabs.count = tabs.size
        saveSession()
    }

    private fun activate(t: Tab, reveal: Boolean = true) {
        active?.let { if (it != t) it.thumb = snapshot(it) }
        active = t
        /* Tab ohne WebView (wiederhergestellt oder Renderer gestorben): jetzt laden */
        if (!t.home && t.web == null && t.url.startsWith("http")) ensureWeb(t).loadUrl(t.url)
        for (o in tabs) o.web?.visibility = if (o == t && !o.home) View.VISIBLE else View.GONE
        home.visibility = if (t.home) View.VISIBLE else View.GONE
        /* Startseite rechnet nur, wenn sie zu sehen ist */
        if (t.home) { home.onResume(); homeJs("dwPause(false)") } else { homeJs("dwPause(true)"); home.onPause() }
        if (reveal && !t.home && Dw.on) t.web?.let { w -> w.alpha = 0f; w.scaleX = 1.06f; w.scaleY = 1.06f; w.animate().alpha(1f).scaleX(1f).scaleY(1f).setDuration(420).setInterpolator(Spring(7f, 9f)).start() }
        updateBar()
        bar.tabs.count = tabs.size
        homeJs("dwTabs(${tabs.size})")
        saveSession()
        tgArm()
    }

    private fun closeTab(t: Tab, fromSwitcher: Boolean = false) {
        val i = tabs.indexOf(t)
        if (i < 0) return
        tabs.removeAt(i)
        t.web?.let { pages.removeView(it); it.stopLoading(); it.destroy() }
        t.web = null
        if (tabs.isEmpty()) { newTab(null); return }
        if (active == t) { active = null; activate(tabs[(i - 1).coerceAtLeast(0)], reveal = !fromSwitcher) }
        bar.tabs.count = tabs.size
        homeJs("dwTabs(${tabs.size})")
        saveSession()
    }

    private fun saveSession() {
        store.saveSession(tabs.map { if (it.home) "" else it.url }, tabs.indexOf(active).coerceAtLeast(0))
        /* Fürs Konto: offene Seiten dieses Handys (andere Geräte sehen sie) */
        Account.tabs = tabs.filter { !it.home && it.url.startsWith("http") }.map { it.url to it.title }
    }

    /* Foto einer Seite für Übersicht und Übergang */
    private fun snapshot(t: Tab): Bitmap? {
        val v: View = if (t.home) return homeThumb() else t.web ?: return null
        if (v.width <= 0 || v.height <= 0 || v.visibility != View.VISIBLE) return t.thumb
        return try {
            val s = 0.5f
            val b = Bitmap.createBitmap((v.width * s).toInt(), (v.height * s).toInt(), Bitmap.Config.ARGB_8888)
            val c = Canvas(b); c.scale(s, s); v.draw(c); b
        } catch (_: Throwable) { t.thumb }
    }
    private var homeThumbCache: Bitmap? = null
    private fun homeThumb(): Bitmap? {
        homeThumbCache?.let { return it }
        val w = (root.width / 2).coerceAtLeast(10); val h = ((root.height - barH) / 2).coerceAtLeast(10)
        val b = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888); val c = Canvas(b)
        val p = Paint(Paint.ANTI_ALIAS_FLAG)
        p.shader = LinearGradient(0f, 0f, w.toFloat(), h.toFloat(), Dw.BG2, Dw.alpha(Dw.vio, 0.5f), Shader.TileMode.CLAMP); c.drawRect(0f, 0f, w.toFloat(), h.toFloat(), p); p.shader = null
        try { val l = assets.open("logo-mark.webp").use { BitmapFactory.decodeStream(it) }; val s = w * 0.42f; c.drawBitmap(l, null, android.graphics.RectF(w / 2 - s / 2, h * 0.36f - s / 2, w / 2 + s / 2, h * 0.36f + s / 2), p) } catch (_: Exception) {}
        p.color = Color.WHITE; p.typeface = Dw.sansBold; p.textSize = w * 0.09f; p.textAlign = Paint.Align.CENTER
        c.drawText("DULIDAN WEB", w / 2f, h * 0.62f, p)
        homeThumbCache = b
        return b
    }

    /* ===================== WebViews ===================== */
    @SuppressLint("SetJavaScriptEnabled")
    private fun ensureWeb(t: Tab): WebView {
        t.web?.let { return it }
        val w = WebView(this)
        with(w.settings) {
            javaScriptEnabled = true
            domStorageEnabled = true
            loadWithOverviewMode = true
            useWideViewPort = true
            builtInZoomControls = true
            displayZoomControls = false
            setSupportZoom(true)
            mixedContentMode = WebSettings.MIXED_CONTENT_COMPATIBILITY_MODE
            javaScriptCanOpenWindowsAutomatically = false
            setSupportMultipleWindows(false)
            /* Wie normales Chrome auftreten: mit "; wv" blockiert Google die Anmeldung */
            userAgentString = userAgentString.replace("; wv", "").replace(Regex(" Version/\\d+(\\.\\d+)*"), "")
            SearchProxy.ua = userAgentString
        }
        if (WebViewFeature.isFeatureSupported(WebViewFeature.REQUESTED_WITH_HEADER_ALLOW_LIST)) {
            WebSettingsCompat.setRequestedWithHeaderOriginAllowList(w.settings, emptySet())
        }
        CookieManager.getInstance().setAcceptThirdPartyCookies(w, true)
        w.setBackgroundColor(Color.WHITE)
        w.webViewClient = PageClient(t)
        w.webChromeClient = ChromeClient(t)
        w.setDownloadListener { url, ua, cd, mime, _ -> download(url, ua, cd, mime) }
        /* Lesestelle für die Zeitreise mitschreiben (in CSS-Pixeln, wie scrollTo sie braucht) */
        w.setOnScrollChangeListener { _, _, y, _, _ ->
            if (t.url.startsWith("http")) { @Suppress("DEPRECATION") val sc = w.scale.coerceAtLeast(0.1f); t.readY = (y / sc).toInt(); t.readH = w.contentHeight; t.readUrl = t.url }
        }
        w.visibility = View.GONE
        pages.addView(w, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
        t.web = w
        return w
    }

    inner class PageClient(private val t: Tab) : WebViewClient() {
        override fun shouldOverrideUrlLoading(v: WebView, r: WebResourceRequest): Boolean {
            val u = r.url
            val scheme = u.scheme?.lowercase() ?: return false
            if (scheme == "http" || scheme == "https") return false
            /* Apps öffnen: intent://, mailto:, tel:, WhatsApp, Play Store … */
            try {
                val i = if (scheme == "intent") Intent.parseUri(u.toString(), Intent.URI_INTENT_SCHEME) else Intent(Intent.ACTION_VIEW, u)
                i.addCategory(Intent.CATEGORY_BROWSABLE); i.component = null; i.selector = null
                startActivity(i)
            } catch (e: Exception) {
                if (scheme == "intent") try {
                    Intent.parseUri(u.toString(), Intent.URI_INTENT_SCHEME).getStringExtra("browser_fallback_url")?.let { if (it.startsWith("http")) v.loadUrl(it) }
                } catch (_: Exception) {}
                toast("Keine App für diesen Link")
            }
            return true
        }
        override fun onPageStarted(v: WebView, url: String, favicon: Bitmap?) {
            /* Alte Seite wird verlassen: Lesestelle an ihren letzten Stand */
            t.readUrl?.let { TimeTravel.leave(it, t.readY, t.readH) }; t.readUrl = null
            t.url = url; t.blocked.set(0); t.progress = 5
            if (t == active) updateBar()
        }
        override fun onPageFinished(v: WebView, url: String) {
            t.url = url; t.title = v.title ?: t.title; t.progress = 100
            store.addHistory(url, t.title)
            scheduleRecord(t, url)
            if (t == active) { updateBar(); tgArm() }
            morphReady(t)
            saveSession()
        }
        override fun doUpdateVisitedHistory(v: WebView, url: String, reload: Boolean) { t.url = url; if (t == active) { updateBar(); tgArm() } }
        override fun shouldInterceptRequest(v: WebView, r: WebResourceRequest): WebResourceResponse? {
            SearchProxy.handle(this@MainActivity, r)?.let { return it }
            if (!adblockOn || r.isForMainFrame || !AdBlock.blocked(r.url.host)) return null
            val n = t.blocked.incrementAndGet()
            ui.post { if (t == active) updateShield(n) }
            return WebResourceResponse("text/plain", "utf-8", ByteArrayInputStream(ByteArray(0)))
        }
        override fun onReceivedError(v: WebView, r: WebResourceRequest, e: WebResourceError) {
            if (!r.isForMainFrame) return
            v.loadDataWithBaseURL(null, errorPage(e.description.toString(), r.url.toString()), "text/html", "utf-8", r.url.toString())
            morphReady(t)
        }
        override fun onRenderProcessGone(v: WebView, d: android.webkit.RenderProcessGoneDetail): Boolean {
            pages.removeView(v); v.destroy(); t.web = null
            /* Nicht sichtbare Tabs laden beim nächsten Antippen neu (activate) */
            if (t == active) { activate(t, reveal = false); toast("Seite abgestürzt – neu geladen") }
            return true
        }
    }

    inner class ChromeClient(private val t: Tab) : WebChromeClient() {
        override fun onProgressChanged(v: WebView, p: Int) {
            t.progress = p
            if (t == active) bar.progress = p / 100f
            if (p >= 70) morphReady(t)
        }
        override fun onReceivedTitle(v: WebView, title: String?) { t.title = title ?: ""; if (t == active) updateBar() }
        /* Vollbild-Videos (YouTube & Co.) */
        override fun onShowCustomView(view: View, cb: CustomViewCallback) {
            fullView?.let { cb.onCustomViewHidden(); return }
            fullView = view; fullCb = cb
            root.addView(view, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
            bar.visibility = View.GONE
            immersive(true)
        }
        override fun onHideCustomView() {
            fullView?.let { root.removeView(it) }
            fullView = null; fullCb?.onCustomViewHidden(); fullCb = null
            bar.visibility = View.VISIBLE
            immersive(false)
        }
        override fun onShowFileChooser(v: WebView, cb: ValueCallback<Array<Uri>>, params: FileChooserParams): Boolean {
            fileCb?.onReceiveValue(null)
            fileCb = cb
            return try { startActivityForResult(params.createIntent(), REQ_FILE); true } catch (e: ActivityNotFoundException) { fileCb = null; false }
        }
        override fun onPermissionRequest(r: PermissionRequest) { r.deny() }
        /* Standort bekommt nur die eigene Karte (https://dulidan.search/), fremde Seiten nie */
        override fun onGeolocationPermissionsShowPrompt(origin: String, cb: GeolocationPermissions.Callback) {
            if (Uri.parse(origin).host != SearchProxy.HOST) { cb.invoke(origin, false, false); return }
            val granted = checkSelfPermission(android.Manifest.permission.ACCESS_FINE_LOCATION) == android.content.pm.PackageManager.PERMISSION_GRANTED ||
                checkSelfPermission(android.Manifest.permission.ACCESS_COARSE_LOCATION) == android.content.pm.PackageManager.PERMISSION_GRANTED
            if (granted) { cb.invoke(origin, true, false); return }
            geoPending?.let { (o, c) -> c.invoke(o, false, false) }
            geoPending = origin to cb
            requestPermissions(arrayOf(android.Manifest.permission.ACCESS_FINE_LOCATION, android.Manifest.permission.ACCESS_COARSE_LOCATION), REQ_GEO)
        }
    }

    @Suppress("DEPRECATION")
    private fun immersive(on: Boolean) {
        if (Build.VERSION.SDK_INT >= 30) {
            val c = window.insetsController ?: return
            if (on) { c.hide(WindowInsets.Type.systemBars()); c.systemBarsBehavior = android.view.WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE }
            else c.show(WindowInsets.Type.systemBars())
        } else {
            window.decorView.systemUiVisibility = if (on) View.SYSTEM_UI_FLAG_FULLSCREEN or View.SYSTEM_UI_FLAG_HIDE_NAVIGATION or View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY or View.SYSTEM_UI_FLAG_LAYOUT_STABLE
            else View.SYSTEM_UI_FLAG_LAYOUT_STABLE or View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION or View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
        }
    }

    @Deprecated("Framework-Activity")
    override fun onActivityResult(req: Int, res: Int, data: Intent?) {
        if (req == REQ_FILE) { fileCb?.onReceiveValue(WebChromeClient.FileChooserParams.parseResult(res, data)); fileCb = null; return }
        if (req == REQ_VOICE) {
            val said = data?.getStringArrayListExtra(RecognizerIntent.EXTRA_RESULTS)?.firstOrNull()
            if (res == RESULT_OK && !said.isNullOrBlank()) { if (Calc.tryCalc(said) != null) calc.show(said) else go(said) } else focusSearch()
            return
        }
        @Suppress("DEPRECATION") super.onActivityResult(req, res, data)
    }

    private fun download(url: String, ua: String, cd: String?, mime: String?) {
        try {
            val name = URLUtil.guessFileName(url, cd, mime)
            val r = DownloadManager.Request(Uri.parse(url))
                .setMimeType(mime).addRequestHeader("User-Agent", ua)
                .addRequestHeader("Cookie", CookieManager.getInstance().getCookie(url) ?: "")
                .setTitle(name).setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED)
                .setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, name)
            (getSystemService(DOWNLOAD_SERVICE) as DownloadManager).enqueue(r)
            toast("⬇ Download gestartet: $name")
            Haptic.play("fire")
        } catch (e: Exception) { toast("Download nicht möglich") }
    }

    private fun errorPage(desc: String, url: String): String {
        val safe = { s: String -> s.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;") }
        return """<!doctype html><meta name=viewport content="width=device-width,initial-scale=1"><body style="margin:0;background:#07060b;color:#efeaf7;font-family:sans-serif;display:grid;place-items:center;min-height:100vh;text-align:center">
            <div style="padding:24px"><div style="font:600 11px monospace;letter-spacing:.24em;color:${Dw.hex(Dw.pink)}">// FEHLER</div>
            <h1 style="font-size:40px;letter-spacing:-.04em;margin:10px 0">SIGNAL VERLOREN</h1><p style="color:#a49cb6">${safe(desc)}</p>
            <p style="font:12px monospace;color:#8a83a0;word-break:break-all">${safe(url)}</p></div>"""
    }

    /* ===================== Navigation mit Partikel-Morph ===================== */
    private fun go(text: String) {
        val url = Search.resolve(text, store.engine) ?: return
        val t = active ?: return
        if (SearchProxy.queryOf(url) != null || url.contains("?q=") || url.contains("query=")) store.bump("searches")
        hideKeyboard()
        suggest.hide()
        navigate(t, url)
    }

    private fun navigate(t: Tab, url: String) {
        val wasHome = t.home
        val src = if (!wasHome && t.web?.visibility == View.VISIBLE) snapshot(t) else null
        val w = ensureWeb(t)
        t.url = url; t.title = ""
        if (Dw.on && t == active) {
            Haptic.play("fire")
            morphTab = t
            morph = morphFx.morph(src, "VERBINDE " + (Uri.parse(url).host ?: "").removePrefix("www.").uppercase(),
                onCovered = { if (t == active) { t.home = false; activate(t, reveal = false) } },
                onDone = { morph = null; morphTab = null })
            ui.postDelayed({ morphReady(t, force = true) }, 5000)
            w.loadUrl(url)
        } else {
            t.home = false
            if (t == active) activate(t, reveal = false)
            w.loadUrl(url)
        }
        updateBar()
    }

    private fun morphReady(t: Tab, force: Boolean = false) {
        if (morphTab != t && !force) return
        morph?.ready()
    }

    /* ===================== Startseite ===================== */
    inner class HomeBridge {
        @JavascriptInterface fun go(text: String) { ui.post { this@MainActivity.go(text) } }
        @JavascriptInterface fun haptic(kind: String) { ui.post { Haptic.play(kind) } }
        @JavascriptInterface fun ready() { ui.post { homeReady = true; pushHome(); if (active?.home == false) homeJs("dwPause(true)") } }
        @JavascriptInterface fun shape(key: String) { ui.post { if (key.matches(Regex("[a-z]{1,20}"))) { store.center = key; Haptic.play("fire") } } }
        @JavascriptInterface fun calcValue(expr: String): String = Calc.tryCalc(expr)?.let { Calc.format(it) } ?: ""
        @JavascriptInterface fun calc(expr: String) { ui.post { hideKeyboard(); this@MainActivity.calc.show(expr.ifEmpty { null }) } }
    }
    private fun homeJs(js: String) { if (homeReady) home.evaluateJavascript(js, null) }
    private fun pushHome() {
        val d = resources.displayMetrics.density
        homeJs("dwInsets(${(insetTop / d).toInt()},${(barH / d).toInt()});dwAccent('${Dw.hex(Dw.vio)}','${Dw.hex(Dw.mag)}','${Dw.hex(Dw.pink)}');dwAnim('${Dw.anim}');dwTabs(${tabs.size});dwShape('${store.center}')")
    }

    /* ===================== Leiste + Vorschläge ===================== */
    private fun wireBar() {
        val inp = bar.pill.input
        bar.home.pressable { goHome() }
        bar.tabs.pressable { openSwitcher() }
        bar.menu.pressable { hideKeyboard(); menu.show() }
        bar.pill.shield.pressable { toast("🛡 ${active?.blocked?.get() ?: 0} Werbe- und Tracker-Anfragen blockiert") }
        inp.setOnFocusChangeListener { _, f ->
            bar.pill.focused = f
            if (f) { bar.pill.boost += 400f; inp.post { inp.selectAll() } ; Haptic.tick(inp) }
            else { suggest.hide(); updateBar() }
            bar.pill.animate().scaleX(if (f) 1.02f else 1f).scaleY(if (f) 1.06f else 1f).setDuration(500).setInterpolator(Spring()).start()
        }
        inp.setOnEditorActionListener { _, id, ev ->
            if (id == EditorInfo.IME_ACTION_GO || ev?.keyCode == KeyEvent.KEYCODE_ENTER) {
                val q = inp.text.toString()
                fire()
                if (Calc.tryCalc(q) != null) { hideKeyboard(); calc.show(q) } else { go(q); inp.clearFocus() }
                true
            } else false
        }
        inp.addTextChangedListener(object : android.text.TextWatcher {
            override fun beforeTextChanged(s: CharSequence?, a: Int, b: Int, c: Int) {}
            override fun onTextChanged(s: CharSequence?, a: Int, b: Int, c: Int) {}
            override fun afterTextChanged(s: android.text.Editable?) { if (inp.hasFocus()) suggestFor(s?.toString() ?: "") }
        })
    }

    private fun fire() {
        val r = IntArray(2); bar.pill.getLocationInWindow(r)
        topFx.burst(r[0] + bar.pill.width / 2f, r[1] + bar.pill.height / 2f, 90, 11f)
        bar.pill.animate().scaleX(0.94f).scaleY(0.9f).setDuration(90).withEndAction { bar.pill.animate().scaleX(1f).scaleY(1f).setDuration(600).setInterpolator(Spring()).start() }.start()
    }

    private fun suggestFor(q: String) {
        val seq = ++suggestSeq
        val text = q.trim()
        if (text.isEmpty()) { suggest.hide(); return }
        val items = ArrayList<Triple<String, String, String>>()
        Calc.tryCalc(text)?.let { items.add(Triple("=", "= " + Calc.format(it), "rechner · kopieren")) }
        val sc = Search.shortcutOf(text)
        val isUrl = !text.contains(' ') && Search.resolve(text, store.engine)?.let { !it.contains(Search.engineName(store.engine).lowercase()) && !it.contains("?q=") && !it.contains("query=") } == true
        items.add(Triple(if (sc != null) "◉" else if (isUrl) "◎" else "⌕", text, if (sc != null) Search.SHORTCUTS.getValue(sc).first else if (isUrl) "öffnen" else Search.engineName(store.engine)))
        for ((u, title) in store.history()) {
            if (items.size >= 4) break
            if (u.contains(text, true) || title.contains(text, true)) items.add(Triple("↺", if (title.isNotEmpty()) title else u, "verlauf"))
        }
        suggest.show(text, items)
        if (isUrl || sc != null) return
        thread(isDaemon = true) {
            Thread.sleep(110)
            if (seq != suggestSeq) return@thread
            val more = Search.suggest(text)
            ui.post {
                if (seq != suggestSeq || !bar.pill.input.hasFocus()) return@post
                val all = ArrayList(items)
                for (m in more) if (all.size < 7 && all.none { it.second.equals(m, true) }) all.add(Triple("⌕", m, ""))
                suggest.show(text, all)
            }
        }
    }

    private fun pickSuggestion(text: String) {
        if (text.startsWith("= ")) {
            val r = text.removePrefix("= ")
            Calc.copy(this, r); Haptic.play("fire"); toast("Ergebnis kopiert: $r")
            return
        }
        val hit = store.history().firstOrNull { it.second == text }
        fire()
        bar.pill.input.clearFocus()
        go(hit?.first ?: text)
    }

    private fun updateBar() {
        val t = active ?: return
        if (!bar.pill.input.hasFocus()) {
            val sq = SearchProxy.queryOf(t.url)
            val shown = if (t.home) "" else sq ?: SearchProxy.labelOf(t.url) ?: (Uri.parse(t.url).host?.removePrefix("www.") ?: t.url)
            bar.pill.input.setText(shown)
        }
        bar.home.lit = t.home
        bar.progress = if (t.home) 0f else t.progress / 100f
        updateShield(t.blocked.get())
    }
    private fun updateShield(n: Int) {
        val t = active ?: return
        val sh = bar.pill.shield
        if (t.home || !adblockOn || n == 0) { sh.visibility = View.GONE; return }
        val was = sh.visibility == View.VISIBLE
        sh.visibility = View.VISIBLE; sh.text = "🛡 $n"
        if (!was && Dw.on) { sh.scaleX = 0.3f; sh.scaleY = 0.3f; sh.animate().scaleX(1f).scaleY(1f).setDuration(600).setInterpolator(Spring()).start() }
    }

    private fun hideKeyboard() {
        (getSystemService(INPUT_METHOD_SERVICE) as InputMethodManager).hideSoftInputFromWindow(root.windowToken, 0)
        bar.pill.input.clearFocus()
    }

    private fun goHome() {
        val t = active ?: return
        if (t.home) { homeJs("dwIntro()"); return }
        t.thumb = snapshot(t)
        t.home = true
        activate(t, reveal = false)
        homeJs("dwClear();dwIntro()")
    }

    /* ===================== Tab-Übersicht ===================== */
    private fun openSwitcher() {
        hideKeyboard()
        active?.let { it.thumb = snapshot(it) }
        switcher.show(tabs.map { t ->
            val host = if (t.home) "DULIDAN://START" else Uri.parse(t.url).host?.removePrefix("www.") ?: ""
            Card(t.id, if (t.home) "Neuer Tab" else t.title.ifEmpty { host }, host, t.thumb ?: if (t.home) homeThumb() else null, t == active)
        })
        Haptic.play("fire")
    }

    /* ===================== Menü ===================== */
    private fun menuAction(key: String) {
        val t = active
        when (key) {
            "new" -> newTab(null)
            "tabs" -> openSwitcher()
            "reload" -> t?.web?.reload()
            "home" -> goHome()
            "close" -> t?.let { closeTab(it) }
            "share" -> if (t != null && !t.home) startActivity(Intent.createChooser(Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, t.url), "Teilen"))
            "desktop" -> t?.web?.let { w ->
                t.desktop = !t.desktop
                w.settings.userAgentString = if (t.desktop) "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36" else null
                if (!t.desktop) w.settings.userAgentString = w.settings.userAgentString.replace("; wv", "").replace(Regex(" Version/\\d+(\\.\\d+)*"), "")
                w.reload(); toast(if (t.desktop) "Desktop-Version" else "Mobile Version")
            }
            "boot" -> playBoot()
            "calc" -> calc.show()
            "maps" -> go(SearchProxy.MAPS)
            "traffic" -> go(SearchProxy.MAPS + "?layer=verkehr")
            "translate" -> go(SearchProxy.TRANSLATE)
            "account" -> go(SearchProxy.ACCOUNT)
            "time" -> openTime()
            "together" -> openTogether()
            "remote" -> openRemote()
            "friends" -> active?.let { navigate(it, SearchProxy.FRIENDS) } ?: newTab(SearchProxy.FRIENDS)
            "wrapped" -> openWrapped()
            "bookmark" -> if (t != null && !t.home && t.url.startsWith("http")) { Haptic.play("fire"); toast(if (store.toggleBookmark(t.url, t.title)) "★ Lesezeichen gesetzt" else "Lesezeichen entfernt") } else toast("Erst eine Seite öffnen")
            "widget" -> if (!SearchWidget.pin(this)) toast("Startbildschirm lange drücken → Widgets → Dulidan Suche")
            "fwd" -> t?.web?.let { if (it.canGoForward()) it.goForward() }
            "copy" -> if (t != null && !t.home) { Calc.copy(this, t.url); toast("Link kopiert") }
            "update" -> { toast("Suche nach Updates …"); updater.check(force = true) }
            "engine" -> toast("Suchmaschine: ${Search.engineName(store.engine)}")
            "accent" -> { bar.pill.resetShader(); bar.invalidate(); homeThumbCache = null; pushHome(); SearchWidget.refresh(this) }
            "widget-color" -> SearchWidget.refresh(this)
            "accent-live" -> { bar.pill.resetShader(); bar.invalidate(); homeThumbCache = null; pushHome() }
            "center" -> { pushHome(); if (active?.home == false) goHome() }
            "anim" -> { pushHome(); toast("Animationen: ${Dw.anim.uppercase()}") }
            "adblock" -> { adblockOn = store.adblock; updateBar(); toast("Werbeblocker: ${if (adblockOn) "AN" else "AUS"}") }
        }
    }

    private fun toast(msg: String) = toaster.show(msg)

    /* ===================== Zeitreise ===================== */
    /* Nach dem Laden kurz warten (Bilder, Preise), dann einen Stand aufnehmen – nur sichtbare Tabs, nie während der Zeitreise */
    private fun scheduleRecord(t: Tab, url: String) {
        if (!TimeTravel.recordable(url)) return
        val seq = ++t.recSeq
        ui.postDelayed({
            val w = t.web ?: return@postDelayed
            if (seq != t.recSeq || t.url != url || t != active || t.home || w.visibility != View.VISIBLE || timeLayer != null) return@postDelayed
            w.evaluateJavascript(TimeTravel.READ) { res ->
                val o = readResult(res) ?: return@evaluateJavascript
                if (t.url != url || t.web != w) return@evaluateJavascript
                val text = o.optString("text"); val y = o.optInt("y"); val h = o.optInt("h")
                if (!TimeTravel.needsShot(url, text, y)) return@evaluateJavascript
                val b = pageShot(w, 720) ?: return@evaluateJavascript
                val title = t.title
                thread(isDaemon = true) { TimeTravel.store(url, title, text, y, h, jpeg(b, 72)) }
            }
        }, 2500)
    }
    /* evaluateJavascript liefert den String noch einmal als JSON verpackt */
    private fun readResult(res: String?): org.json.JSONObject? = try {
        if (res == null || res == "null") null else org.json.JSONObject(org.json.JSONArray("[$res]").getString(0))
    } catch (_: Exception) { null }
    private fun pageShot(v: View, maxW: Int): Bitmap? {
        if (v.width <= 0 || v.height <= 0) return null
        return try {
            val s = (maxW.toFloat() / v.width).coerceAtMost(1f)
            val b = Bitmap.createBitmap((v.width * s).toInt().coerceAtLeast(1), (v.height * s).toInt().coerceAtLeast(1), Bitmap.Config.ARGB_8888)
            val c = Canvas(b); c.scale(s, s); v.draw(c); b
        } catch (_: Throwable) { null }
    }
    private fun jpeg(b: Bitmap, q: Int): ByteArray = java.io.ByteArrayOutputStream().use { b.compress(Bitmap.CompressFormat.JPEG, q, it); it.toByteArray() }

    private fun openTime() {
        if (timeLayer != null) return
        val t = active
        val w = t?.web
        if (t == null || t.home || w == null || !t.url.startsWith("http")) { toast("Zeitreise geht auf Webseiten – öffne erst eine Seite"); return }
        val url = TimeTravel.realUrl(t.url)
        Haptic.play("fire")
        w.evaluateJavascript(TimeTravel.READ) { res ->
            val o = readResult(res)
            val b = pageShot(w, 900)
            if (o == null || b == null) { toast("Zeitreise ging gerade nicht"); return@evaluateJavascript }
            val opened = System.currentTimeMillis(); val title = t.title
            thread(isDaemon = true) {
                val shot = jpeg(b, 80)
                ui.post {
                    if (active != t || timeLayer != null) return@post
                    TimeTravel.session = TimeTravel.Session(url, title, o.optString("text"), shot, opened)
                    showTimeLayer()
                }
            }
        }
    }
    @SuppressLint("SetJavaScriptEnabled")
    private fun showTimeLayer() {
        hideKeyboard()
        val v = WebView(this)
        v.setBackgroundColor(Dw.BG)
        v.settings.javaScriptEnabled = true
        v.isVerticalScrollBarEnabled = false; v.overScrollMode = View.OVER_SCROLL_NEVER
        v.webViewClient = object : WebViewClient() {
            /* Die Ebene navigiert nirgendwohin */
            override fun shouldOverrideUrlLoading(view: WebView, r: WebResourceRequest) = true
            /* Nur eigene Dateien und /api/time – nichts aus dem Netz */
            override fun shouldInterceptRequest(view: WebView, r: WebResourceRequest): WebResourceResponse? {
                val u = r.url
                val empty = WebResourceResponse("text/plain", "utf-8", 404, "Not Found", emptyMap(), ByteArrayInputStream(ByteArray(0)))
                if (u.scheme != "https" || u.host != SearchProxy.HOST) return empty
                val path = u.path ?: "/"
                if (path.startsWith("/api/time")) {
                    val trusted = r.requestHeaders.entries.firstOrNull { it.key.equals("x-dw", true) }?.value == "1"
                    return TimeTravel.handle(path, { u.getQueryParameter(it) }, trusted) { ui.post(it) }
                }
                val file = path.removePrefix("/")
                if (file.contains("..") || !(file.startsWith("time/") || file.startsWith("search/fonts/"))) return empty
                val type = when (file.substringAfterLast('.')) { "html" -> "text/html"; "css" -> "text/css"; "js" -> "text/javascript"; "woff2" -> "font/woff2"; else -> "application/octet-stream" }
                return try { WebResourceResponse(type, if (type.startsWith("text/")) "utf-8" else null, assets.open(file)) } catch (_: Exception) { empty }
            }
            override fun onRenderProcessGone(view: WebView, d: android.webkit.RenderProcessGoneDetail): Boolean { closeTime(); return true }
        }
        val d = resources.displayMetrics.density
        v.loadUrl("https://${SearchProxy.HOST}/time/index.html?top=${(insetTop / d).toInt()}&bot=${(insetBottom / d).toInt()}&anim=${Dw.anim}")
        root.addView(v, root.indexOfChild(topFx), FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
        timeLayer = v
    }
    private fun closeTime() {
        val v = timeLayer ?: return
        timeLayer = null
        root.removeView(v); v.destroy()
        TimeTravel.session = null
    }

    /* ===================== Zusammen surfen ===================== */
    /* Eigene Ebene (shared/together/) hält den Raum über Supabase Realtime, auch unsichtbar. Der aktive Tab bekommt
       together/agent.js (Zeiger, Video, Scroll); was er meldet, holt die App alle 100 ms ab und reicht es an die Ebene. */
    private val tgAgent by lazy { try { assets.open("together/agent.js").bufferedReader().use { it.readText() } } catch (_: Exception) { "" } }
    private val tgPoll = object : Runnable {
        override fun run() {
            if (!Together.inRoom) return
            val w = active?.takeIf { !it.home }?.web
            w?.evaluateJavascript("window.__dwT?__dwT.drain():''") { res ->
                if (res != null && res.length > 2 && res != "null") tgLayer?.evaluateJavascript("window.dwFromTab&&dwFromTab($res)", null)
            }
            ui.postDelayed(this, 100)
        }
    }
    private fun openTogether() {
        hideKeyboard()
        val v = tgLayer ?: makeTogether()
        v.visibility = View.VISIBLE
        v.alpha = 0f; v.translationY = 60f
        v.animate().alpha(1f).translationY(0f).setDuration(380).setInterpolator(Spring(7f, 9f)).start()
        v.evaluateJavascript("window.dwShow&&dwShow()", null)
        Haptic.play("fire")
    }
    private fun hideTogether() {
        val v = tgLayer ?: return
        if (!Together.inRoom) { tgLayer = null; root.removeView(v); v.destroy(); return }
        v.visibility = View.GONE
    }
    /* Aktuellen Tab an den Raum melden und den Agenten einsetzen (idempotent) */
    private fun tgArm() {
        noteAct()
        if (!Together.inRoom) return
        val t = active
        val web = t?.web
        val real = t != null && !t.home && web != null && t.url.startsWith("http")
        val info = JSONObject().put("url", if (real) t!!.url else "").put("title", if (real) t!!.title else "")
        tgLayer?.evaluateJavascript("window.dwTab&&dwTab($info)", null)
        if (real && tgAgent.isNotEmpty()) {
            web!!.settings.mediaPlaybackRequiresUserGesture = false
            web.evaluateJavascript("$tgAgent\n;window.__dwT&&__dwT.start();0", null)
        }
    }
    inner class TgBridge {
        @JavascriptInterface fun me(): String = Account.me().toString()
        @JavascriptInterface fun config(): String = Account.serverConfig().toString()
        @JavascriptInterface fun toTab(json: String) {
            if (!json.startsWith("[")) return
            ui.post { active?.takeIf { !it.home }?.web?.evaluateJavascript("window.__dwT&&__dwT.apply($json)", null) }
        }
        @JavascriptInterface fun state(json: String) {
            val o = try { JSONObject(json) } catch (_: Exception) { return }
            ui.post {
                val was = Together.inRoom
                Together.inRoom = o.optString("code").isNotEmpty() || o.optBoolean("live")
                val code = o.optString("code").replace("-", "")
                if (code.isNotEmpty() && code != Together.code) store.bump("rooms")
                Together.code = if (Together.inRoom) code else ""
                noteAct()
                if (Together.inRoom && !was) { ui.removeCallbacks(tgPoll); ui.post(tgPoll); tgArm() }
                if (!Together.inRoom && was) {
                    ui.removeCallbacks(tgPoll)
                    active?.web?.evaluateJavascript("window.__dwT&&__dwT.stop()", null)
                }
            }
        }
        @JavascriptInterface fun nav(url: String) {
            if (!url.startsWith("https://") && !url.startsWith("http://")) return
            ui.post { val t = active; if (t != null) navigate(t, url) else newTab(url) }
        }
        @JavascriptInterface fun hide() { ui.post { hideTogether() } }
        @JavascriptInterface fun haptic() { ui.post { Haptic.play("tap") } }
        @JavascriptInterface fun toast(msg: String) { ui.post { toast(msg.take(80)) } }
        @JavascriptInterface fun openAccount() { ui.post { hideTogether(); active?.let { navigate(it, SearchProxy.ACCOUNT) } ?: newTab(SearchProxy.ACCOUNT) } }
    }
    @SuppressLint("SetJavaScriptEnabled", "JavascriptInterface")
    private fun makeTogether(join: String = ""): WebView {
        val v = WebView(this)
        v.setBackgroundColor(Dw.BG)
        v.settings.javaScriptEnabled = true
        v.isVerticalScrollBarEnabled = false; v.overScrollMode = View.OVER_SCROLL_NEVER
        v.addJavascriptInterface(TgBridge(), "DwT")       /* nur in dieser Ebene, nie in Tabs */
        v.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(view: WebView, r: WebResourceRequest) = true
            /* Nur eigene Dateien; der Realtime-WebSocket läuft daran vorbei direkt zum Konto-Server */
            override fun shouldInterceptRequest(view: WebView, r: WebResourceRequest): WebResourceResponse? {
                val u = r.url
                val empty = WebResourceResponse("text/plain", "utf-8", 404, "Not Found", emptyMap(), ByteArrayInputStream(ByteArray(0)))
                if (u.scheme != "https" || u.host != SearchProxy.HOST) return empty
                val file = (u.path ?: "/").removePrefix("/")
                if (file.contains("..") || !(file.startsWith("together/") || file.startsWith("search/fonts/"))) return empty
                val type = when (file.substringAfterLast('.')) { "html" -> "text/html"; "css" -> "text/css"; "js" -> "text/javascript"; "woff2" -> "font/woff2"; else -> "application/octet-stream" }
                return try { WebResourceResponse(type, if (type.startsWith("text/")) "utf-8" else null, assets.open(file)) } catch (_: Exception) { empty }
            }
            override fun onRenderProcessGone(view: WebView, d: android.webkit.RenderProcessGoneDetail): Boolean {
                tgLayer = null; root.removeView(view); view.destroy()
                Together.inRoom = false; ui.removeCallbacks(tgPoll)
                toast("Zusammen surfen wurde beendet"); return true
            }
        }
        val d = resources.displayMetrics.density
        v.loadUrl("https://${SearchProxy.HOST}/together/index.html?top=${(insetTop / d).toInt()}&bot=${(insetBottom / d).toInt()}&anim=${Dw.anim}" + (if (join.isNotEmpty()) "&join=$join" else ""))
        root.addView(v, root.indexOfChild(topFx), FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
        tgLayer = v
        return v
    }

    /* ===================== Handy-Fernbedienung ===================== */
    /* Eigene Ebene (shared/remote/) steuert Dulidan Web am PC. Brücke DwR nur dort. Der Schlüssel (rk) kommt aus dem Konto
       und verlässt das Gerät nur als Grundlage für Kanalname und Verschlüsselung in der Ebene, nie zum Server. */
    inner class RmBridge {
        @JavascriptInterface fun me(): String = Account.me().put("device", (Build.MODEL ?: "Handy").take(30)).toString()
        @JavascriptInterface fun config(): String = Account.serverConfig().toString()
        @JavascriptInterface fun key(): String = Account.remoteKey()
        @JavascriptInterface fun haptic() { ui.post { Haptic.play("tap") } }
        @JavascriptInterface fun toast(msg: String) { ui.post { toast(msg.take(80)) } }
        @JavascriptInterface fun close() { ui.post { closeRemote() } }
        @JavascriptInterface fun openAccount() { ui.post { closeRemote(); active?.let { navigate(it, SearchProxy.ACCOUNT) } ?: newTab(SearchProxy.ACCOUNT) } }
    }
    @SuppressLint("SetJavaScriptEnabled", "JavascriptInterface")
    private fun openRemote() {
        hideKeyboard()
        if (rmLayer != null) return
        val v = WebView(this)
        v.setBackgroundColor(Dw.BG)
        v.settings.javaScriptEnabled = true
        v.isVerticalScrollBarEnabled = false; v.overScrollMode = View.OVER_SCROLL_NEVER
        v.addJavascriptInterface(RmBridge(), "DwR")       /* nur in dieser Ebene, nie in Tabs */
        v.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(view: WebView, r: WebResourceRequest) = true
            /* Nur eigene Dateien; der Realtime-WebSocket läuft daran vorbei direkt zum Konto-Server */
            override fun shouldInterceptRequest(view: WebView, r: WebResourceRequest): WebResourceResponse? {
                val u = r.url
                val empty = WebResourceResponse("text/plain", "utf-8", 404, "Not Found", emptyMap(), ByteArrayInputStream(ByteArray(0)))
                if (u.scheme != "https" || u.host != SearchProxy.HOST) return empty
                val file = (u.path ?: "/").removePrefix("/")
                if (file.contains("..") || !(file.startsWith("remote/") || file.startsWith("search/fonts/"))) return empty
                val type = when (file.substringAfterLast('.')) { "html" -> "text/html"; "css" -> "text/css"; "js" -> "text/javascript"; "woff2" -> "font/woff2"; else -> "application/octet-stream" }
                return try { WebResourceResponse(type, if (type.startsWith("text/")) "utf-8" else null, assets.open(file)) } catch (_: Exception) { empty }
            }
            override fun onRenderProcessGone(view: WebView, d: android.webkit.RenderProcessGoneDetail): Boolean {
                rmLayer = null; root.removeView(view); view.destroy(); return true
            }
        }
        val d = resources.displayMetrics.density
        v.loadUrl("https://${SearchProxy.HOST}/remote/index.html?top=${(insetTop / d).toInt()}&bot=${(insetBottom / d).toInt()}&anim=${Dw.anim}")
        root.addView(v, root.indexOfChild(topFx), FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
        rmLayer = v
        v.alpha = 0f; v.translationY = 60f
        v.animate().alpha(1f).translationY(0f).setDuration(380).setInterpolator(Spring(7f, 9f)).start()
        Haptic.play("fire")
    }
    private fun closeRemote() {
        val v = rmLayer ?: return
        rmLayer = null
        v.evaluateJavascript("window.dwStop&&dwStop()", null)
        hideKeyboard()
        v.animate().alpha(0f).translationY(60f).setDuration(220).withEndAction { root.removeView(v); v.destroy() }.start()
    }

    /* ===================== Freunde ===================== */
    /* Raum und (nur mit Einstellung „alles“, in Friends.kt geprüft) Seite des aktiven Tabs für den Online-Status */
    private fun noteAct() {
        val t = active
        val real = t != null && !t.home && t.url.startsWith("http")
        val host = if (real) (try { Uri.parse(t!!.url).host?.removePrefix("www.") } catch (_: Exception) { null } ?: "") else ""
        actInfo = JSONObject().put("room", Together.code).put("host", host).put("title", if (real) t!!.title else "")
    }
    /* „Beitreten“ in der Freunde-Liste: Zusammen-Ebene öffnen und dem Raum beitreten */
    private fun joinRoom(code: String) {
        if (!Regex("^[A-Z2-9]{7}$").matches(code)) return
        val existing = tgLayer
        if (existing == null) { makeTogether(code); openTogether() }
        else { openTogether(); existing.evaluateJavascript("window.dwJoin&&dwJoin('$code')", null) }
    }

    /* ===================== Wrapped ===================== */
    /* Eigene Ebene (shared/wrapped/) mit Brücke DwW nur dort: Daten holen, Karte speichern/teilen, schließen */
    inner class WrBridge {
        @JavascriptInterface fun data(): String = Wrapped.data(store).toString()
        @JavascriptInterface fun save(dataUrl: String): String {
            val uri = Wrapped.save(this@MainActivity, dataUrl)
            ui.post { toast(if (uri != null) "Gespeichert in Bilder › Dulidan" else if (Build.VERSION.SDK_INT < 29) "Speichern geht ab Android 10" else "Speichern ging nicht") }
            return if (uri != null) "ok" else ""
        }
        @JavascriptInterface fun share(dataUrl: String) {
            val uri = Wrapped.save(this@MainActivity, dataUrl)
            ui.post {
                if (uri == null) { toast("Teilen ging nicht"); return@post }
                startActivity(Intent.createChooser(Intent(Intent.ACTION_SEND).setType("image/png").putExtra(Intent.EXTRA_STREAM, uri).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION), "Wrapped teilen"))
            }
        }
        @JavascriptInterface fun close() { ui.post { closeWrapped() } }
        @JavascriptInterface fun haptic() { ui.post { Haptic.play("tap") } }
    }
    @SuppressLint("SetJavaScriptEnabled", "JavascriptInterface")
    private fun openWrapped() {
        if (wrLayer != null) return
        hideKeyboard()
        Haptic.play("fire")
        val v = WebView(this)
        v.setBackgroundColor(Dw.BG)
        v.settings.javaScriptEnabled = true
        v.isVerticalScrollBarEnabled = false; v.overScrollMode = View.OVER_SCROLL_NEVER
        v.addJavascriptInterface(WrBridge(), "DwW")       /* nur in dieser Ebene, nie in Tabs */
        v.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(view: WebView, r: WebResourceRequest) = true
            /* Nur eigene Dateien (wrapped/ + Schriften + Favicons aus dem Verlauf gibt es hier nicht), nichts aus dem Netz */
            override fun shouldInterceptRequest(view: WebView, r: WebResourceRequest): WebResourceResponse? {
                val u = r.url
                val empty = WebResourceResponse("text/plain", "utf-8", 404, "Not Found", emptyMap(), ByteArrayInputStream(ByteArray(0)))
                if (u.scheme != "https" || u.host != SearchProxy.HOST) return empty
                val file = (u.path ?: "/").removePrefix("/")
                if (file.contains("..") || !(file.startsWith("wrapped/") || file.startsWith("search/fonts/"))) return empty
                val type = when (file.substringAfterLast('.')) { "html" -> "text/html"; "css" -> "text/css"; "js" -> "text/javascript"; "woff2" -> "font/woff2"; else -> "application/octet-stream" }
                return try { WebResourceResponse(type, if (type.startsWith("text/")) "utf-8" else null, assets.open(file)) } catch (_: Exception) { empty }
            }
            override fun onRenderProcessGone(view: WebView, d: android.webkit.RenderProcessGoneDetail): Boolean { closeWrapped(); return true }
        }
        val d = resources.displayMetrics.density
        v.loadUrl("https://${SearchProxy.HOST}/wrapped/index.html?top=${(insetTop / d).toInt()}&bot=${(insetBottom / d).toInt()}&anim=${Dw.anim}")
        v.alpha = 0f
        root.addView(v, root.indexOfChild(topFx), FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
        v.animate().alpha(1f).setDuration(450).start()
        wrLayer = v
    }
    private fun closeWrapped() {
        val v = wrLayer ?: return
        wrLayer = null
        v.animate().alpha(0f).setDuration(300).withEndAction { root.removeView(v); v.destroy() }.start()
    }

    /* ===================== Updates ===================== */
    private fun onUpdate(s: Updater.State) {
        when (s) {
            is Updater.State.Available ->
                if (s.sameKey) updPill.show("✦ UPDATE ${s.name} · LADEN") { updater.download() }   /* Mobilfunk: erst fragen */
                /* Alter Einmal-Schlüssel: Android nimmt das Update nicht an, also ehrlich sagen und Download anbieten */
                else updPill.show("✦ NEUE VERSION ${s.name} · EINMAL NEU INSTALLIEREN") {
                    updPill.hide()
                    toast("Alte App deinstallieren, dann die neue APK öffnen – danach gehen Updates automatisch")
                    newTab("https://github.com/short1106/dasdfasfasf/releases/download/android-latest/DulidanWeb.apk")
                }
            is Updater.State.Loading -> updPill.show("LÄDT UPDATE ${s.percent}%") {}
            Updater.State.Installing -> { updPill.show("✦ INSTALLIERT UPDATE …") {}; ui.postDelayed({ updPill.hide() }, 30000) }
            Updater.State.NeedsPermission -> updPill.show("✦ UPDATE BEREIT · EINMAL ERLAUBEN") {
                toast("„Apps aus dieser Quelle zulassen“ einschalten, dann zurück – das Update lädt von selbst")
                updater.askPermission()
            }
            is Updater.State.Failed -> { updPill.hide(); toast(s.msg) }
        }
    }


    /* ===================== System ===================== */
    private fun handleIntent(i: Intent?) {
        i ?: return
        when (i.action) {
            Intent.ACTION_VIEW -> i.dataString?.let { if (it.startsWith("http")) newTab(it) }
            Intent.ACTION_WEB_SEARCH -> i.getStringExtra(SearchManager.QUERY)?.let { newTab(null, intro = false); go(it) }
            SearchWidget.ACTION_SEARCH -> { freshHome(); focusSearch() }
            SearchWidget.ACTION_CALC -> { closeOverlays(); calc.show() }
            SearchWidget.ACTION_VOICE -> {
                freshHome()
                val v = Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH)
                    .putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_WEB_SEARCH)
                    .putExtra(RecognizerIntent.EXTRA_LANGUAGE, "de-DE")
                    .putExtra(RecognizerIntent.EXTRA_PROMPT, "Sag, was du suchst")
                try { @Suppress("DEPRECATION") startActivityForResult(v, REQ_VOICE) } catch (_: ActivityNotFoundException) { toast("Keine Spracherkennung gefunden"); focusSearch() }
            }
        }
        i.action = null      /* nicht beim Drehen erneut auslösen */
    }
    /* Vom Widget: leerer Starttab statt die offene Seite zu überschreiben */
    private fun freshHome() {
        closeOverlays()
        if (active?.home != true) newTab(null, intro = false)
    }
    private fun closeOverlays() {
        if (switcher.visibility == View.VISIBLE) switcher.hide()
        if (menu.open) menu.hide()
        calc.hide()
    }
    private fun focusSearch() {
        val inp = bar.pill.input
        ui.postDelayed({
            inp.requestFocus()
            (getSystemService(INPUT_METHOD_SERVICE) as InputMethodManager).showSoftInput(inp, InputMethodManager.SHOW_IMPLICIT)
        }, 350)
    }
    override fun onNewIntent(i: Intent) { super.onNewIntent(i); handleIntent(i) }

    /* Zurück: erst Overlays schließen, dann in der Seite zurück, dann zur Startseite, dann App in den Hintergrund */
    private fun handleBack(): Boolean {
        when {
            fullView != null -> (active?.web?.webChromeClient as? ChromeClient)?.onHideCustomView()
            timeLayer != null -> timeLayer?.evaluateJavascript("window.dwBack?dwBack():0", null)
            wrLayer != null -> wrLayer?.evaluateJavascript("window.dwBack?dwBack():0", null)
            rmLayer != null -> rmLayer?.evaluateJavascript("window.dwBack?dwBack():0", null)
            tgLayer?.visibility == View.VISIBLE -> hideTogether()
            menu.open -> menu.hide()
            calc.open -> calc.hide()
            switcher.visibility == View.VISIBLE -> switcher.hide()
            suggest.visibility == View.VISIBLE -> { suggest.hide(); hideKeyboard() }
            active?.let { !it.home && it.web?.canGoBack() == true } == true -> active?.web?.goBack()
            active?.let { !it.home } == true -> goHome()
            else -> return false
        }
        return true
    }
    @Deprecated("Framework-Activity")
    override fun onBackPressed() { if (!handleBack()) moveTaskToBack(true) }

    override fun onPause() { super.onPause(); Friends.pause(); saveSession(); CookieManager.getInstance().flush(); homeJs("dwPause(true)"); bar.running = false }
    override fun onResume() {
        super.onResume(); bar.running = true; Account.later(1500); Friends.resume(); if (active?.home == true) homeJs("dwPause(false)")
        /* Beim Zurückkommen (z. B. nach dem Erlauben) wieder nach Updates schauen; intern höchstens alle 3 h */
        if (::updater.isInitialized) ui.postDelayed({ updater.check() }, 2500)
    }
    override fun onDestroy() { ui.removeCallbacks(tgPoll); tgLayer?.destroy(); rmLayer?.destroy(); wrLayer?.destroy(); timeLayer?.destroy(); for (t in tabs) t.web?.destroy(); home.destroy(); super.onDestroy() }

    private var geoPending: Pair<String, GeolocationPermissions.Callback>? = null
    override fun onRequestPermissionsResult(req: Int, perms: Array<out String>, res: IntArray) {
        super.onRequestPermissionsResult(req, perms, res)
        if (req != REQ_GEO) return
        val ok = res.any { it == android.content.pm.PackageManager.PERMISSION_GRANTED }
        geoPending?.let { (o, c) -> c.invoke(o, ok, false) }
        geoPending = null
        if (!ok) toast("Ohne Standort-Erlaubnis nimmt Maps den ungefähren Ort")
    }

    companion object { private const val REQ_FILE = 42; private const val REQ_VOICE = 43; private const val REQ_GEO = 44 }
}
