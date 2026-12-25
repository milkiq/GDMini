"""Opaque 2D material resources use the ordinary shared resource cache."""
from source import check


def validate(path, spec, raw, reg):
    check(set(spec)-{'sheet','light_mode'} == {'kind', 'dependencies', 'blend_mode'} and spec['dependencies'] == [],
          'MATERIAL_PROFILE', path, 'CanvasItemMaterial')
    mode = spec['blend_mode']
    check(type(mode) is int and mode in (0, 1), 'MATERIAL_MODE', path, 'expected MIX or ADD')
    check(type(spec.get('light_mode',0)) is int and spec.get('light_mode',0) in (0,1),
          'MATERIAL_MODE',path,'expected NORMAL or UNSHADED without scene lights')
    if 'sheet' in spec:
        sheet=spec['sheet']
        check(isinstance(sheet,list) and len(sheet)==3 and type(sheet[2]) is bool and
              all(type(v) is int and 1<=v<=128 for v in sheet[:2]),'PARTICLE_FRAMES',path,'frame grid')
        reg.feature('particle_motion',path)


def factory(path, spec, imp, q):
    args=[spec['blend_mode'],path]
    if 'light_mode' in spec or 'sheet' in spec:args.extend([spec.get('light_mode',0),spec.get('sheet')])
    return 'new ' + imp('CanvasItemMaterial') + '(' + ','.join(map(q,args)) + ')'


def validate_slot(key, value, loc, raw):
    if key == 'use_parent_material':
        check(type(value) is bool, 'MATERIAL_SLOT', loc, key)
    elif value is not None:
        check(isinstance(value, dict) and value.get('k') in ('CanvasItemMaterial','ShaderMaterial') and
              raw.get('catalog', {}).get(value.get('path'), {}).get('kind') == value['k'],
              'MATERIAL_SLOT', loc, key, 'expected a local or external 2D material')
