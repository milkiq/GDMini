"""Spatial profile. Import through the pinned editor, then compile the same
project with the Recorder. The host only receives static JS and local assets.
"""
import base64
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
from csg_bindings import CSG_TYPES, csg_plan
from spatial_navigation_plan import NAVIGATION_SETTINGS, capture_navigation_settings, navigation_plan
from spatial_sound import AUDIO_NODES, AUDIO_RESOURCES, audio_features, prepare_audio

RESOURCE_EXTENSIONS = {'.gd', '.tscn', '.scn', '.glb', '.gltf', '.tres', '.res', '.gdshader', '.png', '.webp', '.jpg',
                       '.jpeg', '.hdr', '.exr', '.ogg', '.mp3', '.wav', '.otf', '.ttf'}
PHYSICS_NODES = set("""
StaticBody3D AnimatableBody3D CharacterBody3D Area3D CollisionShape3D RayCast3D ShapeCast3D
""".split())
ASTAR_TYPES = {'AStar3D', 'AStar2D', 'AStarGrid2D'}
PHYSICS_TYPES = PHYSICS_NODES | set("""
BoxShape3D SphereShape3D CapsuleShape3D CylinderShape3D WorldBoundaryShape3D ConvexPolygonShape3D ConcavePolygonShape3D
PhysicsMaterial KinematicCollision3D PhysicsRayQueryParameters3D PhysicsShapeQueryParameters3D
PhysicsTestMotionParameters3D PhysicsTestMotionResult3D
PhysicsPointQueryParameters3D PhysicsIntersectRayResult3D PhysicsIntersectPointResult3D
PhysicsIntersectShapeResult3D PhysicsCastMotionResult3D PhysicsCollideShapeResult3D PhysicsGetRestInfoResult3D
""".split())
ANIMATION_TYPES = {'AnimationPlayer', 'AnimationLibrary', 'Animation'}
SKIN_NODES = {'Skeleton3D', 'BoneAttachment3D'}
SKIN_TYPES = SKIN_NODES | {'Skin', 'SkinReference'}
PARTICLE_NODES = {'CPUParticles3D', 'GPUParticles3D'}
PARTICLE_TYPES = PARTICLE_NODES | {'ParticleProcessMaterial'}
RAMP_TYPES = {'Curve', 'CurveTexture', 'CurveXYZTexture', 'Gradient', 'GradientTexture1D', 'GradientTexture2D'}
SKY_TYPES = {'Sky', 'ProceduralSkyMaterial', 'PanoramaSkyMaterial'}
NODES = PHYSICS_NODES | SKIN_NODES | PARTICLE_NODES | CSG_TYPES | set("""
AnimationPlayer
Marker3D
RemoteTransform2D RemoteTransform3D
VisibleOnScreenNotifier3D VisibleOnScreenEnabler3D
GridMap
NavigationRegion3D NavigationAgent3D NavigationLink3D
Path3D PathFollow3D
Timer HTTPRequest
Node Node3D WorldEnvironment Camera3D DirectionalLight3D MeshInstance3D MultiMeshInstance3D
OmniLight3D SpotLight3D
Sprite3D AnimatedSprite3D Label3D Trail3D CanvasLayer Node2D Marker2D Sprite2D AnimatedSprite2D Polygon2D Control Panel Button TextureButton
Label HBoxContainer VBoxContainer PanelContainer CenterContainer GridContainer TextureRect ColorRect
ProgressBar SubViewport SubViewportContainer MultiMeshInstance2D
""".split())
NODES.update(AUDIO_NODES)
NODES.update(('MultiplayerSynchronizer', 'MultiplayerSpawner', 'ResourcePreloader'))
TYPES = NODES | PHYSICS_TYPES | ANIMATION_TYPES | SKIN_TYPES | PARTICLE_TYPES | RAMP_TYPES | SKY_TYPES | set("""
HTTPClient WebSocketPeer ConfigFile ZIPReader ZIPPacker InputEventKey InputEventMouseButton InputEventJoypadMotion InputEventJoypadButton
WebSocketMultiplayerPeer OfflineMultiplayerPeer SceneMultiplayer WebRTCPeerConnection WebRTCMultiplayerPeer
InputEventAction InputEventMouseMotion InputEventScreenTouch InputEventScreenDrag InputEventShortcut Shortcut
InputEventGesture InputEventPanGesture InputEventMagnifyGesture InputEventMIDI
ArrayMesh PlaneMesh QuadMesh BoxMesh SphereMesh MultiMesh SurfaceTool Curve3D ShaderMaterial
CylinderMesh CapsuleMesh TorusMesh PrismMesh ORMMaterial3D
MeshLibrary
NavigationMesh NavigationPathQueryParameters3D NavigationPathQueryResult3D
StandardMaterial3D Shader Environment Resource RefCounted RandomNumberGenerator JSON BitMap Translation TranslationDomain
StyleBoxTexture StyleBoxFlat StyleBoxEmpty Theme FontFile AtlasTexture Texture2D ViewportTexture
ImageTexture SpriteFrames
""".split())
TYPES.update(AUDIO_RESOURCES)
TYPES.add('SceneReplicationConfig')
SINGLETONS = set("""
PhysicsServer3D
NavigationServer3D
AudioServer ClassDB Performance DisplayServer Engine Geometry2D Input InputMap OS ProjectSettings RenderingServer
ResourceLoader ResourceSaver ResourceUID Time TranslationServer WorkerThreadPool Marshalls
""".split())
TYPES.update(ASTAR_TYPES)


