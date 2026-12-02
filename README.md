# Lightkey Studio — free product rendering, exploded views & cross-sections in your browser

[![Open the app](https://img.shields.io/badge/Open%20the%20app-0ea5e9?style=for-the-badge)](https://alexlexlexlexlexlex.github.io/lightkey-studio/app/)
[![Website](https://img.shields.io/badge/Website-18181b?style=for-the-badge)](https://alexlexlexlexlexlex.github.io/lightkey-studio/)
[![License: MIT](https://img.shields.io/badge/License-MIT-22c55e?style=for-the-badge)](LICENSE)
[![Deploy](https://img.shields.io/github/actions/workflow/status/alexlexlexlexlexlex/lightkey-studio/pages.yml?label=deploy&style=for-the-badge)](https://github.com/alexlexlexlexlexlex/lightkey-studio/actions)

**Lightkey Studio is a free, open-source 3D product visualization tool that runs entirely in the web browser.** Import a CAD model (STEP from Fusion 360, SolidWorks, Onshape…) or a mesh (glTF, OBJ), dress it with PBR materials, light it with studio or HDRI environments, then produce packshots, **exploded views**, **cross-sections**, annotated technical illustrations, turntable videos, A3 PDF boards and shareable 3D viewers — no installation, no account, and your files never leave your computer.

![Exploded view of a product with numbered callouts, rendered with Lightkey Studio](public/media/hero.jpg)

| Cross-section with dimensions | Technical line drawing with parts list |
|---|---|
| ![Cross-section with filled caps and real-world dimensions](public/media/section.jpg) | ![Line-drawing style with numbered callouts and a bill of materials](public/media/technical.jpg) |

Built with [three.js](https://threejs.org), [React Three Fiber](https://r3f.docs.pmnd.rs) and [Tailwind CSS](https://tailwindcss.com).

> 🇫🇷 La documentation existe aussi en français : [README.fr.md](README.fr.md) · [Guide d'utilisation](docs/GUIDE_UTILISATEUR.md)
>
> The interface is available in **English and French**: it follows your browser language and the **FR / EN** button in the
> top bar switches it at any time. More languages are welcome — see [CONTRIBUTING.md](CONTRIBUTING.md#translations).

---

## Features

**Import**
- Drag & drop **STEP / IGES** (Fusion 360, SolidWorks, Onshape…) — converted in a Web Worker with OpenCascade, keeping the assembly tree, component names and CAD colours.
- **glTF / GLB**, **OBJ** (+ MTL and textures). Real-world units are detected (or set manually) so dimensions are true.

**Materials & lighting**
- PBR library: galvanised steel (procedural spangle), fibreglass, aluminium, powder coat, brushed metal and stainless steel, chrome, gold, copper, brass, anodised aluminium, **metallic paint with flakes**, pearl paint, gloss lacquer, plastics, translucent plastic, clear polycarbonate, rubber, glass, smoked and frosted glass, wood, ceramic, **carbon fibre**, fabric, **glowing / LED**.
- Per-part editing: colour, roughness, metalness, clear coat, specular, anisotropy and brushing direction, sheen, iridescence, flakes, opacity, transmission, IOR, thickness, body tint, emission — plus a **RAL Classic** colour picker.
- **Texture maps** (colour, roughness, metalness, normal, bump, opacity mask) with **real-size projections** (box, plane, cylinder, sphere, in millimetres) or the file's UVs; scale, rotation and offset.
- **Labels and logos** (PNG, SVG, JPG) projected onto parts, on several layers; they follow the exploded view and the section.
- **Project material library**: save a tuned material, reuse it on many parts, update them all at once; import / export as `.lkmat`.
- **Assignment rules** by part name (`screw*`, `seal`…) and **revision import**: re-import a new version of the CAD file and keep materials, positions, annotations, labels, variants and views.
- Click a part then a material, or drag a material onto a part.
- Lighting presets: light, dark and soft studios, jewellery (black room, fine strips), window interior, outdoor HDRI, plus your own `.hdr` / `.exr`. Intensity, rotation, AgX / ACES / neutral tone mapping.
- **Environment editor**: add soft boxes, strips and rings to any environment; **click a part to place a highlight** exactly where you want it.
- **Physical lights**: spot (with soft shadows), point and area lights placed around the product.
- Backgrounds: blurred environment, solid colour or **backplate photo**; contact shadows, light shadows and a **reflective ground** that also work on transparent exports.
- **Image styles**: exposure, contrast, saturation, white balance, vignette, bloom, chromatic aberration — presets, your own presets, and a style per saved view.
- **Camera**: depth of field with focus picking, **lens shift** and one-click “straighten verticals”.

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
- **One-click premium packshots**: pure white, deep black or soft grey — dedicated soft studio, seamless backdrop with soft shadow (or glossy floor reflection), 85 mm lens, 3/4 view with straight verticals, faithful colours and tuned final-quality settings; the white backdrop is exposed to pure white automatically.
- **Final-quality engine**: progressive GPU path tracing (accurate glass, reflections, soft shadows, indirect light, physical depth of field) with samples, bounces, caustics / smoothing, denoising, time limit and a studio sweep backdrop; **live final-quality preview** in the viewport.
- **Region render**: draw a rectangle to render only a detail at full export resolution.
- **Compositing passes** (.zip): beauty, alpha, shadows only, depth, normals, ambient occlusion, per-part and per-material ID masks.
- **Render queue**: views × variants × environments in one go, file names from a template.
- **Animation timeline**: clips to move, rotate or fade parts, explode, sweep the section, orbit / dolly the camera, fly to saved views, pull focus, turn the light and switch studios — with easing curves (including bounce), an animation wizard (360° spin, explode and back, drop assembly, disassembly, approach, section reveal), gravity settle and motion blur in video exports.
- **Video**: turntable, explode / reassemble, section sweep — rendered frame by frame to **MP4 (H.264)**, **WebM** or a **PNG sequence**.
- **A3 PDF presentation board**: overview, exploded view, section and a title block (parts list, finishes, overall dimensions).
- **Web viewer and configurator**: a single `.html` file your clients open in any browser — orbit, explode slider, annotations, **options and colourways to choose**, variants, studio views and an interactive section.
- **Interactive 360° spin**: a self-contained `.html` image sequence (drag / swipe, auto-play) with the embed code copied for your website.
- **Studios**: named shots (camera, light, background, image style, configuration) switched in one click and rendered all at once.
- **Options and configurations**: interchangeable parts (lengths, accessories, versions) and colourways per part, built from the selection with a step-by-step assistant.
- **Product in a photo**: import a photo, align vanishing lines on its ground and the camera is matched to the photo's perspective (or uses the focal length from its EXIF data); place, size and turn the product on the photo's ground, trace one of the photo's shadows to aim the sun, pick the light colour in the photo, let the photo light the product's reflections, tint and soften the shadows — then **export a layered Photoshop file (.psd)**: photo, shadows (multiply), reflection, cut-out product and its mask, ready for Photoshop, Affinity Photo or Photopea.
- **Mesh tools and automation**: smooth / flip normals, simplify, close holes, split, UV unwrap (replayed on the source files), STEP mesh quality, a command palette (Ctrl+K), batch renders of a whole folder and a scripting API ([SCRIPTING.md](docs/SCRIPTING.md)).
- **GLB export** of the current state in real metres, e.g. for Twinmotion / Unreal / Blender.
- **Projects**: a home screen with your recent projects (thumbnails, rename, duplicate, delete), each auto-saved in the browser; `.lightkey` files bundle the model, materials, views and settings to share or archive them.

### Safe by design

Nothing leaves your computer. Imported files are validated before use, models never fetch
external resources, unsaved work is never replaced without asking (and can be restored), and the
web viewers you send to clients are self-contained files that cannot run injected code.

## Why Lightkey Studio?

- **You need product visuals, not a render farm.** Packshots, exploded views, sections and annotated
  boards for a client deck, a datasheet or a website, in minutes.
- **It is free and open source.** A lightweight alternative to commercial product renderers for
  everyday presentation work — no licence, no watermark.
- **It reads your CAD files directly.** STEP/IGES are converted locally with OpenCascade (WebAssembly),
  keeping the assembly tree and part names, so exploded views work per sub-assembly.
- **It plays well with the rest of your pipeline.** Export GLB in real metres for Twinmotion, Unreal
  or Blender when you need full context scenes.

## Install as an app

Open <https://alexlexlexlexlexlex.github.io/lightkey-studio/app/> in **Chrome** or **Edge** and click **“Install the app”** in the top bar (or the
install icon in the address bar). You get:

- a desktop / Start-menu icon and its own window,
- **offline use** after the first launch (the STEP converter is cached too),
- double-click on `.lightkey`, `.lkmat`, `.step`, `.stp`, `.iges`, `.glb`, `.gltf`, `.obj`, `.hdr` and `.exr` files to open them in the app (with a confirmation before your current scene is replaced),
- automatic updates whenever a new version is published.

Everything stays on your computer: files are never uploaded. The installed app keeps its own
auto-save, separate from other browser sessions — use **Enregistrer** / `.lightkey` files to move a
project between them.

### Desktop app

Windows, macOS and Linux installers are built from the same code with Tauri — double-click to open
`.lightkey` / `.step` files and native "Save as" dialogs. See [docs/DESKTOP.md](docs/DESKTOP.md)
(download, first launch of unsigned apps, building it yourself).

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

Open `/app/?demo` to start an isolated session that does not read or write the auto-save.

`npm run build` also builds the runtime of exported viewers (`npm run viewer`, into
`public/viewer/`) and generates the service worker's file list from the build output;
`node scripts/check-sw.mjs` checks that every precached file exists (run in CI).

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

- [User guide](docs/USER_GUIDE.md) · [Guide d'utilisation (français)](docs/GUIDE_UTILISATEUR.md)
- [Architecture](docs/ARCHITECTURE.md) — how the code is organised and the main techniques (stencil section caps, display layer, overlay compositing, frame-by-frame export)
- [Project file format](docs/PROJECT_FORMAT.md)
- [Contributing](CONTRIBUTING.md) · [Code of conduct](CODE_OF_CONDUCT.md) · [Security](SECURITY.md) · [Changelog](CHANGELOG.md)

## Tech stack

React 19 · React Three Fiber 9 · drei 10 · three.js r187 · Zustand · Tailwind CSS 4 · Vite · TypeScript · occt-import-js (OpenCascade, WebAssembly) · Mediabunny (MP4/WebM muxing) · fflate · jsPDF.

## Roadmap

See [ROADMAP.md](ROADMAP.md): professional workspace (undo, scene tree, gizmo), advanced materials
(metallic paint, textures, decals), HDRI editor and physical lights, path-traced final renders,
studios and web configurators, keyframe animation, scripting.

## License

[MIT](LICENSE). Third-party components keep their own licenses — notably OpenCascade / occt-import-js (LGPL-2.1) and Mediabunny (MPL-2.0). See [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
