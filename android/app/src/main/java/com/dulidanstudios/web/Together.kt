package com.dulidanstudios.web

/* Dulidan Web · Together.kt – Zustand von „Zusammen surfen“, damit Menü und Leiste wissen, ob ein Raum offen ist
   Die eigentliche Verbindung läuft in der Zusammen-Ebene (shared/together/page.js), siehe MainActivity „Zusammen surfen“. */
object Together {
    @Volatile var inRoom = false
    /* Code des offenen Raums ohne Bindestrich (für den Online-Status der Freunde) */
    @Volatile var code = ""
}
