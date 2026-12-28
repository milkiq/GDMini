"""Collision resource codec and movement profile validation for the 2D runtime."""
import math
from source import check

KINDS = ('CircleShape2D','CapsuleShape2D','SegmentShape2D','ConvexPolygonShape2D','ConcavePolygonShape2D',
         'WorldBoundaryShape2D','SeparationRayShape2D')
BODIES = ('StaticBody2D', 'AnimatableBody2D', 'CharacterBody2D', 'RigidBody2D')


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
    if kind == 'PhysicsMaterial':
        check(all(_number(spec.get(k)) and 0 <= spec[k] <= 1 for k in ('friction', 'bounce')) and
              all(type(spec.get(k)) is bool for k in ('rough', 'absorbent')),
              'PHYSICS_MATERIAL', path, 'expected bounded coefficients and boolean flags')
        return
    if kind == 'SeparationRayShape2D':
        check(_number(spec.get('length')) and type(spec.get('slide_on_slope')) is bool,
              'SHAPE_SIZE',path,'expected a finite separation ray length and boolean slide flag')
        return
    if kind == 'WorldBoundaryShape2D':
        axis = spec.get('normal')
        check(isinstance(axis,list) and len(axis)==2 and all(map(_number,axis))
              and sum(x*x for x in axis)>=1e-10 and _number(spec.get('distance')),
              'SHAPE_SIZE',path,'expected a nonzero boundary normal and finite distance')
        return
    if kind == 'ConcavePolygonShape2D':
        segments=spec.get('segments')
        check(isinstance(segments,list) and len(segments)%2==0 and
              all(isinstance(p,list) and len(p)==2 and all(map(_number,p)) for p in segments) and
              all(a!=b for a,b in zip(segments[::2],segments[1::2])),
              'SHAPE_SIZE',path,'pairs of distinct segment endpoints required')
        return
    if kind == 'ConvexPolygonShape2D':
        points=spec.get('points')
        check(type(points) is list and len(points)>=3 and
              all(type(p) is list and len(p)==2 and all(map(_number,p)) for p in points)
              and len({tuple(p) for p in points})==len(points),
              'SHAPE_SIZE',path,'expected at least three distinct vertices')
        signs=set()
        for a,b in zip(points,points[1:]+points[:1]):
            for p in points:
                side=(b[0]-a[0])*(p[1]-a[1])-(b[1]-a[1])*(p[0]-a[0])
                if side:signs.add(side>0)
            check(len(signs)<=1,'SHAPE_SIZE',path,'nonconvex contour')
        check(signs,'SHAPE_SIZE',path,'degenerate contour')
        return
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
    if kind == 'PhysicsMaterial':
        args = [q(spec[k]) for k in ('friction','bounce','rough','absorbent')]
    elif kind in ('ConvexPolygonShape2D','ConcavePolygonShape2D'):
        points=spec['segments' if kind=='ConcavePolygonShape2D' else 'points']
        vectors=['new '+imp('Vector2')+'('+','.join(map(q,p))+')' for p in points]
        args=['['+','.join(vectors)+']']
    elif kind == 'SeparationRayShape2D':
        args = [q(spec['length']),q(spec['slide_on_slope'])]
    elif kind == 'WorldBoundaryShape2D':
        args = ['new ' + imp('Vector2') + '(' + ','.join(map(q,spec['normal'])) + ')',q(spec['distance'])]
    elif kind == 'SegmentShape2D':
        args = ['new ' + imp('Vector2') + '(' + ','.join(map(q, spec[k])) + ')' for k in ('a','b')]
    else:
        args = [q(spec['radius'])]
        if kind == 'CapsuleShape2D':
            args.append(q(spec['height']))
    return 'new ' + imp(kind) + '(' + ','.join(args+[q(path)]) + ')'


