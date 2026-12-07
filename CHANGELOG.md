# Changelog

All notable changes to this project are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses
[Semantic Versioning](https://semver.org/).

## [0.17.5] - 2026-12-07

### Fixed
- Final renders on a dark solid background (e.g. the "Deep black" packshot) did not look like the
  view: the product's reflection on the floor was 3 to 5 times weaker, and seen from higher up the
  glossy floor reflected the studio lights as a large grey halo the view never shows. The final
  render was tracing its own physical floor. On every solid background it now puts the view's own
  ground (soft shadow and mirror reflection, exactly as set in the Light panel) under the traced
  product, in exports and in the live final-quality preview. Measured on the demo: identical
  reflection, product within 2 levels out of 255 of the view, on black and on white.
- The "Sweep" studio floor is now only traced behind an HDRI or a photo, when chosen; the premium
  packshots use "Auto".

## [0.17.4] - 2026-12-07

### Fixed
- Parts carrying labels or logos looked see-through in final renders, where the label was (inside
  walls and hidden parts visible through the label area). A label is an image laid exactly on the
  part's surface: in the final render, a ray passing through its transparent pixels also stepped
  past the part's own surface and entered the part. Labels now sit a hair above the surface
  (invisible, about 0.04 % of the model size), so the final render shows the part opaque under
  them, like the view. This is what made labelled enclosures look translucent — not their material.

### Added
- A message "A new version is ready — Reload" when the app has been updated while it was open.
  Open tabs now check for updates every hour and when you come back to them, instead of keeping
  the old version until the next full reload.

## [0.17.3] - 2026-12-03

### Fixed
- Final renders on a light solid background (e.g. the "Pure white" packshot) were washed out,
  flat and too yellow compared with the view: the physical white studio backdrop bounced a lot of
  light onto the product (+40 % on a front face, measured), then the automatic exposure brightened
  everything again. On light solid backgrounds the final render now keeps the exact background
  colour and composites the soft ground shadow of the view, like the fast view does; the automatic
  exposure only applies to a physical backdrop. Measured on a real enclosure: front face 182 in the
  final render vs 189 in the view (238 before). Dark backgrounds keep the glossy reflective floor.

## [0.17.2] - 2026-12-03

### Fixed
- Translucent ("milky") materials no longer surprise you in final renders. The fast view can only
  blur what lies behind them, so a translucent plastic looked opaque there while the path tracer
  showed it see-through (inside walls and back visible, washed-out labels on white backgrounds).
  The Material panel now says so for such materials, with a button to the final-quality preview,
  and a final render started with visible translucent parts asks first: render anyway, or look at
  the final-quality preview. Clear glass and clear plastics (low roughness) are not concerned.

## [0.17.1] - 2026-12-02

### Added
- A mini-game in the progress window of long exports (after a few seconds): a pixel-art dancer
  leaps over grand pianos (Space / up arrow / tap) and ducks under trumpets (down arrow / touch the
  lower half). It starts only when you press a key, Space never cancels the export (Esc does), and
  it can be turned off in Help (?).

### Fixed
- Final renders no longer show "Sample 0 / N · 0 %" without explanation while the engine prepares:
  "Preparing the render engine…" then "first pass…", with the bar moving during the first pass.
- Desktop builds: macOS installers are built on an Intel runner (universal app), the Apple Silicon
  queue being saturated.

## [0.17.0] - 2026-12-02

### Added
- Desktop app for Windows, macOS (Intel and Apple Silicon) and Linux, built with Tauri: installers
  (.exe / .msi, .dmg, .AppImage / .deb / .rpm) produced by GitHub Actions, double-click to open
  .lightkey / .step / .iges / .glb / .lkmat files (a second file opens in the running window), the
  system's "Save as" dialog for every export, external links in the system browser — docs/DESKTOP.md.
- Roadmap: the criteria for version 1.0.

## [0.16.0] - 2026-12-02

Batch G: geometry and automation.

### Added
- Mesh tools on the selection (Scene tab): smooth normals by angle, simplify (meshoptimizer),
  flip normals, close holes, split a mesh into parts, UV unwrap (xatlas, in a worker). They are
  recorded in the project and replayed on the source files at every load, undone with Ctrl+Z,
  removable all at once.
- STEP / IGES mesh quality (coarse, normal, fine, very fine): the model is re-tessellated in place,
  materials, positions, annotations and everything else kept. New imports use the last choice.
- Command palette (Ctrl+K): every command, view, export, environment, material, variant, studio and
  recent project, with fuzzy search and keyboard navigation.
- Batch jobs (Export tab or palette): one render per model from files or a whole folder, with the
  current look and the project's material rules, in a .zip; the open project comes back after.
- Scripting API `lightkey` for the browser console (render, select, apply materials, run commands,
  mesh tools, batch, projects) — docs/SCRIPTING.md.
- Large assemblies: picking (click, hover, drops, annotations) uses a bounding-volume hierarchy on
  dense parts, built in idle time after loading.

### Not done
- Rounded-edge shading of sharp CAD edges, native desktop build (Tauri) — see the roadmap.

## [0.15.0] - 2026-12-02

### Added
- Home screen with recent projects ("Projects" in the top bar, or the logo): thumbnails, dates, sizes,
  search, open, rename, duplicate and delete (with confirmation), browser storage used.
- Several projects saved in the browser: every model opened becomes its own project, saved
  automatically. Opening another model no longer replaces your work — the previous project stays in
  the list, and "Cancel" in the message goes back to it.
- First start: the home screen offers to open a file or the demo; an untouched demo is not saved.

### Changed
- The session saved by earlier versions is moved into the projects list automatically.
- "Reset the session" (crash screen) no longer erases anything: the faulty project is simply not
  reopened at start-up.

## [0.14.1] - 2026-12-02

Second pass on the audit, after a point-by-point check of the code.

### Added
- PDF boards embed the DejaVu Sans font when a text needs characters outside Western European
  ones (→, ≤, Greek, Cyrillic…): they print as typed. Boards with plain Latin text stay small.
- "↶ Bring back the previous scene" in Scene → Model after an import, a project, the demo or a
  revision replaced the scene (the message's Cancel button is no longer the only way back).
- Content-Security-Policy on the published pages: nothing can be loaded from another site and no
  injected script can run.
- The context menu opens from the keyboard (Shift+F10 or the Menu key) and is navigated with the
  arrow keys; the model tree is navigated with the arrow keys (→ expands, ← collapses).

### Fixed
- A file opened from the operating system at start-up could be overwritten by the restored
  session: it now waits for the start-up scene.
- Importing a revision checks the new geometry first and can be cancelled like other imports.
- An HDRI dropped together with a model is applied only after the scene replacement is confirmed.
- Values read from files are kept within sensible ranges (image size, samples, bounces, video
  length and frame rate…); assets and the auto-save are checked before use; files larger than
  1 GB are refused with a clear message (projects: 1.5 GB once decompressed).
- A message arriving right after an import keeps the import's Cancel button.
- Accessibility: names for the section / dimensions / human-scale switches and the flow colours;
  the export progress is a modal dialog (Esc cancels); the browser's prompt / confirm boxes are
  replaced by the app's dialogs; shortcuts are off while a dialog is open; status messages are
  announced from regular elements; Ctrl shows as ⌘ in every hint on a Mac; library tabs work with
  the arrow keys.

### Changed
- Faster start: the animation timeline and the model / HDRI loaders are downloaded when needed.
- Landing page: a note tells phone visitors the editor is designed for a computer.

## [0.14.0] - 2026-12-02

Robustness, security, offline and accessibility release (fixes from an external audit).

### Security
- Exported web viewers can no longer run code hidden in a text (callout, variant, view, option
  name): the data is written as escaped JSON and never executed. Colours are validated.
- Exported viewers are fully self-contained: three.js is bundled in the file (no CDN), the outdoor
  HDRI is embedded, and a Content-Security-Policy forbids any network access.
- Opening a glTF / OBJ never contacts another site: only the files you drop (and data: URIs) are
  loaded; missing or external companion files are reported.
- Every imported file is validated (.lightkey projects, .lkmat libraries, the auto-save): unknown
  keys are dropped, types / colours / enums / numbers are checked against the app's defaults, sizes
  are limited (decompressed projects ≤ 2 GB).
- Material-rule patterns are matched without regular expressions (no freeze on crafted patterns).
- The outdoor HDRI and the Draco decoder are served with the app (no third-party servers).

### Fixed
- Importing a model, opening a project or loading the demo no longer replaces unsaved work
  silently: a confirmation is asked, and the previous scene can be restored from the message.
- An invalid file never replaces the scene (meshes with invalid coordinates are removed; a file
  with no usable geometry is refused with a clear message).
- A malformed file can no longer crash the interface; if the interface ever crashes, an error
  screen offers "Reload" and "Reset the session", and the broken state is not saved.
- Losing the WebGL context (sleep, graphics switch, driver reset) no longer blanks the app: the
  view waits, recovers, or offers "Restart the display".
- Offline mode: the service worker's file list is generated from the build output (it listed
  deleted files, so installation failed); CI checks every precached file.
- The ground shadow was invisible (empty contact shadow): it shows again in the view, in final
  renders on an environment or photo background, and in the shadow pass of the compositing zip.
- "Frame" (F), preset views and the ortho lens fit the export frame, not only the window.
- Exploded views stay in the frame: in the app, in the exported viewer and in turntable videos.
- The view redraws after the outdoor HDRI loads (with a loading indicator) and after the side
  panels are shown / hidden.
- The line style gives back the previous background when you leave it.
- The demo button resets the camera, environment and settings, with a confirmation and a message.
- The parts / triangles counter follows copies and removals.
- Long callouts wrap (3 lines max, "…") on a soft background, in the view and in exports; the
  PDF board cuts texts with "…" and prints symbols outside Latin-1 (→, ≤, Greek…) readably.
- Video "1080p" is 1920 × 1080: with the "View" framing, videos use 16:9.
- Compositing passes: the beauty pass has no callouts; materials are listed with their displayed
  name and colour.
- GLB export: identical finishes share one material, named as in the app.
- STEP import: no superfluous "Group" level in the tree; the converter is kept between imports
  (faster), with a Cancel button and a 15-minute timeout.
- Clear messages instead of raw technical errors; "Unsupported format" lists STEP / IGES; dropping
  an image explains where images are used; empty tree searches say so.
- The demo model, its parts and the browser tab title follow the interface language.

### Changed
- New "Material" tab in the right panel (material editor and labels); the "Scene" tab links to it.
- The right panel's tabs are on two rows (readable labels).
- Tablets and small windows: the side panels float over the 3D view; first start below 1280 px
  opens with more room for the view; phones get a clear notice and larger touch targets.
- Accessibility: tree with roles and per-part labels (F2 renames), labelled sliders, lists and
  colour pickers, keyboard-reachable material swatches, ARIA tabs and toggles, announced messages,
  modal dialogs with focus trap and Esc; single-key shortcuts can be turned off (Help → ?).
- Shortcuts: Ctrl+D duplicates only when something is selected (otherwise the browser keeps it),
  Shift+D also duplicates, the performance meter moved from F3 to Shift+P, Space no longer starts
  the timeline when a button has the focus, shortcuts show ⌘ ⇧ ⌥ on a Mac.
- The app shows its version and licences (Help → About), the status bar says when a demo session
  is not saved, auto-save errors (full storage) are reported and the browser is asked to keep the
  saved session (persistent storage).
- The auto-save database is renamed (former auto-saves are moved automatically).
- Faster start: the English dictionary, the PDF, GLB / viewer and 360° exporters load on demand.
- App page: English metadata and Open Graph tags; manifest: English description, opens .lkmat,
  .hdr and .exr files.

## [0.13.0] - 2026-12-01

### Added
- Product in a photo (Camera tab → "Place in a photo"): the photo frames the export at its own
  proportions and size.
- Perspective match from two pairs of vanishing lines on the photo's ground (focal length, tilt and
  heading solved exactly), or from the 35 mm equivalent focal length stored in the photo's EXIF data.
  A dashed horizon shows the result while the lines are moved.
