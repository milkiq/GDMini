"""Fast failure controls for compatibility inputs and CI distribution gates."""
from contextlib import redirect_stdout
from io import StringIO
import os
from pathlib import Path
import sys
import tempfile
import threading
import unittest
from unittest.mock import patch
import xml.etree.ElementTree as ET
from zipfile import ZipFile

import ci_plugin
import ci_recorder
import source
import verify
import web_suite

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'compat'))
import p5_inputs
import p6_ci
import release_assets
from source import HOME, PIN, Unsupported, read, save, sha


class WebSuiteGuards(unittest.TestCase):
    def test_windows_do_not_overlap_or_block_other_work(self):
        selected = {'a': ('a',), 'b': ('b',), 'w': ('w', '--native-window'), 'v': ('v', '--native-window')}
        batches = []

        def submit(_run, _out, name, _cmd, _suffix):
            from concurrent.futures import Future
            f = Future()
            f.set_result(name)
            return f

        def finish(running, return_when):
            batch = [f.result() for f in running]
            self.assertLessEqual(len(batch), 2)
            self.assertLessEqual(len(set(batch) & {'w', 'v'}), 1)
            batches.append(batch)
            return {next(iter(running))}, set()

        with patch.object(web_suite.ThreadPoolExecutor, 'submit', side_effect=submit), \
                patch.object(web_suite, 'wait', side_effect=finish), redirect_stdout(StringIO()):
            self.assertEqual(sorted(web_suite.execute(selected, 2, self.root)), sorted(selected))
            self.assertEqual(batches[0], ['w', 'a'])
            self.assertEqual(list(web_suite.execute(selected, 1, self.root)), list(selected))

    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.root = Path(folder.name)

    def test_retry_keeps_passes_and_preserves_the_original_report(self):
        argv = ['web_suite.py', '--only', 'inventory', '--only', 'web_input', '--out', str(self.root)]
        calls = []

        def run(_out, name, command, suffix):
            calls.append(name)
            status = 'fail' if name == 'web_input' and not suffix else 'pass'
            return dict(name=name, status=status, seconds=1, log=name+suffix+'.log', skips=[]), []

        with patch.object(web_suite, 'run_case', side_effect=run), redirect_stdout(StringIO()):
            with patch.object(sys, 'argv', argv):
                self.assertEqual(web_suite.main(), 1)
            original = (self.root / 'summary.json').read_bytes()
            with patch.object(sys, 'argv', [*argv, '--retry-failed']):
                self.assertEqual(web_suite.main(), 0)
                self.assertEqual(web_suite.main(), 0)
        self.assertEqual(calls, ['inventory', 'web_input', 'web_input'])
        report = read(self.root / 'summary.json')
        self.assertEqual((report['passed'], report['failed'], report['retried']), (2, 0, ['web_input']))
        self.assertEqual((self.root / report['previous']).read_bytes(), original)


