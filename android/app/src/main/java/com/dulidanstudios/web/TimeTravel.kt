package com.dulidanstudios.web

/* Dulidan Web Android · Zeitreise für Webseiten (wie main/timetravel.js am PC)
   Bei jedem Besuch (Seite fertig geladen) ein Stand: Foto (JPEG), Text, erster Preis, Lesestelle.
   Dazu Stände aus dem Internet Archive (Wayback-CDX). Die Oberfläche ist shared/time/ in einer eigenen Ebene;
   nur deren WebView beantwortet /api/time (TimeLayer), fremde Seiten in Tabs kommen nie an die Stände.
   Ablage: filesDir/timetravel/index.json + <schlüssel>/<zeit>.jpg|.txt · 40 Stände pro Adresse, 1500 insgesamt. */

import android.content.Context
import android.webkit.WebResourceResponse
import org.json.JSONArray
import org.json.JSONObject
import java.io.ByteArrayInputStream
import java.io.File
import java.io.FileInputStream
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder
import java.security.MessageDigest
import java.util.Calendar
import java.util.TimeZone
import java.util.concurrent.Executors

object TimeTravel {
    private const val PER_URL = 40
    private const val TOTAL = 1500
    private const val SAME_TEXT_GAP = 6 * 3600 * 1000L
    private const val WAYBACK = "https://web.archive.org"
    private lateinit var dir: File
    private var idx = JSONObject()
    private val io = Executors.newSingleThreadExecutor()
    private val lock = Any()

    /* Was gerade in der Ebene gezeigt wird (eine Zeitreise zur Zeit) */
    class Session(val url: String, val title: String, val text: String, val shot: ByteArray, val opened: Long)
    @Volatile var session: Session? = null
    /* Aktionen aus der Ebene, MainActivity führt sie im UI-Thread aus */
    var onOpen: (String) -> Unit = {}
    var onScroll: (Int) -> Unit = {}
    var onClose: () -> Unit = {}
    var onHaptic: () -> Unit = {}

    /* Liest Text, Lesestelle und Höhe aus der Seite (läuft nur lesend) */
    const val READ = "(function(){try{return JSON.stringify({text:document.body?document.body.innerText.slice(0,200000):'',y:Math.round(scrollY),h:document.documentElement.scrollHeight})}catch(e){return ''}})()"

    fun init(ctx: Context) {
        dir = File(ctx.filesDir, "timetravel").apply { mkdirs() }
        idx = try { JSONObject(File(dir, "index.json").readText()) } catch (_: Exception) { JSONObject() }
    }
    private fun save() {
        val s = synchronized(lock) { idx.toString() }
        io.execute { try { File(dir, "index.json.tmp").apply { writeText(s); renameTo(File(dir, "index.json")) } } catch (_: Exception) {} }
    }

    /* Adresse ohne #Anker, sonst wäre jeder Sprung eine neue Seite */
    /* Für Wrapped: Stände dieses Jahres und von wie vielen Seiten */
    fun yearStats(from: Long): Pair<Int, Int> = synchronized(lock) {
        var snaps = 0; var pages = 0
        for (k in idx.keys()) {
            val a = idx.optJSONObject(k)?.optJSONArray("snaps") ?: continue
            val n = (0 until a.length()).count { a.optJSONObject(it)?.optLong("t", 0L) ?: 0L >= from }
            snaps += n; if (n > 0) pages++
        }
        Pair(snaps, pages)
    }
    fun normUrl(u: String) = u.substringBefore('#')
    private fun sha1(s: String) = MessageDigest.getInstance("SHA-1").digest(s.toByteArray()).joinToString("") { "%02x".format(it) }
    private fun keyOf(u: String) = sha1(normUrl(u)).take(20)
    fun recordable(url: String) = url.startsWith("http") && !url.startsWith("$WAYBACK/") && !url.startsWith("https://${SearchProxy.HOST}/")
    /* Läuft der Tab gerade auf einer Archiv-Seite: die echte Adresse dahinter */
    fun realUrl(url: String): String =
        if (url.startsWith("$WAYBACK/web/")) Regex("/web/\\d{14}[a-z_]*/(https?://.+)$", RegexOption.IGNORE_CASE).find(url)?.groupValues?.get(1) ?: url else url

    /* Erster Preis im Text: 129,99 € · € 129,99 · $129.99 · 1.299,00 EUR (gleiche Regel wie am PC) */
    private val PRICE = Regex("(\\d{1,3}(?:\\.\\d{3})*,\\d{2}|\\d+,\\d{2}|\\d+)\\s?(€|EUR)|€\\s?(\\d{1,3}(?:\\.\\d{3})*(?:,\\d{2})?)|(\\$|USD)\\s?(\\d{1,3}(?:,\\d{3})*(?:\\.\\d{2})?)")
    fun priceOf(text: String): Pair<Double, String>? {
        val m = PRICE.find(text) ?: return null
        val g = m.groupValues
        return try {
            when {
                g[1].isNotEmpty() -> g[1].replace(".", "").replace(',', '.').toDouble() to "€"
                g[3].isNotEmpty() -> g[3].replace(".", "").replace(',', '.').toDouble() to "€"
                else -> g[5].replace(",", "").toDouble() to "$"
            }
        } catch (_: Exception) { null }
    }

