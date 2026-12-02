# Desktop app (Windows, macOS, Linux)

The desktop app is the same Lightkey Studio, packaged with [Tauri](https://tauri.app) in a native
window. It adds:

- an installer and a Start-menu / Applications / launcher entry;
- double-click on `.lightkey`, `.step` / `.stp`, `.iges` / `.igs`, `.glb` and `.lkmat` files (or
  "Open with") to open them — a second file opens in the running window;
- the system's **Save as** dialog for every export (images, videos, PDF, viewers, projects…);
- its own storage for the recent projects, separate from your web browser.

Everything still runs on your computer; the app contacts no server.

## Download

Installers are built by GitHub Actions (workflow **Desktop apps**):

| System | File |
|--------|------|
| Windows 10 / 11 | `Lightkey Studio_<version>_x64-setup.exe` (or the `.msi`) |
| macOS 11 or later (Intel and Apple Silicon) | `Lightkey Studio_<version>_universal.dmg` |
| Linux (x86-64) | `.AppImage` (any distribution), `.deb` (Debian / Ubuntu), `.rpm` (Fedora…) |

Releases tagged `v*` get a draft release on GitHub with these files.

## First launch: the apps are not signed yet

Signing requires paid certificates (Apple Developer Program, Windows code-signing certificate), so
the system warns the first time:

- **Windows** — SmartScreen: "Windows protected your PC" → **More info** → **Run anyway**.
- **macOS** — right-click the app → **Open** → **Open**. If macOS says the app "is damaged", run once
  in Terminal: `xattr -cr "/Applications/Lightkey Studio.app"`.
- **Linux** — AppImage: make it executable (`chmod +x Lightkey*.AppImage`) and run it.

## What depends on the system's web view

The app uses the web engine of the system: Edge WebView2 (Chromium) on Windows, WebKit on macOS and
Linux. On Windows everything behaves as in Chrome / Edge. On macOS and Linux:

| Feature | macOS (WebKit) | Linux (WebKitGTK) |
|---------|----------------|-------------------|
| 3D view, materials, exports PNG / PDF / viewer / GLB | ✅ | ✅ (speed depends on the graphics driver) |
| Final-quality render | ✅ | ✅ |
| AI denoiser (WebGPU) | recent macOS only; otherwise the classic denoiser | classic denoiser |
| Video MP4 / WebM (WebCodecs) | recent macOS | PNG sequence instead |
| Folder pick in batch jobs | choose files instead | choose files instead |

## Building it yourself

Requirements: Node.js 20+, [Rust](https://rustup.rs) and the
[Tauri prerequisites](https://tauri.app/start/prerequisites/) of your system.

```bash
npm install
npx tauri dev      # development window (Vite dev server)
npx tauri build    # installers in src-tauri/target/release/bundle/
```

The shell is in `src-tauri/` (`src/lib.rs`: opened files, single instance; `tauri.conf.json`: window,
file associations; `capabilities/default.json`: what the page may ask — save / open dialogs, writing
the chosen file, opening links in the browser).
