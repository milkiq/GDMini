"""Tool discovery, pin checks and publication shared by the build commands."""
from contextlib import ExitStack
import hashlib
import json
import os
import platform
from pathlib import Path
import shutil
import tempfile

HOME = Path(__file__).resolve().parents[1]


def manifest_path(system, machine):
    if system == 'Darwin':
        if machine.lower() != 'arm64':
            raise ValueError('The macOS toolchain requires native arm64 Python on Apple Silicon')
        return HOME / 'build/toolchain.macos-arm64.json'
    # Linux CI also reads the Windows profile for archive and configuration checks.
    if system == 'Windows' and machine.lower() not in ('amd64', 'x86_64'):
        raise ValueError('The Windows toolchain requires x86_64')
    return HOME / 'build/toolchain.json'


TOOLCHAIN_FILE = manifest_path(platform.system(), platform.machine())


def load_pin() -> dict:
    pin = json.loads(TOOLCHAIN_FILE.read_text('utf8'))
    if pin['recorder_console'] not in pin['binaries'] or pin['editor_console'] not in pin['editor']:
        raise ValueError(f'Unpinned executable in {TOOLCHAIN_FILE}')
    return pin


def tools_root() -> Path:
    return Path(os.environ.get('GDMINI_TOOLS') or HOME / '.local').resolve()


def editor_path(pin, root, override=None):
    console = pin['editor_console']
    selected = override or os.environ.get('GDMINI_GODOT')
    if not selected:
        return root / console
    path = Path(selected).resolve()
    if path.is_dir():
        if console == 'Godot' and path.suffix == '.app':
            return path / 'Contents/MacOS' / console
        return path / console
    if path.name == console.replace('_console', ''):
        return path.with_name(console)
    return path


def recorder_dir(pin, root, override=None):
    selected = override or os.environ.get('GDMINI_RECORDER')
    if selected:
        path = Path(selected).resolve()
        if path.name in pin['binaries'] and path.is_file():
            return path.parent
        return path
    if (HOME / 'bin').is_dir():
        return HOME / 'bin'
    legacy = pin.get('legacy_recorder')
    if legacy and not (root / pin['recorder_dir']).exists() and (root / legacy['recorder_dir']).is_dir():
        return root / legacy['recorder_dir']
    return root / pin['recorder_dir']


def api_path(root):
    embedded = HOME / 'tools/extension_api.json'
    return embedded if embedded.is_file() else root / 'extension_api.json'


def sha256_file(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open('rb') as stream:
        for chunk in iter(lambda: stream.read(1 << 20), b''):
            digest.update(chunk)
    return digest.hexdigest()


class ToolError(ValueError):
    def __init__(self, code, path, reason):
        self.code = code
        self.path = path
        self.reason = reason
        super().__init__(f'{code}: {path}: {reason}')


def verify_file(path, expected, code, missing=None):
    if not path.is_file():
        raise ToolError(missing or code, path, 'file not found')
    actual = sha256_file(path)
    if actual != expected:
        raise ToolError(code, path, f'SHA-256 mismatch, expected {expected}, got {actual}')


def verify_editor(pin, console):
    if console.name != pin['editor_console']:
        raise ToolError('EDITOR_VERSION', console, f'expected {pin["editor_console"]}')
    for name, digest in pin['editor'].items():
        verify_file(console.parent / name, digest, 'EDITOR_VERSION', 'MISSING_EDITOR')
    if 'platform=macos' in pin['options'] and not os.access(console, os.X_OK):
        raise ToolError('EDITOR_VERSION', console, 'macOS editor is not executable')


def recorder_hashes(pin):
    """Only complete, reviewed pairs may be used together."""
    yield pin['binaries']
    legacy = pin.get('legacy_recorder')
    if legacy and legacy['binaries'].keys() == pin['binaries'].keys():
        yield legacy['binaries']


def verify_recorder(pin, directory, *, require_current=False):
    if directory.is_file():
        raise ToolError('TOOL_VERSION', directory, f'expected a directory or one of {list(pin["binaries"])}')
    actual = {}
    for name in pin['binaries']:
        if not (directory / name).is_file():
            raise ToolError('MISSING_RECORDER', directory / name, 'file not found')
        actual[name] = sha256_file(directory / name)
    if actual not in recorder_hashes(pin):
        name = next(k for k in actual if actual[k] != pin['binaries'][k])
        raise ToolError('TOOL_VERSION', directory / name,
                        f"Recorder SHA-256 mismatch, expected {pin['binaries'][name]}, got {actual[name]}")
    if 'platform=macos' in pin['options'] and not os.access(directory / pin['recorder_console'], os.X_OK):
        raise ToolError('TOOL_VERSION', directory, 'macOS Recorder is not executable')
    current = actual == pin['binaries']
    if require_current and not current:
        raise ToolError('TOOL_VERSION', directory,
                        f"Legacy Recorder cannot be distributed. Use {pin['recorder_dir']} for this release.")
    return current


def publish(replacements):
    """Swap staged outputs on the same filesystem and undo earlier swaps on failure."""
    backups = []
    committed = False
    try:
        with ExitStack() as rollback:
            for staged, dest in replacements:
                if dest.is_symlink() or dest.resolve() != dest:
                    raise ValueError(f'Refusing to replace a linked output: {dest}')
                dest.parent.mkdir(parents=True, exist_ok=True)
                if dest.exists():
                    if dest.is_dir() != staged.is_dir():
                        raise ValueError(f'Output file/directory conflict: {dest}')
                    # Keep backups outside auto-cleaned staging, even if recovery itself fails.
                    backup = Path(tempfile.mkdtemp(prefix='.gdmini-backup-', dir=dest.parent)) / dest.name
                    backups.append(backup)
                    dest.replace(backup)
                    rollback.callback(backup.replace, dest)
                staged.replace(dest)
                rollback.callback(dest.replace, staged)
            rollback.pop_all()
            committed = True
    finally:
        for backup in backups:
            if committed or not backup.exists():
                shutil.rmtree(backup.parent, ignore_errors=True)
