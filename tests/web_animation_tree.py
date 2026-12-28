"""One headless 4.8 authoring pass, one real 2D export and short negative controls."""
import os
import shutil
import subprocess
import tempfile
from copy import deepcopy

from p5_shared import HOME, TESTS, Path, read, extract, invoke, link, build_payload
from source import STOCK, Unsupported, toolcheck
from blend_tree import validate, bind_tree
from registry import Registry


def expect(code, fn, *args):
    try:
        fn(*args)
    except Unsupported as exc:
        assert exc.issue['code'] == code, exc.issue
        return
    raise AssertionError('Expected ' + code)


def run(work):
    project = work / 'project'
    shutil.copytree(TESTS / 'web_animation_tree', project)
    shutil.copy(TESTS / 'web_services/project.godot', project)
    invoke(STOCK, project, work / 'profile', ['--script', 'res://author.gd', '--quit-after', '30'])
    raw, events, issues = extract(project)
    assert not issues, issues
    ir, files, issues = link(project, raw, events)
    assert not issues, issues
    assert {'animation_tree', 'animation_state_machine', 'animation_blend_space', 'node_groups'} <= {
        f['id'] for f in ir['features']}
    build_payload(work, 'module', ir, files, renderer='webgl2')
    modules = read(work / 'report/modules.json')
    assert all('dist/animation-' + name + '.js' in modules for name in ('tree', 'state', 'space'))
    subprocess.run(['node', TESTS / 'web_animation_tree.mjs', work], cwd=HOME, check=True, timeout=20)

    reg = Registry()
    catalog = raw['catalog']
    for kind, field, code in [
        ('StateMachine', 'transitions', 'BLEND_TRANSITION'),
        ('BlendSpace2D', 'triangles', 'BLEND_TRIANGLE'),
        ('BlendTree', 'nodes', 'BLEND_PORT'),
        ('StateMachineTransition', 'options', 'BLEND_TRANSITION'),
    ]:
        path = next(k for k, v in catalog.items() if v['kind'] == 'AnimationNode' + kind)
        spec = deepcopy(catalog[path])
        data = spec[field]
        if field == 'transitions':
            data[0][1] = 'missing'
        elif field == 'triangles':
            data[0][1] = 99
        elif field == 'nodes':
            next(n for n in data if n['kind'] == 'Transition')['ports'][1][0] = 'Base'
        else:
            data['xfade_time'] = -1
        expect(code, validate, path, spec, raw, reg)
    path = next(k for k, v in catalog.items() if v['kind'] == 'AnimationNodeAnimation' and v.get('timeline'))
    for timeline in ([True, 0, 0, False, 1], [True, 1, None, False, 1], [True, 1, 0, False, 3]):
        expect('BLEND_TIMELINE', validate, path, dict(catalog[path], timeline=timeline), raw, reg)
    path = next(k for k, v in catalog.items() if v['kind'] == 'AnimationNodeStateMachineTransition' and v.get('curve'))
    expect('BLEND_ROOT', validate, path, dict(catalog[path], curve=path), raw, reg)
    path = next(k for k, v in catalog.items() if v['kind'] == 'AnimationNodeBlendTree' and
                any(n['kind'] == 'OneShot' for n in v['nodes']))
    spec = deepcopy(catalog[path])
    next(n for n in spec['nodes'] if n['kind'] == 'OneShot')['restartRandom'] = -1
    expect('BLEND_FADE', validate, path, spec, raw, reg)
    nodes = {n['path']: dict(n, source=n['path']) for n in raw['scenes']['res://main.tscn']['nodes']}
    for key, value in [('conditions/run', 1), ('Turn/blend_position', 1.0), ('playback', 0), ('Move/blend_position', [1, 2])]:
        tree = deepcopy(nodes['./Tree'])
        dict(tree['props'])['gdmini_parameters']['v']['parameters/' + key] = value
        expect('BLEND_PARAMETER', bind_tree, tree, nodes, raw, reg)
    expect('MODULE_DISABLED', link, project, raw, events, ('animation_state_machine',))
    print('PASS 14 animation graph linker boundaries')


if __name__ == '__main__':
    toolcheck()
    (HOME / '.work').mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory(prefix='web-animation-tree-', dir=HOME / '.work') as tmp:
        os.environ['GDMINI_TEMP'] = tmp
        run(Path(tmp))
