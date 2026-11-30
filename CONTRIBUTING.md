# Contributing to Lightkey Studio

Thanks for your interest! Bug reports, ideas, translations and pull requests are all welcome.

## Getting started

```bash
git clone https://github.com/alexlexlexlexlexlex/lightkey-studio.git
cd lightkey-studio
npm install
npm run dev
```

Open <http://localhost:5173/app/?demo> to work on an isolated session (the demo model is loaded and the
browser auto-save is neither read nor written).

Before opening a pull request, make sure the project type-checks and builds:

```bash
npm run build
```

## Where things live

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for a tour of the code. In short:

- `src/store.ts` — the single Zustand store (UI state, scene settings, annotations, variants…).
- `src/components/` — React UI (`Viewport`, `Library`, `Inspector`, small `ui` primitives).
- `src/lib/` — framework-free logic: loading, materials, exploded view, section, display styles,
  overlay drawing, exports (image, video, PDF, viewer, GLB) and project files.

## Guidelines

- **TypeScript, strict mode.** Keep types precise; avoid `any`.
- **Keep three.js logic out of React when it must run per frame or during exports.** The export
  pipeline drives the scene imperatively (see `lib/render.ts`), so features that change the scene
  should expose plain functions (like `applyExplode`, `updatePlane`, `applyDisplay`).
- **Anything visible in the viewport should also appear in exports.** 2D elements are drawn by
  `lib/overlay.ts` both on screen and into exported frames.
- **Persist new settings** by adding their store keys to `SETTINGS_KEYS` in `lib/project.ts`; store
  per-part data in `userData` and serialise it through `stableNodes`.
- **UI text** is currently French. When adding strings, keep them short; an i18n layer is a welcome
  contribution.
- Formatting: 2 spaces, single quotes, no semicolons (Prettier-compatible defaults).

## Reporting bugs

Please include the browser and OS, the file format you imported (and, if you can share it, a
minimal file that reproduces the problem), what you expected and what happened. Console errors
(F12 → Console) help a lot.

## License

By contributing, you agree that your contributions are licensed under the [MIT License](LICENSE).
