"""Preserve the authored SceneState separately from the flattened scene factory."""
from source import check


def states(raw, with_values):
    result = {}
    for path, scene in raw['scenes'].items():
        meta = raw.get('sceneLayouts', {}).get(path, {})
        rows = meta.get('rows', [])
        check(len(rows) == len(scene['nodes']), 'SCENE_STATE', path, 'unavailable layout')
        output = result[path] = dict(nodes=[], connections=scene['connections'])
        if meta.get('base'):
            output['base'] = meta['base']
        if with_values:
            output['values'] = []
        for node, (index, parent, names) in zip(scene['nodes'], rows):
            row = {k: node[k] for k in ('name', 'type', 'path', 'groups', 'instance', 'owner') if k in node}
            row.update(index=index, parent=parent, props=names)
            output['nodes'].append(row)
            if not with_values:
                continue
            props = dict(node['props'])
            if 'script' in node:
                props['script'] = dict(k='GDScript', path=node['script'])
            if 'unique_name_in_owner' in node:
                props['unique_name_in_owner'] = node['unique_name_in_owner']
            values = []
            for name in names:
                where = path + '#' + node['path'] + '.' + name
                check(name in props, 'SCENE_STATE_VALUE', where, name,
                      'the property was lowered by a specialized scene codec')
                values.append(props[name])
            output['values'].append(values)
    return result


def emit(path, spec, imp, q, resource_path, scene_val):
    """Use the normal resource handles, without invoking a scene factory."""
    def expression(v):
        if isinstance(v, dict) and v.get('k') == 'GDScript':
            return 'scriptRefs[' + resource_path(v['path']) + ']'
        try:
            return scene_val(v, lambda k: 'resources.load(' + resource_path(k[1]) + ')')
        except (ValueError, KeyError):
            check(False, 'SCENE_STATE_VALUE', path, v.get('k', 'resource'),
                  'no portable representation for the serialized property')

    layout = {k: v for k, v in spec.items() if k != 'values'}
    start, read, end = '()=>', '', ''
    if 'values' in spec:
        table = ','.join('[' + ','.join('()=>(' + expression(v) + ')' for v in row) + ']'
                         for row in spec['values'])
        start += '{const values=[' + table + '];return '
        read, end = ',(i,j)=>values[i][j]()', '}'
    return (start + 'new ' + imp('SceneState') + '(' + resource_path(path) + ',' + q(layout) +
            ',key=>resources.scene(key)' + read + ')' + end)
