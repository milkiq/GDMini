"""Scene bindings for 2D skeletons and manual pose overrides."""
import math

from curves import numbers
from source import check


def validate(path, spec, raw, reg):
    strength=spec.get('strength')
    check(spec.get('dependencies')==[] and type(spec.get('enabled')) is bool and
          type(strength) in (float,int) and 0<=strength<=1,
          'SKELETON_STACK',path,'expected an empty stack and a strength from 0 to 1')


def factory(path, spec, imp, q):
    return ('Object.assign(new '+imp('SkeletonModificationStack2D')+'('+q(path)+'),{enabled:'+
            q(spec['enabled'])+',strength:'+q(spec['strength'])+'})')


def validate_rig(node, nodes, resolve, raw):
    props, loc = dict(node['props']), node['source']
    if node['type'] == 'Skeleton2D':
        stack = props.get('modification_stack')
        if stack is not None:
            check(isinstance(stack, dict) and stack.get('k') == 'SkeletonModificationStack2D' and
                  raw.get('catalog', {}).get(stack.get('path'), {}).get('kind') == stack['k'],
                  'SKELETON_STACK', loc, 'modification_stack', 'expected a linked, empty 2D stack')
        return
    if node['type'] == 'Bone2D':
        if 'rest' in props:
            rest = props['rest']
            check(isinstance(rest, dict) and rest.get('k') == 'Transform2D' and numbers(rest.get('v'), 6),
                  'SKELETON_REST', loc, 'rest', 'expected a finite local Transform2D')
        for field in ('length', 'default_length', 'bone_angle'):
            value = props.get(field, 0)
            check(type(value) in (int, float) and math.isfinite(value), 'BONE_PROPERTY', loc, field)
        check(type(props.get('auto_calculate_length_and_angle', True)) is bool,
              'BONE_PROPERTY', loc, 'auto_calculate_length_and_angle')
        return
    if 'bones' not in props and 'skeleton' not in props:
        return
    path = props.get('skeleton', '')
    check(isinstance(path, str), 'SKELETON_PATH', loc, 'skeleton', 'expected a NodePath')
    rig = resolve(nodes, node, path) if path else None
    raw_bones = props.get('bones', {'k': 'Array', 'v': []})
    check(isinstance(raw_bones, dict) and raw_bones.get('k') == 'Array' and
          isinstance(raw_bones.get('v'), list) and len(raw_bones['v']) % 2 == 0,
          'SKELETON_WEIGHTS', loc, 'bones', 'expected bone path and weight pairs')
    bones = raw_bones['v']
    for path, entry in zip(bones[::2], bones[1::2]):
        check(isinstance(path, str) and isinstance(entry, dict) and entry.get('k') == 'Array' and
              entry.get('packed') == 'PackedFloat32Array' and isinstance(entry.get('v'), list) and
              numbers(entry['v'], len(entry['v'])), 'SKELETON_WEIGHTS', loc, 'bones',
              'expected a relative bone path and finite PackedFloat32Array')
        # Unresolved paths may be populated by the game later. Inverted
        # polygons explicitly disable attachment to the skeleton.
        if not rig or props.get('invert_enabled') or not any(w > 0 for w in entry['v']):
            continue
        check(rig['type'] == 'Skeleton2D', 'SKELETON_PATH', loc, 'skeleton', 'expected Skeleton2D')
        current = resolve(nodes, rig, path)
        if not current:
            continue
        while current and current['type'] == 'Bone2D':
            rest = dict(current['props']).get('rest')
            matrix = rest.get('v') if isinstance(rest, dict) else None
            check(numbers(matrix, 6) and matrix[0]*matrix[3] != matrix[1]*matrix[2],
                  'SKELETON_BIND_POSE', loc, current['path'], 'weighted Bone2D requires an invertible rest')
            current = nodes.get(current['path'].rpartition('/')[0])
        check(current is rig, 'SKELETON_BONE_PATH', loc, path, 'expected contiguous bones under this Skeleton2D')