class CompatibilityGuards(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)

    def test_current_checkout_inputs(self):
        files = p5_inputs.inputs()['files']
        for name in ('README.md', 'package-lock.json', 'tests/verify.py', 'compat/p6/reference/index.json'):
            self.assertEqual(files[name], sha((HOME / name).read_bytes()))

    def test_missing_required_input_and_optional_holdout_identity(self):
        for key in ('compat', 'tests', 'examples'):
            (self.root / key).mkdir()
        for key in ('package.json', 'package-lock.json', 'tsconfig.json'):
            (self.root / key).touch()
        with patch.object(p5_inputs, 'HOME', self.root):
            with self.assertRaisesRegex(ValueError, 'git restore -- README.md'):
                p5_inputs.inputs()
            (self.root / 'README.md').touch()
            original = p5_inputs.inputs()
            save(self.root / 'holdout/oracle.json', {})
            self.assertNotEqual(p5_inputs.inputs()['sha256'], original['sha256'])

    def test_only_an_absent_optional_holdout_is_skipped(self):
        self.assertIsNone(verify.load_holdout(self.root))
        with self.assertRaisesRegex(ValueError, '--holdout'):
            verify.load_holdout(self.root, required=True)
        oracle = verify.oracle(60, ('.', 'total', 9))
        save(self.root / 'oracle.json', oracle)
        with self.assertRaisesRegex(ValueError, 'project.godot'):
            verify.load_holdout(self.root)
        (self.root / 'game').mkdir()
        (self.root / 'game/project.godot').touch()
        self.assertEqual(verify.load_holdout(self.root), (self.root.resolve() / 'game', oracle))
        for data in ('{', '{"ticks":1,"checks":[]}', '{"ticks":0,"checks":[{}]}'):
            (self.root / 'oracle.json').write_text(data, 'utf8')
            with self.assertRaisesRegex(ValueError, 'Invalid'):
                verify.load_holdout(self.root)
        (self.root / 'oracle.json').unlink()
        with self.assertRaisesRegex(ValueError, 'oracle.json'):
            verify.load_holdout(self.root)

    def test_missing_prerequisites_write_failure_reports_and_block_recheck(self):
        out = self.root / 'run'
        with patch.object(p6_ci, 'inputs', return_value={'sha256': 'test'}), \
             patch.object(p6_ci, 'toolcheck', side_effect=Unsupported('MISSING_RECORDER', 'test', '4.8')), \
             patch.object(p6_ci, 'golden', side_effect=FileNotFoundError('reference/index.json')), \
             patch.object(p6_ci, 'commands') as commands, redirect_stdout(StringIO()):
            self.assertNotEqual(p6_ci.run(out), 0)
            commands.assert_not_called()
        summary = read(out / 'summary.json')
        self.assertFalse(summary['passed'])
        self.assertIn('official', summary['not_run'])
        self.assertNotIn('official', summary['jobs'])
        self.assertEqual(ET.parse(out / 'junit.xml').getroot().get('failures'), '1')
        log = (out / 'prerequisites.log').read_text('utf8')
        self.assertIn('GDMINI_RECORDER_ZIP', log)
        self.assertIn('reference/index.json', log)
        with self.assertRaisesRegex(AssertionError, 'not a complete P6 run'):
            p6_ci.recheck(out)

    def test_headless_workers_preserve_dependencies_and_report_order(self):
        out = self.root / 'parallel'
        barrier = threading.Barrier(3, timeout=10)
        completed = []
        log = StringIO()

        def execute(task, folder, env):
            name = task[0]
            self.assertEqual(folder, out)
            if name in ('scripts', 'media', 'space'):
                barrier.wait()
            if name == 'sdk':
                self.assertIn('matrix', completed)
            if name == 'gestures':
                self.assertEqual(set(completed), set(p6_ci.CORE) - {'typescript', 'gestures', 'negative'})
            if name == 'negative':
                self.assertIn('gestures', completed)
            completed.append(name)
            return name, 0, 0.1

        with patch.object(p6_ci, 'prerequisites'), patch.object(p6_ci, 'execute', execute), \
             patch.object(p6_ci, 'inputs', return_value={'sha256': 'test'}), \
             patch.object(p6_ci, 'tree_hash', return_value=('sdk', {})), \
             patch.object(p6_ci, 'unverified', return_value=[]), \
             patch.object(p6_ci, 'evidence', return_value={'visual': {}, 'matrix': {'pressure': {}}}), \
             redirect_stdout(log):
            self.assertEqual(p6_ci.run(out, workers=3, built_sdk='sdk'), 0, log.getvalue())
            self.assertCountEqual(completed, p6_ci.CORE[1:])
            expected = [*p6_ci.CORE, 'evidence']
            self.assertEqual(list(read(out / 'summary.json')['jobs']), expected)
            self.assertEqual([case.get('name') for case in ET.parse(out / 'junit.xml').getroot()], expected)
            (out / 'verification.json').unlink()
            with self.assertRaisesRegex(AssertionError, 'changed files'):
                p6_ci.recheck(out)

    def test_compile_failure_or_changed_packaged_sdk_prevents_fan_out(self):
        with patch.object(p6_ci, 'prerequisites'), patch.object(p6_ci, 'schedule') as schedule, \
             patch.object(p6_ci, 'inputs', return_value={'sha256': 'test'}), \
             patch.object(p6_ci, 'tree_hash', return_value=('modified', {})), \
             patch.object(p6_ci, 'execute', return_value=('typescript', 1, 0)) as run, redirect_stdout(StringIO()):
            for sdk in (None, 'packaged'):
                out = self.root / str(sdk)
                self.assertNotEqual(p6_ci.run(out, workers=3, built_sdk=sdk), 0)
                summary = read(out / 'summary.json')
                self.assertFalse(summary['jobs']['typescript']['passed'])
                self.assertIn('scripts', summary['not_run'])
            run.assert_called_once()
            schedule.assert_not_called()

    def test_missing_independent_report_fails_even_after_a_zero_exit(self):
        save(self.root / 'boundaries.json', {'status': 'passed'})
        save(self.root / 'import_settings/summary.json', {'status': 'pass'})
        with self.assertRaisesRegex(FileNotFoundError, 'catalog'):
            p6_ci.check_reports(self.root)

    def test_aggregate_pass_requires_all_cases_and_child_reports(self):
        import p6_media, p6_scripts, p6_space_ci
        scripts = self.root / 'scripts'
        cases = {'script_runtime': {'status': 'pass'}}
        for name in p6_scripts.CASES:
            cases[name] = {'status': 'pass'}
            save(scripts / name / 'summary.json', cases[name])
        for name in p6_scripts.EXTERNAL:
            cases[name] = {'status': 'not_run'}
        save(scripts / 'summary.json', dict(status='pass', failed=0, not_run=len(p6_scripts.EXTERNAL), cases=cases))
        junit = ET.Element('testsuite')
        for name in cases:
            ET.SubElement(junit, 'testcase', name=name)
        ET.ElementTree(junit).write(scripts / 'junit.xml')
        media = self.root / 'media/report.json'
        rows = [dict(name=k, status='pass') for k, _ in p6_media.commands(media.parent, False)]
        save(media, dict(status='pass', native_window=False, cases=rows))
        spatial = {'host': dict(status='passed')}
        for name, _ in p6_space_ci.commands(False, False):
            spatial[name] = dict(status='passed')
            save(self.root / 'space' / name / 'summary.json', spatial[name])
        skipped = ['input', 'controls.framebuffer', 'view.framebuffer', 'lines.framebuffer',
                   'masks.framebuffer', 'camera.external_plugin']
        save(self.root / 'space/summary.json', dict(status='passed', desktop=False, cases=spatial, skipped=skipped))
        p6_ci.check_suites(self.root, False, False)
        save(media, dict(status='pass', native_window=False, cases=rows[:-1]))
        with self.assertRaisesRegex(AssertionError, 'media'):
            p6_ci.check_suites(self.root, False, False)
        save(media, dict(status='pass', native_window=False, cases=rows))
        (self.root / 'space/geometry/summary.json').unlink()
        with self.assertRaisesRegex(FileNotFoundError, 'geometry'):
            p6_ci.check_suites(self.root, False, False)
        (scripts / 'script/summary.json').unlink()
        with self.assertRaisesRegex(FileNotFoundError, 'script'):
            p6_ci.check_suites(self.root, False, False)

    def test_release_checks_the_tested_zips_even_if_manifest_is_replaced(self):
        names = ('gdmini-godot-plugin-v1-win64.zip', 'gdmini-godot-plugin-v1-full-win64.zip',
                 'gdmini-recorder-4.8-win64.zip')
        for name in names:
            (self.root / name).write_bytes(name.encode())

        def manifest():
            text = ''.join(f'{sha((self.root / name).read_bytes())}  {name}\n' for name in names)
            (self.root / 'SHA256SUMS.txt').write_bytes(text.encode())

        manifest()
        digest = release_assets.verify_assets(self.root, 'v1')
        self.assertEqual(release_assets.verify_assets(self.root, 'v1', digest), digest)
        (self.root / names[1]).write_bytes(b'replaced')
        with self.assertRaisesRegex(ValueError, 'SHA256SUMS'):
            release_assets.verify_assets(self.root, 'v1', digest)
        manifest()
        with self.assertRaisesRegex(ValueError, 'changed'):
            release_assets.verify_assets(self.root, 'v1', digest)
        (self.root / names[2]).unlink()
        with self.assertRaises(FileNotFoundError):
            release_assets.verify_assets(self.root, 'v1', digest)

    def test_optional_subchecks_do_not_hide_a_group_failure(self):
        def commands(out, *_):
            save(out / 'sdk/review.json', {'douyin': {'assets': 3}, 'physical_device': None})
            save(out / 'scripts/summary.json', {'cases': {'script': {'status': 'pass'},
                                                         'script_plugin': {'status': 'not_run'}}})
            save(out / 'space/summary.json', {'skipped': ['input']})
            for name in ('typescript', 'sdk', 'scripts', 'space'):
                yield name, [sys.executable, '-B', '-c', 'pass'], 30
            yield 'paths', [sys.executable, '-B', '-c', 'raise SystemExit(3)'], 30

        out = self.root / 'run'
        with patch.object(p6_ci, 'inputs', return_value={'sha256': 'test'}), \
             patch.object(p6_ci, 'prerequisites'), patch.object(p6_ci, 'commands', commands), \
             redirect_stdout(StringIO()) as log:
            self.assertNotEqual(p6_ci.run(out, workers=3), 0)
        summary = read(out / 'summary.json')
        self.assertFalse(summary['passed'])
        self.assertEqual(summary['jobs']['paths']['exit'], 3)
        for name, case in [('sdk', 'physical_device'), ('scripts', 'script_plugin'), ('space', 'input')]:
            self.assertEqual(summary['jobs'][name]['not_run'], [case])
            self.assertIn(f'SKIP {name} (not verified): {case}', log.getvalue())
            self.assertIn(case, (out / 'junit.xml').read_text('utf8'))

    def test_apply_checks_canonical_project_path_status_and_contents(self):
        # Exercise distinct spellings of the same directory even without 8.3 names.
        child = self.root / 'child'
        child.mkdir()
        scope = child / '..' / 'gdmini.resources.json'
        draft = dict(version=1, resources=['res://leaf.tscn'])
        save(scope, draft)
        result = dict(status='checked', applied=str(scope.resolve(strict=True)))
        ci_plugin.verify_applied(result, scope, draft)
        with self.assertRaisesRegex(AssertionError, 'Wrong applied path'):
            ci_plugin.verify_applied(dict(result, applied=str(child / scope.name)), scope, draft)
        with self.assertRaisesRegex(AssertionError, 'Unexpected apply status'):
            ci_plugin.verify_applied(dict(result, status='blocked'), scope, draft)
        with self.assertRaisesRegex(AssertionError, 'does not match'):
            ci_plugin.verify_applied(result, scope, dict(draft, resources=['res://other.tscn']))

    def test_wrong_or_missing_api_blocks_even_a_valid_zip(self):
        path = self.root / 'plugin.zip'
        sdk = ci_plugin.SDK
        for api in (None, b'wrong', b'pinned'):
            with ZipFile(path, 'w') as archive:
                archive.write(HOME / 'build/toolchain.json', sdk + 'build/toolchain.json')
                if api is not None:
                    archive.writestr(sdk + 'tools/extension_api.json', api)
            with ZipFile(path) as archive, patch.dict(PIN, api_sha256=sha(b'pinned')):
                if api != b'pinned':
                    with self.assertRaisesRegex(ValueError, 'extension_api.json'):
                        ci_plugin.check_plugin(archive, False)
                else:
                    ci_plugin.check_plugin(archive, False)
                    with self.assertRaisesRegex(ValueError, 'bin/'):
                        ci_plugin.check_plugin(archive, True)

    def test_only_missing_optional_recorder_may_skip(self):
        cache = self.root / 'cache'
        with patch.object(ci_recorder, 'RECORDER', cache), patch.dict(os.environ, GITHUB_STEP_SUMMARY=''), \
             redirect_stdout(StringIO()) as log:
            self.assertFalse(ci_recorder.prepare(True, None, None))
            self.assertIn('not verified', log.getvalue())
            with self.assertRaisesRegex(SystemExit, 'GDMINI_RECORDER_URL'):
                ci_recorder.prepare(False, None, None)
            cache.mkdir()
            with patch.object(ci_recorder, 'toolcheck', side_effect=Unsupported('MISSING_RECORDER', 'test', '4.8')):
                with self.assertRaises(Unsupported):
                    ci_recorder.prepare(True, None, None)

    def test_cold_cache_verifies_both_binaries_before_writing(self):
        cache = self.root / 'cache'
        path = self.root / 'recorder.zip'
        pin = {name: sha(name.encode()) for name in PIN['binaries']}
        with patch.object(ci_recorder, 'RECORDER', cache), patch.dict(PIN, binaries=pin):
            for broken in [*pin, None]:
                with ZipFile(path, 'w') as archive:
                    for name in pin:
                        archive.writestr('gdmini-recorder-4.8/' + name, b'wrong' if name == broken else name.encode())
                if broken:
                    with self.assertRaisesRegex(ValueError, 'SHA-256'):
                        ci_recorder.install(path)
                    self.assertFalse(cache.exists())
                else:
                    ci_recorder.install(path)
                    self.assertEqual({p.name: sha(p.read_bytes()) for p in cache.iterdir()}, pin)

    def test_legacy_recorder_is_only_accepted_for_optional_checks(self):
        cache = self.root / 'cache'
        path = self.root / 'legacy.zip'
        legacy = {name: sha(name.encode()) for name in PIN['binaries']}
        with ZipFile(path, 'w') as archive:
            for name in legacy:
                archive.writestr('gdmini-recorder-4.8/' + name, name.encode())
        with patch.object(ci_recorder, 'RECORDER', cache), patch.dict(PIN, legacy_recorder={'binaries': legacy}):
            with self.assertRaisesRegex(ValueError, 'SHA-256'):
                ci_recorder.prepare(False, None, path)
            self.assertFalse(cache.exists())
            with patch.object(source, 'RECORDER', cache), patch.object(source.toolchain, 'verify_file'), \
                    patch.object(source.toolchain, 'verify_editor'):
                self.assertTrue(ci_recorder.prepare(True, None, path))
                with self.assertRaisesRegex(Unsupported, 'Legacy Recorder'):
                    ci_recorder.prepare(False, None, None)


if __name__ == '__main__':
    unittest.main(verbosity=2)