def inventory(project):
    return {'res://' + p.relative_to(project).as_posix(): p for p in source.files(project)}


def same_csg_directions(a, b, stride):
    # Octahedral packing can round a generated unit vector to an adjacent
    # direction. Tangent handedness and the original mesh must stay exact.
    if stride not in (3, 4) or len(a) % stride or len(a) != len(b):
        return False
    # One packed tangent axis shares its bits with the sign. The stock and
    # Recorder builds differ by up to 0.0001832 on a 24-sided torus. Cap the
    # direction error below 0.011 degrees, with a tighter bound for normals.
    limit = 1.85e-4 if stride == 4 else 1e-4
    for i in range(0, len(a), stride):
        if stride == 4 and (a[i+3] != b[i+3] or a[i+3] not in (-1, 1)):
            return False
        x, y = a[i:i+3], b[i:i+3]
        if not (abs(math.hypot(*x)-1) <= 1e-5 and abs(math.hypot(*y)-1) <= 1e-5):
            return False
        if math.dist(x, y) > limit:
            return False
    return True


def reconcile_generated_vertices(official, recorded):
    # The two Windows toolchains round trig functions differently at the
    # seams of procedural solids. Only compare generated vertex attributes
    # to float precision. Topology, original ArrayMesh data and authored
    # properties must still match exactly. Always export the editor's values.
    for key, mesh in official.get('catalog', {}).items():
        other = recorded.get('catalog', {}).get(key, {})
        generated = mesh.get('kind') in {'SphereMesh', 'TorusMesh', 'CapsuleMesh', 'CylinderMesh', 'PrismMesh'}
        csg = (mesh.get('kind') == 'ArrayMesh' and mesh.get('generated_csg') is True
               and other.get('generated_csg') is True)
        if not (generated or csg) or other.get('kind') != mesh['kind']:
            continue
        for a, b in zip(mesh.get('surfaces', []), other.get('surfaces', [])):
            for channel in ('0', '1', '2', '4', '5'):
                if channel in a and channel in b and len(a[channel]) == len(b[channel]):
                    if csg and channel in ('1', '2'):
                        if same_csg_directions(a[channel], b[channel], 3 if channel == '1' else 4):
                            b[channel] = a[channel]
                    elif all(math.isclose(x, y, abs_tol=1e-6, rel_tol=1e-6) for x, y in zip(a[channel], b[channel])):
                        b[channel] = a[channel]


