# User guide

Version française : [GUIDE_UTILISATEUR.md](GUIDE_UTILISATEUR.md)

This guide walks through the interface from left to right: library, 3D view, then the six tabs of the
right panel.

## 0. Installing the app

Open <https://alexlexlexlexlexlex.github.io/lightkey-studio/app/> in Chrome or Edge, then **“Install the app”** (top bar). The app
then opens from its icon, works offline and opens `.lightkey` and `.step` files
on double-click (right-click → Open with → Lightkey Studio the first time if Windows asks).

To pick up a project started elsewhere (for example on `localhost`), save it as a
`.lightkey` file, then open that file in the installed app.

## 1. Importing a model

Drag a file into the 3D view or use **Open / import…**.

| Software | Recommended export |
|----------|--------------------|
| Fusion 360 | File → Export → **STEP** |
| SolidWorks | Save As → **STEP AP214** (keeps colours) |
| Onshape, Inventor, FreeCAD… | STEP |
| Blender, SketchUp… | binary glTF (**.glb**) |

STEP keeps the assembly tree and component names: this is what makes it possible to explode by
sub-assembly and to get well-named annotations.

In **Scene → Model**, check once:
- **File unit**: the displayed dimensions must match reality.
- **Up axis**: if the model arrives lying down, choose “Z up”.

You can also drop an HDRI (`.hdr`, `.exr`) or a `.lightkey` project.

## 1b. Workspace

- **Scene tree** (Scene tab): search, ● dot to hide a part or a whole group,
  double-click a name to rename it, **Isolate** / **Show all**.
- **Selection**: click a part; Ctrl+click or Shift+click to add more; double-click in the view
  to go up to the parent assembly. Materials and settings apply to the whole selection.
- **Gizmo**: W to move, E to rotate, Q to return to plain selection; L toggles
  world / local space; S turns on snapping (steps in mm and degrees). It only appears with the
  explosion at 0%.
- **Copies**: Ctrl+D (or Shift+D) duplicates the selection (the gizmo turns on so you can place it); right-click →
  **Pattern** creates series of copies, linear (step in mm) or circular (around the model centre).
  Delete removes the selected copies.
- **Right-click** in the view: isolate, hide, X-ray, frame, duplicate, pattern, copy / paste
  material, reset position.
- **Undo / redo**: Ctrl+Z / Ctrl+Y (or the arrows in the top bar).
- **Panels**: drag their edge to resize them (double-click = default width),
  T and N to hide them; ☀ / ☾ for the light or dark theme; Shift+P shows performance. Single-key shortcuts can be turned off in the help (**?**), which also shows the version and licences.
- **Language**: the interface follows the browser language; the **EN / FR** button in the top bar changes it
  (exports — PDF board, parts list, viewer — follow the chosen language).
- **?** shows the full list of keyboard shortcuts.

## 2. Materials

- Click a part in the view (or in the **Scene → Parts** list), then a material from the
  library. You can also **drag** a material straight onto a part.
