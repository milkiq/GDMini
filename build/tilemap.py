"""Lower TileMap's indexed SceneState properties after instance overrides."""
import re

from source import check
from tiles import cell_ids, finite, integer, validate_data


def validate_node(node, raw):
    where = node['source']
    props = dict(node['props'])
    valid = cell_ids(props.get('tile_set'), raw, where)
    ordinary, layers = [], []
    for name, value in node['props']:
        if name == 'format':
            check(integer(value, 2, 2), 'TILEMAP_FORMAT', where, str(value), 'expected Godot 4.x format 2')
            continue
        if name == 'collision_animatable':
            check(value is False, 'TILEMAP_COLLISION', where, name, 'only static tile bodies are supported')
            continue
        if name in ('collision_visibility_mode', 'navigation_visibility_mode'):
            check(type(value) is int and value in (0, 2), 'TILEMAP_DEBUG', where, name)
            continue
        if name in ('cell_quadrant_size', 'rendering_quadrant_size'):
            check(integer(value, 1), 'TILE_LAYER', where, name)
            name = 'rendering_quadrant_size'
        if not name.startswith('layer_') or '/' not in name:
            check(name != 'gdmini_tilemap', 'TILEMAP_LAYER', where, name, 'reserved import property')
            ordinary.append([name, value])
            continue

        match = re.fullmatch(r'layer_(0|[1-9][0-9]{0,3})/([a-z_]+)', name)
        check(match and int(match[1]) < 4096, 'TILEMAP_LAYER', where, name, 'invalid layer index')
        index, field = int(match[1]), match[2]
        while len(layers) <= index:
            layers.append({})
        layer = layers[index]
        if field == 'tile_data':
            # An inherited scene can replace both the TileSet and the cells.
            # Check only the effective cells against the final atlas.
            layer[field] = value
            continue
        if field == 'name':
            ok = isinstance(value, str) and value and not set('.:@/"%').intersection(value)
        elif field in ('enabled', 'navigation_enabled'):
            ok = type(value) is bool
        elif field == 'z_index':
            ok = integer(value, -4096, 4096)
        elif field == 'y_sort_enabled':
            check(value is False, 'TILEMAP_Y_SORT', where, name, 'per-cell Y sorting is unsupported')
            continue
        elif field == 'y_sort_origin':
            ok = integer(value, -2147483648)
        elif field == 'modulate':
            check(isinstance(value, dict) and value.get('k') == 'Color', 'TILEMAP_LAYER', where, name)
            value = value.get('v')
            ok = finite(value, 4) and all(0 <= c <= 1 for c in value)
        else:
            ok = False
        check(ok, 'TILEMAP_LAYER', where, name, 'invalid or unsupported layer setting')
        layer[field] = value

    # One package table per map, with no repeated TileSet or texture references.
    # An empty layer is still a layer. Do not omit its slot or reorder its cells.
    if layers:
        for i, layer in enumerate(layers):
            if 'tile_data' in layer:
                layer['runs'] = validate_data(layer.pop('tile_data'), valid, f'{where}.layer_{i}/tile_data')
        ordinary.append(['gdmini_tilemap', {'k': 'Data', 'v': layers}])
    node['props'] = ordinary
