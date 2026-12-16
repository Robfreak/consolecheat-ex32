# Tier-List-Maker · consolecheat-ex32

Sortiere Spiele oder Charaktere in Reihen von S bis F: per Ziehen mit Maus oder Finger, mit der Tastatur oder mit dem Controller. Eigene Bilder bleiben im Browser. PNG- und JSON-Export. Teil der consolecheat-Werkzeuge. Inoffiziell, nicht von Sony.

**Live:** https://robfreak.github.io/consolecheat-ex32/ (nachdem GitHub Pages eingeschaltet ist, siehe unten)

## Listen, Reihen, Elemente

- Mehrere Listen (1–10), jede mit Titel. Standardreihen **S, A, B, C, D, F** plus der Pool **„Unsortiert“**.
- Reihen: 1–10, umbenennen, Farbe wählen, hinzufügen, löschen, verschieben. Elemente einer gelöschten Reihe kommen ans Ende von „Unsortiert“. Die Schriftfarbe der Reihe wird automatisch gewählt (Schwarz oder Weiß, immer mindestens 4,5:1 Kontrast).
- Elemente: Textkarte und/oder eigenes Bild (höchstens 300 pro Liste). Neue Elemente landen in „Unsortiert“.
- Optional: Schnell-Hinzufügen aus der Spiele-Merkliste (`consolecheat-ex6-merkliste-v1`, nur gelesen, in try/catch).

## Bilder

- Nur **PNG, JPG, WebP, GIF** (geprüft am Dateiinhalt), dekodiert mit `createImageBitmap`. SVG wird abgelehnt.
- Per Dateiauswahl oder Datei-Drop. Verkleinert per Canvas auf höchstens **128 px**, gespeichert als **WebP**-data-URL (Qualität 0,8; ohne WebP-Encoder JPEG). Nichts wird hochgeladen.
- Speicheranzeige unter „Elemente hinzufügen“. Ist der Speicher voll (`QuotaExceededError`): **„Speicher voll, Bild nicht gespeichert“**, das Element bleibt als Textkarte. Passt auch das nicht, bleibt die Änderung sichtbar und es erscheint ein Hinweis, dass sie nicht gespeichert ist. Nie stiller Datenverlust.
- Ein fehlendes oder kaputtes Bild fällt auf den Namen zurück.

## Sortieren

- **Ziehen:** Pointer Events (Maus, Stift, Touch), kein HTML5-Drag-and-drop. Einfügemarke zeigt das Ziel, am oberen/unteren Rand scrollt die Seite mit.
- **Tastatur:** Tab zum Board (ein Element ist fokussierbar, Roving-Tabindex), Pfeiltasten wählen. **Leertaste** nimmt auf, **Pfeiltasten** bewegen zwischen Reihen und Positionen, **Leertaste** legt ab, **Esc** bricht ab (zurück an den Ausgangsort). Enter wirkt wie die Leertaste.
- **Controller:** Steuerkreuz oder linker Stick wählt/bewegt, **×** nimmt auf und legt ab, **○** bricht ab. `pollPads` wie `pollPad` in consolecheat-ex15: Der erste Abruf eines Controllers (beim Laden, nach Reconnect, bei anderem Controller im Slot) löst nichts aus.
- Tastatur und Controller nutzen dasselbe Modell (aufnehmen, bewegen, ablegen, abbrechen). Jeder Schritt wird per `aria-live` angesagt, z. B. „Zelda in A, Position 2 von 5.“ Der Fokus bleibt nach dem Ablegen auf dem Element.
- Ränder: oben aus S, unten aus „Unsortiert“, links an Position 1 und rechts am Ende passiert nichts (Ansage „Rand erreicht“).
- **Rückgängig** für die letzten Züge (bis 20) der aktuellen Liste. Andere Änderungen (Reihen, Elemente, Import) leeren den Verlauf.

## Export und Import

- **PNG:** von Hand auf einem Canvas gezeichnet (kein html2canvas), nach `document.fonts.ready` mit den selbst gehosteten Schriften, in **2-facher Auflösung** (2400 px breit). Beschriftungen der Reihen und „Unsortiert“/„Unsorted“ in der Label-Spalte (120 px): Passt die Beschriftung bei 30 px nicht, wird die Schrift bis auf 16 px verkleinert; passt sie dann immer noch nicht, wird sie auf bis zu zwei Zeilen umgebrochen (an Leerzeichen oder innerhalb eines langen Wortes). Erst danach wird die letzte Zeile mit „…“ gekürzt. So stehen „Unsortiert“, „Unsorted“ und übliche Reihennamen bis etwa 10 Zeichen (auch breite wie „WWWWWWWWWW“) vollständig da. Lange Elementnamen auf den Karten werden weiterhin mit „…“ gekürzt. „Unsortiert“ lässt sich ausblenden. Bilder sind data-URLs, das Canvas wird nie „tainted“.
- **JSON** (alle Listen, mit Bildern):

```json
{
  "format": "consolecheat-tierlist",
  "version": 1,
  "lists": [
    {
      "title": "Beste RPGs",
      "rows": [{ "label": "S", "color": "#ff7f7f", "items": [{ "label": "Zelda", "image": "data:image/webp;base64,..." }] }],
      "pool": [{ "label": "Mario", "image": null }]
    }
  ]
}
```

Geprüft werden Größe (10 MB), JSON, Format, Version, 1–10 Listen, 1–10 Reihen, Farben `#rrggbb`, Elemente (Name oder Bild, höchstens 300 pro Liste) und Bilder (nur PNG/JPEG/WebP/GIF-data-URLs). Fehler nennen die Stelle. Vorschau vor dem Übernehmen: als neue Listen hinzufügen oder alle ersetzen.

## Speicher

Eigener Schlüssel `consolecheat-tierlist-v1`: `{ schema: "consolecheat-tierlist", version: 1, active, hidePool, lists: [...] }` (Listen im Format des JSON-Exports). Gespeichert wird nur nach einer echten Änderung (gleicher Inhalt = kein Schreiben). Unlesbares fällt mit Hinweis auf die Standardliste zurück; der alte Wert wird erst bei der nächsten Änderung überschrieben. Der Löschknopf unter Datenschutz entfernt nur diesen Schlüssel.

## Offline

Keine Anfragen an Dritte: Schriften kommen per `@fontsource` (nur woff2) vom selben Host. `scripts/check-dist.mjs` prüft den Build.

## Entwickeln

```
npm ci
npm test        # node --experimental-strip-types --test src/tierlist/*.test.ts
npm run build   # tsc, vite build, check-dist
npm run preview # http://localhost:4330/consolecheat-ex32/
```

Code in `src/tierlist/`. Base-Pfad `/consolecheat-ex32/`.

## GitHub Pages

Der Workflow `.github/workflows/pages.yml` testet, baut und veröffentlicht `dist/` auf den Branch `gh-pages`. Einmalig in den Repo-Einstellungen: **Settings → Pages → Deploy from a branch → `gh-pages` / `(root)`**.
