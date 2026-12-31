"""Packaging decisions are independent of the source renderer and SDK."""
import copy
from pathlib import Path
import sys
from tempfile import TemporaryDirectory
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'build'))
from distribution import enforce, measure
from packages import export_rules, package_owners, plan_packages
from project_config import validate_config
from source import Unsupported, sha

ENTRY = 'res://home.tscn'
DRIVER = 'res://run.gd'
ROOM = 'res://room.tscn'
ALSO = 'res://annex.tscn'
SHARED = 'res://both.png'
COLOR = 'res://room.png'
ALPHA = 'assets/alpha.png'


def request(key, operation='load_threaded_request'):
    return {'where': DRIVER + ':3', 'path': key, 'operation': operation}


def fixture():
    def node(kind, *children, start=False):
        return dict(kind=kind, startup=start, dependencies=list(children), preloads=[])

    graph = {
        ENTRY: node('PackedScene', DRIVER, SHARED, start=True),
        DRIVER: dict(node('GDScript', start=True), threaded=[request('uid://room')]),
        SHARED: node('Texture2D', start=True),
        ROOM: node('PackedScene', SHARED, COLOR),
        COLOR: node('Texture2D'),
        ALSO: node('PackedScene'),
    }
    def texture(name):
        return dict(asset='assets/' + name, width=4, height=2)
    ir = dict(graph=graph, aliases={'uid://room': ROOM}, optional=[ROOM, ALSO],
              project={'entry': ENTRY}, autoloads=[],
              textures={SHARED: texture('shared.png'), COLOR: dict(texture('color.jpg'), alpha_asset=ALPHA)})
    return ir, {'assets/shared.png': b'menu', 'assets/color.jpg': b'12345678', ALPHA: b'abcdef'}


