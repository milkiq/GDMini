"""Check distributable ZIPs against the checkout's pins and run the unpacked CLI."""
import argparse
import json
import os
import shutil
from pathlib import Path
import subprocess
import sys
import tempfile
from zipfile import ZipFile

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'build'))
from source import HOME, PIN, RECORDER, STOCK, save, sha, toolcheck
from toolchain import recorder_hashes
from dual import cases, dual

SDK = 'addons/gdmini/sdk/'


def checked_member(archive, name, digest):
    if archive.namelist().count(name) != 1:
        raise ValueError(f'Expected exactly one {name} in {archive.filename}')
    data = archive.read(name)
    if sha(data) != digest:
        raise ValueError(f'Wrong SHA-256 for {name} in {archive.filename}')
    return data


def checked_recorder(archive, prefix, *, allow_legacy=False):
    candidates = recorder_hashes(PIN) if allow_legacy else (PIN['binaries'],)
    for hashes in candidates:
        try:
            return {name: checked_member(archive, prefix + name, digest) for name, digest in hashes.items()}
        except ValueError as exc:
            error = exc
    raise error


def recorder_files(path, *, allow_legacy=False):
    with ZipFile(path) as archive:
        return checked_recorder(archive, 'gdmini-recorder-4.8/', allow_legacy=allow_legacy)


def check_plugin(archive, full):
    checked_member(archive, SDK + 'tools/extension_api.json', PIN['api_sha256'])
    checked_member(archive, SDK + 'build/toolchain.json', sha((HOME / 'build/toolchain.json').read_bytes()))
    if full:
        checked_recorder(archive, SDK + 'bin/')
    elif any(name.startswith(SDK + 'bin/') for name in archive.namelist()):
        raise ValueError('Expected the slim plugin without an embedded Recorder')


def verify_applied(result, scope, draft):
    if result.get('status') != 'checked':
        raise AssertionError(f'Unexpected apply status: {result!r}')
    # Windows TEMP may use an 8.3 alias. The CLI resolves the project first.
    expected = scope.parent.resolve(strict=True) / scope.name
    if Path(result.get('applied', '')) != expected:
        raise AssertionError(f"Wrong applied path: {result.get('applied')!r}, expected {str(expected)!r}")
    if json.loads(scope.read_bytes()) != draft:
        raise AssertionError(f'Written scope does not match the draft: {scope}')


def preflight(root, full):
    toolcheck()
    sdk = root / SDK
    # A machine-wide SDK or API must not rescue an incomplete distribution.
    env = {k: v for k, v in os.environ.items() if not k.startswith('GDMINI_') and k not in ('PYTHONPATH', 'NODE_PATH')}
    env.update(GDMINI_TOOLS=str(root / 'empty-tools'), GDMINI_TEMP=str(root), PYTHONUTF8='1')
    config = root / 'gdmini.json'
    deployment = root / 'published'
    deployment.mkdir()
    sentinel = deployment / 'keep.txt'
    sentinel.write_bytes(b'previous build')
    previous_zip = deployment.with_suffix('.zip')
    previous_zip.write_bytes(b'previous archive')
    save(config, dict(version=1, target='module', physics='rapier', renderer='canvas2d',
                      output=dict(dir=deployment.as_posix(), zip=True)))
    original = config.read_bytes()
    project = HOME / 'tests/meter'
    cli = [sys.executable, '-B', '-X', 'utf8', sdk / 'build/cli.py', project,
           '--godot-exe', STOCK, '--config', config]
    if not full:
        cli.extend(['--recorder', RECORDER])
    dest = root / 'export'
    for args, status in [(['--review'], 'checked'), (['--out', dest], 'built')]:
        proc = subprocess.run([*cli, *args], cwd=sdk, env=env, stdout=subprocess.PIPE, timeout=240)
        if proc.returncode:
            raise RuntimeError(f'Unpacked CLI exited {proc.returncode}: {proc.stdout.decode("utf8", "replace")[-1500:]}')
        report = json.loads(proc.stdout)
        if (report['status'] != status or report['issues'] or report['target'] != 'module'
                or report['physics'] != 'rapier' or report['renderer'] != 'none'):
            raise AssertionError(report)
        if (config.read_bytes() != original or list(deployment.iterdir()) != [sentinel]
                or sentinel.read_bytes() != b'previous build' or previous_zip.read_bytes() != b'previous archive'):
            raise AssertionError('Review or explicit --out modified the config or previous deployment')
    dual(project, dest / 'payload/game.mjs', cases['meter'])
    # Exercise adaptation entirely from the extracted SDK, including an
    # unconfigured dynamic load and a real reviewed, additive write.
    game = root/'dynamic'
    game.mkdir()
    for name in ('project.godot','entry.gd','entry.tscn','leaf.tscn'):
        shutil.copyfile(HOME/'tests/p6_script_scope'/name, game/name)
    cli[cli.index(project)] = game
    def invoke(*args, expected=0):
        proc = subprocess.run([*cli,*args], cwd=sdk, env=env, capture_output=True, timeout=240)
        assert proc.returncode==expected,(proc.stdout[-1000:],proc.stderr[-1000:])
        return json.loads(proc.stdout or proc.stderr)
    assert invoke('--install-skill')['status']=='installed'
    skill=game/'.agents/skills/gdmini-adapt'
    for doc in (HOME/'skills/gdmini-adapt').rglob('*.md'):
        assert (skill/doc.relative_to(HOME/'skills/gdmini-adapt')).read_bytes()==doc.read_bytes()
    scope=game/'gdmini.resources.json'
    report=invoke('--scan-dependencies')
    assert [s['operation'] for s in report['sites']]==['load','ResourceLoader.load']
    assert not scope.exists() and any(c['value']=='res://leaf.tscn' for c in report['candidates'])
    proposal=root/'proposal.json'
    report['draft']=dict(version=1,resources=['res://missing.tscn'])
    save(proposal,report)
    assert invoke('--apply-scan',proposal,expected=2)['status']=='blocked' and not scope.exists()
    report['draft']=dict(version=1,resources=['res://leaf.tscn'])
    save(proposal,report)
    applied=invoke('--apply-scan',proposal)
    verify_applied(applied, scope, report['draft'])
    assert invoke('--apply-scan',proposal,expected=2)['code']=='SCAN_CONFLICT'
    assert sentinel.read_bytes()==b'previous build' and previous_zip.read_bytes()==b'previous archive'


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('zip', type=Path)
    parser.add_argument('--full', action='store_true', help='require and use the embedded Recorder')
    parser.add_argument('--inspect', action='store_true', help='only check archive pins, never authorize upload')
    parser.add_argument('--recorder-zip', type=Path, help='also verify the standalone release asset')
    args = parser.parse_args()
    if not __debug__:
        parser.error('Python assertions must be enabled')
    if args.recorder_zip:
        recorder_files(args.recorder_zip)
    with ZipFile(args.zip) as archive:
        check_plugin(archive, args.full)
        if args.inspect:
            print('Checked archive pins only. Unpacked export and startup not verified.')
            return
        # Extract outside the checkout so Node cannot fall back to its node_modules.
        with tempfile.TemporaryDirectory(prefix='gdmini-plugin-') as tmp:
            archive.extractall(tmp)
            preflight(Path(tmp), args.full)
    print('PASS', args.zip.name, 'pinned API, unpacked preflight, export and 60-tick Godot/JS comparison')


if __name__ == '__main__':
    main()