- The **All** button (shown when hovering over a material) applies it to every part.
- In the **Material** tab (or “Edit the selection's material →” in Scene): colour, roughness, metalness and the **RAL** field (e.g. `7016`). The collapsible
  groups give access to the rest: **Coating and reflections** (clear coat, anisotropy and brushing direction,
  sheen, iridescence), **Flakes** (metallic paint, size in mm), **Transparency** (opacity,
  transmission, index of refraction, thickness, body tint) and **Emission** (glowing parts, LEDs).
- **Textures**: choose an image (PNG, JPG, WebP, SVG) for colour, roughness, metalness,
  relief (normals or bump) or an opacity mask. **Placement** projects the image at its real
  size (box, plane, cylinder, sphere — pattern size in mm) or follows the file's UVs; rotation and
  offset are set below.
- **Project materials**: “+ Save to project materials” keeps the tuned material; it
  appears at the top of the library (click or drag to apply it, double-click to rename it).
  Parts stay linked: “Update” passes a tweak on to all of them. **Export / Import**
  (`.lkmat`) reuses them in another project.
- **Assignment rules** (bottom of the library): a name or pattern (`screw*`, `seal`) → a material.
  “Apply” dresses the whole model in one go; the rules also apply to new parts in a revision.
- **Reset** returns to the file's original material.
- The ● dot in front of each part hides or shows it.

### Labels and logos

**Material → Labels and logos → + Add a logo**, then click the part where you want it. The logo
follows the surface (cylinders included) and follows the exploded view and the section. Set width (mm), rotation,
opacity and gloss; “Move” repositions it with one click. Several labels can overlap
(↑ / ↓ for the layer order). An SVG stays sharp in 4K renders.

### New revision of the file

**Scene → Model → Import a new revision…** replaces the geometry with the new version
exported from CAD, keeping materials, positions, copies, annotations, dimensions, labels, flows,
variants and views. Parts are matched by their name and their place in the assembly; a message
shows how many were matched, added (dressed by the rules) or have disappeared.

## 3. Light and camera

- **Environments**: light, dark or soft studio, jewellery (black background, fine highlights for
  metals), window (interior), outdoor, or your own HDRI. Intensity and rotation.
- **Environment lights**: “+ Light” adds a soft box (rectangle, disc or ring)
  whose colour, intensity, size and direction you set. **Highlight…** then a click on the product places the
  light so that its reflection lands exactly at that spot.
- **Lights**: spot (beam angle, soft edge, cast shadow), point or area, placed around the
  product; “Highlight…” works for them too.
- **Background**: blurred environment, solid colour or **photo** (cropped to the export format);
  **Ground**: ground shadow and reflection (strength, blur). Shadows and reflection remain on a transparent background.
- **Camera**: preset views (3/4, front, sides, top…), focal length from 15 mm to **Ortho**
  (parallel lines, ideal for elevations and sections), saved views that can be renamed.
- **Depth of field**: “Pick focus point…” then a click on the part; the aperture (f/1.4 to
  f/22) sets the strength of the blur.
- **Lens shift**: shifts the image without tilting the camera; “Straighten verticals” levels the camera
  and compensates, for tall products with nicely parallel edges.
- **Image style**: exposure, contrast, saturation, temperature, tint, vignette, glow and
  chromatic aberration, with presets (Catalogue, Contrasty, Warm…) and your own. A solid background
  or a photo is left untouched. Each saved view keeps its style, its depth of field
  and its lens shift.
- Shortcuts: **F** frames, **Esc** deselects or ends a placement mode.

### Mesh tools and STEP quality

**Scene → Mesh tools** acts on the selected parts: **Smooth the normals** (edges sharper than the angle
stay crisp), **Simplify** (keep a percentage of the triangles, for lighter large assemblies), **Flip
the normals** (black or see-through part), **Close holes**, **Split into parts** (each piece of a mesh
becomes a part) and **Unwrap UVs** (clean texture coordinates for the “UV” projection). These
operations are recorded in the project and replayed every time it opens; Ctrl+Z undoes them and “Back
to the original geometry” removes them all. For a STEP / IGES file, **Scene → Model → Mesh** sets the
mesh density (Coarse to Very fine): the model is recomputed and everything else is kept.

## 4. Technical: exploded view, section, styles

- **Exploded view**: slider from 0 to 100%, direction (vertical, radial, X axis or Z axis), spacing,
  and “Explode by” part or by sub-assembly.
- **Selected part**: additional X/Y/Z offset, fixed part, X-ray, hide, and its
  behaviour in the section (filled cut face, no fill, or not cut).
- **Section**: X, Y or Z plane, position, kept side, fill (part colour, hatching,
  solid colour).
- **Render style**: Realistic, Clay, Illustration (outlines), Line (black drawing on a white background).

## 5. Annotate

- **Annotations**: “+ Place” then click on the parts. Each click creates a numbered callout,
  which can be renamed and reordered. “Callout + text” or “Numbered callouts” mode with a **parts list**.
- **Dimensions**: overall dimensions (height, width, depth) and free dimensions between two points.
  Dimensions are hidden in exploded view.
- **Fluid flows**: “+ New flow”, then click the points of the path in order
  (inlet → outlet). The “Snap points to the pipe centre” option automatically centres each
  point in the duct you click. Set colour, diameter, speed, direction and drip.
  Tip: use the section or X-ray to reach internal ducts.
- **Human scale**: a life-size silhouette next to the product.

## 6. Variants

In **Scene → Variants**, “+ Save current state” stores the materials and the visible
parts. ▶ applies a variant; “Export the variants” produces one PNG per variant in a zip.

## 7. Exporting

**Export** tab:
- **Framing**: 16:9, 4:3, 1:1, 4:5, 9:16, A4 or the whole view; the frame is shown in the view.
- **PNG image** up to 8K, transparent background possible.
- **Video**: turntable, breakdown (open or open & close), section sweep; MP4, WebM or
  PNG sequence; **Preview** button to check before exporting.
- **A3 board (PDF)**: title, subtitle, author, main view; exploded view and section as options.
- **Web viewer**: a single `.html` file to send to a client.
- **GLB**: the displayed state, in real metres, for Twinmotion, Unreal or Blender.

Annotations, dimensions, flows and the silhouette appear in images, videos and boards; the
selection outline and the interface never appear in them.

### Animation

**Animation** (top bar) opens the timeline below the view. “+ Clip” adds a movement: for
Move, Rotate and Fade, select the parts first. Drag a bar to shift it, its right
edge to lengthen it; click the ruler to move through time, Space to play. Clicking a
clip opens its settings (start, duration, curve — including “Bounce” —, values in mm or degrees).
The **Wizard** creates a complete animation in one click: 360° spin, explode and back, drop
assembly, disassembly, approach, section reveal. “Settle by gravity” drops the selected
parts down to the ground or the part below (computed with bounding boxes: one part does not
nest inside another). Clips do not change your scene: closing the timeline or ⟲ puts it
back exactly as before. For video: **Export → Video → Timeline**, with optional motion
blur.

### During long exports

After a few seconds, the progress window offers a mini-game: the dancer leaps over the pianos (Space or
up arrow) and ducks under the trumpets (down arrow). Esc always cancels the export; the game can be
turned off in the help (**?**). Keep the window in front: browsers slow down hidden tabs.

### Command palette, batch jobs and scripting

**Ctrl+K** opens the palette: type a few letters to find and run any action (view, export,
environment, material, variant, studio, recent project…). **Export → Batch job** renders one image
per model (files or a whole folder) with the current look and the project's material rules, into a
.zip; the open project comes back at the end. To go further, the `lightkey` API is used from the
browser console (F12): see [SCRIPTING.md](SCRIPTING.md).

### Options, studios and configurator

- **Scene → Options and configurations**: select the parts of an option, then “+ Parts
  option”; select the alternative, then “+ Choice” (choosing one hides the others). For
  colourways: select the parts, “+ Colourway”, change their material, “+ Choice”. Click a choice
  to apply it, double-click to rename it.
- **Camera → Studios**: “+ Save studio” stores camera, light, background, image style and
  chosen options. ▶ recalls a studio; “Render the studios” produces a .zip.
- **Export → Web viewer and configurator**: the .html file contains the options, colourways,
  variants, studio views and an adjustable section; your client chooses for themselves.
- **Export → Interactive 360° spin**: 24, 36 or 72 frames in an .html page that spins with the mouse or
  a finger; the `<iframe>` code for your website is copied to the clipboard.

### Place in a photo

In the tab **Camera → Place in a photo → + Import a photo** (JPEG, PNG or WebP). The photo
becomes the background and sets the export format (its proportions, its size).

1. **Perspective**: align the 2 red lines with two parallel edges on the photo's ground (table
   edge, tile joints, skirting board…) and the 2 blue ones with the perpendicular direction; a
   dashed yellow horizon line updates. Place the green point where the product should
   stand, then **Match the camera**. Without usable edges, **Photo's focal length** applies the focal length
   read from the EXIF metadata while keeping the current view.
