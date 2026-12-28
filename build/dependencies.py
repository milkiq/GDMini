"""Static resource edges come from compiler events and SceneState, never script text."""
from collections import defaultdict
from source import check

THREADED=('load_threaded_request','load_threaded_get_status','load_threaded_get')

def valid_path(key,where):
    check(isinstance(key,str) and (key.startswith('res://') or key.startswith('uid://'))
          and '..' not in key.split('/') and '\\' not in key and '::' not in key
          and not any(x in ('','.','..') for x in key[6:].split('/')),
          'RESOURCE_PATH',where,str(key),'use a canonical res:// or uid:// key')
    return key


def reference_sites(row,*,scripts_only=False,spatial=False):
    """Report typed references and loader operands before applying a profile's path policy."""
    path=row['path']
    constants={}
    line=0
    for i,e in enumerate(row['events']):
        op=e['op']
        if op=='write_newline':line=e['line']
        loc=f'{path}:{line}'
        if op in ('write_call','write_call_async','write_type_test','write_cast'):
            # Only the actual receiver/cast class matters, not unused type annotations.
            target=e.get('base',{}).get('t','') if op.startswith('write_call') else e.get('type','')
            if target.startswith('script:') and target[7:]!=path:
                yield i,loc,'script_ref',target[7:]
        if op=='add_or_get_constant' or (spatial and op=='add_local_constant'):
            c=e['constant'];constants[e['out']]=c
            if 'resource' in c and not scripts_only:yield i,loc,'preload',c['resource']
            if c.get('t')=='Object' and 'script' in c and c['script']!=path:
                yield i,loc,'script_ref',c['script']
            continue
        if scripts_only:continue
        if op=='write_call_gdscript_utility' and e['function']=='load':
            usage='load'
        elif op in ('write_call_method_bind','write_call_method_bind_validated'):
            method=e['method']
            usage=method['name']
            if method['class']=='ResourceLoader':
                if usage not in ('load',*THREADED) and not (spatial and usage=='exists'):continue
            elif method['class']=='MultiplayerSpawner' and usage=='add_spawnable_scene':
                pass
            elif method['class']!='SceneTree' or usage!='change_scene_to_file':continue
        elif spatial and op in ('write_call','write_call_async'):
            receiver=e.get('base',{}).get('t')
            usage=e.get('function_name')
            if receiver=='ResourceLoader':
                if usage not in ('load','exists',*THREADED):continue
            elif receiver=='MultiplayerSpawner' and usage=='add_spawnable_scene':
                pass
            elif receiver=='SceneTree' and usage=='change_scene_to_file':
                pass
            elif receiver in ('Variant','Object') and usage in ('load','change_scene_to_file') and e.get('arguments'):
                # A loader carried as a Variant may also be a user-defined
                # object. Keep matching bytes ready without asserting its type.
                usage='indirect_'+usage
            else:continue
        else:continue
        a=e['arguments'][0] if e['arguments'] else {}
        literal=constants.get(a.get('i'),{}) if a.get('m')=='const' else {}
        yield i,loc,usage,literal.get('v') if literal.get('t') in ('String','StringName') else None


def references(rows,resource_settings=None,resource_scope=None,*,scripts_only=False,discover=False):
    """Yield (script, location, resource key, use) for direct loads and preloads."""
    from saved_resources import slot_helpers,slot_paths
    if not isinstance(rows,(list,tuple)):rows=list(rows)
    helpers=slot_helpers(rows) if not scripts_only else {}
    for row in rows:
        path=row['path']
        saves=None
        for i,loc,usage,literal in reference_sites(row,scripts_only=scripts_only):
            e=row['events'][i]
            a=(e.get('arguments') or [{}])[0]
            if e.get('resource_settings'):
                check(usage=='load' and a.get('m') in ('arg','local','temp'),'RESOURCE_LITERAL',loc,usage)
                for setting in e['resource_settings']:
                    check(resource_settings and setting in resource_settings,'PROJECT_SETTING',loc,setting)
                    yield path,loc,valid_path(resource_settings[setting],loc),usage
                continue
            if usage=='load':
                if saves is None:saves=slot_paths(row,helpers)
                if i in saves:continue  # Checked separately against the typed save sites.
            if usage=='load' and resource_scope and a.get('m') in ('local','arg','member','temp'):
                for key in resource_scope.get('resources', ()):
                    yield path,loc,valid_path(key,loc),'scoped_load'
                continue
            if discover and literal is None:
                # Discovery records unresolved sites separately from the known edges.
                continue
            check(literal is not None,'RESOURCE_LITERAL',loc,usage,
                  'a static resource key is required for this loading operation')
            yield path,loc,valid_path(literal,loc),usage