def validate_node(node, raw, parent, reg):
    kind, loc, props = node['type'], node['source'], dict(node['props'])
    if kind in ('PinJoint2D', 'DampedSpringJoint2D', 'GrooveJoint2D'):
        for field in ('bias', 'softness', 'angular_limit_upper', 'angular_limit_lower', 'motor_target_velocity',
                      'length', 'rest_length', 'stiffness', 'damping', 'initial_offset'):
            if field in props:
                check(_number(props[field]), 'JOINT_PARAMETER', loc, field)
        for field in ('disable_collision', 'angular_limit_enabled', 'motor_enabled'):
            if field in props:
                check(type(props[field]) is bool, 'JOINT_PARAMETER', loc, field)
        for field in ('node_a', 'node_b'):
            if field in props:
                check(type(props[field]) is str, 'JOINT_PATH', loc, field)
    if kind in ('CollisionShape2D','CollisionPolygon2D'):
        direction=props.get('one_way_collision_direction',{'k':'Vector2','v':[0,1]})
        margin=props.get('one_way_collision_margin',1)
        check(type(props.get('one_way_collision',False)) is bool and _number(margin) and margin>=0 and
              isinstance(direction,dict) and direction.get('k')=='Vector2' and type(direction.get('v')) is list and
              len(direction['v'])==2 and all(map(_number,direction['v'])) and any(direction['v']),
              'SHAPE_ONE_WAY',loc,'expected a non-negative margin and non-zero direction')
    if kind == 'CollisionPolygon2D':
        check(parent and parent['type'] in (*BODIES, 'Area2D'), 'SHAPE_OWNER', loc, kind,
              'direct Area2D or PhysicsBody2D child required')
        mode=props.get('build_mode',0)
        check(type(mode) is int and mode in (0,1),'POLYGON_MODE',loc,'invalid collision polygon build mode')
        if mode:
            reg.feature('concave_segments',loc)
            data=props.get('polygon')
            check(isinstance(data,dict) and data.get('k')=='Data' and isinstance(data.get('v'),dict),
                  'POLYGON_DATA',loc,'expected segment contour')
            points=data['v'].get('points')
            check(isinstance(points,list) and len(points)>=2 and
                  all(isinstance(p,list) and len(p)==2 and all(map(_number,p)) for p in points)
                  and all(a!=b for a,b in zip(points,points[1:])),'POLYGON_POINTS',loc,'invalid segment chain')
        else:_contour(props.get('polygon'), loc, raw)
    elif kind == 'CollisionShape2D':
        check(parent and parent['type'] in (*BODIES, 'Area2D'), 'SHAPE_OWNER', loc, kind,
              'direct Area2D or PhysicsBody2D child required')
        if parent['type'] in BODIES:
            reg.feature('physics', loc)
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
    elif kind in ('TileMapLayer', 'TileMap'):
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
    if kind == 'Area2D':
        for key in ('gravity_space_override','linear_damp_space_override','angular_damp_space_override'):
            value = props.get(key,0)
            check(type(value) is int and 0 <= value <= 4,'AREA_OVERRIDE',loc,key)
        for key in ('gravity','gravity_point_unit_distance','priority','linear_damp','angular_damp'):
            if key in props:
                check(_number(props[key]),'AREA_PARAMETER',loc,key)
    if kind in BODIES or kind == 'Area2D':
        priority = props.get('collision_priority', 1.0)
        check(_number(priority) and priority > 0, 'COLLISION_PRIORITY', loc, 'expected a positive collision priority')
        disable = props.get('disable_mode', 0)
        check(type(disable) is int and 0 <= disable <= 2,'COLLISION_DISABLE_MODE',loc,'invalid collision disable mode')
    if kind in BODIES:
        if kind in ('StaticBody2D','AnimatableBody2D'):
            velocity = props.get('constant_linear_velocity', {'k':'Vector2','v':[0,0]})
            check(isinstance(velocity,dict) and velocity.get('k')=='Vector2' and
                  type(velocity.get('v')) is list and len(velocity['v'])==2 and all(map(_number,velocity['v'])) and
                  _number(props.get('constant_angular_velocity',0)), 'MOVING_PLATFORM', loc, 'finite surface velocity required')
        if kind == 'RigidBody2D':
            for key in ('mass','inertia','linear_damp','angular_damp','max_contacts_reported'):
                if key in props:
                    check(_number(props[key]) and (props[key]>0 if key=='mass' else props[key]>=0),
                          'RIGID_PARAMETER',loc,key)
            for key,limit in (('continuous_cd',2),('freeze_mode',1),('linear_damp_mode',1),
                              ('angular_damp_mode',1),('center_of_mass_mode',1)):
                if key in props:
                    check(type(props[key]) is int and 0<=props[key]<=limit,'RIGID_PARAMETER',loc,key)
        material=props.get('physics_material_override')
        if material is not None:
            check(isinstance(material,dict) and material.get('k')=='PhysicsMaterial' and
                  raw.get('catalog',{}).get(material.get('path'),{}).get('kind')=='PhysicsMaterial',
                  'PHYSICS_MATERIAL',loc,'invalid material resource')
            reg.use('PhysicsMaterial',loc)
