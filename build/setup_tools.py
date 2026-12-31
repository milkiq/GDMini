"""Unified local & CI toolchain bootstrap, recorder builder, and plugin smoke runner.

Single source of truth for:
  - Downloading & verifying pinned official Godot 4.8-stable + extension_api.json
  - Downloading Godot 4.8 source & building the custom GDScript Recorder
  - Exporting examples/route-lab and booting the four shipped bundles in Chromium

All pinned versions, commits, and SHA-256 checksums come from the host toolchain manifest.
"""
from __future__ import annotations

import argparse
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import urllib.request
import zipfile
from pathlib import Path

if __package__:
    from . import toolchain
    from .recorder.build_tool import verify_checkout
else:
    import toolchain
    from recorder.build_tool import verify_checkout

HOME = toolchain.HOME
BUILD_DIR = HOME / 'build'
TOOLCHAIN_FILE = toolchain.TOOLCHAIN_FILE
CACHE = toolchain.tools_root()
load_pin = toolchain.load_pin
sha256_file = toolchain.sha256_file


def download_verified(url: str, dest: Path, expected_sha256: str) -> Path:
    dest.parent.mkdir(parents=True, exist_ok=True)
    if dest.is_file():
        actual = sha256_file(dest)
        if actual == expected_sha256:
            print(f'[cache] Verified {dest.name}')
            return dest
        print(f'[warn] SHA-256 mismatch on cached {dest.name}, re-downloading...')

    print(f'[download] {url}')
    with tempfile.TemporaryDirectory(prefix='gdmini-download-', dir=dest.parent) as work:
        tmp = Path(work) / dest.name
        req = urllib.request.Request(url, headers={'User-Agent': 'GDMini-Setup/1.0'})
        with urllib.request.urlopen(req, timeout=300) as resp, tmp.open('wb') as out:
            total = int(resp.headers.get('Content-Length') or 0)
            done = 0
            last_pct = -10
            while True:
                buf = resp.read(1 << 18)
                if not buf:
                    break
                out.write(buf)
                done += len(buf)
                if total > 0:
                    pct = int(done * 100 / total)
                    if pct >= last_pct + 10:
                        print(f'  {pct:3d}% ({done / (1024 * 1024):.1f} / {total / (1024 * 1024):.1f} MB)')
                        last_pct = pct
        actual = sha256_file(tmp)
        if actual != expected_sha256:
            raise SystemExit(
                f'SHA-256 mismatch for {dest.name}:\n  expected: {expected_sha256}\n  actual:   {actual}'
            )
        tmp.replace(dest)
        print(f'[ok] Downloaded & verified {dest.name}')
        return dest


def find_mingw_env() -> dict[str, str]:
    env = os.environ.copy()
    if shutil.which('g++', path=env.get('PATH')):
        return env
    candidates = [
        Path(r'C:\msys64\mingw64\bin'),
        Path(r'C:\ProgramData\mingw64\mingw64\bin'),
        Path(r'C:\mingw64\bin'),
        Path(r'D:\msys64\mingw64\bin'),
        Path.home() / 'scoop/apps/mingw/current/bin',
        Path(r'D:\software\Scoop\apps\mingw\current\bin'),
    ]
    for d in candidates:
        if (d / 'g++.exe').is_file():
            env['PATH'] = str(d) + os.pathsep + env.get('PATH', '')
            print(f'[env] Using MinGW-w64 from {d}')
            return env
    raise SystemExit(
        'MinGW-w64 g++ not found on PATH.\n'
        'Install MSYS2 MinGW-w64 (or `scoop install mingw`) and ensure g++.exe is on PATH.'
    )


def ensure_recorder_deps(pin: dict, install_deps: bool, env: dict[str, str]) -> None:
    need_zstd = pin['python_zstandard']
    missing: list[str] = []
    if not shutil.which('scons', path=env.get('PATH')):
        missing.append('scons')
    try:
        import zstandard
        if zstandard.__version__ != need_zstd:
            missing.append(f'zstandard=={need_zstd}')
    except ImportError:
        missing.append(f'zstandard=={need_zstd}')

    if not missing:
        return
    if install_deps:
        print(f'[pip] Installing {" ".join(missing)} ...')
        subprocess.run([sys.executable, '-m', 'pip', 'install', *missing], check=True, env=env)
        return
    raise SystemExit(
        'Missing Python build dependencies for Recorder: ' + ', '.join(missing) + '\n'
        f'Run: python -m pip install {" ".join(missing)}\n'
        'Or re-run with: --install-deps'
    )