def extract(project, trusted_plugins=False, import_settings=None):
    issues = source.upfront(project, trusted_plugins)
    if issues:
        return None, [], issues
    source.toolcheck()
    paths = inventory(project)
    from csg_bindings import invalid_path_intervals
    issues = invalid_path_intervals(paths)
    if issues:
        return None, [], issues
    # Directory enumeration and formatted load paths require a closed resource
    # index. Do not expose hidden files, arbitrary data files, or export settings.
    extra = sorted(k for k, p in paths.items() if p.suffix.lower() in RESOURCE_EXTENSIONS
                   and k != 'res://default_bus_layout.tres' and not k.startswith('res://addons/'))
    persistent = sorted(k[:k.rindex('.')] for k in paths if k.endswith(('.import', '.uid')))
    with source.temp_dir(prefix='gdmini-spatial-', project=project) as temp:
        wd = Path(temp)
        src = wd / 'project'
        source.stage(project, src, trusted_plugins)
        check(not (src / '__gdmini_spatial.gd').exists(), 'PATH_CONFLICT',
              'res://__gdmini_spatial.gd', 'reserved build file')
        log = source.import_assets(src, wd / 'import-profile', import_settings)
        shutil.copyfile(source.HERE / 'read.gd', src / '__gdmini.gd')
        shutil.copyfile(source.HERE / 'spatial_read.gd', src / '__gdmini_spatial.gd')
        codecs = []
        for name in ('translation.gd', 'audio.gd', 'spatial_navigation.gd', 'scene_replication.gd'):
            codec = src / '__gdmini_codecs' / name
            check(not codec.exists(), 'PATH_CONFLICT', codec.name, 'reserved build file')
            codec.parent.mkdir(exist_ok=True)
            shutil.copyfile(source.HERE / 'codecs' / name, codec)
            codecs.append('res://__gdmini_codecs/' + name)
        from project_values import SETTINGS, select_settings
        source.save(src / '.godot/gdmini-request.json',
                    dict(extra=extra, persistent=persistent, runtime_tools=trusted_plugins, physics3d=True, input_all=True,
                         public_settings={**SETTINGS, **NAVIGATION_SETTINGS},
                         codecs=codecs))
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
        records = [json.loads(line) for line in trace.read_text('utf8').splitlines() if line.strip()]
        capture_navigation_settings(scene)
        capture_navigation_settings(other)
        select_settings(scene, records)
        select_settings(other, records)
        reconcile_generated_vertices(scene, other)
        if scene != other:
            raise Unsupported('SCENE_MISMATCH', 'project.godot', 'official vs recorder',
                              (source._first_diff(scene, other) or 'different scene')[:950])
        check(stock.count(source.SAMPLER_DIAGNOSTIC) == recorded.count(source.SAMPLER_DIAGNOSTIC),
              'FRONTEND', 'shader_compiler.cpp:1346', 'unmatched sampler diagnostic')
        scene['importNotes'] = [line.strip() for line in log.splitlines() if 'ERROR:' in line]
        # A glTF import can materialize embedded images next to the model
        # only in the disposable staging directory. Carry them through the
        # existing media planner without writing into the source project.
        generated = scene['textures'].keys() - paths.keys()
        if generated:
            staged = inventory(src)
            for key in sorted(generated):
                if key in staged and staged[key].suffix.lower() in {'.png', '.webp', '.jpg', '.jpeg'}:
                    scene['textures'][key]['imported_image'] = base64.b64encode(staged[key].read_bytes()).decode()
        return scene, records, []


def shader_includes(code, path, paths, stack=()):
    """Expand only project-local includes, with the same base as the source file."""
    check(path not in stack and len(stack) < 48, 'SPATIAL_SHADER', path, 'include cycle or nesting limit')
    # Shader.code keeps the authored line endings, unlike Path.read_text on includes.
    code = code.replace('\r\n', '\n').replace('\r', '\n')
    def replace(match):
        name = match[1]
        relative = name[6:] if name.startswith('res://') else posixpath.join(posixpath.dirname(path[6:]), name)
        ref = 'res://' + posixpath.normpath(relative)
        check(ref in paths and ref.endswith('.gdshaderinc'), 'SPATIAL_SHADER', path, 'invalid include ' + name)
        return shader_includes(paths[ref].read_text('utf-8-sig'), ref, paths, (*stack, path)) + '\n'

    return re.sub(r'(?m)^[ \t]*#include\s+"([^"\n]+)"[ \t]*(?://[^\n]*)?$', replace, code)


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


