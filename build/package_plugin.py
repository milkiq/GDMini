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
import hashlib
import json
import platform
import shutil
import sys
import zipfile
from pathlib import Path

HOME = Path(__file__).resolve().parents[1]
PLUGIN_SRC = HOME / 'addons/gdmini'


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open('rb') as f:
        for chunk in iter(lambda: f.read(1 << 20), b''):
            h.update(chunk)
    return h.hexdigest()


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


def assemble_plugin(stage_addon: Path, version: str, api_path: Path | None,
                    recorder_dir: Path | None, include_recorder: bool) -> None:
    if stage_addon.exists():
        shutil.rmtree(stage_addon)
    stage_addon.mkdir(parents=True, exist_ok=True)

    # 1. Editor plugin scripts & version-stamped plugin.cfg
    for name in ('plugin.cfg', 'plugin.gd', 'sdk_locator.gd', 'workbench.gd', 'platform.gd'):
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
    dist_dir = HOME / 'dist'
    if not (dist_dir / 'index.js').is_file():
        raise FileNotFoundError('Missing compiled dist/index.js. Run `npm run build` first.')
    copy_dir(dist_dir, sdk / 'dist', skip_suffixes=('.ts', '.map'))
    copy_dir(HOME / 'hosts', sdk / 'hosts')
    copy_dir(HOME / 'features', sdk / 'features')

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

    # planck (only package.json + dist/planck.mjs = ~0.38 MB)
    copy_file(nm / 'planck/package.json', sdk_nm / 'planck/package.json')
    copy_file(nm / 'planck/dist/planck.mjs', sdk_nm / 'planck/dist/planck.mjs')

    # @dimforge/rapier2d (only package.json + dist/rapier2d.mjs + rapier_wasm2d_bg.wasm = ~2.84 MB)
    copy_file(nm / '@dimforge/rapier2d/package.json', sdk_nm / '@dimforge/rapier2d/package.json')
    copy_file(nm / '@dimforge/rapier2d/dist/rapier2d.mjs', sdk_nm / '@dimforge/rapier2d/dist/rapier2d.mjs')
    copy_file(nm / '@dimforge/rapier2d/rapier_wasm2d_bg.wasm', sdk_nm / '@dimforge/rapier2d/rapier_wasm2d_bg.wasm')

    # ClassDB extension_api.json
    if api_path and api_path.is_file():
        copy_file(api_path, sdk / 'tools/extension_api.json')

    # Optional embedded custom GDScript recorder
    if include_recorder:
        if not recorder_dir or not recorder_dir.is_dir():
            raise FileNotFoundError(f'Missing recorder directory: {recorder_dir}')
        copied = 0
        for p in sorted(recorder_dir.iterdir()):
            if p.is_file() and (p.name.startswith('godot.') or p.suffix in ('.exe', '.dll')):
                copy_file(p, sdk / 'bin' / p.name)
                copied += 1
        if not copied:
            raise FileNotFoundError(f'No recorder binaries found in {recorder_dir}')


def main() -> int:
    parser = argparse.ArgumentParser(description='Assemble GDMini self-contained Godot plugin packages.')
    parser.add_argument('--version', default=json.loads((HOME / 'package.json').read_text('utf8'))['version'])
    parser.add_argument('--arch', default=default_arch())
    parser.add_argument('--out', type=Path, required=True)
    parser.add_argument('--api', type=Path, default=None, help='Path to Godot 4.8 extension_api.json')
    parser.add_argument('--allow-missing-api', action='store_true', help='CI smoke mode when extension_api.json is absent')
    parser.add_argument('--recorder-dir', type=Path, default=None, help='Directory containing custom GDScript recorder binaries')
    parser.add_argument('--with-recorder', action='store_true', help='Also emit full all-in-one zip and standalone recorder zip')
    args = parser.parse_args()

    out = args.out.resolve()
    out.mkdir(parents=True, exist_ok=True)
    pin = json.loads((HOME / 'build/toolchain.json').read_text('utf8'))

    api_path = args.api or (HOME / '.local/extension_api.json')
    if not api_path.is_file():
        if args.allow_missing_api:
            api_path = None
        else:
            raise FileNotFoundError(f'Missing extension_api.json at {api_path}. Pass --api or --allow-missing-api.')

    rec_dir = args.recorder_dir or (HOME / '.local' / pin['recorder_dir'])
    tag = f'v{args.version.lstrip("v")}'
    produced: list[Path] = []

    # 1. Slim plugin package (runtime + build pipeline + esbuild + api, without 81MB recorder)
    slim_stage = out / 'stage-slim/addons/gdmini'
    assemble_plugin(slim_stage, args.version.lstrip('v'), api_path, None, False)
    slim_zip = out / f'gdmini-godot-plugin-{tag}-{args.arch}.zip'
    write_zip(out / 'stage-slim', slim_zip)
    produced.append(slim_zip)

    # 2. Optional full all-in-one plugin + standalone recorder zip
    if args.with_recorder:
        full_stage = out / 'stage-full/addons/gdmini'
        assemble_plugin(full_stage, args.version.lstrip('v'), api_path, rec_dir, True)
        full_zip = out / f'gdmini-godot-plugin-{tag}-full-{args.arch}.zip'
        write_zip(out / 'stage-full', full_zip)
        produced.append(full_zip)

        rec_stage = out / 'stage-recorder'
        if rec_stage.exists():
            shutil.rmtree(rec_stage)
        rec_stage.mkdir(parents=True)
        for p in sorted(rec_dir.iterdir()):
            if p.is_file() and (p.name.startswith('godot.') or p.suffix in ('.exe', '.dll')):
                copy_file(p, rec_stage / p.name)
        rec_zip = out / f'gdmini-recorder-4.8-{args.arch}.zip'
        write_zip(rec_stage, rec_zip, arc_prefix='gdmini-recorder-4.8')
        produced.append(rec_zip)
        shutil.rmtree(rec_stage)
        shutil.rmtree(out / 'stage-full')

    # Keep unpacked slim folder only if requested? Clean staging so `out` has clean artifacts + `addons/gdmini`
    final_unpacked = out / 'addons'
    if final_unpacked.exists():
        shutil.rmtree(final_unpacked)
    (out / 'stage-slim/addons').replace(final_unpacked)
    shutil.rmtree(out / 'stage-slim')

    # Write SHA256SUMS.txt
    sums = [f'{sha256_file(p)}  {p.name}' for p in produced]
    (out / 'SHA256SUMS.txt').write_text('\n'.join(sums) + '\n', 'utf8', newline='\n')
    for p in produced:
        print(f'PACKED {p.name} ({p.stat().st_size / (1024 * 1024):.2f} MB)')
    return 0


if __name__ == '__main__':
    sys.exit(main())