def cmd_godot(args: argparse.Namespace) -> int:
    pin = load_pin()
    release = pin['release']
    CACHE.mkdir(parents=True, exist_ok=True)
    api_path = CACHE / 'extension_api.json'

    mac = 'platform=macos' in pin['options']
    console = toolchain.editor_path(pin, CACHE) if mac else CACHE / pin['editor_console']
    if not args.force:
        try:
            toolchain.verify_editor(pin, console)
            toolchain.verify_file(api_path, pin['api_sha256'], 'API_VERSION')
        except toolchain.ToolError:
            pass
        else:
            print(f'[ok] Pinned Godot {release} & extension_api.json already verified in {CACHE}')
            return 0

    if mac:
        # Use the official installed .app, never flatten or re-sign the bundle.
        toolchain.verify_editor(pin, console)
        with tempfile.TemporaryDirectory(prefix='gdmini-api-', dir=CACHE) as tmp:
            stage = Path(tmp)
            subprocess.run([console, '--headless', '--log-file', stage / 'godot.log', '--dump-extension-api'],
                           cwd=stage, check=True)
            toolchain.verify_file(stage / api_path.name, pin['api_sha256'], 'API_VERSION')
            toolchain.publish([(stage / api_path.name, api_path)])
        print(f'[ok] Ready: {console} and {api_path}')
        return 0

    zip_name = f'Godot_v{release}_win64.exe.zip'
    rel_info = pin['releases'][zip_name]
    url = f'https://github.com/godotengine/godot/releases/download/{release}/{zip_name}'
    zip_path = download_verified(url, CACHE / zip_name, rel_info['sha256'])

    with tempfile.TemporaryDirectory(prefix='gdmini-api-', dir=CACHE) as tmp:
        stage = Path(tmp)
        with zipfile.ZipFile(zip_path) as zf:
            for name in pin['editor']:
                with zf.open(name) as src, (stage / name).open('wb') as dst:
                    shutil.copyfileobj(src, dst)
        console = stage / pin['editor_console']
        toolchain.verify_editor(pin, console)
        print(f'[api] Dumping extension_api.json via {console.name} ...')
        subprocess.run([console, '--headless', '--log-file', stage / 'godot.log', '--dump-extension-api'],
                       cwd=stage, env=dict(os.environ, APPDATA=tmp, LOCALAPPDATA=tmp), check=True)
        toolchain.verify_file(stage / api_path.name, pin['api_sha256'], 'API_VERSION')
        toolchain.publish((stage / name, CACHE / name) for name in [*pin['editor'], api_path.name])
    print(f'[ok] Ready: {CACHE / console.name} and {api_path}')
    return 0


def install_recorder_zip(archive: Path, out_dir: Path, pin: dict, *, select_profile=False) -> int:
    """The local lock, never the archive's own metadata, authorizes the binaries."""
    out_dir.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix='.gdmini-recorder-', dir=out_dir.parent) as tmp:
        stage = Path(tmp)
        with zipfile.ZipFile(archive) as zf:
            members = zf.namelist()
            for name in pin['binaries']:
                member = f'gdmini-recorder-4.8/{name}'
                if members.count(member) != 1:
                    raise SystemExit(f'Expected exactly one {member} in {archive}')
                with zf.open(member) as src, (stage / name).open('wb') as dst:
                    shutil.copyfileobj(src, dst)
        if 'platform=macos' in pin['options']:
            (stage / pin['recorder_console']).chmod(0o755)
        current = toolchain.verify_recorder(pin, stage)
        if not current and select_profile:
            out_dir = CACHE / pin['legacy_recorder']['recorder_dir']
            print('[legacy] This Recorder supports earlier projects. WebSocketPeer requires the Web build.')
        toolchain.publish((stage / name, out_dir / name) for name in pin['binaries'])
    print(f'[ok] Installed pinned Recorder from {archive} in {out_dir}')
    return 0


