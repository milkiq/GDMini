# Third-Party Notices

GDMini incorporates or bundles the following third-party open-source components:

## Godot Engine
- **License**: MIT License
- **Copyright**: Copyright (c) 2014-present Godot Engine contributors; Copyright (c) 2007-2014 Juan Linietsky, Ariel Manzur.
- **Usage**: Runtime behavioral compatibility, GDScript trace recorder patch built against Godot 4.8-stable, and MIT-licensed reference math/geometry algorithms. Full license text is included in `Godot-MIT.txt`.

## Chipmunk joint constraints

The 2D joint solver follows Godot Physics 2D and its Chipmunk constraint math. Copyright (c) 2007 Scott Lembcke. The exporter includes `build/Chipmunk-MIT.txt` when a game uses 2D joints.

## Planck.js
- **License**: MIT License
- **Website**: https://github.com/piqnt/planck.js
- **Usage**: Default pure-JavaScript 2D rigid-body physics backend (`--physics planck`).

## Compression

The runtime uses [pako](https://github.com/nodeca/pako) 3.0.3 for zlib, gzip and ZIP DEFLATE streams. Its MIT and Zlib notices are included in `build/Pako-MIT-Zlib.txt`. The FastLZ implementation follows the format of [FastLZ](https://github.com/ariya/FastLZ) by Ariya Hidayat, distributed under the MIT license in `build/FastLZ-MIT.txt`. The exporter includes these notices in games that request the corresponding codecs.

## Rapier2D (`@dimforge/rapier2d`)
- **License**: Apache License 2.0
- **Website**: https://github.com/dimforge/rapier
- **Usage**: Optional high-performance Rust + WebAssembly 2D physics backend (`--physics rapier`).

## esbuild
- **License**: MIT License
- **Website**: https://github.com/evanw/esbuild
- **Usage**: JavaScript/ESM bundler and dead-code tree-shaker used during mini-game export.

## Acorn

The exporter uses [Acorn](https://github.com/acornjs/acorn) to validate WeChat JavaScript syntax during packaging. The plugin includes the MIT license in `addons/gdmini/sdk/node_modules/acorn/LICENSE`. Exported games do not include Acorn.

## TypeScript
- **License**: Apache License 2.0
- **Website**: https://github.com/microsoft/TypeScript
- **Usage**: Development-time type checking and compilation of `@gdmini/engine2d`.

## fontTools

The full editor plugin optionally includes the pure Python modules of [fontTools](https://github.com/fonttools/fonttools) for build-time font subsetting. It is distributed under the MIT license. Packages built with `--fonttools-dir` include its license, external notices and version under `addons/gdmini/sdk/tools/fonttools/`. These tools are excluded from the generated games.

## Embedded Algorithms & Fonts
- **FastNoiseLite** (MIT License): 2D procedural noise implementation in `engine/noise.ts`.
- **OkColor** (MIT License): Perceptual color space helpers in `engine/color.ts`.
- **Open Sans** (SIL Open Font License 1.1): Default fallback bitmap/glyph rendering asset where applicable.
