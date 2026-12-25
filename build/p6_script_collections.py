"""Validate typed container shapes before choosing direct Array/Dictionary helpers."""
from source import check

KEYS=('String','StringName','bool','int')
VALUES=(*KEYS,'NodePath','float','Color','Vector2','Vector2i','Rect2','Rect2i','Variant','Callable','Signal','Array','Dictionary')

def family(ty):
    return ty.split('[',1)[0] if ty in ('Array','Dictionary') or ty.startswith(('Array[','Dictionary[')) else None

def value_type(reg,ty):
    return ty in VALUES or ty in reg.classes or bool(reg.script(ty))

def element_types(reg,ty,loc):
    if ty in ('Array','Dictionary'):return ('int' if ty=='Array' else 'Variant'),'Variant'
    key='int'
    if ty.startswith('Array[') and ty.endswith(']'):value=ty[6:-1]
    else:
        parts=ty[11:-1].split(',') if ty.startswith('Dictionary[') and ty.endswith(']') else []
        check(len(parts)==2 and parts[0] in (*KEYS,'Variant'),'DICTIONARY_KEY',loc,ty)
        key,value=parts
    check(value_type(reg,value),'COLLECTION_TYPE',loc,ty)
    return key,value

def assignable(reg,ty,arg,loc):
    actual=arg['type']
    known=ty in ('Variant',actual) or ty in reg.lineage(actual)
    if reg.script(actual):known|=ty.startswith('script:') and ty[7:] in reg.parents(actual[7:])
    known|=actual=='Nil' and 'Object' in reg.lineage(ty)
    known|=ty in ('Array','Dictionary') and family(actual)==ty
    known|={actual,ty}=={'String','StringName'} or actual=='int' and ty=='float'
    check(known,'COLLECTION_VALUE',loc,actual+' -> '+ty)

def check_key(reg,ty,arg,loc):
    if ty=='Variant' and (arg['type']=='Variant' or family(arg['type'])):return # checked by dictionary operations
    check(arg['type'] in KEYS,'DICTIONARY_KEY',loc,arg['type'])
    assignable(reg,ty,arg,loc)

def construct(reg,event,args,loc):
    op=event['op']
    if op=='write_construct_typed_array':ty='Array['+event['element_type']+']'
    elif op=='write_construct_typed_dictionary':ty='Dictionary['+event['key_type']+','+event['value_type']+']'
    else:ty={'write_construct_array':'Array','write_construct_dictionary':'Dictionary'}.get(op,event.get('type'))
    check(event['target']['t'] in (ty,'Variant') and (op!='write_construct' or not args),
          'COLLECTION_CONSTRUCT',loc,str(ty))
    key,value=element_types(reg,ty,loc)
    is_dict=family(ty)=='Dictionary'
    if is_dict:
        check(len(args)%2==0,'DICTIONARY_PAIRS',loc,ty)
        for arg in args[::2]:check_key(reg,key,arg,loc)
    for arg in (args[1::2] if is_dict else args):assignable(reg,value,arg,loc)
    reg.feature('collections',loc)
    return dict(kind='dictionary' if is_dict else 'array',type=ty,args=args)

def access(reg,base,index,loc,value=None):
    key,element=element_types(reg,base['type'],loc)
    is_dict=family(base['type'])=='Dictionary'
    if is_dict:check_key(reg,key,index,loc)
    else:check(index['type']=='int','ARRAY_INDEX',loc,base['type'])
    if value is not None:assignable(reg,element,value,loc)
    reg.feature('collections',loc)
    if value is None:
        return dict(kind='collection',helper='dictionaryAt' if is_dict else 'arrayAt',type=element,args=[base,index])
    return dict(kind='collection',helper='dictionarySet' if is_dict else 'arrayWrite',type='Nil',args=[base,index,value])

def method_call(reg,base,method,args,loc):
    ty=base['type'];owner=family(ty)
    key,element=element_types(reg,ty,loc)
    link,result=reg.builtin(owner,method,args,loc)
    if method in ('duplicate','slice','filter'):
        result=ty
    if owner=='Dictionary':
        if method in ('has','get','set','erase'):check_key(reg,key,args[0],loc)
        if method=='set':assignable(reg,element,args[1],loc)
        if method=='get' and len(args)>1 and element==args[1]['type']:result=element
        if method in ('keys','values'):
            inner=key if method=='keys' else element
            if inner!='Variant':result='Array['+inner+']'
    else:
        if method in ('append','push_back','push_front','erase','has','find'):
            lookup=method in ('erase','has','find')
            if not lookup and args[0]['type']=='Variant' and (reg.script(element) or
                    element in reg.classes and 'Node' in reg.lineage(element)):
                reg.use(reg.script(element)['base'] if reg.script(element) else element,loc)
                args=[dict(kind='convert',type=element,source=args[0]),*args[1:]]
            # Lookup never inserts a value. A Node-typed lookup in an
            # Array[Node2D] compares object identity even for a non-Node2D.
            if not lookup:assignable(reg,element,args[0],loc)
        if method=='insert':assignable(reg,element,args[1],loc)
        if method=='append_array':
            check(ty=='Array' or ty==args[0]['type'],'COLLECTION_VALUE',loc,method)
        if method in ('get','front'):result=element
    api=owner+'.'+method
    return dict(kind='call',base=base,name=method,link=link,args=args,type=result,
                helper=reg.features[reg.builtins[api][0]]['helpers'][api])

def variant_call(reg,base,method,args,where):
    operations={'has':('variantHas','bool',1),'length':('variantLength','int',0),
                'size':('variantSize','int',0),'is_empty':('variantEmpty','bool',0),
                'duplicate':('variantDuplicate','Variant',0)}
    if method not in operations:return None
    helper,ty,count=operations[method]
    check(len(args)==count or method=='duplicate' and len(args)==1 and args[0]['type']=='bool',
          'BUILTIN_ARGS',where,'Variant.'+method)
    reg.feature('collections',where)
    return dict(kind='collection',helper=helper,type=ty,args=[base,*args])
