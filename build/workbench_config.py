"""Apply editor form changes to the exact config revision the user opened."""
import json
import os
from pathlib import Path
import sys
import tempfile

from project_config import parse_config, validate_config
from source import Unsupported, check, sha


def _snapshot(path):
    for candidate in (path, path.with_name('gdmini.packages.json')):
        try:
            raw = candidate.read_bytes()
        except FileNotFoundError:
            continue
        return candidate.name + ':' + sha(raw), raw
    return 'missing', None


def _check_revision(actual, expected):
    check(actual == expected, 'CONFIG', 'gdmini.json', '配置文件已在外部变更，请重新加载后再操作。')


def _replace(path, content, revision):
    # Godot's Windows DirAccess.rename removes the destination before moving.
    # Stage in the same directory and let the OS replace it in one operation.
    f = tempfile.NamedTemporaryFile(dir=path.parent, prefix='.gdmini-', suffix='.tmp', delete=False)
    pending = Path(f.name)
    try:
        with f:
            f.write(content)
            f.flush()
            os.fsync(f.fileno())
        _check_revision(_snapshot(path)[0], revision)
        os.replace(pending, path)
    finally:
        pending.unlink(missing_ok=True)


def _merge(original, before, after):
    """Only change fields edited in the UI, including intentional clears."""
    result = original.copy()
    for key in dict.fromkeys((*before, *after)):
        old, new = before.get(key), after.get(key)
        if old == new:
            continue
        if key not in original and key in after:
            result[key] = new
            continue
        if isinstance(old, dict) or isinstance(new, dict):
            new = _merge(original.get(key, {}), old or {}, new or {})
            if not new and key not in after:
                result.pop(key, None)
                continue
        elif key not in after:
            result.pop(key, None)
            continue
        elif key == 'packages' and isinstance(new, list):
            # Package rows may be moved or removed. Match by package name.
            groups = {g['name']: g for g in original.get(key, [])}
            previous = {g['name']: g for g in old or []}
            new = [_merge(groups.get(g['name'], {}), previous.get(g['name'], {}), g) for g in new]
        result[key] = new
    return result


def workbench(path, mode, draft=None):
    revision, raw = _snapshot(path)
    if mode != 'load':
        request = json.loads(draft.read_text('utf8'))
        _check_revision(revision, request['revision'])
    legacy = revision.startswith('gdmini.packages.json:')
    data = parse_config(raw, legacy=legacy) if raw is not None else {}
    if mode == 'load':
        return {'revision': revision, 'config': data}

    before, form = request['before'], request['form']
    if raw is None:
        before = {}
    elif legacy:
        before = {'packages': before['packages']}
    merged = _merge(data, before, form)
    if form['target'] == 'module':
        merged['renderer'] = form['renderer']
    validate_config(merged)
    if mode in ('review', 'build'):
        # The job owns this snapshot, even if the project changes during import.
        job = dict(merged, target=form['target'], renderer=form['renderer'], physics=form['physics'])
        job['output'] = {**merged.get('output', {}), **form['output']}
        draft.write_text(json.dumps(job, allow_nan=False), 'utf8')
    if mode in ('save', 'build') and (legacy or raw is None or merged != data):
        content = (json.dumps(merged, ensure_ascii=False, indent=2, allow_nan=False) + '\n').encode('utf8')
        _replace(path, content, revision)
        revision = path.name + ':' + sha(content)
    return {'revision': revision}


if __name__ == '__main__':
    try:
        result = workbench(Path(sys.argv[1]), sys.argv[2], Path(sys.argv[3]) if len(sys.argv) > 3 else None)
        print(json.dumps(result, allow_nan=False))
    except (Unsupported, OSError, ValueError, RecursionError) as error:
        print(json.dumps({'error': str(error)}))
        sys.exit(2)