- Placement: a green point marks where the product stands; size in the image and product rotation.
- Light from the photo: trace one of the photo's shadows to aim a sun light, pick its colour in the
  photo, set its height and strength; the photo can light the product and appear in its reflections.
- Shadows on the photo: opacity, softness and tint (a shadow is never pure black).
- Layered Photoshop export (.psd): photo, shadows (multiply), floor reflection, cut-out product (current
  engine, including the final-quality one) and a hidden product mask, plus the flattened image —
  ready for Photoshop, Affinity Photo or Photopea.

## [0.12.1] - 2026-12-01

### Added
- AI denoiser for final renders: Intel Open Image Denoise running on WebGPU (oidn-web). 64 samples
  now give a clean image; also used by the live final preview once it has converged. Falls back to
  the previous filter when WebGPU is unavailable.

### Changed
- Final renders are 3–4× faster on the same GPU: tiles are submitted in adaptive batches with one
  GPU wait per batch and zero-delay yields (the previous per-tile wait was capped at 4 ms by the
  browser and left the GPU idle). The computer stays responsive.
- Default final quality: 64 samples with AI denoising; premium packshots 64 samples and 5 bounces.

## [0.12.0] - 2026-12-01

### Added
- Animation timeline ("Animation" in the top bar): clips for parts (move in mm along world axes,
  rotate about their centre, fade), exploded view, section sweep, camera orbit and dolly, flights to
  saved views or studios, focus pulls, light rotation and studio switches. Drag a clip to move it,
  its right edge to change its length, click the ruler to scrub, Space to play.
