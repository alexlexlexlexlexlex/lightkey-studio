# Third-party notices

Lightkey Studio's own source code is released under the [MIT License](LICENSE).
It depends on the following open-source components, which keep their own licenses.

| Component | License | Notes |
|-----------|---------|-------|
| [three.js](https://github.com/mrdoob/three.js) | MIT | 3D engine, loaders and exporters |
| [React](https://github.com/facebook/react) / React DOM | MIT | UI |
| [@react-three/fiber](https://github.com/pmndrs/react-three-fiber), [@react-three/drei](https://github.com/pmndrs/drei) | MIT | React renderer for three.js and helpers |
| [Zustand](https://github.com/pmndrs/zustand) | MIT | State management |
| [Tailwind CSS](https://github.com/tailwindlabs/tailwindcss) | MIT | Styling (build time) |
| [occt-import-js](https://github.com/kovacsv/occt-import-js) | LGPL-2.1 | STEP / IGES import (WebAssembly build of OpenCascade) |
| [Open CASCADE Technology](https://dev.opencascade.org) | LGPL-2.1 with additional exception | Bundled inside occt-import-js |
| [Mediabunny](https://github.com/Vanilagy/mediabunny) | MPL-2.0 | MP4 / WebM muxing |
| [fflate](https://github.com/101arrowz/fflate) | MIT | Zip for project files and PNG sequences |
| [jsPDF](https://github.com/parallax/jsPDF) | MIT | A3 PDF boards |
| [three-gpu-pathtracer](https://github.com/gkjohnson/three-gpu-pathtracer) | MIT | Final-quality path-traced renders (loaded on demand) |
| [three-mesh-bvh](https://github.com/gkjohnson/three-mesh-bvh) | MIT | Acceleration structure for the path tracer and for picking parts in large assemblies |
| [oidn-web](https://github.com/pissang/oidn-web) | MIT | AI denoiser for final renders (WebGPU, loaded on demand) |
| [Open Image Denoise weights](https://github.com/RenderKit/oidn-weights) (Intel) | Apache-2.0 | `public/oidn/rt_hdr.tza`, licence in `public/oidn/LICENSE.txt` |
| [ag-psd](https://github.com/Agamnentzar/ag-psd) | MIT | Layered Photoshop (.psd) export (loaded on demand) |
| [DejaVu fonts](https://dejavu-fonts.github.io) (dejavu-fonts-ttf) | Bitstream Vera / Arev licence (free) | DejaVu Sans embedded in PDF boards that contain text outside Western European characters; copied to `public/fonts/` with its licence |
| [Tauri](https://tauri.app) and its dialog / fs / opener / single-instance plugins | MIT or Apache-2.0 | Desktop app shell (`src-tauri/`), not used by the web app |
| [xatlas-web](https://www.npmjs.com/package/xatlas-web) | MIT | UV unwrapping (mesh tools, in a worker) |
| [meshoptimizer](https://github.com/zeux/meshoptimizer) (in three.js) | MIT | Mesh simplification (mesh tools) |

## OpenCascade / occt-import-js (LGPL-2.1)

The STEP/IGES converter is **not** compiled into the application bundle. `npm install` copies the
unmodified `occt-import-js.js` and `occt-import-js.wasm` files, together with their license texts,
from `node_modules/occt-import-js/dist` into `public/occt/`, where they are loaded at runtime by a
separate Web Worker (`public/occt/worker.js`). You can replace these files with your own build of
occt-import-js at any time. Their license texts are distributed alongside them
(`license.occt-import-js.txt`, `license.occt.txt`).

## Mediabunny (MPL-2.0)

Mediabunny is used unmodified as an npm dependency. Its source code is available at
<https://github.com/Vanilagy/mediabunny>.

## Runtime assets

- The "outdoor" environment is `public/hdri/rooitou_park_1k.hdr` (Poly Haven, CC0, from
  [pmndrs/drei-assets](https://github.com/pmndrs/drei-assets)), served with the app.
- Draco-compressed glTF files are decoded with the Draco decoder shipped with three.js
  (Apache-2.0), bundled with the app.
- Exported stand-alone viewers embed their own build of three.js r187 (MIT) and the viewer code;
  they load nothing from the network.
- The application loads no code or data from third-party servers.
