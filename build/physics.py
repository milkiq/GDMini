"""Collision resource codec and movement profile validation for the 2D runtime."""
import math
from source import check

KINDS = ('CircleShape2D', 'CapsuleShape2D', 'SegmentShape2D')
BODIES = ('StaticBody2D', 'CharacterBody2D')


def _number(v):
    return type(v) in (int, float) and math.isfinite(v)


def _contour(data, loc, raw):
    check(isinstance(data, dict) and data.get('k') == 'Data' and isinstance(data.get('v'), dict),
          'POLYGON_DATA', loc, 'expected exported collision geometry')
    points, pieces = (data['v'].get(field) for field in ('points', 'pieces'))
    check(type(points) is list and len(points) >= 3 and
          all(type(p) is list and len(p) == 2 and all(map(_number, p)) for p in points)
          and len({tuple(p) for p in points}) == len(points),
          'POLYGON_POINTS', loc, 'expected distinct finite positions')
    check(type(pieces) is list and pieces, 'POLYGON_PIECES', loc, 'missing convex decomposition')

    def side(a, b, c):
        return (b[0]-a[0])*(c[1]-a[1]) - (b[1]-a[1])*(c[0]-a[0])

    # Never substitute a geometric hull for Godot's actual primitives.
    # Non-adjacent crossings need independent native primitive evidence.
    crossings = []
    edges = list(zip(points, points[1:] + points[:1]))
    for i, (a, b) in enumerate(edges):
        for j in range(i+2, len(points) - (i == 0)):
            c, d = edges[j]
            if any(max(a[k], b[k]) < min(c[k], d[k]) or max(c[k], d[k]) < min(a[k], b[k]) for k in (0, 1)):
                continue
            if side(a,b,c)*side(a,b,d) <= 0 and side(c,d,a)*side(c,d,b) <= 0:
                crossings.append((i,j))
    boundary = {}
    for face in pieces:
        check(type(face) is list and len(face) >= 3 and
              all(type(i) is int and 0 <= i < len(points) for i in face) and len(set(face)) == len(face),
              'POLYGON_PIECES', loc, 'invalid convex indices')
        area = 0
        for j, end in enumerate(face):
            start = face[j-1]
            a, b = points[start], points[end]
            check(all(side(a,b,points[k]) >= 0 for k in face), 'POLYGON_PIECES', loc, 'nonconvex piece')
            area += a[0]*b[1]-a[1]*b[0]
            if (end,start) in boundary:
                del boundary[end,start]
            else:
                check((start,end) not in boundary, 'POLYGON_PIECES', loc, 'duplicate edge')
                boundary[start,end] = True
        check(area > 0, 'POLYGON_PIECES', loc, 'degenerate piece')
    exterior = {(i-1 if i else len(points)-1, i) for i in range(len(points))}
    check(set(boundary) in (exterior, {(b,a) for a,b in exterior}), 'POLYGON_PIECES', loc, 'partition boundary')
    if crossings:
        check(data.get('native') == pieces, 'POLYGON_CROSSING', loc, 'unverified non-simple contour')
        raw.setdefault('warnings', []).append(dict(code='POLYGON_CROSSING', where=loc, feature='CollisionPolygon2D',
            detail=f'intersecting edges {crossings}, preserving {len(pieces)} native convex shapes in server order'))


def validate(path, spec, raw, reg):
    kind = spec['kind']
    check(spec.get('dependencies') == [], 'SHAPE_DEPENDENCIES', path, kind)
    if kind == 'SegmentShape2D':
        a, b = spec.get('a'), spec.get('b')
        check(all(type(p) is list and len(p) == 2 and all(map(_number, p)) for p in (a,b)) and a != b,
              'SHAPE_SIZE', path, 'distinct segment endpoints required')
        return
    check(_number(spec.get('radius')) and spec['radius'] > 0, 'SHAPE_SIZE', path, 'positive radius required')
    if kind == 'CapsuleShape2D':
        check(_number(spec.get('height')) and spec['height'] >= spec['radius'] * 2,
              'SHAPE_SIZE', path, 'height must include both caps')


