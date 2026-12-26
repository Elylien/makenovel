# Third-party components in MakeNovel Studio

MakeNovel code is licensed under MPL-2.0. Each component below keeps its own license and copyright. The player engine, its fonts and sounds are listed in `THIRD_PARTY_NOTICES.md`.

| Component | License evidence in this package |
| --- | --- |
| Electron, Chromium and FFmpeg of Studio | `LICENSE` and `LICENSES.chromium.html` beside `MakeNovel.exe` |
| Node.js backend runtime | `resources/node/LICENSE` |
| Backend packages | `LICENSE` files inside `resources/services/node_modules` |
| WebGAL Terre editor, MPL-2.0 | `LICENSE.Terre.txt` |
| Packages bundled into the editor page | `LICENSES.Editor.txt`, collected at build time. It includes `jschardet` (LGPL-2.1+) and `cloudlogjs` (GPL-3.0, text in `LICENSE.GPL-3.0.txt`) |
| Packages bundled into the player engine | `LICENSES.Engine.txt` |
| JetBrains Mono | SIL OFL 1.1, `LICENSE.JetBrainsMono.txt` |
| Windows export shell, WebGAL-electron with Electron 29.3.3 | `LICENSE.electron.txt`, `LICENSES.chromium.html` and `resources/app/LICENSE` inside `WebGAL_Electron_Template` |
| `steamworks.js` in the export shell | MIT for the wrapper. It contains Valve's Steamworks API libraries, which stay under Valve's terms. It starts only in games whose author sets a Steam AppID |
| Sample project art, music and voice in `WebGAL_Template` | Taken unchanged from the public WebGAL Terre repository. Upstream does not state separate terms for them. Replace them before publishing a game |

Complete source, including the patches applied to WebGAL and WebGAL Terre, is in https://github.com/Elylien/makenovel and its submodules. The release page names the exact revision.
