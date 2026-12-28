"""Stored source geometry is independent of NavigationPolygon bake snapshots."""
from navigation import number, points
from source import check


def validate(path, spec, raw, reg):
    for name in ('traversable', 'obstructions'):
        rows = spec.get(name)
        check(isinstance(rows, list) and all(map(points, rows)), 'NAVIGATION_GEOMETRY', path,
              name, 'expected finite two-dimensional outlines')
    data = spec.get('projected')
    check(spec.get('dependencies') == [] and isinstance(data, list) and all(
        isinstance(row, dict) and type(row.get('carve')) is bool and
        isinstance(row.get('vertices'), list) and all(map(number, row['vertices'])) for row in data),
        'NAVIGATION_GEOMETRY', path, 'projected_obstructions', 'expected finite packed coordinates and a carve flag')


def factory(path, spec, imp, q):
    data = {name: spec[name] for name in ('traversable', 'obstructions', 'projected')}
    return 'new ' + imp(spec['kind']) + '(' + q(path) + ',' + q(data) + ')'
