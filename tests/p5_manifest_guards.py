"""Fast, independent negative controls for P5 evidence retention and ZIP integrity."""
from pathlib import Path
import hashlib
import json
import sys
import tempfile
import unittest
from unittest.mock import patch
import zipfile

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'compat'))
import p5_manifest as m


def write(root, key, data=b'{}'):
    path = root / key
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(data)
    return path


def digest(data):
    return hashlib.sha256(data).hexdigest()


class ManifestGuards(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        for key in ('boundaries.json', 'webgl.json', 'audio/summary.json', 'audio/result.json',
                    'audio/native.json', 'audio/runtime.json', 'audio/browser.json'):
            write(self.root, key)
        write(self.root, 'inputs.json', b'{"jobs":["audio"]}')
        # Keep filesystem tests tiny. The other controls below exercise the real
        # registry, individual backends, package contracts and GL counters.
        self.small = {k: m.REQUIRED[k] for k in ('audio', 'accessors')}

    def inventory(self):
        with patch.dict(m.REQUIRED, self.small, clear=True):
            return m.manifest(self.root)

    def test_root_orchestration_changes_are_excluded_but_nested_files_are_pinned(self):
        first = self.inventory()
        for key in ('evidence.txt', 'progress.json', 'junit.xml', 'manifest.json', 'evidence.json', 'summary.json'):
            write(self.root, key, b'partial CI log')
        self.assertEqual(first, self.inventory())
        write(self.root, 'audio/summary.json', b'{"changed":true}')
        second = self.inventory()
        self.assertNotEqual(first, second)
        self.assertEqual(second['files']['audio/summary.json'], digest(b'{"changed":true}'))
        self.assertEqual(second['total_files'], 8)
        self.assertEqual(second['counts']['audio']['records'], 3)
        self.assertTrue(all('\\' not in k and not Path(k).is_absolute() for k in second['files']))

    def test_invalid_or_missing_raw_output_cannot_be_replaced_by_a_duplicate_elsewhere(self):
        target = self.root / 'audio/native.json'
        target.unlink()
        write(self.root, 'audio/other/native.json')
        with self.assertRaisesRegex(ValueError, 'native.json'):
            self.inventory()
        target.write_bytes(b'')
        with self.assertRaisesRegex(ValueError, 'empty evidence'):
            self.inventory()

    def test_accessors_checked_when_planned_or_present(self):
        self.inventory()
        write(self.root, 'inputs.json', b'{"jobs":["audio","accessors"]}')
        with self.assertRaisesRegex(ValueError, 'accessors'):
            self.inventory()
        write(self.root, 'inputs.json', b'{"jobs":["audio"]}')
        for key in ('stock.json', 'js.json', 'diff.json', 'cases.json', 'trace.json', 'summary.json', 'export.zip'):
            write(self.root, 'accessors/' + key)
        with self.assertRaisesRegex(ValueError, 'payload/game.mjs'):
            self.inventory()
        write(self.root, 'accessors/payload/game.mjs')
        write(self.root, 'accessors/extra/evidence.json')
        self.assertIn('accessors/extra/evidence.json', self.inventory()['files'])

    def test_exact_image_and_trace_contracts(self):
        for suite, key in (
            ('ui', 'webgl2/event-09.png'), ('ui', 'godot/event-20.png'), ('ui', 'godot/mask-5-6.png'),
            ('timeline', 'canvas2d/states.json'), ('tween', 'godot/event-016.png'),
            ('materials', 'module/state.json'), ('materials', 'fault/event-0.png'),
            ('sprites', 'canvas2d/shots/shot-120.png'), ('particles', 'stock/phase.json'),
            ('tiles', 'webgl2/shifted.png'), ('filter', 'canvas2d/subpixel.png'),
            ('physics', 'contacts/js-120.json'), ('route', 'webgl2/shots/delivery.png'),
            ('distribution', 'editor.json'), ('bench', 'images/webgl2-pan.rgba.gz'),
        ):
            with self.subTest(suite=suite, key=key):
                files = dict.fromkeys(m._required(suite), 'unused')
                self.assertIn(key, files)
                del files[key]
                with self.assertRaisesRegex(ValueError, 'missing required evidence'):
                    m._suite(self.root, suite, files)

    def test_zip_payload_and_build_records_must_agree(self):
        files = {}
        for key in ('report/linked.json', 'report/modules.json', 'report/generated.mjs', 'payload/game.mjs'):
            files[key] = digest(write(self.root, key).read_bytes())
        with zipfile.ZipFile(self.root / 'export.zip', 'w') as z:
            z.writestr('game.mjs', b'{}')
        files['export.zip'] = digest((self.root / 'export.zip').read_bytes())
        m._package(self.root, files, '')
        with self.assertRaisesRegex(ValueError, 'archive contents'):
            m._package(self.root, {**files, 'payload/game.mjs': digest(b'changed')}, '')
        with self.assertRaisesRegex(ValueError, 'archive members'):
            m._package(self.root, {**files, 'payload/extra': digest(b'1')}, '')
        del files['report/linked.json']
        with self.assertRaisesRegex(ValueError, 'missing build record'):
            m._package(self.root, files, '')

    def test_gl_requires_each_host_record_and_actual_capture_count(self):
        spec = {'cases': {'case': {'injection': {}}},
                'counts': {'profiles': 1, 'controls': 1, 'captures': 1, 'visual_profiles': 1, 'event_profiles': 1}}
        write(self.root, 'summary.json', json.dumps(spec).encode())
        files = {'data/case/build.json': 'a', 'data/case/driver.json': 'b'}
        for host in ('js', 'official', 'fault'):
            for key in ('environment.json', 'events.json', 'frames.json', 'physics.json', 'timeline.json', 'shot.png'):
                files[f'data/case/{host}/{key}'] = 'record'
        m._gl(self.root, files)
        for key in ('official/events.json', 'official/shot.png', 'fault/shot.png', 'js/timeline.json'):
            with self.subTest(key=key), self.assertRaises(ValueError):
                m._gl(self.root, {k: v for k, v in files.items() if k != 'data/case/' + key})
        with self.assertRaisesRegex(ValueError, 'GL evidence counts'):
            m._gl(self.root, {**files, 'data/case/js/extra.png': 'record'})


if __name__ == '__main__':
    unittest.main(verbosity=2)
