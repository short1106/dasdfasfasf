package com.dulidanstudios.web

/* Dulidan Web Android · Dulidan-Konto und Sync (Ende-zu-Ende verschlüsselt) über Supabase
   Gegenstück zu main/account.js am PC – Krypto-Format und Datensätze MÜSSEN gleich bleiben:
     authPw = hex(PBKDF2-SHA256(pw, "dulidan-auth:"+email, 100000, 32))   → geht als Passwort an Supabase
     master = PBKDF2-SHA256(pw, "dulidan-sync:"+email, 100000, 64)        → encKey = [0..32], idKey = [32..64]
     id     = hex(HMAC-SHA256(idKey, kind+":"+schlüssel))[0..32]
     data   = base64(iv(12) | AES-256-GCM(encKey, iv, JSON, aad=kind) | tag(16))
   Arten: bm (Lesezeichen), hist (Verlauf), tabs (offene Tabs je Gerät), set (Einstellungen).
   Die Konto-Seite (shared/account/) spricht über https://dulidan.search/api/account mit api(). */

import android.content.Context
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import org.json.JSONArray
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder
import java.security.KeyStore
import java.security.SecureRandom
import java.util.Base64
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.Mac
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec
import javax.crypto.spec.SecretKeySpec

/* ===== Krypto (reines JVM, damit es sich ohne Android gegen den PC prüfen lässt) ===== */
object AccountCrypto {
    const val ITER = 100000
    class Keys(val authPw: String, val enc: ByteArray, val idk: ByteArray)

    fun hex(b: ByteArray) = b.joinToString("") { "%02x".format(it) }
    /* PBKDF2 von Hand über HMAC-SHA256: Passwort sicher als UTF-8, genau wie Node/WebCrypto */
    fun pbkdf2(pw: String, salt: String, iter: Int, len: Int): ByteArray {
        val mac = Mac.getInstance("HmacSHA256")
        mac.init(SecretKeySpec(pw.toByteArray(Charsets.UTF_8), "HmacSHA256"))
        val s = salt.toByteArray(Charsets.UTF_8)
        val out = ByteArray(len)
        var block = 1; var off = 0
        while (off < len) {
            mac.update(s); mac.update(byteArrayOf((block ushr 24).toByte(), (block ushr 16).toByte(), (block ushr 8).toByte(), block.toByte()))
            var u = mac.doFinal()
            val t = u.copyOf()
            for (i in 1 until iter) { u = mac.doFinal(u); for (j in t.indices) t[j] = (t[j].toInt() xor u[j].toInt()).toByte() }
            val n = minOf(t.size, len - off)
            System.arraycopy(t, 0, out, off, n)
            off += n; block++
        }
        return out
    }
    /* NFC wie am PC: ein „ä“ ist auf jedem Gerät dasselbe Zeichen, sonst passt das Passwort woanders nicht */
    fun norm(e: String) = java.text.Normalizer.normalize(e, java.text.Normalizer.Form.NFC).trim().lowercase()
    fun deriveKeys(email: String, rawPw: String): Keys {
        val e = norm(email); val pw = java.text.Normalizer.normalize(rawPw, java.text.Normalizer.Form.NFC)
        val auth = hex(pbkdf2(pw, "dulidan-auth:$e", ITER, 32))
        val m = pbkdf2(pw, "dulidan-sync:$e", ITER, 64)
        return Keys(auth, m.copyOfRange(0, 32), m.copyOfRange(32, 64))
    }
    fun recId(k: Keys, kind: String, natural: String): String {
        val mac = Mac.getInstance("HmacSHA256"); mac.init(SecretKeySpec(k.idk, "HmacSHA256"))
        return hex(mac.doFinal("$kind:$natural".toByteArray(Charsets.UTF_8))).substring(0, 32)
    }
    private val rnd = SecureRandom()
    fun seal(k: Keys, kind: String, json: String): String {
        val iv = ByteArray(12).also { rnd.nextBytes(it) }
        val c = Cipher.getInstance("AES/GCM/NoPadding")
        c.init(Cipher.ENCRYPT_MODE, SecretKeySpec(k.enc, "AES"), GCMParameterSpec(128, iv))
        c.updateAAD(kind.toByteArray())
        return Base64.getEncoder().encodeToString(iv + c.doFinal(json.toByteArray(Charsets.UTF_8)))
    }
    fun open(k: Keys, kind: String, b64: String): String {
        val b = Base64.getDecoder().decode(b64)
        require(b.size >= 29)
        val c = Cipher.getInstance("AES/GCM/NoPadding")
        c.init(Cipher.DECRYPT_MODE, SecretKeySpec(k.enc, "AES"), GCMParameterSpec(128, b, 0, 12))
        c.updateAAD(kind.toByteArray())
        return String(c.doFinal(b, 12, b.size - 12), Charsets.UTF_8)
    }
}

