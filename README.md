# Pleats Projector

A free sewing pattern projector app. Project PDF sewing patterns onto your cutting table at true 1:1 scale, then cut straight from the light. No printing, no taping pages together.

- **Runs offline.** One HTML file plus a bundled copy of [pdf.js](https://mozilla.github.io/pdf.js/). No account, no internet, no install.
- **Private.** Your pattern is read in the browser and never uploaded anywhere. The hosted version counts which buttons get used (names and counts only, no files, no cookies, no ids); turn it off under About. It also stays off when your browser sends Do Not Track or Global Privacy Control, and when you run your own copy.
- **Free and open source** (MIT).

Hosted version: <https://plts.app/projector>

## Run it

**Easiest:** download this repository (Code → Download ZIP), unzip, and double-click `index.html`.

**Or with a tiny local server** (a bit faster on big PDFs, because pdf.js can use a background worker):

```bash
python3 -m http.server 8000
```

Then open <http://localhost:8000> on the computer connected to the projector.

## How to use

1. **Calibrate (once per setup).** Type the size of the grid area on your cutting mat, then drag the 4 red targets onto its corners. Click a target and use the arrow keys for 1 px steps (`Shift` for 10 px). Calibration is saved in your browser.
2. **Project.** Drop a PDF onto the page. A projector file (A0 / "projector" page) is shown as is. A pile of A4 / Letter pages is joined into one sheet automatically; set the trim until the lines meet.
3. **Check.** Hold a ruler against the yellow 10 cm square. If it is off, or turns red because the screen changed, recalibrate.
4. **Cut.** Drag the pattern on the table, in the overview, or nudge it with the arrow keys (1 mm, `Shift` 10 mm). `Q` / `E` rotate by 90°, `F` mirrors, `M` measures, `B` blanks the screen, `H` hides the panel.

Tips:

- **⧉ Own window** moves the controls to a separate window: put it on the laptop screen and the projector shows only the pattern. Double-click the projector window for full screen.
- **One colour on black** draws every line in one bright colour; **Thicker** widens lines without breaking dashes.
- Switch off sizes you don't need under **Layers / sizes** (works when the PDF has layers, as most indie patterns do).
- Patterns you open are kept in your browser with their position, layers and page join, and reopen from **Your patterns**.

## How it works

Calibration finds a [homography](https://en.wikipedia.org/wiki/Homography_(computer_vision)), a 3×3 matrix that maps millimetres on the mat to pixels on the projector, from the four corner points. The browser applies it as a CSS `matrix3d` transform, so the pattern is laid out in plain millimetres and the projector's tilt (keystone) is corrected for free. The PDF is rendered with pdf.js at a resolution matched to the projector so thin lines stay crisp.

## Develop

No build step: `index.html` plus plain scripts in `js/` (classic scripts, not modules, so the page also works from `file://`).

```bash
python3 tools/make-test-pdf.py    # examples/test-pattern.pdf: 10 cm square, 50 cm ruler, size layers
python3 tools/make-tiled-pdf.py   # examples/test-a4-tiles.pdf: 2×2 A4 pages to join
python3 tests/control_window.py   # headless Chrome over file://: the separate control window
python3 tests/measure.py          # measure lines and scale
python3 tests/calibration.py      # diagonals, named setups, overlap, lens
```

`tests/file-protocol.html` must print PASS when double-clicked. [ISSUES-MAP.md](ISSUES-MAP.md) lists what Pattern Projector users ran into and how this app handles each one.

`vendor/pdfjs/` holds pdf.js 3.11.174 (`pdf.min.js`, `pdf.worker.min.js`) from cdnjs, under the Apache-2.0 license in that folder.

## Roadmap

- [x] Join multi-page A4 / Letter PDFs into one sheet
- [x] Thicker lines and single-colour lines
- [x] Saved patterns, separate control window, overview
- [x] Measure tool and scale in %
- [x] Lens correction, named calibrations, diagonal check, page overlap
- [ ] Calibrate from a phone photo
- [ ] SVG and DXF import
- [ ] Installable offline app (PWA)

Contributions are welcome. Open an issue first for anything big.

## License

MIT, see [LICENSE](LICENSE). pdf.js is © Mozilla Foundation, Apache-2.0, see [vendor/pdfjs/LICENSE](vendor/pdfjs/LICENSE).