- Easing curves per clip: smooth, linear, ease in, ease out, bounce, instant.
- Animation wizard: 360° spin, explode and back, drop assembly (parts fall one by one and bounce
  into place), disassembly, approach, section reveal.
- Gravity settle: selected parts drop onto the ground or the part below (bounding boxes, no tipping).
- Video export from the timeline, with optional motion blur (4 or 8 sub-frames per frame).
- Clips never change the edit state: closing the timeline or ⟲ restores the scene exactly;
  animations are saved in projects.

## [0.11.1] - 2026-12-01

### Changed
- Much lower energy use: the viewport only renders when something changes (camera, edit, animation,
  flows, final preview still refining) instead of 60 times a second, and the pixel ratio is capped at
  1.5 on high-density screens. Exports keep their full resolution.
- Final-quality renders no longer flood the GPU: each tile waits for the GPU to finish before the
  next one, tile size adapts to keep every draw around 25 ms, so the computer stays usable and the
  OS no longer resets the GPU. The progress shows the remaining time.
- Premium packshot defaults: 6 light and glass bounces, stronger denoising and a 3-minute time limit
  (all adjustable).

## [0.11.0] - 2026-12-01

### Added
- Options and configurations (Scene tab): parts options (interchangeable parts: lengths, accessories,
  versions — choosing one shows its parts and hides the others) and colourways (several finishes for
  the same parts), created from the selection with a step-by-step assistant; kept across revisions.