object Account {
    private const val APP = "web"
    private val KINDS = setOf("bm", "hist", "tabs", "set")
    /* Diese Einstellungen gelten auf allen Geräten gleich (Design/theme gibt es am Handy noch nicht, bleibt aber erhalten) */
    private lateinit var ctx: Context
    private lateinit var store: Store
    private val prefs by lazy { ctx.getSharedPreferences("dw_account", Context.MODE_PRIVATE) }
    private val io = Executors.newSingleThreadExecutor()
    private val ui = Handler(Looper.getMainLooper())
    @Volatile private var busy = false
    @Volatile private var lastErr = ""
    @Volatile var tabs: List<Pair<String, String>> = emptyList()
        set(v) { if (v != field) { field = v; tabsT = System.currentTimeMillis(); later(2500) } }
    @Volatile private var tabsT = 0L
    /* Rückrufe in die Activity (Hauptthread) */
    var onSettings: () -> Unit = {}
    var onOpen: (String) -> Unit = {}
    var onState: () -> Unit = {}

    fun init(c: Context, s: Store) {
        ctx = c.applicationContext; store = s
        if (prefs.getString("deviceId", null) == null) prefs.edit().putString("deviceId", AccountCrypto.hex(ByteArray(8).also { SecureRandom().nextBytes(it) })).apply()
        store.onChange = { later(if (it == "hist") 8000 else 2500) }
        later(3000)
    }

    /* ===== Konfiguration: assets/account/config.json (aus shared/) ===== */
    private fun config(): Pair<String, String>? = try {
        val o = JSONObject(ctx.assets.open("account/config.json").bufferedReader().use { it.readText() })
        val u = o.optString("url").trimEnd('/'); val k = o.optString("key")
        if (u.startsWith("https://") && k.isNotEmpty()) u to k else null
    } catch (_: Exception) { null }

    /* ===== Gespeicherter Zustand ===== */
    private val deviceId get() = prefs.getString("deviceId", "") ?: ""
    private var deviceName: String
        get() = prefs.getString("deviceName", null) ?: ("Handy " + (Build.MODEL ?: "")).trim().take(40)
        set(v) = prefs.edit().putString("deviceName", v).apply()
    private fun user(): JSONObject? = prefs.getString("user", null)?.let { try { JSONObject(it) } catch (_: Exception) { null } }
    private fun jobj(k: String) = try { JSONObject(prefs.getString(k, "{}") ?: "{}") } catch (_: Exception) { JSONObject() }
    private fun putObj(k: String, o: JSONObject) = prefs.edit().putString(k, o.toString()).apply()

