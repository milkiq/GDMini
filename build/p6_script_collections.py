"""Validate typed container shapes before choosing direct Array/Dictionary helpers."""
from typing import NamedTuple
from source import check
import space_values as space

KEYS=('String','StringName','NodePath','bool','int','Vector2','Vector2i','Vector3','Vector3i',
      'Vector4','Vector4i','Color','Rect2','Rect2i','Quaternion',*space.WIDTH)
class Packed(NamedTuple):
    element:str
    feature:str
    construct:str
    write:str
    tag:int

PACKED={'PackedByteArray':Packed('int','packed_bytes','packedBytes','packedByteWrite',29),
        'PackedInt32Array':Packed('int','packed_int32','packedInts','packedIntWrite',30),
        'PackedStringArray':Packed('String','packed_strings','packedStrings','packedStringWrite',34),
        'PackedFloat32Array':Packed('float','packed_values','packedFloats','packedFloatWrite',32),
        'PackedVector2Array':Packed('Vector2','packed_values','packedVectors','packedVectorWrite',35),
        'PackedInt64Array':Packed('int','packed_extended','packedLongs','packedSet',31),
        'PackedFloat64Array':Packed('float','packed_extended','packedDoubles','packedSet',33),
        'PackedVector3Array':Packed('Vector3','packed_extended','packedVectors3','packedSet',36),
        'PackedVector4Array':Packed('Vector4','packed_extended','packedVectors4','packedSet',38),
        'PackedColorArray':Packed('Color','packed_values','packedColors','packedColorWrite',37)}
VALUES=(*KEYS,'RID','float',
        'Variant','Callable','Signal','Array','Dictionary',*PACKED)

def object_key(reg,ty):
    # Map keys compare engine objects by identity. Only admit linked object
    # classes, never arbitrary native records or strings naming a class.
    return bool(reg.script(ty)) or ty in reg.classes and 'Object' in reg.lineage(ty)

def family(ty):
    return ty.split('[',1)[0] if ty in ('Array','Dictionary') or ty.startswith(('Array[','Dictionary[')) else None

def value_type(reg,ty):
    ty=reg.global_names.get(ty,ty)
    return ty in VALUES or ty in reg.classes or bool(reg.script(ty))

def spatial_collection(ty):
    return (ty.startswith(('Array[','Dictionary[')) and ty.endswith(']')
            and any(name in space.TYPES for name in ty.split('[',1)[1][:-1].split(',')))

def check_spatial_collection(reg,ty,source,loc):
    key,value=element_types(reg,ty,loc)
    check(key in VALUES and value in VALUES and source['type'] in ('Variant',family(ty),ty),'CONVERSION',loc,ty)
    reg.feature('collection_types',loc)
    return space.helper(ty,'checkedTypedValues',source,dict(kind='literal',type='String',value=ty))

def element_types(reg,ty,loc):
    if ty in ('Array','Dictionary'):return ('int' if ty=='Array' else 'Variant'),'Variant'
    key='int'
    if ty.startswith('Array[') and ty.endswith(']'):value=reg.global_names.get(ty[6:-1],ty[6:-1])
    else:
        parts=ty[11:-1].split(',') if ty.startswith('Dictionary[') and ty.endswith(']') else []
        check(len(parts)==2,'DICTIONARY_KEY',loc,ty)
        key,value=(reg.global_names.get(t,t) for t in parts)
        check(key in (*KEYS,'Variant') or object_key(reg,key),'DICTIONARY_KEY',loc,ty)
    check(value_type(reg,value),'COLLECTION_TYPE',loc,ty)
    for item in (key,value):
        if item in space.TYPES:space.feature(reg,item,loc)
    return key,value

def assignable(reg,ty,arg,loc):
    ty=reg.global_names.get(ty,ty)
    actual=arg['type']
    known=ty in ('Variant',actual) or ty in reg.lineage(actual) or actual=='Variant'
    if reg.script(actual):known|=ty.startswith('script:') and ty[7:] in reg.parents(actual[7:])
    known|=actual=='Nil' and 'Object' in reg.lineage(ty)
    known|=ty in ('Array','Dictionary') and family(actual)==ty
    known|={actual,ty}=={'String','StringName'} or actual=='int' and ty=='float'
    check(known,'COLLECTION_VALUE',loc,actual+' -> '+ty)

