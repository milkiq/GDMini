"""Finite resource settings and guarded data flow into runtime loads.

A trusted editor project can point to assets via ProjectSettings. Only literal
queries in live bytecode can request a setting. Both readers must agree that
it names an existing project asset. The build and the game then use exactly
the same finite path set. Unknown load operands still fail closed.
"""
from collections import defaultdict
import re
from source import check
from dependencies import valid_path

_SETTING=re.compile(r'[A-Za-z0-9_-]+(?:/[A-Za-z0-9_-]+)+\Z')
_BIND=('write_call_method_bind','write_call_method_bind_validated')
_FIELDS=('target','variable','dst','address')
_ASSETS={'tscn','scn','tres','res','png','webp','jpg','jpeg','svg','wav','ogg','mp3','po'}
BINARY_DATA=('.bin','.zip','.gz','.gzip','.zlib','.deflate','.fastlz','.gcpf')
_TEXT={'json','txt','csv','cfg','ini','xml','dat','md','yaml','yml'}|{ext[1:] for ext in BINARY_DATA}

def text_path(key):
    return isinstance(key,str) and key.startswith('res://') and key.rpartition('.')[2].lower() in _TEXT

def data_path(key,where):
    valid_path(key,where)
    check(text_path(key) and not any(c in key[6:] for c in ':*?<>|"') and not any(ord(c)<32 for c in key),
          'FILE_PATH',where,key,'expected a canonical res:// data file path')
    return key

def resource_scope(spec):
    """Separate ResourceLoader assets from FileAccess text, never code or a glob."""
    where='gdmini.resources.json'
    check(isinstance(spec,dict) and set(spec)<={'version','resources','dataFiles','includeLinked','dynamicMethods',
                                              'dynamicProperties','scriptMetadata','dynamicClasses'}
          and type(spec.get('version')) is int and spec['version']==1
          and type(spec.get('includeLinked',False)) is bool and type(spec.get('resources',[])) is list
          and type(spec.get('dataFiles',[])) is list and (spec.get('resources') or spec.get('dataFiles')
          or 'dynamicMethods' in spec or 'dynamicProperties' in spec),
          'RESOURCE_SCOPE',where,'expected version 1 and resources, dataFiles or a reflection declaration')
    keys=set()
    for key in spec.get('resources',[]):
        valid_path(key,where)
        check(key not in keys,'RESOURCE_SCOPE',where,key,'duplicate path')
        if key.startswith('uid://'):
            check(re.fullmatch(r'uid://[a-z0-9]+',key),'RESOURCE_SCOPE',where,key,'invalid resource UID')
        else:
            tail=key[6:]
            check(not any(x in tail for x in ':*?<>|"') and not any(ord(x)<32 for x in tail)
                  and '.' in tail and tail.rsplit('.',1)[-1].lower() in _ASSETS,
                  'RESOURCE_SCOPE',where,key,'only project data resources are allowed')
        keys.add(key)
    result=dict(version=1,resources=sorted(keys),includeLinked=spec.get('includeLinked',False))
    if 'dataFiles' in spec:
        paths=[data_path(key,where) for key in spec['dataFiles']]
        check(len(paths)==len(set(paths)),'RESOURCE_SCOPE',where,'duplicate dataFiles path')
        result['dataFiles']=sorted(paths)
    if 'dynamicMethods' in spec:
        from registry import symbol
        names=spec['dynamicMethods']
        check(type(names) is list and all(type(n) is str for n in names) and len(set(names))==len(names),
              'METHOD_SCOPE',where,'expected unique dynamic method names')
        for name in names:symbol(name,where)
        result['dynamicMethods']=sorted(names)
    if 'dynamicProperties' in spec:
        from registry import symbol
        def properties(fields):
            check(type(fields) is list and all(type(n) is str for n in fields) and len(set(fields))==len(fields),
                  'PROPERTY_SCOPE',where,'expected unique dynamic property names')
            for field in fields:symbol(field,where)
            return sorted(fields)
        entries=spec['dynamicProperties']
        if isinstance(entries,dict):
            by_path={}
            for path,fields in entries.items():
                valid_path(path,where)
                check(path.startswith('res://') and path.endswith('.gd') and fields and
                      not any(c in path[6:] for c in ':*?<>|"'),
                      'PROPERTY_SCOPE',where,path,'expected a linked script and a nonempty list')
                by_path[path]=properties(fields)
            result['dynamicProperties']=dict(sorted(by_path.items()))
        else:result['dynamicProperties']=properties(entries)
    if 'scriptMetadata' in spec:
        check(type(spec['scriptMetadata']) is bool and all(key in result for key in ('dynamicMethods','dynamicProperties')),
              'METADATA_SCOPE',where,'scriptMetadata requires explicit method and property lists')
        result['scriptMetadata']=spec['scriptMetadata']
    if 'dynamicClasses' in spec:
        paths=spec['dynamicClasses']
        check(result.get('scriptMetadata') and type(paths) is list and
              all(type(p) is str and p.startswith('res://') and p.endswith('.gd') for p in paths) and
              len(set(paths))==len(paths),'CLASS_SCOPE',where,'expected distinct linked GDScript paths and scriptMetadata')
        for path in paths:valid_path(path,where)
        result['dynamicClasses']=sorted(paths)
    return result