def link_spatial(project, scene, records, seed=None, *, startup_data=False):
    paths = inventory(project)
    compiler = Compiler(scene, records)
    script = compiler.compile(startup_data=startup_data)
    natives = set(compiler.natives)
    if 'WebSocketMultiplayerPeer' in natives:
        natives.add('WebSocketPeer')
    if 'WebRTCMultiplayerPeer' in natives:
        natives.add('WebRTCPeerConnection')
    # The default API and its offline peer can be reached without a new()
    # instruction. Keep type checks and method-only projects in the same plan.
    tree_multiplayer = {'multiplayer', 'multiplayer_poll', 'get_multiplayer', 'set_multiplayer',
                        'set_multiplayer_authority', 'get_multiplayer_authority', 'is_multiplayer_authority',
                        'set_multiplayer_poll_enabled', 'is_multiplayer_poll_enabled'}
    if ('SceneMultiplayer' in natives or
            any(key.startswith(('MultiplayerAPI.', 'SceneMultiplayer.')) or key.rpartition('.')[2] in tree_multiplayer
                for key in compiler.bindings) or
            any(name in tree_multiplayer for _, name in compiler.value_calls) or
            any(e.get('name') in tree_multiplayer for row in records for e in row['events'])):
        natives.update(('SceneMultiplayer', 'OfflineMultiplayerPeer'))
    for kind in sorted(compiler.singletons - SINGLETONS):
        raise Unsupported('SPATIAL_SINGLETON', 'scripts', kind)
    scenes = {path: flatten(scene['scenes'], path) for path in sorted(scene['scenes'])}
    for spec in scenes.values():
        for node in spec['nodes']:
            check(node['type'] in NODES, 'SPATIAL_CLASS', node['source'], node['type'])
            if node['type'] == 'ResourcePreloader':
                from dependencies import validate_preloader
                for key, value in node['props']:
                    if key == 'resources':
                        validate_preloader(value, scene, node['source'])
            if node['type'] == 'MultiplayerSpawner':
                from rpc_bindings import validate_spawnables
                for key, value in node['props']:
                    if key == 'gdmini_spawnables':
                        validate_spawnables(value, scenes, node['source'])
            natives.add(node['type'])
    catalog = {}
    for path, item in scene.get('catalog', {}).items():
        check(item['kind'] in TYPES, 'SPATIAL_CLASS', path, item['kind'])
        natives.add(item['kind'])
        spec = catalog[path] = {k: v for k, v in item.items() if k not in ('dependencies', 'generated_csg') and v != []}
        if item['kind'] == 'Shader':
            spec['code'] = shader_includes(item['code'], path, paths)
        elif item['kind'] == 'AtlasTexture':
            # read.gd emits the shared sprite codec, not spatial property pairs.
            catalog[path] = dict(kind='AtlasTexture', props=[
                ['atlas', dict(path=item['atlas'])], ['region', dict(k='Rect2', v=item['region'])],
                ['margin', dict(k='Rect2', v=item['margin'])], ['filter_clip', item['filterClip']]])
        elif item['kind'] == 'SpriteFrames':
            # Preserve the editor's initial clip even though get_animation_names() sorts.
            clips = sorted(item['animations'], key=lambda clip: clip['name'] != item['initial'])
            catalog[path] = dict(kind='SpriteFrames', animations=[
                [clip['name'], clip['speed'], clip['loop'], clip['frames']] for clip in clips])
    for kind in sorted(natives - TYPES):
        where = next((k for k, s in scene['scripts'].items() if s['base'] == kind), 'scripts')
        raise Unsupported('SPATIAL_CLASS', where, kind)
    if 'WebRTCPeerConnection' in natives:
        natives.add('WebRTCDataChannel')
    from p6_script_resources import data_path,BINARY_DATA,resource_scope
    import base64
    files = {}
    declared = set()
    if 'resourceScope' in scene and ('ZIPReader' in natives or
            any(key.startswith('FileAccess.') for key in compiler.bindings)):
        declared.update(resource_scope(scene['resourceScope']).get('dataFiles', ()))
    for key in sorted(compiler.files | declared):
        data_path(key, key)
        if key not in paths:
            check(not (project / key[6:]).exists(), 'FILE_SCOPE', key, 'file is excluded from project export')
            check(key not in declared, 'FILE_MISSING', key, 'declared data file does not exist')
            continue
        check(paths[key].resolve() == project.resolve() / key[6:], 'FILE_SCOPE', key, 'unexpected project path')
        data = paths[key].read_bytes()
        if key in compiler.binary_files or key.lower().endswith(BINARY_DATA):
            files[key] = dict(base64=base64.b64encode(data).decode('ascii'), bytes=len(data))
        else:
            try:
                text = data.decode('utf-8-sig')
            except UnicodeDecodeError as err:
                raise Unsupported('FILE_ENCODING', key, 'expected UTF-8 text') from err
            check('\0' not in text, 'FILE_ENCODING', key, 'binary data requires a .bin file or get_file_as_bytes')
            files[key] = dict(text=text, bytes=len(data))
        if key in declared:
            files[key]['declared'] = True
    # A file_exists probe publishes no content.
    natives.update(k.partition('.')[0] for k in compiler.bindings if k.startswith(('FileAccess.', 'DirAccess.')))
    config = project_settings(project, scene)
    if scene.get('publicSettings'):
        config['public_settings'] = scene['publicSettings']
    from translation_catalog import link_catalog
    link_catalog(config)
    if natives & ANIMATION_TYPES:
        config['animation3d'] = True
    if natives.intersection({'Sprite3D', 'AnimatedSprite3D', 'AnimatedSprite2D', 'SpriteFrames'}):
        config['sprites3d'] = True
    if natives & PARTICLE_TYPES:
        config['particles3d'] = True
    if natives.intersection({'GridMap', 'MeshLibrary'}):
        config['grid3d'] = True
    navigation_only_world = navigation_plan(config, scene, scenes, compiler, natives)
    if natives.intersection({'Curve3D', 'Path3D', 'PathFollow3D'}) or 'PathFollow3D.correct_posture' in compiler.bindings:
        config['path3d'] = True
    csg_plan(config, scenes, compiler, natives, catalog)
    if natives & RAMP_TYPES:
        config['ramps3d'] = True
    sky_props = {'sky', 'sky_rotation', 'sky_custom_fov', 'ambient_light_sky_contribution',
                 'reflection_source'}
    if (natives & SKY_TYPES or
            any(k.rpartition('.')[2][4:] in sky_props for k in compiler.bindings if k.startswith('Environment.')) or
            any(k in sky_props or k == 'reflected_light_source' for spec in catalog.values()
                if spec['kind'] == 'Environment' for k, _ in spec.get('props', []))):
        config['sky3d'] = True
    skin_methods = {'get_skin', 'set_skin', 'get_skin_reference', 'get_skeleton_path', 'set_skeleton_path',
                    'bake_mesh_from_current_skeleton_pose'}
    if (natives & SKIN_TYPES or any(k.rpartition('.')[2] in skin_methods for k in compiler.bindings) or
            any(e.get('function_name') in skin_methods for _, _, events in compiler.rows for e in events)):
        config['skin3d'] = True
        natives.update(('Skin', 'SkinReference', 'ArrayMesh'))
    if (any(any(key == 'gdmini_shapes' for key, _ in item.get('props', [])) for item in catalog.values()) or
            any('blend_shape' in key for key in compiler.bindings) or
            any('blend_shape' in str(e.get('function_name', '')) or
                'blend_shape' in str(e.get('constant', {}).get('v', ''))
                for _, _, events in compiler.rows for e in events)):
        config['morph3d'] = True
    # Native construction may occur solely in script. Also retain direct
    # queries where a class is referenced only through its static factory.
    uses_physics = (natives & PHYSICS_TYPES or 'PhysicsServer3D' in compiler.singletons or
                    any(k.partition('.')[0] in PHYSICS_TYPES or
                        not navigation_only_world and k.endswith(('.get_world_3d', '.find_world_3d'))
                        for k in compiler.bindings) or
                    not navigation_only_world and any(e.get('function_name') in ('get_world_3d', 'find_world_3d') or
                        e.get('constant', {}).get('v') in ('get_world_3d', 'find_world_3d')
                        for _, _, events in compiler.rows for e in events))
    if uses_physics:
        natives.update(('PhysicsDirectSpaceState3D', 'World3D', 'KinematicCollision3D',
                        'PhysicsRayQueryParameters3D'))
    else:
        config.pop('physics3d', None)
    if seed is not None:
        check(type(seed) is int and abs(seed) < 2**53, 'SEED', '--seed', str(seed))
        config['seed'] = seed
    from registry import manifests
    from rpc_bindings import spatial_features as rpc_features
    manifest = manifests()
    extensions = sorted(compiler.tween_features) + rpc_features(compiler, natives, manifest)
    ir = dict(project=config, scenes=scenes, autoloads=scene['autoloads'], aliases=scene['aliases'],
              textures={k: dict(v) for k, v in scene['textures'].items()}, catalog=catalog,
              dataFiles=files, lineage=native_lineage(natives))
    if (config.get('translations') or 'TranslationServer' in compiler.singletons or
            any(key.rpartition('.')[2] in ('tr','tr_n','atr','can_translate_messages','set_message_translation',
                'can_auto_translate','get_auto_translate_mode','set_auto_translate_mode') for key in compiler.bindings) or
            any(k=='auto_translate_mode' for s in scenes.values() for n in s['nodes'] for k,_ in n['props'])):
        ir['translation'] = True
    from member_info import spatial as spatial_members
    spatial_members(ir, compiler, scene, records, extensions)
    for feature in ('canvas_access', 'canvas_mask', 'directory_options'):
        names = {key.partition('.')[2] for key in manifest[feature]['members']}
        if (any(key in compiler.bindings for key in manifest[feature]['members'])
                or any(name in names for _,name in compiler.value_calls)
                or any(e.get('name') in names for row in records for e in row['events'])
                or any(k in names for s in scenes.values() for n in s['nodes'] for k,_ in n['props'])):
            extensions.append(feature)
    if 'Translation' in natives:
        extensions.append('local_messages')
    used_calls = {name for _, name in compiler.value_calls}
    for feature in ('locale_names','locale_numbers'):
        if any(k in compiler.bindings or k.partition('.')[2] in used_calls for k in manifest[feature]['members']):
            extensions.append(feature)
    domain_api = manifest['translation_domains']['members']
    if ('TranslationDomain' in natives or config.get('pseudolocalization',{}).get('use_pseudolocalization')
            or any(key in domain_api or key.startswith('TranslationDomain.') for key in compiler.bindings)
            or any(key.partition('.')[2] in used_calls for key in domain_api)
            or any(e.get('name')=='pseudolocalization_enabled' for row in records for e in row['events'])):
        extensions.extend(['translation_domains','runtime_translations','local_messages','translation'])
        ir['translation'] = True
        ir['lineage']['TranslationDomain'] = ['RefCounted','Object']
    else:
        config.pop('pseudolocalization',None)
    if (set(manifest['runtime_translations']['members']) & compiler.bindings or
            any('TranslationServer.' + name in manifest['runtime_translations']['members']
                for owner, name in compiler.value_calls if owner == 'TranslationServer')):
        extensions.append('runtime_translations')
    extensions.extend(audio_features(scene, scenes, config, natives, compiler))
    from saved_resources import link_slots
    slots = link_slots(scene, records)
    if slots:
        ir['saveSlots'] = list(slots.values())
        extensions.extend(['resource_saver','user_storage','file_access','variant_text','resource_info'])
    if compiler.projection:
        extensions.append('projection')
    if 'FileAccess.open_compressed' in compiler.bindings:
        extensions.append('compressed_file')
    if compiler.bindings & {'FileAccess.create_temp', 'DirAccess.create_temp'}:
        extensions.append('temp_files')
    if '@GlobalScope.hash' in compiler.bindings:
        extensions.append('variant_hash')
    remote_nodes = natives & {'RemoteTransform2D', 'RemoteTransform3D'}
    if remote_nodes:
        extensions.append('canvas_notifications')
    interpolation = manifest['physics_interpolation']['members']
    if (config.get('physics_interpolation') or any(key in compiler.bindings or key.partition('.')[2] in used_calls
                                                  for key in interpolation)
            or any(k == 'physics_interpolation_mode' for s in scenes.values() for n in s['nodes'] for k, _ in n['props'])):
        extensions.append('physics_interpolation')
    key_input = (any(key in compiler.bindings or key.partition('.')[2] in used_calls
                     for feature in ('key_input', 'shortcut_context') for key in manifest[feature]['members'])
                 or any(e.get('function_name') in ('_shortcut_input', '_unhandled_key_input')
                        or e.get('name') == 'shortcut_context' for row in records for e in row['events']))
    if 'push_input' in used_calls or 'Viewport.push_input' in compiler.bindings:
        ir['windowInput'] = True
    midi_devices = bool(compiler.bindings.intersection(manifest['midi_devices']['members']))
    midi_input = (midi_devices or 'InputEventMIDI' in natives
                  or any(k.startswith('InputEventMIDI.') for k in compiler.bindings)
                  or any(e.get('type') == 'InputEventMIDI' for row in records for e in row['events']
                         if e.get('op') == 'write_type_test'))
    if midi_input:
        extensions.append('midi_input')
    if midi_devices:
        extensions.append('midi_devices')
    gesture_types = set(manifest['gesture_input']['types'])
    gesture_input = (bool(natives & gesture_types)
                     or any(k.partition('.')[0] in gesture_types for k in compiler.bindings)
                     or any(e.get('type') in gesture_types for row in records for e in row['events']
                            if e.get('op') == 'write_type_test'))
    if gesture_input:
        extensions.append('gesture_input')
    if natives & {'Shortcut','InputEventShortcut'} or any(k.startswith(('Shortcut.', 'InputEventShortcut.')) for k in compiler.bindings):
        key_input = True
        extensions.extend(['shortcut','resource_changed'])
        ir['inputText'] = True
    if key_input:
        extensions.append('key_input')
    if ('PackedScene.get_state' in compiler.bindings or 'get_state' in used_calls or
            any(key.startswith('SceneState.') for key in compiler.bindings)):
        from scene_state import states
        ir['sceneStates'] = states(scene, 'SceneState.get_node_property_value' in compiler.bindings or
                                   'get_node_property_value' in used_calls)
        ir['lineage']['SceneState'] = ['RefCounted', 'Object']
        extensions.append('scene_state')
    if 'Performance' in compiler.singletons:
        from performance import validate as validate_monitors
        validate_monitors(records)
        extensions.extend(['performance','engine_state','script_time'])
    if 'ClassDB' in compiler.singletons:
        from registry import Registry
        from class_database import catalog as class_info
        ir['classDB'] = class_info(Registry(), records, (TYPES, SINGLETONS, compiler.bindings))
        extensions.append('class_database')
    if ('ResourceUID' in compiler.singletons or 'get_resource_uid' in used_calls
            or any(k.startswith('ResourceUID.') or k=='ResourceLoader.get_resource_uid' for k in compiler.bindings)):
        extensions.append('resource_uid')
        if scene.get('resourceUIDs'):
            ir['resourceUIDs'] = scene['resourceUIDs']
    if any(key.split('.')[1] in used_calls or key in compiler.bindings for key in manifest['resource_index']['members']):
        ir['resourceIndex'] = scene.get('resourceIndex', {})
        extensions.append('resource_index')
    if (any(key.split('.')[1] in used_calls or key in compiler.bindings for key in manifest['resource_info']['members'])
            or any(e.get('name') == 'resource_name' for row in records for e in row['events'])):
        extensions.append('resource_info')
    if any(key in compiler.bindings or key.partition('.')[2] in used_calls for key in manifest['indexed_property']['members']):
        extensions.extend(['indexed_property','group_actions','resource_info'])
    if 'duplicate_deep' in used_calls or 'duplicate' in used_calls:
        extensions.append('deep_copy')
    if 'replace_by' in used_calls or 'replacing_by' in used_calls:
        extensions.extend(['node_replace','signal_info'])
    if any(key.split('.')[1] in used_calls for key in manifest['group_actions']['members']):
        extensions.append('group_actions')
    if (remote_nodes or any(key.split('.')[1] in used_calls for key in manifest['notifications']['members'])
            or any('_notification' in row.get('methods', {}) for row in compiler.metadata)):
        extensions.append('notifications')
    for feature in ('compression', 'vector_math', 'box_math', 'quaternion_cubic', 'color_math', 'color_ok_hsl',
                    'color_rgbe9995', 'signal_info', 'callable_info'):
        methods = manifest[feature]['builtins']
        names = {key.partition('.')[2] for key in methods}
        if feature == 'signal_info':
            names.update(k.partition('.')[2] for k in manifest[feature]['members'])
        if (any(name in names if owner == 'Variant' or feature == 'signal_info' else owner + '.' + name in methods
                for owner, name in compiler.value_calls) or compiler.bindings.intersection(methods)):
            extensions.append(feature)
    if any('@GlobalScope.' + name in compiler.bindings for name in ('type_convert', 'is_same')):
        extensions.append('value_conversion')
    if any('@GlobalScope.' + name in compiler.bindings for name in
           ('str', 'printt', 'printraw', 'prints', 'print_rich', 'type_convert')):
        extensions.append('value_text')
    if extensions:
        ir['extensions'] = extensions
    extra_math = manifest['math_extended']['utilities']
    if any('@GlobalScope.' + k in compiler.bindings for k in extra_math):
        ir['extendedMath'] = True
    if 'TLSOptions.client' in compiler.bindings:
        ir['tlsOptions'] = True
    if compiler.variant_binary or compiler.bindings & {'@GlobalScope.var_to_bytes', '@GlobalScope.bytes_to_var'}:
        ir['variantBinary'] = True
    if compiler.bindings & {'@GlobalScope.var_to_str', '@GlobalScope.str_to_var'}:
        ir['variantText'] = True
    input_events = {kind for kind in natives if kind.startswith('InputEvent')}
    from input_bindings import spatial_input_usage, sensor_usage
    spatial_input_usage(compiler, ir)
    if sensor_usage(project, compiler.bindings, ir):
        ir.setdefault('extensions', []).append('input_sensors')
    if (key_input or gesture_input or midi_input or compiler.singletons & {'Input', 'InputMap'} or input_events or
            any(k.startswith('InputEvent') for k in compiler.bindings) or
            any(e.get('function_name') in ('_input', '_unhandled_input')
                for _, _, events in compiler.rows for e in events)):
        from input_bindings import action_table, GAMEPAD_CALLS
        used = {e['constant']['v'] for _, _, events in compiler.rows for e in events
                if e.get('constant', {}).get('t') in ('String', 'StringName') and
                isinstance(e['constant'].get('v'), str)}
        used.update(name for name in scene['actions'] if not name.startswith('ui_'))
        if 'InputMap.get_actions' in compiler.bindings:
            used.update(scene['actions'])
        ir['actions'] = action_table(scene, used)
        if any('Input.' + m in compiler.bindings for m in GAMEPAD_CALLS) or 'InputMap.action_add_event' in compiler.bindings:
            ir['gamepads'] = True
    if any(key.startswith('JSON.') for key in compiler.bindings):
        ir['json'] = True
    if compiler.bindings.intersection(('JSON.from_native','JSON.to_native')):
        ir['jsonNative'] = True
    if compiler.singletons:
        ir['singletons'] = sorted(compiler.singletons)
    if ('Engine.get_version_info' in compiler.bindings or
            ('Engine', 'get_version_info') in compiler.value_calls):
        from registry import Registry
        config['engine_version'] = sorted(Registry().engine_version.items())
    if compiler.file_probes:
        ir['fileProbes'] = sorted(compiler.file_probes.intersection(paths))
    if startup_data:
        # Keep pooled literals in the IR while subsetting fonts.
        ir['scriptLiterals'] = [json.loads(value) for value in compiler.values]
    return ir, script, compiler