def cmd_recorder(args: argparse.Namespace) -> int:
    pin = load_pin()
    out_dir = Path(args.out).resolve() if args.out else CACHE / pin['recorder_dir']
    archive = args.recorder_zip or (not args.src and os.environ.get('GDMINI_RECORDER_ZIP'))
    if archive:
        if args.update_pin:
            raise SystemExit('--update-pin is only valid for source builds')
        return install_recorder_zip(Path(archive).resolve(strict=True), out_dir, pin, select_profile=not args.out)
    if args.src:
        source = Path(args.src).resolve(strict=True)
        verify_checkout(source, pin)
        if out_dir.resolve().is_relative_to(source):
            raise SystemExit('Choose a Recorder output outside the source checkout')

    if not args.force and out_dir.is_dir():
        try:
            current = toolchain.verify_recorder(pin, out_dir)
        except toolchain.ToolError as error:
            if args.accept_existing and error.code == 'TOOL_VERSION':
                raise SystemExit(f'{error}\nUse --recorder-zip with a pinned ZIP or --force to rebuild.') from error
        else:
            if current or args.accept_existing:
                profile = 'Web' if current else 'legacy (no WebSocketPeer)'
                print(f'[ok] Pinned {profile} Recorder verified in {out_dir}')
                return 0

    env = os.environ.copy() if 'platform=macos' in pin['options'] else find_mingw_env()
    ensure_recorder_deps(pin, args.install_deps, env)
    if not args.src:
        release = pin['release']
        tar_name = f'godot-{release}.tar.xz'
        url = f'https://github.com/godotengine/godot/releases/download/{release}/{tar_name}'
        source = download_verified(url, CACHE / tar_name, pin['releases'][tar_name]['sha256'])

    out_dir.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix='.gdmini-build-', dir=out_dir.parent) as tmp:
        stage = Path(tmp) / 'candidate'
        print(f'[build] Compiling custom GDScript Recorder from {source} ...')
        print(f'        (build log -> {stage / "build.log"})')
        proc = subprocess.run(
            [sys.executable, '-X', 'utf8', str(BUILD_DIR / 'recorder/build_tool.py'), str(source), str(stage)],
            env=env,
        )
        if proc.returncode != 0:
            log = stage / 'build.log'
            if log.is_file():
                print('=== Tail of recorder build.log ===')
                print('\n'.join(log.read_text('utf8', 'replace').splitlines()[-120:]))
            raise SystemExit(proc.returncode)

        candidate = json.loads((stage / 'candidate.json').read_text('utf8'))
        built = {name: sha256_file(stage / name) for name in pin['binaries']}
        updated = {**pin, 'binaries': built}
        if candidate != updated:
            raise SystemExit('Recorder candidate metadata does not match the pinned toolchain and built files')
        if built != pin['binaries'] and not args.update_pin:
            saved = Path(tempfile.mkdtemp(prefix='gdmini-review-', dir=out_dir.parent)) / 'candidate'
            stage.replace(saved)
            raise SystemExit(
                f'Unpinned Recorder hashes. Candidate kept at {saved}, installation unchanged.\n'
                'Use --recorder-zip with a pinned standalone ZIP, or review the candidate and run '
                'compatibility tests before explicitly using --update-pin.'
            )

        outputs = [(stage / name, out_dir / name) for name in [*built, 'candidate.json']]
        if args.update_pin:
            with tempfile.TemporaryDirectory(dir=TOOLCHAIN_FILE.parent) as pin_tmp:
                new_pin = Path(pin_tmp) / TOOLCHAIN_FILE.name
                new_pin.write_text(json.dumps(updated, indent=2) + '\n', encoding='utf8', newline='\n')
                toolchain.publish([*outputs, (new_pin, TOOLCHAIN_FILE)])
            print(f'[pin] Updated binaries SHA-256 in {TOOLCHAIN_FILE}')
        else:
            toolchain.publish(outputs)
    print(f'[ok] Installed verified Recorder in {out_dir}')
    return 0


def cmd_all(args: argparse.Namespace) -> int:
    if args.src and CACHE.is_relative_to(Path(args.src).resolve()):
        raise SystemExit('Choose GDMINI_TOOLS outside the source checkout')
    rc = cmd_godot(args)
    if rc != 0:
        return rc
    return cmd_recorder(args)


def smoke_zip(explicit=None) -> Path:
    if explicit:
        selected = Path(explicit).resolve()
        if not selected.is_file():
            raise SystemExit(f'Plugin zip not found: {selected}')
        return selected

    # SHA256SUMS describes one successful packaging run. Older ZIPs may coexist.
    dist = HOME / '.work/plugin-dist'
    sums = dist / 'SHA256SUMS.txt'
    lines = sums.read_text('utf8').splitlines() if sums.is_file() else []
    pattern = re.compile(r'([0-9a-f]{64})  (gdmini-godot-plugin-v[\w.+-]+-full-[\w.+-]+\.zip)')
    matches = [m.groups() for line in lines if (m := pattern.fullmatch(line))]
    if len(matches) != 1:
        raise SystemExit(f'Expected one full plugin in {sums}. Run npm run build:plugin:full or pass --plugin-zip <path>.')
    digest, name = matches[0]
    toolchain.verify_file(dist / name, digest, 'PLUGIN_ZIP')
    return dist / name