def scoped_operand(reg,source,where):
    check(reg.resource_scope and reg.resource_scope['resources'] and source['type'] in ('String','StringName','Variant'),
          'RESOURCE_LITERAL',where,'load','expected a declared resource scope')
    reg.scoped_loads.add(where)
    return dict(kind='scoped_path',source=source,type='String')

def _literal(address,constants):
    literal=constants.get(address.get('i'),{}) if address.get('m')=='const' else {}
    return literal.get('v') if literal.get('t') in ('String','StringName') else None

def _query(e,constants):
    if e['op'] not in _BIND or e['method']['class']!='ProjectSettings' or e['method']['name'] not in (
            'get_setting','has_setting','get_setting_with_override','get_setting_with_override_and_custom_features') or not e['arguments']:return None
    base=e['base']
    if base['m']!='const' or constants.get(base['i'])!={'t':'Object','singleton':'ProjectSettings'}:return None
    key=_literal(e['arguments'][0],constants)
    if isinstance(key,str) and _SETTING.fullmatch(key):return key
    return None

def _wrapper(row):
    """Recognize a pure static accessor with a single formatted key.

    The entire body must match has_setting(prefix % arg), get_setting of
    the identical key, or a fallback parameter. The body is still linked
    and executed normally, including both ClassDB signature checks.
    """
    events=row['events']
    if not events[0].get('static'):return None
    params=[e for e in events if e['op']=='add_parameter']
    if len(params)!=2 or params[0]['type']!='String':return None
    constants={};body=[];templates=[]
    for e in events:
        op=e['op']
        if op=='add_or_get_constant':
            constants[e['out']]=e['constant']
        if op.startswith('write_') and op not in ('write_start','write_newline','write_end'):body.append(e)
        if op=='write_binary_operator':
            key=_literal(e['left_operand'],constants)
            if not (e['operator']=='%' and isinstance(key,str) and key.endswith('/%s')
                    and _SETTING.fullmatch(key[:-2]+'key') and _address(e['right_operand'])==('arg',params[0]['out'])):
                return None
            templates.append(key[:-2])
        if op in _BIND:
            if e['base']['m']!='const' or constants.get(e['base']['i'])!={'t':'Object','singleton':'ProjectSettings'}:
                return None
    if len(body)!=9 or len(templates)!=2 or templates[0]!=templates[1]:return None
    first,has,branch,second,get,success,otherwise,fallback,end=body
    if [e['op'] for e in (first,branch,second,success,otherwise,fallback,end)]!=[
            'write_binary_operator','write_if','write_binary_operator','write_return',
            'write_else','write_return','write_endif']:return None
    for call,method,fmt in ((has,'has_setting',first),(get,'get_setting',second)):
        if (call['op'] not in _BIND or call['method']['class']!='ProjectSettings' or
            call['method']['name']!=method or call['arguments']!=[fmt['target']]):return None
    if (branch['condition']!=has['target'] or success['return_value']!=get['target'] or
            _address(fallback['return_value'])!=('arg',params[1]['out'])):return None
    return templates[0]

