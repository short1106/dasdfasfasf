package com.dulidanstudios.web

import android.content.Context
import android.os.Handler
import android.os.Looper
import org.json.JSONArray
import org.json.JSONObject
import java.util.concurrent.Executors
import java.util.concurrent.ScheduledFuture
import java.util.concurrent.TimeUnit

/* Dulidan Web · Friends.kt – Freunde + Online-Status am Handy (gleiches Protokoll wie main/friends.js, siehe supabase/KONTO.md §7)
   Aufbau: Einstellung (Sichtbarkeit) · Herzschlag (Zeile app=web-android, nur solange die App vorne ist) · Abruf (rpc dulidan_freunde)
   · Meldungen · Seiten-API für shared/friends/ (/api/friends über SearchProxy)
   Eigene App-Zeile „web-android“, damit Handy und PC sich nicht gegenseitig offline schreiben. */
object Friends {
    private const val APP = "web-android"
    private const val ONLINE_MS = 3 * 60 * 1000L
    private val APPS = mapOf("web" to "Dulidan Web", "web-android" to "Dulidan Web · Handy", "music" to "Dulidan Music", "works" to "Dulidan Works")
    private val ID = Regex("^[0-9a-fA-F-]{36}$")
    private val ROOM = Regex("^[A-Z2-9]{7}$")
    private lateinit var ctx: Context
    private val prefs by lazy { ctx.getSharedPreferences("dw_friends", Context.MODE_PRIVATE) }
    private val io = Executors.newSingleThreadScheduledExecutor()
    private val ui = Handler(Looper.getMainLooper())
    private var beatF: ScheduledFuture<*>? = null
    private var pollF: ScheduledFuture<*>? = null
    @Volatile private var data: JSONObject? = null
    @Volatile private var err = ""
    @Volatile private var lastAct = ""
    @Volatile private var first = true
    private val prev = HashMap<String, JSONObject>()

    /* Rückrufe in die Activity (Hauptthread) */
    var onNote: (String) -> Unit = {}
    var onJoin: (String) -> Unit = {}
    var onChange: () -> Unit = {}
    /* Was gerade passiert: {room, host, title} – kommt aus MainActivity (aktiver Tab, Raum) */
    @Volatile var activity: () -> JSONObject = { JSONObject() }

    val share: String get() = prefs.getString("share", "app") ?: "app"
    val online: Int get() = data?.optJSONArray("friends")?.let { a -> (0 until a.length()).count { a.getJSONObject(it).let { f -> f.optString("status") == "accepted" && f.optBoolean("online") } } } ?: 0
    val requests: Int get() = data?.optJSONArray("friends")?.let { a -> (0 until a.length()).count { a.getJSONObject(it).let { f -> f.optString("status") == "pending" && f.optString("dir") == "in" } } } ?: 0

    fun init(c: Context) {
        ctx = c.applicationContext
        /* Abmelden: vorher „off“ setzen, sonst stünden wir noch 3 Minuten als online da (läuft schon im Konto-Thread) */
        Account.beforeSignOut = { beatBlocking(true); data = null; first = true; synchronized(prev) { prev.clear() } }
    }

    /* Vorne: Herzschlag alle 60 s, Abruf alle 30 s, Aktivität alle 4 s vergleichen. Hinten: einmal „off“, alles anhalten. */
    @Synchronized fun resume() {
        if (!::ctx.isInitialized) return
        pause(false)
        beatF = io.scheduleWithFixedDelay({ beatBlocking(false) }, 1, 60, TimeUnit.SECONDS)
        pollF = io.scheduleWithFixedDelay({ pollBlocking(); watch() }, 2, 30, TimeUnit.SECONDS)
        io.scheduleWithFixedDelay({ watch() }, 4, 4, TimeUnit.SECONDS).also { actF = it }
    }
    private var actF: ScheduledFuture<*>? = null
    @Synchronized fun pause(sendOff: Boolean = true) {
        beatF?.cancel(false); pollF?.cancel(false); actF?.cancel(false)
        beatF = null; pollF = null; actF = null
        if (sendOff && ::ctx.isInitialized) io.submit { beatBlocking(true) }
    }
    /* Nach dem Anmelden sofort loslegen */
    fun kick() { if (!::ctx.isInitialized) return; first = true; io.submit { beatBlocking(false); pollBlocking() } }

