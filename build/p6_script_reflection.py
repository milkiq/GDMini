"""Opt-in metadata projection for declared fields and script methods only."""
from source import check
from registry import symbol
from p6_script_methods import method_name

_KEYS={'name','type','class_name','hint','hint_string','usage'}
_SHAPE={'name','args','default_args','flags','id','hash','return'}
ACTIONS={'get':'get','set':'set','has_signal':'hasSignal','get_method_list':'methods','get_property_list':'properties'}

def _property(row):
    return (isinstance(row,dict) and set(row)==_KEYS and all(type(row[key]) is str
            for key in ('name','class_name','hint_string')) and all(type(row[key]) is int and 0<=row[key]<2**32
            for key in ('type','hint','usage')))

def _method(row):
    return (isinstance(row,dict) and set(row)==_SHAPE and type(row['name']) is str
            and all(type(row[key]) is int for key in ('flags','id','hash'))
            and _property(row['return']) and isinstance(row['args'],list) and all(map(_property,row['args']))
            and isinstance(row['default_args'],list) and all(v is None or type(v) in (bool,str)
            or type(v) is int and abs(v)<2**53 or type(v) is float and abs(v)<float('inf')
            for v in row['default_args']))

def table(reg):
    if reg.dynamic_properties is None:return None
    scoped=isinstance(reg.dynamic_properties,dict)
    expected=({(path,name) for path,names in reg.dynamic_properties.items() for name in names}
              if scoped else {(None,name) for name in reg.dynamic_properties})
    methods=set(reg.dynamic_methods) if reg.script_metadata else set()
    seen=set()
    result=[]
    for path,spec in sorted(reg.scripts.items()):
        allowed=set(reg.dynamic_properties.get(path,[]) if scoped else reg.dynamic_properties)
        fields=spec.get('property_metadata',[])
        rows=spec.get('method_metadata',[])
        check(isinstance(fields,list) and all(map(_property,fields)) and
              isinstance(rows,list) and all(map(_method,rows)),'METADATA_SCOPE',path,'invalid metadata descriptor')
        keys=[row['name'] for row in fields]
        names=[row['name'] for row in rows]
        check(len(set(keys))==len(keys) and set(keys)==allowed.intersection(spec['fields']),
              'PROPERTY_SCOPE',path,'metadata does not match declared fields')
        check(len(set(names))==len(names) and set(names)==methods.intersection(spec['methods']),
              'METADATA_SCOPE',path,'metadata does not match declared methods')
        for row in fields:
            symbol(row['name'],path)
            check(row['type'] in (0,1,2,3,4,21,22,27,28) and row['usage']&4096 and
                  not (row['type'] in (27,28) and row['hint']!=0),
                  'PROPERTY_SCOPE',path,row['name'],'only untyped containers and scalar properties')
        for row in rows:
            symbol(row['name'],path)
            check(len(row['args'])==reg.signatures(path)[row['name']] and
                  len(row['default_args'])==spec.get('optional',{}).get(row['name'],0),
                  'METADATA_SCOPE',path,row['name'],'method signature disagreement')
        seen.update((path if scoped else None,key) for key in keys)
        signals=set(spec.get('signals',()))
        if reg.script_metadata:
            for owner in reg.lineage(spec['base']):
                signals.update(s['name'] for s in reg.native[owner].get('signals',()))
        if fields or rows or reg.script_metadata:
            result.append(dict(path=path,fields=fields,methods=rows,signals=sorted(signals)))
    check(expected==seen,'PROPERTY_SCOPE','gdmini.resources.json',','.join(
              ((path+'::') if path else '')+name for path,name in sorted(expected-seen)),
          'no linked script declares these properties')
    return result

def operation(reg,event,base,args,events,index,where):
    method=method_name(event)
    if method not in ACTIONS or reg.dynamic_properties is None:return None
    if base['type']!='Variant' and 'Object' not in reg.lineage(base['type']):return None
    data=method in ('get','set')
    if data:
        if not args or args[0]['kind']=='literal':return None
        if base['type']=='Variant' and method=='get' and (len(args)!=1 or args[0]['type']=='int'):return None
        if base['type']=='Variant' and method=='set' and args[0]['type']=='int':return None
    elif not reg.script_metadata:return None
    api=next(m for m in reg.native['Object']['methods'] if m['name']==method)
    if 'method' in event:
        desc=event['method']
        check(desc['signature']==api['hash'] and desc['argc']==len(api.get('arguments',[])),
              'SIGNATURE',where,'Object.'+method)
    check(len(args)==len(api.get('arguments',[])),'ARGC',where,'Object.'+method)
    if args:check(args[0]['type'] in ('String','StringName','Variant'),'PROPERTY_SCOPE',where,method)
    if method in ('get_method_list','get_property_list'):
        # The scope is a projected interface. A full object metadata snapshot
        # (e.g. taking its size, retaining it or indexing into it) is not one.
        following=next((e for e in events[index+1:] if e['op'] not in ('pop_temporary','is_local_dirty')),{})
        check(following.get('op')=='write_for_list_assignment' and following['list']==event['target']
              and event['target']['m']=='temp','METADATA_SCOPE',where,method,'direct enumeration required')
    reg.feature('script_reflection',where)
    reg.metadata_sites.add(where+'::'+method)
    return dict(kind='script_reflection',action=ACTIONS[method],args=[base,*args],
                type={'get':'Variant','set':'Variant' if base['type']=='Variant' else 'Nil',
                      'has_signal':'bool'}.get(method,'Array[Dictionary]'))
