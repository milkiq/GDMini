"""Navigation meshes are ordinary shared resources, independent of script names."""
import math
from source import check


def prepare(raw, events):
    # A project using only saved navigation data should not ship another mesh,
    # a static source snapshot or a bake-only limitation.
    requested = any((e.get('method') or {}).get('name') == 'bake_navigation_polygon'
                    if isinstance(e.get('method'), dict) else e.get('method') == 'bake_navigation_polygon'
                    for row in events for e in row['events'])
    for path, spec in raw.get('catalog', {}).items():
        if spec.get('kind') != 'NavigationPolygon':
            continue
        if requested:
            check('bakeError' not in spec, 'NAVIGATION_BAKE', path, spec.get('bakeError', ''))
        else:
            spec.pop('bakeError', None)
            spec.pop('bake', None)


def number(x):
    return type(x) in (int, float) and math.isfinite(x)


def points(v):
    return type(v) is list and all(type(x) is list and len(x) == 2 and all(map(number, x)) for x in v)


def validate_mesh(path, mesh, raster, raw, phase):
    check(type(mesh) is dict and points(mesh.get('vertices')) and type(mesh.get('faces')) is list,
          'NAVIGATION_MESH', path, 'invalid vertices or faces')
    vertices = mesh['vertices']
    edges = {}
    buckets = {}
    for i, face in enumerate(mesh['faces']):
        check(type(face) is list and len(face) >= 3 and
              all(type(k) is int and 0 <= k < len(vertices) for k in face) and len(set(face)) == len(face),
              'NAVIGATION_FACE', path, str(i))
        turns = set()
        for j, end in enumerate(face):
            start = face[j-1]
            a, b = vertices[start], vertices[end]
            check(a != b, 'NAVIGATION_EDGE', path, 'zero length edge')
            edge = tuple(sorted((tuple(a), tuple(b))))
            edges[edge] = edges.get(edge, 0) + 1
            check(edges[edge] <= 2, 'NAVIGATION_EDGE', path, 'non-manifold navigation edge')
            bucket = tuple(sorted(tuple(math.floor(x/raster) for x in p) for p in edge))
            buckets[bucket] = buckets.get(bucket, 0) + 1
            for k in face:
                c = vertices[k]
                side = (b[0]-a[0])*(c[1]-a[1]) - (b[1]-a[1])*(c[0]-a[0])
                if side:
                    turns.add(side > 0)
        check(len(turns) == 1, 'NAVIGATION_CONVEX', path, 'expected a nondegenerate convex face')
    dropped = sum(n-2 for n in buckets.values() if n>2)
    if dropped:
        raw.setdefault('warnings',[]).append(dict(
            code='NAVIGATION_RASTER_MERGE',where=path,feature=phase,
            detail=f'{dropped} extra edge(s) in local raster bins, preserving the first two connections in face order'))


def validate(path, spec, raw, reg):
    check(spec.get('dependencies') == [], 'NAVIGATION_DEPENDENCIES', path, 'NavigationPolygon')
    check(number(spec.get('raster')) and spec['raster'] > 0, 'NAVIGATION_RASTER', path, 'cell size')
    check(number(spec.get('margin')) and spec['margin'] >= 0 and type(spec.get('connect')) is bool,
          'NAVIGATION_MARGIN', path, 'invalid edge connection settings')
    for key in ('cell', 'scale', 'polygonCell', 'radius', 'border'):
        if key in spec:
            check(number(spec[key]) and spec[key] >= 0, 'NAVIGATION_MESH', path, key)
    validate_mesh(path, spec.get('mesh'), spec['raster'], raw, 'saved navigation mesh')
    check(type(spec.get('outlines')) is list and all(points(p) and len(p) >= 3 for p in spec['outlines']),
          'NAVIGATION_OUTLINE', path, 'invalid outline')
    if 'bake' in spec:
        recipe = spec['bake']
        check(type(recipe) is dict and type(recipe.get('sources')) is list and
              type(recipe.get('mask')) is int and 0 <= recipe['mask'] <= 0xffffffff and
              recipe.get('geometry') in (0, 1, 2), 'NAVIGATION_BAKE', path, 'invalid source snapshot')
        for data in recipe['sources']:
            check(type(data) is list and len(data) == 3 and data[0] in ('mesh','polygon','box','circle','capsule')
                  and type(data[2]) is list and len(data[2]) == 6 and all(map(number, data[2])),
                  'NAVIGATION_BAKE', path, 'invalid static source')
            kind, value, _ = data
            valid = (number(value) and value > 0 if kind == 'circle' else
                     points([value]) and 0 < 2*value[0] <= value[1] if kind == 'capsule' else
                     points([value]) and min(value) > 0 if kind == 'box' else points(value) and len(value) >= 3)
            check(valid, 'NAVIGATION_BAKE', path, 'invalid obstacle')
        validate_mesh(path, recipe.get('mesh'), spec['raster'], raw, 'baked navigation mesh')


def validate_node(node, raw):
    props, where = dict(node['props']), node['source']
    check(type(props.get('avoidance_enabled',False)) is bool, 'NAVIGATION_AVOIDANCE', where, 'avoidance_enabled')
    for field in ('avoidance_layers','avoidance_mask'):
        value=props.get(field,1)
        check(type(value) is int and 0 <= value <= 0xffffffff,'NAVIGATION_AVOIDANCE',where,field)
    for field in ('radius','max_speed','max_neighbors','neighbor_distance','time_horizon_agents','time_horizon_obstacles'):
        value=props.get(field,0)
        check(number(value) and value >= 0,'NAVIGATION_AVOIDANCE',where,field)
    priority=props.get('avoidance_priority',1)
    check(number(priority) and 0 <= priority <= 1,'NAVIGATION_AVOIDANCE',where,'avoidance_priority')
    if node['type'] == 'NavigationLink2D':
        for key in ('enabled', 'bidirectional'):
            check(type(props.get(key, True)) is bool, 'NAVIGATION_LINK', where, key)
    key = props.get('navigation_polygon')
    if key is not None:
        check(isinstance(key, dict) and key.get('k') == 'NavigationPolygon' and
              raw.get('catalog', {}).get(key.get('path'), {}).get('kind') == 'NavigationPolygon',
              'NAVIGATION_RESOURCE', where, 'navigation_polygon')
    layers = props.get('navigation_layers', 1)
    check(type(layers) is int and 0 <= layers <= 0xffffffff, 'NAVIGATION_LAYERS', where, str(layers))
    for field, default in (('enter_cost', 0), ('travel_cost', 1)):
        value=props.get(field, default)
        check(number(value) and value >= 0, 'NAVIGATION_COST', where, field)


def factory(path, spec, imp, q):
    data = {k: spec[k] for k in ('mesh', 'raster', 'outlines', 'bake', 'margin', 'connect',
                                'cell', 'scale', 'polygonCell', 'radius', 'border') if k in spec}
    # Only constructors already linked into this game participate in matching
    # static sources. A nav-only game never imports the physics or tile engine.
    return 'new ' + imp('NavigationPolygon') + '(' + q(data) + ',' + q(path) + ',native)'