def build(src, work, target, raw, events, seed, rules, compact, platform_cfg, only_check, info, bundle):
    import tempfile
    from dependencies import spatial_dependencies
    from spatial_media import deliver
    from spatial_startup import split_startup
    prepared, audio_files = prepare_audio(src, raw)
    ir, script, compiler = link_spatial(src, prepared, events, seed, startup_data=rules.get('startup_data', False))
    graph = spatial_dependencies({**raw, 'project': ir['project']}, events)
    source.save(work / 'report/dependencies.json', graph)
    files, packages = deliver(ir, script, graph, inventory(src), target, rules, compact, audio_files)
    inline = split_startup(ir, files, packages)
    if 'startupIndex' in inline:
        ir['startupIndex'] = inline['startupIndex']
    info.update(dependencies=packages['dependencies'], logical_digest=packages['logical_digest'])
    config = dict(platform_cfg or {})
    if not config.get('title'):
        config['title'] = ir['project'].get('name') or 'GDMini 3D'
    if seed is not None:
        info['seed'] = seed
    info.update(nodes=sum(len(s['nodes']) for s in ir['scenes'].values()), bindings=sorted(compiler.bindings),
                functions=len(compiler.rows), features=['spatial', 'scripts', 'shaders', 'touch'],
                spatial=dict(textures=len(ir['textures']), classes=len(compiler.metadata),
                             shaders=sum(s['kind'] == 'Shader' for s in ir['catalog'].values()),
                             meshes=sum('surfaces' in s for s in ir['catalog'].values()),
                             compact=packages['media']['compact'], startup=packages.get('startup', ir['startup'])))
    info['features'].extend(f for f in ir.get('extensions', ()) if f.startswith('audio') or
                            f in ('compressed_audio', 'interactive_music'))
    info['features'].extend(f for f in ir.get('extensions', ()) if f in ('scene_rpc','callable_rpc','scene_replication','scene_spawn'))
    if 'ResourcePreloader' in ir['lineage']:
        info['features'].append('resource_preloader')
    if 'input_sensors' in ir.get('extensions', ()):
        info['features'].append('input_sensors')
    for feature in ('gesture_input', 'midi_input', 'midi_devices'):
        if feature in ir.get('extensions', ()):
            info['features'].append(feature)
    info['features'].extend(f for f in ir.get('extensions', ()) if f in ('directory_options','temp_files','local_messages','runtime_translations'))
    for name in ('RemoteTransform2D', 'RemoteTransform3D'):
        if name in ir['lineage']:
            info['features'].append('remote_transform_' + name[-2:].lower())
    if 'VisibleOnScreenNotifier3D' in ir['lineage'] or 'VisibleOnScreenEnabler3D' in ir['lineage']:
        info['features'].append('screen_notifier_3d')
    if 'VisibleOnScreenEnabler3D' in ir['lineage']:
        info['features'].append('screen_enabler_3d')
    if ASTAR_TYPES.intersection(ir['lineage']):
        info['features'].append('pathfinding3d')
    if 'physics3d' in ir['project']:
        info['features'].append('physics3d')
        info['physics'] = 'spatial'
    if ir['project'].get('animation3d'):
        info['features'].append('animation3d')
    if ir['project'].get('sprites3d'):
        info['features'].append('sprites3d')
    if ir['project'].get('skin3d'):
        info['features'].append('skin3d')
    if ir['project'].get('morph3d'):
        info['features'].append('morph3d')
    if ir['project'].get('particles3d'):
        info['features'].append('particles3d')
    if ir['project'].get('grid3d'):
        info['features'].append('grid3d')
    if 'navigation3d' in ir['project'] or 'NavigationMesh' in ir['lineage']:
        info['features'].append('navigation3d')
    if 'NavigationAgent3D' in ir['lineage']:
        info['features'].append('navigation_agent3d')
    if 'NavigationLink3D' in ir['lineage']:
        info['features'].append('navigation_link3d')
    if ir['project'].get('navigation_avoidance3d'):
        info['features'].append('navigation_avoidance3d')
    if ir['project'].get('path3d'):
        info['features'].append('path3d')
    if ir['project'].get('csg3d'):
        info['features'].append('csg3d')
    for key in ('csg_runtime', 'csg_collision'):
        if ir['project'].get(key):
            info['features'].append(key)
    if ir['project'].get('ramps3d'):
        info['features'].append('ramps3d')
    if ir['project'].get('sky3d'):
        info['features'].append('sky3d')
    if ir.get('hdrTextures'):
        info['features'].append('hdr_textures')
    if ir.get('translation'):
        info['features'].append('translation')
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
        (stage / 'report/generated.mjs').write_text(script + '\nexport const data=' + js(inline) + '\n',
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
