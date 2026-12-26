"""Stage verified build products and update only files owned by this export."""
from contextlib import contextmanager
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import stat
import tempfile
import zipfile

from source import Unsupported, check, save, sha


MANIFEST = '.gdmini-deploy.json'


@contextmanager
def _errors(path):
    try:
        yield
    except (OSError, ValueError, RecursionError, zipfile.BadZipFile) as error:
        raise Unsupported('DESTINATION', str(path), 'cannot publish export', str(error)) from error


def _inspect(path, directory=False):
    """Check each component before resolving. A dangling link is not a free name."""
    part = Path()
    for index, name in enumerate(path.parts):
        # Walk through ".." even after a missing component (e.g. new/../link).
        part = part.parent if name == '..' else part / name
        last = index == len(path.parts) - 1
        try:
            st = part.lstat()
        except FileNotFoundError:
            if '..' not in path.parts[index + 1:]:
                return None
            continue
        check(not (getattr(st, 'st_file_attributes', 0) & stat.FILE_ATTRIBUTE_REPARSE_POINT),
              'DESTINATION', str(part), 'reparse points are not supported')
        if not last or directory:
            check(stat.S_ISDIR(st.st_mode), 'DESTINATION', str(part), 'expected a directory without links')
        else:
            check(stat.S_ISREG(st.st_mode) and st.st_nlink == 1,
                  'DESTINATION', str(part), 'expected a regular file without links')
        if last:
            return st
    return None


def _digest(path):
    if not _inspect(path):
        return None
    digest = hashlib.sha256()
    with path.open('rb') as f:
        for chunk in iter(lambda: f.read(1 << 20), b''):
            digest.update(chunk)
    return digest.hexdigest()


def _disjoint(a, b):
    check(not a.is_relative_to(b) and not b.is_relative_to(a),
          'DESTINATION', str(a), 'overlapping paths', str(b))


def _external(project, path, directory):
    path = Path.cwd().resolve() / path
    if os.name == 'nt':
        check(not path.drive.startswith(('\\\\?', '\\\\.')) and all(
            ':' not in p and (p == '..' or not p.endswith((' ', '.'))) for p in path.parts[1:]),
            'DESTINATION', str(path), 'ambiguous Windows path')
    _inspect(path, directory)
    path = path.resolve()
    check(path.parent != path and not os.path.ismount(path), 'DESTINATION', str(path), 'root directory')
    _disjoint(path, project)
    return path


def destinations(project, directory, archive, default_zip=False):
    """Validate both outputs without creating either of their parents."""
    with _errors(directory or archive):
        if directory:
            directory = _external(project, directory, True)
            if default_zip:
                archive = directory.with_name(directory.name + '.zip')
        if archive:
            archive = _external(project, archive, False)
            check(archive.suffix.lower() == '.zip', 'DESTINATION', str(archive), 'external .zip required')
            if directory:
                _disjoint(directory, archive)
        return directory, archive


def _validate_files(files, where):
    # Treat even a previously written manifest as untrusted path input.
    check(isinstance(files, dict) and ('game.js' in files or 'game.mjs' in files),
          'DESTINATION', str(where), 'missing export entry')
    seen = set()
    for name, digest in files.items():
        path = Path(name)
        check(path.parts and not path.anchor and '..' not in path.parts and path.as_posix() == name
              and not any(c in name for c in ('\\', ':', '\0'))
              and not any(p.endswith((' ', '.')) for p in path.parts)
              and path.parts[0].lower() != MANIFEST and path not in seen
              and isinstance(digest, str) and re.fullmatch('[0-9a-f]{64}', digest),
              'DESTINATION', str(where), 'invalid export manifest', name)
        seen.add(path)


def _payload(work, info, archive):
    payload = work / 'payload'
    entry = 'game.mjs' if info.get('target') == 'module' else 'game.js'
    members = info.get('files')
    check(info.get('status') == 'built' and _inspect(payload, True) and isinstance(members, dict) and entry in members,
          'DESTINATION', str(payload), 'missing built payload or entry', entry)
    files = {name: row.get('sha256') if isinstance(row, dict) else None for name, row in members.items()}
    _validate_files(files, payload)
    for name, digest in files.items():
        src = payload / name
        st = _inspect(src)
        check(st and (name != entry or st.st_size > 0) and sha(src.read_bytes()) == digest,
              'DESTINATION', str(src), 'missing or changed build product')
    if archive:
        src = work / 'export.zip'
        check(info.get('archive') and _digest(src) == info['archive'],
              'DESTINATION', str(src), 'missing or changed ZIP')
        with zipfile.ZipFile(src) as z:
            check(len(z.namelist()) == len(files) and set(z.namelist()) == files.keys()
                  and sha(z.read(entry)) == files[entry],
                  'DESTINATION', str(src), 'unexpected ZIP contents')
    return files


