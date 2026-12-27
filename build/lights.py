"""WebGL2 canvas light occluder resources."""
from curves import numbers
from source import check


def validate(path, spec, raw, reg):
    check(spec.get('dependencies') == [] and type(spec.get('closed')) is bool and
          type(spec.get('cull')) is int and spec['cull'] in (0, 1, 2) and
          isinstance(spec.get('points'), list) and all(numbers(p, 2) for p in spec['points']),
          'LIGHT_OCCLUDER', path, 'expected a finite 2D occluder contour')


def factory(path, spec, imp, q):
    points = 'packages.data('+q(spec['points_asset'])+')' if 'points_asset' in spec else q(spec['points'])
    return ('Object.assign(new '+imp('OccluderPolygon2D')+'('+q(path)+'),{closed:'+q(spec['closed'])+
            ',cull_mode:'+q(spec['cull'])+',polygon:'+points+'.map(v=>new '+imp('Vector2')+'(...v))})')