def check_key(reg,ty,arg,loc):
    if ty=='Variant' and (arg['type']=='Variant' or family(arg['type'])):return # checked by dictionary operations
    if arg['type']=='Nil' and (ty=='Variant' or object_key(reg,ty)):return
    check(arg['type'] in KEYS or object_key(reg,arg['type']),'DICTIONARY_KEY',loc,arg['type'])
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
    else:
        if index['type']=='Variant':
            reg.feature('collections',loc)
            index=dict(kind='collection',helper='checkedInteger',type='int',args=[index])
        check(index['type']=='int','ARRAY_INDEX',loc,base['type'])
    if value is not None:
        if element in reg.classes and value['type']=='Resource' and 'Resource' in reg.lineage(element):
            reg.use(element,loc)
            value=dict(kind='convert',type=element,source=value)
        assignable(reg,element,value,loc)
    reg.feature('collections',loc)
    if value is None:
        result=dict(kind='collection',helper='dictionaryAt' if is_dict else 'arrayAt',type=element,args=[base,index])
        # MethodInfo.args is an untyped Array of PropertyInfo dictionaries.
        # Keep the element shape for iteration without changing its runtime tag.
        if is_dict and base.get('descriptor')=='method' and index['kind']=='literal':
            if index['value']=='args':result.update(type='Array',descriptor='arguments')
            if index['value']=='return':result.update(type='Dictionary')
        if not is_dict and base.get('descriptor')=='arguments':result.update(type='Dictionary')
        return result
    return dict(kind='collection',helper='dictionarySet' if is_dict else 'arrayWrite',type='Nil',args=[base,index,value])

def method_call(reg,base,method,args,loc):
    ty=base['type'];owner=family(ty)
    key,element=element_types(reg,ty,loc)
    link,result=reg.builtin(owner,method,args,loc)
    if method in ('get_typed_class_name','get_typed_key_class_name','get_typed_value_class_name') and reg.global_names:
        reg.feature('scripts',loc)
    if method in ('duplicate','duplicate_deep','slice','filter'):
        result=ty
    if owner=='Dictionary':
        if method in ('has','get','set','erase','get_or_add'):check_key(reg,key,args[0],loc)
        if method in ('set','get_or_add') and len(args)>1:assignable(reg,element,args[1],loc)
        if method=='get_or_add' and len(args)>1:result=element
        if method=='get' and len(args)>1 and element==args[1]['type']:result=element
        if method in ('keys','values'):
            inner=key if method=='keys' else element
            if inner!='Variant':result='Array['+inner+']'
    else:
        if method in ('shuffle','pick_random'):reg.feature('random',loc)
        if method in ('append','push_back','push_front','erase','has','find'):
            lookup=method in ('erase','has','find')
            if not lookup and ((args[0]['type']=='Variant' and (reg.script(element) or
                    element in reg.classes and 'Node' in reg.lineage(element))) or
                    (args[0]['type']=='Resource' and element in reg.classes and 'Resource' in reg.lineage(element))):
                reg.use(reg.script(element)['base'] if reg.script(element) else element,loc)
                args=[dict(kind='convert',type=element,source=args[0]),*args[1:]]
            # Lookup never inserts a value. A Node-typed lookup in an
            # Array[Node2D] compares object identity even for a non-Node2D.
            if not lookup:assignable(reg,element,args[0],loc)
        if method in ('insert','set'):assignable(reg,element,args[1],loc)
        if method=='append_array':
            check(ty=='Array' or ty==args[0]['type'],'COLLECTION_VALUE',loc,method)
        if method in ('get','front','back'):result=element
    api=owner+'.'+method
    return dict(kind='call',base=base,name=method,link=link,args=args,type=result,
                helper=reg.features[reg.builtins[api][0]]['helpers'][api])

def variant_call(reg,base,method,args,where):
    operations={
        'has':('variantHas','bool',(1,1)),
        'length':('variantLength','Variant',(0,0)),
        'size':('variantSize','int',(0,0)),
        'is_empty':('variantEmpty','bool',(0,0)),
        'duplicate':('variantDuplicate','Variant',(0,1)),
        'clear':('variantClear','Nil',(0,0)),
        'push_back':('variantPushBack','Nil',(1,1)),
        'append':('variantPushBack','Nil',(1,1)),
        'push_front':('variantPushFront','Nil',(1,1)),
        'pop_front':('variantPopFront','Variant',(0,0)),
        'pop_back':('variantPopBack','Variant',(0,0)),
        'count':('variantCount','int',(1,1)),
        'erase':('variantErase','Variant',(1,1)),
        'get':('variantGet','Variant',(1,2)),
        'find':('variantFind','int',(1,2)),
        'remove_at':('variantRemoveAt','Nil',(1,1)),
        'replace':('variantReplace','String',(2,2)),
        'shuffle':('variantShuffle','Nil',(0,0)),
        'pick_random':('variantPickRandom','Variant',(0,0)),
    }
    if method not in operations:return None
    helper,ty,(lo,hi)=operations[method]
    check(lo<=len(args)<=hi and (method!='duplicate' or len(args)==0 or args[0]['type'] in ('bool','Variant')),
          'BUILTIN_ARGS',where,'Variant.'+method)
    reg.feature('collections',where)
    if method in ('shuffle','pick_random'):reg.feature('random',where)
    return dict(kind='collection',helper=helper,type=ty,args=[base,*args])
