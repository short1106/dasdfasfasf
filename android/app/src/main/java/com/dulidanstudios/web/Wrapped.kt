package com.dulidanstudios.web

import android.content.ContentValues
import android.content.Context
import android.net.Uri
import android.os.Build
import android.provider.MediaStore
import org.json.JSONArray
import org.json.JSONObject
import java.util.Base64
import java.util.Calendar

/* Dulidan Web · Wrapped.kt – Daten für den Jahresrückblick am Handy und Speichern der Teilen-Karte
   Aufbau: data() (Verlauf dieses Jahres, Lesezeichen, Statistik, Zeitreise, Freunde, Name, Farben) · save() (PNG → Galerie „Pictures/Dulidan“)
   Die Seite shared/wrapped/ rechnet daraus dasselbe wie der PC (ui/js/wrapped.js). Alles bleibt auf dem Gerät. */
object Wrapped {
    fun data(store: Store): JSONObject {
        val y = Calendar.getInstance().get(Calendar.YEAR)
        val from = Calendar.getInstance().apply { set(y, 0, 1, 0, 0, 0); set(Calendar.MILLISECOND, 0) }.timeInMillis
        val hist = JSONArray()
        for (v in store.visits()) if (v.t >= from) hist.put(JSONObject().put("url", v.url).put("t", v.t).put("n", v.n))
        val st = store.stats(y)
        val (snaps, pages) = TimeTravel.yearStats(from)
        val me = Account.me()
        return JSONObject().put("year", y).put("history", hist).put("bookmarks", store.bookmarks().size)
            .put("stats", st).put("snaps", snaps).put("pages", pages).put("friends", Friends.count())
            .put("name", me.optString("name")).put("accent", JSONArray().put(hex(Dw.vio)).put(hex(Dw.mag)).put(hex(Dw.pink)))
            .put("platform", "android")
    }
    private fun hex(c: Int) = "#%06x".format(c and 0xFFFFFF)

    /* data:image/png;base64,… → Galerie. Ab Android 10 ohne Erlaubnis über MediaStore, davor geht es nicht ohne Speicher-Recht. */
    fun save(ctx: Context, dataUrl: String): Uri? {
        if (!dataUrl.startsWith("data:image/png;base64,") || dataUrl.length > 30_000_000) return null
        if (Build.VERSION.SDK_INT < 29) return null
        val bytes = try { Base64.getDecoder().decode(dataUrl.substringAfter(',')) } catch (_: Exception) { return null }
        val name = "Dulidan Wrapped " + Calendar.getInstance().get(Calendar.YEAR) + " " + System.currentTimeMillis() % 100000 + ".png"
        val cv = ContentValues().apply {
            put(MediaStore.Images.Media.DISPLAY_NAME, name)
            put(MediaStore.Images.Media.MIME_TYPE, "image/png")
            put(MediaStore.Images.Media.RELATIVE_PATH, "Pictures/Dulidan")
            put(MediaStore.Images.Media.IS_PENDING, 1)
        }
        val r = ctx.contentResolver
        val uri = r.insert(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, cv) ?: return null
        return try {
            r.openOutputStream(uri)?.use { it.write(bytes) } ?: throw Exception()
            cv.clear(); cv.put(MediaStore.Images.Media.IS_PENDING, 0); r.update(uri, cv, null, null)
            uri
        } catch (_: Exception) { r.delete(uri, null, null); null }
    }
}
