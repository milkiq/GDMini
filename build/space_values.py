"""Pure 3D Variant operations in the typed canvas compiler. No scene classes."""
from source import check

WIDTH = {'Basis': 9, 'Transform3D': 12, 'AABB': 6, 'Plane': 4, 'Projection': 16}
TYPES = frozenset((*WIDTH, 'Quaternion'))
FIELDS = {
    'Basis': dict.fromkeys('xyz', 'Vector3'),
    'Projection': dict.fromkeys('xyzw', 'Vector4'),
    'Transform3D': {'basis': 'Basis', 'origin': 'Vector3'},
    'Plane': {'normal': 'Vector3', **dict.fromkeys('xyzd', 'float')},
    'AABB': dict.fromkeys(('position', 'size', 'end'), 'Vector3'),
}
UPDATE = {'Basis': 'basisUpdate', 'Transform3D': 'transformUpdate', 'AABB': 'boxUpdate',
          'Plane': 'planeUpdate', 'Quaternion': 'quaternionWithComponent', 'Projection': 'projectionUpdate'}
NUMBERS = ('int', 'float')
LERP = {'Vector3': 'vecLerp', 'Vector4': 'vecLerp', 'Quaternion': 'qslerp',
        'Basis': 'basisSlerp', 'Transform3D': 'transformInterpolate'}


def helper(ty, name, *args):
    return dict(kind='collection', type=ty, helper=name, args=list(args))


def feature(reg, ty, loc):
    reg.feature(ty.lower() if ty in ('Quaternion', 'Projection') else 'space_values', loc)


def construct(reg, ty, args, loc):
    feature(reg, ty, loc)
    kinds = tuple('float' if a['type'] in NUMBERS else a['type'] for a in args)
    if kinds == (ty,):
        return args[0]  # Immutable values. A later component write builds a new value.
    if not args:
        return dict(kind='construct', type=ty, args=[])
    if ty == 'Quaternion':
        if kinds == ('Basis',):
            return helper(ty, 'quaternionFromBasis', *args)
        if kinds in (('Vector3', 'Vector3'), ('Vector3', 'float')):
            return helper(ty, 'quaternionArc' if kinds[1] == 'Vector3' else 'quaternionAxisAngle', *args)
        if len(args) == 4 and 'Variant' in kinds:
            reg.feature('collections', loc)
            args = [helper('float', 'collectionNumber', arg) if arg['type'] == 'Variant' else arg for arg in args]
            kinds = tuple('float' if a['type'] in NUMBERS else a['type'] for a in args)
        valid = kinds == ('float',) * 4
    elif ty == 'Basis':
        if kinds == ('Quaternion',):
            return helper(ty, 'basisQuaternion', *args)
        if kinds == ('Vector3', 'float'):
            return helper(ty, 'basisAxisAngle', *args)
        valid = kinds == ('Vector3',) * 3
    elif ty == 'Projection':
        if kinds == ('Transform3D',):
            return helper(ty, 'projectionTransform', *args)
        valid = kinds == ('Vector4',) * 4
    elif ty == 'Transform3D':
        if kinds == ('Projection',):
            feature(reg, 'Projection', loc)
            return helper(ty, 'transformProjection', *args)
        if kinds == ('Vector3',) * 4:
            args = [dict(kind='construct', type='Basis', args=args[:3]), args[3]]
            kinds = ('Basis', 'Vector3')
        valid = kinds == ('Basis', 'Vector3')
    elif ty == 'Plane':
        if kinds == ('Vector3',) * 3:
            return helper(ty, 'planeFromPoints', *args)
        if kinds == ('Vector3',) * 2:
            return helper(ty, 'planeThrough', *args)
        if kinds == ('float',) * 4:
            args = [dict(kind='construct', type='Vector3', args=args[:3]), args[3]]
            kinds = ('Vector3', 'float')
        valid = kinds in (('Vector3',), ('Vector3', 'float'))
    else:
        valid = ty == 'AABB' and kinds == ('Vector3', 'Vector3')
    check(valid, 'CONSTRUCTOR', loc, ty, ', '.join(kinds))
    return dict(kind='construct', type=ty, args=args)