def factory(path, spec, imp, q):
    kind = spec['kind']
    if kind == 'SegmentShape2D':
        args = ['new ' + imp('Vector2') + '(' + ','.join(map(q, spec[k])) + ')' for k in ('a','b')]
    else:
        args = [q(spec['radius'])]
        if kind == 'CapsuleShape2D':
            args.append(q(spec['height']))
    return 'new ' + imp(kind) + '(' + ','.join(args+[q(path)]) + ')'


def validate_node(node, raw, parent, reg):
    kind, loc, props = node['type'], node['source'], dict(node['props'])
    if kind == 'CollisionPolygon2D':
        check(parent and parent['type'] in (*BODIES, 'Area2D'), 'SHAPE_OWNER', loc, kind,
              'direct Area2D, CharacterBody2D or StaticBody2D child required')
        check(type(props.get('build_mode', 0)) is int and props.get('build_mode', 0) == 0,
              'POLYGON_MODE', loc, 'only BUILD_SOLIDS is supported')
        check(not props.get('one_way_collision'), 'SHAPE_ONE_WAY', loc, 'one_way_collision')
        _contour(props.get('polygon'), loc, raw)
    elif kind == 'CollisionShape2D':
        check(parent and parent['type'] in (*BODIES, 'Area2D'), 'SHAPE_OWNER', loc, kind,
              'direct Area2D, CharacterBody2D or StaticBody2D child required')
        if parent['type'] in BODIES:
            reg.feature('physics', loc)
        check(not props.get('one_way_collision'), 'SHAPE_ONE_WAY', loc, 'one_way_collision')
        shape = props.get('shape')
        if isinstance(shape, dict) and shape.get('k') in ('CircleShape2D','CapsuleShape2D'):
            path = shape.get('path')
            check(raw.get('catalog', {}).get(path, {}).get('kind') == shape['k'],
                  'SHAPE_TYPE', loc, 'expected a round shape resource')
            for item in (node, parent):
                scale = dict(item['props']).get('scale')
                if isinstance(scale, dict) and scale.get('k') == 'Vector2':
                    x, y = map(abs, scale['v'])
                    check(x > 0 and abs(x - y) <= 1e-5 * x, 'SHAPE_SCALE', loc, 'uniform circle or capsule scale required')
    elif kind == 'TileMapLayer':
        tiles = props.get('tile_set')
        if isinstance(tiles, dict) and raw.get('catalog', {}).get(tiles.get('path'), {}).get('physics'):
            reg.feature('physics', loc)
            # Godot groups tile polygons in engine-owned physics quadrants.
            # Their indices are unrelated to the logical cell or draw order.
            check(not any(key.startswith('KinematicCollision2D.get_collider_shape_index@') for key in reg.uses),
                  'TILE_SHAPE_INDEX', loc, 'TileMapLayer physics quadrant shape indices are unsupported')
    elif kind == 'CharacterBody2D':
        for key in ('safe_margin', 'floor_max_angle', 'floor_snap_length', 'wall_min_slide_angle'):
            if key in props:
                check(_number(props[key]) and props[key] >= 0, 'MOTION_PARAMETER', loc, key)
        mode, limit = props.get('motion_mode', 0), props.get('max_slides', 4)
        check(type(mode) is int and mode in (0, 1), 'MOTION_PARAMETER', loc, 'motion_mode')
        check(type(limit) is int and 0 < limit <= 2147483647, 'MOTION_PARAMETER', loc, 'max_slides')
        if 'up_direction' in props:
            v = props['up_direction']
            check(isinstance(v, dict) and v.get('k') == 'Vector2' and
                  all(_number(n) for n in v['v']) and any(v['v']), 'MOTION_PARAMETER', loc, 'up_direction')
    if kind in BODIES:
        check(props.get('collision_priority', 1.0) == 1.0, 'COLLISION_PRIORITY', loc, 'collision_priority')
        if kind == 'StaticBody2D':
            velocity = props.get('constant_linear_velocity', {})
            check(not props.get('constant_angular_velocity') and not any(velocity.get('v', [])),
                  'MOVING_PLATFORM', loc, 'nonzero static surface velocity')
