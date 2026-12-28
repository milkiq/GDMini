"""Assemble self-contained GDMini Godot Editor plugin distributions.

Each release of GDMini publishes ready-to-use `addons/gdmini/` plugin zips:
  - slim:  ~22 MB uncompressed (~9 MB zip), includes JS runtime, Planck & Rapier,
           hosts, build pipeline, esbuild, and extension_api.json. Users either
           drop the recorder binary into `addons/gdmini/sdk/bin/` or point to a
           shared recorder folder once in the GDMini Workbench.
  - full:  all-in-one bundle that also embeds the custom Godot 4.8 GDScript
           trace recorder inside `addons/gdmini/sdk/bin/` (zero setup).
"""
import argparse
import json
import platform
import re
import shutil
import subprocess
import sys
import tempfile
import zipfile
from pathlib import Path

if __package__:
    from . import toolchain
else:
    import toolchain

HOME = toolchain.HOME
PLUGIN_SRC = HOME / 'addons/gdmini'


def check_output(out: Path) -> Path:
    addon = out / 'addons/gdmini'
    source = PLUGIN_SRC.resolve()
    if addon.is_relative_to(source) or source.is_relative_to(addon) or addon.resolve() != addon:
        raise ValueError(f'Plugin output overlaps the source or follows a link: {addon}')
    for folder in ('build', 'dist', 'hosts', 'features', 'node_modules'):
        if out.is_relative_to((HOME / folder).resolve()):
            raise ValueError(f'Cannot stage a package inside its inputs: {out}')
    if addon.is_dir() and any(addon.iterdir()):
        cfg = addon / 'plugin.cfg'
        if not cfg.is_file() or 'name="GDMini"' not in cfg.read_text('utf8').splitlines():
            raise ValueError(f'Refusing to overwrite an unrelated directory: {addon}')
    return addon


def copy_file(src: Path, dst: Path) -> None:
    dst.parent.mkdir(parents=True, exist_ok=True)
    shutil.copy2(src, dst)


def copy_dir(src: Path, dst: Path, skip_names=(), skip_suffixes=()) -> None:
    for p in sorted(src.rglob('*')):
        rel = p.relative_to(src)
        if any(part in skip_names for part in rel.parts):
            continue
        if p.is_file():
            if p.suffix in skip_suffixes:
                continue
            copy_file(p, dst / rel)


def write_zip(root_dir: Path, zip_path: Path, arc_prefix: str = '') -> None:
    zip_path.parent.mkdir(parents=True, exist_ok=True)
    with zipfile.ZipFile(zip_path, 'w') as z:
        for p in sorted(root_dir.rglob('*')):
            if not p.is_file():
                continue
            rel = p.relative_to(root_dir).as_posix()
            arc = f'{arc_prefix}/{rel}' if arc_prefix else rel
            info = zipfile.ZipInfo(arc, (2025, 1, 1, 0, 0, 0))
            info.compress_type = zipfile.ZIP_DEFLATED
            if p.suffix in ('', '.sh') and not p.name.endswith('.gdignore'):
                info.external_attr = 0o755 << 16
            z.writestr(info, p.read_bytes(), zipfile.ZIP_DEFLATED, compresslevel=9)
    with zipfile.ZipFile(zip_path) as z:
        bad = z.testzip()
        if bad is not None:
            raise RuntimeError(f'Corrupt zip entry {bad} in {zip_path}')


def default_arch() -> str:
    sys_name = platform.system().lower()
    mach = platform.machine().lower()
    if sys_name == 'windows':
        return 'win64' if '64' in mach else 'win32'
    if sys_name == 'darwin':
        return 'macos-arm64' if 'arm' in mach or 'aarch64' in mach else 'macos-x64'
    return 'linux-x64' if '64' in mach else f'linux-{mach}'


def bundle_fonttools(sdk: Path, installed: Path) -> None:
    """Include a pip --target installation without pinning the plugin to a Python ABI."""
    installed = installed.resolve(strict=True)
    package = installed / 'fontTools'
    metadata = list(installed.glob('fonttools-*.dist-info'))
    if len(metadata) != 1 or not (package / 'subset/__init__.py').is_file():
        raise ValueError('Expected a single fonttools installation under --fonttools-dir')
    dest = sdk / 'tools/fonttools'
    # The wheel has pure Python implementations of the optional native
    # extensions. Omit platform-specific binaries, generated C and pip files.
    for path in sorted(package.rglob('*.py')):
        copy_file(path, dest / 'fontTools' / path.relative_to(package))
    for name in ('LICENSE', 'LICENSE.external'):
        copy_file(metadata[0] / 'licenses' / name, dest / name)
    (dest / 'VERSION').write_text(metadata[0].name.removesuffix('.dist-info') + '\n', 'utf8', newline='\n')


