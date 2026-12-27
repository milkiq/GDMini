"""Spatial profile. Import through the pinned editor, then compile the same
project with the Recorder. The host only receives static JS and local assets.
"""
import csv
import json
import math
import posixpath
import re
import shutil
from pathlib import Path

import source
from link import flatten
from source import check, Unsupported
from spatial_script import Compiler, js

RESOURCE_EXTENSIONS = {'.gd', '.tscn', '.tres', '.res', '.gdshader', '.png', '.webp', '.jpg',
                       '.jpeg', '.ogg', '.mp3', '.wav', '.otf', '.ttf'}
NODES = set("""
Node Node3D WorldEnvironment Camera3D DirectionalLight3D MeshInstance3D MultiMeshInstance3D
Sprite3D Label3D Trail3D CanvasLayer Node2D Sprite2D Polygon2D Control Panel Button TextureButton
Label HBoxContainer VBoxContainer PanelContainer CenterContainer GridContainer TextureRect ColorRect
ProgressBar SubViewport SubViewportContainer MultiMeshInstance2D AudioStreamPlayer
""".split())
TYPES = NODES | set("""
ArrayMesh PlaneMesh QuadMesh BoxMesh SphereMesh MultiMesh SurfaceTool Curve3D ShaderMaterial
StandardMaterial3D Shader Environment Resource RefCounted RandomNumberGenerator JSON BitMap
StyleBoxTexture StyleBoxFlat StyleBoxEmpty Theme FontFile AtlasTexture Texture2D ViewportTexture
ImageTexture AudioEffectHardLimiter AudioStreamOggVorbis AudioStreamMP3 AudioStreamWAV
""".split())
SINGLETONS = set("""
AudioServer DisplayServer Engine Geometry2D Input OS ProjectSettings RenderingServer
ResourceLoader Time TranslationServer WorkerThreadPool
""".split())


def inventory(project):
    return {'res://' + p.relative_to(project).as_posix(): p for p in source.files(project)}


def reconcile_generated_vertices(official, recorded):
    # The two Windows toolchains round trig functions differently at the
    # poles of procedural spheres. Only compare generated vertex attributes
    # to float precision. Topology, original ArrayMesh data and authored
    # properties must still match exactly. Always export the editor's values.
    for key, mesh in official.get('catalog', {}).items():
        other = recorded.get('catalog', {}).get(key, {})
        if mesh.get('kind') != 'SphereMesh' or other.get('kind') != 'SphereMesh':
            continue
        for a, b in zip(mesh.get('surfaces', []), other.get('surfaces', [])):
            for channel in ('0', '1', '4'):
                if channel in a and channel in b and len(a[channel]) == len(b[channel]):
                    if all(math.isclose(x, y, abs_tol=1e-6, rel_tol=1e-6) for x, y in zip(a[channel], b[channel])):
                        b[channel] = a[channel]


def extract(project, trusted_plugins=False, import_settings=None):
    issues = source.upfront(project, trusted_plugins)
    if issues:
        return None, [], issues
    source.toolcheck()
    paths = inventory(project)
    # Directory enumeration and formatted load paths require a closed resource
    # index. Do not expose hidden files, arbitrary data files, or export settings.
    extra = sorted(k for k, p in paths.items() if p.suffix.lower() in RESOURCE_EXTENSIONS
                   and k != 'res://default_bus_layout.tres' and not k.startswith('res://addons/'))
    persistent = sorted(k[:-7] for k in paths if k.endswith('.import'))
    with source.temp_dir(prefix='gdmini-spatial-', project=project) as temp:
        wd = Path(temp)
        src = wd / 'project'
        source.stage(project, src, trusted_plugins)
        check(not (src / '__gdmini_spatial.gd').exists(), 'PATH_CONFLICT',
              'res://__gdmini_spatial.gd', 'reserved build file')
        log = source.import_assets(src, wd / 'import-profile', import_settings)
        shutil.copyfile(source.HERE / 'read.gd', src / '__gdmini.gd')
        shutil.copyfile(source.HERE / 'spatial_read.gd', src / '__gdmini_spatial.gd')
        source.save(src / '.godot/gdmini-request.json',
                    dict(extra=extra, persistent=persistent, runtime_tools=trusted_plugins))
        args = ['--script', 'res://__gdmini_spatial.gd', '--quit-after', '5']
        out = src / '.godot/gdmini-state.json'
        stock = source.invoke(source.STOCK, src, wd / 'user', args)
        check(out.is_file(), 'SCENE_READ', 'project.godot', 'empty spatial reader result')
        scene = source.read(out)
        if scene['issues']:
            return scene, [], [dict(code='SCENE_FEATURE', detail='unsupported by spatial reader', **i)
                               for i in scene['issues']]
        out.replace(wd / 'official.json')
        trace = wd / 'trace.ndjson'
        trace.write_bytes(b'')
        recorded = source.invoke(source.TRACE, src, wd / 'user', args, {'GDMINI_TRACE_FILE': str(trace)})
        check(out.is_file(), 'SCENE_MISMATCH', 'project.godot', 'empty Recorder result')
        other = source.read(out)
        reconcile_generated_vertices(scene, other)
        if scene != other:
            raise Unsupported('SCENE_MISMATCH', 'project.godot', 'official vs recorder',
                              (source._first_diff(scene, other) or 'different scene')[:950])
        check(stock.count(source.SAMPLER_DIAGNOSTIC) == recorded.count(source.SAMPLER_DIAGNOSTIC),
              'FRONTEND', 'shader_compiler.cpp:1346', 'unmatched sampler diagnostic')
        scene['importNotes'] = [line.strip() for line in log.splitlines() if 'ERROR:' in line]
        return scene, [json.loads(line) for line in trace.read_text('utf8').splitlines() if line.strip()], []


