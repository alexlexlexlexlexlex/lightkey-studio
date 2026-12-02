# `.lightkey` project format (version 1)

A `.lightkey` file is a standard **zip** archive (files saved by versions before 0.3.0 use the `.lumiere`
extension and `"app": "lumiere-studio"`; they open unchanged):

```
project.json          scene description (below)
model/<file>…         the original model file(s) as imported (STEP, GLB, glTF + .bin + textures, OBJ + MTL…)
hdri/<file>           optional custom environment (.hdr / .exr)
assets/<id>.<ext>     images used by texture maps and labels (PNG, JPG, WebP, SVG)
```

The demo model is not stored: `model.kind` is `"demo"` and it is rebuilt procedurally.

## `project.json`

```jsonc
{
  "app": "lightkey-studio",
  "version": 1,
  "model": { "kind": "files", "files": ["assembly.step"] },   // or { "kind": "demo" }
  "modelName": "assembly.step",
  "hdr": null,                                                  // file name in hdri/, if any
  "camera": { "position": [x, y, z], "target": [x, y, z], "fov": 26.99 },
  "nodes": [ /* per-node data, see below */ ],
  "settings": { /* store settings, see below */ },
  "assets": [ { "id": "4c88cec8", "name": "logo.svg", "type": "image/svg+xml", "file": "assets/4c88cec8.svg" } ]
}
```

Coordinates are in the application's normalised world space (the model's largest side is 2 units).

### `nodes`

Nodes are referenced by their index `i` in a depth-first traversal of the imported object
(helpers added at runtime are skipped). Only nodes with data are listed.

| Field | Type | Meaning |
|-------|------|---------|
| `i` | number | stable node index |
| `explode` | `{ offset: [x,y,z], fixed: boolean }` | manual exploded-view offset (world units at 100 %) / fixed part |
| `sectionMode` | `"cap" \| "cut" \| "exclude"` | behaviour in cross-sections |
| `hidden` | boolean | part hidden |
| `ghost` | boolean | part shown in X-ray |
| `material` | object | material state, see below |

#### Material state

```jsonc
{
  "preset": "paint-metallic",        // preset id; absent = the part's original material
  "edited": true,                    // parameters below override the preset / original
  "color": "#2a5ea8", "roughness": 0.38, "metalness": 0.75,
  "transmission": 0, "ior": 1.5, "clearcoat": 1,
  "ral": "7016",                     // optional RAL Classic code
  "p": { "clearcoatRoughness": 0.03, "sheen": 0, "sheenRoughness": 1, "iridescence": 0,
         "anisotropy": 0, "anisotropyRotation": 0, "thickness": 0,
         "attenuationDistance": null,  // null = infinity
         "emissiveIntensity": 1, "opacity": 1, "specularIntensity": 1, "bumpScale": 1 },
  "c": { "emissive": "#000000", "sheenColor": "#000000", "attenuationColor": "#ffffff", "specularColor": "#ffffff" },
  "normalScale": 1,
  "maps": { "map": "4c88cec8", "normalMap": null },   // asset id, null = removed, absent = preset's own
  "mapping": { "mode": "cylindrical", "axis": "y", "size": 100, "repeat": 1, "rotation": 0, "offset": [0, 0] },
  "flakes": 0.35, "flakeSize": 0.4, // metallic flakes (amount, size in mm)
  "name": "Sheet RAL 7016",          // custom material name
  "lib": "681c81d3"                  // project-library material it is linked to
}
```

`mapping.mode` is `box`, `planar`, `cylindrical`, `spherical` (projections in millimetres, `size` = one
tile) or `uv` (the file's UVs, `repeat` times). Older projects only have the first fields and open
unchanged.

### `settings`

Environment (`envId`, `envIntensity`, `envRotation`, `showEnvBackground`, `bgColor`, `bgBlur`,
`groundShadow`, `toneMapping`), exploded view (`explode`), section (`section`), display
(`renderStyle`, `xrayOpacity`, `lineWidth`), model (`fileUnit`, `upAxis`), annotations
(`annotations`, `annotStyle`, `measures`, `dims`, `scaleFigure`), `flows`, `variants`, camera
(`focal`, `views`), export settings (`aspect`, `imageSize`, `transparentCapture`, `video`,
`board`), labels (`labels`: `{ id, name, asset, anchor, size (mm), rotation (°), opacity, roughness }`),
lighting (`envLights`: `{ id, name, shape: "rect"|"circle"|"ring", color, intensity, width, height,
azimuth, elevation, on }`; `lights`: `{ id, name, type: "spot"|"point"|"area", color, intensity, azimuth,
elevation, distance, size, angle, softness, shadow, on }`, distances in model radii), image
(`imageStyle`, `stylePresets`, `dof: { enabled, focus, fStop }`, `lensShift: { x, y }`,
`backplate: { asset, on }`, `groundReflect: { on, strength, blur }`), final rendering
(`renderEngine: "raster"|"final"`, `final: { samples, bounces, transmissive, glossyFilter, timeLimit,
denoise, floor: "auto"|"sweep"|"none" }`, `region: { x, y, w, h } | null` as fractions of the frame,
`queue: { views, variants, envs, engine, template }`), configurations (`options`: `{ id, name,
kind: "parts"|"material", targets: [node], choices: [{ id, name, nodes?: [node], mat?: <material state> }],
current }`) the animation (`animation`: `{ duration, clips: [{ id, kind, start, duration, ease, nodes?, vec?,
reverse?, axis?, angle?, from?, to?, viewId?, studioId? }] }`) the photo integration (`photoMatch`: `{ lines: { x: [[p, p], [p, p]], z: [[p, p], [p, p]] }, origin: p,
distance, rotation, exifFocal, shadowOpacity, shadowColor, shadowSoftness, envFromPhoto }`, points `p`
as `[x, y]` fractions of the frame; the photo itself is the backplate asset and `aspect` is `"photo"`)
and studios (`studios`: `{ id, name, camera: { position, target, fov }, look: { …settings },
choices: { groupId: choiceId } }`), the project material library (`matLib`: `{ id, name, mat: <material state> }`) and assignment rules
(`matRules`: `{ id, pattern, target: "preset:<id>" | "lib:<id>" }`).

Files are validated when they are opened: unknown keys are ignored, values of the wrong type,
non-finite numbers, invalid colours or unknown options fall back to the defaults, and decompressed
projects are limited to 2 GB.

A `.lkmat` file (material library export) is JSON:
`{ "app": "lightkey-studio", "kind": "materials", "version": 1, "materials": [...], "rules": [...], "assets": [{ id, name, type, data: <data URL> }] }`.

Anchors used by annotations, measures, flows and labels have the shape
`{ "node": <stable index>, "p": [x, y, z], "n": [x, y, z] }` with `p` and `n` in the node's local space.

Unknown fields are ignored and missing fields fall back to defaults, so older projects keep opening.
