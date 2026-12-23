package com.dulidanstudios.web

/* Dulidan Web Android · Einstellungen, Sitzung (offene Tabs), Verlauf und Lesezeichen in SharedPreferences
   Geänderte Einstellungen, die das Dulidan-Konto abgleicht, bekommen einen Zeitstempel (setT) – außer sie kommen gerade vom Konto. */

import android.content.Context
import android.provider.Settings
import org.json.JSONArray
import org.json.JSONObject

class Store(ctx: Context) {
    private val p = ctx.getSharedPreferences("dw", Context.MODE_PRIVATE)

    /* Hat das System Animationen abgeschaltet, starten wir mit "aus" */
    private val systemNoAnim = try {
        Settings.Global.getFloat(ctx.contentResolver, Settings.Global.ANIMATOR_DURATION_SCALE, 1f) == 0f
    } catch (_: Exception) { false }

    var engine: String
        get() {
            /* Einmalig: alter Standard DuckDuckGo wird zur eigenen Ergebnisseite */
            if (!p.getBoolean("engineV2", false)) {
                val old = p.getString("engine", null)
                p.edit().putBoolean("engineV2", true).apply { if (old == null || old == "duckduckgo") putString("engine", "dulidan") }.apply()
            }
            return p.getString("engine", "dulidan") ?: "dulidan"
        }
        set(v) = p.edit().putString("engine", v).apply().also { touched() }
    var accent: String
        get() = p.getString("accent", "dulidan") ?: "dulidan"
        set(v) = p.edit().putString("accent", v).apply().also { touched() }
    /* Eigene Akzentfarbe aus dem Spektrum (accent = "custom") */
    var customColor: Int
        get() = p.getInt("customColor", 0xFFC020B8.toInt())
        set(v) = p.edit().putInt("customColor", v).apply().also { touched() }
    /* Objekt in der Mitte der Startseite: d, japan, blume, galaxie … */
    var center: String
        get() = p.getString("center", "d") ?: "d"
        set(v) = p.edit().putString("center", v).apply().also { touched() }
    /* Widget-Farbe: "app" (wie die App), ein Akzent oder "custom" */
    var widgetColor: String
        get() = p.getString("widgetColor", "app") ?: "app"
        set(v) = p.edit().putString("widgetColor", v).apply()
    var widgetCustom: Int
        get() = p.getInt("widgetCustom", 0xFF00B7FF.toInt())
        set(v) = p.edit().putInt("widgetCustom", v).apply()
    /* Drei Töne fürs Widget */
    fun widgetTones(): Triple<Int, Int, Int> = when (widgetColor) {
        "app" -> Dw.tonesOf(accent, customColor)
        "custom" -> Dw.tones(widgetCustom)
        else -> Dw.tonesOf(widgetColor, 0)
    }
    var anim: String
        get() = p.getString("anim", if (systemNoAnim) "aus" else "episch") ?: "episch"
        set(v) = p.edit().putString("anim", v).apply().also { touched() }
    var adblock: Boolean
        get() = p.getBoolean("adblock", true)
        set(v) = p.edit().putBoolean("adblock", v).apply()
    /* ===== Konto-Sync: Zeitstempel der Einstellungen ===== */
    @Volatile var fromRemote = false
    var onChange: (String) -> Unit = {}
    var setT: Long
        get() = p.getLong("setT", 0L)
        set(v) = p.edit().putLong("setT", v).apply()
    private fun touched() { if (!fromRemote) { setT = System.currentTimeMillis(); onChange("set") } }
    /* Unbekannte Felder vom PC (z. B. Design) bleiben erhalten, wenn das Handy seine Einstellungen hochlädt */
    var remoteSet: String
        get() = p.getString("remoteSet", "{}") ?: "{}"
        set(v) = p.edit().putString("remoteSet", v).apply()

    /* Kleine Jahres-Statistik für Wrapped (nur lokal): Tabs, Suchen, Räume. Neues Jahr → neuer Schlüssel. */
    @Synchronized fun bump(k: String) {
        val key = "stats_" + java.util.Calendar.getInstance().get(java.util.Calendar.YEAR)
        val o = try { JSONObject(p.getString(key, null) ?: "{}") } catch (_: Exception) { JSONObject() }
        if (!o.has("since")) o.put("since", System.currentTimeMillis())
        o.put(k, o.optInt(k) + 1)
        p.edit().putString(key, o.toString()).apply()
    }
    fun stats(year: Int): JSONObject = try { JSONObject(p.getString("stats_$year", null) ?: "{}") } catch (_: Exception) { JSONObject() }

