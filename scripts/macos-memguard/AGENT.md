# MemGuard 1.3 auf macOS

Das Dashboard lauscht auf 127.0.0.1:8765. Die Ansichten /#usage und /#apps funktionieren bei laufendem Dashboard. Die automatische Überwachung bleibt separat konfiguriert.

## Shell und Cloud-Agent

Das CLI benötigt Node ab Version 22. Der folgende Aufruf listet eigene Programme mit PID und einer aus Startzeit, Pfad, Benutzer und PID abgeleiteten Kennung. Jede Änderung benötigt die aktuelle Kennung, das Flag und die lokale Bestätigung auf dem Mac.

~~~sh
memguardctl usage
memguardctl apps
memguardctl pause "$PID" "$ID" --confirm
memguardctl resume "$PID" "$ID" --confirm
memguardctl kill "$PID" "$ID" --confirm
~~~

SIGSTOP hält nur den Hauptprozess an. SIGCONT setzt ihn fort. SIGKILL kann ungesicherte Arbeit vernichten. Bei einer automatischen Wiedereröffnung hat das neue Programm eine neue Kennung. Bei einem Verbindungsabbruch zuerst den Zustand mit apps prüfen. Keine automatische Wiederholung.

Für einen externen Agenten ist ein eigener, auf einen festen Befehl eingeschränkter SSH-Schlüssel vorgesehen. Beispiel für eine einzelne Zeile in authorized_keys nach Freigabe des konkreten Zugangs. Platzhalter ersetzen. Zugriff auf das private Netz und den Mac separat beschränken.

~~~text
restrict,command="/usr/local/bin/node '/Users/NAME/Library/Application Support/MemGuard/MemGuard.app/Contents/Resources/MemGuard/app/memguardctl.mjs' --ssh" ssh-ed25519 PUBLIC_KEY
~~~

Mit diesem Schlüssel liefert ssh MAC apps Programmnamen, PID, Status, Kennung und Speicher. ssh MAC usage liefert Tarif, Kontingente und Schlüsselstatus. Diese Daten gehen dabei an den abrufenden Agenten. Die lokale Bestätigung gilt für Änderungen. Leserechte erhält der Schlüssel direkt. Es gibt keine freie Befehlsausführung durch das CLI. Keine Weiterleitung des Dashboard-Ports einrichten.

## Datenquellen

MemGuard liest lastSub aus ~/.config/ai-usage-deck/state.json. Die Webseite liest jede Minute neu, solange die Ansicht geöffnet ist. Der Stream-Deck-Client bestimmt, wann er die Anbieter abfragt. Abgelaufene Fenster werden ausgeblendet. Alte Messungen sind markiert. Fehlende Daten bedeuten keinen Nullverbrauch.

Schlüsselbund-Abfragen prüfen nur bekannte Dienstnamen für das aktuelle Benutzerkonto. Die Umgebungsprüfung erfasst nur bekannte Variablennamen im Dashboard-Prozess. Andere Tresore und Projektdateien bleiben unberührt. Keine Aussage über die Gültigkeit oder die Vollständigkeit des Inventars.

## Offen

- [ ] P1 · Betreiber · Vor externer Nutzung Agent, SSH-Schlüssel und Netzwerkweg festlegen.
- [ ] P1 · Betreiber · Lokale macOS-Freigabe an einem entbehrlichen Programm und den externen Zugang separat abnehmen.
