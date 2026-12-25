"""Check trusted GDMini ZIPs with the local Douyin compiler. No IDE session or upload."""
import argparse
import hashlib
import json
from pathlib import Path
import subprocess
import tempfile
import zipfile


def verify_assets(archive, compiler):
    """Check the compiler's output, not just its successful exit code."""
    archive, compiler = Path(archive).resolve(), Path(compiler).resolve(strict=True)
    with tempfile.TemporaryDirectory(prefix='gdmini-assets-') as work:
        root = Path(work)
        project = root / 'game'
        with zipfile.ZipFile(archive) as z:
            expected = {name: hashlib.sha256(z.read(name)).hexdigest()
                        for name in z.namelist() if name.startswith('assets/') and not name.endswith('/')}
            if not expected:
                raise AssertionError('The compiler test requires external assets')
            z.extractall(project)
        result = {}
        # Same ZIP in a standalone directory and nested under a JS library.
        # An empty manifest first shields this control from the host's ancestors.
        for label, parent in [('standalone', {}), ('nested', {'sideEffects': False})]:
            (root / 'package.json').write_text(json.dumps(parent), encoding='utf8')
            output = root / label
            proc = subprocess.run(
                ['node', compiler, '--compileType', 'minigame', '--scene', 'ide-simulator',
                 '--input', project, '--output', output, '--watch', 'false'],
                cwd=root, capture_output=True, timeout=90)
            if proc.returncode or not (output / 'game.js').is_file():
                raise RuntimeError(f'ide-simulator ({label}) failed: ' +
                                   (proc.stdout + proc.stderr).decode('utf8', 'replace')[:1600])
            for name, digest in expected.items():
                path = output / name
                if not path.is_file():
                    raise AssertionError(f'ide-simulator ({label}) omitted {name} with parent {parent}')
                if hashlib.sha256(path.read_bytes()).hexdigest() != digest:
                    raise AssertionError(f'ide-simulator ({label}) changed {name}')
            result[label] = len(expected)
        return dict(assets=expected, verified=result)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('archive', type=Path)
    parser.add_argument('--rspuck', required=True, type=Path, help='Path to @byted-rspuck/ide/bin/rspuck')
    args = parser.parse_args()
    print(json.dumps(verify_assets(args.archive, args.rspuck), indent=2))
