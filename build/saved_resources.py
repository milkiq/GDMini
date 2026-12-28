"""Bind writable Resource paths and their complete field types from Recorder events."""
import re
from audio_storage_bindings import user_path
from registry import symbol
from source import check

_DATA = set(('bool int float String StringName NodePath Vector2 Vector2i Vector3 Vector3i Vector4 '
             'Vector4i Color Rect2 Rect2i Transform2D Quaternion Basis Transform3D Projection AABB Plane '
             'Array Dictionary PackedByteArray PackedInt32Array PackedInt64Array PackedFloat32Array '
             'PackedFloat64Array PackedStringArray PackedVector2Array PackedVector3Array '
             'PackedColorArray PackedVector4Array').split())
_CALLS = ('write_call_method_bind','write_call_method_bind_validated')
_QUERIES = ('load','exists','has_cached','get_cached_ref','get_resource_type','get_dependencies')


def user_slot(key):
    return isinstance(key,str) and key.startswith('user://') and key.endswith(('.tres','.res'))


def _constant(address,constants):
    spec=constants.get(address.get('i'),{}) if address.get('m')=='const' else {}
    value=spec.get('v')
    if spec.get('t')=='int' and isinstance(value,str) and value.isdecimal() and len(value)<=18:
        return int(value)
    return value


def _call(event):
    if event['op'] in _CALLS:
        method=event['method']
        if method['class']=='ResourceSaver' and method['name']=='save':return 'save'
        if method['class']=='ResourceLoader' and method['name'] in _QUERIES:return method['name']
    if event['op']=='write_call_gdscript_utility' and event['function']=='load':return 'load'


def _paths(row,helpers,returns=None):
    """Prove the fixed parts of a name, never infer paths by inspecting source.

    The two pattern markers are forbidden in literal filenames. Each stands
    for part of a single component, with '?' restricted to decimal integers.
    """
    values={}
    paths={}
    assigned=set()
    repeated=set()
    for e in row['events']:
        for key in ('target','dst','variable','address'):
            dst=e.get(key)
            if isinstance(dst,dict) and dst.get('m')=='local':
                if dst['i'] in assigned:repeated.add(dst['i'])
                assigned.add(dst['i'])
    def read(a):
        return values.get((a.get('m'),a.get('i')))
    def part(a):
        text=read(a)
        return text if text is not None else ('?' if a.get('t')=='int' else '*')
    for i,e in enumerate(row['events']):
        op=e['op']
        if op in ('add_or_get_constant','add_local_constant'):
            c=e['constant']
            if c.get('t') in ('String','StringName') and isinstance(c.get('v'),str):
                # Preserve literal wildcard characters as invalid path input.
                values['const',e['out']]=re.sub(r'[?*]','|',c['v'])
            continue
        if op in ('add_temporary','add_local'):
            values.pop(('temp' if op=='add_temporary' else 'local',e['out']),None)
        if op in ('write_else','write_endif','write_endfor','write_endwhile','write_end_ternary',
                  'write_end_and','write_end_or'):
            values={k:v for k,v in values.items() if k[0]=='const' or k[0]=='local' and k[1] not in repeated}
        args=e.get('arguments',())
        name=_call(e)
        if name and len(args)>int(name=='save'):
            path=read(args[int(name=='save')])
            if user_slot(path):paths[i]=path
        if returns is not None and op=='write_return':
            returns.append(read(e.get('return_value',{})))
        dst=e.get('target',{})
        if not isinstance(dst,dict) or dst.get('m') not in ('local','temp'):continue
        value=None
        if op in ('write_assign','write_assign_with_conversion'):
            value=read(e['source'])
        elif op=='write_binary_operator' and dst.get('t')=='String':
            left,right=e['left_operand'],e['right_operand']
            if e['operator']=='+':
                value=part(left)+part(right)
            elif e['operator']=='%' and read(left) is not None:
                value=re.sub(r'%[0+ -]*\d*(?:\.\d+)?[sdifxX%]',
                             lambda m:'%' if m[0]=='%%' else '?' if m[0][-1] in 'di' else '*',read(left))
        elif op=='write_call_builtin_type' and e.get('type')=='String' and args:
            base=read(e['base'])
            if base is not None and e['method']=='path_join':
                value=base+('' if base.endswith('/') else '/')+part(args[0])
            elif base is not None and e['method']=='format' and len(args)==1:
                value=re.sub(r'\{\w*\}','*',base)
        elif op=='write_call_utility' and e.get('function')=='str':
            value=''.join(map(part,args))
        elif op=='write_call_self':
            value=helpers.get((row['path'],e['function_name']))
        key=dst['m'],dst['i']
        if value is None or len(value)>519:values.pop(key,None)
        else:values[key]=value
    return paths


