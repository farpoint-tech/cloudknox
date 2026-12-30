# MemGuard 1.6.1 auf macOS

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

## Microsoft 365 Copilot

Die optionale Datei `~/Library/Application Support/MemGuard/copilot.json` enthält tenant (Tenant-GUID), subscription (Azure-Abonnement-GUID) und upn (Konto in Kleinschreibung). Nur für den Benutzer lesbar halten. Der lokale Schlüssel snapshot ist für datierte Ablesungen aus dem Admin Center vorgesehen. Bei einem Kontowechsel eine neue Konfiguration ohne alte Ablesungen verwenden. Keine Zugangsdaten eintragen.

Der lokale Server fragt nach dem Start und eine Stunde nach jeder abgeschlossenen Messung erneut ab. Die Webseite liest den Stand jede Minute. Ohne laufenden Server oder bei schlafendem Mac gibt es keine Hintergrundmessung. Im Cache bleiben nur das konfigurierte Konto, die Zuordnung zum Tenant und die verdichteten Werte. Die CLI und der eingeschränkte SSH-Modus liefern mit usage auch die Copilot-Kennzahlen.

* Mit clientId nutzt die Lizenzprüfung ausschließlich das App-Token für subscribedSkus und die assignedLicenses des konfigurierten Kontos. Dafür ist LicenseAssignment.Read.All erforderlich. Ohne clientId bleibt die delegierte Anmeldung verfügbar. MemGuard überprüft Tenant und Konto vor den Graph-Abfragen.
* Der [Nutzungsbericht D28](https://learn.microsoft.com/en-us/microsoft-365/copilot/extensibility/api/admin-settings/reports/copilotreportroot-getmicrosoft365copilotusageuserdetail) braucht Reports.Read.All. Delegiert ist zusätzlich eine unterstützte Rolle erforderlich, etwa Reports Reader. Bei anonymisierten oder uneindeutigen Zeilen bleibt der alte Stand sichtbar.
* Der [monatliche Credit-Bericht](https://learn.microsoft.com/en-us/microsoft-365/copilot/extensibility/api/admin-settings/cost-management/costmanagementfundingusagerecord-list) braucht CopilotCostManagement-Reports.Read.All. Die Beta-API ist experimentell. Die Summe umfasst prepaid, overage und nonBillable. Die Monatsgrenze ist UTC. Der Bericht liefert keine Preise. Dollarwerte werden nur mit Datum der manuellen Ablesung dargestellt.
* Ohne clientId fragt der Dienst beide Berichte mit dem vorhandenen delegierten Token ab. Für unbeaufsichtigte Berichtsabfragen kann eine eigene Single-Tenant-App mit den drei genannten Anwendungsberechtigungen und Administratorzustimmung verwendet werden. Dazu clientId in copilot.json und einen generischen Schlüsselbundeintrag mit Dienst memguard-copilot und der Client-ID als Account hinterlegen. Der Dienst fordert dann ein App-Token bei Microsoft an. Alle Graph-Abrufe teilen ein App-Token pro Messung. Bei Fehlern gibt es keinen Rückgriff auf die Azure CLI. Die Subscription-ID ist im App-Modus optional. MemGuard vergibt keine Rechte und erstellt keine App.
* Fehler werden je Datenquelle angezeigt. Der D28-Download folgt nur dem geprüften europäischen Berichtsserver reportsweu.office.com ohne Graph-Token. Bei usageDataUnavailable bleibt der letzte datierte Credit-Wert erhalten. Zeitraum und Werte mit dem Admin Center abgleichen.

## Optionale Cowork- und Kostenabfrage

Das lokale Objekt balances enthält tenant, upn, die zugehörige Entra-Objekt-ID userId und das Kostenabo subscription. Beide Identitätsfelder müssen mit der Hauptkonfiguration übereinstimmen. Bei einem Kontowechsel die Objekt-ID erneut verifizieren. Die App nutzt für serviceBalances das Graph-Recht CopilotCostManagement-UserData.Read.All. Sie zeigt Cowork, Copilot Code, Opal, Teams Interpreter, Teams Phone Agent und Work IQ. Identische Richtlinien werden lokal gruppiert. Nur wenn alle sechs Richtlinien-IDs übereinstimmen und identische numerische Limits und Restwerte vorliegen, zeigt das Dashboard einen gemeinsamen Wert. Die Werte zeigen persönliches Limit und Rest in Credits. Sie sind keine Dollarbeträge.

Ein separates Azure-Token ermöglicht mit Cost Management Reader am hinterlegten Abo die monatliche ActualCost-Abfrage. Die App summiert nur Zeilen für Microsoft Copilot Studio in einheitlicher Währung vor Steuern. Darin können mehrere Dienste enthalten sein. Leere oder unvollständige Antworten liefern keinen Betrag. Bei Abruffehlern bleiben frühere Messwerte mit Zeitangabe und Warnung erhalten. Der Server fragt stündlich ab, auch wenn gerade kein Browser geöffnet ist.

## Verfügbarkeit der Kosten

MemGuard prüft das Azure-Angebot beim Kostenabruf. Bei Sponsored_2016-01-01 entfällt die Abfrage der Kostentabelle, solange das Abo diesen Tarif meldet. Bei HTTP 429 und 503 gilt die längste Wartezeit aus Retry-After und den Azure-spezifischen Headern, mindestens jedoch die exponentielle Pause. Der Termin bleibt im lokalen Cache erhalten. Eine leere Antwort gilt nie als Nullbetrag.

## Offen

- [ ] P1 · Tenant-Admin · Anwendungsberechtigungen und Zugang für die Berichte prüfen und bei Bedarf freigeben.
- [ ] P1 · Betreiber · Beide Graph-Berichte nach Freigabe mit dem Admin Center abgleichen.


- [ ] P1 · Betreiber · Vor externer Nutzung Agent, SSH-Schlüssel und Netzwerkweg festlegen.
- [ ] P1 · Betreiber · Lokale macOS-Freigabe an einem entbehrlichen Programm und den externen Zugang separat abnehmen.
