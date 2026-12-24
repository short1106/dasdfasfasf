package com.dulidanstudios.web

/* Dulidan Web Android · eigene Seiten unter https://dulidan.search/ (gleiche Dateien wie am Desktop, aus shared/)
   Ergebnisseite (search/), Dulidan Maps (maps/), Übersetzer (translate/), dazu Kartenbibliothek und Übersetzer-Engine (vendor/).
   API: /api/fetch holt nativ – nur von festen Quellen –, /api/mapconfig liefert die Kartenquelle, /api/model die Sprachpakete. */

import android.content.Context
import android.net.Uri
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import org.json.JSONObject
import java.io.ByteArrayInputStream
import java.io.FileInputStream
import java.net.HttpURLConnection
import java.net.URL

object SearchProxy {
    const val HOST = "dulidan.search"
    const val PAGE = "https://$HOST/search/index.html"
    const val MAPS = "https://$HOST/maps/index.html"
    const val TRANSLATE = "https://$HOST/translate/index.html"
    const val ACCOUNT = "https://$HOST/account/index.html"
    const val FRIENDS = "https://$HOST/friends/index.html"
    /* Gleiche Liste wie am Desktop (main.js PROXY_HOSTS) – nicht aufweichen */
    private val SOURCES = setOf("html.duckduckgo.com", "lite.duckduckgo.com", "duckduckgo.com", "de.wikipedia.org", "api.mymemory.translated.net",
        "photon.komoot.io", "routing.openstreetmap.de", "get.geojs.io",
        /* Sofort-Antworten der Ergebnisseite: Wetter, EZB-Kurse, Fußball, Formel 1 */
        "api.open-meteo.com", "geocoding-api.open-meteo.com", "api.frankfurter.dev", "api.openligadb.de", "api.jolpi.ca",
        /* Maps: News pro Land (GDELT) */
        "api.gdeltproject.org", "news.google.com",
        /* Maps: echte Flugzeuge (OpenSky) */
        "opensky-network.org",
        /* Maps: ISS, Erdbeben, Polarlicht, Stürme, Weltradio, Straßenbilder, Ländergrenzen (GitHub nur PATHS) */
        "api.wheretheiss.at", "earthquake.usgs.gov", "services.swpc.noaa.gov", "www.nhc.noaa.gov",
        "de1.api.radio-browser.info", "api.panoramax.xyz", "raw.githubusercontent.com")
    private val PATHS = mapOf("raw.githubusercontent.com" to listOf("/nvkelso/natural-earth-vector/master/geojson/ne_110m_admin_0_countries.geojson", "/aourednik/historical-basemaps/master/geojson/", "/iptv-org/iptv/master/streams/"))
    /* OSM-Dienste wollen eine ehrliche App-Kennung statt eines Browser-UA */
    private val OSM = setOf("photon.komoot.io", "routing.openstreetmap.de", "de1.api.radio-browser.info", "api.panoramax.xyz")
    private val FILES = listOf("search/", "maps/", "translate/", "account/", "friends/", "vendor/maplibre/", "vendor/bergamot/", "vendor/hls/")
    private val MIME = mapOf("html" to "text/html", "css" to "text/css", "js" to "text/javascript", "mjs" to "text/javascript", "json" to "application/json",
        "webp" to "image/webp", "woff2" to "font/woff2", "png" to "image/png", "svg" to "image/svg+xml", "wasm" to "application/wasm")
    private const val MAP_CONFIG = """{"tiles":"https://tiles.openfreemap.org/planet","glyphs":"https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf"}"""
    var ua = "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Mobile Safari/537.36"
    private var appUa: String? = null

    /* Für die Adressleiste: "Dulidan · begriff", "Maps · ort", "Übersetzer · text" statt der internen Adresse */
    fun queryOf(url: String?): String? {
        if (url == null || !url.startsWith(PAGE)) return null
        return try { Uri.parse(url).getQueryParameter("q") ?: "" } catch (_: Exception) { null }
    }
    fun labelOf(url: String?): String? {
        if (url == null) return null
        val (name, prefix) = when {
            url.startsWith(MAPS) -> "Maps" to MAPS
            url.startsWith(TRANSLATE) -> "Übersetzer" to TRANSLATE
            url.startsWith(ACCOUNT) -> return "Dulidan-Konto"
            url.startsWith(FRIENDS) -> return "Freunde"
            else -> return null
        }
        val q = try { Uri.parse(url).getQueryParameter("q") } catch (_: Exception) { null }
        return if (q.isNullOrBlank() || !url.startsWith(prefix)) name else "$name · $q"
    }