    /* ===== Eigener Status ===== */
    private fun activityState(): JSONObject {
        val a = try { activity() } catch (_: Exception) { JSONObject() }
        val room = a.optString("room")
        val st = JSONObject().put("what", if (room.isNotEmpty()) "zusammen" else "surft")
        if (room.isNotEmpty()) st.put("room", room)
        if (share == "alles" && a.optString("host").isNotEmpty()) st.put("host", a.optString("host").take(80)).put("title", a.optString("title").take(80))
        return st
    }
    private fun beatBlocking(off: Boolean) {
        if (!Account.signedIn() || (share == "aus" && !off)) return
        val st = if (off) JSONObject().put("off", true) else activityState()
        lastAct = st.toString()
        try { Account.rest("POST", "/rest/v1/status", JSONObject().put("app", APP).put("state", st).toString(), "resolution=merge-duplicates,return=minimal") }
        catch (e: Exception) { if (Account.errCode(e) != 401) err = "Status: " + (e.message ?: "") }
    }
    private fun watch() { if (Account.signedIn() && share != "aus" && activityState().toString() != lastAct) beatBlocking(false) }

    /* ===== Freunde holen und aufbereiten (gleiche Form wie am PC) ===== */
    private fun parseTime(s: String): Long = try { java.time.OffsetDateTime.parse(s).toInstant().toEpochMilli() } catch (_: Exception) {
        try { java.time.Instant.parse(s).toEpochMilli() } catch (_: Exception) { 0L }
    }
    private fun shape(r: JSONObject): JSONObject {
        val now = parseTime(r.optString("now")).takeIf { it > 0 } ?: System.currentTimeMillis()
        val list = ArrayList<JSONObject>()
        val fr = r.optJSONArray("friends") ?: JSONArray()
        for (i in 0 until fr.length()) {
            val f = fr.getJSONObject(i)
            val apps = ArrayList<JSONObject>()
            val raw = f.optJSONArray("apps") ?: JSONArray()
            for (j in 0 until raw.length()) {
                val a = raw.getJSONObject(j); val s = a.optJSONObject("state") ?: JSONObject()
                val at = parseTime(a.optString("at")); val app = a.optString("app")
                apps.add(JSONObject().put("app", app).put("label", APPS[app] ?: ("Dulidan " + app.replaceFirstChar { it.uppercase() }))
                    .put("online", !s.optBoolean("off") && now - at < ONLINE_MS).put("ago", maxOf(0L, now - at))
                    .put("what", s.optString("what").take(40)).put("detail", (s.optString("detail").ifEmpty { s.optString("title") }).take(100))
                    .put("host", s.optString("host").take(80)).put("room", s.optString("room").takeIf { ROOM.matches(it) } ?: ""))
            }
            val on = apps.filter { it.optBoolean("online") }
            val shown = if (on.isNotEmpty()) on else apps.take(1)
            list.add(JSONObject().put("id", f.optString("id")).put("name", f.optString("name").ifEmpty { "Ohne Namen" }).put("color", f.optString("color").takeIf { it != "null" } ?: "")
                .put("role", f.optString("role").takeIf { it != "null" } ?: "").put("status", f.optString("status")).put("dir", f.optString("dir"))
                .put("online", on.isNotEmpty()).put("apps", JSONArray(shown))
                .put("lastSeen", if (apps.isEmpty()) JSONObject.NULL else apps.minOf { it.optLong("ago") }))
        }
        list.sortWith(compareByDescending<JSONObject> { it.optString("status") == "accepted" }.thenByDescending { it.optBoolean("online") }
            .thenBy { if (it.isNull("lastSeen")) Long.MAX_VALUE else it.optLong("lastSeen") }.thenBy { it.optString("name").lowercase() })
        return JSONObject().put("code", r.optString("code")).put("friends", JSONArray(list))
    }
    private fun notices(d: JSONObject) {
        val fr = d.getJSONArray("friends")
        synchronized(prev) {
            if (first) { first = false; prev.clear(); for (i in 0 until fr.length()) fr.getJSONObject(i).let { prev[it.optString("id")] = it }; return }
            for (i in 0 until fr.length()) {
                val f = fr.getJSONObject(i); val p = prev[f.optString("id")]; val name = f.optString("name")
                val st = f.optString("status"); val a = f.optJSONArray("apps")?.optJSONObject(0)
                val msg = when {
                    st == "pending" && f.optString("dir") == "in" && p == null -> "★ $name möchte dein Freund sein"
                    st == "accepted" && p != null && p.optString("status") == "pending" && f.optString("dir") == "out" -> "★ $name hat deine Anfrage angenommen"
                    st == "accepted" && f.optBoolean("online") && p != null && !p.optBoolean("online") -> "● $name ist online" + (a?.optString("label")?.let { " · $it" } ?: "")
                    else -> null
                }
                if (msg != null) ui.post { onNote(msg) }
            }
            prev.clear(); for (i in 0 until fr.length()) fr.getJSONObject(i).let { prev[it.optString("id")] = it }
        }
    }
    private fun pollBlocking(): JSONObject {
        if (!Account.signedIn()) { if (data != null) { data = null; first = true; ui.post { onChange() } }; return state() }
        try {
            val d = shape(JSONObject(Account.rest("POST", "/rest/v1/rpc/dulidan_freunde", "{}")))
            data = d; err = ""; notices(d)
        } catch (e: Exception) {
            /* Funktion fehlt = schema.sql im Supabase-Projekt noch nicht neu ausgeführt */
            err = when (Account.errCode(e)) { 404 -> "Server braucht ein Update (schema.sql neu ausführen)"; 401 -> ""; else -> e.message ?: "Fehler" }
        }
        ui.post { onChange() }
        return state()
    }

