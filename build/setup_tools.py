"""Unified local & CI toolchain bootstrap, recorder builder, and plugin smoke runner.

Single source of truth for:
  - Downloading & verifying pinned official Godot 4.8-stable + extension_api.json
  - Downloading Godot 4.8 source & building the custom GDScript Recorder
  - Running end-to-end 4-platform plugin smoke exports on examples/route-lab

All pinned versions, commits, and SHA-256 checksums come from build/toolchain.json.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import os
import shutil
import subprocess
import sys
import tarfile
import tempfile
import urllib.request
import zipfile
from pathlib import Path

HOME = Path(__file__).resolve().parents[1]
BUILD_DIR = HOME / 'build'
TOOLCHAIN_FILE = BUILD_DIR / 'toolchain.json'
CACHE = Path(os.environ.get('GDMINI_TOOLS', HOME / '.local')).resolve()


def load_pin() -> dict:
    return json.loads(TOOLCHAIN_FILE.read_text('utf8'))


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open('rb') as f:
        for chunk in iter(lambda: f.read(1 << 20), b''):
            h.update(chunk)
    return h.hexdigest()


def download_verified(url: str, dest: Path, expected_sha256: str) -> Path:
    dest.parent.mkdir(parents=True, exist_ok=True)
    if dest.is_file():
        actual = sha256_file(dest)
        if actual == expected_sha256:
            print(f'[cache] Verified {dest.name}')
            return dest
        print(f'[warn] SHA-256 mismatch on cached {dest.name}, re-downloading...')
        dest.unlink()

    print(f'[download] {url}')
    tmp = dest.with_suffix(dest.suffix + '.part')
    if tmp.exists():
        tmp.unlink()
    try:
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
    finally:
        if tmp.exists():
            tmp.unlink()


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

    editor_ok = all(
        (CACHE / name).is_file() and sha256_file(CACHE / name) == digest
        for name, digest in pin['editor'].items()
    )
    api_ok = api_path.is_file() and sha256_file(api_path) == pin['api_sha256']
    if not args.force and editor_ok and api_ok:
        print(f'[ok] Pinned Godot {release} & extension_api.json already verified in {CACHE}')
        return 0

    zip_name = f'Godot_v{release}_win64.exe.zip'
    rel_info = pin['releases'][zip_name]
    url = f'https://github.com/godotengine/godot/releases/download/{release}/{zip_name}'
    zip_path = download_verified(url, CACHE / zip_name, rel_info['sha256'])

    with zipfile.ZipFile(zip_path) as zf:
        for name, expected in pin['editor'].items():
            dest = CACHE / name
            print(f'[extract] {name} -> {dest}')
            with zf.open(name) as src, dest.open('wb') as dst:
                shutil.copyfileobj(src, dst)
            actual = sha256_file(dest)
            if actual != expected:
                raise SystemExit(f'Extracted {name} SHA-256 mismatch: {actual} != {expected}')

    console = CACHE / pin['editor_console']
    print(f'[api] Dumping extension_api.json via {console.name} ...')
    with tempfile.TemporaryDirectory(prefix='gdmini-api-', dir=CACHE) as tmp:
        subprocess.run([str(console), '--headless', '--dump-extension-api'], cwd=tmp, check=True)
        dumped = Path(tmp) / 'extension_api.json'
        if not dumped.is_file():
            raise SystemExit('Godot did not produce extension_api.json')
        actual_api = sha256_file(dumped)
        if actual_api != pin['api_sha256']:
            raise SystemExit(
                f'extension_api.json SHA-256 mismatch:\n  expected: {pin["api_sha256"]}\n  actual:   {actual_api}'
            )
        shutil.copy2(dumped, api_path)
    print(f'[ok] Ready: {console} and {api_path}')
    return 0


def cmd_recorder(args: argparse.Namespace) -> int:
    pin = load_pin()
    release = pin['release']
    CACHE.mkdir(parents=True, exist_ok=True)
    out_dir = Path(args.out).resolve() if args.out else (CACHE / pin['recorder_dir'])

    if not args.force and out_dir.is_dir():
        all_present = all((out_dir / name).is_file() for name in pin['binaries'])
        all_pinned = all_present and all(
            sha256_file(out_dir / name) == digest for name, digest in pin['binaries'].items()
        )
        if all_pinned:
            print(f'[ok] Pinned Recorder already verified in {out_dir}')
            return 0
        if all_present and args.accept_existing:
            print(f'[ok] Existing Recorder found in {out_dir}')
            return 0

    env = find_mingw_env()
    ensure_recorder_deps(pin, args.install_deps, env)

    if args.src:
        src_root = Path(args.src).resolve(strict=True)
    else:
        tar_name = f'godot-{release}.tar.xz'
        rel_info = pin['releases'][tar_name]
        url = f'https://github.com/godotengine/godot/releases/download/{release}/{tar_name}'
        tar_path = download_verified(url, CACHE / tar_name, rel_info['sha256'])
        extract_base = CACHE / 'src'
        expected_root = extract_base / f'godot-{release}'
        if args.force and expected_root.exists():
            shutil.rmtree(expected_root)
        if not (expected_root / 'SConstruct').is_file():
            extract_base.mkdir(parents=True, exist_ok=True)
            print(f'[extract] Unpacking {tar_name} -> {extract_base} ...')
            # Use system tar if available (much faster on large .tar.xz), fallback to Python tarfile.
            if shutil.which('tar'):
                subprocess.run(['tar', '-xf', str(tar_path), '-C', str(extract_base)], check=True)
            else:
                with tarfile.open(tar_path, 'r:xz') as tf:
                    tf.extractall(extract_base)
        if (expected_root / 'SConstruct').is_file():
            src_root = expected_root
        else:
            dirs = [p for p in extract_base.iterdir() if p.is_dir() and (p / 'SConstruct').is_file()]
            if not dirs:
                raise SystemExit(f'Could not locate Godot source root inside {extract_base}')
            src_root = dirs[0]

    git_head = src_root / '.git/HEAD'
    if not git_head.is_file() or git_head.read_text('utf8').strip() != pin['commit']:
        git_head.parent.mkdir(parents=True, exist_ok=True)
        git_head.write_text(pin['commit'], encoding='ascii')

    stage = CACHE / '.recorder-build-stage'
    if stage.exists():
        shutil.rmtree(stage)

    print(f'[build] Compiling custom GDScript Recorder from {src_root} ...')
    print(f'        (full build log -> {stage / "build.log"})')
    proc = subprocess.run(
        [sys.executable, '-X', 'utf8', str(BUILD_DIR / 'recorder/build_tool.py'), str(src_root), str(stage)],
        env=env,
    )
    if proc.returncode != 0:
        log = stage / 'build.log'
        if log.is_file():
            lines = log.read_text('utf8', 'replace').splitlines()
            print('=== Tail of recorder build.log ===')
            print('\n'.join(lines[-120:]))
        raise SystemExit(proc.returncode)

    out_dir.mkdir(parents=True, exist_ok=True)
    for item in stage.iterdir():
        if item.is_file():
            shutil.copy2(item, out_dir / item.name)
    shutil.rmtree(stage)

    candidate = json.loads((out_dir / 'candidate.json').read_text('utf8'))
    built_hashes = candidate['binaries']
    if args.update_pin:
        pin['binaries'] = built_hashes
        TOOLCHAIN_FILE.write_text(json.dumps(pin, indent=2) + '\n', encoding='utf8', newline='\n')
        print(f'[pin] Updated binaries SHA-256 in {TOOLCHAIN_FILE}')
    elif built_hashes == pin['binaries']:
        print(f'[ok] Built Recorder matches pinned SHA-256 in {out_dir}')
    else:
        print(f'[ok] Built Recorder installed to {out_dir}')
        print('[note] Local compiler produced different binary hashes than build/toolchain.json.')
        print('       Use `--recorder` / `GDMINI_RECORDER`, or pass `--update-pin` if intentionally updating the pin.')
    return 0


def cmd_all(args: argparse.Namespace) -> int:
    rc = cmd_godot(args)
    if rc != 0:
        return rc
    return cmd_recorder(args)


def cmd_smoke(args: argparse.Namespace) -> int:
    pin = load_pin()
    godot = Path(args.godot_exe).resolve() if args.godot_exe else (CACHE / pin['editor_console'])
    if not godot.is_file():
        raise SystemExit(f'Missing Godot console executable: {godot}\nRun `npm run setup:godot` first.')

    if args.plugin_zip:
        plugin_zip = Path(args.plugin_zip).resolve()
    else:
        dist = HOME / '.work/plugin-dist'
        matches = sorted(dist.glob('gdmini-godot-plugin-*-full-*.zip')) if dist.is_dir() else []
        if not matches:
            raise SystemExit(
                f'No full plugin zip found in {dist}.\n'
                'Run `npm run build:plugin:full` first or pass `--plugin-zip <path>`.'
            )
        plugin_zip = matches[-1]
    if not plugin_zip.is_file():
        raise SystemExit(f'Plugin zip not found: {plugin_zip}')

    work = HOME / '.work'
    unpacked = work / 'smoke-plugin'
    if unpacked.exists():
        shutil.rmtree(unpacked)
    print(f'[smoke] Unpacking {plugin_zip.name} -> {unpacked}')
    with zipfile.ZipFile(plugin_zip) as zf:
        zf.extractall(unpacked)

    cli = unpacked / 'addons/gdmini/sdk/build/cli.py'
    if not cli.is_file():
        raise SystemExit(f'Missing cli.py inside unpacked plugin: {cli}')

    project = HOME / 'examples/route-lab'
    matrix = [
        ('douyin', 'planck', work / 'smoke-douyin-planck'),
        ('wechat', 'rapier', work / 'smoke-wechat-rapier'),
        ('taptap', 'planck', work / 'smoke-taptap'),
        ('browser', 'planck', work / 'smoke-browser'),
    ]
    for target, physics, deploy_dir in matrix:
        if deploy_dir.exists():
            shutil.rmtree(deploy_dir)
        print(f'[smoke] Exporting {project.name} -> target={target} physics={physics} ...')
        subprocess.run(
            [
                sys.executable, '-X', 'utf8', str(cli), str(project),
                '--godot-exe', str(godot),
                '--target', target,
                '--renderer', 'webgl2',
                '--physics', physics,
                '--deploy-dir', str(deploy_dir),
            ],
            cwd=HOME,
            check=True,
        )
    print('[ok] All 4 platform smoke exports passed!')
    return 0


def main() -> int:
    parser = argparse.ArgumentParser(description='GDMini unified toolchain setup, recorder builder & smoke test runner.')
    sub = parser.add_subparsers(dest='cmd', required=True)

    p_godot = sub.add_parser('godot', help='Download & verify pinned Godot 4.8 + dump extension_api.json')
    p_godot.add_argument('--force', action='store_true', help='Re-download and re-extract even if already cached')
    p_godot.set_defaults(func=cmd_godot)

    p_rec = sub.add_parser('recorder', help='Download Godot 4.8 source & compile custom GDScript Recorder')
    p_rec.add_argument('--src', default=None, help='Use an already-unpacked Godot 4.8 source directory')
    p_rec.add_argument('--out', default=None, help='Install directory (default: .local/<toolchain.recorder_dir>)')
    p_rec.add_argument('--force', action='store_true', help='Rebuild even if Recorder already exists')
    p_rec.add_argument('--install-deps', action='store_true', help='Auto-install missing scons / pinned zstandard via pip')
    p_rec.add_argument('--accept-existing', action='store_true', help='Skip rebuild if binaries exist even with custom hash')
    p_rec.add_argument('--update-pin', action='store_true', help='Write built binary SHA-256 hashes into build/toolchain.json')
    p_rec.set_defaults(func=cmd_recorder)

    p_all = sub.add_parser('all', help='Setup both pinned Godot 4.8 + extension_api.json and custom Recorder')
    p_all.add_argument('--src', default=None)
    p_all.add_argument('--out', default=None)
    p_all.add_argument('--force', action='store_true')
    p_all.add_argument('--install-deps', action='store_true')
    p_all.add_argument('--accept-existing', action='store_true')
    p_all.add_argument('--update-pin', action='store_true')
    p_all.set_defaults(func=cmd_all)

    p_smoke = sub.add_parser('smoke', help='Unpack full plugin zip and run 4-platform export smoke tests')
    p_smoke.add_argument('--plugin-zip', default=None, help='Path to full plugin zip')
    p_smoke.add_argument('--godot-exe', default=None, help='Path to Godot 4.8 console executable')
    p_smoke.set_defaults(func=cmd_smoke)

    args = parser.parse_args()
    return args.func(args)


if __name__ == '__main__':
    sys.exit(main())
