# Scripting Lightkey Studio

Lightkey Studio exposes a small JavaScript API, `lightkey`, for automation. Open the app, press
**F12** (developer tools) and go to the **Console** tab. Everything below runs there, on your own
computer: nothing is sent anywhere.

The command palette (**Ctrl+K**, ⌘K on a Mac) and the **Export → Batch job** dialog cover the common
cases without code.

## Reading and changing the scene

```js
lightkey.version                 // e.g. "0.16.0"
lightkey.parts()                 // ["Outer wall", "Inner wall", …]
lightkey.state().envId           // any value of the app state (read-only snapshot)
lightkey.set({ envId: 'studio-dark', imageSize: 2560 })   // change settings
```

## Selecting parts and applying materials

Patterns use `*` (any text) and `?` (one character), case-insensitive.

```js
lightkey.select('screw*')                 // → number of parts selected
lightkey.presets()                        // available material presets
lightkey.applyMaterial('rubber')          // to the selection
lightkey.applyMaterial('stainless', 'screw*')   // to the parts matching a pattern
```

## Rendering

```js
const png = await lightkey.render({ engine: 'final', size: 2560 })   // PNG Blob
lightkey.download(png, 'hero.png')
```

`engine` is `'raster'` (fast) or `'final'` (path tracing); the current camera, framing and look are
used.

## Commands

Every entry of the command palette is a command:

```js
await lightkey.commands()        // [{ id, label, group }, …]
await lightkey.run('view-front')
await lightkey.run('export-pdf')
```

## Mesh tools

They act on the selection and are recorded in the project (replayed at every load, undone with
Ctrl+Z):

```js
await lightkey.meshTool({ kind: 'simplify', ratio: 0.3 })   // keep 30 % of the triangles
await lightkey.meshTool({ kind: 'smooth', angle: 40 })
await lightkey.meshTool({ kind: 'flip' })                    // also 'close', 'split', 'unwrap'
```

## Batch jobs

Render a list of models with the current look and the project's material rules, into one .zip:

```js
// files: File objects, e.g. from an <input type="file" multiple>
await lightkey.batch({ files, rules: true, framing: 'threeQuarter', engine: 'raster', size: 1920 })
```

Example — every model of a folder (Chrome / Edge):

```js
const dir = await showDirectoryPicker()
const files = []
for await (const h of dir.values()) if (h.kind === 'file') files.push(await h.getFile())
await lightkey.batch({ files, rules: true, framing: 'threeQuarter', engine: 'final', size: 2560 })
```

## Projects

```js
await lightkey.projects()              // saved projects, most recent first
await lightkey.openProject(id)
lightkey.open([file1, file2])          // open model / project files
```

Notes: the API is not available in the stand-alone viewers exported for clients. Scripts run with
the same rights as the page: only paste code you understand.
