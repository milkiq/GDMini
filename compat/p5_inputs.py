"""Content identity of the tests, fixtures and policies, separate from the engine SDK."""
from suite import HOME, sha, fingerprint


def inputs():
    hashes={}
    for key in ('tests','compat','examples','holdout'):
        for p in sorted((HOME/key).rglob('*')):
            parts=p.relative_to(HOME).parts
            # The much larger official reference tree has its own hash lock
            # and is audited by p5_gl and the legacy compatibility suite.
            if parts[:2]==('compat','golden') or any(k in {'.godot','.work','node_modules','__pycache__'} for k in parts):
                continue
            if p.suffix in ('.pyc','.tmp','.log') or not p.is_file():continue
            hashes[p.relative_to(HOME).as_posix()]=sha(p.read_bytes())
    for file in ('design/library-readme.md','package-lock.json','package.json','tsconfig.json'):
        hashes[file]=sha((HOME/file).read_bytes())
    return dict(files=hashes,sha256=fingerprint(hashes))
