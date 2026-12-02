# Roadmap

Where Lightkey Studio stands compared with professional desktop product renderers, and the batches
planned to close the gap. Each batch is meant to ship on its own as a minor version. Contributions
are welcome on any item — open an issue to discuss the approach first.

Legend: ✅ done · 🟡 partial · ⬜ planned

## Where we are (v0.5)

| Area | Status | Notes |
|------|:------:|-------|
| Import (STEP, IGES, glTF, OBJ), real-world units | ✅ | Assembly tree, names and CAD colours kept |
| Scene tree, hide / show parts | ✅ | Hierarchical tree, search, multi-select, isolate, rename |
| Move / rotate / duplicate parts | ✅ | Gizmo with snapping, duplicates, linear / circular patterns |
| Material presets & per-part editing | ✅ | 15 presets, RAL Classic |
| Material types (metallic paint, translucent, emissive, toon…) | 🟡 | One physical model with presets; no dedicated types |
| Node-based material graph | ⬜ | |
| Textures & mapping (bump, normal, roughness, box / cylindrical / UV) | 🟡 | Procedural textures only |
| Labels / decals | ⬜ | |
| Studio & HDRI lighting | ✅ | Procedural studios, outdoor HDRI, custom HDR/EXR |
| HDRI editor, physical lights (area, spot, point, IES) | ⬜ | |
| Cameras, focal length, saved views | ✅ | Presets, focal 15 mm → pseudo-ortho |
| Depth of field, perspective match | ⬜ | |
| Image styles / post-processing | 🟡 | Tone mapping only |
| Studios (camera + environment + look + variant combos) | 🟡 | Saved views and variants exist separately |
| Model sets / multi-materials | 🟡 | Variants store materials + visibility |
| Exploded views, cross-sections, annotations, dimensions | ✅ | Beyond most renderers |
| Render styles (clay, illustration, line), X-ray | ✅ | |
| Final-quality path tracing, denoising | ⬜ | Real-time raster renderer today |
| Render passes (alpha, depth, normals, ID masks), region render, queue | 🟡 | Transparent PNG only |
| Animation | 🟡 | Turntable, explode, section sweep; no keyframe timeline |
| Web viewer / configurator / interactive turntable | 🟡 | Stand-alone viewer with explode + callouts |
| Scripting / automation | ⬜ | |
| Geometry tools (simplify, normals, UV unwrap, re-tessellate) | ⬜ | |
| Offline install, project files, auto-save | ✅ | PWA, `.lightkey` |

## Batch A — v0.5 · Professional workspace ✅ (English UI still to do)

Make day-to-day work faster and less error-prone.

- ✅ **Undo / redo** for materials, offsets, annotations and settings.
- ✅ **Hierarchical scene tree** with groups, search, multi-select, isolate (solo) and bulk visibility.
- ✅ **Transform gizmo** to move / rotate parts or groups; duplicate and pattern (linear / circular arrays).
- ✅ **Keyboard shortcuts** with an overlay cheat-sheet; right-click context menus in the viewport.
- ✅ **Status HUD**: FPS, triangle count, render resolution.
- ✅ **Collapsible / resizable panels**, light theme (layout remembered per browser).
- ✅ **English UI** and an i18n layer (follows the browser language, FR / EN switch).

## Batch B — v0.7 · Materials like a pro

The biggest visual gain for product shots.

- ✅ **Dedicated material types**: metallic paint (base, flakes, clear coat), pearl, translucent plastic,
  emissive, anisotropic metal, carbon fibre, fabric, plastic with transparency (X-ray and toon-like
  looks are render styles).
- ✅ **Texture maps** on any material (colour, roughness, metalness, bump, normal, opacity) with
  **mapping modes** (planar, box, cylindrical, spherical, UV) in real millimetres.
- ✅ **Labels / decals**: PNG, SVG or JPG logo on a part, size / rotation / opacity, several layers.
- ✅ **In-project material library** (reuse a tuned material on many parts) and import / export (`.lkmat`).
- ✅ **Material templates**: automatic assignment by part-name rules.
- ✅ **Revision manager**: re-import an updated model and keep materials, annotations, labels and views.
- ⬜ True triplanar blending and on-surface dragging of textures and labels (sliders for now).
- ⬜ More colour systems (NCS, other palettes) alongside RAL.

## Batch C — v0.8 · Light & image

- ✅ **Environment editor**: soft boxes, strips and rings added onto any environment.
- ✅ **Physical lights**: area, spot and point; ✅ **click-to-place highlight** on a part.
- ✅ **Lighting presets** for product (soft / light / dark studio), jewellery and interior (window).
- ✅ **Backplates** and ground reflections / shadow catcher for compositing.
- ✅ **Image styles**: exposure, contrast, saturation, white balance, bloom, vignette, chromatic
  aberration — saved as presets and applied per view.
- ✅ **Camera**: depth of field with focus picking, lens shift and “straighten verticals”.
- ⬜ IES light profiles, sun / sky controls for outdoor HDRIs, tone curves.
- ⬜ Automatic perspective match to a photo (vanishing lines); today the match is manual
  (focal length, lens shift, camera height).

## Batch D — v0.9 · Final-quality rendering

- ✅ **Progressive path tracer** (WebGL) for final stills, with accurate glass, soft shadows,
  global illumination and physical depth of field, plus a live final-quality preview.
- ✅ **Render passes** for compositing: alpha, depth, normals, ambient occlusion, per-part / per-material
  ID masks, shadow layer.
