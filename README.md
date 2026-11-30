# Pleats Pattern Projector

Project PDF sewing patterns onto your cutting table at true 1:1 scale, then cut straight from the light. No printing, no taping pages together.

- **Runs offline.** One HTML file plus a bundled copy of [pdf.js](https://mozilla.github.io/pdf.js/). No account, no internet, no install.
- **Private.** Your pattern is read in the browser and never uploaded anywhere.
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
2. **Project.** Drop a PDF onto the page. The largest page is picked for you, since that is usually the projector file (A0 / "projector" page).
3. **Check.** Hold a ruler against the yellow 10 cm square. If it is off, go back to step 1.
4. **Cut.** Drag the pattern on the table or nudge it with the arrow keys. `Q` / `E` rotate by 90°, `F` mirrors, `H` hides the panel.

Tips: use **Lines on black** mode to keep glare off the fabric, and switch off sizes you don't need under **Layers / sizes** (works when the PDF has layers, as most indie patterns do).

## How it works

Calibration finds a [homography](https://en.wikipedia.org/wiki/Homography_(computer_vision)), a 3×3 matrix that maps millimetres on the mat to pixels on the projector, from the four corner points. The browser applies it as a CSS `matrix3d` transform, so the pattern is laid out in plain millimetres and the projector's tilt (keystone) is corrected for free. The PDF is rendered with pdf.js at a resolution matched to the projector so thin lines stay crisp.

## Develop

Everything is in `index.html`. No build step.

```bash
python3 tools/make-test-pdf.py   # writes examples/test-pattern.pdf: 10 cm square, 50 cm ruler, two size layers
```

`vendor/pdfjs/` holds pdf.js 3.11.174 (`pdf.min.js`, `pdf.worker.min.js`) from cdnjs, under the Apache-2.0 license in that folder.

## Roadmap

- [ ] Tile multi-page A4 / Letter PDFs into one sheet
- [ ] Thicker lines and single-colour lines
- [ ] Measure tool (curves, armholes)
- [ ] SVG and DXF import
- [ ] Installable offline app (PWA)

Contributions are welcome. Open an issue first for anything big.

## License

MIT, see [LICENSE](LICENSE). pdf.js is © Mozilla Foundation, Apache-2.0, see [vendor/pdfjs/LICENSE](vendor/pdfjs/LICENSE).
