# KinCony

Steuere die Relais deiner KinCony-KC868-Karten und lies ihre Digital- und Analogeingänge aus
Gladys, in deinem lokalen Netz, über das TCP-Textprotokoll der Karten (KC868-H-Serie, KC868-A-Serie
mit KinCony-Firmware, KCS-Firmware).

> Ohne die Hardware entwickelt, anhand der Protokolldokumente von KinCony: Rückmeldungen sind
> willkommen. Wenn sich etwas nicht wie beschrieben verhält, sag es im Gladys-Forum.

## Überblick

- Ein Gladys-Gerät pro Relais, mit seinem Schalter. Die Karte bestätigt jeden Befehl: Der Zustand in
  Gladys ist der, den die Karte übernommen hat.
- Ein Gerät pro Digitaleingang (ein, wenn der Eingang ausgelöst ist, also sein Kontakt geschlossen).
- Ein Gerät pro Analogeingang, mit seiner Spannung (0 bis 5 V).
- Eine Szenenaktion **Impuls**: schaltet ein Relais für einige Sekunden ein und dann wieder aus (Tor,
  Türöffner, Klingel, Heizungskontakt).
- Ein Dashboard-Widget mit den Relais, Eingängen und Spannungen einer Karte und einer Taste zum
  Schalten oder Pulsen eines Relais.
- Szenenauslöser, wenn eine Karte nicht mehr antwortet und wenn sie wieder antwortet.

Alles bleibt in deinem lokalen Netz: kein Cloud-Konto, kein Internetzugang nötig.

## Voraussetzungen

- Gladys Assistant 5.2 oder neuer.
- Eine KinCony-Karte mit Ethernet- (oder WLAN-)Anschluss im Modus **TCP-Server** (Standardport
  `4196`): KC868-H2, H4, H8, H16, H32 und H32B, oder eine KC868-A-Karte (A2, A4, A6, A8, A16, A32,
  A64, A128, E16S…) mit KinCony- oder KCS-Firmware.
- Karte und Gladys im selben Netz, die Karte mit fester IP-Adresse (Werksadresse: `192.168.1.200`).

Eine mit ESPHome oder Tasmota geflashte Karte spricht dieses Protokoll nicht: Nimm dann die ESPHome-
oder MQTT-Integration von Gladys.

## Konfiguration

1. Prüfe mit dem KinCony-Tool oder der Webseite der Karte ihre IP-Adresse und dass ihr Betriebsmodus
   **TCP Server** ist (Port `4196`).
2. Öffne in Gladys **Integrationen → KinCony → Konfiguration**. Gib für jede Karte (bis zu drei) ein:
   - ihre **Adresse**: die IP-Adresse (`192.168.1.200`), mit Port, wenn du ihn geändert hast
     (`192.168.1.200:4196`);
   - ihre Anzahl an **Relais**, **Digitaleingängen** und **Analogeingängen** (siehe die Tabelle der
     Modelle unten). Das Protokoll liefert sie nicht: Eine Karte antwortet in ganzen Achtergruppen.
3. Wähle das **Aktualisierungsintervall** (Standard: 5 Sekunden) und die **Sprache** der Namen und
   Meldungen.
4. Speichere und klicke auf **Verbindung testen**: eine Zeile pro Karte, mit dem Gefundenen.
5. Öffne den Tab **Entdecken** und füge die gewünschten Geräte hinzu.

Lass jede Karte an ihrem Platz (Karte 1, 2 oder 3): Das Protokoll liefert keine Seriennummer, also
benennt der Platz ihre Geräte in Gladys. Wechselt eine Karte den Platz, entstehen neue Geräte.

## Gängige Modelle

| Modell           | Relais | Digitaleingänge |
| ---------------- | ------ | --------------- |
| KC868-H32 / H32B | 32     | 6               |
| KC868-H16        | 16     | 8               |
| KC868-H8         | 8      | 8               |
| KC868-A4         | 4      | 4               |
| KC868-A8         | 8      | 8               |
| KC868-A16 / E16S | 16     | 16              |
| KC868-A64        | 64     | 64              |

Analogeingänge: keine bei der H-Serie; bei einer Karte der A-Serie zähle die mit `A1`, `A2`…
beschrifteten Eingänge (vier bei einer KC868-A4).

Prüfe die auf deiner Karte aufgedruckten Zahlen, denn sie unterscheiden sich je nach Version. Mehr Relais
oder Eingänge als die Karte meldet werden als „weniger Kanäle als eingestellt“ angezeigt.

## Geräte

| Gerät         | Funktion | Einheit | Hinweise                                         |
| ------------- | -------- | ------- | ------------------------------------------------ |
| Relais        | Relais   |         | ein Schalter, steuerbar, von der Karte bestätigt |
| Eingang       | Eingang  |         | 1 wenn ausgelöst (Kontakt geschlossen), sonst 0  |
| Analogeingang | Spannung | V       | 0 bis 5 V, aus dem Messwert 0-4095               |

Ein Relais heißt `KinCony Relais 3` (`KinCony 2 Relais 3` auf der zweiten Karte), ein Eingang
`KinCony Eingang 2`, ein Analogeingang `KinCony Analogeingang 1`. Benenne sie in Gladys nach Belieben
um.

Relais und Eingänge gehen an Gladys, sobald sie sich ändern, innerhalb des Aktualisierungsintervalls.
Was die Karte selbst meldet, geht sofort: ein anderswo geschaltetes Relais (KCS-Firmware) und ein
Eingangsalarm (H-Serie). Die Spannungen gehen höchstens einmal pro Minute an Gladys. Ein 4-20-mA-
Eingang zeigt die von der Karte gemessene Spannung, nicht den Strom.

## Impulse

