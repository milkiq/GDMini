"""Small private sources and binaries. No compiler, network or installed SDK required."""
from contextlib import ExitStack
from io import BytesIO
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tarfile
import tempfile
import unittest
from unittest.mock import patch
import zipfile

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'build'))
import package_plugin as package
from recorder import build_tool
import setup_tools as setup
import source
import toolchain


def write(path, data='fixture'):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(data, 'utf8')
    return path


def snapshot(root):
    return {p.relative_to(root): p.read_bytes() for p in root.rglob('*') if p.is_file()}


class HostProfiles(unittest.TestCase):
    def setUp(self):
        with patch.object(toolchain, 'TOOLCHAIN_FILE', toolchain.manifest_path('Darwin', 'arm64')):
            self.mac = toolchain.load_pin()
        with patch.object(toolchain, 'TOOLCHAIN_FILE', toolchain.manifest_path('Windows', 'AMD64')):
            self.win = toolchain.load_pin()

    def test_platform_selection_and_shared_protocol(self):
        self.assertEqual(self.mac['recorder_console'], 'godot.macos.template_debug.arm64')
        self.assertIn('platform=macos', self.mac['options'])
        self.assertIn('arch=arm64', self.mac['options'])
        self.assertIn('platform=windows', self.win['options'])
        for field in ('commit', 'protocol', 'version', 'editor_version', 'api_sha256'):
            self.assertEqual(self.win[field], self.mac[field], field)
        with self.assertRaisesRegex(ValueError, 'arm64'):
            toolchain.manifest_path('Darwin', 'x86_64')
        with self.assertRaisesRegex(ValueError, 'x86_64'):
            toolchain.manifest_path('Windows', 'ARM64')

    def test_app_bundle_and_cross_platform_mismatch(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp).resolve()
            app = root / 'Godot.app'
            exe = write(app / 'Contents/MacOS/Godot', 'mac editor')
            exe.chmod(0o755)
            rec = write(root / self.mac['recorder_console'], 'mac recorder')
            rec.chmod(0o755)
            self.mac['editor']['Godot'] = toolchain.sha256_file(exe)
            self.mac['binaries'][rec.name] = toolchain.sha256_file(rec)
            self.assertEqual(toolchain.editor_path(self.mac, root, app), exe)
            self.assertEqual(toolchain.editor_path(self.mac, root, exe), exe)
            self.assertEqual(toolchain.recorder_dir(self.mac, root, rec), root)
            toolchain.verify_editor(self.mac, exe)
            self.assertTrue(toolchain.verify_recorder(self.mac, root))
            with self.assertRaisesRegex(toolchain.ToolError, 'EDITOR_VERSION'):
                toolchain.verify_editor(self.win, exe)
            with self.assertRaisesRegex(toolchain.ToolError, 'MISSING_RECORDER'):
                toolchain.verify_recorder(self.win, root)
            write(rec, 'different architecture')
            with self.assertRaisesRegex(toolchain.ToolError, 'TOOL_VERSION'):
                toolchain.verify_recorder(self.mac, root)

    def test_mac_import_defers_the_main_scene_only_until_the_editor_exits(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            config = write(root / 'project.godot', 'config_version=5\n[application]\n'
                           'run/main_scene="res://particles.tscn"\n[other]\nrun/main_scene="keep"\n')
            original = config.read_bytes()
            for pin, plugins, defer in ((self.mac, (), True), (self.mac, ('res://addons/test/',), False),
                                        (self.win, (), False)):
                def inspect(exe, project, profile, args, **kwargs):
                    if project == root:
                        self.assertEqual(b'particles.tscn' not in config.read_bytes(), defer)
                        self.assertIn(b'run/main_scene="keep"', config.read_bytes())
                        raise RuntimeError('fixture import failed')

                with patch.object(source, 'PIN', pin), patch.object(source, '_enabled_plugin_dirs', return_value=plugins), \
                        patch.object(source, 'invoke', inspect), self.assertRaisesRegex(RuntimeError, 'fixture import'):
                    source.import_assets(root, root / 'profile')
                self.assertEqual(config.read_bytes(), original)

    def test_mac_setup_uses_verified_app_without_windows_download(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp).resolve()
            exe = write(root / 'Godot.app/Contents/MacOS/Godot')
            exe.chmod(0o755)
            self.mac['editor']['Godot'] = toolchain.sha256_file(exe)
            self.mac['api_sha256'] = toolchain.sha256_file(write(root / 'expected', 'api'))
            def dump(argv, cwd, check):
                self.assertEqual(argv[0], exe)
                self.assertIn('--dump-extension-api', argv)
                write(cwd / 'extension_api.json', 'api')
            with patch.object(setup, 'CACHE', root), patch.object(setup, 'load_pin', return_value=self.mac), \
                    patch.dict(os.environ, GDMINI_GODOT=str(root / 'Godot.app')), \
                    patch.object(setup.subprocess, 'run', side_effect=dump), \
                    patch.object(setup, 'download_verified', side_effect=AssertionError):
                setup.cmd_godot(type('Args', (), {'force': True})())
            self.assertEqual((root / 'extension_api.json').read_bytes(), b'api')


class Tools(unittest.TestCase):
    def setUp(self):
        stack = ExitStack()
        self.addCleanup(stack.close)
        self.root = Path(stack.enter_context(tempfile.TemporaryDirectory())).resolve()
        self.home = self.root / 'repo'
        self.tools = self.root / 'custom tools'
        self.out = self.home / '.work/plugin-dist'
        self.plugin = self.home / 'addons/gdmini'
        self.lock = self.home / 'build/toolchain.json'
        with patch.object(toolchain, 'TOOLCHAIN_FILE', toolchain.manifest_path('Windows', 'AMD64')):
            self.pin = toolchain.load_pin()
        self.rec = self.tools / self.pin['recorder_dir']
        for files, folder in [('editor', self.tools), ('binaries', self.rec)]:
            for name in self.pin[files]:
                self.pin[files][name] = toolchain.sha256_file(write(folder / name, name))
        self.api = write(self.tools / 'extension_api.json', 'api')
        self.pin['api_sha256'] = toolchain.sha256_file(self.api)
        write(self.lock, json.dumps(self.pin))
        stack.enter_context(patch.dict(os.environ, GDMINI_TOOLS=str(self.tools), GDMINI_RECORDER='',
                                        GDMINI_GODOT='', GDMINI_RECORDER_ZIP=''))
        stack.enter_context(patch.multiple(toolchain, HOME=self.home, TOOLCHAIN_FILE=self.lock))
        stack.enter_context(patch.multiple(setup, HOME=self.home, CACHE=self.tools, TOOLCHAIN_FILE=self.lock))
        stack.enter_context(patch.multiple(package, HOME=self.home, PLUGIN_SRC=self.plugin))
        stack.enter_context(patch.object(source, 'PIN', self.pin))
        source.configure_tools()

    def setup_command(self, *args):
        with patch.object(sys, 'argv', ['setup_tools.py', *map(str, args)]):
            return setup.main()

    def package(self, *args, out=None):
        with patch.object(sys, 'argv', ['package_plugin.py', '--arch', 'win64', '--out', str(out or self.out),
                                       *map(str, args)]):
            return package.main()


class Packaging(Tools):
    def setUp(self):
        super().setUp()
        write(self.home / 'package.json', '{"version":"1.10.0"}')
        write(self.plugin / 'plugin.cfg', '[plugin]\nname="GDMini"\nversion="0"\n')
        for name in ('plugin.gd', 'sdk_locator.gd', 'workbench.gd', 'dependency_dialog.gd', 'platform.gd'):
            write(self.plugin / name)
        for name in ('engine/index.ts', 'engine/packages.ts', 'engine/scene-change.ts', 'engine/spatial/runtime.ts',
                     'engine/types/ambient.d.ts',
                     'Godot-MIT.txt', 'dist/index.js', 'build/cli.py', 'docs/spatial-editor.md', 'docs/packages.md',
                     'dist/packages.js', 'dist/scene-change.js', 'build/spatial_dependencies.py',
                     'dist/spatial/runtime.js', 'hosts/spatial.mjs', 'build/spatial_read.gd',
                     'node_modules/acorn/package.json', 'node_modules/acorn/dist/acorn.mjs', 'node_modules/acorn/LICENSE',
                     'node_modules/pako/package.json', 'node_modules/pako/dist/pako.mjs', 'node_modules/pako/LICENSE',
                     'build/Pako-MIT-Zlib.txt', 'build/FastLZ-MIT.txt', 'docs/compression.md',
                     'node_modules/planck/package.json',
                     'node_modules/planck/dist/planck.mjs', 'node_modules/@dimforge/rapier2d/package.json',
                     'node_modules/@dimforge/rapier2d/dist/rapier2d.mjs',
                     'node_modules/@dimforge/rapier2d/rapier_wasm2d_bg.wasm'):
            write(self.home / name)

    def test_package_includes_current_compiled_modules_only(self):
        write(self.home / 'dist/removed.js', 'old build')
        write(self.home / 'dist/spatial/old-name.js', 'renamed module')
        self.package()
        runtime = self.out / 'addons/gdmini/sdk/dist'
        self.assertEqual({p.relative_to(runtime).as_posix() for p in runtime.rglob('*') if p.is_file()},
                         {'index.js', 'packages.js', 'scene-change.js', 'spatial/runtime.js'})
        original = snapshot(self.out)
        write(self.home / 'engine/needs-build.ts', 'export {}')
        with self.assertRaisesRegex(FileNotFoundError, 'dist/needs-build.js'):
            self.package()
        self.assertEqual(snapshot(self.out), original)

    def test_spatial_files_and_optional_pure_python_fonttools(self):
        deps = self.tools / 'spatial-tools'
        write(deps / 'fontTools/__init__.py')
        write(deps / 'fontTools/subset/__init__.py')
        write(deps / 'fontTools/compiled.pyd')
        write(deps / 'fontTools/generated.c')
        write(deps / 'other/__init__.py')
        for name in ('LICENSE', 'LICENSE.external'):
            write(deps / 'fonttools-4.69.1.dist-info/licenses' / name)
        self.package('--with-recorder', '--fonttools-dir', deps)
        sdk = 'addons/gdmini/sdk/'
        for variant in ('', '-full'):
            with zipfile.ZipFile(self.out / f'gdmini-godot-plugin-v1.10.0{variant}-win64.zip') as archive:
                for name in ('docs/spatial-editor.md', 'docs/packages.md', 'dist/packages.js', 'dist/scene-change.js',
                             'build/spatial_dependencies.py', 'dist/spatial/runtime.js', 'hosts/spatial.mjs', 'build/spatial_read.gd',
                             'node_modules/acorn/package.json', 'node_modules/acorn/dist/acorn.mjs', 'node_modules/acorn/LICENSE',
                             'node_modules/pako/package.json', 'node_modules/pako/dist/pako.mjs', 'node_modules/pako/LICENSE',
                             'build/Pako-MIT-Zlib.txt', 'build/FastLZ-MIT.txt', 'docs/compression.md'):
                    self.assertIn(sdk + name, archive.namelist())
                prefix = sdk + 'tools/fonttools/'
                actual = {p[len(prefix):] for p in archive.namelist() if p.startswith(prefix)}
                expected = {'fontTools/__init__.py', 'fontTools/subset/__init__.py', 'LICENSE',
                            'LICENSE.external', 'VERSION'} if variant else set()
                self.assertEqual(actual, expected)
        original = snapshot(self.out)
        with self.assertRaises(ValueError):
            self.package('--with-recorder', '--fonttools-dir', self.root)
        self.assertEqual(snapshot(self.out), original)

    def test_smoke_propagates_spatial_startup_failure(self):
        self.package('--with-recorder')
        modes = []
        drivers = []

        def run(argv, **kwargs):
            if argv[0] == 'node':
                drivers.append(argv[1].name)
                self.assertTrue(kwargs['check'])
                if argv[1].name == 'spatial.cjs':
                    raise subprocess.CalledProcessError(1, argv)
            else:
                self.assertEqual(argv[argv.index('--recorder') + 1], argv[4].parents[1] / 'bin')
                modes.append((argv[argv.index('--target') + 1], argv[argv.index('--renderer') + 1]))
            return subprocess.CompletedProcess(argv, 0)

        with patch.object(setup.subprocess, 'run', run), self.assertRaises(subprocess.CalledProcessError):
            self.setup_command('smoke')
        self.assertEqual(drivers, ['plugin_smoke.cjs', 'spatial.cjs'])
        self.assertEqual(modes[-1], ('browser', 'webgl3d'))

    def test_repeated_packages_preserve_neighbors_and_exclude_unpinned_files(self):
        for name in ('addons/mine/plugin.cfg', 'stage-slim/private', 'stage-full/file', 'stage-recorder/mine'):
            write(self.out / name, 'private')
        old = snapshot(self.out)
        write(self.rec / 'unrelated.dll')
        write(self.rec / 'godot.extra.exe')
        for version in ('1.9.0', '1.10.0'):
            self.assertEqual(self.package('--with-recorder', '--version', version), 0)
        for path, data in old.items():
            self.assertEqual((self.out / path).read_bytes(), data)
        self.assertFalse(list(self.out.rglob('.gdmini-*')))
        self.assertFalse((self.out / 'addons/gdmini/sdk/bin').exists())
        self.assertIn('version="1.10.0"', (self.out / 'addons/gdmini/plugin.cfg').read_text())
        selected = setup.smoke_zip()
        self.assertEqual(selected.name, 'gdmini-godot-plugin-v1.10.0-full-win64.zip')
        with zipfile.ZipFile(selected) as zf:
            self.assertFalse(any('stage-' in n or 'private' in n for n in zf.namelist()))
            self.assertEqual(zf.read('addons/gdmini/sdk/tools/extension_api.json'), b'api')
            self.assertEqual({Path(n).name for n in zf.namelist() if '/bin/' in n}, set(self.pin['binaries']))
        write(selected, 'broken')
        with self.assertRaisesRegex(toolchain.ToolError, 'PLUGIN_ZIP'):
            setup.smoke_zip()
        old_zip = self.out / 'gdmini-godot-plugin-v1.9.0-full-win64.zip'
        self.assertEqual(setup.smoke_zip(old_zip), old_zip)
        self.package()
        with self.assertRaisesRegex(SystemExit, 'plugin-zip'):
            setup.smoke_zip()  # A slim-only run cannot silently reuse an older full ZIP.

    def test_source_overlap_and_unmanaged_destinations_are_rejected(self):
        original = snapshot(self.plugin)
        for folder in (self.home, self.plugin, self.plugin / 'nested', self.home / 'build/subdir'):
            with self.subTest(folder=folder), self.assertRaises(ValueError):
                self.package(out=folder)
        with self.assertRaises(SystemExit):
            self.package('--arch', '../../../../escape')
        other = write(self.out / 'addons/gdmini/keep')
        with self.assertRaises(ValueError):
            self.package()
        self.assertEqual(other.read_text(), 'fixture')
        self.assertEqual(snapshot(self.plugin), original)

    def test_linked_addons_cannot_redirect_publication(self):
        self.out.mkdir(parents=True)
        try:
            (self.out / 'addons').symlink_to(self.plugin.parent, target_is_directory=True)
        except OSError:
            if os.name != 'nt':
                raise
            # Windows directory junctions require no developer-mode symlink privileges.
            subprocess.run(['cmd', '/d', '/c', 'mklink', '/J', self.out / 'addons', self.plugin.parent],
                           check=True, capture_output=True)
        with self.assertRaises(ValueError):
            self.package()
        self.assertTrue((self.plugin / 'plugin.cfg').is_file())

    def test_publish_failure_restores_previous_plugin_zips_and_sums(self):
        self.package('--with-recorder')
        original = snapshot(self.out)
        write(self.home / 'dist/index.js', 'updated')
        replace = Path.replace

        def fail_install(src, dest):
            if dest == self.out / 'addons/gdmini' and '.gdmini-package-' in str(src):
                raise OSError('injected rename failure')
            return replace(src, dest)

        with patch.object(Path, 'replace', fail_install), self.assertRaisesRegex(OSError, 'injected'):
            self.package('--with-recorder')
        self.assertEqual(snapshot(self.out), original)
        self.assertFalse(list(self.out.rglob('.gdmini-*')))

    def test_smoke_receives_staged_full_zip_and_failure_prevents_publish(self):
        self.package()
        original = snapshot(self.out)

        def smoke(argv, check):
            path = argv[argv.index('--plugin-zip') + 1]
            self.assertTrue(check and path.is_file() and path.parent != self.out)
            self.assertIn('v1.10.0-full-win64', path.name)
            raise subprocess.CalledProcessError(3, argv)

        with patch.object(package.subprocess, 'run', smoke), self.assertRaises(subprocess.CalledProcessError):
            self.package('--with-recorder', '--smoke')
        self.assertEqual(snapshot(self.out), original)

    def test_cached_custom_and_embedded_tools_use_the_same_hashes(self):
        self.assertEqual(self.setup_command('all', '--accept-existing'), 0)
        self.assertEqual(source.CACHE, self.tools)
        source.toolcheck()
        custom = self.root / 'shared'
        shutil.copytree(self.rec, custom)
        gui = self.tools / self.pin['editor_console'].replace('_console', '')
        source.configure_tools(gui, custom / self.pin['recorder_console'])
        source.toolcheck()
        write(custom / self.pin['recorder_console'], 'wrong')
        with self.assertRaisesRegex(source.Unsupported, 'TOOL_VERSION'):
            source.toolcheck()
        with patch.dict(os.environ, GDMINI_RECORDER=str(custom)):
            source.configure_tools()
            with self.assertRaisesRegex(source.Unsupported, 'TOOL_VERSION'):
                source.toolcheck()
            with self.assertRaisesRegex(toolchain.ToolError, 'TOOL_VERSION'):
                self.package('--with-recorder')
            self.package('--with-recorder', '--recorder-dir', self.rec)
        with self.assertRaisesRegex(toolchain.ToolError, 'TOOL_VERSION'):
            self.package('--with-recorder', '--recorder-dir', custom)
        with self.assertRaisesRegex(SystemExit, 'TOOL_VERSION'):
            self.setup_command('recorder', '--out', custom, '--accept-existing')
        write(gui, 'wrong')
        source.configure_tools(gui, self.rec)
        with self.assertRaisesRegex(source.Unsupported, 'EDITOR_VERSION'):
            source.toolcheck()
        write(self.api, 'wrong')
        with self.assertRaisesRegex(toolchain.ToolError, 'API_VERSION'):
            self.package('--allow-missing-api')
        self.api.unlink()
        self.package('--allow-missing-api')
        with self.assertRaisesRegex(toolchain.ToolError, 'API_VERSION'):
            self.package('--with-recorder')

    def test_default_root_and_local_cache_reject_an_unreviewed_manifest(self):
        local = self.home / '.local'
        shutil.copytree(self.tools, local)
        with patch.dict(os.environ, GDMINI_TOOLS=''):
            source.configure_tools()
            self.assertEqual(source.CACHE, local)
            source.toolcheck()
            changed = write(source.TRACE, 'replacement')
            candidate = toolchain.load_pin()
            candidate['binaries'][changed.name] = toolchain.sha256_file(changed)
            write(source.RECORDER / 'candidate.json', json.dumps(candidate))
            with self.assertRaisesRegex(source.Unsupported, 'TOOL_VERSION'):
                source.toolcheck()
            with self.assertRaisesRegex(toolchain.ToolError, 'TOOL_VERSION'):
                self.package('--with-recorder')

    def test_failed_download_keeps_cached_and_user_files(self):
        archive = write(self.tools / 'release.zip', 'old bytes')
        write(self.tools / 'release.zip.part', 'user bytes')
        before = snapshot(self.tools)
        response = BytesIO(b'bad download')
        response.headers = {}
        with patch.object(setup.urllib.request, 'urlopen', return_value=response), self.assertRaisesRegex(SystemExit, 'SHA-256'):
            setup.download_verified('https://fixture.invalid/release.zip', archive, '0' * 64)
        self.assertEqual(snapshot(self.tools), before)

    def test_web_and_legacy_recorder_pairs_are_indivisible_and_installed_separately(self):
        previous = self.pin['legacy_recorder']
        archive = self.root / 'legacy.zip'
        with zipfile.ZipFile(archive, 'w') as zf:
            for name in self.pin['binaries']:
                payload = 'previous-' + name
                zf.writestr('gdmini-recorder-4.8/' + name, payload)
                previous['binaries'][name] = toolchain.sha256_file(write(self.root / 'input' / name, payload))
        write(self.lock, json.dumps(self.pin))
        current = snapshot(self.rec)
        self.assertEqual(self.setup_command('recorder', '--recorder-zip', archive), 0)
        old = self.tools / previous['recorder_dir']
        self.assertEqual(snapshot(self.rec), current)
        self.assertTrue(toolchain.verify_recorder(self.pin, self.rec))
        self.assertFalse(toolchain.verify_recorder(self.pin, old))
        self.assertEqual(toolchain.recorder_dir(self.pin, self.tools), self.rec)
        with self.assertRaisesRegex(toolchain.ToolError, 'Legacy Recorder'):
            self.package('--with-recorder', '--recorder-dir', old)
        self.assertFalse(self.out.exists())
        first = next(iter(self.pin['binaries']))
        (old / first).write_bytes((self.rec / first).read_bytes())
        with self.assertRaisesRegex(toolchain.ToolError, 'TOOL_VERSION'):
            toolchain.verify_recorder(self.pin, old)
        self.assertEqual(snapshot(self.rec), current)

    def test_preset_recorder_zip_is_verified_before_install(self):
        self.package('--with-recorder')
        archive = self.out / 'gdmini-recorder-4.8-win64.zip'
        dest = self.root / 'installed'
        with patch.dict(os.environ, GDMINI_RECORDER_ZIP=str(archive)):
            self.assertEqual(self.setup_command('recorder', '--out', dest), 0)
        self.assertEqual(snapshot(dest), snapshot(self.rec))
        with zipfile.ZipFile(archive, 'w') as zf:
            for name in self.pin['binaries']:
                zf.writestr('gdmini-recorder-4.8/' + name, b'untrusted')
        with self.assertRaisesRegex(toolchain.ToolError, 'TOOL_VERSION'):
            self.setup_command('recorder', '--out', dest, '--recorder-zip', archive)
        self.assertEqual(snapshot(dest), snapshot(self.rec))

    def test_smoke_uses_embedded_binaries_and_propagates_startup_failure(self):
        self.package('--with-recorder')
        calls = []

        def run(argv, **kwargs):
            if argv[0] == 'node':
                self.assertEqual(argv[1].name, 'plugin_smoke.cjs')
                self.assertTrue(kwargs['check'])
                raise subprocess.CalledProcessError(1, argv)
            self.assertEqual(argv[argv.index('--recorder') + 1], argv[4].parents[1] / 'bin')
            calls.append(argv[argv.index('--target') + 1])
            return subprocess.CompletedProcess(argv, 0)

        with patch.dict(os.environ, GDMINI_RECORDER='absent'), patch.object(setup.subprocess, 'run', run):
            with self.assertRaises(subprocess.CalledProcessError):
                self.setup_command('smoke')
        self.assertCountEqual(calls, ['browser', 'douyin', 'wechat', 'taptap'])
        slim = self.out / 'gdmini-godot-plugin-v1.10.0-win64.zip'
        with self.assertRaisesRegex(toolchain.ToolError, 'MISSING_RECORDER'):
            self.setup_command('smoke', '--plugin-zip', slim)


class Recorder(Tools):
    def git(self, *args):
        env = {k: v for k, v in os.environ.items() if not k.startswith('GIT_')}
        # Snapshots include .git, so fixture commits must not leave background maintenance racing them.
        return subprocess.check_output(
            ['git', '-C', self.src, '-c', 'user.name=fixture', '-c', 'user.email=test@example.invalid',
             '-c', 'commit.gpgsign=false', '-c', 'core.hooksPath=disabled', '-c', 'maintenance.auto=false', *args],
            env=env, stderr=subprocess.PIPE, text=True).strip()

    def setUp(self):
        super().setUp()
        self.src = self.root / 'external 源码'
        write(self.src / 'SConstruct', 'committed')
        self.git('init', '-q', '-b', 'main')
        self.git('add', 'SConstruct')
        self.git('commit', '-qm', 'test source')
        self.pin['commit'] = self.git('rev-parse', 'HEAD')
        write(self.lock, json.dumps(self.pin))
        write(self.src / 'SConstruct', 'local edits')

    def compile(self, compiler, *args):
        with patch.object(setup, 'find_mingw_env', return_value={}), \
                patch.object(setup, 'ensure_recorder_deps'), patch.object(setup, 'subprocess') as proc:
            proc.run.side_effect = compiler
            return self.setup_command('recorder', '--src', self.src, '--force', *args)

    def test_branch_packed_and_detached_checkout_survive_compiler_failure(self):
        def fail(argv, env):
            stage = Path(argv[-1])
            write(stage / 'build.log', 'private compiler failure')
            return subprocess.CompletedProcess(argv, 3)

        for state in ('branch', 'packed', 'detached'):
            if state == 'packed':
                self.git('pack-refs', '--all')
            if state == 'detached':
                self.git('checkout', '--detach', '-q')
            before = snapshot(self.src)
            with self.subTest(state=state), self.assertRaises(SystemExit) as error:
                self.compile(fail)
            self.assertEqual(error.exception.code, 3)
            self.assertEqual(snapshot(self.src), before)
            toolchain.verify_recorder(self.pin, self.rec)
        self.assertFalse(list(self.root.rglob('.gdmini-build-*')))

    def test_wrong_commit_or_raw_head_is_not_a_verified_checkout(self):
        self.git('commit', '--allow-empty', '-qm', 'different commit')
        before = snapshot(self.src)
        with self.assertRaisesRegex(SystemExit, 'Expected Git checkout'):
            self.setup_command('recorder', '--src', self.src, '--accept-existing')
        self.assertEqual(snapshot(self.src), before)
        fake = self.root / 'not-a-checkout'
        head = write(fake / '.git/HEAD', self.pin['commit'])
        with self.assertRaisesRegex(SystemExit, 'Git'):
            self.setup_command('recorder', '--src', fake)
        self.assertEqual(head.read_text(), self.pin['commit'])

    def test_never_install_or_run_the_compiler_inside_the_checkout(self):
        before = snapshot(self.src)
        with self.assertRaisesRegex(SystemExit, 'outside the source checkout'):
            self.setup_command('recorder', '--src', self.src, '--out', self.src / 'build')
        with patch.object(setup, 'CACHE', self.src / 'tools'), self.assertRaisesRegex(SystemExit, 'GDMINI_TOOLS'):
            self.setup_command('all', '--src', self.src)
        with self.assertRaisesRegex(SystemExit, 'outside the source checkout'):
            build_tool.build(self.src, self.src / 'candidate')
        self.assertEqual(snapshot(self.src), before)

    def test_build_consumes_only_committed_files_or_verified_tarball(self):
        before = snapshot(self.src)
        work = self.root / 'git-build'
        work.mkdir()
        private = build_tool.unpack_source(self.src, work, self.pin)
        self.assertEqual((private / 'SConstruct').read_text(), 'committed')
        self.assertEqual((private / '.git/HEAD').read_text(), self.pin['commit'])
        self.assertEqual(snapshot(self.src), before)
        name = 'godot-' + self.pin['release']
        archive = self.root / (name + '.tar.xz')
        with tarfile.open(archive, 'w:xz') as tf:
            tf.add(private / 'SConstruct', arcname=name + '/SConstruct')
        with self.assertRaisesRegex(toolchain.ToolError, 'SOURCE_VERSION'):
            build_tool.unpack_source(archive, self.root / 'wrong', self.pin)
        self.assertFalse((self.root / 'wrong').exists())
        self.pin['releases'][archive.name]['sha256'] = toolchain.sha256_file(archive)
        extracted = build_tool.unpack_source(archive, self.root / 'tar-build', self.pin)
        self.assertEqual((extracted / '.git/HEAD').read_text(), self.pin['commit'])

    def test_direct_build_tool_keeps_failed_compiler_writes_in_private_copy(self):
        before = snapshot(self.src)
        calls = []
        original = subprocess.run

        def run(argv, **kwargs):
            if argv[0] == 'git':
                return original(argv, **kwargs)
            if argv[0] == sys.executable:
                calls.append('generate')
                self.assertNotEqual(Path(argv[1]).parents[1], build_tool.HOME)
                self.assertEqual((argv[-1] / 'SConstruct').read_text(), 'committed')
                return subprocess.CompletedProcess(argv, 0)
            calls.append('compile')
            cwd = kwargs['cwd']
            self.assertNotEqual(cwd, self.src)
            write(cwd / 'SConstruct', 'compiler touched this file')
            raise subprocess.CalledProcessError(3, argv)

        with patch.dict(sys.modules, zstandard=type('Zstd', (), {'__version__': self.pin['python_zstandard']})), \
                patch.object(shutil, 'which', side_effect=lambda name: name), patch.object(subprocess, 'run', run), \
                self.assertRaises(subprocess.CalledProcessError) as error:
            build_tool.build(self.src, self.root / 'candidate')
        self.assertEqual(error.exception.returncode, 3)
        self.assertEqual(calls, ['generate', 'compile'])
        self.assertEqual(snapshot(self.src), before)

    def test_different_build_is_kept_for_review_and_does_not_change_the_installation(self):
        original = snapshot(self.rec)
        lock = self.lock.read_bytes()

        def build(argv, env):
            stage = Path(argv[-1])
            hashes = {n: toolchain.sha256_file(write(stage / n, n + '-local')) for n in self.pin['binaries']}
            write(stage / 'candidate.json', json.dumps({**self.pin, 'binaries': hashes}))
            return subprocess.CompletedProcess(argv, 0)

        with self.assertRaisesRegex(SystemExit, 'Unpinned Recorder'):
            self.compile(build, '--accept-existing')
        self.assertEqual(self.lock.read_bytes(), lock)
        self.assertEqual(snapshot(self.rec), original)
        self.assertEqual(len(list(self.rec.parent.glob('gdmini-review-*/candidate/candidate.json'))), 1)
        self.assertEqual(self.compile(build, '--update-pin'), 0)
        self.assertNotEqual(self.lock.read_bytes(), lock)
        toolchain.verify_recorder(toolchain.load_pin(), self.rec)

    def test_matching_build_is_rehashed_before_install_and_cache_reuse(self):
        def build(argv, env):
            stage = Path(argv[-1])
            for name in self.pin['binaries']:
                write(stage / name, name)
            write(stage / 'candidate.json', json.dumps(self.pin))
            return subprocess.CompletedProcess(argv, 0)

        def corrupt(argv, env):
            result = build(argv, env)
            write(Path(argv[-1]) / self.pin['recorder_console'], 'changed after compilation')
            return result

        with self.assertRaisesRegex(SystemExit, 'metadata'):
            self.compile(corrupt)
        self.assertEqual(self.compile(build), 0)
        self.assertEqual(self.setup_command('recorder', '--accept-existing'), 0)
        source.toolcheck()


if __name__ == '__main__':
    unittest.main(buffer=True)
