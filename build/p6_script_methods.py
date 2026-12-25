"""Explicitly bounded script reflection. Never call a JS property by unchecked input."""
from source import check

METHODS={'call':'invoke','callv':'invokeArray','call_deferred':'deferCall','has_method':'has'}
SCALARS=('Variant','String','StringName','int','float','bool','Array','Dictionary')

def table(reg):
    if reg.dynamic_methods is None:return None
    result=[]
    for key in reg.dynamic_methods:
        choices=[]
        for path,spec in sorted(reg.scripts.items(),key=lambda kv:(-len(list(reg.parents(kv[0]))),kv[0])):
            if key not in reg.parameters[path] or key in spec.get('statics',()):continue
            params=reg.parameters[path][key]
            for t in params:
                check(t in SCALARS or reg.script(t) or t in reg.classes and 'Node' in reg.lineage(t),
                      'METHOD_SCOPE',path,key,'unsupported reflected argument '+t)
                if t in reg.classes:reg.use(t,path+'::'+key)
            choices.append(dict(path=path,params=params,required=len(params)-reg.optional[path][key],
                                suspends=(path,key) in reg.coroutines))
        check(choices,'METHOD_SCOPE','gdmini.resources.json',key,'no linked instance method matches the declaration')
        result.append(dict(name=key,choices=choices))
    return result

def method_name(event):
    if event['op'] in ('write_call','write_call_async'):return event['function_name']
    if event['op'] in ('write_call_method_bind','write_call_method_bind_validated') and event['method']['class']=='Object':
        return event['method']['name']
    return None

def reflective(reg,event,receiver,args,where,awaited):
    method=method_name(event)
    if method not in METHODS or receiver.get('type') in ('Callable','Signal') or not args:return None
    if args[0]['kind']=='literal':return None
    if 'method' in event:
        desc=event['method']
        api=next((m for m in reg.native['Object']['methods'] if m['name']==method),None)
        check(api and desc['signature']==api['hash'] and desc['argc']==len(api.get('arguments',[])),
              'SIGNATURE',where,'Object.'+method)
    check(args[0]['type'] in ('String','StringName','Variant'),'METHOD_SCOPE',where,method)
    check(receiver['type']=='Variant' or 'Object' in reg.lineage(receiver['type']),'METHOD_SCOPE',where,method)
    if method=='callv':
        check(len(args)==2 and (args[1]['type'] in ('Variant','Array') or args[1]['type'].startswith('Array[')),
              'ARGC',where,method)
    if method=='has_method':check(len(args)==1,'ARGC',where,method)
    if method in ('call','callv') and not awaited and event['target']['m']!='nil':
        check(not any(name in reg.dynamic_methods for _,name in reg.coroutines),'MISSING_AWAIT',where,method)
    reg.feature('script_methods',where)
    return dict(kind='scoped_method',action=METHODS[method],type='bool' if method=='has_method' else 'Variant',
                args=[receiver,*args],targets=reg.dynamic_methods)