Die Szenenaktion **KinCony-Relais pulsen** schaltet ein Relais ein und nach der gewählten Anzahl
Sekunden (1 bis 3600) wieder aus. Die Widget-Taste bietet dasselbe. Gut zu wissen:

- die Szene läuft sofort weiter, ohne auf das Ende des Impulses zu warten;
- ein anderer Befehl auf dasselbe Relais (der Schalter, ein anderer Impuls) ersetzt das ausstehende
  Ende;
- antwortet die Karte am Ende des Impulses nicht, versucht es die Integration 5 Sekunden später
  erneut, dann immer seltener (höchstens einmal pro Minute), bis es klappt oder ein anderer Befehl auf
  dem Relais es ersetzt;
- stoppt die Integration während eines Impulses (Update, Neustart von Gladys), wird das Relais sofort
  ausgeschaltet.

Das Textprotokoll hat keinen eigenen Impuls: Das Ende des Impulses sendet die Integration.

## Widget

Füge das Widget **KinCony-Karte** zu einem Dashboard hinzu. Seine Einstellungen:

- **Karte**: ein beliebiges Gerät der anzuzeigenden Karte (leer: die erste Karte);
- **Analogeingänge anzeigen**: ihre Spannung, höchstens vier;
- **Digitaleingänge anzeigen**: ausgelöst oder in Ruhe, nach den Relais;
- **Steuertaste anzeigen**: eine Taste, die ein Formular öffnet, um ein Relais, einen Befehl
  (Einschalten, Ausschalten, Impuls) und die Impulsdauer zu wählen.

Die Liste zeigt höchstens zehn Zeilen: die Relais, dann die Eingänge (je fünf, wenn die Karte von
beiden viele hat). Das Widget zeigt die Namen, die du den Geräten in Gladys gegeben hast. Es sendet
nie eine Anfrage an die Karte: Es zeigt den letzten Messwert.

## Szenen

Auslöser:

- **KinCony-Karte antwortet nicht mehr**: Eine Karte, die geantwortet hat, antwortet nicht mehr
  (Stromausfall, Netzwerk weg, ausgesteckt). Variable: der Name der Karte (`KinCony`,
  `KinCony 2`…). Für eine Karte, die schon beim Start der Integration stumm ist, wird nichts
  ausgelöst.
- **KinCony-Karte wieder erreichbar**: Dieselbe Karte antwortet wieder, z. B. nach einem
  Stromausfall. Die Relais der Karte können dann im Einschaltzustand sein: Eine Szene kann sie zurücksetzen.

Aktion **KinCony-Relais pulsen**: siehe oben.

Der Schalter jedes Relais, jeder Eingang und jede Spannung lassen sich auch in Bedingungen und
Aktionen von Szenen verwenden, wie jedes Gerät in Gladys (zum Beispiel: „wenn Eingang 2 ausgelöst
ist, Relais 5 einschalten“).

## Sicherheit

Ein Relais kann alles steuern: ein Tor, eine Heizung, eine Pumpe. Jeder Schalter in Gladys kann vom
Dashboard, von Szenen und von Sprachassistenten benutzt werden (ein „alles aus“ eingeschlossen). Für
ein Tor oder einen Türöffner nimm lieber die Impulsaktion in einer Szene als den Schalter im
Dashboard, und gib das Relais nicht für einen Sprachassistenten frei.

## Fehlerbehebung

- **„keine Verbindung“**: Prüfe Adresse und Port, ob die Karte Strom hat, im selben Netz und im
  TCP-Server-Modus ist.
- **„verbunden, aber keine Antwort“**: Etwas antwortet auf diesem Port, spricht aber nicht das
  KinCony-Textprotokoll (ESPHome- oder Tasmota-Firmware, Modbus-Modus), oder die Karte hat keine
  Analogeingänge (H-Serie): Setze die Anzahl der Analogeingänge auf 0.
- **„weniger Kanäle als eingestellt“**: Senke die Anzahl der Relais oder Eingänge auf die deiner
  Karte.
- **„die Karte hat ERROR geantwortet“**: Die Karte hat den Befehl abgelehnt (eine Relaisnummer, die
  sie nicht hat).
- Die Karte nimmt nur wenige TCP-Clients gleichzeitig an: Schließe die KinCony-App oder ein anderes
  verbundenes Programm, wenn die Verbindung immer wieder scheitert.
- Setze `LOG_LEVEL=debug` am Container für eine Zeile pro Messung.

## Grenzen

- Ohne die Hardware entwickelt, anhand der Protokolldokumente von KinCony: Rückmeldungen sind
  willkommen.
- Bis zu drei Karten, nur über das TCP-Textprotokoll: weder die Modi HTTP, MQTT oder Modbus noch die
  Funktionen RS485, IR, RF und DAC der Karten.
- Ein Eingang gilt als ausgelöst, wenn die Karte sein Bit auf 0 meldet (Kontakt geschlossen), wie es die Dokumente von
  KinCony sagen (eines ihrer Beispiele sagt das Gegenteil): Wenn alle Eingänge vertauscht wirken, sag
  es im Forum.
- Die Analogeingänge werden nur bei der A-Serie und der KCS-Firmware gelesen (`RELAY-GET_ADC`).
- Das Protokoll hat weder Verschlüsselung noch Passwort: Halte die Karten in einem vertrauenswürdigen
  Netz.

## Daten und Netzwerk

- Die Integration öffnet eine TCP-Verbindung zu jeder eingegebenen Kartenadresse in deinem lokalen
  Netz und hält sie offen (die Karte meldet darüber ihre Änderungen).
- Nichts wird auf der Festplatte gespeichert. Die Adressen bleiben in der Konfiguration von Gladys.
- Keine Cloud, kein Konto, keine Daten verlassen dein Netz.