def wrappers(records):
    result={}
    for row in records:
        prefix=_wrapper(row)
        if prefix:result[row['path'],row['events'][0]['function_name']]=prefix
    return result

def _wrapper_call(e,constants,helpers):
    if e['op']!='write_call' or e['base']['m']!='const' or len(e['arguments'])!=2:return None,None
    script=constants.get(e['base']['i'],{}).get('script')
    target=(script,e['function_name'])
    if target not in helpers:return None,None
    suffix=_literal(e['arguments'][0],constants)
    if not isinstance(suffix,str) or not _SETTING.fullmatch(helpers[target]+suffix):return target,None
    return target,helpers[target]+suffix

def requested_settings(records,queries=None):
    helpers=wrappers(records)
    result=set()
    for row in records:
        constants={}
        for e in row['events']:
            if e['op']=='add_or_get_constant':constants[e['out']]=e['constant']
            key=_query(e,constants)
            if key:result.add(key)
            target,key=_wrapper_call(e,constants,helpers)
            if key:result.add(key)
            if target and queries is not None:queries[target].add(key)
    return result

def verified_wrappers(scene,records):
    linked=set(scene.get('resourceSettings',{}))|set(scene.get('missingResourceSettings',()))
    if not linked:return {}
    queries=defaultdict(set)
    requested_settings(records,queries)
    return {target:sorted(keys) for target,keys in queries.items() if keys and keys<=linked}

def validated_settings(scene):
    settings=scene.get('resourceSettings',{})
    for key,path in settings.items():
        check(_SETTING.fullmatch(key),'PROJECT_SETTING','project.godot',key)
        valid_path(path,'project.godot/'+key)
    return settings

def configured_operand(reg,e,operand,loc):
    keys=e.get('resource_settings',[])
    check(keys and operand['type'] in ('String','StringName','Variant')
          and all(k in reg.resource_settings for k in keys),'RESOURCE_LITERAL',loc,'load')
    paths=sorted({reg.resource_settings[k] for k in keys})
    resolved=[reg.aliases.get(path,path) for path in paths]
    check(all(key in reg.scene_types for key in resolved),'MISSING_RESOURCE',loc,str(paths))
    choices={reg.scene_types[key] for key in resolved}
    ty=next(iter(choices)) if len(choices)==1 else 'Resource'
    src=dict(kind='collection',type='String',helper='checkedResourcePath',
             args=[operand,*(dict(kind='literal',type='String',value=key) for key in paths)])
    return src,ty,resolved

def _address(value):
    if isinstance(value,dict) and value.get('m') in ('arg','local','temp'):
        return value['m'],value['i']
    return None