2. **Placement**: “Size in the image” brings the product closer or moves it further away, “Product rotation”
   turns it on the ground. To move it, shift the green point, then match the camera again.
3. **Light**: **Trace a shadow in the photo** — drag from the foot of an object to the tip of its
   shadow; a sun is created and aimed the same way. **Pick the colour**: click a lit area of
   the photo. Set the sun's height and strength. “The photo lights the product” uses the photo for
   reflections and ambient light.
4. **Shadows on the photo**: opacity, softness and tint — pick a tint close to the photo's
   shadows rather than black.
5. **Export for Photoshop (.psd)**: a layered file (photo, shadows in Product / multiply mode, reflection,
   cut-out product, hidden product mask) to retouch in Photoshop, Affinity Photo or Photopea.
   With the “Final quality” engine, the product layer is rendered by path tracing.

The × next to the photo exits photo placement (the photo stays in the project).

### One-click premium packshot

**Export → Premium packshot**: choose **Pure white**, **Deep black** or **Soft grey**. The app
sets up in one go the studio (large soft boxes, side strips, back lights, turning with the
camera), the seamless background, the ground shadow or reflection, the 85 mm lens, a slightly
high-angle 3/4 view with straight verticals, the format (4:5, 1:1 or 4:3 depending on the product's proportions),
faithful colours and the final-quality render settings. Check the framing, then **Render the
packshot**. In the final render, the white background is exposed automatically to come out pure white. Everything stays
editable, and Ctrl+Z returns to the previous state.

The result also depends on the model: real fillets and chamfers (perfectly sharp edges do not
catch the light), separate parts and accurate materials make up most of the quality.

### Final-quality rendering, passes and render queue

> **Translucent materials** (translucent plastic, frosted glass…): the fast view shows them almost
> opaque, the final render partly see-through. For an enclosure, use an opaque plastic; to check, turn on
> the **final-quality preview** (the app offers it before the render).

- **Export → PNG image → Render engine**: “Fast” (instant) or “Final quality” (path
  tracing: accurate glass, reflections, soft shadows and indirect light). Set the **samples**
  (more = less noise), the **bounces**, the **glass bounces**, the **caustics ↔
  smoothing** trade-off, **denoising** and a **time limit**. The **studio backdrop** (“Sweep”) catches shadows and
  reflections on a solid background.
- **Final-quality preview in the viewport**: the image refines continuously; it starts again from scratch on every
  camera move or change.
- **Render region → Draw…**: draw a rectangle in the view; only that detail is rendered, at the same
  resolution as the whole image (ideal for checking a reflection without recalculating everything).
- **Compositing passes**: a .zip with beauty, alpha, shadows only, depth, normals,
  ambient occlusion and per-part / per-material masks (colours listed in `id_colours.csv`).
- **Render queue**: tick views, variants and environments; every combination
  is rendered and named according to the template (`{model}_{view}_{variant}_{env}`), in a .zip.
- Limitations: the section and the line style are not supported by the final engine; videos
  use the fast engine.

## 8. Projects and saving

- **Save** creates a `.lightkey` file (model, materials, views, annotations, settings).
- **Projects** (top bar, or the logo) opens the **home screen**: your recent projects with a thumbnail,
  date and size. Every model you open becomes a project **saved automatically** in the browser; opening
  another model creates a new project and the previous one stays in the list. Hover a thumbnail to
  **rename**, **duplicate** or **delete** a project. The last project reopens at start-up; on the first
  start, the home screen offers to open a file or the demo (a demo is only saved once it is changed).
- The home screen's footer shows the storage used: the browser may erase this data if it runs out of
  space, so keep your important projects as `.lightkey` files.
- `/app/?demo` opens an isolated session with the demo model (nothing is saved there; the status bar
  says so).
- After a new model is opened, the message offers **Cancel** to go back to the previous project. In a demo
  session (`?demo`) the app asks before replacing a modified scene, and **Scene → Model → ↶ Bring back the
  previous scene** stays available afterwards.
- Opened files are checked: an unreadable or malformed file is refused without touching the scene. If
  the interface still shows an error screen, **Reload** is usually enough; **Reset the session** stops the
  faulty project from reopening at start-up (the home screen shows; no project is deleted — delete it
  from the home screen if it causes trouble).
- If the graphics card resets (sleep, display change), the 3D view pauses and then resumes; otherwise
  click **Restart the display**. Your work stays intact.
- On a tablet the panels open over the view; on a phone the app is mainly for looking at the model.

## Known limitations

- With a transparent background, glass may look milky in the export.
- Very large assemblies (several million triangles) slow down the outline styles.