- Studios (Camera tab): named shots remembering camera, lighting, background, ground, image style,
  depth of field, lens shift, frame and configuration; applied in one click, rendered all at once (zip).
- Web configurator: the exported viewer now lets clients choose options and colourways, switch
  variants, jump to studio and saved views (animated) and cut the product with a section slider.
  Hidden configurable parts are exported so every choice works offline in the file.
- Interactive 360° spin: 24 / 36 / 72 frames in one self-contained .html (drag, swipe, arrow keys,
  auto-play) with an iframe embed snippet copied to the clipboard.

### Changed
- Wording of the Twinmotion hint.

## [0.10.0] - 2026-12-01

### Added
- One-click premium packshots (Export tab): pure white, deep black and soft grey looks. Each sets a
  dedicated studio turned with the camera, a seamless background, an 85 mm lens, a slightly elevated
  3/4 view with straight verticals, neutral tone mapping, a light image style, a frame ratio chosen
  from the product's proportions and final-quality settings.
- Packshot and dark packshot lighting presets (large soft boxes, side strips, back lights).
- Final renders: automatic white point so a white (or grey) backdrop comes out exactly at the chosen
  colour; dark backgrounds get a glossy floor that fades out around the product (no wall reflecting
  the studio).

### Fixed
- Final renders on large images could exceed the GPU watchdog and reset the graphics context
  (black product afterwards): tracing now runs in 512 px tiles, and after any GPU reset the
  environments and the path tracer are rebuilt automatically.