PRODUCT = {
    ('Projection', 'Projection'): ('projectionProduct', 'Projection'),
    ('Projection', 'Vector4'): ('projectionVector', 'Vector4'),
    ('Vector4', 'Projection'): ('vectorProjection', 'Vector4'),
    ('Quaternion', 'Quaternion'): ('qmul', 'Quaternion'),
    ('Quaternion', 'Vector3'): ('quaternionVector', 'Vector3'),
    ('Vector3', 'Quaternion'): ('vectorQuaternion', 'Vector3'),
    ('Basis', 'Basis'): ('basisProduct', 'Basis'),
    ('Basis', 'Vector3'): ('basisVector', 'Vector3'),
    ('Vector3', 'Basis'): ('vectorBasis', 'Vector3'),
    ('Transform3D', 'Transform3D'): ('transformProduct', 'Transform3D'),
    ('Transform3D', 'Vector3'): ('transformVector', 'Vector3'),
    ('Vector3', 'Transform3D'): ('vectorTransform', 'Vector3'),
    ('Transform3D', 'Plane'): ('transformPlane', 'Plane'),
    ('Plane', 'Transform3D'): ('planeTransform', 'Plane'),
    ('Transform3D', 'AABB'): ('transformBox', 'AABB'),
    ('AABB', 'Transform3D'): ('boxTransform', 'AABB'),
    ('Transform3D', 'PackedVector3Array'): ('transformPoints', 'PackedVector3Array'),
    ('PackedVector3Array', 'Transform3D'): ('pointsTransform', 'PackedVector3Array'),
}
SCALE = {'Quaternion': ('qscale', 'quaternionDivide'), 'Basis': ('basisScalar', 'basisDivide'),
         'Transform3D': ('transformScalar', 'transformDivide')}


def binary(reg, op, a, b, loc):
    left, right = a['type'], b['type']
    feature(reg, left if left in TYPES else right, loc)
    if op == '*' and (left, right) in PRODUCT:
        name, ty = PRODUCT[left, right]
        return helper(ty, name, a, b)
    if op == '*' and left in NUMBERS and right == 'Quaternion':
        return helper(right, SCALE[right][0], b, a)
    if op in ('*', '/') and right in NUMBERS and left in SCALE:
        return helper(left, SCALE[left][int(op == '/')], a, b)
    if op in ('+', '-') and left == right == 'Quaternion':
        return helper(left, 'quaternionAdd' if op == '+' else 'quaternionSubtract', a, b)
    if op in ('==', '!=') and left == right:
        return dict(kind='binary', left=a, right=b, operator=op, type='bool')
    return None


def component(reg, base, key, value, loc):
    ty = base['type']
    feature(reg, ty, loc)
    if isinstance(key, str):
        field = FIELDS[ty].get(key)
        check(field, 'VALUE_FIELD', loc, ty + '.' + key)
        if value is None:
            return dict(kind='get', base=base, name=key, type=field)
        key = dict(kind='literal', type='String', value=key)
    else:
        check(ty in ('Basis', 'Quaternion', 'Projection') and key['type'] in ('int', 'String', 'StringName', 'Variant'),
              'VALUE_INDEX', loc, ty)
        field = {'Basis': 'Vector3', 'Projection': 'Vector4', 'Quaternion': 'float'}[ty]
        if value is None:
            return helper(field, 'projectionColumn' if ty == 'Projection' else 'basisColumn', base, key)
    check(value['type'] in (field, 'Variant') or field == 'float' and value['type'] == 'int',
          'VALUE_WRITE', loc, ty, value['type'] + ' -> ' + field)
    return helper(ty, UPDATE[ty], base, key, value)
