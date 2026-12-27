"""Exercise the real CLI and publication on disposable files, without a Godot install."""
from contextlib import redirect_stdout
from io import StringIO
import json
import os
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch
import zipfile

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'build'))
import cli
import publish
from source import Unsupported, read, save, sha


def snapshot(root):
    return {p.relative_to(root).as_posix(): (sha(p.read_bytes()), p.stat().st_mtime_ns)
            for p in root.rglob('*') if p.is_file()}


class Deployment(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name).resolve()
        self.project = self.root / 'dev' / 'toy'
        self.project.mkdir(parents=True)
        (self.project / 'project.godot').write_bytes(b'original project')
        self.config = self.project / 'gdmini.json'
        self.dest = self.root / 'output' / 'game.v1'
        self.archive = self.dest.with_name('game.v1.zip')
        self.explicit = ['--deploy-dir', self.dest, '--zip-out', self.archive]
        self.implicit = ['--config', self.config]
        save(self.config, {'output': {'dir': 'res://../../output/game.v1', 'zip': True}})
        self.rules = self.root / 'rules.json'
        save(self.rules, {'version': 1, 'packages': []})
        self.files = {'game.js': b'entry', 'assets/old.bin': b'old'}
        self.builds = 0
        self.start(patch.dict(os.environ, GDMINI_TEMP=str(self.root)))
        self.start(patch('source._TEMP_ROOT', None))
        self.start(patch.object(cli, 'tree_hash', return_value=('test', {})))
        self.start(patch.object(cli, 'extract', side_effect=lambda *args, **kwargs: (
            dict(project={'entry': 'test'}, scenes={}, scripts={}), [], [])))
        self.start(patch.object(cli, 'link', side_effect=self.link))
        self.start(patch.object(cli, 'build_payload', side_effect=self.build))

    def start(self, mocked):
        mocked.start()
        self.addCleanup(mocked.stop)

    def link(self, project, raw, events, disabled, layout, rules):
        features = [{'id': 'packages'}] if rules is not None else []
        return dict(features=features, scene={'nodes': []}, bindings=[], graph={}), {}, []

    def build(self, work, target, ir, *args, **kwargs):
        self.builds += 1
        save(work / 'report/modules.json', {})
        if ir['features']:
            save(work / 'report/packages.json', dict(packages={}, logical_digest='test',
                                                     dependencies=cli.dependency_summary(ir['graph'])))
        with zipfile.ZipFile(work / 'export.zip', 'w') as z:
            for name, data in self.files.items():
                path = work / 'payload' / name
                path.parent.mkdir(parents=True, exist_ok=True)
                path.write_bytes(data)
                z.writestr(name, data)
        return {name: dict(bytes=len(data), sha256=sha(data)) for name, data in self.files.items()}

    def invoke(self, *args, status='built'):
        with patch.object(sys, 'argv', ['cli.py', str(self.project), *map(str, args)]), redirect_stdout(StringIO()) as out:
            result = cli.main()
        info = json.loads(out.getvalue())
        self.assertEqual(info['status'], status, info)
        self.assertEqual(result, 2 if status == 'blocked' else 0)
        return info

    def rejected(self, *args):
        before = snapshot(self.root)
        with self.assertRaises(Unsupported) as ctx:
            self.invoke(*args)
        self.assertEqual(ctx.exception.issue['code'], 'DESTINATION')
        self.assertEqual(snapshot(self.root), before)

    def test_checks_reviews_and_blocked_builds_never_publish(self):
        self.dest.mkdir(parents=True)
        (self.dest / 'manual.txt').write_bytes(b'keep')
        self.archive.write_bytes(b'original ZIP')
        original = snapshot(self.root)
        for policy in (['--single-package'], ['--packages', self.rules]):
            for output in (self.implicit, self.explicit):
                with self.subTest(policy=policy[0], output=output[0]):
                    result = self.invoke(*output, *policy, '--check', status='checked')
                    self.assertEqual('layout' in result, '--packages' in policy)
                    self.assertNotIn('deploy_dir', result)
                    self.assertEqual(snapshot(self.root), original)
                    self.invoke(*output, *policy, '--touch-layout', self.root / 'missing', status='blocked')
                    self.assertEqual(snapshot(self.root), original)
            self.invoke(*self.implicit, *policy, '--review', status='checked')
            self.assertEqual(snapshot(self.root), original)
        self.assertEqual(self.builds, 3)  # Only package checks compile a temporary payload.
        self.invoke('--zip', self.archive, '--touch-layout', self.root / 'missing', status='blocked')
        self.assertEqual(snapshot(self.root), original)

    def test_preflight_does_not_even_create_output_parents(self):
        self.invoke(*self.explicit, '--check', status='checked')
        self.invoke(*self.implicit, '--review', status='checked')
        self.invoke(*self.implicit, '--touch-layout', self.root / 'missing', status='blocked')
        self.assertFalse(self.dest.parent.exists())
        report = self.root / 'check-report'
        self.invoke('--out', report, '--check', status='checked')
        self.assertTrue((report / 'report/result.json').is_file())
        self.assertFalse((report / 'payload').exists())

    def test_reject_project_overlap_roots_and_unmanaged_directories(self):
        (self.project.parent / 'sibling').write_bytes(b'keep')
        with self.assertRaises(Unsupported):
            publish.destinations(self.project, Path(self.root.anchor), None)
        for target in (self.project, self.project.parent, self.project / 'out'):
            for option in ('--deploy-dir', '--out'):
                with self.subTest(option=option, target=target):
                    self.rejected(option, target)
        save(self.config, {'output': {'dir': '..', 'zip': True}})
        self.rejected(*self.implicit)
        self.dest.mkdir(parents=True)
        (self.dest / 'game.js').write_bytes(b'no ownership record')
        self.rejected(*self.explicit)
        self.rejected('--deploy-dir', self.dest / 'game.js')

    def test_zip_validation_precedes_any_output_change(self):
        self.invoke(*self.implicit)
        self.files['game.js'] = b'new'
        (self.root / 'folder.zip').mkdir()
        for archive in (self.project / 'unsafe.zip', self.dest / 'game.js', self.dest / 'nested.zip',
                        self.root / 'bad.tar', self.root / 'folder.zip', self.archive / 'nested.zip'):
            with self.subTest(archive=archive):
                self.rejected('--deploy-dir', self.dest, '--zip-out', archive)
        self.rejected('--deploy-dir', self.root / 'same.zip', '--zip-out', self.root / 'same.zip')
        self.rejected('--deploy-dir', self.root / 'outer.zip' / 'inner', '--zip-out', self.root / 'outer.zip')
        self.rejected('--zip', self.project / 'internal.zip')
        self.rejected('--zip', self.root / 'game.js')

    def test_derived_zip_does_not_claim_a_preexisting_or_edited_archive(self):
        self.archive.parent.mkdir()
        self.archive.write_bytes(b'personal')
        self.rejected(*self.implicit)
        self.assertFalse(self.dest.exists())
        self.invoke(*self.implicit, '--zip-out', self.archive)
        self.invoke('--deploy-dir', self.dest)
        self.invoke(*self.implicit)
        self.archive.write_bytes(b'edited')
        self.files['game.js'] = b'new'
        self.rejected(*self.implicit)
        other = self.root / 'explicit.zip'
        self.invoke(*self.implicit, '--zip-out', other)
        self.assertTrue(other.is_file())
        self.assertEqual(self.archive.read_bytes(), b'edited')

    def test_dotted_names_module_and_repeat_deploy_preserve_unowned_files(self):
        self.dest.mkdir(parents=True)
        self.files['assets/edited.bin'] = b'old'
        result = self.invoke(*self.implicit)
        self.assertEqual(Path(result['zip_out']), self.archive)
        private = self.dest / 'project.private.config.json'
        private.write_bytes(b'local')
        edited = self.dest / 'assets/edited.bin'
        edited.write_bytes(b'local edit')
        self.files = {'game.mjs': b'module', 'assets/new.bin': b'new'}
        for _ in range(2):
            self.invoke(*self.explicit, '--target', 'module')
            self.assertFalse((self.dest / 'game.js').exists())
            self.assertFalse((self.dest / 'assets/old.bin').exists())
            self.assertEqual(private.read_bytes(), b'local')
            self.assertEqual(edited.read_bytes(), b'local edit')
            with zipfile.ZipFile(self.archive) as z:
                self.assertEqual(set(z.namelist()), self.files.keys())
                for name, data in self.files.items():
                    self.assertEqual(z.read(name), data)
                    self.assertEqual((self.dest / name).read_bytes(), data)
        first_zip = self.archive.read_bytes()
        save(self.config, {'output': {'dir': '../../output/game.v2', 'zip': True}})
        self.files = {'game.js': b'v2'}
        self.invoke(*self.implicit)
        self.assertEqual(first_zip, self.archive.read_bytes())
        self.assertTrue((self.dest.parent / 'game.v2.zip').is_file())
        self.assertFalse((self.dest.parent / 'game.zip').exists())
        self.invoke('--zip', self.archive)
        with zipfile.ZipFile(self.archive) as z:
            self.assertEqual(z.read('game.js'), b'v2')

    def test_unmanaged_collisions_local_edits_and_bad_manifests_block_updates(self):
        self.invoke(*self.explicit)
        self.files['assets/new.bin'] = b'new'
        manual = self.dest / 'assets/new.bin'
        manual.write_bytes(b'manual')
        self.rejected(*self.explicit)
        manual.unlink()
        (self.dest / 'game.js').write_bytes(b'edited')
        self.rejected(*self.explicit)
        (self.dest / 'game.js').write_bytes(self.files['game.js'])
        marker = self.dest / publish.MANIFEST
        old = read(marker)
        marker.write_bytes(b'{')
        self.rejected(*self.explicit)
        save(marker, dict(old, project='another project'))
        self.rejected(*self.explicit)
        outside = self.dest.parent / 'keep'
        outside.write_bytes(b'keep')
        for name in ('../keep', '..\\keep', str(outside), publish.MANIFEST, 'stream:alt'):
            with self.subTest(name=name):
                save(marker, dict(old, files={**old['files'], name: sha(b'keep')}))
                self.rejected(*self.explicit)

    def test_links_in_outputs_ancestors_and_owned_paths_are_rejected(self):
        self.invoke(*self.explicit)
        outside = self.root / 'outside'
        outside.mkdir()
        (outside / 'file').write_bytes(b'keep')
        alias = self.root / 'alias'
        if os.name == 'nt':
            import _winapi
            _winapi.CreateJunction(str(outside), str(alias))
        else:
            alias.symlink_to(outside, target_is_directory=True)
        self.rejected('--deploy-dir', alias / 'child')
        self.rejected('--deploy-dir', self.root / 'missing/../alias/child')
        self.rejected('--zip', alias / 'archive.zip')
        save(self.config, {'output': {'dir': '../../alias/child', 'zip': True}})
        self.rejected(*self.implicit)
        alias.replace(self.dest / 'linked')
        self.files['linked/file'] = b'changed'
        self.rejected(*self.explicit)
        del self.files['linked/file']
        link = self.root / 'other.zip'
        link.hardlink_to(self.archive)
        self.rejected(*self.explicit)
        link.unlink()
        link.hardlink_to(self.dest / 'assets/old.bin')
        del self.files['assets/old.bin']
        self.rejected(*self.explicit)
        self.assertEqual((outside / 'file').read_bytes(), b'keep')

    def test_require_built_status_payload_entry_and_valid_archive(self):
        self.invoke(*self.explicit)
        before = snapshot(self.root)
        with patch.object(cli, 'project_build', return_value={'status': 'checked'}):
            self.invoke(*self.explicit, status='checked')
            self.invoke('--zip', self.archive, status='checked')
        self.assertEqual(snapshot(self.root), before)
        with patch.object(cli, 'project_build', return_value={'status': 'built', 'target': 'browser'}):
            self.rejected(*self.explicit)
        self.files = {'assets/old.bin': b'only asset'}
        self.rejected(*self.explicit)
        self.files = {'game.js': b''}
        self.rejected(*self.explicit)
        self.files = {'game.js': b'valid'}
        self.rejected(*self.explicit, '--target', 'module')
        build = cli.project_build
        for product in ('payload/game.js', 'export.zip'):
            def corrupt(project, work, *args):
                info = build(project, work, *args)
                (work / product).write_bytes(b'changed after build')
                return info
            with self.subTest(product=product), patch.object(cli, 'project_build', side_effect=corrupt):
                self.rejected(*self.explicit)
                self.rejected('--zip', self.archive)

    def test_staging_and_rename_failures_restore_the_entire_previous_version(self):
        self.invoke(*self.explicit)
        (self.dest / 'notes').write_bytes(b'keep')
        self.files = {'game.js': b'changed', 'added/new': b'new'}
        with patch.object(publish.shutil, 'copyfile', side_effect=OSError('disk full')):
            self.rejected(*self.explicit)
        if os.name == 'nt':
            # A real Windows sharing violation on the final replace.
            with self.archive.open('rb'):
                self.rejected(*self.explicit)
        replace = Path.replace
        for target in (self.dest / 'game.js', self.dest / publish.MANIFEST, self.archive):
            def fail(path, dest):
                if dest == target and path.parent.name != 'old':
                    raise PermissionError('simulated sharing violation')
                return replace(path, dest)
            with self.subTest(target=target), patch.object(Path, 'replace', fail):
                self.rejected(*self.explicit)
                self.assertFalse((self.dest / 'added').exists())
                self.assertFalse(list(self.root.rglob('.gdmini-stage-*')))
                if target == self.archive:
                    self.rejected('--deploy-dir', self.root / 'new' / 'game', '--zip-out', target)
                    self.assertFalse((self.root / 'new').exists())
                    self.rejected('--zip', target)
        self.invoke(*self.explicit)
        self.assertEqual((self.dest / 'game.js').read_bytes(), b'changed')

    def test_staged_bytes_and_late_destination_changes_are_checked(self):
        self.invoke(*self.explicit)
        self.files = {'game.js': b'changed', 'added/new': b'new'}
        copy = publish.shutil.copyfile
        for product in ('game.js', 'export.zip'):
            def truncate(src, dest):
                copy(src, dest)
                if src.name == product:
                    dest.write_bytes(b'partial')
            with self.subTest(product=product), patch.object(publish.shutil, 'copyfile', truncate):
                self.rejected(*self.explicit)
        for target in (self.archive, self.dest / 'game.js'):
            def external_write(src, dest):
                copy(src, dest)
                if src.name == 'export.zip':
                    target.write_bytes(b'concurrent edit')
            before = snapshot(self.root)
            key = target.relative_to(self.root).as_posix()
            with self.subTest(target=target), patch.object(publish.shutil, 'copyfile', external_write):
                with self.assertRaises(Unsupported):
                    self.invoke(*self.explicit)
                self.assertEqual(target.read_bytes(), b'concurrent edit')
                after = snapshot(self.root)
                self.assertNotEqual(before.pop(key), after.pop(key))
                self.assertEqual(after, before)

    def test_rollback_preserves_backups_if_an_installed_file_is_edited(self):
        self.invoke(*self.explicit)
        self.files['game.js'] = b'changed'
        entry = self.dest / 'game.js'
        replace = Path.replace

        def conflict(path, dest):
            if dest == self.archive:
                entry.write_bytes(b'concurrent edit')
                raise PermissionError('cannot replace ZIP')
            return replace(path, dest)

        with patch.object(Path, 'replace', conflict), self.assertRaises(Unsupported) as ctx:
            self.invoke(*self.explicit)
        self.assertEqual(entry.read_bytes(), b'concurrent edit')
        backups = list(self.dest.parent.glob('.gdmini-stage-*/old/game.js'))
        self.assertEqual(len(backups), 1)
        self.assertEqual(backups[0].read_bytes(), b'entry')
        self.assertIn(str(backups[0].parents[1]), ctx.exception.issue['where'])


if __name__ == '__main__':
    unittest.main()