- Solid background colours composited by the image style and final renders were treated as linear
  values: light greys and colours came out too dark. They are now exact.

## [0.9.0] - 2026-12-01

### Added
- Final-quality engine: progressive GPU path tracing (three-gpu-pathtracer) with accurate glass,
  reflections, soft shadows, indirect light and physical depth of field; samples, light and glass
  bounces, caustics ↔ smoothing, denoising and a time limit. Loaded on demand.
- Studio sweep backdrop for final renders on solid backgrounds (catches shadows and reflections);
  image styles, exact background colour or photo and transparent output work as with the fast engine.
- Live final-quality preview in the viewport, refined progressively and restarted on any change.
- Region render: draw a rectangle to render only a detail, at the export's pixel density.
- Compositing passes (.zip): beauty, alpha, shadows only, depth, normals, ambient occlusion, part and
  material ID masks without anti-aliasing, plus a CSV of the ID colours.
- Render queue: any combination of saved views × variants × environments, fast or final engine,
  file names from a template ({model} {view} {variant} {env} {engine} {n}), downloaded as one zip.

## [0.8.0] - 2026-12-01

### Added
- Lighting presets: soft studio, jewellery (black room with fine strips and points) and window
  interior, next to the light / dark studios and outdoor HDRI.
- Environment editor: soft boxes, strips and rings added to any environment (presets, outdoor or
  your own HDRI), with colour, intensity, size and direction.
- Click-to-place highlights: pick a light, click the product, and the light moves so its reflection
  appears at that point (environment and physical lights).
- Physical lights around the product: spot (beam angle, soft edge, shadows), point and area lights;
  they turn with the environment when “lights follow the camera” is on in videos.
- Backplate photo as background, framed on the export crop; reflective ground that shows only the
  product's reflection; light shadows caught on an invisible ground; all usable on transparent exports.
- Image styles: exposure, contrast, saturation, temperature, tint, vignette, bloom and chromatic
  aberration, with built-in presets and your own; the solid background or photo is left untouched.
- Depth of field with focus picking and f-stops; lens shift with “straighten verticals”.
- Saved views remember their image style, depth of field and lens shift.
- Every frame (viewport, PNG, video, PDF board) goes through the same final render.

## [0.7.0] - 2026-12-01

### Added
- New material types: metallic paint with real-size flakes (computed in the shader, independent of UVs),
  pearl paint (iridescence), gloss lacquer, translucent plastic, clear polycarbonate, frosted glass,
  brushed stainless steel, copper, brass, carbon fibre (real-size twill), fabric (sheen) and glowing / LED.
- Advanced material parameters: clear-coat roughness, specular, anisotropy and brushing direction,
  sheen, iridescence, flakes, opacity, thickness, body tint and distance, emission.
- Texture maps (colour, roughness, metalness, normal, bump, opacity) from PNG / JPG / WebP / SVG images,
  with box, planar, cylindrical and spherical projections in real millimetres, or the file's UVs;
  scale, rotation and offset.