def slot_helpers(rows):
    """A simple self helper returning a single path template, e.g. slot_path(i)."""
    helpers={}
    for row in rows:
        events=row['events']
        if not events or events[0].get('return_type') not in ('String','Variant'):continue
        if not any(e['op'] in ('add_or_get_constant','add_local_constant') and
                   e['constant'].get('t') in ('String','StringName') and
                   e['constant'].get('v','').startswith('user://') for e in events):continue
        results=[]
        _paths(row,{},results)
        if results and user_slot(results[0]) and len(set(results))==1:
            helpers[row['path'],events[0]['function_name']]=results[0]
    return helpers


def slot_paths(row,helpers):
    return _paths(row,helpers) if any(_call(e) for e in row['events']) else {}


def _overlap(a,b):
    """Disjoint stems or suffixes prove different save families cannot collide."""
    def component(x,y):
        p,*tail=re.split(r'[?*]',x)
        q,*other=re.split(r'[?*]',y)
        if not tail and not other:return x==y
        if not tail:return component(y,x)
        if not other:
            middle=y[len(p):len(y)-len(tail[0])]
            return (len(y)>=len(p)+len(tail[0]) and y.startswith(p) and y.endswith(tail[0])
                    and ('*' in x or re.fullmatch(r'[+-]?[0-9]+',middle)))
        return ((p.startswith(q) or q.startswith(p)) and
                (tail[0].endswith(other[0]) or other[0].endswith(tail[0])))
    left,right=a.split('/'),b.split('/')
    return len(left)==len(right) and all(component(x,y) for x,y in zip(left,right))


def _schema(scripts,root,initializers,required,loc):
    from dependencies import valid_path
    names={s['global_name']:k for k,s in scripts.items() if s.get('global_name')}
    types={}
    todo=[root]
    while todo:
        script=todo.pop()
        if script in types:continue
        info=scripts.get(script)
        check(info and info['base']=='Resource' and 'outer' not in info and not info.get('abstract')
              and script not in required and script.startswith('res://') and script.endswith('.gd'),
              'SAVE_TYPE',loc,script,'a concrete statically typed GDScript Resource with a no-argument constructor is required')
        valid_path(script,loc)
        fields=types[script]=[]
        containers={}
        accessors=set()
        current=script
        parents=set()
        while current:
            check(current not in parents and current in scripts,'SAVE_TYPE',loc,current)
            parents.add(current)
            init=initializers.get(current,())
            if init:accessors.update(init[0].get('accessors',{}))
            for e in init:
                dst=e.get('target',{})
                if dst.get('m')=='member' and e['op'] in ('write_construct_typed_array','write_construct_typed_dictionary'):
                    containers[dst['name']]=dst['t']
            current=scripts[current].get('parent')
        for name in info['exports']:
            name=symbol(name,script)
            ty=info.get('field_types',{}).get(name)
            check(name not in ('script','resource_name','resource_path','resource_scene_unique_id','resource_local_to_scene')
                  and name not in accessors and not any('@'+name+'_'+mode in info.get('methods',()) for mode in ('getter','setter')),
                  'SAVE_FIELD',script,name,'only plain storage fields can be saved')
            def field_type(t,container=False):
                if t in _DATA or (container and t=='Variant'):return t
                child=names.get(t,t[7:] if isinstance(t,str) and t.startswith('script:') else None)
                check(child in scripts and scripts[child]['base']=='Resource','SAVE_FIELD',script,name,
                      'only data and statically linked Resource fields can be saved')
                todo.append(child)
                return 'script:'+child
            # Godot's property list may report only Array/Dictionary. The
            # implicit constructor supplies the element and key declarations.
            tag=containers.get(name,ty)
            if isinstance(tag,str) and tag.startswith(('Array[','Dictionary[')):
                family=tag.split('[',1)[0]
                check(ty in (family,tag) and tag.endswith(']'),'SAVE_FIELD',script,name)
                parts=[field_type(t.strip(),True) for t in tag[len(family)+1:-1].split(',')]
                check(len(parts)==(1 if family=='Array' else 2) and (family=='Array' or not parts[0].startswith('script:')),
                      'SAVE_FIELD',script,name,'Resource dictionary keys are not supported')
                ty=family+'['+','.join(parts)+']'
            else:ty=field_type(ty)
            fields.append([name,ty])
    fields=types.pop(root)
    return [root,fields]+([sorted(types.items())] if types else [])