def _plan(directory, project_id, files):
    marker = directory / MANIFEST
    old = {}
    previous = {}
    marker_hash = None
    if _inspect(marker):
        data = marker.read_bytes()
        marker_hash = sha(data)
        previous = json.loads(data)
        check(isinstance(previous, dict) and previous.get('version') == 1
              and previous.get('project') == project_id,
              'DESTINATION', str(marker), 'expected a deployment of this project')
        old = previous.get('files')
        _validate_files(old, marker)
    else:
        check(not directory.exists() or not any(directory.iterdir()),
              'DESTINATION', str(directory), 'choose an empty directory for the first deployment')

    changes = {}
    for name in sorted(files.keys() | old.keys()):
        target = directory / name
        digest = _digest(target)
        if digest is not None and digest != old.get(name):
            # A modified stale file becomes unmanaged. Never overwrite a local edit.
            check(name not in files, 'DESTINATION', str(target), 'unmanaged or modified file')
            continue
        if digest != files.get(name):
            changes[name] = digest
    changes[MANIFEST] = marker_hash
    return changes, previous.get('default_archive')


class _Publication:
    """Use sibling staging areas so each rename stays on its target volume."""

    def __init__(self):
        self.stages = []
        self.created = []
        self.undo = {}

    def mkdir(self, path):
        if not _inspect(path, True):
            check(path.parent != path, 'DESTINATION', str(path), 'missing volume')
            self.mkdir(path.parent)
            path.mkdir()
            self.created.append(path)

    def stage(self, parent):
        self.mkdir(parent)
        path = Path(tempfile.mkdtemp(prefix='.gdmini-stage-', dir=parent))
        self.stages.append(path)
        return path

    def install(self, directory, stage, changes, files):
        # Leave unrelated files (including DevTools settings) in place.
        for name, expected in changes.items():
            target = directory / name
            check(_digest(target) == expected, 'DESTINATION', str(target), 'file changed during publication')
            backup = None
            if expected is not None:
                backup = stage / 'old' / name
                backup.parent.mkdir(parents=True, exist_ok=True)
                target.replace(backup)
                self.undo[target] = (backup, None)
            if name in files or name == MANIFEST:
                self.mkdir(target.parent)
                staged = stage / 'new' / name
                digest = files[name] if name in files else _digest(staged)
                staged.replace(target)
                self.undo[target] = (backup, digest)

    def finish(self, committed):
        errors = []
        if not committed:
            for target, (backup, installed) in reversed(self.undo.items()):
                try:
                    check(_digest(target) in (None, installed), 'DESTINATION', str(target), 'modified during rollback')
                    if backup:
                        backup.replace(target)
                    else:
                        target.unlink(missing_ok=True)
                except (OSError, Unsupported) as error:
                    errors.append(str(error))
        # Never discard the only backup if the filesystem also refused rollback.
        check(not errors, 'DESTINATION', ', '.join(map(str, self.stages)),
              'restore deployment from backup', '\n'.join(errors))
        for path in self.stages:
            shutil.rmtree(path, ignore_errors=True)
        if not committed:
            for path in reversed(self.created):
                try:
                    path.rmdir()
                except OSError:
                    pass


def publish(project, work, info, directory, archive, default_zip=False):
    with _errors(directory or archive):
        # The build may take a while. Recheck all destinations before staging.
        directory, archive = destinations(project, directory, archive)
        files = _payload(work, info, archive)
        previous_zip = _digest(archive) if archive else None
        if directory:
            project_id = sha(os.fsencode(os.path.normcase(project)))
            changes, default_hash = _plan(directory, project_id, files)
            # A derived name must not silently claim a pre-existing user archive.
            if default_zip and previous_zip is not None:
                check(previous_zip == default_hash, 'DESTINATION', str(archive), 'unmanaged or modified ZIP')
            if archive == directory.with_name(directory.name + '.zip'):
                default_hash = info['archive']
            manifest = dict(version=1, project=project_id, files=files, default_archive=default_hash)

        transaction = _Publication()
        committed = False
        try:
            if directory:
                stage = transaction.stage(directory.parent)
                for name in changes.keys() & files.keys():
                    staged = stage / 'new' / name
                    staged.parent.mkdir(parents=True, exist_ok=True)
                    shutil.copyfile(work / 'payload' / name, staged)
                    check(_digest(staged) == files[name], 'DESTINATION', name, 'failed to stage payload')
                save(stage / 'new' / MANIFEST, manifest)
            if archive:
                staged_zip = transaction.stage(archive.parent) / 'export.zip'
                shutil.copyfile(work / 'export.zip', staged_zip)
                check(_digest(staged_zip) == info['archive'], 'DESTINATION', str(archive), 'failed to stage ZIP')
            if directory:
                transaction.install(directory, stage, changes, files)
            if archive:
                # This is the last operation. A failed replace leaves the old ZIP intact.
                check(_digest(archive) == previous_zip, 'DESTINATION', str(archive), 'ZIP changed during publication')
                staged_zip.replace(archive)
            committed = True
        finally:
            transaction.finish(committed)
