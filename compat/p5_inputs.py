"""Content identity of the tests, fixtures and policies, separate from the engine SDK."""
from suite import HOME, sha, fingerprint


def inputs():
    required=('README.md','package-lock.json','package.json','tsconfig.json')
    missing=[key for key in required if not (HOME/key).is_file()]
    missing.extend(key for key in ('tests','compat','examples') if not (HOME/key).is_dir())
    if missing:
        raise ValueError('Missing required test inputs. Restore from this checkout with git restore -- '+' '.join(missing))
    hashes={}
    # An external holdout is optional. Its contents still participate in a run's identity.
    for key in ('tests','compat','examples','holdout'):
        for p in sorted((HOME/key).rglob('*')):
            parts=p.relative_to(HOME).parts
            # The much larger official reference tree has its own hash lock
            # and is audited by p5_gl and the legacy compatibility suite.
            if parts[:2]==('compat','golden') or any(k in {'.godot','.work','node_modules','__pycache__'} for k in parts):
                continue
            if p.suffix in ('.pyc','.tmp','.log') or not p.is_file():continue
            hashes[p.relative_to(HOME).as_posix()]=sha(p.read_bytes())
    for file in required:
        hashes[file]=sha((HOME/file).read_bytes())
    return dict(files=hashes,sha256=fingerprint(hashes))
