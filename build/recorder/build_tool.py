"""Compile a candidate from the pinned Git commit or verified release tarball."""
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tarfile
import tempfile

HOME = Path(__file__).resolve().parent
if __name__ == '__main__':
    sys.path.insert(0, str(HOME.parent))
if __package__ and '.' in __package__:
    from .. import toolchain
else:
    import toolchain


def git(src, *args):
    # Inherited repository paths (e.g. from a Git hook) must not select another tree.
    env = {k: v for k, v in os.environ.items() if not k.startswith('GIT_')}
    try:
        return subprocess.check_output(
            ['git', '--no-optional-locks', '--no-replace-objects', '-C', src, *args],
            env=env, encoding='utf8', stderr=subprocess.PIPE,
        )
    except (OSError, subprocess.CalledProcessError) as error:
        raise SystemExit(f'Cannot read Git source {src}: {getattr(error, "stderr", None) or error}') from error


def verify_checkout(src, pin):
    # Git resolves symbolic refs, packed refs, detached HEADs and linked worktrees.
    result = git(src, 'rev-parse', '--show-toplevel', '--verify', 'HEAD^{commit}').splitlines()
    if len(result) != 2 or Path(result[0]).resolve() != src or result[1] != pin['commit']:
        raise SystemExit(f'Expected Git checkout of {pin["commit"]} at {src}, got {result}')


def unpack_source(source, work, pin):
    """Never run generators or SCons in a caller's checkout."""
    if source.is_dir():
        verify_checkout(source, pin)
        archive = work / 'source.tar'
        git(source, 'archive', '--format=tar', '-o', archive, pin['commit'])
        src = work / 'source'
        extract = src
    else:
        name = f'godot-{pin["release"]}'
        archive = source
        toolchain.verify_file(archive, pin['releases'][name + '.tar.xz']['sha256'], 'SOURCE_VERSION')
        extract = work
        src = work / name
    extract.mkdir(exist_ok=True)
    with tarfile.open(archive) as tf:
        tf.extractall(extract, **({'filter': 'data'} if hasattr(tarfile, 'data_filter') else {}))
    if not (src / 'SConstruct').is_file():
        raise SystemExit(f'Missing SConstruct in {source}')
    # Only materialize Godot's version metadata inside this private, verified copy.
    head = src / '.git/HEAD'
    if head.exists():
        if head.read_text('ascii').strip() != pin['commit']:
            raise SystemExit(f'Unexpected Godot source version in {source}')
    else:
        head.parent.mkdir(exist_ok=True)
        head.write_text(pin['commit'], encoding='ascii')
    return src


def build(source, dest):
    pin = toolchain.load_pin()
    if source.is_dir() and dest.is_relative_to(source):
        raise SystemExit('Choose a candidate directory outside the source checkout')
    mac = 'platform=macos' in pin['options']
    if not shutil.which('scons') or not shutil.which('clang++' if mac else 'g++'):
        raise SystemExit('Requires SCons and ' + ('Xcode with the macOS SDK' if mac else 'MinGW-w64'))
    try:
        import zstandard
    except ImportError:
        raise SystemExit('Install zstandard==' + pin['python_zstandard'] + ' for the SCons interpreter')
    if zstandard.__version__ != pin['python_zstandard']:
        raise SystemExit('Check the pinned zstandard version')
    dest.mkdir(parents=True, exist_ok=False)
    # The upstream tree has long paths. Keep it out of deeply nested install directories.
    temp = Path(tempfile.gettempdir()).resolve()
    if temp.is_relative_to(source):
        temp = dest.parent
    with tempfile.TemporaryDirectory(prefix='gdmini-src-', dir=temp) as tmp:
        work = Path(tmp)
        if ',' in tmp:
            raise ValueError('SCons module path cannot contain a comma')
        src = unpack_source(source, work, pin)
        # The generator and SCons also write beside the custom module.
        shutil.copytree(HOME / 'build', work / 'build')
        overlay = shutil.copytree(HOME / 'overlay', work / 'overlay')
        subprocess.run([sys.executable, work / 'build/generate.py', src], check=True)
        with (dest / 'build.log').open('w', encoding='utf8') as log:
            subprocess.run([shutil.which('scons'), *pin['options'], 'custom_modules=' + overlay.as_posix(), '-j6'],
                           cwd=src, check=True, stdout=log, stderr=subprocess.STDOUT)
        for name in pin['binaries']:
            shutil.copy(src / 'bin' / name, dest / name)
    version = subprocess.check_output([dest / pin['recorder_console'], '--version'], text=True).strip()
    if version != pin['version']:
        raise SystemExit(f'Unexpected Recorder version: {version}')
    pin['binaries'] = {name: toolchain.sha256_file(dest / name) for name in pin['binaries']}
    (dest / 'candidate.json').write_text(json.dumps(pin, indent=2) + '\n', 'utf8', newline='\n')
    print('Candidate only. Review tool changes and run the compatibility suite in a separate SDK copy.')


if __name__ == '__main__':
    if len(sys.argv) != 3:
        raise SystemExit('build_tool.py <git-checkout-or-release-tarball> <new-candidate-dir>')
    try:
        build(Path(sys.argv[1]).resolve(strict=True), Path(sys.argv[2]).resolve())
    except subprocess.CalledProcessError as error:
        print(error, file=sys.stderr)
        raise SystemExit(error.returncode) from error
    except (OSError, ValueError, tarfile.TarError) as error:
        raise SystemExit(str(error)) from error
