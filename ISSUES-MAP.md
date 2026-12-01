# Lessons from Pattern Projector's issue tracker

[Pattern Projector](https://github.com/Pattern-Projector/pattern-projector) (MIT) is the best-known free projector app. Its issue tracker is a record of what goes wrong for real sewists. This file maps every **open** issue (54, as of 2026-11-30) and the relevant **closed** ones to what Pleats Projector does about it.

Status:

- **design**: avoided by how this app is built
- **done**: handled in this repo
- **planned**: on the roadmap, not built yet
- **n/a**: does not apply (feature we don't have, e.g. PDF export)
- **untested**: handled in code, not yet tried on that device or browser

## Calibration accuracy (the bugs that waste fabric)

| Issue | Complaint | Pleats Projector | Status |
|---|---|---|---|
| #309 #280 #429 #203 | Calibration silently wrong after the window, full-screen state or casting changes the screen size | Calibration stores the window size and full-screen state with the corners. On any mismatch a warning appears and the check square turns red | done |
| #393 | Can't set up the PDF on the laptop screen because the calibration warning blocks it | The warning is a banner, never a blocker. It can be dismissed and stays as a red dot on the panel. The panel can also move to its own window on the laptop | done |
| #345 | Warning is off-screen when the projection spills past the table | The warning is drawn in the centre of the calibrated mat | done |
| #360 | Grid goes blank when corners are crossed or concave | Corners that would make a concave or crossed shape are refused while dragging, and the outline turns red | done |
| #436 | No way to cancel a calibration and get the old one back | Calibrate has "Save" and "Cancel"; Cancel restores the previous corners | done |
| #312 | Reset doesn't save | Reset is a normal edit: saved with Save, undone with Cancel | done |
| #347 | Default corners ignore the mat's aspect ratio | Default corners use the mat's width and height | done |
| #187 #183 | Selected corner not obvious; no Shift-Tab | Selected corner is filled; Tab / Shift-Tab cycle corners | done |
| #334 #114 | Whole page moves or corners reset while dragging on iPad / during refresh | `touch-action: none` on the stage, calibration only changes on pointer events | done, iPad untested |
| #231 #140 #218 | Help getting corners square | Calibrate draws both diagonals and shows their expected length; type what the tape measure says and it names the two corners to move and about how many pixels | done |
| #436 (lens) | Barrel / pincushion distortion that 4 corners can't fix | "Lens" sliders (bend + centre height) warp the projection with an SVG displacement filter; the corners stay on the handles and dragging/measuring use the same correction. Lines lose anti-aliasing (1 px steps) while it is on. Chrome only so far | done, Safari/Firefox untested |
| #372 | Auto calibration | Calibrate → "From a photo": the projector shows 6 white dots, you photograph the table (any side, mirrored is fine) and tap the 4 grid corners on the photo. With one phone wired to the projector, "Take photo here" uses the camera inside the page, because the camera app would replace the mirrored dots; the preview is hidden for the shot. With a second camera, "Show dots" then "Choose photo". The dots give the screen → photo homography; the tapped corners come back as screen pixels and pre-fill the handles, which you can still nudge before Save. Offline, no libraries, the photo never leaves the page. Taps are the main error source, so a magnifier shows while placing them. Assumes a straight-line projector: do it before setting Lens. Tested on synthetic photos (`tests/autocal.py`, corners within 2 px, also through the page camera); not yet on real camera photos or phones | done, real photos and phones untested |
| #363 | "LU matrix is singular" crash | Degenerate corners are refused before solving, and a calibration that makes no shape (e.g. made while the window had no size) is never saved | done |

## Rendering and lines

| Issue | Complaint | Pleats Projector | Status |
|---|---|---|---|
| #418 #402 #202 #195 #325 | Inverting colours makes muddy browns; thicker lines break dashed lines or blank the screen | Line weight and colour are applied as vector settings while pdf.js draws (stroke width floor, single colour), not by post-processing pixels | done |
| #265 #314 #386 | Choppy or blurry lines with UST projectors or when magnifying | The PDF is redrawn at the resolution the projector actually shows. Previously found here too: rendering too dense made thin lines break up | done |
| #192 #410 #264 | Canvas memory crashes on Safari and Android with big patterns | Canvas size is capped (16 MP) and drawn once, no stacks of canvases | design, Safari untested |
| #318 #400 | Hover text from hidden layers | No text layer is drawn | design |
| #412 #339 #104 #50 | Layers that are OFF by default show anyway; duplicate or nested layers | pdf.js reads the PDF's own default layer state. Layers with the same name are grouped into one toggle | done |
| #315 #133 | PDFs load rotated or vanish on rotate | Page `/Rotate` is honoured by pdf.js; pattern rotation is a CSS transform, no re-render | done |
| #230 #172 #98 | Large or text-heavy PDFs slow or won't open | Rendering is cancellable and happens once per change | design |

## Moving, scaling, measuring

| Issue | Complaint | Pleats Projector | Status |
|---|---|---|---|
| #414 | 1/4" nudge too big | Arrow = 1 mm (1/16" in inches), Shift = 10 mm (1/2") | done |
| #355 #427 | Scaling jumps away from the centre | Scale changes keep the pattern point under the mat centre fixed (tested) | done |
| #376 | Scale should be a percentage | Scale is a % field with a 100% button; a note appears whenever it is not 100% | done |
| #248 | Fix scale by measuring a known length | Each measure line has "Is really…": type the true length and the pattern is rescaled to match | done |
| #361 #403 #249 #370 #381 | Line tool: type a length, keep direction when dragging, inaccurate when zoomed, hard to tap | Measure tool (`M`): lengths are read in mat millimetres, never screen pixels, so zoom and keystone don't affect them. Type a length to set a line along its direction; drag either end (24 px grab radius); `Shift` snaps to 15° | done |
| #301 #378 | Measure lines lost between sessions or after stitching changes | Lines are stored in pattern coordinates per page or join, saved with the project, and follow moving, rotating, mirroring and scaling | done |
| #256 #379 #91 | Overview / zoom-out box often wrong after rotating | Overview under Position: the mat and the pattern drawn from the same state as the projection, so it is right after rotating; drag it to move the pattern | done |
| #409 | Reset doesn't reset rotation | "Reset position" resets position, rotation and mirror | done |
| #184 | Shortcut to blank the screen | `B` blanks the projection | done |

## Working setup: screens, windows, saving

| Issue | Complaint | Pleats Projector | Status |
|---|---|---|---|
| #416 #393 #415 #88 #276 #310 | Menus sit on the projection, get cut off at the top, or cover the corners | "⧉ Own window" moves the panel into a separate window (works on `file://` too); the projector window shows only the pattern. Double-click the projector for full screen. Tested in Chrome, not yet in Safari/Firefox | done, Safari untested |
| #272 #215 #327 #436 #129 #150 | Layers, position, stitching lost on reload or next day; file won't reopen | Projects saved in the browser (IndexedDB): the PDF plus position, rotation, layers and page joining. The last 10 reopen from the panel. Without storage (some private windows) the list shows a hint and the app still works | done |
| #398 #229 | Calibration presets for different setups | "Saved setups": save a calibration by name, load it later; a warning shows if it was made at another window size | done |
| #335 | Projector sleeps while cutting | Screen wake lock while projecting | done, iPad untested |
| #309 #373 #188 #269 #213 #385 | Full screen quirks (F11 vs button, iOS) | The app checks the real window size, not how full screen was entered | done |
| #404 | White borders on iPhone PWA | `viewport-fit=cover` | done, untested |
| #348 | Landing colours ignore dark mode | The app is always dark: it's projected | design |

## Stitching multi-page PDFs

| Issue | Complaint | Pleats Projector | Status |
|---|---|---|---|
| (core gap) | A4 / Letter patterns must be tiled | Pages are joined automatically when the PDF is a pile of A4/Letter pages: columns, page list with empty spots, trim per side | done |
| #142 #166 #150 | Different margins, keyboard in inputs, position reset on every change | Every tile is sized from the first page's trimmed area; inputs keep normal keyboard editing; changing the join keeps the pattern where it is | done |
| #179 #233 #251 | Overlap instead of trim, steppers, measuring the overlap | "Overlap, mm" next to trim; overlapping pages are multiplied, so lines under the next page's margin stay. Native number inputs have steppers; the measure tool measures an overlap | done |
| #380 | Context menu on long-press increment buttons (Chrome OS) | Native number inputs, no custom hold-to-repeat buttons | design |

## Platforms and install

| Issue | Complaint | Pleats Projector | Status |
|---|---|---|---|
| #358 #424 #322 #336 | Safari / iPad errors and crashes | Plain pdf.js, no framework, no service worker | untested |
| #428 #243 | PDFs won't open / chunk load errors | One HTML file, no chunks; works offline from disk | design |
| #186 #210 | Offline support depends on a service worker | Works offline by opening `index.html` | design |
| #349 #368 #388 #267 #263 | PWA install button problems | No install button. Planned: optional manifest | n/a |

## Not applicable (features we don't have)

| Issue | Topic |
|---|---|
| #305 #320 #382 #426 #356 | Exporting stitched PDFs (pdf-lib bugs) |
| #319 | Mixing several patterns in one projection: out of scope for now |
| #432 #423 | SVG layers: will matter when SVG import lands (planned: any top-level `<g>` becomes a layer) |
| #51 | Test PDFs: `tools/make-test-pdf.py` builds them |
