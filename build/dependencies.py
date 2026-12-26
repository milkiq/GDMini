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


def references(rows,resource_settings=None,resource_scope=None,*,scripts_only=False,discover=False):
    """Yield (script, location, resource key, use) for direct loads and preloads."""
    for row in rows:
        path=row['path']
        constants={}
        line=0
        for e in row['events']:
            op=e['op']
            if op=='write_newline':line=e['line']
            loc=f'{path}:{line}'
            if op in ('write_call','write_call_async','write_type_test','write_cast'):
                # A typed field whose value is not serialized may still call
                # another script. Link the actual receiver/cast class in the
                # compiler event, without sweeping unrelated annotations.
                target=e.get('base',{}).get('t','') if op.startswith('write_call') else e.get('type','')
                if target.startswith('script:') and target[7:]!=path:
                    yield path,loc,valid_path(target[7:],loc),'script_ref'
            if op=='add_or_get_constant':
                c=e['constant'];constants[e['out']]=c
                if 'resource' in c and not scripts_only:yield path,loc,valid_path(c['resource'],loc),'preload'
                if c.get('t')=='Object' and 'script' in c and c['script']!=path:
                    yield path,loc,valid_path(c['script'],loc),'script_ref'
            elif op in ('write_call_method_bind','write_call_method_bind_validated','write_call_gdscript_utility'):
                if scripts_only:continue
                method=e.get('method',{})
                if op=='write_call_gdscript_utility':
                    if e['function']!='load':continue
                    usage='load'
                elif (method['class']=='ResourceLoader' and method['name'] in ('load',*THREADED)) or (
                        method['class']=='SceneTree' and method['name']=='change_scene_to_file'):
                    usage=method['name']
                else:continue
                a=e['arguments'][0] if e['arguments'] else {}
                if e.get('resource_settings'):
                    check(usage=='load' and a.get('m') in ('arg','local','temp'),'RESOURCE_LITERAL',loc,usage)
                    for setting in e['resource_settings']:
                        check(resource_settings and setting in resource_settings,'PROJECT_SETTING',loc,setting)
                        yield path,loc,valid_path(resource_settings[setting],loc),usage
                    continue
                literal=constants.get(a.get('i'),{}) if a.get('m')=='const' else {}
                if discover and literal.get('t') not in ('String','StringName'):
                    # Discovery records these sites separately. Only follow proven edges.
                    continue
                if usage=='load' and resource_scope and a.get('m') in ('local','arg','member','temp'):
                    for key in resource_scope['resources']:
                        yield path,loc,valid_path(key,loc),'scoped_load'
                    continue
                check(literal.get('t') in ('String','StringName'),'RESOURCE_LITERAL',loc,usage,
                      'a static resource key is required for this loading operation')
                yield path,loc,valid_path(literal.get('v'),loc),usage


def value_paths(value):
    if not isinstance(value,dict):return
    if 'path' in value:yield value['path']
    if value.get('k')=='Array':
        for child in value['v']:yield from value_paths(child)
    if value.get('k')=='Dictionary':
        for _,child in value['v']:yield from value_paths(child)
    if value.get('k')=='Libraries':
        for _,path in value['v']:yield path

def dependencies(raw,rows):
    aliases=raw['aliases']
    resources={**{p:'PackedScene' for p in raw['scenes']},**{p:'Texture2D' for p in raw['textures']}}
    resources.update({p:'RectangleShape2D' for p in raw.get('rectangles',{})})
    for k,spec in raw.get('catalog',{}).items():
        check(k not in resources and k not in raw['scripts'],'RESOURCE_CONFLICT',k,spec['kind'])
        resources[k]=spec['kind']
    edges={p:set() for p in (*resources,*raw['scripts'])}
    preloads=defaultdict(set)
    threaded=defaultdict(list)
    for k,spec in raw.get('catalog',{}).items():
        edges[k].update(spec.get('dependencies',()))
        preloads[k].update(edges[k])
    for key,image in raw['textures'].items():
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
    for script,loc,literal,usage in references(rows,raw.get('resourceSettings'),raw.get('resourceScope')):
        key=aliases.get(literal,literal)
        if usage=='script_ref':
            check(key in raw['scripts'],'MISSING_SCRIPT',loc,literal)
            edges[script].add(key);preloads[script].add(key)
            continue
        check(key in resources,'MISSING_RESOURCE',loc,literal)
        if usage=='change_scene_to_file':check(resources[key]=='PackedScene','SCENE_TYPE',loc,key)
        if usage in THREADED:
            threaded[script].append(dict(path=key,where=loc,operation=usage))
            continue
        edges[script].add(key)
        if usage=='preload':preloads[script].add(key)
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
    def closure(roots):
        todo=list(roots)
        found=set()
        while todo:
            key=todo.pop()
            if key in found:continue
            check(key in edges,'MISSING_RESOURCE','project',key)
            found.add(key);todo.extend(edges[key]-found)
        return found
    entry=raw['project']['entry']
    # A declared script class can be constructed synchronously by name.
    # Keep only its linked constructor and startup dependencies.
    for script in raw.get('resourceScope',{}).get('dynamicClasses',()):
        check(script in raw['scripts'],'CLASS_SCOPE',script,'not an imported project class')
        edges[entry].add(script)
    roots=[entry,*(a['path'] for a in raw['autoloads'])]
    start=closure(roots)
    optional=set(raw['optional'])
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
    return graph
