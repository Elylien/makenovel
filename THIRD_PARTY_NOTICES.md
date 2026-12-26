# Third-party components

MakeNovel integration code is licensed under MPL-2.0. Each third-party component retains its own license and copyright.

| Component | Pinned source | License evidence |
| --- | --- | --- |
| WebGAL 4.6.5 | `vendor/WebGAL`, commit in `upstream.lock.json` | Upstream `LICENSE`, package manifests |
| WebGAL Terre 4.6.5 | `vendor/WebGAL_Terre`, commit in `upstream.lock.json` | Upstream `LICENSE`, package manifests |
| Pixi static shader adapter `@pixi/unsafe-eval` 6.5.10 | `patches/webgal/0024-static-player-rendering.patch` and the WebGAL Yarn lock | MIT, packaged as `resources/notices/LICENSE.PixiStaticShaders.txt` |
| Engine runtime dependencies | WebGAL Yarn lock | Collected at build time as `resources/notices/LICENSES.Engine.txt` |
| `cloudlogjs` 1.0.12, console logging | WebGAL Yarn lock, https://github.com/MakinoharaShoko/CloudLog.JS | GPL-3.0, text in `resources/notices/LICENSE.GPL-3.0.txt` |
| Resource Han Rounded CN 0.990, © 2018–2019 Cyano Hao, portions © Adobe | `vendor/WebGAL` | SIL OFL 1.1, `resources/notices/LICENSE.Fonts.txt` |
| Source Han Serif CN 1.00, © 2017 Adobe Systems Incorporated, with Reserved Font Name 'Source' | `vendor/WebGAL` | SIL OFL 1.1, same text in `resources/notices/LICENSE.Fonts.txt` |
| OPPO Sans R 1.00, © 2019 OPPO | `vendor/WebGAL` | Copyright notice in the font only. OPPO offers the family free of charge. No license file accompanies the upstream copy |
| Interface sounds | `vendor/WebGAL` | `resources/notices/LICENSE.Sounds.txt` |
| Electron, Chromium and FFmpeg | `scripts/desktop/runtime.lock.json` | `LICENSE` and `LICENSES.chromium.html` beside the program |

The Live2D Cubism Core is not included. The engine only contains the open-source interface that would load it.

Complete source for the published player, including the patches applied to WebGAL, is in the tagged revision of https://github.com/Elylien/makenovel and its submodules.

Both top-level source repositories declare MPL-2.0. Their dependency trees, fonts, demo images, audio and optional model runtimes require separate review for any distributed binary or game. A source repository license is not a blanket asset license.

The Git submodules retain original sources and notices and link to the official repositories. When patched binaries are distributed, record the exact sources, modifications, license notices and source access instructions for that artifact.

Pre-release checklist: inventory the resolved dependency and asset versions, preserve required notices, identify any separately licensed optional components, replace unapproved demonstration assets, and review the actual distribution package. This preparation record does not certify all dependencies or assets for release.

References: [WebGAL](https://github.com/OpenWebGAL/WebGAL), [Terre](https://github.com/OpenWebGAL/WebGAL_Terre), [Mozilla MPL FAQ](https://www.mozilla.org/en-US/MPL/2.0/FAQ/).
