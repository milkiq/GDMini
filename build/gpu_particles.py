"""Typed particle materials and the curves referenced by them."""
from source import check
from particles import number


def validate_node(node, raw):
    where = node['source']
    props = dict(node['props'])
    for key in ('amount', 'fixed_fps', 'seed', 'draw_order'):
        if key in props:
            v = props[key]
            upper = {'seed':4294967295, 'draw_order':2}.get(key, 2147483647)
            check(type(v) is int and int(key == 'amount') <= v <= upper, 'PARTICLE_VALUE', where, key)
    for key in ('lifetime', 'speed_scale', 'preprocess', 'randomness', 'explosiveness', 'amount_ratio', 'interp_to_end'):
        if key in props:
            v = props[key]
            valid = number(v) and v >= 0 and (key != 'lifetime' or v > 0)
            check(valid and (key in ('lifetime', 'speed_scale', 'preprocess') or v <= 1),
                  'PARTICLE_VALUE', where, key)
    material = props.get('process_material')
    if material is not None:
        check(isinstance(material, dict) and material.get('k') == 'ParticleProcessMaterial' and
              raw['catalog'].get(material.get('path'), {}).get('kind') == 'ParticleProcessMaterial',
              'PARTICLE_MATERIAL', where, 'expected ParticleProcessMaterial')


def validate(path, spec, raw, reg):
    props = spec.get('props')
    kind = spec['kind']
    check(isinstance(props, dict), 'PARTICLE_RESOURCE', path, kind)
    expected = set()
    types = {prop['name']:prop['type'] for prop in reg.native[kind]['properties']}
    for name, value in props.items():
        reg.prop(kind, name, path, True)
        ty = types[name]
        if ty == 'float':
            ok = number(value)
        elif ty == 'int':
            ok = type(value) is int
            if ok and name == 'width':
                ok = 32 <= value <= 4096
            if ok and name == 'emission_shape':
                ok = value in (0, 1, 2, 3, 6)
            if ok and name == 'texture_mode':
                ok = value in (0, 1)
        elif ty == 'bool':
            ok = type(value) is bool
        elif ty in ('Vector2','Vector3','Color'):
            size = {'Vector2':2,'Vector3':3,'Color':4}[ty]
            ok = (isinstance(value, dict) and value.get('k') == ty and len(value.get('v', ())) == size
                  and all(number(n) for n in value['v']))
        else:
            dep = value.get('path') if isinstance(value, dict) else None
            if ty == 'GradientTexture1D':
                ok = isinstance(value, dict) and value.get('k') == 'Texture2D' and 'gradient1d' in raw['textures'].get(dep, {})
                reg.feature('gradient_texture', path)
            else:
                ok = (dep and value.get('k') in ty.split(',') and
                      raw['catalog'].get(dep,{}).get('kind') == value['k'])
            expected.add(dep)
        check(ok, 'PARTICLE_RESOURCE', path, name)
    check(sorted(expected) == spec.get('dependencies'), 'PARTICLE_DEPENDENCIES', path, kind)


def factory(path, spec, imp, q):
    def value(v):
        if not isinstance(v, dict):
            return q(v)
        if 'path' in v:
            return 'resources.load('+q(v['path'])+')'
        return 'new '+imp(v['k'])+'('+','.join(map(q,v['v']))+')'
    props = ','.join(q(k)+':'+value(v) for k,v in sorted(spec['props'].items()))
    return 'Object.assign(new '+imp(spec['kind'])+'('+q(path)+'),{'+props+'})'