    fun handle(ctx: Context, r: WebResourceRequest): WebResourceResponse? {
        val u = r.url
        if (u.scheme != "https" || u.host != HOST) return null
        val path = u.path ?: "/"
        when (path) {
            "/api/fetch" -> return api(ctx, r)
            "/api/mapconfig" -> return json(MAP_CONFIG)
            "/api/model" -> return model(ctx, r)
            "/api/account" -> return account(r)
            "/api/friends" -> return friends(r)
            "/api/radio" -> return radio(ctx, r)
        }
        /* Nur die eigenen Seiten, die beiden Bibliotheken und den geteilten Rechner ausliefern */
        val file = path.removePrefix("/")
        if (file.contains("..") || !(file == "calc.js" || FILES.any { file.startsWith(it) })) return status(404)
        return try {
            val type = MIME[file.substringAfterLast('.', "")] ?: "application/octet-stream"
            WebResourceResponse(type, if (type.startsWith("text/") || type == "application/json") "utf-8" else null, ctx.assets.open(file)).apply {
                responseHeaders = mapOf("Cache-Control" to "no-cache")
            }
        } catch (_: Exception) { status(404) }
    }

    /* Eigener Header: fremde Seiten bräuchten dafür eine CORS-Vorabanfrage, die nie beantwortet wird */
    private fun trusted(r: WebResourceRequest) = r.requestHeaders.entries.firstOrNull { it.key.equals("x-dw", true) }?.value == "1"

    private fun api(ctx: Context, r: WebResourceRequest): WebResourceResponse {
        if (r.method != "GET" || !trusted(r)) return status(403)
        val target = try { URL(r.url.getQueryParameter("u") ?: "") } catch (_: Exception) { return status(400) }
        if (target.protocol != "https" || target.host !in SOURCES) return status(403)
        val only = PATHS[target.host]
        if (only != null && (target.path.contains("..") || only.none { target.path == it || (it.endsWith("/") && target.path.startsWith(it)) })) return status(403)
        val post = r.url.getQueryParameter("post")
        val out = JSONObject()
        try {
            val c = target.openConnection() as HttpURLConnection
            /* GDELT braucht für Länder-Abfragen oft länger */
            c.connectTimeout = 8000; c.readTimeout = if (target.host == "api.gdeltproject.org" || target.host == "api.openligadb.de" || target.host == "raw.githubusercontent.com") 25000 else 9000
            c.setRequestProperty("User-Agent", if (target.host in OSM) appUa(ctx) else ua)
            c.setRequestProperty("Accept-Language", "de-DE,de;q=0.9,en;q=0.6")
            if (target.host.endsWith("duckduckgo.com")) c.setRequestProperty("Referer", "https://duckduckgo.com/")
            if (post != null) {
                c.requestMethod = "POST"; c.doOutput = true
                c.setRequestProperty("Content-Type", "application/x-www-form-urlencoded")
                c.outputStream.use { it.write(post.toByteArray()) }
            }
            val code = c.responseCode
            val stream = if (code >= 400) c.errorStream else c.inputStream
            val body = stream?.bufferedReader()?.use { rd ->
                val sb = StringBuilder(); val buf = CharArray(16384)
                while (sb.length < 4 * 1024 * 1024) { val n = rd.read(buf); if (n < 0) break; sb.append(buf, 0, n) }
                sb.toString()
            } ?: ""
            c.disconnect()
            out.put("status", code).put("body", body)
        } catch (_: Exception) {
            out.put("status", 599).put("body", "")
        }
        return json(out.toString(), "no-store")
    }

    /* Dulidan-Konto (Account.kt): Daten kommen als Parameter b, weil die WebView POST-Inhalte nicht weiterreicht.
       Die Anfrage verlässt das Gerät nie, sie wird hier abgefangen. */
    private fun account(r: WebResourceRequest): WebResourceResponse {
        if (r.method != "GET" || !trusted(r)) return status(403)
        val b = try { JSONObject(r.url.getQueryParameter("b") ?: "{}") } catch (_: Exception) { JSONObject() }
        val out = try { Account.api(r.url.getQueryParameter("op") ?: "state", b) } catch (e: Exception) { JSONObject().put("ok", false).put("error", "Interner Fehler") }
        return json(out.toString(), "no-store")
    }

    /* Freunde (Friends.kt): wie das Konto, nur eigene Seiten mit x-dw, verlässt das Gerät nur als Supabase-Aufruf */
    private fun friends(r: WebResourceRequest): WebResourceResponse {
        if (r.method != "GET" || !trusted(r)) return status(403)
        val b = try { JSONObject(r.url.getQueryParameter("b") ?: "{}") } catch (_: Exception) { JSONObject() }
        val out = try { Friends.api(r.url.getQueryParameter("op") ?: "state", b) } catch (e: Exception) { JSONObject().put("ok", false).put("error", "Interner Fehler") }
        return json(out.toString(), "no-store")
    }

