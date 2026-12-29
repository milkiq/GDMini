"""Exercise the Windows scheduler without requiring the native tools."""
from contextlib import ExitStack, redirect_stdout
from io import StringIO
import os
from pathlib import Path
import subprocess
import tempfile
import threading
import unittest
from unittest.mock import patch

import ci_native
from toolchain import ToolError


class NativeGuards(unittest.TestCase):
    def setUp(self):
        stack = ExitStack()
        self.addCleanup(stack.close)
        self.root = Path(stack.enter_context(tempfile.TemporaryDirectory())).resolve()
        self.preview = self.root / 'preview.zip'
        self.preview.write_bytes(b'tested')
        stack.enter_context(patch.object(ci_native, 'HOME', self.root))
        stack.enter_context(patch.object(ci_native, 'toolcheck'))
        stack.enter_context(patch.dict(os.environ, GDMINI_TEMP=str(self.root)))
        stack.enter_context(redirect_stdout(StringIO()))

    def test_default_order(self):
        with patch.object(ci_native, 'check', return_value=(0, '', 0)) as run:
            ci_native.main([])
        self.assertEqual([c.args[0] for c in run.call_args_list], ['editor', *ci_native.CASES])

    def test_preview_and_editor_overlap_with_isolated_cases(self):
        started = threading.Barrier(3, timeout=5)
        lock = threading.Lock()
        calls = {}
        workers = set()

        def run(cmd, *, env, **kwargs):
            name = Path(cmd[4]).stem
            tmp = Path(env['GDMINI_TEMP'])
            self.assertTrue(tmp.is_dir())
            if name == 'ci_plugin':
                self.assertEqual(cmd[5:], [self.preview])
            elif name == 'ci_native':
                self.assertEqual(cmd[5:], ['--editor-worker', str(tmp)])
            else:
                self.assertEqual(cmd[5:], [tmp / 'out'])
            with lock:
                self.assertNotIn(name, calls)
                calls[name] = tmp
                workers.add(threading.get_ident())
            if name in ('ci_plugin', 'ci_native', 'p6_paths'):
                started.wait()
            return subprocess.CompletedProcess(cmd, 0, b'ok')

        with patch.object(subprocess, 'run', side_effect=run):
            ci_native.main(['--jobs', '3', '--preview', str(self.preview)])
        self.assertEqual(len(workers), 3)
        self.assertCountEqual(calls, ['ci_plugin', 'ci_native', *('p6_' + c for c in ci_native.CASES)])
        self.assertEqual(len(set(calls.values())), len(calls))
        self.assertFalse(any(path.exists() for path in calls.values()))

    def test_failed_check_or_changed_zip_blocks_upload(self):
        args = ['--preview', str(self.preview), '--jobs', '3']

        def failed(name, *_):
            return (1 if name == 'script_guard' else 0), '', 0

        with patch.object(ci_native, 'check', side_effect=failed):
            with self.assertRaisesRegex(SystemExit, 'script_guard'):
                ci_native.main(args)

        def changed(name, *_):
            if name == 'preview':
                self.preview.write_bytes(b'changed')
            return 0, '', 0

        with patch.object(ci_native, 'check', side_effect=changed):
            with self.assertRaisesRegex(ToolError, 'CI_PREVIEW'):
                ci_native.main(args)


if __name__ == '__main__':
    unittest.main(verbosity=2)