def cmd_smoke(args: argparse.Namespace) -> int:
    pin = load_pin()
    plugin_zip = smoke_zip(args.plugin_zip)
    godot = toolchain.editor_path(pin, CACHE, args.godot_exe)
    toolchain.verify_editor(pin, godot)
    project = HOME / 'examples/route-lab'
    with tempfile.TemporaryDirectory(prefix='gdmini-smoke-') as tmp:
        work = Path(tmp)
        print(f'[smoke] Unpacking {plugin_zip} -> {work}', flush=True)
        with zipfile.ZipFile(plugin_zip) as zf:
            zf.extractall(work / 'plugin')

        sdk = work / 'plugin/addons/gdmini/sdk'
        cli = sdk / 'build/cli.py'
        if not cli.is_file() or json.loads((sdk / 'build' / TOOLCHAIN_FILE.name).read_text('utf8')) != pin:
            raise SystemExit('Missing CLI or incorrect toolchain inside the plugin')
        # A developer cache must never make an incomplete full ZIP pass.
        toolchain.verify_file(sdk / 'tools/extension_api.json', pin['api_sha256'], 'API_VERSION')
        toolchain.verify_recorder(pin, sdk / 'bin')
        env = dict(os.environ, GDMINI_TOOLS=str(CACHE), GDMINI_TEMP=str(work))
        for target in ('douyin', 'wechat', 'taptap', 'browser'):
            physics = 'rapier' if target == 'wechat' else 'planck'
            print(f'[smoke] Exporting {project.name} -> {target} ({physics})', flush=True)
            result = subprocess.run(
                [sys.executable, '-B', '-X', 'utf8', cli, project, '--godot-exe', godot,
                 '--recorder', sdk / 'bin', '--target', target, '--renderer', 'webgl2',
                 '--physics', physics, '--deploy-dir', work / target],
                cwd=work, env=env, stdout=subprocess.PIPE, encoding='utf8',
            )
            if result.returncode:
                raise SystemExit(f'{target} export failed ({result.returncode}): {result.stdout}')
        subprocess.run(['node', HOME / 'tests/plugin_smoke.cjs', work], cwd=HOME, check=True, timeout=150)
        print('[smoke] Exporting spatial -> browser (WebGL 2)', flush=True)
        output = work / 'spatial'
        result = subprocess.run(
            [sys.executable, '-B', '-X', 'utf8', cli, HOME / 'examples/spatial', '--godot-exe', godot,
             '--recorder', sdk / 'bin', '--target', 'browser', '--renderer', 'webgl3d', '--deploy-dir', output],
            cwd=work, env=env, stdout=subprocess.PIPE, encoding='utf8',
        )
        if result.returncode:
            raise SystemExit(f'3D export failed ({result.returncode}): {result.stdout}')
        subprocess.run(['node', HOME / 'compat/spatial.cjs', output, 'browser'], cwd=HOME, check=True, timeout=150)
    print('[ok] All four 2D hosts and the 3D plugin export passed startup checks!')
    return 0


def main() -> int:
    parser = argparse.ArgumentParser(description='GDMini unified toolchain setup, recorder builder & smoke test runner.')
    sub = parser.add_subparsers(dest='cmd', required=True)

    p_godot = sub.add_parser('godot', help='Download & verify pinned Godot 4.8 + dump extension_api.json')
    p_godot.add_argument('--force', action='store_true', help='Re-extract Godot and regenerate the API even if already installed')
    p_godot.set_defaults(func=cmd_godot)

    p_rec = sub.add_parser('recorder', help='Build or install the pinned custom GDScript Recorder')
    p_all = sub.add_parser('all', help='Setup both pinned Godot 4.8 + extension_api.json and custom Recorder')
    for command in (p_rec, p_all):
        sources = command.add_mutually_exclusive_group()
        sources.add_argument('--src', help='Build the locked commit from a Git checkout (local changes excluded)')
        sources.add_argument('--recorder-zip', help='Install a pinned standalone ZIP without compiling (GDMINI_RECORDER_ZIP)')
        command.add_argument('--out', help='Recorder install directory (default: GDMINI_TOOLS/<toolchain.recorder_dir>)')
        command.add_argument('--force', action='store_true', help='Rebuild even if already installed')
        command.add_argument('--install-deps', action='store_true', help='Install missing SCons / pinned zstandard via pip')
        command.add_argument('--accept-existing', action='store_true', help='Reuse pinned binaries, fail on cached hash mismatch')
        command.add_argument('--update-pin', action='store_true', help='Explicitly replace the source build hashes in the selected toolchain manifest')
    p_rec.set_defaults(func=cmd_recorder)
    p_all.set_defaults(func=cmd_all)

    p_smoke = sub.add_parser('smoke', help='Export and launch four 2D hosts and a 3D scene in Chromium',
                             description='Run npm ci --prefix compat first. Set CHROME if Chrome is not in its default location.')
    p_smoke.add_argument('--plugin-zip', default=None, help='Trusted full plugin ZIP (default: last packaging manifest)')
    p_smoke.add_argument('--godot-exe', default=None, help='Path to Godot 4.8 console executable')
    p_smoke.set_defaults(func=cmd_smoke)

    args = parser.parse_args()
    return args.func(args)


if __name__ == '__main__':
    try:
        sys.exit(main())
    except (ValueError, OSError, zipfile.BadZipFile, subprocess.SubprocessError) as error:
        raise SystemExit(str(error)) from error