def assemble_plugin(stage_addon: Path, version: str, api_path: Path | None) -> None:
    stage_addon.mkdir(parents=True)

    # 1. Editor plugin scripts & version-stamped plugin.cfg
    for name in ('plugin.cfg', 'plugin.gd', 'sdk_locator.gd', 'workbench.gd', 'dependency_dialog.gd', 'platform.gd'):
        src = PLUGIN_SRC / name
        if not src.is_file():
            raise FileNotFoundError(f'Missing plugin source file: {src}')
        if name == 'plugin.cfg':
            lines = []
            for line in src.read_text('utf8').splitlines():
                if line.startswith('version='):
                    lines.append(f'version="{version}"')
                else:
                    lines.append(line)
            (stage_addon / name).write_text('\n'.join(lines) + '\n', 'utf8', newline='\n')
        else:
            copy_file(src, stage_addon / name)

    # 2. Embedded self-contained SDK (hidden from Godot importer via .gdignore)
    sdk = stage_addon / 'sdk'
    sdk.mkdir(parents=True, exist_ok=True)
    (sdk / '.gdignore').write_text('# Prevent Godot from scanning/importing GDMini SDK files.\n', 'utf8')
    (sdk / 'package.json').write_text(
        json.dumps({'name': '@gdmini/engine2d', 'version': version, 'private': True, 'type': 'module', 'sideEffects': False}, indent=2) + '\n',
        'utf8', newline='\n'
    )
    copy_file(HOME / 'Godot-MIT.txt', sdk / 'Godot-MIT.txt')
    if (HOME / 'LICENSE').is_file():
        copy_file(HOME / 'LICENSE', sdk / 'LICENSE')
    if (HOME / 'THIRD_PARTY_NOTICES.md').is_file():
        copy_file(HOME / 'THIRD_PARTY_NOTICES.md', sdk / 'THIRD_PARTY_NOTICES.md')

    # Runtime JS, hosts, feature manifests
    # tsc leaves outputs from deleted or renamed modules in dist. Publish
    # exactly the current engine/**/*.ts entry set from tsconfig.json.
    engine = HOME / 'engine'
    sources = {p.relative_to(engine).with_suffix('.js') for p in engine.rglob('*.ts')
               if p.is_file() and not p.name.endswith('.d.ts')}
    if Path('index.js') not in sources:
        raise FileNotFoundError('Missing engine/index.ts. Package the plugin from a source checkout.')
    for relative in sorted(sources):
        compiled = HOME / 'dist' / relative
        if not compiled.is_file():
            raise FileNotFoundError(f'Missing compiled dist/{relative.as_posix()}. Run `npm run build` first.')
        copy_file(compiled, sdk / 'dist' / relative)
    copy_dir(HOME / 'hosts', sdk / 'hosts')
    copy_dir(HOME / 'features', sdk / 'features')
    copy_dir(HOME / 'skills/gdmini-adapt', sdk / 'skills/gdmini-adapt')
    copy_file(HOME / 'docs/spatial-editor.md', sdk / 'docs/spatial-editor.md')
    copy_file(HOME / 'docs/packages.md', sdk / 'docs/packages.md')
    copy_file(HOME / 'docs/compression.md', sdk / 'docs/compression.md')

    # Build scripts & codecs (exclude C++ recorder build sources & __pycache__)
    copy_dir(
        HOME / 'build',
        sdk / 'build',
        skip_names=('__pycache__', 'recorder', 'package_plugin.py', 'setup_tools.py'),
        skip_suffixes=('.pyc', '.pyo', '.o'),
    )

    # Minimal runtime & bundler node_modules (zero typescript, zero unused planck artifacts)
    nm = HOME / 'node_modules'
    sdk_nm = sdk / 'node_modules'

    # esbuild + platform binary
    copy_dir(nm / 'esbuild', sdk_nm / 'esbuild')
    esb_scope = nm / '@esbuild'
    if esb_scope.is_dir():
        for pkg in sorted(esb_scope.iterdir()):
            if pkg.is_dir():
                copy_dir(pkg, sdk_nm / '@esbuild' / pkg.name)

    # WeChat syntax preflight runs in Node, outside the game bundle.
    for name in ('package.json', 'dist/acorn.mjs', 'LICENSE'):
        copy_file(nm / 'acorn' / name, sdk_nm / 'acorn' / name)

    # Synchronous codecs for linked saves and archives. The bundler reads
    # the combined MIT and Zlib notice from the build directory.
    for name in ('package.json', 'dist/pako.mjs', 'LICENSE'):
        copy_file(nm / 'pako' / name, sdk_nm / 'pako' / name)

    # planck (only package.json + dist/planck.mjs = ~0.38 MB)
    copy_file(nm / 'planck/package.json', sdk_nm / 'planck/package.json')
    copy_file(nm / 'planck/dist/planck.mjs', sdk_nm / 'planck/dist/planck.mjs')

    # @dimforge/rapier2d (only package.json + dist/rapier2d.mjs + rapier_wasm2d_bg.wasm = ~2.84 MB)
    copy_file(nm / '@dimforge/rapier2d/package.json', sdk_nm / '@dimforge/rapier2d/package.json')
    copy_file(nm / '@dimforge/rapier2d/dist/rapier2d.mjs', sdk_nm / '@dimforge/rapier2d/dist/rapier2d.mjs')
    copy_file(nm / '@dimforge/rapier2d/rapier_wasm2d_bg.wasm', sdk_nm / '@dimforge/rapier2d/rapier_wasm2d_bg.wasm')

    # ClassDB extension_api.json
    if api_path:
        copy_file(api_path, sdk / 'tools/extension_api.json')