def validate_preloader(value, raw, loc):
    """Both readers serialize the ordered names and resources as parallel arrays."""
    def require(ok):
        check(ok, 'PRELOADER_RESOURCES', loc, 'expected names paired with linked resources')
    def entries(row):
        require(isinstance(row, dict) and row.get('k') == 'Array' and isinstance(row.get('v'), list))
        return row['v']
    table = entries(value)
    require(len(table) == 2)
    names, assets = map(entries, table)
    require(len(names) == len(assets) and all(isinstance(name, str) for name in names))
    for asset in assets:
        require(isinstance(asset, dict))
        key, kind = asset.get('path'), asset.get('k')
        if kind == 'RectangleShape2D' and key is None and 'rectangles' in raw:
            shape = asset.get('v') or {}
            dimensions = shape.get('v', []) if isinstance(shape, dict) else []
            require(type(asset.get('id')) is int and asset['id'] >= 0 and isinstance(dimensions, list)
                    and len(dimensions) == 2 and all(type(x) in (float, int) and x > 0 for x in dimensions))
            continue
        require(isinstance(key, str) and isinstance(kind, str))
        require((kind == 'PackedScene' and key in raw['scenes'])
                or (kind == 'Texture2D' and key in raw.get('textures', {}))
                or (kind == 'RectangleShape2D' and key in raw.get('rectangles', {}))
                or (key in raw.get('catalog', {}) and raw['catalog'][key]['kind'] == kind))
    return assets


def value_paths(value):
    if not isinstance(value,dict):return
    if 'path' in value:yield value['path']
    if value.get('k')=='Array':
        for child in value['v']:yield from value_paths(child)
    if value.get('k')=='Dictionary':
        for _,child in value['v']:yield from value_paths(child)
    if value.get('k')=='Libraries':
        for _,path in value['v']:yield path

def dependencies(raw,rows,*,discover=False):
    links=references(rows,raw.get('resourceSettings'),raw.get('resourceScope'),discover=discover)
    return _dependency_graph(raw,links)


def spatial_dependencies(raw,rows):
    """Spatial exports also retain unreferenced entries for runtime directory enumeration."""
    from spatial_dependencies import spatial_links
    links,eager,dynamic=spatial_links(raw,rows)
    return _dependency_graph(raw,links,extra_roots=eager,dynamic=dynamic,keep_all=True)