    /* Weltradio: http-Sender (ohne Verschlüsselung) darf die Seite nicht selbst laden. Wie am PC (radioRelay in main.js)
       holt die App die Adresse selbst bei Radio-Browser (nur die Sender-ID kommt von der Seite, keine freie Ziel-Adresse)
       und reicht nur Ton durch. ?probe=1 sagt der Seite, dass es den Durchreicher gibt. */
    private val RB_ID = Regex("^[0-9a-fA-F-]{36}$")
    private fun radio(ctx: Context, r: WebResourceRequest): WebResourceResponse {
        if (r.method != "GET") return status(403)
        if (r.url.getQueryParameter("probe") != null) return WebResourceResponse("text/plain", "utf-8", ByteArrayInputStream("ok".toByteArray()))
        val id = r.url.getQueryParameter("id") ?: ""
        if (!RB_ID.matches(id)) return status(400)
        return try {
            val info = URL("https://de1.api.radio-browser.info/json/stations/byuuid/$id").openConnection() as HttpURLConnection
            info.connectTimeout = 8000; info.readTimeout = 9000
            info.setRequestProperty("User-Agent", appUa(ctx))
            val arr = org.json.JSONArray(info.inputStream.bufferedReader().use { it.readText() })
            info.disconnect()
            val st = arr.optJSONObject(0) ?: return status(404)
            val target = st.optString("url_resolved").ifBlank { st.optString("url") }
            if (!target.startsWith("http://") && !target.startsWith("https://")) return status(404)
            var c = URL(target).openConnection() as HttpURLConnection
            c.connectTimeout = 8000; c.readTimeout = 20000
            c.instanceFollowRedirects = true
            c.setRequestProperty("User-Agent", appUa(ctx)); c.setRequestProperty("Icy-MetaData", "0")
            var code = c.responseCode
            /* http → https (oder umgekehrt) folgt HttpURLConnection nicht von selbst */
            var hops = 0
            while (code in 301..308 && hops++ < 4) {
                val loc = c.getHeaderField("Location") ?: break
                val next = URL(URL(c.url, loc).toString()); c.disconnect()
                if (next.protocol != "http" && next.protocol != "https") break
                c = next.openConnection() as HttpURLConnection
                c.connectTimeout = 8000; c.readTimeout = 20000
                c.setRequestProperty("User-Agent", appUa(ctx)); c.setRequestProperty("Icy-MetaData", "0")
                code = c.responseCode
            }
            val type = (c.contentType ?: "audio/mpeg").substringBefore(';').trim()
            /* nur Ton – keine Webseiten oder sonstigen Inhalte durchreichen */
            if (code !in 200..299 || !(type.startsWith("audio/") || type == "application/ogg" || type == "application/octet-stream")) { c.disconnect(); return status(502) }
            WebResourceResponse(type, null, 200, "OK", mapOf("Cache-Control" to "no-store"), c.inputStream)
        } catch (_: Exception) { status(502) }
    }

    /* Sprachpakete: einmal laden, Prüfsumme prüfen, in der App ablegen, danach offline (Models.kt) */
    private fun model(ctx: Context, r: WebResourceRequest): WebResourceResponse {
        if (r.method != "GET" || !trusted(r)) return status(403)
        val f = r.url.getQueryParameter("f") ?: ""
        if (f == "__installed") return json(Models.installed(ctx).toString(), "no-store")
        return try {
            val file = Models.get(ctx, f)
            WebResourceResponse("application/octet-stream", null, 200, "OK", mapOf("Cache-Control" to "no-store"), FileInputStream(file))
        } catch (e: Exception) {
            WebResourceResponse("text/plain", "utf-8", 502, "Bad Gateway", emptyMap(), ByteArrayInputStream((e.message ?: "Fehler").toByteArray()))
        }
    }

    private fun appUa(ctx: Context): String = appUa ?: run {
        val v = try { ctx.packageManager.getPackageInfo(ctx.packageName, 0).versionName } catch (_: Exception) { null } ?: "0.2"
        "DulidanWeb/$v (Android; +https://github.com/short1106/dasdfasfasf)".also { appUa = it }
    }
    private fun json(s: String, cache: String = "no-cache") =
        WebResourceResponse("application/json", "utf-8", ByteArrayInputStream(s.toByteArray())).apply { responseHeaders = mapOf("Cache-Control" to cache) }
    private fun status(code: Int) = WebResourceResponse("text/plain", "utf-8", code, if (code == 404) "Not Found" else "Forbidden", emptyMap(), ByteArrayInputStream(ByteArray(0)))
}