    /* ===== Seiten-API ===== */
    fun state(): JSONObject {
        val me = Account.me()
        val d = data
        val code = d?.optString("code") ?: ""
        return JSONObject().put("configured", Account.serverConfig().has("url")).put("signedIn", Account.signedIn()).put("loaded", d != null)
            .put("error", err).put("share", share).put("me", JSONObject().put("name", me.optString("name")).put("role", me.optString("role")))
            .put("code", code).put("codeFmt", if (code.length == 8) code.take(4) + "-" + code.drop(4) else code)
            .put("friends", d?.optJSONArray("friends") ?: JSONArray()).put("online", online).put("requests", requests)
    }
    /* Läuft im WebView-Thread von shouldInterceptRequest: blockieren ist dort erlaubt */
    fun api(op: String, b: JSONObject): JSONObject {
        if (op == "state") return if (data == null && Account.signedIn()) io.submit<JSONObject> { pollBlocking() }.get() else state()
        if (op == "refresh") return io.submit<JSONObject> { pollBlocking() }.get()
        if (!Account.signedIn()) return state().put("error", "Melde dich zuerst mit deinem Dulidan-Konto an")
        return io.submit<JSONObject> {
            try {
                when (op) {
                    "add" -> {
                        val code = b.optString("code").uppercase().replace(Regex("[^A-Z0-9]"), "")
                        if (code.length != 8) return@submit state().put("result", JSONObject().put("ok", false).put("error", "Ein Freundescode hat 8 Zeichen, z. B. ABCD-2345"))
                        val r = JSONObject(Account.rest("POST", "/rest/v1/rpc/dulidan_freund_anfragen", JSONObject().put("p_code", code).toString()))
                        pollBlocking().put("result", r)
                    }
                    "accept", "remove" -> {
                        val id = b.optString("id")
                        if (!ID.matches(id)) return@submit state()
                        Account.rest("POST", "/rest/v1/rpc/" + (if (op == "accept") "dulidan_freund_annehmen" else "dulidan_freund_entfernen"), JSONObject().put("p_id", id).toString())
                        pollBlocking()
                    }
                    "share" -> {
                        val v = b.optString("v")
                        if (v in listOf("aus", "app", "alles")) { prefs.edit().putString("share", v).apply(); beatBlocking(v == "aus") }
                        state()
                    }
                    "join" -> {
                        val room = b.optString("room").uppercase().replace("-", "")
                        if (ROOM.matches(room)) ui.post { onJoin(room) }
                        state()
                    }
                    else -> state()
                }
            } catch (e: Exception) { state().put("error", e.message ?: "Fehler") }
        }.get()
    }
    /* Für Wrapped: Anzahl bestätigter Freunde */
    fun count(): Int = data?.optJSONArray("friends")?.let { a -> (0 until a.length()).count { a.getJSONObject(it).optString("status") == "accepted" } } ?: 0
}