def _dependency_graph(raw,links,*,extra_roots=(),dynamic=None,keep_all=False):
    aliases=raw.get('aliases',{})
    resources={**{p:'PackedScene' for p in raw['scenes']},**{p:'Texture2D' for p in raw['textures']}}
    resources.update({p:'RectangleShape2D' for p in raw.get('rectangles',{})})
    for k,spec in raw.get('catalog',{}).items():
        check(k not in resources and k not in raw['scripts'],'RESOURCE_CONFLICT',k,spec['kind'])
        resources[k]=spec['kind']
    edges={p:set() for p in (*resources,*raw['scripts'])}
    preloads=defaultdict(set)
    threaded=defaultdict(list)
    scoped=defaultdict(set)
    for k,spec in raw.get('catalog',{}).items():
        edges[k].update(spec.get('dependencies',()))
        preloads[k].update(edges[k])
    for key,image in raw['textures'].items():
        if 'canvas' in image:
            maps=image['canvas']
            check(isinstance(maps,dict),'CANVAS_TEXTURE',key,'expected canvas maps')
            for slot in ('diffuse','normal','specular'):
                if slot not in maps:continue
                path=maps[slot]
                check(isinstance(path,str) and path.startswith('res://'),'CANVAS_TEXTURE',key,slot)
                if slot=='diffuse' and path not in resources:continue
                check(resources.get(path)=='Texture2D' and 'canvas' not in raw['textures'][path],
                      'CANVAS_TEXTURE',key,slot,'expected full non-nested maps')
                edges[key].add(path)
                preloads[key].add(path)
        if 'gradient' in image:
            ramp=image['gradient'].get('path') if isinstance(image['gradient'],dict) else None
            check(isinstance(ramp,str) and resources.get(ramp)=='Gradient','TEXTURE_GRADIENT',key,'expected a shared Gradient')
            edges[key].add(ramp)
            preloads[key].add(ramp)
        if 'gradient1d' in image:
            ramp=image['gradient1d'].get('path') if isinstance(image['gradient1d'],dict) else None
            check(isinstance(ramp,str) and resources.get(ramp)=='Gradient','TEXTURE_GRADIENT',key,'expected a shared Gradient')
            edges[key].add(ramp)
            preloads[key].add(ramp)
    for script,loc,literal,usage in links:
        key=aliases.get(literal,literal)
        if usage in ('script_ref','script_load'):
            check(key in raw['scripts'],'MISSING_SCRIPT',loc,literal)
            edges[script].add(key)
            if usage=='script_ref':preloads[script].add(key)
            continue
        check(key in resources,'MISSING_RESOURCE',loc,literal)
        if usage in ('change_scene_to_file','add_spawnable_scene'):
            check(resources[key]=='PackedScene','SCENE_TYPE',loc,key)
        if usage in THREADED:
            threaded[script].append(dict(path=key,where=loc,operation=usage))
            continue
        if usage=='scoped_load':
            scoped[script,loc].add(key)
        edges[script].add(key)
        if usage=='preload':preloads[script].add(key)
    if scoped:
        dynamic=defaultdict(list, dynamic or {})
        for (script,loc),targets in scoped.items():
            dynamic[script].append(dict(where=loc,operation='load',kind='resources',
                                        resolution='scope',candidates=len(targets)))
    # Immediate serialized references enter the logical cache on load. Late
    # load() and change_scene_to_file() operands only require the bytes to be ready.
    for path,script in raw['scripts'].items():
        preloads[path].update(script.get('preloads',()))
        if 'parent' in script:preloads[path].add(script['parent'])
        for inner_path in script.get('inner_classes',{}).values():
            preloads[path].add(inner_path)
        edges[path].update(preloads[path])
    for path,scene in raw['scenes'].items():
        for item in scene['nodes']:
            for field in ('script','instance'):
                if item.get(field):edges[path].add(item[field])
            for key,value in item['props']:
                edges[path].update(value_paths(value))
        preloads[path].update(edges[path])
    # Serialized references usually carry canonical paths. Imported resources
    # and aliases supplied by the reader may also use the stable Godot UID.
    if aliases:
        for path in edges:
            edges[path]={aliases.get(key,key) for key in edges[path]}
            if path in preloads:
                preloads[path]={aliases.get(key,key) for key in preloads[path]}
    def closure(roots):
        todo=list(roots)
        found=set()
        while todo:
            key=todo.pop()
            if key in found:continue
            check(key in edges,'MISSING_RESOURCE','project',key)
            found.add(key);todo.extend(edges[key]-found)
        return found
    entry=aliases.get(raw['project']['entry'],raw['project']['entry'])
    # A declared script class can be constructed synchronously by name.
    # Keep only its linked constructor and startup dependencies.
    for script in raw.get('resourceScope',{}).get('dynamicClasses',()):
        check(script in raw['scripts'],'CLASS_SCOPE',script,'not an imported project class')
        edges[entry].add(script)
    roots=[entry,*(a['path'] for a in raw.get('autoloads',())),*extra_roots]
    start=closure(aliases.get(path,path) for path in roots)
    optional=set(edges) if keep_all else {aliases.get(path,path) for path in raw.get('optional',())}
    # A request inside a late scene may itself name a late scene. Treat
    # these as release roots without folding either into the startup closure.
    all_used=start|closure(optional)
    while True:
        added=closure({edge['path'] for script in threaded if script in all_used
                       for edge in threaded[script] if edge['path'] not in all_used})
        if not added:break
        all_used.update(added)
    # Dependencies are logical keys. Several keys may share a single PNG payload.
    # Cycles between later change_scene_to_file calls are legitimate.
    graph={}
    for k in sorted(all_used):
        graph[k]=dict(kind=resources.get(k,'GDScript'),dependencies=sorted(edges[k]),
                      startup=k in start,preloads=sorted(preloads.get(k,())))
        if k in threaded:
            graph[k]['threaded']=sorted(threaded[k],key=lambda edge:(edge['path'],edge['where'],edge['operation']))
        if dynamic and k in dynamic:
            graph[k]['dynamic']=sorted(dynamic[k],key=lambda site:(site['where'],site['operation']))
    return graph
