# Architecture

Lightkey Studio is a single-page application (React 19 + React Three Fiber) with no backend. Every
file is processed in the browser.

```
src/
├── main.tsx, App.tsx        entry point, top bar, status bar, keyboard shortcuts, boot (auto-save restore)
├── store.ts                 Zustand store + the imperative `viewportApi` bridge
├── components/
│   ├── Viewport.tsx         <Canvas>, scene components, picking, overlays, drop zone
│   ├── Library.tsx          material & environment library (left panel)
│   ├── Inspector.tsx        right panel: Scène · Technique · Annoter · Caméra · Lumière · Export
│   └── ui.tsx               Slider, Toggle, Segmented, Section…
└── lib/
    ├── model.ts             loaders (glTF, OBJ, STEP/IGES via worker), normalisation, demo model
    ├── materials.ts         PBR presets, procedural textures, RAL table
    ├── display.ts           render styles, X-ray, hidden parts, outline/edge helpers
    ├── explode.ts           exploded-view engine
    ├── section.ts           clipping plane + stencil caps
    ├── overlay.ts           2D annotations, dimensions, parts list (screen + export)
    ├── flows.ts             animated fluid flows
    ├── render.ts            image / video export, framing, real-time preview
    ├── board.ts             A3 PDF board
    ├── exporters.ts         GLB (metres) and stand-alone HTML viewer
    ├── variants.ts          batch export of variants
    ├── project.ts           .lightkey files, auto-save (IndexedDB), variants capture/apply
    ├── nodes.ts             stable node indexing, material state (de)serialisation
    └── actions.ts           user actions shared by the UI (import, presets, demo)
public/occt/worker.js        STEP/IGES conversion worker (occt-import-js is copied next to it on install)
public/manifest.webmanifest  installable-app manifest (icons, file handlers)
pwa/sw-template.js           service worker template (precache list injected at build time)
scripts/make-icons.mjs       regenerates public/icons/*.png (no dependency)
```

## State

`store.ts` holds one Zustand store. React components subscribe to slices; non-React code reads it
with `useStore.getState()`. Three.js objects (the model, its meshes and materials) are mutable and
live outside React state: after mutating them, code calls `bump()` which increments `matVersion` so
panels and scene effects re-run.

`viewportApi` is a small imperative bridge filled by components inside the `<Canvas>`: the renderer
context (`gl`, `scene`, `camera`, `controls`, `setFrameloop`), picking, framing and camera moves.
Exports and other non-React code use it to drive the scene.

## Model pipeline

1. `loadModelFiles` returns a `THREE.Object3D` and the file's unit (`mm` for STEP, `cm` for OBJ from
   Fusion 360, `m` for glTF). STEP/IGES files are sent to `public/occt/worker.js`, which runs the
   OpenCascade WebAssembly build and returns meshes plus the assembly tree.
2. `prepareModel` wraps the object in a root group, scales it so its largest side is 2 units, puts it
   on the ground, gives every mesh its own PBR material and builds the `parts` list (one per mesh).
3. `realScale()` (world units per millimetre) converts back to real dimensions for cotes, the human
   figure, flow diameters and the GLB export.

Parts and nodes are identified across sessions by their index in `stableNodes()`, a deterministic
traversal that ignores helper objects added at runtime.

## Display layer (`display.ts`)

The material a user edits is the part's **real** material. When a render style (clay, line…) or
X-ray is active, a display material is shown instead and the real one is kept in
`mesh.userData.real`. All code that edits materials goes through `realMaterial()` /
`setRealMaterial()`. Illustration and line styles add two helpers per part: crease edges
(`LineSegments2`, pixel width) and an inverted-hull silhouette shader. Line widths are expressed in
screen pixels and rescaled for high-resolution exports (`setLineResolution`).

## Exploded view (`explode.ts`)

A *unit* is what moves as one block: each mesh, or the node at a given hierarchy depth
(sub-assembly). For each unit the engine stores its rest position, its world-space centre and the
matrix converting a world-space offset into its parent's space. `applyExplode` computes the offset
(vertical, radial or per axis, plus per-unit manual offset) and scales it by `amount`, so the same
function serves the slider, the video animation and the web viewer export (`unitDeltas`).

## Cross-sections (`section.ts`)

Parts get a shared `THREE.Plane` as clipping plane. Filled caps use the stencil technique: for every
capped part, its back faces increment and its front faces decrement the stencil buffer, so the
stencil is non-zero exactly inside the solid at the plane; a large plane drawn right after with
`stencilFunc = NotEqual` fills that area and resets the stencil. Helpers are transparent (to stay
out of the transmission pass used by glass) and live on layer 1 (so `ContactShadows` ignores them).
Hatching is a screen-space shader whose density is rescaled in exports.

## Overlay (`overlay.ts`)

Annotations, leader lines, the parts list and dimensions are drawn with Canvas 2D from projected 3D
anchors. The same `drawOverlay()` paints the on-screen overlay canvas every frame and is composited
over each exported image or video frame at output resolution, so exports match the screen.

Anchors are `{ node, p, n }`: a stable node index plus a local point and normal, so they follow the
exploded view. Callouts facing away from the camera or removed by the section are hidden.

## Exports (`render.ts`, `board.ts`, `exporters.ts`)

- **Framing**: the exported area is a crop of the viewport (`cropRect`). The camera uses
  `setViewOffset` so the crop is rendered at any resolution with identical framing.
- **Images**: the renderer is resized off-screen, UI helpers are hidden, the frame is rendered and
  composited with the overlay.
- **Video**: R3F's frame loop is paused (`setFrameloop('never')`) and each frame is produced with
  `advance()` after setting the animation state (camera orbit, explode amount, section position,
  flow clock). Frames are encoded with WebCodecs through Mediabunny (MP4/WebM) or saved as PNGs.
- **PDF board**: renders several views with temporary state changes, then lays them out with jsPDF.
- **GLB / viewer**: the live model is exported with `GLTFExporter` after temporarily restoring real
  materials, hiding helpers and replacing `userData` with clean extras (explode offsets, annotation
  markers). The viewer is a single HTML file embedding the GLB in base64 and loading three.js from a CDN.

## Installable app (PWA)

`vite.config.ts` contains a small plugin that injects the manifest / icon tags into `index.html` and,
at build time, emits `sw.js` from `pwa/sw-template.js` with the list of files to precache (hashed
bundles, icons, the OpenCascade worker and wasm). Navigations are network-first so updates arrive
as soon as the user is online; assets are cache-first; a few CDN assets (outdoor HDRI, Draco decoder)
are cached on first use. Files opened from the OS arrive through the `launchQueue` API (`App.tsx`)
and are imported once the auto-save restore has finished. The GitHub Pages workflow builds with
`BASE_PATH=/<repo>/`.

## Persistence (`project.ts`)

A `.lightkey` file is a zip containing `project.json` (see [PROJECT_FORMAT.md](PROJECT_FORMAT.md)),
the original model files under `model/` and an optional HDRI under `hdri/`. The same JSON plus the
source files are auto-saved to IndexedDB and restored on start-up.