def main() -> int:
    parser = argparse.ArgumentParser(description='Assemble GDMini self-contained Godot plugin packages.')
    parser.add_argument('--version', default=json.loads((HOME / 'package.json').read_text('utf8'))['version'])
    parser.add_argument('--arch', default=default_arch())
    parser.add_argument('--out', type=Path, required=True)
    parser.add_argument('--api', type=Path, default=None, help='Path to Godot 4.8 extension_api.json')
    parser.add_argument('--allow-missing-api', action='store_true', help='Allow a structure-only slim package if the API is absent')
    parser.add_argument('--recorder-dir', type=Path, default=None, help='Directory containing custom GDScript recorder binaries')
    parser.add_argument('--with-recorder', action='store_true', help='Also emit full all-in-one zip and standalone recorder zip')
    parser.add_argument('--fonttools-dir', type=Path, help='Bundle fontTools from a trusted pip --target directory in the full plugin')
    parser.add_argument('--smoke', action='store_true', help='Test the staged full ZIP before publishing (requires --with-recorder)')
    args = parser.parse_args()

    if args.smoke and not args.with_recorder:
        parser.error('--smoke requires --with-recorder')
    if args.fonttools_dir and not args.with_recorder:
        parser.error('--fonttools-dir requires --with-recorder')
    version = args.version.removeprefix('v')
    if not all(re.fullmatch(r'[A-Za-z0-9][A-Za-z0-9._+-]*', part) for part in (version, args.arch)):
        parser.error('Invalid version or architecture for an archive name')

    out = args.out.resolve()
    final_addon = check_output(out)
    pin = toolchain.load_pin()
    root = toolchain.tools_root()
    api = args.api or toolchain.api_path(root)
    if not api.is_file() and args.allow_missing_api and not args.with_recorder:
        print('[warn] No extension_api.json. Packaging for structure checks only.')
        api = None
    else:
        toolchain.verify_file(api, pin['api_sha256'], 'API_VERSION')
    if args.with_recorder:
        rec_dir = toolchain.recorder_dir(pin, root, args.recorder_dir)
        toolchain.verify_recorder(pin, rec_dir, require_current=True)

    out.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix='.gdmini-package-', dir=out) as tmp:
        stage = Path(tmp)
        plugin = stage / 'plugin'
        addon = plugin / 'addons/gdmini'
        assemble_plugin(addon, version, api)
        if api:
            toolchain.verify_file(addon / 'sdk/tools/extension_api.json', pin['api_sha256'], 'API_VERSION')
        slim_zip = stage / f'gdmini-godot-plugin-v{version}-{args.arch}.zip'
        write_zip(plugin, slim_zip)
        produced = [slim_zip]

        if args.with_recorder:
            if args.fonttools_dir:
                bundle_fonttools(addon / 'sdk', args.fonttools_dir)
            # Add exactly the pinned files, then take them back out for the standalone archive.
            binaries = addon / 'sdk/bin'
            for name in pin['binaries']:
                copy_file(rec_dir / name, binaries / name)
            toolchain.verify_recorder(pin, binaries, require_current=True)
            full_zip = stage / f'gdmini-godot-plugin-v{version}-full-{args.arch}.zip'
            write_zip(plugin, full_zip)
            standalone = stage / 'recorder'
            binaries.replace(standalone)
            rec_zip = stage / f'gdmini-recorder-4.8-{args.arch}.zip'
            write_zip(standalone, rec_zip, arc_prefix='gdmini-recorder-4.8')
            produced += [full_zip, rec_zip]
            if args.smoke:
                subprocess.run([sys.executable, '-X', 'utf8', HOME / 'build/setup_tools.py',
                                'smoke', '--plugin-zip', full_zip], check=True)

        sums = stage / 'SHA256SUMS.txt'
        sums.write_text(''.join(f'{toolchain.sha256_file(p)}  {p.name}\n' for p in produced), 'utf8', newline='\n')
        files = [(p, out / p.name) for p in [*produced, sums]]
        toolchain.publish([*files, (addon, final_addon)])
    for path in produced:
        print(f'PACKED {path.name} ({(out / path.name).stat().st_size / (1024 * 1024):.2f} MB)')
    return 0


if __name__ == '__main__':
    try:
        sys.exit(main())
    except (ValueError, OSError, zipfile.BadZipFile, subprocess.SubprocessError) as error:
        raise SystemExit(str(error)) from error
