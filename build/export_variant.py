"""Explicit, data-only 2D export changes applied inside the disposable import.

These edits are part of the trusted game's source. They never run a patch
program, enable an editor plugin, add a path, or write to the original tree.
Each change has to match the original staged text exactly once.
"""
import json
import re
from pathlib import Path

from project_config import _unique_keys
from source import check, sha

# Restrict project settings to delivery choices. In particular the manifest
# cannot change startup scripts, autoloads, plugin settings or file remaps.
SETTINGS = {
    'audio/buses/default_bus_layout': (None,),
    'rendering/textures/canvas_textures/default_texture_filter': (0, 1),
    'gdmini/audio/sync_looping_audio': (False, True),
    'gdmini/rendering/defer_texture_uploads': (False, True),
}


def read_variant(project, path):
    file = Path(path).resolve()
    check(file.is_relative_to(project.resolve()) and file.suffix == '.json',
          'EXPORT_VARIANT', str(path), 'expected an in-project JSON file')
    try:
        raw = file.read_bytes()
        spec = json.loads(raw.decode('utf-8-sig'), object_pairs_hook=_unique_keys)
    except (OSError, ValueError, RecursionError) as error:
        check(False, 'EXPORT_VARIANT', str(path), 'unreadable JSON', str(error))
    check(isinstance(spec, dict) and set(spec) <= {'version','patches','settings'} and
          type(spec.get('version')) is int and spec['version'] == 1 and
          isinstance(spec.get('patches', {}), dict) and isinstance(spec.get('settings', {}), dict),
          'EXPORT_VARIANT', str(path), 'expected version 1, settings and patches')
    info = dict(path='res://' + file.relative_to(project.resolve()).as_posix(), sha256=sha(raw),
                changed=sorted(spec.get('patches', {})), settings=sorted(spec.get('settings', {})))
    return spec, info


def _settings(text, settings):
    for key, value in settings.items():
        check(key in SETTINGS and any(value == item and type(value) is type(item) for item in SETTINGS[key]),
              'EXPORT_VARIANT', 'project.godot', key, 'unsupported export setting or value')
        section, name = key.split('/', 1)
        header = re.compile(r'(?m)^\[' + re.escape(section) + r'\][ \t]*(?:\n|\Z)')
        hits = list(header.finditer(text))
        check(len(hits) <= 1, 'EXPORT_VARIANT', 'project.godot', key, 'ambiguous section')
        if not hits:
            if value is None:
                continue
            text = text.rstrip() + '\n\n[' + section + ']\n'
            hits = list(header.finditer(text))
        start = hits[0].end()
        tail = re.search(r'(?m)^\[', text[start:])
        end = start + tail.start() if tail else len(text)
        body = text[start:end]
        field = re.compile(r'(?m)^' + re.escape(name) + r'[ \t]*=[^\n]*(?:\n|\Z)')
        check(len(field.findall(body)) <= 1, 'EXPORT_VARIANT', 'project.godot', key, 'duplicate field')
        line = '' if value is None else name + '=' + json.dumps(value) + '\n'
        body = field.sub(line, body) if field.search(body) else line + body
        text = text[:start] + body + text[end:]
    return text


def apply_variant(staged, spec):
    """Resolve all edits against the same input, then publish to the copy."""
    root = staged.resolve()
    pending = {}
    for key, patches in spec.get('patches', {}).items():
        rel = key.removeprefix('res://')
        check(key.startswith('res://') and rel.endswith(('.gd','.tscn','.ogg.import')) and
              not re.search(r'[\\:\x00-\x1f]',rel) and not rel.lower().startswith('addons/') and
              all(part and not part.startswith('.') and not part.endswith(('.', ' ')) for part in rel.split('/')),
              'EXPORT_VARIANT', key, 'expected an existing game script, scene or Ogg import file')
        path = (root / rel).resolve()
        check(path.is_relative_to(root) and path.is_file() and path not in pending,
              'EXPORT_VARIANT', key, 'missing, duplicate or outside the staged project')
        check(isinstance(patches, list) and patches,'EXPORT_VARIANT',key,'empty edit list')
        original = text = path.read_text('utf-8-sig')
        spans = []
        for number, edit in enumerate(patches, 1):
            check(isinstance(edit, dict) and set(edit) == {'before','after'} and
                  all(isinstance(v, str) for v in edit.values()) and edit['before'],
                  'EXPORT_VARIANT', key, 'invalid edit '+str(number))
            old = edit['before']
            start = text.find(old)
            check(start >= 0 and text.find(old, start + 1) < 0, 'VARIANT_MISMATCH', key,
                  'edit '+str(number), 'source changed or context is ambiguous')
            spans.append((start, start + len(old), edit['after']))
        last = len(text)
        for start, end, new in sorted(spans, reverse=True):
            check(end <= last,'EXPORT_VARIANT',key,'overlapping edits')
            text = text[:start] + new + text[end:]
            last = start
        if rel.endswith('.ogg.import'):
            # Keep the importer, remap, source and destination paths intact.
            def masked(data):
                head, marker, body = data.partition('\n[params]\n')
                tokens = []
                for line in body.splitlines(keepends=True):
                    name, sep, value = line.rstrip('\n').partition('=')
                    if sep and ((name == 'loop' and value in ('true', 'false')) or
                                (name == 'loop_offset' and re.fullmatch(r'\d+(?:\.\d+)?', value))):
                        tokens.append((name, line.endswith('\n')))
                    else:
                        tokens.append(line)
                return head, marker, tokens
            check(masked(original) == masked(text),
                  'EXPORT_VARIANT', key, 'only existing Ogg loop settings may change')
        pending[path] = text
    if spec.get('settings'):
        cfg = root / 'project.godot'
        pending[cfg] = _settings(cfg.read_text('utf-8-sig'), spec['settings'])
    for path, text in pending.items():
        path.write_text(text, 'utf8', newline='\n')