- Labels and logos projected onto parts (decals), on several layers, following the exploded view,
  part moves and the section; size in millimetres, rotation, opacity, gloss.
- Project material library: save a tuned material, apply it to many parts, update every linked part,
  rename, import / export with its rules and images as `.lkmat`.
- Assignment rules by part or group name (substring or `*` / `?` wildcards).
- Revision import: replace the model by a new version of the file and keep materials, positions,
  copies, annotations, dimensions, labels, flows, variants and views; new parts get the rules.
- Images are stored in `.lightkey` projects (`assets/`) and in the auto-save.

### Changed
- Imported glTF materials are upgraded to physical materials so every parameter is editable.

### Fixed
- React key warning on selection outlines.

## [0.6.0] - 2026-11-30

### Added
- English interface. The language follows the browser on first visit and the FR / EN button in the
  top bar switches it at any time; the choice is remembered.
- Exports follow the interface language: PDF board titles and parts list, HTML viewer, file names,
  demo part names and number formatting.
- Lightweight i18n layer (`src/i18n.ts`, French source texts as keys) and `scripts/i18n-check.py`
  to list untranslated strings; translation guide in `CONTRIBUTING.md`.

## [0.5.0] - 2026-11-30

### Added
- Undo / redo (Ctrl+Z, Ctrl+Y) of the whole editable document: materials, positions, copies,
  names, visibility, exploded view, section, annotations and settings.
- Hierarchical scene tree with search, multi-selection (Ctrl / Shift), isolate, show all,
  per-group visibility and renaming (double-click).
- Move / rotate gizmo centred on the selection, world / local space, snapping in millimetres and degrees.
- Duplicates (Ctrl+D) and linear / circular patterns; copies are saved in projects and can be deleted.
- Right-click menu in the viewport; copy / paste materials; reset position; frame selection.
- Keyboard shortcuts with a cheat sheet (?), performance HUD (F3).
- Resizable and collapsible side panels (T / N), light theme; workspace layout remembered.
- Library materials and material edits apply to the whole selection.

### Fixed
- RAL codes are now kept in projects and variants.

## [0.4.0] - 2026-11-30

### Added
- Static landing pages in English and French with Open Graph cards, JSON-LD (software, source code, FAQ),
  sitemap and `llms.txt`; the application now lives at `/app/`.
- Rendered screenshots and a social preview image; public roadmap (`ROADMAP.md`).

### Fixed
- Exploded-view offsets of the demo model; pure white fills in the line-drawing style.

## [0.3.0] - 2026-11-30

### Changed
- Renamed the project to **Lightkey Studio** (repository `lightkey-studio`).
- Project files are now saved as `.lightkey`; `.lumiere` files from earlier versions still open, and
  existing browser auto-saves are kept.

## [0.2.0] - 2026-11-30

### Added
- Installable app (PWA): manifest, icons, offline cache via a service worker, “Installer l'application” button.
- Open `.lumiere`, STEP, IGES, glTF and OBJ files from the operating system with the installed app.
- Automatic deployment to GitHub Pages.

## [0.1.0] - 2026-11-30

First public release.

### Added
- Import of STEP / IGES (OpenCascade in a Web Worker), glTF / GLB and OBJ / MTL with real-world units.
- PBR material library, per-part editing, RAL Classic colours, drag-and-drop assignment.
- Studio and HDRI lighting, custom `.hdr` / `.exr`, tone mapping, contact shadows.
- Exploded views (per part or sub-assembly), cross-sections with filled or hatched caps.
- Render styles (realistic, clay, illustration, line drawing) and X-ray parts.
- Annotations with parts list, overall and free dimensions, human scale figure.
- Animated fluid flows along pipes.
- Camera presets, focal length up to pseudo-orthographic, saved views.
- PNG export up to 8K with framing guides; MP4 / WebM / PNG-sequence video export rendered frame by frame.
- Variants with batch export, A3 PDF presentation board, stand-alone HTML viewer, GLB export in metres.
- `.lumiere` project files and browser auto-save.
