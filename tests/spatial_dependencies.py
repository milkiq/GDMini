"""Recorder + SceneState contracts shared by the 2D and spatial planners."""
import copy
from pathlib import Path
import sys
import tempfile
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'build'))
from dependencies import dependencies, spatial_dependencies
from source import Unsupported
from spatial import shader_includes


MAIN = 'res://main.tscn'
SCRIPT = 'res://main.gd'
LATE = 'res://late.tscn'
IMAGE = 'res://images/late.png'
UNUSED = 'res://unreferenced.png'
CONST = {'m': 'const', 'i': 0, 't': 'String'}
TEMP = {'m': 'temp', 'i': 0, 't': 'String'}


def fixture():
    mesh, paint = LATE + '::Mesh', LATE + '::Paint'
    return dict(project={'entry': MAIN}, autoloads=[], optional=[],
                aliases={'uid://room': LATE, 'uid://picture': IMAGE},
                scripts={SCRIPT: {}}, textures={IMAGE: {}, UNUSED: {}},
                scenes={MAIN: dict(nodes=[dict(script=SCRIPT, props=[])]),
                        LATE: dict(nodes=[dict(props=[['mesh', {'path': mesh}]])])},
                catalog={mesh: dict(kind='ArrayMesh', surfaces=[{'material': {'path': paint}}]),
                         paint: dict(kind='ShaderMaterial', props=[
                             ['shader_parameter/tex', {'path': 'uid://picture'}]])})


def row(*events, name='_ready', path=SCRIPT, owner=None):
    return dict(path=path, owner=owner, events=[dict(op='write_start', function_name=name),
                dict(op='write_newline', line=9), *events, dict(op='write_end')])


def string(text):
    return dict(op='add_or_get_constant', out=0, constant=dict(t='String', v=text))


def call(name, arg=CONST):
    return dict(op='write_call_method_bind', arguments=[arg], method={'class': 'ResourceLoader', 'name': name})