def link_slots(raw,records,helpers=None):
    if not isinstance(records,(list,tuple)):records=list(records)
    slots={}
    schemas={}
    initializers={}
    required=set()
    reads=[]
    if helpers is None:helpers=slot_helpers(records)
    for row in records:
        events=row['events']
        if not events:continue
        if events[0].get('function_name')=='@implicit_new':initializers[row['path']]=events
        if events[0].get('function_name')=='_init' and any(e['op']=='add_parameter' and not e.get('is_optional') for e in events):
            required.add(row['path'])
    for row in records:
        paths=slot_paths(row,helpers)
        constants={}
        line=0
        for index,e in enumerate(row['events']):
            op=e['op']
            if op in ('add_or_get_constant','add_local_constant'):
                constants[e['out']]=e['constant']
            if op=='write_newline':line=e['line']
            name=_call(e)
            if name not in ('load','save'):continue
            args=e['arguments']
            loc=f"{row['path']}:{line}"
            path=paths.get(index)
            if name=='load' and path is None:continue
            check(path,'SAVE_PATH',loc,str(path),'expected a fixed user:// prefix and .tres or .res extension')
            user_path(re.sub(r'[?*]','0',path),loc)
            check(all(len(re.findall(r'[?*]',part))<=1 for part in path.split('/')),
                  'SAVE_PATH',loc,path,'use at most one substitution per path component')
            if name=='save':
                declared=args[0].get('t','')
                check(isinstance(declared,str) and declared.startswith('script:'),'SAVE_TYPE',loc,declared)
                script=declared[7:]
                if script not in schemas:
                    schemas[script]=_schema(raw['scripts'],script,initializers,required,loc)
                flags=_constant(args[2],constants) if len(args)>2 else 0
                check(type(flags)==int and not flags & ~12,'SAVE_FLAGS',loc,str(flags),'supported flags are CHANGE_PATH and OMIT_EDITOR_PROPERTIES')
                check(all(slot[1]==script or not _overlap(path,key) for key,slot in slots.items()),
                      'SAVE_TYPE',loc,path,'overlapping save slots must have the same script type')
                slots[path]=[path,*schemas[script]]
            else:
                mode=_constant(args[2],constants) if len(args)>2 else 1
                check(type(mode)==int and mode in (0,1,3),'CACHE_MODE',loc,str(mode))
                hint=_constant(args[1],constants) if len(args)>1 else ''
                check(hint in ('','Resource'),'RESOURCE_HINT',loc,str(hint))
                reads.append((loc,path))
    for loc,path in reads:
        check(any(_overlap(path,key) for key in slots),'SAVE_UNBOUND',loc,path,'expected a typed ResourceSaver.save call for this slot')
    return dict(sorted(slots.items()))