- ✅ **Region render** and quality settings (samples, bounces, caustics, denoising, time limit).
- ✅ **Render queue**: views × variants × environments, with file-name templates.
- ⬜ AI denoiser (the current denoiser is an edge-preserving filter), WebGPU path tracer, cross-sections
  and line styles in final renders, path-traced videos.

## Batch E — v0.11 · Studios, configurations & interactive outputs

- ✅ **Studios**: named combinations of camera + environment + image style + configuration;
  switch in one click and render all.
- ✅ **Model sets** as parts options: alternative geometries / options (lengths, accessories) in one project.
- ✅ **Multi-materials** per part (colourways) and a **configurator assistant**.
- ✅ **Web configurator** export: a shareable page where clients pick colours and options.
- ✅ **Interactive turntable** (image-sequence 360° spin) export and embed snippet for websites.
- ✅ Viewer upgrades: options, variants, sections and studio views in the exported HTML viewer.
- ⬜ Textures and labels in the web configurator; studios in the render queue; 360° spins with the
  final-quality engine.

## Batch F — v0.12 · Animation

- ✅ **Timeline** with clips for parts (move, rotate, fade), camera (orbit, dolly, views, focus),
  exploded view, section, light and studio switches.
- ✅ Easing curves, **motion blur**, an **animation wizard** for common moves.
- ✅ **Gravity settle**: parts drop onto the ground or onto what is below (bounding boxes).
- ⬜ Free camera paths (splines), per-key curve editor, rigid-body physics with tipping and collisions,
  material animation (colour changes over time), timeline videos with the final-quality engine.

## Photo integration — v0.13

- ✅ **Perspective match** from vanishing lines on the photo's ground, or from the EXIF focal length.
- ✅ **Placement** on the photo's ground (point, size, rotation).
- ✅ **Light from the photo**: sun aimed from a traced shadow, colour picked in the photo, the photo
  as the environment for reflections.
- ✅ **Shadows and reflection on the photo** with tint and softness.
- ✅ **Layered PSD export** (photo, shadows, reflection, product, mask) for retouching in Photoshop,
  Affinity Photo or Photopea.
- ⬜ Automatic light estimation from the photo, ground planes other than the floor (tables, walls),
  occluders (photo objects in front of the product), in-app retouching brushes.

## Quality pass — v0.14 · Robustness, security, offline, accessibility

- ✅ Validated imports, crash screen with session reset, WebGL context-loss recovery.
- ✅ Confirmation and undo before a scene is replaced.
- ✅ Self-contained exported viewer (no CDN, escaped data, CSP), no third-party requests.
- ✅ Working offline install (generated precache list, CI check).
- ✅ Ground shadow, framing, exploded framing, video size, callout wrapping fixed.
- ✅ Tablet layout, phone notice, accessibility basics (roles, labels, keyboard, live messages).
- ✅ Unicode font (DejaVu Sans) in PDF boards when a text needs it.
- ✅ Home screen with recent projects, one auto-saved slot per project (v0.15).
- ⬜ Full phone layout (bottom sheets), Safari / Firefox and touch-gesture testing, screen-reader pass
  on every panel.

## Batch G — v0.16 · Geometry & automation

- ✅ **Mesh tools**: simplification, normal smoothing / flip, close holes, split objects, UV unwrap —
  recorded and replayed on the source files.
- ✅ **Re-tessellation** of STEP / IGES files at a chosen quality.
- ✅ **Scripting API** (browser console), **command palette** (Ctrl+K) and **batch jobs** (one render
  per model of a folder, same look and material rules).
- ✅ Large assemblies: accelerated picking (BVH), STEP conversion in a worker, coarse quality and
  simplification to lighten heavy models.
- ⬜ Rounded-edge shader for sharp CAD edges, instancing of repeated parts, progressive loading,
  batch jobs over variants × studios per model.
- ✅ **Desktop app** (Tauri) for Windows, macOS and Linux: installers, file associations, native save
  dialogs (v0.17, see docs/DESKTOP.md). ⬜ Code signing and automatic updates.

## Road to v1.0

Version numbers follow [semantic versioning](https://semver.org): while the major number is 0, the
project file format and features may still change between versions. 1.0 means a promise of
stability. It will be tagged when:

- ⬜ **The `.lightkey` format is frozen**: every file saved since 0.x opens in 1.x, checked by tests
  on a collection of real project files.
- ⬜ **Automated tests run on every change**: unit tests (validation, mesh operations, project
  save / load, rules) and end-to-end tests (import STEP → material → render → every export) in CI.
- ⬜ **Real CAD files are validated**: a set of real assemblies (from a few parts to several thousand)
  opens, renders and exports correctly, within a stated performance budget.
- ⬜ **Every supported platform is checked**: Chrome, Edge, Firefox ✅, Safari, and the desktop apps
  on Windows, macOS and Linux.
- ⬜ **No known data-loss or crash bug is open**, and the external audit's second pass is done.
- ⬜ **Desktop apps are signed** (or the unsigned first launch is clearly documented ✅) and the
  documentation (French and English guides, scripting, formats) is complete.

## Batch H — v1.x · Collaboration & AI

- Shareable hosted viewer links and comments / markup on views.
- Shared material and asset libraries (community packs).
- Local AI helpers: background generation for packshots, upscaling, automatic part naming,
  material suggestions — running on-device.

## Suggested order

**A → B → D → C → E → F → G → H.** Batch A pays back on every later feature, Batch B and the
path tracer (D) bring the largest jump in perceived quality, and studios / configurators (E) turn
the tool into a sales asset.
