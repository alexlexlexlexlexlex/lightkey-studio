# `.lightkey` project format (version 1)

A `.lightkey` file is a standard **zip** archive (files saved by versions before 0.3.0 use the `.lumiere`
extension and `"app": "lumiere-studio"`; they open unchanged):

```
project.json          scene description (below)
model/<file>…         the original model file(s) as imported (STEP, GLB, glTF + .bin + textures, OBJ + MTL…)
hdri/<file>           optional custom environment (.hdr / .exr)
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
  "settings": { /* store settings, see below */ }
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
| `material` | object | `{ preset?, edited, color, roughness, metalness, transmission?, ior?, clearcoat? }` |

`preset` is a material preset id (e.g. `"galvanized"`, `"powder-ral"`, `"glass"`). When absent, the
part keeps its original material, with the listed parameters applied if `edited` is true.

### `settings`

Environment (`envId`, `envIntensity`, `envRotation`, `showEnvBackground`, `bgColor`, `bgBlur`,
`groundShadow`, `toneMapping`), exploded view (`explode`), section (`section`), display
(`renderStyle`, `xrayOpacity`, `lineWidth`), model (`fileUnit`, `upAxis`), annotations
(`annotations`, `annotStyle`, `measures`, `dims`, `scaleFigure`), `flows`, `variants`, camera
(`focal`, `views`) and export settings (`aspect`, `imageSize`, `transparentCapture`, `video`,
`board`).

Anchors used by annotations, measures and flows have the shape
`{ "node": <stable index>, "p": [x, y, z], "n": [x, y, z] }` with `p` and `n` in the node's local space.

Unknown fields are ignored and missing fields fall back to defaults, so older projects keep opening.
