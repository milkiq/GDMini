"""Configuration regressions that run without a Godot installation."""
from contextlib import redirect_stdout
from inspect import signature
import io
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'build'))
import cli
from source import Unsupported
from workbench_config import workbench


class ConfigTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.project = self.root / 'game'
        self.project.mkdir()
        self.path = self.project / 'gdmini.json'
        self.draft = self.root / 'draft.json'

    def invoke(self, config, *argv):
        self.path.write_text(json.dumps(config), 'utf8')
        args = ['cli.py', str(self.project), '--config', str(self.path), '--review', *argv]
        params = signature(cli.project_build)
        with patch.object(sys, 'argv', args), patch.dict(os.environ, GDMINI_TEMP=str(self.root)), \
                patch.object(cli, 'project_build', return_value={'status': 'checked'}) as build, \
                redirect_stdout(io.StringIO()):
            try:
                self.assertEqual(cli.main(), 0)
            except Unsupported:
                build.assert_not_called()
                raise
            build.assert_called_once()
            return params.bind(*build.call_args.args, **build.call_args.kwargs).arguments

    def test_reject_ambiguous_options_even_with_cli_flags(self):
        for field in ('trusted_plugins', 'single_package'):
            for value in ('false', 'true', '', None, 0, 1, [], {}):
                with self.subTest(field=field, value=value), self.assertRaises(Unsupported) as caught:
                    self.invoke({'options': {field: value}}, '--trusted-plugins', '--single-package')
                self.assertEqual(caught.exception.issue['code'], 'CONFIG')
                self.assertEqual(caught.exception.issue['where'], 'options.' + field)

    def test_bad_shapes_have_field_paths(self):
        for obj, path in [
                ([], '--config'), ({'version': 2}, 'version'), ({'target': 'unknown'}, 'target'),
                ({'physics': 'other'}, 'physics'), ({'options': None}, 'options'), ({'options': []}, 'options'),
                ({'options': {'resources': []}}, 'options.resources'), ({'output': {'zip': 'false'}}, 'output.zip'),
                ({'platforms': []}, 'platforms'), ({'platforms': {'browser': []}}, 'platforms.browser'),
                ({'platforms': {'wechat': {'setting': {'es6': 'false'}}}}, 'platforms.wechat.setting.es6'),
                ({'platforms': {'wechat': {'navigateToMiniGameAppIdList': [5]}}},
                 'platforms.wechat.navigateToMiniGameAppIdList[0]'),
                ({'packages': []}, 'packages'), ({'packages': {'strict': 'false'}}, 'packages.strict'),
                ({'packages': {'packages': [{'roots': ['res://a/']}]}}, 'packages.packages[0].name'),
                ({'packages': {'packages': [None]}}, 'packages.packages[0]')]:
            with self.subTest(obj=obj), self.assertRaises(Unsupported) as caught:
                self.invoke(obj)
            self.assertEqual((caught.exception.issue['code'], caught.exception.issue['where']), ('CONFIG', path))

    def test_cli_reports_json_errors_without_traceback(self):
        for raw, where in [(None, '--config'), (b'{', '--config'), (b'\xff', '--config'),
                           (b'{"a":1,"a":2}', '--config'), (b'{"options":{"trusted_plugins":"false"}}', 'options.trusted_plugins')]:
            if raw is not None:
                self.path.write_bytes(raw)
            result = subprocess.run([sys.executable, '-X', 'utf8', cli.HERE / 'cli.py', self.project,
                                     '--config', self.path, '--review'], capture_output=True, timeout=30)
            self.assertEqual(result.returncode, 2, result.stderr)
            error = json.loads(result.stderr)
            self.assertEqual((error['code'], error['where']), ('CONFIG', where))

    def test_explicit_boolean_and_package_precedence(self):
        rules = {'version': 1, 'packages': [], 'main_budget': 0}
        for opts in ({}, {'trusted_plugins': False, 'single_package': False}):
            args = self.invoke({'options': opts, 'packages': rules})
            self.assertIs(args['trusted_plugins'], False)
            self.assertEqual(args['rules_override'], rules)
        args = self.invoke({'options': {'trusted_plugins': True, 'single_package': True}, 'packages': rules})
        self.assertIs(args['trusted_plugins'], True)
        self.assertIsNone(args['rules_override'])
        args = self.invoke({'packages': rules}, '--trusted-plugins', '--packages', 'external.json')
        self.assertIs(args['trusted_plugins'], True)
        self.assertEqual(args['packages'], Path('external.json'))
        self.assertIsNone(args['rules_override'])
        legacy = self.project / 'gdmini.packages.json'
        legacy.write_text(json.dumps(rules), 'utf8')
        self.assertEqual(self.invoke({})['packages'], legacy.resolve())
        self.assertIsNone(self.invoke({}, '--single-package')['packages'])

    def test_variant_and_auto_packages_reach_build_and_dependency_scan(self):
        rules = {'version': 1, 'packages': [], 'media': {'images': {'webp_quality': 82}}}
        config = {'target': 'taptap', 'renderer': 'webgl2', 'packages': rules,
                  'options': {'variant': 'res://tools/release.json'}}
        flags = ['--package-strategy', 'auto', '--package-prefetch', 'first_present']
        variant = (self.project / 'tools/release.json').resolve()
        args = self.invoke(config, *flags)
        self.assertEqual(args['variant'], variant)
        self.assertEqual(args['rules_override'], rules)
        self.assertEqual((args['package_strategy'], args['package_prefetch']), ('auto', 'first_present'))

        argv = ['cli.py', str(self.project), '--config', str(self.path), '--scan-dependencies', *flags]
        with patch.object(sys, 'argv', argv), redirect_stdout(io.StringIO()), \
                patch('discovery.scan', return_value={'status': 'scanned', 'issues': []}) as scan:
            self.assertEqual(cli.main(), 0)
            scan.assert_called_once()
            options = scan.call_args.kwargs
            self.assertEqual(options['variant'], variant)
            self.assertEqual(options['rules']['media'], rules['media'])
            self.assertEqual((options['rules']['strategy'], options['rules']['prefetch']),
                             ('auto', 'first_present'))

        with patch.object(sys, 'argv', [*argv, '--renderer', 'webgl3d']), \
                patch('discovery.scan_spatial') as spatial, self.assertRaises(Unsupported) as caught:
            cli.main()
        self.assertEqual(caught.exception.issue['code'], 'SPATIAL_OPTIONS')
        spatial.assert_not_called()

    def test_module_ignores_renderer_from_config_or_override(self):
        config = {'target': 'douyin', 'renderer': 'webgl2'}
        self.assertEqual(self.invoke(config)['renderer'], 'webgl2')
        self.assertEqual(self.invoke(config, '--target', 'module')['renderer'], 'canvas2d')
        self.assertEqual(self.invoke({'target': 'module'}, '--renderer', 'webgl2')['renderer'], 'canvas2d')

    def test_browser_title_and_css(self):
        for color in ('#abc', '#aBcD', '#abcdef', '#abcdef09'):
            cli.host_config('browser', self.root, {}, None, {
                'title': r'Lab\New \temp \1 <x> & y body{background:#101820}', 'backgroundColor': color})
            html = (self.root / 'index.html').read_text('utf8')
            self.assertIn(r'<title>Lab\New \temp \1 &lt;x&gt; &amp; y body{background:#101820}</title>', html)
            self.assertIn('body{background:' + color + '}', html)
        for color in ('#12345', '#1234567', '#123456789', '#fg0', 'fff', None):
            with self.subTest(color=color), self.assertRaisesRegex(Unsupported, 'CONFIG platforms.browser.backgroundColor'):
                self.invoke({'platforms': {'browser': {'backgroundColor': color}}})
            with self.assertRaises(Unsupported):
                cli.host_config('browser', self.root, {}, None, {'backgroundColor': color})

    def test_snapshot_does_not_replace_project_and_detects_changes(self):
        self.path.write_bytes(b'{"extension": 9007199254740993, "options":{"trusted_plugins": false}}\r\n')
        raw = self.path.read_bytes()
        opened = workbench(self.path, 'load')
        before = {'target': 'douyin', 'renderer': 'webgl2', 'physics': 'planck',
                  'output': {'dir': '../out'}, 'options': {'trusted_plugins': False}}
        request = {'revision': opened['revision'], 'before': before, 'form': dict(before, target='browser')}
        self.draft.write_text(json.dumps(request), 'utf8')
        workbench(self.path, 'review', self.draft)
        self.assertEqual(self.path.read_bytes(), raw)
        snapshot = json.loads(self.draft.read_bytes())
        self.assertEqual(snapshot['target'], 'browser')
        self.assertEqual(snapshot['extension'], 9007199254740993)
        self.draft.write_text(json.dumps(request), 'utf8')
        self.path.write_bytes(raw.replace(b'false', b'true '))
        for mode in ('save', 'review', 'build'):
            with self.assertRaisesRegex(Unsupported, 'CONFIG'):
                workbench(self.path, mode, self.draft)
        self.assertEqual(self.path.read_bytes(), raw.replace(b'false', b'true '))

    def test_failed_replace_and_late_edit_preserve_original(self):
        raw = b'{"target":"browser"}'
        self.path.write_bytes(raw)
        request = {'revision': workbench(self.path, 'load')['revision'],
                   'before': {'target': 'browser'}, 'form': {'target': 'wechat'}}
        self.draft.write_text(json.dumps(request), 'utf8')
        with patch('workbench_config.os.replace', side_effect=PermissionError), self.assertRaises(PermissionError):
            workbench(self.path, 'save', self.draft)
        self.assertEqual(self.path.read_bytes(), raw)
        with patch('workbench_config.os.fsync', side_effect=lambda _: self.path.write_bytes(raw + b'\n')), \
                self.assertRaises(Unsupported):
            workbench(self.path, 'save', self.draft)
        self.assertEqual(self.path.read_bytes(), raw + b'\n')
        self.assertEqual(list(self.project.iterdir()), [self.path])

    def test_legacy_policy_and_newly_created_file_are_guarded(self):
        legacy = self.project / 'gdmini.packages.json'
        rules = {'version': 1, 'packages': [], 'main_budget': 0, 'media': {'audio': {'wav_to_mp3_kbps': 96}}}
        legacy.write_text(json.dumps(rules), 'utf8')
        before = {'target': 'douyin', 'packages': {'version': 1, 'packages': [], 'main_budget': 0}}
        opened = workbench(self.path, 'load')
        self.assertEqual(opened['config']['packages'], rules)
        request = {'revision': opened['revision'], 'before': before, 'form': dict(before, target='browser')}
        self.draft.write_text(json.dumps(request), 'utf8')
        legacy.write_text(json.dumps(rules) + '\n', 'utf8')
        with self.assertRaises(Unsupported):
            workbench(self.path, 'save', self.draft)
        self.assertFalse(self.path.exists())
        legacy.write_text(json.dumps(rules), 'utf8')
        self.path.write_text('{}', 'utf8')
        with self.assertRaises(Unsupported):
            workbench(self.path, 'save', self.draft)
        self.assertEqual(self.path.read_bytes(), b'{}')
        self.path.unlink()
        workbench(self.path, 'save', self.draft)
        self.assertEqual(json.loads(self.path.read_bytes()), {'target': 'browser', 'packages': rules})
        self.assertEqual(legacy.read_bytes(), json.dumps(rules).encode())


if __name__ == '__main__':
    unittest.main()
