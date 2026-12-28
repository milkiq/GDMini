"""Select CSG editing and collision independently from the native baked meshes."""
import math
import re


def invalid_path_intervals(files):
    """Catch authored zero/negative CSG steps before editor import can tessellate them.

    The editor can request a scene preview before the spatial reader runs. Only
    inspect literal values in explicit polygon sections. Quoted multiline data
    and comments must not introduce fake nodes. The reader also checks packed
    and inherited data against Godot's resolved property values.
    """
    issues = []
    token = re.compile(r'(?m)^[ \t]*(\[[^\r\n]+\])|^[ \t]*(mode|path_interval)[ \t]*=[ \t]*([^;\r\n]+)|'
                       r';[^\n]*|"[^"\\]*(?:\\.[^"\\]*)*"')
    for path, file in files.items():
        if file.suffix.lower() != '.tscn' or path.startswith('res://addons/'):
            continue
        raw = file.read_bytes()
        if b'CSGPolygon3D' not in raw or b'path_interval' not in raw:
            continue
        text = raw.decode('utf-8-sig', 'replace')
        fields = None
        for match in token.finditer(text + '\n[end]\n'):
            header, key, value = match.groups()
            if header:
                if fields and fields.get('mode') == 2:
                    step = fields.get('path_interval', 1)
                    if not math.isfinite(step) or step <= 0:
                        issues.append(dict(code='SCENE_FEATURE', where=path+'#'+name,
                                           feature='CSG path_interval must be positive and finite',
                                           detail='Invalid path step before editor import'))
                fields = None
                if header.startswith('[node ') and re.search(r'\stype\s*=\s*"CSGPolygon3D"', header):
                    label = re.search(r'\sname\s*=\s*"([^"]*)"', header)
                    name = label[1] if label else 'CSGPolygon3D'
                    fields = {}
            elif key and fields is not None:
                try:
                    fields[key] = float(value.strip())
                except ValueError:
                    pass  # Let Godot diagnose non-literal or malformed values.
    return issues


CSG_TYPES = {'CSGCombiner3D', 'CSGBox3D', 'CSGCylinder3D', 'CSGSphere3D',
             'CSGMesh3D', 'CSGTorus3D', 'CSGPolygon3D'}
FIELDS = set("""
operation autosmooth smoothing_angle snap calculate_tangents flip_faces size material mesh radius height sides
cone smooth_faces radial_segments rings inner_radius outer_radius ring_sides polygon mode depth spin_degrees
spin_sides path_node path_interval_type path_interval path_simplify_angle path_rotation
path_rotation_accurate path_local path_continuous_u path_u_distance path_joined
""".split())
POSE = set("""
transform position basis scale rotation rotation_degrees quaternion visible global_position global_basis
global_transform global_rotation
""".split())
MOVES = set("""
hide show translate rotate rotate_x rotate_y rotate_z rotate_object_local look_at look_at_from_position
""".split())
TREE = {'add_child', 'add_sibling', 'remove_child', 'move_child', 'reparent', 'free', 'queue_free', 'replace_by'}
LATE = {'set', 'set_deferred', 'set_indexed', 'call', 'callv', 'call_deferred', 'tween_property'}


def csg_plan(config, scenes, compiler, natives, catalog):
    if not natives.intersection(CSG_TYPES):
        return
    config['csg3d'] = True
    natives.add('ArrayMesh')
    shapes = [n for s in scenes.values() for n in s['nodes'] if n['type'] in CSG_TYPES]
    operands = {n['name'] for n in shapes if dict(n.get('props', ())).get('gdmini_csg') is False}
    roots = {n['name'] for n in shapes} - operands
    # CSG native constants cover both direct construction and aliases. The
    # scene reader's own native calls are excluded from compiler.rows.
    edit = bool(compiler.natives.intersection(CSG_TYPES) or 'Animation' in natives)
    collision = any(dict(n.get('props', ())).get('use_collision') for n in shapes)
    for item in catalog.values():
        if item['kind'] == 'Animation':
            tracks = dict(item.get('props', ())).get('gdmini_tracks', {}).get('v', ())
            if any(track['v'][1].endswith(':use_collision') for track in tracks):
                collision = True
    sources = 'CSGMesh3D' in natives or 'CSGPolygon3D' in natives and 'Curve3D' in natives
    for _, _, events in compiler.rows:
        pool, fixed_roots = {}, set()
        for e in events:
            op = e['op']
            if op in ('add_or_get_constant', 'add_local_constant'):
                pool[e['out']] = e['constant'].get('v')
                if pool[e['out']] in ('set_use_collision', 'bake_collision_shape'):
                    collision = True
                continue
            target = e.get('target') or {}
            slot = (target.get('m'), target.get('i'))
            base = e.get('base', {})
            args = e.get('arguments', [])
            method = e.get('method')
            name = method['name'] if isinstance(method, dict) else method or e.get('function_name', '')
            if op in ('write_get_member', 'write_get_named') and (
                    e['name'].startswith('set_') or e['name'] == 'bake_collision_shape'):
                name = e['name']
            key = e.get('name', '') if op in ('write_set_member', 'write_set_named') else (
                name[4:] if name.startswith('set_') else '')
            key_source = args[1] if name == 'tween_property' and len(args)>1 else (
                args[0] if args else e.get('index', {}))
            literal = pool.get(key_source['i']) if isinstance(key_source, dict) and key_source.get('m') == 'const' else None
            if op == 'write_set' or name in LATE:
                if isinstance(literal, str):
                    key = literal.split(':')[0].removeprefix('set_')
                else:
                    receiver = target if op == 'write_set' else base
                    if (name == 'tween_property' or receiver.get('t') in ('Node', 'Node3D', 'Object', 'Variant')
                            or receiver.get('t', '').startswith('CSG')):
                        edit = collision = True
            if key in ('use_collision', 'bake_collision_shape') or name == 'bake_collision_shape':
                collision = True
            if key in FIELDS or name in TREE or key in TREE:
                edit = True
            if sources and (name.startswith(('set_point_', 'surface_set_', 'add_surface_'))
                            or name in ('add_point', 'remove_point', 'clear_points', 'clear_surfaces', 'request_update', 'surface_remove')
                            or key in ('curve', 'bake_interval', 'closed', 'up_vector_enabled', 'center_offset',
                                       'subdivide_width', 'subdivide_height', 'subdivide_depth', 'top_radius',
                                       'bottom_radius', 'cap_top', 'cap_bottom', 'ring_segments', 'left_to_right')):
                edit = True
            # Moving an entire group needs no geometry code. A direct $Root
            # lookup is unambiguous when that name never denotes an operand.
            if (operands or sources) and (key in POSE or name in MOVES or key in MOVES):
                receiver = target if op.startswith('write_set') else base
                if (receiver.get('m'), receiver.get('i')) not in fixed_roots:
                    edit = True
            if target and not op.startswith('write_set'):
                fixed_roots.discard(slot)
                if name == 'get_node' and isinstance(literal, str) and literal.rsplit('/', 1)[-1].lstrip('%') in roots:
                    fixed_roots.add(slot)
    if edit:
        config['csg_runtime'] = True
    if collision:
        config['csg_collision'] = True
        natives.add('ConcavePolygonShape3D')
