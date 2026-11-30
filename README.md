# Lightkey Studio

**A product visualization studio that runs in the browser.** Import a CAD or mesh model, dress it with PBR materials, light it with studio or HDRI environments, then produce packshots, exploded views, cross-sections, annotated technical boards, turntable videos and shareable 3D viewers — without installing anything.

**▶ Open the app: <https://alexlexlexlexlexlex.github.io/lightkey-studio/>** — or install it as a desktop app (see below).

Built with [three.js](https://threejs.org), [React Three Fiber](https://r3f.docs.pmnd.rs) and [Tailwind CSS](https://tailwindcss.com).

> 🇫🇷 La documentation existe aussi en français : [README.fr.md](README.fr.md) · [Guide d'utilisation](docs/GUIDE_UTILISATEUR.md)
>
> The user interface is currently in French. Translations are welcome — see [CONTRIBUTING.md](CONTRIBUTING.md).

---

## Features

**Import**
- Drag & drop **STEP / IGES** (Fusion 360, SolidWorks, Onshape…) — converted in a Web Worker with OpenCascade, keeping the assembly tree, component names and CAD colours.
- **glTF / GLB**, **OBJ** (+ MTL and textures). Real-world units are detected (or set manually) so dimensions are true.

**Materials & lighting**
- PBR library: galvanised steel (procedural spangle), fibreglass, aluminium, powder coat, brushed metal, chrome, gold, anodised aluminium, plastics, rubber, glass, smoked glass, wood, ceramic.
- Per-part editing (colour, roughness, metalness, transmission, IOR, clearcoat) and a **RAL Classic** colour picker.
- Click a part then a material, or drag a material onto a part.
- Studio light / studio dark (procedural light-formers) and outdoor HDRI, plus your own `.hdr` / `.exr`. Intensity, rotation, background blur, solid backgrounds, contact shadows, AgX / ACES / neutral tone mapping.

**Technical communication**
- **Exploded views**: vertical, radial or per-axis, per part or per sub-assembly, with per-part manual offsets and fixed parts.
- **Cross-sections** with filled caps (part colour, hatching or solid colour), per-part “cut / don't cap / keep whole”.
- **Render styles**: realistic, clay, illustration (colours + outlines), line drawing; **X-ray** parts.
- **Annotations**: numbered callouts with leader lines that follow the exploded view, optional parts list (bill of materials legend).
- **Dimensions**: overall width / height / depth and free point-to-point dimensions, in real units; **human scale figure**.
- **Animated fluid flows** drawn along pipes (snapped to pipe centrelines), with optional drip.
- **Variants**: store colourways / configurations and switch or batch-export them.

**Output**
- PNG up to 8K with framing guides (16:9, 4:3, 1:1, 4:5, 9:16, A4), transparent background option.
- **Video**: turntable, explode / reassemble, section sweep — rendered frame by frame to **MP4 (H.264)**, **WebM** or a **PNG sequence**.
- **A3 PDF presentation board**: overview, exploded view, section and a title block (parts list, finishes, overall dimensions).
- **Stand-alone web viewer**: a single `.html` file your clients open in any browser (orbit, explode slider, annotations).
- **GLB export** of the current state in real metres, e.g. for Twinmotion / Unreal / Blender.
- **Projects**: `.lightkey` files bundle the model, materials, views and settings; the session is also auto-saved in the browser.

## Install as an app

Open <https://alexlexlexlexlexlex.github.io/lightkey-studio/> in **Chrome** or **Edge** and click **“Installer l'application”** in the top bar (or the
install icon in the address bar). You get:

- a desktop / Start-menu icon and its own window,
- **offline use** after the first launch (the STEP converter is cached too),
- double-click on `.lightkey`, `.step`, `.stp`, `.iges`, `.glb`, `.gltf` and `.obj` files to open them in the app,
- automatic updates whenever a new version is published.

Everything stays on your computer: files are never uploaded. The installed app keeps its own
auto-save, separate from other browser sessions — use **Enregistrer** / `.lightkey` files to move a
project between them.

## Run from source

Requirements: [Node.js](https://nodejs.org) 20 or newer.

```bash
git clone https://github.com/alexlexlexlexlexlex/lightkey-studio.git
cd lightkey-studio
npm install      # also copies the OpenCascade runtime into public/occt
npm run dev      # http://localhost:5173
```

Production build (static files in `dist/`, can be hosted anywhere):

```bash
npm run build
npm run preview
```

The service worker (offline cache) is only registered in production builds. To build for a
sub-path, set `BASE_PATH` (the GitHub Pages workflow uses `/<repo>/`).

Append `?demo` to the URL to open an isolated session that does not read or write the auto-save.

## Supported formats

| Kind | Import | Export |
|------|--------|--------|
| CAD | `.step` `.stp` `.iges` `.igs` | — |
| Mesh | `.glb` `.gltf` (+ `.bin`, textures) `.obj` (+ `.mtl`) | `.glb` (metres) |
| Environment | `.hdr` `.exr` | — |
| Images / video | — | `.png`, `.mp4`, `.webm`, PNG sequence (`.zip` or folder) |
| Documents | — | A3 `.pdf`, stand-alone viewer `.html` |
| Project | `.lightkey` | `.lightkey` |

Video encoding uses the WebCodecs API (Chrome, Edge, recent Firefox and Safari). Writing PNG sequences straight to a folder uses the File System Access API (Chrome, Edge); other browsers get a `.zip`.

## Documentation

- [User guide (French)](docs/GUIDE_UTILISATEUR.md)
- [Architecture](docs/ARCHITECTURE.md) — how the code is organised and the main techniques (stencil section caps, display layer, overlay compositing, frame-by-frame export)
- [Project file format](docs/PROJECT_FORMAT.md)
- [Contributing](CONTRIBUTING.md) · [Code of conduct](CODE_OF_CONDUCT.md) · [Security](SECURITY.md) · [Changelog](CHANGELOG.md)

## Tech stack

React 19 · React Three Fiber 9 · drei 10 · three.js r187 · Zustand · Tailwind CSS 4 · Vite · TypeScript · occt-import-js (OpenCascade, WebAssembly) · Mediabunny (MP4/WebM muxing) · fflate · jsPDF.

## Roadmap ideas

- Native desktop build (Tauri) with OS-level file dialogs
- English UI and i18n
- Path-traced final renders
- Section and variants in the stand-alone viewer
- Undo / redo

## License

[MIT](LICENSE). Third-party components keep their own licenses — notably OpenCascade / occt-import-js (LGPL-2.1) and Mediabunny (MPL-2.0). See [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
