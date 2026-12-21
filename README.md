# Datenrolle

Datenrolle turns a spreadsheet into music. It reads the rows one after another, like the paper roll of a player piano: each column is a voice or a key, each row is a moment in time. It runs in your web browser, needs no account, and your data never leaves your computer.

[Deutsche Anleitung weiter unten](#deutsch)

## Start in five steps

1. **Get Datenrolle.** Open <https://nebogipfel-moosbart.github.io/UseCreditDec3-SonicBoom/> in your browser. Or download `datenrolle.html`, either from that address or from this repository: open the file on GitHub and choose "Download raw file".
2. **Open it.** The web address works offline after the first visit, and your browser may offer to install it as an app. A downloaded `datenrolle.html` opens with a double-click in a current Chrome, Edge, Firefox, or Safari, without installing anything or needing the internet.
3. **Load your data.** Drag a spreadsheet onto the page, click "Choose file…", or use "Paste data" for cells you copied. Datenrolle reads CSV (comma-separated values) and TSV (tab-separated values) text, Excel workbooks (XLSX and XLS), LibreOffice spreadsheets (ODS), and JSON (JavaScript Object Notation). It repairs messy files and lists every repair; under "Check how the data was read" you can correct anything it guessed wrong. No data yet? Click one of the examples.
4. **Listen and shape the sound.** Press Play, or the space bar. The reading line moves through the rows and each column plays its notes. Try a ready-made sound, pick an instrument (piano, kalimba, recorder, xylophone, marimba, strings, bells, glass harmonica, choir, theremin, drum kit, or the built-in synthesiser), mute or solo a column, or change the tempo. "Save settings…" keeps your choices in a small file you can load again later.
5. **Save the music.** Under "Save as audio file", choose MP3 (small, plays everywhere), OGG Vorbis, or WAV (Waveform Audio File Format: exact, larger), then press "Save audio file". The file lands in your downloads folder and sounds the same as what you heard. Choose MIDI (Musical Instrument Digital Interface) instead to open the notes in a music or notation program such as MuseScore.

### Good to know

- **Keyboard and screen readers.** Every control works with the keyboard (Tab to move, Space to play or pause, Escape to stop, arrow keys on the position slider move one row) and has a spoken label. The colours are chosen to stay distinct for colour-blind people.
- **Language.** Switch between English and German at the top right.
- **Drum kit and theremin.** With the drum kit in roll mode, each column plays its own drum: kick, snare, hi-hat, and so on. In voice mode, low values play low drums and high values play cymbals. The theremin slides from each note to the next, so a column becomes one continuous line; an empty cell breaks the line.
- **Your own instruments.** "Load SoundFont (.sf2)…" reads a SoundFont 2 instrument file. "Load sample folder…" reads a folder of recordings named by note, such as `C4.wav`, or a folder with an SFZ instrument file. Check the licence of sounds you load before you share music made with them.
- **Large files.** Datenrolle reads 100,000 rows without freezing. One audio file can be up to 15 minutes long; for longer pieces, raise the tempo or turn on the loop and save a part.

### Which file to open

| File | How to open it | Notes |
|---|---|---|
| `datenrolle.html` | Double-click | Everything in one file (about 6.5 MB), works offline. |
| `dist/` folder (after a build) | Put it on any web server, such as GitHub Pages or your library's web space | Loads faster. After the first visit it works offline, and browsers offer to install it as an app. |
| `dist/index.html` | Double-clicking does **not** work | Browsers block the separate script files of a page opened from the disk. The page says so and points to `datenrolle.html`. |

Tested by the automated tests in Chromium (the engine of Chrome and Edge). Firefox and Safari use the same web standards but were not tested here.

### Inside Claude

`datenrolle.html` also runs as an artifact (a page that Claude shows in its own window, also in the Claude apps for phones). There, data loads by file picker, drag and drop, or paste, and all instruments play as usual. Two things differ, because Claude keeps artifacts in a closed frame:

- **Saving.** Claude asks before each file is saved and accepts only MP3 files and settings files. For WAV, OGG Vorbis, or MIDI, open the web address above. Some Claude apps cannot save files at all; the page then says so and links to the web address.
- **Offline.** An artifact needs Claude, so it does not work offline. The web address and `datenrolle.html` do.

---

## Deutsch

Datenrolle macht aus einer Tabelle Musik. Sie liest die Zeilen nacheinander, wie die Papierrolle eines selbstspielenden Klaviers: Jede Spalte ist eine Stimme oder eine Taste, jede Zeile ein Moment. Datenrolle läuft im Webbrowser, braucht kein Konto, und Ihre Daten verlassen Ihren Computer nie.

### In fünf Schritten loslegen

1. **Datenrolle holen.** Öffnen Sie <https://nebogipfel-moosbart.github.io/UseCreditDec3-SonicBoom/> im Browser. Oder laden Sie `datenrolle.html` herunter, von dieser Adresse oder aus diesem Repository: Datei auf GitHub öffnen und „Download raw file“ wählen.
2. **Öffnen.** Die Webadresse funktioniert nach dem ersten Besuch auch offline, und Ihr Browser bietet vielleicht an, sie als App zu installieren. Ein heruntergeladenes `datenrolle.html` öffnet sich per Doppelklick in einem aktuellen Chrome, Edge, Firefox oder Safari, ohne Installation und ohne Internet.
3. **Daten laden.** Ziehen Sie eine Tabelle auf die Seite, klicken Sie auf „Datei wählen …“, oder nutzen Sie „Daten einfügen“ für kopierte Zellen. Datenrolle liest CSV- (kommagetrennte Werte) und TSV-Text (tabulatorgetrennte Werte), Excel-Arbeitsmappen (XLSX und XLS), LibreOffice-Tabellen (ODS) und JSON (JavaScript Object Notation). Unordentliche Dateien werden repariert, und jede Reparatur wird aufgelistet; unter „Prüfen, wie die Daten gelesen wurden“ können Sie alles korrigieren, was falsch erkannt wurde. Noch keine Daten? Klicken Sie auf ein Beispiel.
4. **Anhören und Klang gestalten.** Drücken Sie „Abspielen“ oder die Leertaste. Die Leselinie wandert durch die Zeilen, und jede Spalte spielt ihre Töne. Probieren Sie einen fertigen Klang, wählen Sie ein Instrument (Klavier, Kalimba, Blockflöte, Xylofon, Marimba, Streicher, Glocken, Glasharmonika, Chor, Theremin, Schlagzeug oder der eingebaute Synthesizer), schalten Sie eine Spalte stumm oder solo, oder ändern Sie das Tempo. „Einstellungen speichern …“ legt Ihre Wahl in einer kleinen Datei ab, die Sie später wieder laden können.
5. **Musik speichern.** Wählen Sie unter „Als Audiodatei speichern“ MP3 (klein, läuft überall), OGG Vorbis oder WAV (Waveform Audio File Format: exakt, größer) und drücken Sie „Audiodatei speichern“. Die Datei landet in Ihrem Download-Ordner und klingt genauso wie beim Anhören. Wählen Sie stattdessen MIDI (Musical Instrument Digital Interface), um die Noten in einem Musik- oder Notenprogramm wie MuseScore zu öffnen.

### Gut zu wissen

- **Tastatur und Bildschirmleser.** Alles lässt sich mit der Tastatur bedienen (Tab zum Wechseln, Leertaste für Abspielen oder Pause, Escape für Stopp, Pfeiltasten auf dem Positionsregler für eine Zeile weiter) und hat eine gesprochene Beschriftung. Die Farben bleiben auch bei Farbenblindheit unterscheidbar.
- **Sprache.** Oben rechts wechseln Sie zwischen Deutsch und Englisch.
- **Schlagzeug und Theremin.** Mit dem Schlagzeug im Rollenmodus spielt jede Spalte eine eigene Trommel: Bassdrum, Snare, Hi-Hat und so weiter. Im Stimmenmodus spielen niedrige Werte tiefe Trommeln und hohe Werte Becken. Das Theremin gleitet von jedem Ton zum nächsten, sodass eine Spalte zu einer durchgehenden Linie wird; eine leere Zelle unterbricht die Linie.
- **Eigene Instrumente.** „SoundFont (.sf2) laden …“ liest eine SoundFont-2-Instrumentdatei. „Sample-Ordner laden …“ liest einen Ordner mit Aufnahmen, die nach Tönen benannt sind (etwa `C4.wav`), oder einen Ordner mit einer SFZ-Instrumentdatei. Prüfen Sie die Lizenz geladener Klänge, bevor Sie damit gemachte Musik weitergeben.
- **Große Dateien.** Datenrolle liest 100.000 Zeilen, ohne einzufrieren. Eine Audiodatei darf bis zu 15 Minuten lang sein; für längere Stücke erhöhen Sie das Tempo oder schalten die Schleife an und speichern einen Teil.

### Welche Datei öffnen?

| Datei | So öffnen | Hinweise |
|---|---|---|
| `datenrolle.html` | Doppelklick | Alles in einer Datei (etwa 6,5 MB), funktioniert offline. |
| Ordner `dist/` (nach einem Build) | Auf einen beliebigen Webserver legen, etwa GitHub Pages oder den Webspace Ihrer Bibliothek | Lädt schneller. Nach dem ersten Besuch funktioniert er offline, und Browser bieten an, ihn als App zu installieren. |
| `dist/index.html` | Doppelklick funktioniert **nicht** | Browser blockieren die separaten Skriptdateien einer Seite, die von der Festplatte geöffnet wird. Die Seite sagt das und verweist auf `datenrolle.html`. |

Die automatischen Tests laufen in Chromium (der Grundlage von Chrome und Edge). Firefox und Safari nutzen dieselben Webstandards, wurden hier aber nicht getestet.

### In Claude

`datenrolle.html` läuft auch als Artifact (eine Seite, die Claude in einem eigenen Fenster zeigt, auch in den Claude-Apps für Smartphones). Dort laden Sie Daten per Dateiauswahl, Ziehen und Ablegen oder Einfügen, und alle Instrumente spielen wie gewohnt. Zwei Dinge sind anders, weil Claude Artifacts in einem abgeschlossenen Rahmen ausführt:

- **Speichern.** Claude fragt vor jeder Datei nach und nimmt nur MP3-Dateien und Einstellungsdateien an. Für WAV, OGG Vorbis oder MIDI öffnen Sie die Webadresse oben. Manche Claude-Apps können gar keine Dateien speichern; die Seite sagt das dann und verlinkt die Webadresse.
- **Offline.** Ein Artifact braucht Claude und funktioniert deshalb nicht offline. Die Webadresse und `datenrolle.html` schon.

---

## For developers

Requires Node.js 22 or later. FFmpeg (`ffmpeg` and `ffprobe`) is needed for the export tests.

```
npm install
npm run dev           # development server
npm test              # unit tests (Vitest)
npm run build         # type check, then dist/ (multi-file app with service worker) and datenrolle.html (single file)
npm run test:browser  # browser tests (Playwright); run npm run build first
npm run fixtures      # regenerate the synthetic test files in tests/fixtures/
```

`npm run build` rewrites `datenrolle.html` in the repository root; commit it with the source so the download link stays current. The bundled sound sets in `public/sounds/` are rebuilt with `python3 scripts/build-sound-sets.py` (needs numpy, py7zr, and ffmpeg).

Project records: [PROGRESS.md](PROGRESS.md) (state of the work), [DECISIONS.md](DECISIONS.md) (choices with reasons and alternatives), [DEPENDENCIES.md](DEPENDENCIES.md) (every library and sound set with licence, release date, and size).

## Licence

MIT; see [LICENSE](LICENSE). The bundled sound sets are public domain (CC0 1.0); the MP3 encoder inside the app is LAME (GNU Lesser General Public Licence). Details in [DEPENDENCIES.md](DEPENDENCIES.md).