def shader_includes(code, path, paths, stack=()):
    """Expand only project-local includes, with the same base as the source file."""
    check(path not in stack and len(stack) < 48, 'SPATIAL_SHADER', path, 'include cycle or nesting limit')
    def replace(match):
        name = match[1]
        relative = name[6:] if name.startswith('res://') else posixpath.join(posixpath.dirname(path[6:]), name)
        ref = 'res://' + posixpath.normpath(relative)
        check(ref in paths and ref.endswith('.gdshaderinc'), 'SPATIAL_SHADER', path, 'invalid include ' + name)
        return shader_includes(paths[ref].read_text('utf-8-sig'), ref, paths, (*stack, path)) + '\n'

    return re.sub(r'(?m)^[ \t]*#include\s+"([^"\n]+)"[ \t]*(?://[^\n]*)?$', replace, code)


def translations(settings, paths):
    result = {}
    configured = settings.get('internationalization', {}).get('locale/translations', '')
    for path in re.findall(r'"(res://[^"]+)"', configured):
        match = re.fullmatch(r'(.+)\.([A-Za-z0-9_-]+)\.translation', path)
        check(match and match[1] + '.csv' in paths, 'SPATIAL_TRANSLATION', path, 'expected an imported CSV')
        locale = match[2]
        table = result.setdefault(locale, {})
        with paths[match[1] + '.csv'].open(encoding='utf-8-sig', newline='') as stream:
            rows = csv.reader(stream)
            columns = next(rows, [])
            check(locale in columns, 'SPATIAL_TRANSLATION', path, 'missing column ' + locale)
            index = columns.index(locale)
            for row in rows:
                if len(row) > index and row[0] and row[index]:
                    table[row[0]] = row[index].replace('\\n', '\n')
    return result


def native_lineage(names):
    api = source.read(source.API)
    bases = {c['name']: c.get('inherits') for c in api['classes']}
    result = {}
    for k in sorted(names | {'Texture2D', 'GDScript', 'PackedScene', 'Window', 'Image'}):
        chain = result[k] = []
        while bases.get(k):
            k = bases[k]
            chain.append(k)
    return result


def project_settings(project, scene):
    app = source.settings(project).get('application', {})
    config = dict(scene['project'])
    for option, key in (('config/name', 'name'), ('boot_splash/image', 'splash')):
        if option in app:
            value = json.loads(app[option])
            if key != 'splash' or value in scene['textures']:
                config[key] = value
    return config