class UnifiedPackages(unittest.TestCase):
    def test_profiles_and_validation(self):
        self.assertIsNone(export_rules(None, 'wechat'))
        self.assertIsNone(export_rules({'strategy': 'auto'}, 'wechat', single=True))
        self.assertEqual(export_rules(None, 'wechat', spatial=True, single=True), {'version': 1, 'packages': []})
        for target in ('wechat', 'douyin', 'taptap', 'browser', 'module'):
            rules = export_rules(None, target, strategy='auto')
            self.assertEqual(rules, export_rules(None, target, spatial=True))
            self.assertEqual(rules.get('startup_pack_bytes'), None if target in ('browser', 'module') else 3800000)
        legacy = {'version': 1, 'packages': [{'name': 'later', 'roots': [ROOM]}]}
        self.assertEqual(export_rules(legacy, 'wechat'), legacy)
        self.assertNotIn('strategy', export_rules(legacy, 'wechat', spatial=True))
        for fields in (dict(prefetch='first_present'), dict(strategy='on_demand'),
                       dict(strategy='auto', prefetch=True), dict(strategy='auto', prefetch='soon'),
                       dict(strategy='startup', packages=legacy['packages'])):
            with self.subTest(fields=fields):
                with self.assertRaisesRegex(Unsupported, 'CONFIG'):
                    validate_config({'packages': fields})
                with self.assertRaisesRegex(Unsupported, 'PACKAGE_RULE'):
                    package_owners(fixture()[0], {'version': 1, 'packages': [], **fields})

    def test_one_async_group_multiple_mounts_and_atomic_image_pair(self):
        ir, files = fixture()
        rules = export_rules({'startup_pack_bytes': 16}, 'wechat', strategy='auto', prefetch='first_present')
        initial = copy.deepcopy((ir, files, rules))
        reference = None
        for target in ('wechat', 'douyin', 'taptap', 'browser', 'module'):
            manifest, physical, report = plan_packages(ir, dict(reversed(list(files.items()))), rules, target)
            group = manifest['resources'][ROOM]
            self.assertEqual(manifest['resources'], {ROOM: group, COLOR: group})
            self.assertEqual(report['inferred'], [dict(name=group, roots=[ROOM], prefetch='first_present')])
            self.assertEqual(report['prefetch'], [group])
            self.assertEqual(report['resources'][COLOR]['chain'], [ROOM, COLOR])
            self.assertEqual(report['resources'][SHARED]['package'], 'main')
            self.assertEqual(report['resources'][DRIVER]['threaded'], ir['graph'][DRIVER]['threaded'])
            self.assertEqual(report['dependencies']['deferred'], 2)
            self.assertEqual(manifest['startup'], ['gmboot1'])
            mounts = manifest['packages'][group]['mounts']
            self.assertEqual(len(mounts), 2)
            self.assertEqual(mounts[0], group)
            self.assertEqual(set(mounts), {report['files'][f]['package'] for f in ('assets/color.jpg', ALPHA)})
            self.assertEqual({p['name'] for p in report['subpackages']}, {'gmboot1', *mounts})
            self.assertEqual(sum(v['decoded_bytes'] for v in report['packages'].values()), 64)
            for key, detail in report['files'].items():
                self.assertEqual(physical[detail['path']], files[key])
            self.assertTrue(all(item['bytes'] <= 16 for item in report['packages'].values()))
            if reference:
                self.assertEqual((manifest, report['logical_digest']), reference)
            reference = manifest, report['logical_digest']
        self.assertEqual((ir, files, rules), initial)

    def test_sync_closure_wins_over_requests_and_only_requests_create_roots(self):
        ir, files = fixture()
        rules = export_rules(None, 'wechat', strategy='auto')
        ir['graph'][DRIVER]['preloads'].append(ROOM)
        ir['graph'][DRIVER]['threaded'].append(request(ALSO, 'load_threaded_get_status'))
        manifest, _, report = plan_packages(ir, files, rules, 'wechat')
        self.assertEqual(set(manifest['packages']), {'main'})
        self.assertFalse(report['inferred'])
        self.assertEqual(report['resources'][COLOR]['chain'], [ENTRY, DRIVER, ROOM, COLOR])
        self.assertEqual(report['dependencies']['threaded'], 1)
        ir['graph'][DRIVER]['preloads'].clear()
        manifest, _, report = plan_packages(ir, files, dict(rules, strategy='startup'), 'wechat')
        self.assertEqual(set(manifest['packages']), {'main'})
        self.assertEqual(report['resources'][COLOR]['package'], 'main')

    def test_explicit_roots_and_auto_roots_coexist(self):
        ir, files = fixture()
        ir['graph'][DRIVER]['threaded'].append(request(ALSO))
        ir['package_data'] = {'assets/extra.bin': {'role': 'data', 'owners': [ALSO]}}
        files['assets/extra.bin'] = b'[1]'
        rules = export_rules({'packages': [dict(name='room', roots=[ROOM])]}, 'wechat',
                             strategy='auto', prefetch='first_present')
        manifest, _, report = plan_packages(ir, files, rules, 'wechat')
        self.assertEqual(manifest['resources'][ROOM], 'room')
        self.assertEqual(report['prefetch'], [manifest['resources'][ALSO]])
        self.assertEqual(report['inferred'][0]['roots'], [ALSO])
        ir['graph'][ENTRY]['dependencies'].append(COLOR)
        self.assertEqual(package_owners(ir, rules)[COLOR], 'main')
        ir['graph'][ENTRY]['dependencies'].append(ROOM)
        with self.assertRaisesRegex(Unsupported, 'PACKAGE_CONFLICT'):
            package_owners(ir, rules)
        self.assertEqual(package_owners(ir, dict(rules, strict=False))[ROOM], 'main')

    def test_inline_and_shared_only_requests_need_no_physical_subpackage(self):
        ir, files = fixture()
        ir['aliases']['uid://home'] = ENTRY
        ir['project']['entry'] = 'uid://home'
        ir['graph'][DRIVER]['threaded'].append(request(ALSO))
        ir['graph'][ENTRY]['dependencies'].append(COLOR)
        rules = export_rules(None, 'wechat', strategy='auto', prefetch='first_present')
        manifest, physical, report = plan_packages(ir, files, rules, 'wechat')
        self.assertEqual(set(report['inline']), {ROOM, ALSO})
        self.assertEqual(report['dependencies']['deferred'], 0)
        self.assertFalse(report['inferred'] or report['prefetch'] or manifest['resources'])
        self.assertEqual(set(manifest['packages']), {'main'})
        self.assertFalse(any('gmauto_' in path for path in physical))

    def test_shared_consumers_and_cycles_have_deterministic_ownership(self):
        ir, files = fixture()
        ir['graph'][DRIVER]['threaded'].append(request(ALSO))
        ir['graph'][ALSO]['dependencies'] = [COLOR]
        ir['graph'][ROOM]['dependencies'].append(ROOM)
        rules = export_rules(None, 'wechat', strategy='auto')
        manifest, _, report = plan_packages(ir, files, rules, 'wechat')
        self.assertEqual(report['resources'][COLOR]['package'], 'main')
        self.assertEqual(set(manifest['packages']['main']['assets']), set(files))
        ir['graph'] = dict(reversed(list(ir['graph'].items())))
        ir['graph'][DRIVER]['threaded'].reverse()
        self.assertEqual(plan_packages(ir, files, rules, 'wechat')[0], manifest)

    def test_identical_geometry_is_available_once_even_when_all_groups_collapse(self):
        from spatial_media import deliver
        ir, _ = fixture()
        ir['textures'] = {}
        ir['catalog'] = {}
        ir['graph'][DRIVER]['threaded'].append(request(ALSO))
        for scene in (ROOM, ALSO):
            mesh = scene + '::Box'
            ir['catalog'][mesh] = dict(kind='BoxMesh', surfaces=[{'0': [0, 1, 2], '12': [0]}])
            ir['graph'][scene]['dependencies'] = [mesh]
            ir['graph'][mesh] = dict(kind='BoxMesh', dependencies=[])
        graph = ir.pop('graph')
        rules = export_rules(None, 'module', spatial=True)
        files, report = deliver(ir, '', graph, {}, 'module', rules, False)
        self.assertEqual(set(report['inline']), {ROOM, ALSO})
        self.assertEqual(list(files.values()), [b'[[0,1,2],[0]]'])
        manifest = ir['package_manifest']
        self.assertEqual(set(manifest['packages']), {'main'})
        for mesh in ir['catalog'].values():
            surface = mesh['surfaces'][0]
            self.assertEqual(surface['channels'], ['0', '12'])
            self.assertEqual(manifest['packages']['main']['assets'], [surface['asset']])

    def test_compact_late_mesh_keeps_exact_attributes_and_shape_keys(self):
        import base64
        import json
        import math
        import struct
        from spatial_media import deliver

        ir, _ = fixture()
        ir['textures'] = {}
        graph = ir.pop('graph')
        graph[ENTRY]['dependencies'] = [DRIVER]
        del graph[SHARED], graph[COLOR]
        mesh = ROOM + '::Model'
        graph[ROOM]['dependencies'] = [mesh]
        graph[mesh] = dict(kind='ArrayMesh', dependencies=[])
        positions = [struct.unpack('<f', struct.pack('<f', math.sin(i)))[0] for i in range(3000)]
        data = {'0': positions, '1': [0.1] * 3000, '10': [700001] * 4000,
                '12': list(range(999)), 'morph0': positions[::-1]}
        ir['catalog'] = {mesh: dict(kind='ArrayMesh', surfaces=[dict(data, name='Test', primitive=3)])}
        rules = export_rules(None, 'module', spatial=True)
        files, report = deliver(ir, '', graph, {}, 'module', rules, True)
        self.assertTrue(ir['packedMeshes'])
        self.assertEqual({item['codec'] for item in report['media']['encodings']},
                         {'mesh-f32', 'mesh-u16', 'mesh-u32'})
        surface = ir['catalog'][mesh]['surfaces'][0]
        self.assertEqual((surface['name'], surface['primitive']), ('Test', 3))
        path = ir['package_manifest']['assets'][surface['asset']]['path']
        self.assertTrue(path.startswith('packs/'))
        channels = dict(zip(surface['channels'], json.loads(files[path])))
        self.assertEqual(channels['1'], data['1'])  # 0.1 does not fit into float32 exactly.
        for key, encoded in channels.items():
            if isinstance(encoded, str):
                binary = base64.b64decode(encoded[1:], validate=True)
                channels[key] = [v for v, in struct.iter_unpack('<' + encoded[0], binary)]
        self.assertEqual(channels, data)

    def test_zlib_mesh_budget_and_raw_fallback(self):
        import json
        import zlib
        from spatial_media import deliver

        def build(count, limit, media):
            ir, _ = fixture()
            ir['textures'] = {}
            graph = ir.pop('graph')
            mesh = ROOM + '::Mesh'
            graph[ROOM]['dependencies'] = [mesh]
            graph[mesh] = dict(kind='ArrayMesh', dependencies=[])
            ir['catalog'] = {mesh: dict(kind='ArrayMesh', surfaces=[{'0': [0.1] * count}, {'0': [1, 2, 3]}])}
            rules = export_rules(dict(media=media, startup_pack_bytes=limit), 'wechat', spatial=True)
            files, report = deliver(ir, '', graph, {}, 'wechat', rules, False)
            assets = ir['package_manifest']['assets']
            return [(s['asset'], assets[s['asset']]) for s in ir['catalog'][mesh]['surfaces']], files, report

        with self.assertRaisesRegex(Unsupported, 'CONFIG'):
            validate_config({'packages': {'media': {'mesh_zlib': 'yes'}}})
        with self.assertRaisesRegex(Unsupported, 'PACKAGE_RULE'):
            build(30000, 1024, {'mesh_zlib': 1})
        with self.assertRaisesRegex(Unsupported, 'PACKAGE_BUDGET'):
            build(30000, 1024, {})
        policy = {'mesh_zlib': True}
        expected = build(30000, 200000, {})
        assets, files, report = build(30000, 1024, policy)
        (key, item), (small, raw) = assets
        self.assertEqual(key, expected[0][0][0])
        self.assertEqual(item['encoding'], 'zlib')
        packed = files[item['path']]
        plain = zlib.decompress(packed)
        self.assertEqual(plain, expected[1][expected[0][0][1]['path']])
        self.assertEqual(json.loads(plain), [[0.1] * 30000])
        self.assertTrue(item['path'].endswith('/' + sha(packed) + '.bin'))
        self.assertEqual((item['bytes'], item['crc32']), (len(packed), zlib.crc32(packed)))
        self.assertEqual((item['plainBytes'], item['plainCrc32']), (len(plain), zlib.crc32(plain)))
        self.assertEqual(report['mesh_zlib'], dict(tables=1, before=len(plain), after=len(packed)))
        self.assertEqual(report['files'][key]['decoded_bytes'], len(plain))
        self.assertTrue(all(pack['bytes'] <= 1024 for pack in report['packages'].values()))
        self.assertNotIn('encoding', raw)
        self.assertEqual(files[raw['path']], b'[[1,2,3]]')
        # A small but compressible project should not pay the decoder cost.
        self.assertEqual(build(1500, 8000, policy)[:2], build(1500, 8000, {})[:2])

    def test_budget_includes_every_physical_entry_and_final_script(self):
        ir, files = fixture()
        rules = export_rules({'startup_pack_bytes': 16, 'packages': [
            dict(name='room', roots=[ROOM], budget=29)]}, 'wechat', strategy='auto')
        with self.assertRaisesRegex(Unsupported, 'PACKAGE_BUDGET.*room'):
            plan_packages(ir, files, rules, 'wechat')
        _, physical, report = plan_packages(ir, files, rules, 'wechat', final_budgets=True)
        report['rules'] = rules
        physical['game.js'] = b'main()'
        with TemporaryDirectory() as dest:
            for key, data in physical.items():
                file = Path(dest) / key
                file.parent.mkdir(parents=True, exist_ok=True)
                file.write_bytes(data)
            measure(report, Path(dest), {k: dict(bytes=len(v), sha256=sha(v)) for k,v in physical.items()})
        self.assertEqual(report['deferred_bytes'], 30)
        self.assertEqual(report['startup_bytes'], 18)
        self.assertEqual(report['total_bytes'], 48)
        with self.assertRaisesRegex(Unsupported, 'PACKAGE_BUDGET.*room.*30 > 29'):
            enforce(report)
        files[ALPHA] = b'123456789'
        with self.assertRaisesRegex(Unsupported, 'PACKAGE_BUDGET.*alpha'):
            plan_packages(ir, files, rules, 'wechat')


if __name__ == '__main__':
    unittest.main()
