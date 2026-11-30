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
- **UI text** goes through `t()` from `src/i18n.ts` (see [Translations](#translations)). Keep strings short.
- Formatting: 2 spaces, single quotes, no semicolons (Prettier-compatible defaults).

## Translations

The interface uses a minimal gettext-style layer (`src/i18n.ts`). French is the source language: the
French text *is* the key, so a missing translation simply falls back to French.

```ts
import { t } from '../i18n'
t('Matériaux')                    // "Materials" in English
t('{n} pièce(s)', { n: 3 })       // placeholders in braces
```

- Strings that live in data (material names, environments, RAL colours, shortcut labels, view presets)
  stay French in the data and are translated where they are displayed: `t(material.name)`.
- **Adding a string**: wrap it with `t()` and add the English entry to `src/i18n/en.ts`.
  `python scripts/i18n-check.py` lists the `t('…')` keys that have no translation; on the dev server,
  `window.__lightkey.i18nMissing()` also lists data strings displayed since the page loaded.
- **Adding a language**: copy `src/i18n/en.ts` to `src/i18n/<code>.ts`, translate the values, then
  register it in `Lang`, `LANGS` and `DICTS` in `src/i18n.ts` and in the language button of `App.tsx`.
  Check it with `python scripts/i18n-check.py <code>`.

## Reporting bugs

Please include the browser and OS, the file format you imported (and, if you can share it, a
minimal file that reproduces the problem), what you expected and what happened. Console errors
(F12 → Console) help a lot.

## License

By contributing, you agree that your contributions are licensed under the [MIT License](LICENSE).