def link_spatial(project, scene, records, seed=None):
    paths = inventory(project)
    compiler = Compiler(scene, records)
    script = compiler.compile()
    natives = set(compiler.natives)
    for kind in sorted(compiler.singletons - SINGLETONS):
        raise Unsupported('SPATIAL_SINGLETON', 'scripts', kind)
    scenes = {path: flatten(scene['scenes'], path) for path in sorted(scene['scenes'])}
    for spec in scenes.values():
        for node in spec['nodes']:
            check(node['type'] in NODES, 'SPATIAL_CLASS', node['source'], node['type'])
            natives.add(node['type'])
    catalog = {}
    for path, item in scene.get('catalog', {}).items():
        check(item['kind'] in TYPES, 'SPATIAL_CLASS', path, item['kind'])
        natives.add(item['kind'])
        spec = catalog[path] = {k: v for k, v in item.items() if k != 'dependencies' and v != []}
        if item['kind'] == 'Shader':
            spec['code'] = shader_includes(item['code'], path, paths)
    for kind in sorted(natives - TYPES):
        where = next((k for k, s in scene['scripts'].items() if s['base'] == kind), 'scripts')
        raise Unsupported('SPATIAL_CLASS', where, kind)
    files = {}
    for key in sorted(compiler.files):
        check(key in paths and paths[key].suffix.lower() in ('.json', '.csv', '.txt'), 'RESOURCE_PATH',
              key, 'expected a project text file')
        files[key] = paths[key].read_text('utf-8-sig')
    cfg = source.settings(project)
    config = project_settings(project, scene)
    if seed is not None:
        check(type(seed) is int and abs(seed) < 2**53, 'SEED', '--seed', str(seed))
        config['seed'] = seed
    ir = dict(project=config, scenes=scenes, autoloads=scene['autoloads'], aliases=scene['aliases'],
              textures={k: dict(v) for k, v in scene['textures'].items()}, catalog=catalog,
              translations=translations(cfg, paths), dataFiles=files, lineage=native_lineage(natives))
    return ir, script, compiler


def build(src, work, target, raw, events, seed, rules, compact, platform_cfg, only_check, info, bundle):
    import tempfile
    from dependencies import spatial_dependencies
    from spatial_media import deliver
    ir, script, compiler = link_spatial(src, raw, events, seed)
    graph = spatial_dependencies({**raw, 'project': ir['project']}, events)
    source.save(work / 'report/dependencies.json', graph)
    files, packages = deliver(ir, script, graph, inventory(src), target, rules, compact)
    info.update(dependencies=packages['dependencies'], logical_digest=packages['logical_digest'])
    config = dict(platform_cfg or {})
    if not config.get('title'):
        config['title'] = ir['project'].get('name') or 'GDMini 3D'
    if seed is not None:
        info['seed'] = seed
    info.update(nodes=sum(len(s['nodes']) for s in ir['scenes'].values()), bindings=sorted(compiler.bindings),
                functions=len(compiler.rows), features=['spatial', 'scripts', 'shaders', 'touch', 'audio'],
                spatial=dict(textures=len(ir['textures']), classes=len(compiler.metadata),
                             shaders=sum(s['kind'] == 'Shader' for s in ir['catalog'].values()),
                             meshes=sum('surfaces' in s for s in ir['catalog'].values()),
                             compact=packages['media']['compact'], startup=ir['startup']))
    report = work / 'report'
    # Check and export both minify the program and measure actual package sizes.
    # A failed budget or backend selection leaves diagnostics, never a payload.
    with tempfile.TemporaryDirectory(prefix='stage-', dir=work) as temp:
        stage = Path(temp)
        output = stage / 'payload'
        output.mkdir()
        for key, content in files.items():
            filename = output / key
            filename.parent.mkdir(exist_ok=True, parents=True)
            filename.write_bytes(content)
        # Keep source locations and dependency edges in build reports only.
        source.save(stage / 'report/linked.json', dict(ir, graph=graph))
        (stage / 'report/generated.mjs').write_text(script + '\nexport const data=' + js(ir) + '\n',
                                                    'utf8', newline='\n')
        try:
            members = bundle(stage, target, ir, 'webgl3d', 'planck', packages, config)
        finally:
            for item in (stage / 'report').iterdir():
                shutil.copyfile(item, report / item.name)
        info['packages'] = {name: {k: group[k] for k in ('bytes', 'decoded_bytes', 'deflate_bytes')}
                            for name, group in packages['packages'].items()}
        info['modules'] = source.read(report / 'modules.json')
        if not only_check:
            info.update(files=members, archive=source.sha((stage / 'export.zip').read_bytes()))
            # A Windows TemporaryDirectory has a private ACL. New files
            # should inherit the selected output directory's access rights.
            shutil.copytree(stage / 'payload', work / 'payload', copy_function=shutil.copyfile)
            shutil.copyfile(stage / 'export.zip', work / 'export.zip')
        info['status'] = 'checked' if only_check else 'built'