def _flow(row,settings,params,helpers):
    values={};constants={};uses={};calls=[]
    arg=0;tests={};branches=[]
    for index,e in enumerate(row['events']):
        op=e['op']
        if op=='add_or_get_constant':constants[e['out']]=e['constant']
        if op in ('add_temporary','add_local'):
            values.pop(('temp' if op=='add_temporary' else 'local',e['out']),None)
            if op=='add_temporary':tests.pop(('temp',e['out']),None)
        if op=='add_parameter':
            if arg in params:values['arg',e['out']]=params[arg]
            arg+=1
        if op in ('write_set','write_set_named'):continue
        source=None
        if op in ('write_assign','write_assign_with_conversion'):
            source=values.get(_address(e['source']))
        if op in _BIND and e['method']['name']=='get_setting':
            key=_query(e,constants)
            if key in settings:source=frozenset((key,))
        if op=='write_call':
            _,key=_wrapper_call(e,constants,helpers)
            if key in settings:source=frozenset((key,))
        # A linked existing asset in the startup dependency graph will pass
        # ResourceLoader.exists. Preserve only facts from before such a guard.
        predicate=None
        if (op in _BIND and (e['method']['class'],e['method']['name'])==('ResourceLoader','exists')
                and e['base']['m']=='const' and constants.get(e['base']['i'])=={'t':'Object','singleton':'ResourceLoader'}
                and len(e['arguments'])==1 and values.get(_address(e['arguments'][0]))):
            predicate=True
        if op=='write_unary_operator' and e['operator']=='not' and _address(e['left_operand']) in tests:
            predicate=not tests[_address(e['left_operand'])]
        if op=='write_if':
            branches.append(dict(values) if tests.get(_address(e['condition'])) is False else None)
        if op=='write_else' and branches:branches[-1]=None
        if op in ('write_call_self','write_call_self_async'):
            for i,address in enumerate(e['arguments']):
                calls.append((e['function_name'],i,values.get(_address(address))))
        if (op=='write_call_gdscript_utility' and e['function']=='load') or (
                op in _BIND and (e['method']['class'],e['method']['name'])==('ResourceLoader','load')):
            paths=values.get(_address(e['arguments'][0])) if e['arguments'] else None
            if paths:uses[index]=sorted(paths)
        for field in _FIELDS:
            dst=_address(e.get(field))
            if not dst:continue
            values.pop(dst,None)
            tests.pop(dst,None)
            if predicate is not None and field=='target':tests[dst]=predicate
            if source and field=='target':values[dst]=source
        # Never use facts created in one arm to justify a subsequent load.
        if op in ('write_else','write_endif','write_endfor','write_endwhile','write_end_ternary',
                  'write_end_and','write_end_or'):
            tests.clear();values.clear()
            if op=='write_endif' and branches:
                saved=branches.pop()
                if saved:values.update((k,v) for k,v in saved.items() if k[0]!='temp')
    return uses,calls

def bind_loads(scene,records):
    """Only local copies and a direct self call can forward a setting key.

    A runtime check protects calls from serialized signals or JS entry points
    which do not participate in the compiler's argument flow.
    """
    settings=validated_settings(scene)
    if not settings:return records
    helpers=wrappers(records)
    forwarded=defaultdict(list)
    for row in records:
        for name,i,keys in _flow(row,settings,{},helpers)[1]:
            forwarded[row['path'],name,i].append(keys)
    parameters=defaultdict(dict)
    for (path,name,i),values in forwarded.items():
        if values and all(values):parameters[path,name][i]=frozenset().union(*values)
    result=[]
    for row in records:
        args=parameters[row['path'],row['events'][0]['function_name']]
        uses,_=_flow(row,settings,args,helpers)
        if not uses:result.append(row);continue
        events=[dict(e,resource_settings=uses[i]) if i in uses else e for i,e in enumerate(row['events'])]
        result.append(dict(row,events=events))
    return result

def verify_loads(scene,records):
    """Annotations are derived facts, not capabilities supplied by a caller."""
    if not scene.get('resourceSettings'):return
    plain=[dict(r,events=[{k:v for k,v in e.items() if k!='resource_settings'}
                           if 'resource_settings' in e else e for e in r['events']]) for r in records]
    for row,expected in zip(records,bind_loads(scene,plain)):
        line=0
        for actual,derived in zip(row['events'],expected['events']):
            if actual['op']=='write_newline':line=actual['line']
            where=f"{row['path']}:{line}"
            check(all(k in scene['resourceSettings'] for k in actual.get('resource_settings',())),
                  'PROJECT_SETTING',where,'unlinked project resource')
            check(actual.get('resource_settings')==derived.get('resource_settings'),
                  'RESOURCE_LITERAL',where,'load','inconsistent resource provenance')
