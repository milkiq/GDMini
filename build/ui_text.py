"""Locate serialized strings flowing into text controls in the linked project.

Use recorder operations, not source text or a resource's file extension. This
is a bounded, local dataflow analysis. Dynamic lookups and remote data still
require an explicit project text table.
"""
from collections import defaultdict
from posixpath import normpath

TEXT_CONSTRUCTORS = ('Label', 'RichTextLabel', 'Button', 'CheckBox', 'CheckButton', 'ProgressBar', 'LineEdit',
                     'TabBar', 'TabContainer', 'OptionButton', 'ItemList', 'TextEdit', 'MenuButton', 'PopupMenu', 'Tree',
                     'ColorPicker', 'ColorPickerButton', 'LinkButton', 'SpinBox', 'FoldableContainer',
                     'AcceptDialog', 'ConfirmationDialog')
_ROW_TEXT = {'set_text':1,'set_suffix':1,'set_column_title':1,'set_item_text':1,
             'add_item':0,'add_icon_item':1,'add_separator':0,'add_multistate_item':0,
             'add_check_item':0,'add_icon_check_item':1,'add_radio_check_item':0,'add_icon_radio_check_item':1,
             'add_submenu_item':0,'add_submenu_node_item':0}


def _slot(value):
    if not isinstance(value, dict) or 'm' not in value or 'i' not in value:
        return None
    return value.get('m'), value.get('i')


def _self(value):
    return isinstance(value, dict) and value.get('m') == 'self'


def _constructor(event):
    if (event['op']=='write_call' and event.get('function_name')=='new'
            and event.get('base',{}).get('t')=='GDScriptNativeClass'
            and not event.get('arguments') and event.get('target',{}).get('t') in TEXT_CONSTRUCTORS):
        return event['target']['t']


def constructor_sources(raw,events):
    scripts=raw.get('scripts',{})
    return sorted({(row['path'],kind) for row in events if row.get('path') in scripts
                   for event in row['events'] if (kind:=_constructor(event))})


def _bindings(events, scripts):
    paths = {}
    sinks = []
    for row in events:
        source = row.get('path')
        if source not in scripts:
            continue
        literals, fields, nodes = {}, {}, {}

        def selectors(widget):
            if _self(widget):return {'.'}
            if widget.get('m')=='member':return {(source,widget.get('name'))}
            return nodes.get(_slot(widget),set())

        for e in row['events']:
            op = e['op']
            if op == 'add_or_get_constant':
                c = e['constant']
                if c['t'] in ('String', 'StringName', 'NodePath') and isinstance(c.get('v'), str):
                    literals['const', e.get('out')] = c['v']
                continue
            if op == 'add_temporary':
                fields.pop(('temp', e['out']), None)
                nodes.pop(('temp', e['out']), None)
                continue
            target = e.get('target', {})
            dest = _slot(target)
            method = e.get('method')
            name = method.get('name') if isinstance(method, dict) else None
            args = e.get('arguments', [])
            row_text = (_ROW_TEXT.get(name) if name and method.get('class') in
                        ('Tree','TreeItem','PopupMenu','OptionButton','ItemList') else None)
            if row_text is not None or op in ('write_set_member', 'write_set_named') or name in ('set_text', 'set_title', 'append_text','add_text','parse_bbcode'):
                if op == 'write_set_member' and e.get('name') in ('text','title'):
                    widget, value = {'m':'self'}, e.get('value')
                elif op == 'write_set_named' and e.get('name') in ('text','title'):
                    widget, value = target, e.get('source')
                elif row_text is not None and row_text < len(args):
                    widget, value = e.get('base', {}), args[row_text]
                elif args and name in ('set_text','set_title', 'append_text','add_text','parse_bbcode'):
                    widget, value = e.get('base', {}), args[0]
                else:
                    continue
                for field in fields.get(_slot(value), ()):
                    for selector in selectors(widget):
                        sinks.append((source, selector, field))
                continue
            if not dest:
                continue
            values, destinations = set(), set()
            if op == 'write_get_named':
                values.add(e['name'])
            elif op == 'write_get':
                values.add(literals.get(_slot(e.get('index'))))
            elif op.startswith('write_assign') or op.startswith('write_cast'):
                src = _slot(e.get('source'))
                values.update(fields.get(src, ()))
                destinations.update(selectors(e.get('source',{})))
                if target.get('m') == 'member':
                    paths.setdefault((source,target.get('name')),set()).update(destinations)
                elif target.get('m') == 'local':
                    # A conditional can choose a cloned template or a new
                    # control with a different font. Both reach a later setter.
                    destinations.update(nodes.get(dest,()))
            elif constructor:=_constructor(e):
                destinations.add(':new:'+constructor)
            elif name=='duplicate' and method.get('class')=='Node':
                destinations.update(selectors(e.get('base',{})))
            elif name in ('create_item','create_child','get_root','get_popup','get_child','get_first_child',
                          'get_next','get_prev','get_parent','get_selected','get_line_edit') and method.get('class') in (
                            'Tree','TreeItem','MenuButton','OptionButton','SpinBox'):
                # A returned TreeItem or embedded menu draws with the owner's atlas.
                destinations.update(selectors(e.get('base',{})))
            elif op.startswith('write_call') and args:
                if name in ('get_node', 'get_node_or_null') and _self(e.get('base')):
                    destinations.add(literals.get(_slot(args[0])))
                elif name == 'get':
                    values.add(literals.get(_slot(args[0])))
                elif name in ('tr', 'tr_n') or e.get('function_name') == 'str':
                    values.update(fields.get(_slot(args[0]), ()))
            elif op == 'write_operator':
                for operand in ('left', 'right'):
                    values.update(fields.get(_slot(e.get(operand)), ()))
            fields[dest] = {k for k in values if k}
            nodes[dest] = destinations
    for source, selector, field in sinks:
        for target in (selector,*paths.get(selector,())):
            if target:
                yield source, target, field