    /* Schritt 1 (UI-Thread, billig): gleicher Text kurz danach → nur Lesestelle nachziehen, kein neues Foto nötig */
    fun needsShot(url: String, text: String, y: Int): Boolean {
        if (!::dir.isInitialized || !recordable(url)) return false
        synchronized(lock) {
            val e = idx.optJSONObject(keyOf(url)) ?: return true
            val snaps = e.optJSONArray("snaps") ?: return true
            val last = snaps.optJSONObject(snaps.length() - 1) ?: return true
            if (last.optString("hash") == sha1(text).take(16) && System.currentTimeMillis() - last.optLong("t") < SAME_TEXT_GAP) {
                last.put("y", y); last.put("seen", System.currentTimeMillis())
            } else return true
        }
        save(); return false
    }

    /* Schritt 2 (Hintergrund): Foto und Text ablegen */
    fun store(url: String, title: String, text: String, y: Int, h: Int, jpeg: ByteArray) = io.execute {
        val key = keyOf(url); val now = System.currentTimeMillis()
        try {
            val d = File(dir, key).apply { mkdirs() }
            File(d, "$now.jpg").writeBytes(jpeg); File(d, "$now.txt").writeText(text)
        } catch (_: Exception) { return@execute }
        val p = priceOf(text)
        synchronized(lock) {
            val e = idx.optJSONObject(key) ?: JSONObject().put("url", normUrl(url)).put("snaps", JSONArray()).also { idx.put(key, it) }
            val snaps = e.getJSONArray("snaps")
            snaps.put(JSONObject().put("t", now).put("title", title.take(200)).put("hash", sha1(text).take(16)).put("y", y).put("h", h)
                .put("price", p?.first ?: JSONObject.NULL).put("cur", p?.second ?: JSONObject.NULL))
            while (snaps.length() > PER_URL) { drop(key, snaps.getJSONObject(0).optLong("t")); snaps.remove(0) }
            prune()
        }
        save()
    }
    private fun drop(key: String, t: Long) { File(dir, "$key/$t.jpg").delete(); File(dir, "$key/$t.txt").delete() }
    /* Insgesamt zu viele: die ältesten Stände aller Seiten weg */
    private fun prune() {
        val all = ArrayList<Pair<Long, String>>()
        for (k in idx.keys()) idx.optJSONObject(k)?.optJSONArray("snaps")?.let { a -> for (i in 0 until a.length()) all.add(a.getJSONObject(i).optLong("t") to k) }
        if (all.size <= TOTAL) return
        all.sortBy { it.first }
        for ((t, k) in all.take(all.size - TOTAL)) {
            val a = idx.optJSONObject(k)?.optJSONArray("snaps") ?: continue
            for (i in a.length() - 1 downTo 0) if (a.getJSONObject(i).optLong("t") == t) a.remove(i)
            drop(k, t)
            if (a.length() == 0) { idx.remove(k); File(dir, k).deleteRecursively() }
        }
    }

    /* Beim Verlassen der Seite: wo du gerade liest, am letzten Stand dieser Adresse merken */
    fun leave(url: String, y: Int, h: Int) {
        if (!::dir.isInitialized || y <= 0) return
        synchronized(lock) {
            val a = idx.optJSONObject(keyOf(url))?.optJSONArray("snaps") ?: return
            val last = a.optJSONObject(a.length() - 1) ?: return
            last.put("y", y); if (h > 0) last.put("h", h)
        }
        save()
    }

    private fun snapsOf(url: String): JSONArray {
        val out = JSONArray()
        synchronized(lock) {
            val a = idx.optJSONObject(keyOf(url))?.optJSONArray("snaps") ?: return out
            for (i in 0 until a.length()) {
                val s = a.getJSONObject(i)
                out.put(JSONObject().put("t", s.optLong("t")).put("title", s.optString("title")).put("y", s.optInt("y")).put("h", s.optInt("h"))
                    .put("price", if (s.isNull("price")) JSONObject.NULL else s.optDouble("price")).put("cur", if (s.isNull("cur")) JSONObject.NULL else s.optString("cur")))
            }
        }
        return out
    }
    private fun forget(url: String) {
        val key = keyOf(url)
        synchronized(lock) { idx.remove(key) }
        File(dir, key).deleteRecursively(); save()
    }