    /* Geheimes (Token + Schlüssel) mit einem Schlüssel aus dem Android-Keystore verschlüsselt */
    private class Secret(var access: String, var refresh: String, var exp: Long, val keys: AccountCrypto.Keys)
    @Volatile private var sec: Secret? = null
    private fun ksKey(): SecretKey? = try {
        val ks = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
        (ks.getKey("dw_account", null) as? SecretKey) ?: KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore").run {
            init(KeyGenParameterSpec.Builder("dw_account", KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).build())
            generateKey()
        }
    } catch (_: Exception) { null }
    private fun saveSecret(s: Secret?) {
        sec = s
        if (s == null) { prefs.edit().remove("secret").apply(); return }
        val o = JSONObject().put("a", s.access).put("r", s.refresh).put("x", s.exp).put("p", s.keys.authPw)
            .put("e", Base64.getEncoder().encodeToString(s.keys.enc)).put("i", Base64.getEncoder().encodeToString(s.keys.idk)).toString()
        val v = ksKey()?.let { k ->
            try { val c = Cipher.getInstance("AES/GCM/NoPadding"); c.init(Cipher.ENCRYPT_MODE, k); "K:" + Base64.getEncoder().encodeToString(c.iv + c.doFinal(o.toByteArray())) } catch (_: Exception) { null }
        } ?: ("P:" + Base64.getEncoder().encodeToString(o.toByteArray()))
        prefs.edit().putString("secret", v).apply()
    }
    private fun secret(): Secret? {
        sec?.let { return it }
        val v = prefs.getString("secret", null) ?: return null
        val raw = try {
            if (v.startsWith("K:")) { val b = Base64.getDecoder().decode(v.substring(2)); val c = Cipher.getInstance("AES/GCM/NoPadding"); c.init(Cipher.DECRYPT_MODE, ksKey(), GCMParameterSpec(128, b, 0, 12)); String(c.doFinal(b, 12, b.size - 12)) }
            else String(Base64.getDecoder().decode(v.substring(2)))
        } catch (_: Exception) { return null }
        val o = JSONObject(raw)
        return Secret(o.getString("a"), o.getString("r"), o.getLong("x"), AccountCrypto.Keys(o.getString("p"), Base64.getDecoder().decode(o.getString("e")), Base64.getDecoder().decode(o.getString("i")))).also { sec = it }
    }

    /* ===== Supabase ===== */
    private class HttpErr(val code: Int, msg: String, val ecode: String = "") : Exception(msg)
    private fun http(method: String, path: String, body: String? = null, token: String? = null, prefer: String? = null): String {
        val (base, key) = config() ?: throw HttpErr(0, "Kein Server eingerichtet")
        val c = try { URL(base + path).openConnection() as HttpURLConnection } catch (e: Exception) { throw HttpErr(0, "Server nicht erreichbar") }
        try {
            c.requestMethod = method; c.connectTimeout = 12000; c.readTimeout = 20000
            c.setRequestProperty("apikey", key)
            /* Neue Schlüssel (sb_publishable_…) sind kein JWT und gehören nur in apikey */
            (token ?: key.takeIf { it.startsWith("eyJ") })?.let { c.setRequestProperty("Authorization", "Bearer $it") }
            c.setRequestProperty("Content-Type", "application/json")
            prefer?.let { c.setRequestProperty("Prefer", it) }
            if (body != null) { c.doOutput = true; c.outputStream.use { it.write(body.toByteArray()) } }
            val code = c.responseCode
            val txt = (if (code >= 400) c.errorStream else c.inputStream)?.bufferedReader()?.use { it.readText() } ?: ""
            if (code >= 400) {
                val j = try { JSONObject(txt) } catch (_: Exception) { JSONObject() }
                val m = listOf("msg", "error_description", "message", "error").map { j.optString(it) }.firstOrNull { it.isNotEmpty() } ?: "Fehler $code"
                throw HttpErr(code, m, j.optString("error_code", j.optString("code")))
            }
            return txt
        } catch (e: HttpErr) { throw e } catch (e: Exception) { throw HttpErr(0, "Server nicht erreichbar") } finally { c.disconnect() }
    }
    private fun keep(j: JSONObject, keys: AccountCrypto.Keys) =
        saveSecret(Secret(j.getString("access_token"), j.getString("refresh_token"), System.currentTimeMillis() + j.optLong("expires_in", 3600) * 1000, keys))
    private fun token(force: Boolean = false): String {
        val s = secret() ?: throw HttpErr(401, "Nicht angemeldet")
        if (!force && s.exp - System.currentTimeMillis() > 60000) return s.access
        try { keep(JSONObject(http("POST", "/auth/v1/token?grant_type=refresh_token", JSONObject().put("refresh_token", s.refresh).toString())), s.keys) }
        catch (e: HttpErr) { if (e.code == 400 || e.code == 401) signOutLocal("Sitzung abgelaufen – bitte neu anmelden"); throw e }
        return secret()!!.access
    }
    private fun authed(method: String, path: String, body: String? = null, prefer: String? = null): String =
        try { http(method, path, body, token(), prefer) } catch (e: HttpErr) { if (e.code != 401) throw e; http(method, path, body, token(true), prefer) }

    private fun friendly(e: Exception): String {
        val m = (e.message ?: "") + " " + ((e as? HttpErr)?.ecode ?: "")
        return when {
            Regex("invalid login|invalid_credentials|invalid grant", RegexOption.IGNORE_CASE).containsMatchIn(m) -> "E-Mail oder Passwort falsch"
            Regex("already registered|user_already_exists", RegexOption.IGNORE_CASE).containsMatchIn(m) -> "Für diese E-Mail gibt es schon ein Konto – melde dich an"
            Regex("not confirmed|email_not_confirmed", RegexOption.IGNORE_CASE).containsMatchIn(m) -> "Bitte bestätige zuerst deine E-Mail (Link im Postfach)"
            Regex("rate limit|429", RegexOption.IGNORE_CASE).containsMatchIn(m) || (e as? HttpErr)?.code == 429 -> "Zu viele Versuche – kurz warten"
            else -> e.message ?: "Unbekannter Fehler"
        }
    }

    /* ===== Anmelden / Abmelden ===== */
    private fun signIn(b: JSONObject, register: Boolean): JSONObject {
        val email = AccountCrypto.norm(b.optString("email")); val pw = b.optString("pw"); val name = b.optString("name").take(60)
        fun no(m: String) = JSONObject().put("ok", false).put("error", m)
        if (!Regex("^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$").matches(email)) return no("Bitte eine gültige E-Mail eingeben")
        if (pw.length < 8) return no("Das Passwort braucht mindestens 8 Zeichen")
        if (config() == null) return no("Der Konto-Server ist noch nicht eingerichtet")
        val keys = AccountCrypto.deriveKeys(email, pw)
        val j = try {
            if (register) JSONObject(http("POST", "/auth/v1/signup", JSONObject().put("email", email).put("password", keys.authPw).put("data", JSONObject().put("name", name)).toString()))
            else JSONObject(http("POST", "/auth/v1/token?grant_type=password", JSONObject().put("email", email).put("password", keys.authPw).toString()))
        } catch (e: Exception) { return no(friendly(e)) }
        if (!j.has("access_token")) return no("Fast geschafft! Wir haben dir eine E-Mail geschickt. Bestätige den Link und melde dich dann hier an.").put("confirm", true)
        val u = j.optJSONObject("user") ?: JSONObject()
        val meta = u.optJSONObject("user_metadata") ?: JSONObject()
        prefs.edit().putString("user", JSONObject().put("id", u.optString("id")).put("email", email).put("name", meta.optString("name").ifEmpty { name.ifEmpty { email.substringBefore('@') } }.take(60)).toString())
            .putString("cursor", "").putString("sent", "{}").putString("seen", "{}").putString("remoteTabs", "{}").putLong("lastSync", 0).apply()
        keep(j, keys)
        lastErr = ""
        try { authed("POST", "/rest/v1/profiles", JSONObject().put("id", u.optString("id")).put("name", user()?.optString("name")).toString(), "resolution=merge-duplicates,return=minimal") } catch (_: Exception) {}
        syncBlocking()
        return JSONObject().put("ok", true)
    }
    private fun signOutLocal(reason: String) {
        sec = null
        prefs.edit().remove("user").remove("secret").putString("cursor", "").putString("sent", "{}").putString("seen", "{}").putString("remoteTabs", "{}").putLong("lastSync", 0).apply()
        lastErr = reason
        ui.post { onState() }
    }
    private fun signOut(): JSONObject {
        try { beforeSignOut() } catch (_: Exception) {}
        val s = secret()
        try {
            if (s != null) {
                val row = JSONObject().put("app", APP).put("kind", "tabs").put("id", AccountCrypto.recId(s.keys, "tabs", deviceId))
                    .put("data", AccountCrypto.seal(s.keys, "tabs", JSONObject().put("t", System.currentTimeMillis()).put("del", true).toString())).put("deleted", true)
                authed("POST", "/rest/v1/vault?on_conflict=user_id,app,kind,id", JSONArray().put(row).toString(), "resolution=merge-duplicates,return=minimal")
                try { http("POST", "/auth/v1/logout", null, s.access) } catch (_: Exception) {}
            }
        } catch (_: Exception) {}
        signOutLocal("")
        return JSONObject().put("ok", true)
    }

    /* ===== Sync ===== */
    private class Rec(val kind: String, val natural: String, val obj: JSONObject, val drop: Boolean = false)
    private fun hexColor(c: Int) = "#%06x".format(c and 0xFFFFFF)
    private fun localRecords(): List<Rec> {
        val out = ArrayList<Rec>()
        val sent = jobj("sent"); val seen = jobj("seen")
        val marks = store.bookmarks()
        for (m in marks) out.add(Rec("bm", m.url, JSONObject().put("url", m.url).put("title", m.title).put("t", m.t)))
        val now = marks.map { it.url }.toSet()
        for (url in seen.keys()) if (url !in now) out.add(Rec("bm", url, JSONObject().put("url", url).put("t", maxOf(System.currentTimeMillis(), sent.optLong("bm:$url") + 1)).put("del", true), drop = true))
        for (v in store.visits()) if (v.t > 0) out.add(Rec("hist", v.url, JSONObject().put("url", v.url).put("title", v.title).put("t", v.t).put("n", v.n)))
        val tl = JSONArray(); for ((u, t) in tabs.filter { it.first.startsWith("http") }.take(60)) tl.put(JSONObject().put("url", u).put("title", t))
        out.add(Rec("tabs", deviceId, JSONObject().put("name", deviceName).put("platform", "android").put("t", maxOf(tabsT, prefs.getLong("nameT", 0))).put("tabs", tl)))
        if (store.setT > 0) {
            val v = try { JSONObject(store.remoteSet) } catch (_: Exception) { JSONObject() }
            v.put("engine", store.engine).put("accent", store.accent).put("custom", hexColor(store.customColor)).put("center", store.center).put("anim", store.anim)
            out.add(Rec("set", "main", JSONObject().put("t", store.setT).put("v", v)))
        }
        return out
    }
    private fun push() {
        val s = secret() ?: return
        val sent = jobj("sent"); val seen = jobj("seen")
        val rows = ArrayList<Pair<JSONObject, Rec>>()
        for (r in localRecords()) {
            val k = r.kind + ":" + r.natural
            if (r.kind == "bm" && !r.drop) seen.put(r.natural, 1)
            if (sent.optLong(k, 0) >= r.obj.getLong("t")) { if (r.drop) seen.remove(r.natural); continue }
            rows.add(JSONObject().put("app", APP).put("kind", r.kind).put("id", AccountCrypto.recId(s.keys, r.kind, r.natural))
                .put("data", AccountCrypto.seal(s.keys, r.kind, r.obj.toString())).put("deleted", r.obj.optBoolean("del")) to r)
        }
        for (chunk in rows.chunked(200)) {
            val arr = JSONArray(); chunk.forEach { arr.put(it.first) }
            authed("POST", "/rest/v1/vault?on_conflict=user_id,app,kind,id", arr.toString(), "resolution=merge-duplicates,return=minimal")
            for ((_, r) in chunk) { sent.put(r.kind + ":" + r.natural, r.obj.getLong("t")); if (r.drop) seen.remove(r.natural) }
        }
        putObj("sent", sent); putObj("seen", seen)
    }
    private fun pull() {
        val s = secret() ?: return
        val sent = jobj("sent"); val seen = jobj("seen"); val remoteTabs = jobj("remoteTabs")
        var cursor = prefs.getString("cursor", "") ?: ""
        val marks = ArrayList<Pair<Store.Mark, Boolean>>(); val visits = ArrayList<Store.Visit>(); var set: JSONObject? = null
        val ownTabs = AccountCrypto.recId(s.keys, "tabs", deviceId)
        for (guard in 0 until 50) {
            val q = "/rest/v1/vault?select=kind,id,data,srv&app=eq.$APP" + (if (cursor.isNotEmpty()) "&srv=gt." + URLEncoder.encode(cursor, "UTF-8") else "") + "&order=srv.asc&limit=500"
            val rows = JSONArray(authed("GET", q))
            if (rows.length() == 0) break
            for (i in 0 until rows.length()) {
                val row = rows.getJSONObject(i); cursor = row.getString("srv")
                val kind = row.getString("kind"); if (kind !in KINDS) continue
                val o = try { JSONObject(AccountCrypto.open(s.keys, kind, row.getString("data"))) } catch (_: Exception) { continue }
                if (kind == "tabs") {
                    if (row.getString("id") == ownTabs) continue
                    if (o.optBoolean("del")) remoteTabs.remove(row.getString("id")) else remoteTabs.put(row.getString("id"), o)
                    continue
                }
                val natural = if (kind == "set") "main" else o.optString("url")
                if (natural.isEmpty()) continue
                val k = "$kind:$natural"; val t = o.optLong("t")
                if (sent.optLong(k, 0) >= t) continue
                sent.put(k, t)
                when (kind) {
                    "bm" -> { marks.add(Store.Mark(natural, o.optString("title"), t) to o.optBoolean("del")); if (o.optBoolean("del")) seen.remove(natural) }
                    "hist" -> visits.add(Store.Visit(natural, o.optString("title"), t, o.optInt("n", 1)))
                    "set" -> set = o
                }
            }
            if (rows.length() < 500) break
        }
        prefs.edit().putString("cursor", cursor).apply()
        putObj("sent", sent); putObj("seen", seen); putObj("remoteTabs", remoteTabs)
        if (marks.isNotEmpty()) store.applyMarks(marks)
        if (visits.isNotEmpty()) store.mergeVisits(visits)
        set?.let { applySettings(it) }
    }
    /* Einstellungen vom Konto: nur übernehmen, was neuer ist; unbekannte Felder (Design) merken */
    private fun applySettings(o: JSONObject) {
        val t = o.optLong("t"); val v = o.optJSONObject("v") ?: return
        if (t <= store.setT) return
        store.remoteSet = v.toString()
        store.fromRemote = true
        try {
            v.optString("engine").takeIf { it in Search.ENGINES }?.let { store.engine = it }
            v.optString("accent").takeIf { it in Dw.ACCENTS || it == "custom" }?.let { store.accent = it }
            v.optString("custom").takeIf { Regex("^#[0-9a-fA-F]{6}$").matches(it) }?.let { store.customColor = 0xFF000000.toInt() or it.substring(1).toInt(16) }
            v.optString("center").takeIf { Regex("^[a-z]{1,20}$").matches(it) }?.let { store.center = it }
            v.optString("anim").takeIf { it in setOf("episch", "normal", "aus") }?.let { store.anim = it }
            store.setT = t
        } finally { store.fromRemote = false }
        ui.post { onSettings() }
    }
    /* Rolle (dev/admin/tester) und Premium nur lesen, wie am PC (main/account.js loadRole/loadPremium).
       Fehlt eine Tabelle (altes Schema), bleibt es still beim alten Wert. */
    private fun setUserField(k: String, v: Any) {
        val u = user() ?: return
        if (u.opt(k)?.toString() == v.toString()) return
        prefs.edit().putString("user", u.put(k, v).toString()).apply()
    }
    private fun loadRoleAndPremium() {
        try { val r = JSONArray(authed("GET", "/rest/v1/roles?select=role&limit=1")); setUserField("role", if (r.length() > 0) r.getJSONObject(0).optString("role") else "") } catch (_: Exception) {}
        try {
            val r = JSONArray(authed("GET", "/rest/v1/premium?select=until,status&limit=1"))
            val until = if (r.length() > 0) parseTime(r.getJSONObject(0).optString("until")) else 0L
            setUserField("premUntil", until)
        } catch (_: Exception) {}
    }
    private fun parseTime(s: String): Long = try { java.time.OffsetDateTime.parse(s).toInstant().toEpochMilli() } catch (_: Exception) {
        try { java.time.LocalDateTime.parse(s.replace(' ', 'T').substringBefore('+')).toInstant(java.time.ZoneOffset.UTC).toEpochMilli() } catch (_: Exception) { 0L } }
    fun isPremium(): Boolean { val u = user() ?: return false; return u.optString("role") == "dev" || u.optLong("premUntil") > System.currentTimeMillis() }
    /* Öffentliche Stripe-Links aus config.json (premium.link/portal/price), leer = „kommt bald“ */
    private fun premiumConfig(): JSONObject = try {
        JSONObject(ctx.assets.open("account/config.json").bufferedReader().use { it.readText() }).optJSONObject("premium") ?: JSONObject()
    } catch (_: Exception) { JSONObject() }

    private fun syncBlocking(): JSONObject {
        if (user() == null || config() == null) return state()
        busy = true; ui.post { onState() }
        try { loadRoleAndPremium(); pull(); push(); prefs.edit().putLong("lastSync", System.currentTimeMillis()).apply(); lastErr = "" }
        catch (e: Exception) { if (user() != null) lastErr = friendly(e) }
        finally { busy = false; ui.post { onState() } }
        return state()
    }
    private var pending: java.util.concurrent.ScheduledFuture<*>? = null
    private val timer = Executors.newSingleThreadScheduledExecutor()
    /* Entprellt synchronisieren (nach Änderungen, beim Start, beim Zurückkehren in die App) */
    @Synchronized fun later(ms: Long) {
        if (!::ctx.isInitialized) return
        pending?.cancel(false)
        pending = timer.schedule({ io.submit { if (user() != null) syncBlocking() } }, ms, TimeUnit.MILLISECONDS)
    }

    /* ===== Seiten-API ===== */
    fun state(): JSONObject {
        val u = user()
        val devs = JSONArray()
        val rt = jobj("remoteTabs")
        rt.keys().asSequence().map { rt.getJSONObject(it) to it }.sortedByDescending { it.first.optLong("t") }.forEach { (d, id) ->
            devs.put(JSONObject().put("id", id).put("name", d.optString("name")).put("platform", d.optString("platform")).put("t", d.optLong("t")).put("tabs", d.optJSONArray("tabs") ?: JSONArray()))
        }
        val bms = JSONArray(); val marks = store.bookmarks()
        for (m in marks.take(300)) bms.put(JSONObject().put("url", m.url).put("title", m.title))
        return JSONObject().put("configured", config() != null).put("signedIn", u != null)
            .put("user", if (u != null) JSONObject().put("email", u.optString("email")).put("name", u.optString("name")).put("role", u.optString("role")) else JSONObject.NULL)
            .put("premium", premiumConfig().let { c -> JSONObject().put("on", isPremium()).put("until", u?.optLong("premUntil") ?: 0L)
                .put("link", c.optString("link")).put("portal", c.optString("portal")).put("price", c.optString("price")) })
            .put("device", JSONObject().put("id", deviceId).put("name", deviceName).put("platform", "android"))
            .put("lastSync", prefs.getLong("lastSync", 0)).put("syncing", busy).put("error", lastErr)
            .put("counts", JSONObject().put("bm", marks.size).put("hist", store.visits().size))
            .put("devices", devs).put("bookmarks", bms)
    }
    /* Für „Zusammen surfen“: wer bin ich (Geräte-ID als Raum-Schlüssel, Name aus dem Konto) und welcher Server */
    fun me(): JSONObject {
        val u = user()
        return JSONObject().put("signedIn", u != null).put("key", deviceId).put("name", u?.optString("name") ?: "").put("role", u?.optString("role") ?: "")
    }
    /* Handy-Fernbedienung: HMAC(idKey, "dulidan-remote:v1") – gleiche Ableitung wie main/account.js remoteKey(). Nur angemeldet. */
    fun remoteKey(): String {
        if (user() == null) return ""
        val k = secret()?.keys ?: return ""
        val mac = Mac.getInstance("HmacSHA256"); mac.init(SecretKeySpec(k.idk, "HmacSHA256"))
        return AccountCrypto.hex(mac.doFinal("dulidan-remote:v1".toByteArray(Charsets.UTF_8)))
    }
    fun serverConfig(): JSONObject = config()?.let { (u, k) -> JSONObject().put("url", u).put("key", k) } ?: JSONObject()
    fun signedIn() = ::ctx.isInitialized && user() != null
    /* Für Freunde (Friends.kt): angemeldeter REST-Aufruf, blockierend (nur aus Hintergrund-Threads). Antwort als Text. */
    fun rest(method: String, path: String, body: String? = null, prefer: String? = null): String = authed(method, path, body, prefer)
    /* Wird vor dem Abmelden aufgerufen (noch mit gültigem Token), z. B. „offline“ melden */
    @Volatile var beforeSignOut: () -> Unit = {}
    /* Fehlercode einer gescheiterten Anfrage (404 = Funktion fehlt auf dem Server) */
    fun errCode(e: Exception): Int = (e as? HttpErr)?.code ?: 0
    fun initial(): String = user()?.optString("name")?.take(1)?.uppercase() ?: ""

    /* Läuft im WebView-Thread von shouldInterceptRequest: blockieren ist dort erlaubt */
    fun api(op: String, b: JSONObject): JSONObject = when (op) {
        "state" -> state()
        "login" -> io.submit<JSONObject> { signIn(b, false) }.get()
        "register" -> io.submit<JSONObject> { signIn(b, true) }.get()
        "logout" -> io.submit<JSONObject> { signOut() }.get()
        "sync" -> io.submit<JSONObject> { syncBlocking() }.get()
        "device" -> {
            val n = b.optString("name").trim().take(40)
            if (n.isNotEmpty()) { deviceName = n; prefs.edit().putLong("nameT", System.currentTimeMillis()).apply(); later(300) }
            state()
        }
        /* Premium kaufen: Payment Link mit Konto-ID (Webhook ordnet die Zahlung darüber zu) bzw. Kundenportal im Tab */
        "premium" -> {
            val u = user(); val c = premiumConfig()
            val link = c.optString("link"); val portal = c.optString("portal")
            val url = when {
                u == null -> ""
                b.optBoolean("portal") -> portal
                link.isNotEmpty() -> link + (if ('?' in link) "&" else "?") + "client_reference_id=" + java.net.URLEncoder.encode(u.optString("id"), "UTF-8") + "&prefilled_email=" + java.net.URLEncoder.encode(u.optString("email"), "UTF-8")
                else -> ""
            }
            if (u == null) JSONObject().put("error", "Erst anmelden")
            else if (!url.startsWith("https://")) JSONObject().put("error", "Premium ist noch nicht eingerichtet")
            else { ui.post { onOpen(url) }; JSONObject().put("ok", true) }
        }
        "open" -> { val u = b.optString("url"); if (Regex("^https?://", RegexOption.IGNORE_CASE).containsMatchIn(u)) ui.post { onOpen(u) }; JSONObject().put("ok", true) }
        else -> JSONObject().put("error", "unbekannt")
    }
}