def _resource_strings(raw, owners, keys):
    result = defaultdict(set)
    def collect(value, owner, field):
        if isinstance(value, str):
            if field in keys and value and not value.startswith(('res://', 'uid://')):
                result[owner, field].add(value)
        elif isinstance(value, dict):
            if value.get('k') == 'Dictionary':
                for key, data in value['v']:
                    collect(data, owner, key if isinstance(key, str) else None)
            elif value.get('k') in ('Array', 'PackedStringArray'):
                for item in value['v']:
                    collect(item, owner, field)
    for path, spec in raw.get('catalog', {}).items():
        if spec['kind'] == 'Resource':
            for name, value in spec.get('props', ()):
                collect(value, owners.get(path, 'main'), name)
    return result


def collect_text(raw, events, owners):
    """Return a lookup scoped to one authored widget and its font job."""
    scripts = raw.get('scripts', {})
    bindings = list(set(_bindings(events, scripts)))
    strings = _resource_strings(raw, owners, {field for _, _, field in bindings}) if bindings else {}
    direct = defaultdict(set)
    named = defaultdict(set)
    relative = defaultdict(set)
    origins = defaultdict(list)
    for scene, view in raw['scenes'].items():
        for n in view['nodes']:
            if n.get('script'):
                origins[n['script']].append((scene,n))
    for script, path, field in bindings:
        if path == '.':
            direct[script].add(field)
        elif isinstance(path,str) and path.startswith(':new:'):
            relative[script,path].add(field)
        else:
            for scene, origin in origins[script]:
                # Exported Node references are stored as NodePaths until
                # scene linking. Resolve against this instance, not a sibling
                # using the same script in a different logical package.
                route=dict(origin['props']).get(path[1]) if isinstance(path,tuple) else path
                if not isinstance(route,str) or not route:continue
                if route.startswith('%'):
                    named[scene, route[1:]].add(field)
                elif not route.startswith('/'):
                    relative[scene, normpath(origin['path']+'/'+route)].add(field)

    def lookup(scene, node, script):
        fields = set(relative.get((scene, normpath(node['path'])), ()))
        if node.get('unique_name_in_owner'):
            fields.update(named.get((scene, node.get('name')), ()))
        seen = set()
        while script and script not in seen:
            seen.add(script)
            fields.update(direct.get(script, ()))
            script = scripts.get(script, {}).get('parent')
        result = set()
        for group in {'main', owners.get(scene, 'main')}:
            for name in fields:
                result.update(strings.get((group, name), ()))
        return result
    return lookup