    /* Internet Archive: höchstens ein Stand pro Tag, die letzten 200 */
    private val wbCache = HashMap<String, Pair<Long, JSONArray>>()
    private fun wayback(url: String): Any {
        val u = normUrl(url)
        synchronized(wbCache) { wbCache[u]?.let { if (System.currentTimeMillis() - it.first < 30 * 60000) return it.second } }
        return try {
            val q = "$WAYBACK/cdx/search/cdx?url=" + URLEncoder.encode(u, "UTF-8") + "&output=json&fl=timestamp,statuscode&filter=statuscode:200&collapse=timestamp:8&limit=-200"
            val c = URL(q).openConnection() as HttpURLConnection
            c.connectTimeout = 10000; c.readTimeout = 15000
            c.setRequestProperty("User-Agent", "DulidanWeb (Android; +https://github.com/short1106/dasdfasfasf)")
            val code = c.responseCode
            if (code != 200) { c.disconnect(); return JSONObject().put("error", if (code == 429) "Archiv bremst gerade" else "Archiv antwortet nicht ($code)") }
            val body = c.inputStream.bufferedReader().use { it.readText() }; c.disconnect()
            val rows = if (body.isBlank()) JSONArray() else JSONArray(body)
            val out = JSONArray()
            val cal = Calendar.getInstance(TimeZone.getTimeZone("UTC"))
            for (i in 1 until rows.length()) {
                val ts = rows.optJSONArray(i)?.optString(0) ?: continue
                if (!ts.matches(Regex("\\d{14}"))) continue
                cal.clear(); cal.set(ts.substring(0, 4).toInt(), ts.substring(4, 6).toInt() - 1, ts.substring(6, 8).toInt(), ts.substring(8, 10).toInt(), ts.substring(10, 12).toInt(), ts.substring(12, 14).toInt())
                out.put(JSONObject().put("ts", ts).put("t", cal.timeInMillis))
            }
            synchronized(wbCache) { wbCache[u] = System.currentTimeMillis() to out }
            out
        } catch (_: Exception) { JSONObject().put("error", "Archiv nicht erreichbar") }
    }
    fun waybackUrl(ts: String, url: String) = if (ts.matches(Regex("\\d{14}")) && url.startsWith("http")) "$WAYBACK/web/$ts/${normUrl(url)}" else null

    /* ===================== API für die Ebene (nur TimeLayer ruft das auf) ===================== */
    fun handle(path: String, q: (String) -> String?, trusted: Boolean, post: (Runnable) -> Unit): WebResourceResponse {
        val s = session ?: return status(410)
        when (path) {
            /* Bilder kann ein <img> nicht mit Header laden – sie sind aber nur in dieser Ebene erreichbar */
            "/api/time/now.jpg" -> return WebResourceResponse("image/jpeg", null, 200, "OK", mapOf("Cache-Control" to "no-store"), ByteArrayInputStream(s.shot))
            "/api/time/img" -> {
                val t = q("t")?.toLongOrNull() ?: return status(400)
                val f = File(dir, "${keyOf(s.url)}/$t.jpg")
                return if (f.isFile) WebResourceResponse("image/jpeg", null, 200, "OK", mapOf("Cache-Control" to "no-store"), FileInputStream(f)) else status(404)
            }
        }
        if (path != "/api/time" || !trusted) return status(403)
        val out: Any = when (q("op")) {
            "info" -> {
                val p = priceOf(s.text)
                JSONObject().put("url", s.url).put("title", s.title).put("opened", s.opened).put("snaps", snapsOf(s.url))
                    .put("now", JSONObject().put("text", s.text).put("price", if (p == null) JSONObject.NULL else JSONObject().put("v", p.first).put("c", p.second)))
            }
            "snap" -> {
                val t = q("t")?.toLongOrNull() ?: 0L
                val f = File(dir, "${keyOf(s.url)}/$t.txt")
                if (f.isFile) JSONObject().put("t", t).put("text", f.readText()) else JSONObject()
            }
            "wayback" -> wayback(s.url)
            "open" -> { val u = waybackUrl(q("ts") ?: "", s.url); if (u != null) post(Runnable { onOpen(u) }); JSONObject().put("ok", u != null) }
            "scroll" -> { val y = q("y")?.toIntOrNull() ?: 0; post(Runnable { onScroll(y) }); JSONObject().put("ok", true) }
            "forget" -> { forget(s.url); JSONObject().put("ok", true) }
            "close" -> { post(Runnable { onClose() }); JSONObject().put("ok", true) }
            "haptic" -> { post(Runnable { onHaptic() }); JSONObject().put("ok", true) }
            else -> return status(400)
        }
        return WebResourceResponse("application/json", "utf-8", 200, "OK", mapOf("Cache-Control" to "no-store"), ByteArrayInputStream(out.toString().toByteArray()))
    }
    private fun status(code: Int) = WebResourceResponse("text/plain", "utf-8", code, "Nope", emptyMap(), ByteArrayInputStream(ByteArray(0)))
}