    var booted: Boolean
        get() = p.getBoolean("booted", false)
        set(v) = p.edit().putBoolean("booted", v).apply()

    fun saveSession(urls: List<String>, active: Int) {
        p.edit().putString("session", JSONObject().put("tabs", JSONArray(urls)).put("active", active).toString()).apply()
    }
    fun session(): Pair<List<String>, Int>? = try {
        val o = JSONObject(p.getString("session", null) ?: return null)
        val a = o.getJSONArray("tabs")
        Pair((0 until a.length()).map { a.getString(it) }, o.optInt("active", 0))
    } catch (_: Exception) { null }

    /* Verlauf: [url, titel, zeit, anzahl] (ältere Einträge ohne Zeit/Anzahl werden weiter gelesen) */
    data class Visit(val url: String, val title: String, val t: Long, val n: Int)
    @Synchronized fun addHistory(url: String, title: String) {
        if (!url.startsWith("http")) return
        val all = visits()
        val prev = all.firstOrNull { it.url == url }
        val rest = all.filter { it.url != url }
        saveVisits(listOf(Visit(url, title.ifEmpty { prev?.title ?: "" }, System.currentTimeMillis(), (prev?.n ?: 0) + 1)) + rest.take(299))
        onChange("hist")
    }
    fun history(): List<Pair<String, String>> = visits().map { Pair(it.url, it.title) }
    fun visits(): List<Visit> = try {
        val a = JSONArray(p.getString("history", "[]"))
        (0 until a.length()).map { val e = a.getJSONArray(it); Visit(e.getString(0), e.optString(1), e.optLong(2, 0L), e.optInt(3, 1)) }
    } catch (_: Exception) { emptyList() }
    fun saveVisits(list: List<Visit>) {
        val a = JSONArray()
        for (v in list.take(300)) a.put(JSONArray().put(v.url).put(v.title).put(v.t).put(v.n))
        p.edit().putString("history", a.toString()).apply()
    }
    /* Verlauf von anderen Geräten einmischen: neuere Besuche gewinnen */
    @Synchronized fun mergeVisits(remote: List<Visit>) {
        val map = LinkedHashMap<String, Visit>()
        for (v in visits()) map[v.url] = v
        for (r in remote) { val o = map[r.url]; if (o == null || r.t > o.t) map[r.url] = Visit(r.url, r.title.ifEmpty { o?.title ?: "" }, r.t, maxOf(r.n, o?.n ?: 1)) }
        saveVisits(map.values.sortedByDescending { it.t })
    }

    /* ===== Lesezeichen: [{url, title, t}] ===== */
    data class Mark(val url: String, val title: String, val t: Long)
    fun bookmarks(): List<Mark> = try {
        val a = JSONArray(p.getString("bookmarks", "[]"))
        (0 until a.length()).map { val o = a.getJSONObject(it); Mark(o.getString("url"), o.optString("title"), o.optLong("t")) }
    } catch (_: Exception) { emptyList() }
    private fun saveMarks(list: List<Mark>) {
        val a = JSONArray()
        for (m in list) a.put(JSONObject().put("url", m.url).put("title", m.title).put("t", m.t))
        p.edit().putString("bookmarks", a.toString()).apply()
    }
    fun isBookmarked(url: String) = bookmarks().any { it.url == url }
    /* true = jetzt gesetzt, false = entfernt */
    @Synchronized fun toggleBookmark(url: String, title: String): Boolean {
        val all = bookmarks()
        val on = all.none { it.url == url }
        saveMarks(if (on) listOf(Mark(url, title.ifEmpty { url }, System.currentTimeMillis())) + all else all.filter { it.url != url })
        onChange("bm")
        return on
    }
    /* Vom Konto: Lesezeichen dazu (del = false) oder weg (del = true) */
    @Synchronized fun applyMarks(remote: List<Pair<Mark, Boolean>>) {
        val all = bookmarks().toMutableList()
        for ((m, del) in remote) {
            val i = all.indexOfFirst { it.url == m.url }
            if (del) { if (i >= 0) all.removeAt(i) } else if (i < 0) all.add(m) else if (m.title.isNotEmpty()) all[i] = all[i].copy(title = m.title)
        }
        saveMarks(all.sortedByDescending { it.t })
    }
}