class ShaderIncludes(unittest.TestCase):
    def test_godot_shader_code_handles_windows_and_mixed_line_endings(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = 'res://shaders/bands.gdshader'
            include = Path(tmp) / 'pattern.gdshaderinc'
            nested = Path(tmp) / 'constants.gdshaderinc'
            paths = {'res://shaders/pattern.gdshaderinc': include, 'res://constants.gdshaderinc': nested}
            include.write_bytes(b'#include "../constants.gdshaderinc"\r\nfloat band() { return K; }\r\n')
            nested.write_bytes(b'const float K = 0.5;\r\n')
            shader = 'shader_type spatial;\n#include "pattern.gdshaderinc"\nvoid fragment() {}\n'
            expected = shader_includes(shader, path, paths)
            self.assertIn('const float K = 0.5;', expected)
            self.assertNotIn('#include', expected)
            for ending in ('\r\n', '\r'):
                self.assertEqual(shader_includes(shader.replace('\n', ending), path, paths), expected)
            mixed = shader.replace('inc"\n', 'inc"  // local\r\n')
            self.assertEqual(shader_includes(mixed, path, paths), expected)
            with self.assertRaisesRegex(Unsupported, 'SPATIAL_SHADER'):
                shader_includes('#include "missing.gdshaderinc"\r\n', path, paths)


class Graph(unittest.TestCase):
    def test_same_static_and_threaded_boundaries(self):
        # 2D's reader already emits dependencies in catalog records.
        raw = fixture()
        raw['catalog'][LATE + '::Mesh']['dependencies'] = [LATE + '::Paint']
        raw['catalog'][LATE + '::Paint']['dependencies'] = [IMAGE]
        rows = [row(string('uid://room'), call('load_threaded_request'))]
        original = copy.deepcopy((raw, rows))
        flat = dependencies(raw, rows)
        spatial = spatial_dependencies(raw, rows)
        self.assertEqual(spatial.pop(UNUSED)['startup'], False)
        self.assertEqual(flat, spatial)
        self.assertFalse(spatial[IMAGE]['startup'])
        self.assertEqual(spatial[SCRIPT]['threaded'], [
            dict(operation='load_threaded_request', where=SCRIPT + ':9', path=LATE)])
        self.assertEqual((raw, rows), original)
        rows.append(row(string(LATE), call('load')))
        for build in (dependencies, spatial_dependencies):
            graph = build(raw, rows)
            self.assertTrue(graph[IMAGE]['startup'])
            self.assertNotIn(LATE, graph[SCRIPT]['preloads'])

    def test_serialized_mesh_shader_and_scene_instance(self):
        raw = fixture()
        raw['scenes'][MAIN]['nodes'].append(dict(instance=LATE, props=[]))
        graph = spatial_dependencies(raw, [])
        self.assertTrue(graph[IMAGE]['startup'])
        self.assertEqual(graph[LATE + '::Mesh']['dependencies'], [LATE + '::Paint'])
        self.assertEqual(graph[LATE + '::Paint']['preloads'], [IMAGE])
        del raw['textures'][IMAGE]
        with self.assertRaisesRegex(Unsupported, 'MISSING_RESOURCE'):
            spatial_dependencies(raw, [])

    def test_inner_class_autoload_splash_and_eager_constants(self):
        raw = fixture()
        nested = SCRIPT + '::Helper'
        raw['scripts'][SCRIPT] = {'inner_classes': {'Helper': nested}}
        raw['scripts'][nested] = {'outer': SCRIPT, 'global_name': 'Main::Helper'}
        raw['scripts']['res://autoload.gd'] = {'script_refs': {'Base': 'res://base.gd'}}
        raw['scripts']['res://base.gd'] = {}
        raw['scripts']['res://orphan.gd'] = {}
        raw['scripts']['res://init.gd'] = {}
        raw['autoloads'] = [{'path': 'res://autoload.gd'}]
        raw['project']['splash'] = UNUSED
        raw['textures']['res://const.png'] = {}
        collection = dict(t='Array', v=[dict(t='Object', resource='res://const.png')])
        graph = spatial_dependencies(raw, [
            row(string('uid://room'), call('load_threaded_request'), owner='Main::Helper'),
            row(dict(op='add_or_get_constant', out=1, constant=collection), path='res://orphan.gd'),
            row(string(IMAGE), call('load'), name='@static_initializer', path='res://init.gd'),
            row(string(LATE), call('load'), path='res://__gdmini_spatial.gd')])
        for key in (UNUSED, IMAGE, nested, 'res://const.png', 'res://base.gd', 'res://init.gd'):
            self.assertTrue(graph[key]['startup'], key)
        self.assertFalse(graph[LATE]['startup'])
        self.assertFalse(graph['res://orphan.gd']['startup'])
        self.assertEqual(graph[nested]['threaded'][0]['path'], LATE)
        self.assertNotIn('threaded', graph[SCRIPT])

    def test_sync_template_is_bounded_and_unknown_sync_is_conservative(self):
        raw = fixture()
        make_path = dict(op='write_binary_operator', operator='%', left_operand=CONST,
                         right_operand={'m': 'arg'}, target=TEMP)
        rows = [row(string('res://images/%s.png'), make_path, call('load', TEMP))]
        graph = spatial_dependencies(raw, rows)
        self.assertTrue(graph[IMAGE]['startup'])
        self.assertFalse(graph[UNUSED]['startup'])
        self.assertEqual(graph[SCRIPT]['dynamic'][0]['resolution'], 'template')
        dynamic = [row(call('load', {'m': 'arg'}))]
        graph = spatial_dependencies(raw, dynamic)
        self.assertTrue(all(node['startup'] for node in graph.values()))
        self.assertEqual(graph[SCRIPT]['dynamic'][0]['resolution'], 'catalog')
        with self.assertRaisesRegex(Unsupported, 'RESOURCE_LITERAL'):
            dependencies(raw, dynamic)
        self.assertNotIn(IMAGE, dependencies(raw, dynamic, discover=True))

    def test_scoped_2d_dynamic_load_is_a_synchronous_edge_in_scan_and_export(self):
        raw = fixture()
        raw['resourceScope'] = {'resources': [IMAGE, 'uid://picture']}
        reads = [row(call('load', {'m': 'arg'}))]
        graph = dependencies(raw, reads)
        self.assertEqual(graph, dependencies(raw, reads, discover=True))
        self.assertTrue(graph[IMAGE]['startup'])
        self.assertEqual(graph[SCRIPT]['dynamic'], [dict(where=SCRIPT + ':9', operation='load',
                         kind='resources', resolution='scope', candidates=1)])
        self.assertNotIn(UNUSED, graph)

    def test_dynamic_request_and_checked_missing_resource(self):
        raw = fixture()
        rows = [row(call('load_threaded_request', {'m': 'arg'})),
                row(string('res://missing.gd'), call('exists'), call('load'))]
        graph = spatial_dependencies(raw, rows)
        self.assertFalse(graph[LATE]['startup'])
        self.assertEqual({s['resolution'] for s in graph[SCRIPT]['dynamic']}, {'threaded', 'checked_missing'})
        with self.assertRaisesRegex(Unsupported, 'MISSING_RESOURCE'):
            spatial_dependencies(raw, [row(string('res://missing.gd'), call('load'))])

    def test_dynamic_scene_switch_only_requires_scenes_and_their_closures(self):
        raw = fixture()
        for receiver in ('SceneTree', 'Variant', 'Object'):
            change = dict(op='write_call', base={'t': receiver}, function_name='change_scene_to_file',
                          arguments=[{'m': 'arg'}])
            graph = spatial_dependencies(raw, [row(change)])
            self.assertEqual(graph[SCRIPT]['dynamic'][0]['candidates'], 2)
            self.assertTrue(graph[IMAGE]['startup'])
            self.assertFalse(graph[UNUSED]['startup'])
        change = dict(op='write_call_method_bind', method={'class': 'SceneTree', 'name': 'change_scene_to_file'},
                      arguments=[CONST])
        with self.assertRaisesRegex(Unsupported, 'SCENE_TYPE'):
            spatial_dependencies(raw, [row(string(IMAGE), change)])

    def test_local_request_and_indirect_sync_load(self):
        raw = fixture()
        local = {'m': 'local', 'i': 2, 't': 'String'}
        assign = dict(op='write_assign', source=CONST, target=local)
        rows = [row(string(LATE), assign, call('load_threaded_request', local))]
        graph = spatial_dependencies(raw, rows)
        self.assertEqual(graph[SCRIPT]['threaded'][0]['path'], LATE)
        self.assertFalse(graph[IMAGE]['startup'])
        # A second write means neither candidate may be assumed to win.
        rows.append(row(string(LATE), assign, string(UNUSED), assign, call('load', local)))
        graph = spatial_dependencies(raw, rows)
        self.assertTrue(graph[UNUSED]['startup'])
        self.assertTrue(graph[IMAGE]['startup'])
        indirect = dict(op='write_call', base={'t': 'Variant'}, function_name='load', arguments=[CONST])
        graph = spatial_dependencies(raw, [row(string('uid://room'), indirect)])
        self.assertTrue(graph[IMAGE]['startup'])

    def test_script_path_template_uses_script_class_without_marking_a_preload(self):
        raw = fixture()
        helper = 'res://modes/snow.gd'
        raw['scripts'][helper] = {'preloads': [IMAGE]}
        make_path = dict(op='write_binary_operator', operator='%', left_operand=CONST,
                         right_operand={'m': 'arg'}, target=TEMP)
        graph = spatial_dependencies(raw, [row(string('res://modes/%s.gd'), make_path, call('load', TEMP))])
        self.assertIn(helper, graph[SCRIPT]['dependencies'])
        self.assertNotIn(helper, graph[SCRIPT]['preloads'])
        self.assertTrue(graph[IMAGE]['startup'])
        self.assertFalse(graph[UNUSED]['startup'])


if __name__ == '__main__':
    unittest.main()
