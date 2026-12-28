"""Godot 4.8 compiler records -> line-aware, JSON-safe, engine-independent script IR v1.
Addresses in emitted IR are symbolic fields or function-local registers. No native identity survives.
"""
from collections import defaultdict
from source import Unsupported,check
from registry import symbol,accessor,DANGEROUS
from ui_text import TEXT_CONSTRUCTORS
from p6_script_calls import FACTS,awaitable_locals,lambda_table,metadata,signature as callback_spec,callable_op,native_call,check_arguments
import p6_script_collections as containers
import p6_script_bindings as services
from p6_script_profile import runtime_rows,absent_method,absent_member
from p6_script_calls import uniform_object_writes
from p6_script_resources import configured_operand,scoped_operand
import p6_script_methods as scoped_methods
import p6_script_reflection as reflection
import p6_script_fields as fields
import space_values as space
import native_calls
from variant_bindings import check_data_call
from rid_defaults import empty_rid_constants
from temp_files import temporary_locals
import class_scope
META={'write_start','set_initial_line','write_end','clear_temporaries','start_block','end_block',
      'add_local','add_temporary','is_local_dirty','pop_temporary'}
NUMBERS={'int','float'}
VECTORS={'Vector2','Vector2i'}
ALL_VECTORS=VECTORS | {'Vector3','Vector3i','Vector4','Vector4i'}
RECTS={'Rect2':'Vector2','Rect2i':'Vector2i'}
VALUE_FIELDS={'Quaternion':'xyzw','Vector2':'xy','Vector2i':'xy','Vector3':'xyz','Vector3i':'xyz','Vector4':'xyzw','Vector4i':'xyzw','Color':'rgba'}
VALUE_MODULES={'Quaternion':'quaternion','Vector3':'vector3_values','Vector3i':'vector3_values','Vector4':'vector4','Vector4i':'vector4','Transform2D':'transform_2d'}
VALUE_MODULES.update(dict.fromkeys(space.WIDTH,'space_values'))
VALUE_MODULES['Projection']='projection'
CAST_VALUES=VALUE_FIELDS.keys() | space.WIDTH.keys()
VARIANT_FIELDS=('x','y','z','r','g','b','a','position','size')
def can_construct(ty,args):
    kinds=[a['type'] for a in args]
    numeric=all(k in NUMBERS for k in kinds)
    if not kinds:return ty in (*NUMBERS,'bool','String','RID',*VALUE_FIELDS,*RECTS,'Transform2D')
    if ty in VECTORS:return (len(args)==2 and numeric) or (len(args)==1 and kinds[0] in VECTORS)
    if ty in ('Vector3','Vector3i'):return (len(args)==3 and numeric) or (len(args)==1 and kinds[0] in ('Vector3','Vector3i'))
    if ty in ('Vector4','Vector4i'):return (len(args)==4 and numeric) or (len(args)==1 and kinds[0] in ('Vector4','Vector4i'))
    if ty=='Transform2D':
        return (kinds==['Transform2D'] or kinds==['Vector2']*3 or
                len(args)==2 and kinds[0] in NUMBERS and kinds[1]=='Vector2' or
                len(args)==4 and kinds[0] in NUMBERS and kinds[2] in NUMBERS and kinds[1]==kinds[3]=='Vector2')
    if ty=='Color':return numeric and len(args) in (3,4)
    if ty in RECTS:return kinds==[RECTS[ty]]*2 or (len(args)==4 and numeric)
    return False
def trace_type(t):
    return 'Array['+t[12:]+']' if t.startswith('typedarray::') else t
def normalize_function(row,info,reg,signatures,lambdas=None):
    events=row['events']
    path=row['path'];start=events[0];name=start['function_name']
    line=next((e['line'] for e in events if e['op']=='set_initial_line'),0)
    loc=f'{path}:{line}'
    check(events[-1]['op']=='write_end' and start['op']=='write_start' and type(start['static'])==bool and
          row['owner']==info.get('global_name',path) and start.get('script',path)==path,
          'FUNCTION',loc,name,'Unsupported owner, static function or incomplete record')
    lambdas=lambdas or {}
    private=lambdas.get(events[-1].get('serial'))
    if private:name=private['callable_name']
    check(private or name in info['methods'] or name in ['@implicit_new','@implicit_ready','@static_initializer'],'FUNCTION',loc,name)
    static=start['static']
    check(static==(name=='@static_initializer' or name in info.get('statics',()) or (bool(private) and static)),
          'STATIC_METHOD',loc,name,'ClassDB metadata and compiler flags disagree')
    result={'name':name,'line':line,'params':[],'body':[]}
    temporary=temporary_locals(events,loc)
    if start.get('return_type') in NUMBERS:result['number_result']=start['return_type']
    if static:
        check((not private or not private['use_self']) and name not in ('name','length','caller','arguments') and
              (name=='@static_initializer' or bool(private) or not name.startswith('@')),'STATIC_METHOD',loc,name)
        check(not any(e['op'] in ('write_get_member','write_set_member','write_call_self','write_call_self_async',
                                  'write_super_call') or e.get('use_self') for e in events),
              'STATIC_METHOD',loc,name,'instance operations in static context')
        if name=='@static_initializer':
            check(not any(e['op'].startswith('write_call') or e['op'] in ('write_lambda','write_await',
                'write_get_static_variable','write_store_named_global','write_store_global') for e in events),
                'STATIC_INIT',loc,name,'only pure static initializers are linked')
        reg.feature('scripts',loc)
        result['static']=True
    if private:result['lambda']={'id':private['id'],'use_self':private['use_self']}
    if name in info['methods'] and name.startswith('@'):
        result['accessor']=accessor(info,name,loc)
    single_assignment=awaitable_locals(events)
    import p6_script_introspection as introspection
    property_sites=introspection.sites(row)
    from p6_scene_contracts import node_guards
    path_guards,unavailable_tests,union_guards,union_aliases=node_guards(events,reg)
    object_writes=uniform_object_writes(events,reg)
    optional=[];prologue=None
    body=result['body']; stack=[]; pool={}; args={}; used={};guards={}; refined={}; facts={}
    def operand(a,constant=None,depth=0):
        k=a['m'];i=a['i'];t=trace_type(a['t'])
        if static:check(k not in ('self','member'),'STATIC_METHOD',loc,name,'instance receiver')
        if k=='class':
            check(i==0 and t in ('Variant','GDScript'),'STATIC_METHOD',loc,name)
            return dict(kind='script_ref',type='GDScript',path=path)
        if k=='const':
            c=pool[i] if constant is None else constant
            check(isinstance(c,dict) and type(c.get('t')) is str and depth<=64,'LITERAL',loc,t)
            ty=c['t'];val=c.get('v')
            if ty=='Object' and 'script' in c:
                from p6_script_inner import reference
                key=reference(reg,c)
                check(key,'SCRIPT_REFERENCE',loc,str(c['script']))
                reg.use('GDScript',loc)
                return dict(kind='script_ref',type='GDScript',path=key)
            if ty=='Object' and 'resource' in c:
                key=reg.aliases.get(c['resource'],c['resource'])
                native=reg.scene_types.get(key)
                check(native and c.get('class') in reg.native and native in reg.lineage(c['class']),
                      'RESOURCE_TYPE',loc,key)
                reg.use(native,loc)
                if key in reg.resource_scripts:
                    script=reg.resource_scripts[key]
                    check(native in reg.lineage('script:'+script),'RESOURCE_TYPE',loc,key)
                    native='script:'+script
                return dict(kind='resource',type=native,path=key)
            if ty=='Object' and 'singleton' in c:
                single=symbol(c['singleton'],loc)
                check(single in ('Input','InputMap','ClassDB','Performance','ResourceLoader','ResourceSaver','ResourceUID','NavigationServer2D','PhysicsServer2D','Geometry2D','AudioServer','Engine','Time','ProjectSettings','DisplayServer','TranslationServer','OS','Marshalls'),'SINGLETON',loc,single)
                reg.use(single,loc)
                return dict(kind='singleton',name=single,type=single)
            if c=={'t':'Signal','empty':True}:
                reg.feature('signal_info',loc)
                return dict(kind='nil',type='Signal')
            if c=={'t':'Callable','empty':True}:
                reg.feature('async',loc)
                return dict(kind='nil',type='Callable')
            if ty in ('Array','Dictionary',*containers.PACKED) and not c.get('unsupported') and isinstance(val,list):
                if ty=='Dictionary':
                    check(all(isinstance(pair,list) and len(pair)==2 for pair in val),'DICTIONARY_PAIRS',loc,ty)
                    val=[item for pair in val for item in pair]
                check(all(isinstance(item,dict) for item in val),'LITERAL',loc,ty)
                items=[operand(a,item,depth+1) for item in val]
                if ty in containers.PACKED:
                    packed=containers.PACKED[ty]
                    for item in items:containers.assignable(reg,packed.element,item,loc)
                    reg.feature(packed.feature,loc)
                    return dict(kind='collection',helper=packed.construct,type=ty,args=[dict(kind='array',type='Array',args=items)])
                if ty=='Dictionary':
                    for key in items[::2]:containers.check_key(reg,'Variant',key,loc)
                reg.feature('collections',loc)
                result=dict(kind='constant_collection',type=ty,args=items)
                if not depth:result['pool_id']=[path,events[-1].get('serial',name),i]
                return result
            if 'special' in c:
                data=c['special']
                check(set(c)=={'t','special','unsupported','reason'} and c['unsupported'] is True and
                      c['reason']=='non-finite' and isinstance(data,list) and
                      len(data)=={'float':1,'Vector2':2,'Vector3':3,'Vector4':4,'Quaternion':4}.get(ty) and
                      any(v in ('+inf','-inf','nan') for v in data) and
                      all(v in ('+inf','-inf','nan') or type(v) in (float,int) and abs(v)<float('inf') for v in data),
                      'LITERAL',loc,ty,'unsupported non-finite encoding')
                if ty in VALUE_MODULES:reg.feature(VALUE_MODULES[ty],loc)
                return dict(kind='special_number',type=ty,parts=data)
            check(not c.get('unsupported') and ty in ['Nil','int','float','String','StringName','NodePath','bool',*CAST_VALUES,*RECTS,'Transform2D'],'LITERAL',loc,ty)
            scalar={'String':str,'StringName':str,'NodePath':str,'bool':bool,'Nil':type(None)}.get(ty)
            if scalar:check(type(val) is scalar,'LITERAL',loc,ty)
            if ty=='float':check(type(val) in (float,int) and abs(val)<float('inf'),'LITERAL',loc,ty)
            if ty in VALUE_MODULES:reg.feature(VALUE_MODULES[ty],loc)
            if ty in (*CAST_VALUES,*RECTS,'Transform2D'):
                width=space.WIDTH.get(ty,2 if ty in VECTORS else 3 if ty in ('Vector3','Vector3i') else 6 if ty=='Transform2D' else 4)
                check(isinstance(val,list) and len(val)==width
                      and all(type(x) in (int,float) and abs(x)<float('inf') or
                              ty in space.WIDTH and x in ('+inf','-inf','nan') for x in val)
                      and (ty not in ('Vector2i','Vector3i','Vector4i','Rect2i') or all(type(x)==int and -2**31<=x<2**31 for x in val)),
                      'LITERAL',loc,ty)
            if ty=='int':
                check((type(val)==int or isinstance(val,str) and val.removeprefix('-').isascii() and
                      val.removeprefix('-').isdigit() and len(val)<=17) and abs(int(val))<2**53,'INT_RANGE',loc,str(val))
                val=int(val)
            return {'kind':'literal','type':ty,'value':val}
        if k=='self':return {'kind':'self','type':info['base']}
        if k=='nil':return {'kind':'nil','type':'Nil'}
        if k=='member':
            field=symbol(a['name'],loc)
            check(field in info['fields'],'FIELD',loc,field)
            return {'kind':'field','name':field,'type':t}
        check(k in ('arg','local','temp') and isinstance(i,int) and i>=0,'ADDRESS',loc,k)
        if k=='arg':
            check(i in args,'PARAM_SLOT',loc,str(i))
            return {'kind':'arg','id':args[i],'type':refined.get((k,i),t)}
        key=(k,i)
        if key not in used:used[key]=len(used)
        fact=facts.get(used[key],{})
        if k=='local' and i in temporary and t in ('FileAccess','DirAccess'):
            fact=dict(fact,temporary_owner=True)
        if 'script_path' in fact:
            return {'kind':'script_ref','type':'GDScript','path':fact['script_path']}
        return {'kind':'register','id':used[key],**fact,'type':refined.get(key,fact.get('type',t))}
    def truth(value):
        if value['type']=='bool':return value
        if value['type'] in space.TYPES:
            return space.binary(reg,'!=',value,space.construct(reg,value['type'],[],loc),loc)
        if 'Node' in reg.lineage(value['type']):
            return dict(kind='utility',name='is_instance_valid',type='bool',args=[value])
        reg.feature('collections',loc)
        return dict(kind='collection',type='bool',helper='variantTruth',args=[value])
    def emit(op,**kw):
        body.append({'op':op,'line':line,**kw})
    def guard_receiver(base,member,operation='invoke a method'):
        # A register has already evaluated the receiver exactly once. Never
        # catch engine exceptions or evaluate a property getter a second time.
        if base.get('nullable') and base['kind']=='register' and name!='@implicit_new':
            reg.feature('script_diagnostics',loc)
            emit('guard_receiver',receiver=base,issue=dict(code='NULL_RECEIVER',script=path,method=name,
                 line=line,member=member,detail='Cannot '+operation+' on a null instance'))
    def store(dst,value):
        target=operand(dst)
        refined.pop((dst['m'],dst['i']),None)
        if event_index in union_aliases and dst['m']=='local':
            refined['local',dst['i']]=union_aliases[event_index]
        if dst['m'] in ('local','arg') and dst['t']=='Variant' and value.get('kind')=='native_as':
            refined[(dst['m'],dst['i'])]=value['type']
        check(target['kind'] in ('field','arg','register','nil'),'DESTINATION',loc,target['kind'])
        if target['kind']=='register':
            facts.pop(target['id'],None)
            stable=dst['m']=='local' and dst['i'] in single_assignment and (
                value.get('nullable') or value.get('type') in ('Callable','Signal') or dst['t'] in ('Variant','Array','Dictionary'))
            if (dst['m']=='temp' or stable) and value.get('type') and value['type']!='Variant':
                facts[target['id']]={k:value[k] for k in FACTS if k in value}
            if dst['m']=='local' and event_index in object_writes:
                facts[target['id']]={'type':object_writes[event_index]}
        emit('do' if target['kind']=='nil' else 'store',dst=target,expr=value)
    enumerations,class_loads,class_constructors=class_scope.sites(events) if reg.dynamic_classes is not None else ((),(),())
    empty_rids=empty_rid_constants(info,events)
    from saved_resources import slot_paths
    saved_sites=slot_paths(row,reg.slot_helpers) if getattr(reg,'saved_slots',None) else {}
    for index,e in enumerate(events):
        event_index=index
        op=e['op']
        detail=e.get('method')
        if isinstance(detail,dict) and detail.get('class')=='ProjectSettings' and detail.get('name')=='get_global_class_list':
            check(index in enumerations,'CLASS_SCOPE',loc,'get_global_class_list','explicit dynamicClasses and direct enumeration required')
            reg.feature('script_reflection',loc)
            reg.metadata_sites.add(loc+'::get_global_class_list')
        if index in class_loads:
            reg.use('GDScript',loc)
            store(e['target'],dict(kind='project_class',type='GDScript',source=operand(e['arguments'][0])))
            continue
        if index in class_constructors:
            sig=reg.methods['GDScript','new']
            tag=reg.method({'class':'GDScript','name':'new','argc':len(sig.get('arguments',[])),'signature':sig['hash']},0,loc)
            store(e['target'],dict(kind='call',link=tag,type='Variant',base=operand(e['base']),name='new',args=[]))
            continue
        if op in ('add_temporary','add_local'):
            if op=='add_local':refined.pop(('local',e['out']),None)
            # Register numbers can be reused immediately after a pop, even for
            # a different type. Never let earlier signal/guard facts leak.
            slot=used.get(('temp' if op=='add_temporary' else 'local',e.get('out')))
            if slot is not None:
                facts.pop(slot,None)
                guards.pop(slot,None)
        if op in META:continue
        if op=='write_newline':line=e['line'];loc=f'{path}:{line}';continue
        if op=='add_parameter':
            check(e['is_optional'] or not optional,'DEFAULT_PARAMETER',loc,e['name'])
            if e['is_optional']:
                check(not private,'DEFAULT_PARAMETER',loc,e['name'],'optional lambda parameters')
                optional.append(e['out'])
            p_idx=len(args)
            args[e['out']]=p_idx;result['params'].append({'name':e['name'],'type':e['type']})
            if e['type']=='Variant' and not private and not static:
                vsig=next((reg.methods[(t,name)] for t in reg.lineage(info['base'])
                           if (t,name) in reg.methods and reg.methods[(t,name)].get('is_virtual')),None)
                if vsig and p_idx<len(vsig.get('arguments',[])):
                    vty=vsig['arguments'][p_idx]['type']
                    if vty in reg.classes:
                        reg.use(vty,loc)
                        refined[('arg',e['out'])]=vty
            continue
        if op in ('add_or_get_constant','add_local_constant'):pool[e['out']]=e['constant'];continue
        if op in ('write_get_static_variable','write_set_static_variable'):
            receiver=operand(e['class'])
            idx=e['index']
            check(receiver.get('path')==path and receiver['kind']=='script_ref' and type(idx)==int
                  and idx in reg.static_slots[path],'STATIC_SLOT',loc,str(idx))
            slot=dict(kind='static_slot',path=path,index=idx)
            if op=='write_get_static_variable':
                store(e['target'],dict(slot,type=trace_type(e['target']['t'])))
            else:emit('store',dst=slot,expr=operand(e['value']))
            continue
        if op=='start_parameters':
            check(optional and not stack and prologue is None,'DEFAULT_PARAMETER',loc,name)
            prologue=body;body=[];continue
        if op=='write_assign_default_parameter':
            dst=e['dst']
            src=dict(kind='nil',type='RID') if index-1 in empty_rids else operand(e['src'])
            check(prologue is not None and optional and not stack and dst['m']=='arg'
                  and dst['i']==optional.pop(0),'DEFAULT_PARAMETER',loc,name)
            if e['use_conversion']:
                check(dst['t'] in NUMBERS and src['type'] in NUMBERS,'DEFAULT_PARAMETER',loc,name)
                src=dict(kind='convert',type=dst['t'],source=src)
            store(dst,src)
            prologue.append(dict(op='default',line=line,arg=operand(dst),body=body))
            body=[];continue
        if op=='end_parameters':
            check(prologue is not None and not optional and not body and not stack,'DEFAULT_PARAMETER',loc,name)
            body=prologue;prologue=None;continue
        if op=='write_lambda':
            reg.feature('async',loc)
            entry=lambdas[e['function']['serial']]
            captures=[operand(c) for c in e['captures']]
            store(e['target'],dict(kind='lambda',type='Callable',captures=captures,**entry))
            continue
        if op=='write_await':
            check(name not in ('@implicit_new','@implicit_ready','_init') and
                  'accessor' not in result and e['target']['m']=='temp','AWAIT_CONTEXT',loc,name)
            reg.feature('async',loc)
            result['coroutine']=True
            src=operand(e['operand'])
            ty=e['target']['t']
            if ty=='Variant' and src['type']!='Signal':ty=src['type']
            store(e['target'],dict(kind='await',type=ty,source=src))
            continue
        awaited=op in ('write_call_async','write_call_self_async')
        if awaited:
            following=next((v for v in events[index+1:] if v['op'] not in META),{})
            check(e['target']['m']=='temp' and following.get('op')=='write_await' and
                  following.get('operand')==e['target'],'AWAIT_CONTEXT',loc,op)
            op=op.removesuffix('_async')
        if op in ('write_store_global','write_store_named_global'):
            key=symbol(e.get('symbol',e.get('global')),loc)
            check(key in reg.autoloads,'AUTOLOAD',loc,key,'only registered singleton autoloads are visible')
            store(e['dst'],dict(kind='autoload',name=key,type=reg.autoloads[key]))
            continue
        if op in ('write_call_native_static','write_call_native_static_validated'):
            store(e['target'],native_calls.static_call(reg,e,[operand(v) for v in e['arguments']],loc,path,name,body))
            continue
        if op=='write_call_builtin_type_static':
            owner=symbol(e['type'],loc)
            method=symbol(e['method'],loc)
            args2=[operand(v) for v in e['arguments']]
            link,ty=reg.builtin(owner,method,args2,loc,static=True)
            key=owner+'.'+method
            module=reg.builtins[key][0]
            helper=reg.features[module]['helpers'][key]
            if key=='Callable.create':
                check(len(args2)==2 and args2[0]['kind']=='self' and args2[1]['kind']=='literal' and
                      args2[1]['type'] in ('StringName','String') and symbol(args2[1]['value'],loc) in signatures,
                      'CALLABLE_TARGET',loc,key,'a statically linked script method is required')
                store(e['target'],dict(kind='method',type='Callable',**callback_spec(reg,path,args2[1]['value'])))
                continue
            store(e['target'],dict(kind='static_builtin',link=link,type=ty,helper=helper,args=args2))
            continue
        if op=='write_super_call':
            method=symbol(e['function_name'],loc)
            parent=info.get('parent')
            args2=[operand(v) for v in e['arguments']]
            check(parent and reg.accepts(parent,method,len(args2)),'SUPER_METHOD',loc,method)
            store(e['target'],dict(kind='call',base=dict(kind='super'),name=method,
                                    link='super.'+method,args=args2))
            continue
        if op=='write_call_gdscript_utility':
            if e['function']=='range':
                a=[operand(v) for v in e['arguments']]
                check(1<=len(a)<=3 and all(v['type'] in ('int','Variant') for v in a),'GDSCRIPT_UTILITY',loc,'range')
                reg.feature('collections',loc)
                store(e['target'],dict(kind='collection',helper='scriptRange',type='Array',args=a))
                continue
            if e['function']=='convert':
                a=[operand(v) for v in e['arguments']]
                check(len(a)==2 and a[1]['type']=='int' and (a[1]['kind']!='literal' or
                      a[1]['value'] in (1,2,3,5,6,9,10,27,28,29,30,31,32,33,34,35,36,37,38)),
                      'VARIANT_CONVERSION',loc,'convert','unsupported constructor target')
                reg.feature('script_convert',loc)
                store(e['target'],dict(kind='collection',helper='gdConvert',type='Variant',args=a))
                continue
            if e['function']=='is_instance_of' and len(e['arguments'])==2:
                source,reference=e['arguments']
                value=operand(source);target=operand(e['target'])
                script=operand(reference)
                check(script['kind']=='script_ref' and target['kind']=='register' and
                      (value['type'] in ('Variant','Nil') or 'Object' in reg.lineage(value['type'])),
                      'TYPE_TEST',loc,'is_instance_of')
                ty='script:'+script['path']
                if source['m'] in ('local','arg'):guards[target['id']]=((source['m'],source['i']),ty)
                store(e['target'],dict(kind='is',source=value,test=ty,type='bool'))
                continue
            check(e['function']=='load' and len(e['arguments'])==1,'GDSCRIPT_UTILITY',loc,e['function'])
            src=operand(e['arguments'][0])
            saved=index in saved_sites
            if saved:
                ty='Resource'
            elif e.get('resource_settings'):
                src,ty,_=configured_operand(reg,e,src,loc)
            elif reg.resource_scope and e['arguments'][0]['m'] in ('temp','local','member','arg'):
                src=scoped_operand(reg,src,loc)
                ty='Resource'
            else:
                check(src['kind']=='literal' and src['type'] in ('String','StringName'),'RESOURCE_LITERAL',loc,'load')
                key=reg.aliases.get(src['value'],src['value'])
                check(key in reg.scene_types,'MISSING_RESOURCE',loc,key)
                ty=reg.scene_types[key]
            sig=reg.methods.get(('ResourceLoader','load'))
            check(sig,'MISSING_METHOD',loc,'ResourceLoader.load')
            ref=reg.method(dict(name='load',signature=sig['hash'],argc=len(sig['arguments']),**{'class':'ResourceLoader'}),1,loc)
            store(e['target'],dict(kind='call',type=ty,
                base=dict(kind='singleton',name='ResourceSaver' if saved else 'ResourceLoader'),name='load',link=ref,args=[src]))
            continue
        # Keep compiler order. A for source runs once before the loop. The
        # statements producing a while condition run again after continue.
        if op=='start_for':
            raw_ty=e.get('iterator_type')
            check(type(e.get('is_range')) is bool and isinstance(raw_ty,str),'CONTROL',loc,op)
            ty=reg.global_names.get(raw_ty,raw_ty)
            src=trace_type(e.get('list_type',''))
            if src.startswith('Array[') and src.endswith(']'):
                inner=src[6:-1]
                src='Array['+reg.global_names.get(inner,inner)+']'
            valid_iter_ty=containers.value_type(reg,ty) or ty in VALUE_FIELDS
            check((e['is_range'] and ty=='int' and src=='Array') or
                  (not e['is_range'] and ((src=='int' and ty in ('int','Variant')) or
                   (ty=='Variant' and src in ('Array','Dictionary','Variant')) or (ty=='String' and src in ('PackedStringArray','String')) or
                   (containers.family(src)=='Dictionary' and (ty in ('String','StringName','Variant') or containers.element_types(reg,src,loc)[0]==ty)) or
                   (ty in ('String','StringName') and src=='Variant') or
                   (src in containers.PACKED and ty in (containers.PACKED[src].element,'Variant')) or
                   (src in ('Array','Variant') and valid_iter_ty and (
                        ty in reg.classes or reg.script(ty) or ty in (*NUMBERS,'bool','String','StringName','Dictionary','Array'))) or
                   (src.startswith('Array[') and src.endswith(']') and valid_iter_ty and (
                       src==f'Array[{ty}]' or ty=='Variant' or
                       (src[6:-1] in reg.classes and (ty in reg.classes or reg.script(ty)) and src[6:-1] in reg.lineage(ty)))))),
                  'FOR_TYPE',loc,str(src),'expected an integer range or typed array')
            loop=dict(op='for',line=line,iterator=ty,raw_iterator=raw_ty,source_type=src,is_range=e['is_range'],body=[])
            stack.append((body,loop,refined.copy()))
            continue
        if op in ('write_for_range_assignment','write_for_list_assignment'):
            check(stack and stack[-1][1]['op']=='for' and 'source' not in stack[-1][1],
                  'CONTROL',loc,op)
            loop=stack[-1][1]
            check(loop['is_range']==(op=='write_for_range_assignment'),'CONTROL',loc,op)
            if loop['is_range']:
                bounds=[]
                for k in ('from','to','step'):
                    b=operand(e[k])
                    if b['type']=='Variant':
                        reg.feature('collections',loc)
                        b=dict(kind='collection',helper='checkedInteger',type='int',args=[b])
                    bounds.append(b)
                check(all(v['type']=='int' for v in bounds),'FOR_TYPE',loc,op)
                loop['source']=bounds
            else:
                src=operand(e['list'])
                if loop['source_type']=='int':
                    check(src['type']=='int','FOR_TYPE',loc,src['type'])
                elif containers.family(loop['source_type'])=='Dictionary':
                    check(src['type']==loop['source_type'],'FOR_TYPE',loc,src['type'])
                    reg.feature('collections',loc)
                    src=dict(kind='collection',type='Array',helper='collectionIteration',args=[src])
                    if loop['iterator'] in ('String','StringName') and loop['source_type']=='Dictionary':
                        loop['convert']='checkedString'
                elif loop['source_type'] in ('Array','Variant'):
                    if loop['source_type'] in ('Array','Variant') and (src['type'] in ('Variant','String','int') or containers.family(src['type'])=='Dictionary'):
                        reg.feature('collections',loc)
                        src=dict(kind='collection',helper='collectionIteration',type='Array',args=[src])
                    check(containers.family(src['type'])=='Array' or src['type'] in containers.PACKED,'FOR_TYPE',loc,src['type'])
                    if loop['iterator'] in reg.classes or reg.script(loop['iterator']):
                        loop['cast']=loop['iterator']
                    elif loop['iterator']!='Variant':
                        reg.feature('collections',loc)
                        loop['convert']={'int':'checkedInteger','float':'collectionNumber','bool':'checkedBool',
                          'String':'checkedString','StringName':'checkedString','Array':'scriptArray',
                          'Dictionary':'collectionDictionary'}[loop['iterator']]
                elif loop['source_type'].startswith('Array['):
                    check(src['type'] in (loop['source_type'],'Array','Variant'),'FOR_TYPE',loc,src['type'])
                    if src['type']=='Variant':
                        reg.feature('collections',loc)
                        src=dict(kind='collection',helper='collectionIteration',type='Array',args=[src])
                    if (loop['iterator'] in reg.classes or reg.script(loop['iterator'])) and src['type']!=f"Array[{loop['iterator']}]":
                        loop['cast']=loop['iterator']
                    # Godot marks a literal list for conversion even when its
                    # typed Array constructor already checked every element.
                    if body and body[-1].get('dst')==src and body[-1]['expr']['kind']=='array':
                        loop['literal_list']=True
                        if loop['iterator']=='Signal':
                            arities={arg.get('signal_arity') for arg in body[-1]['expr']['args']}
                            if len(arities)==1 and None not in arities:loop['signal_arity']=arities.pop()
                else:check(src['type']==loop['source_type'],'FOR_TYPE',loc,src['type'])
                loop['source']=src
            continue
        if op=='write_for':
            check(stack and stack[-1][1]['op']=='for' and 'source' in stack[-1][1] and
                  'variable' not in stack[-1][1],'CONTROL',loc,op)
            loop=stack[-1][1]
            expect_conv=('convert' in loop) or ('cast' in loop)
            literal_list=loop.pop('literal_list',False)
            var_ty=reg.global_names.get(e['variable']['t'],e['variable']['t'])
            check(e.get('is_range') is loop['is_range'] and (e.get('use_conversion') is expect_conv or
                  ('cast' in loop and e.get('use_conversion') is False) or
                  (literal_list and e.get('use_conversion') is True)) and
                  e['variable']['m']=='local' and var_ty==loop['iterator'],'FOR_TYPE',loc,op)
            loop['variable']=operand(e['variable'])
            if 'signal_arity' in loop:
                facts[loop['variable']['id']]=dict(type='Signal',signal_arity=loop.pop('signal_arity'))
            if loop['iterator']=='Variant' and loop['source']['type'].startswith('Array['):
                refined[('local',e['variable']['i'])]=containers.element_types(reg,loop['source']['type'],loc)[1]
            if loop['iterator'] in ('Dictionary','Variant') and loop['source'].get('descriptor') in ('methods','arguments'):
                fact={'type':'Dictionary'}
                if loop['source']['descriptor']=='methods':fact['descriptor']='method'
                facts[loop['variable']['id']]=fact
            if loop['iterator']=='Variant' and loop['source']['type'] in containers.PACKED:
                refined[('local',e['variable']['i'])]=containers.PACKED[loop['source']['type']].element
            body.append(loop);body=loop['body']
            continue
        if op=='start_while_condition':
            loop=dict(op='while',line=line,test=[],body=[])
            body.append(loop);stack.append((body,loop,refined.copy()));body=loop['test']
            continue
        if op=='write_while':
            check(stack and stack[-1][1]['op']=='while' and 'condition' not in stack[-1][1],
                  'CONTROL',loc,op)
            loop=stack[-1][1];loop['condition']=truth(operand(e['condition']))
            body=loop['body']
            continue
        if op in ('write_endfor','write_endwhile'):
            check(stack and op=='write_end'+stack[-1][1]['op'] and
                  body is stack[-1][1].get('body') and
                  (op!='write_endfor' or e.get('is_range') is stack[-1][1]['is_range']),'CONTROL',loc,op)
            body,_,refined=stack.pop()
            continue
        if op in ('write_break','write_continue'):
            check(any(('variable' in frame or 'condition' in frame) and frame['op'] in ('for','while')
                      for _,frame,_ in stack),'CONTROL',loc,op)
            emit(op[6:]);continue
        if op=='write_jump_if_shared':
            # The compiler emits a write-back around a chain such as
            # get_node(path).position.x += 1. Only value types need to be
            # stored again. Arrays, dictionaries and objects mutated in
            # place must not trigger the container's setter a second time.
            source=operand(e['value']);ty=source['type']
            following=[]
            for future in events[index+1:]:
                if future['op']=='write_end_jump_if_shared':break
                if future['op'] not in META and future['op'] not in ('add_or_get_constant','add_local_constant'):following.append(future)
            shared=containers.family(ty) is not None or ty.startswith('Packed') or 'Object' in reg.lineage(ty)
            if not shared and len(following)==1:
                write=following[0]
                source_addr=write.get('source') if write['op'] in ('write_set','write_set_named','write_assign') else (
                    write.get('value') if write['op'] in ('write_set_member','write_set_static_variable') else
                    write['arguments'][0] if write['op'] in ('write_call','write_call_self') and len(write['arguments'])==1 else None)
                check(source_addr==e['value'],'WRITEBACK',loc,write['op'],'guard must match the stored value')
            else:
                check(len(following)>=1,'WRITEBACK',loc,op,'a guarded assignment is required')
            branch=dict(op='writeback',write=not shared)
            if ty=='Variant':
                reg.feature('collections',loc)
                branch['condition']=dict(kind='collection',helper='needsWriteback',type='bool',args=[source])
            stack.append((body,branch,refined.copy()));body=[]
            continue
        if op=='write_end_jump_if_shared':
            check(stack and stack[-1][1]['op']=='writeback','CONTROL',loc,op)
            inner=body;body,branch,refined=stack.pop()
            if 'condition' in branch:emit('if',condition=branch['condition'],yes=inner,no=[])
            elif branch['write']:body.extend(inner)
            continue
        if op in ('write_and_left_operand','write_or_left_operand'):
            left=truth(operand(e['left_operand']))
            branch=dict(op=op.split('_')[1],left=left)
            stack.append((body,branch,refined.copy()))
            if branch['op']=='and' and left['kind']=='register' and left['id'] in guards:
                branch['guard']=guards[left['id']]
                slot,ty=branch['guard'];refined[slot]=ty
            body=[]
            continue
        if op in ('write_and_right_operand','write_or_right_operand'):
            check(stack and stack[-1][1]['op']==op.split('_')[1] and
                  'right' not in stack[-1][1],'CONTROL',loc,op)
            right=truth(operand(e['right_operand']))
            stack[-1][1]['right']=right
            continue
        if op in ('write_end_and','write_end_or'):
            check(stack and stack[-1][1]['op']==op.split('_')[-1] and
                  'right' in stack[-1][1] and e['target']['t'] in ('bool','Variant'),'CONTROL',loc,op)
            parent,branch,refined=stack.pop()
            store(e['target'],branch['right'])
            rhs=body;body=[]
            disjunction=branch['op']=='or'
            store(e['target'],dict(kind='literal',type='bool',value=disjunction))
            shortcut=body;body=parent
            emit('if',condition=branch['left'],yes=shortcut if disjunction else rhs,no=rhs if disjunction else shortcut)
            target=operand(e['target'])
            if 'guard' in branch and target['kind']=='register':guards[target['id']]=branch['guard']
            if index in union_guards and target['kind']=='register':guards[target['id']]=union_guards[index]
            continue
        if op=='write_start_ternary':
            stack.append((body,dict(op='ternary',target=e['target']),refined.copy()))
            continue
        if op in ('write_ternary_condition','write_ternary_true_expr','write_ternary_false_expr','write_end_ternary'):
            check(stack and stack[-1][1]['op']=='ternary','CONTROL',loc,op)
            parent,branch,saved=stack[-1]
            if op=='write_ternary_condition':
                check('cond' not in branch,'CONTROL',loc,op)
                branch['cond']=truth(operand(e['condition']));body=[]
            elif op=='write_ternary_true_expr':
                check('cond' in branch and 'yes' not in branch,'CONTROL',loc,op)
                store(branch['target'],operand(e['expr']))
                branch['yes']=body;body=[];refined=saved.copy()
            elif op=='write_ternary_false_expr':
                check('yes' in branch and 'no' not in branch,'CONTROL',loc,op)
                store(branch['target'],operand(e['expr']))
                branch['no']=body
            else:
                check('no' in branch,'CONTROL',loc,op)
                stack.pop();body=parent;refined=saved
                target=operand(branch['target'])
                if target['kind']=='register':facts.pop(target['id'],None)
                emit('if',condition=branch['cond'],yes=branch['yes'],no=branch['no'])
            continue
        if op=='write_unavailable_field':
            dst=operand(e['target'])
            check(reg.closed_program and name=='@implicit_new' and dst['kind']=='field' and
                  dst['type']=='Transform3D' and dst['name'].startswith('_') and dst['name'] not in info['exports'],
                  'PROFILE_GUARD',loc,'invalid unreachable field')
            emit('unavailable_field',field=dst['name'],where=loc)
            continue
        if op=='write_profile_guard':
            cond=operand(e['condition'])
            if e.get('reason')=='empty_dynamic_methods':
                previous=body[-1] if body else {}
                probe=previous.get('expr',{})
                check(reg.dynamic_methods==[] and e.get('expected') is True and
                      previous.get('op')=='store' and cond['kind']=='register' and
                      previous['dst'].get('id')==cond['id'] and probe.get('kind')=='scoped_method' and
                      probe.get('action')=='has' and probe.get('targets')==[] and
                      len(probe['args'])==2 and all(arg['kind']=='arg' for arg in probe['args']),
                      'METHOD_SCOPE',loc,'guard requires a mandatory empty-scope has_method probe')
            check(reg.closed_program and cond['type']=='bool' and type(e.get('expected'))==bool,
                  'PROFILE_GUARD',loc,'expected a closed-program boolean proof')
            emit('profile_guard',condition=cond,expected=e['expected'],where=loc)
            continue
        if op=='write_if':
            cond=truth(operand(e['condition']))
            branch={'op':'if','condition':cond,'line':line,'yes':[],'no':[]}
            body.append(branch);stack.append((body,branch,refined.copy()));body=branch['yes']
            if cond['kind']=='register' and cond['id'] in guards:
                slot,ty=guards[cond['id']];refined[slot]=ty
            continue
        if op=='write_else':
            check(stack and body is stack[-1][1].get('yes'),'CONTROL',loc,op)
            body=stack[-1][1]['no'];refined=stack[-1][2].copy();continue
        if op=='write_endif':
            check(stack and stack[-1][1]['op']=='if','CONTROL',loc,op)
            body,_,refined=stack.pop();continue
        if op=='write_return':
            # Since the 4.8 adapter, typed returns can require an explicit conversion.
            # Accept only conversions whose runtime representation we can prove.
            check(isinstance(e.get('use_conversion'),bool),'PROTOCOL',loc,'write_return.use_conversion')
            value=operand(e['return_value'])
            if e['use_conversion']:
                target=start.get('return_type')
                # A typed parameter cannot be relabelled as Variant to take
                # the dynamic conversion path. Check the raw address before
                # applying flow refinements from the enclosing branches.
                if value.get('kind')=='arg' and e['return_value']['t']=='Variant':
                    declared=result['params'][value['id']]['type']
                    check(declared=='Variant','RETURN_CONVERSION',loc,'inconsistent parameter type '+declared)
                if target=='PackedStringArray' and containers.family(value['type'])=='Array':
                    reg.feature('packed_strings',loc)
                    value=dict(kind='collection',type=target,helper='packedStrings',args=[value])
                elif target=='int' and value['type']=='bool':
                    reg.feature('collections',loc)
                    value=dict(kind='collection',type='int',helper='boolInteger',args=[value])
                elif target in ('Array','Dictionary') and value['type']=='Variant':
                    reg.feature('collections',loc)
                    value=dict(kind='collection',type=target,helper='collection'+target,args=[value])
                elif target in ('String','StringName','bool','Array[Dictionary]') and value['type']=='Variant':
                    reg.feature('collections',loc)
                    helper={'bool':'checkedBool','Array[Dictionary]':'checkedDictionaries'}.get(target,'checkedString')
                    value=dict(kind='collection',type=target,helper=helper,args=[value])
                elif (reg.script(target) or (target in reg.classes and 'Object' in reg.lineage(target))) and (value['type'] in ('Variant','Nil') or 'Object' in reg.lineage(value['type'])):
                    if target in reg.classes:reg.use(target,loc)
                    value=dict(kind='convert',type=target,source=value)
                elif value['type']=='Variant' and target in NUMBERS:
                    reg.feature('collections',loc)
                    number=dict(kind='collection',helper='collectionNumber',type='float',args=[value])
                    value=dict(kind='convert',type=target,source=number)
                elif {target,value['type']}=={'String','StringName'}:
                    # Both types use primitive strings in the JS ABI. Keep the
                    # declared return type on the caller's register.
                    pass
                elif target!=value['type'] or target in NUMBERS:
                    check(target in NUMBERS and value['type'] in NUMBERS,'RETURN_CONVERSION',loc,
                          str(value['type'])+' -> '+str(target),'only typed int/float conversions are supported')
                    value={'kind':'convert','type':target,'source':value}
            emit('return',value=value);continue
        if op=='write_cast':
            src=operand(e['source']);ty=e.get('type')
            check(isinstance(ty,str) and e['target']['t']==ty,'NATIVE_CAST',loc,str(ty))
            if ty in NUMBERS and src['type'] in (*NUMBERS,'Variant'):
                if src['type']=='Variant':
                    reg.feature('collections',loc)
                    src=dict(kind='collection',helper='collectionNumber',type='float',args=[src])
                store(e['target'],dict(kind='convert',type=ty,source=src))
                continue
            if ty in ('Array','Dictionary') and (src['type']=='Variant' or containers.family(src['type'])==ty):
                reg.feature('collections',loc)
                helper='scriptArray' if ty=='Array' else 'collectionDictionary'
                store(e['target'],dict(kind='collection',helper=helper,type=ty,args=[src]))
                continue
            if ty=='RID' and src['type'] in ('Variant','RID'):
                reg.feature('rid',loc)
                store(e['target'],dict(kind='collection',helper='checkedRID',type=ty,args=[src]))
                continue
            if ty=='Callable' and src['type'] in ('Variant','Callable'):
                reg.feature('async',loc)
                store(e['target'],dict(kind='collection',helper='checkedCallable',type=ty,args=[src],
                                       callable_copy=True,**(metadata(src,reg,path) or {})))
                continue
            if ty in CAST_VALUES and src['type'] in (ty,'Variant'):
                if ty in VALUE_MODULES:reg.feature(VALUE_MODULES[ty],loc)
                reg.feature('collections',loc)
                store(e['target'],dict(kind='value_cast',type=ty,source=src))
                continue
            if containers.spatial_collection(ty) and e['target']['t']==ty:
                store(e['target'],containers.check_spatial_collection(reg,ty,src,loc))
                continue
            if ty in ('Array[Dictionary]','Array[Array]') and e['target']['t']==ty and src['type'] in (ty,'Variant'):
                reg.feature('collections',loc)
                helper='checkedArrays' if ty=='Array[Array]' else 'checkedDictionaries'
                store(e['target'],dict(kind='collection',helper=helper,type=ty,args=[src]))
                continue
            if ty.startswith('Array[') and e['target']['t']==ty==src['type'] and ty[6:-1] in containers.VALUES:
                containers.element_types(reg,ty,loc)
                store(e['target'],src)
                continue
            if (ty.startswith('Array[script:') and e['target']['t']==src['type']==ty and reg.script(ty[6:-1])):
                reg.feature('collections',loc)
                store(e['target'],dict(kind='object_array',type=ty,element=ty[6:-1],source=src))
                continue
            origins=src['type'].split(',')
            check((ty in reg.classes or reg.script(ty)) and ty==e['target']['t'] and
                  (reg.script(ty) or any(t in ('Node','Resource','AudioStreamPlayback','AudioEffectInstance','Tween','Tweener',
                                              'PacketPeer','MultiplayerAPI','WebRTCPeerConnection') for t in reg.lineage(ty))) and
                  all(t in ('Nil','Variant') or 'Object' in reg.lineage(t) for t in origins),
                  'NATIVE_CAST',loc,str(ty),'expected a linked node, resource, playback, tween or multiplayer class')
            reg.use(reg.script(ty)['base'] if reg.script(ty) else ty,loc)
            if 'Resource' in reg.lineage(ty):reg.feature('resources',loc)
            store(e['target'],dict(kind='native_as',source=src,type=ty,nullable=True));continue
        if op in ('write_assign_true','write_assign_false'):
            check(e['target']['t'] in ('bool','Variant'),'BOOLEAN_TARGET',loc,op)
            store(e['target'],dict(kind='literal',type='bool',value=op=='write_assign_true'))
            continue
        if op in ['write_assign','write_assign_with_conversion']:
            src=operand(e['source']);dst=e['target']
            if dst['t']==src['type'] and dst['t'] in containers.PACKED:
                # A Variant result can have a proven packed kind. In that
                # case the conversion requested by the recorder is identity.
                store(dst,src)
                continue
            if dst['t']=='Array' and src['type'] in containers.PACKED:
                reg.feature('collections',loc)
                store(dst,dict(kind='collection',helper='unpackArray',type='Array',args=[src]))
                continue
            if dst['t'] in containers.PACKED and (src['type']=='Variant' or containers.family(src['type'])=='Array'):
                packed=containers.PACKED[dst['t']]
                reg.feature(packed.feature,loc)
                store(dst,dict(kind='collection',helper=packed.construct,type=dst['t'],args=[src]))
                continue
            if op.endswith('conversion') or (dst['t']=='int' and src['type']=='float'):
                ty=dst['t']
                if ty in ('Dictionary','Array') and (src['type']=='Variant' or containers.family(src['type'])==ty):
                    reg.feature('collections',loc)
                    src=dict(kind='collection',helper='collection'+ty,type=ty,args=[src])
                elif src['type'] in ('Variant','Array',ty) and ty in ('Array[Dictionary]','Array[Array]'):
                    reg.feature('collections',loc)
                    helper='checkedArrays' if ty=='Array[Array]' else 'checkedDictionaries'
                    src=dict(kind='collection',helper=helper,type=ty,args=[src])
                elif containers.spatial_collection(ty):
                    src=containers.check_spatial_collection(reg,ty,src,loc)
                elif ty in CAST_VALUES and src['type']=='Variant':
                    reg.feature('collections',loc)
                    if ty in VALUE_MODULES:reg.feature(VALUE_MODULES[ty],loc)
                    src=dict(kind='value_cast',type=ty,source=src)
                elif ty.startswith('Array[script:') and reg.script(ty[6:-1]) and src['type'] in ('Array','Variant',ty):
                    reg.feature('collections',loc)
                    src=dict(kind='object_array',type=ty,element=ty[6:-1],source=src)
                elif ty=='RID' and src['type'] in ('Variant','RID'):
                    reg.feature('rid',loc)
                    src=dict(kind='collection',helper='checkedRID',type=ty,args=[src])
                elif src['type']=='Variant' and ty in ('String','StringName','bool'):
                    reg.feature('collections',loc)
                    helper='checkedBool' if ty=='bool' else 'checkedString'
                    src=dict(kind='collection',helper=helper,type=ty,args=[src])
                elif ty=='bool':
                    # The compiler may use a Variant slot even after the native
                    # property has been narrowed. JS truthiness is not a cast.
                    check(src['type']=='bool','CONVERSION',loc,ty,'a proven bool is required')
                elif ty in ('String','StringName') and src['type'] in ('String','StringName'):
                    src=dict(src,type=ty)
                elif ty==src['type']=='Callable':
                    pass
                elif ty==src['type'] and ty in (*CAST_VALUES,*RECTS,'Transform2D'):
                    # An operation such as lerp returns Variant in ClassDB but
                    # its concrete argument types already prove a value type.
                    pass
                else:
                    check(ty in NUMBERS or ty in reg.classes or reg.script(ty),'CONVERSION',loc,ty)
                    src={'kind':'convert','type':ty,'source':src}
            store(dst,src);continue
        if op=='write_construct' and e['type']=='Array' and len(e['arguments'])==1:
            src=operand(e['arguments'][0])
            check(e['target']['t'] in ('Array','Variant') and src['type'] in containers.PACKED,
                  'COLLECTION_CONSTRUCT',loc,src['type'])
            reg.feature('collections',loc)
            store(e['target'],dict(kind='collection',helper='unpackArray',type='Array',args=[src]))
            continue
        if op in ('write_construct_array','write_construct_typed_array','write_construct_dictionary',
                  'write_construct_typed_dictionary') or op=='write_construct' and e['type'] in ('Array','Dictionary'):
            values=[operand(v) for v in e['arguments']]
            store(e['target'],containers.construct(reg,e,values,loc))
            continue
        if op in ['clear_address','write_construct']:
            dst=e.get('target',e.get('address'));ty=e.get('type',dst['t'])
            a=[operand(v) for v in e.get('arguments',[])]
            if op=='clear_address' and containers.family(ty):
                reg.feature('collections',loc)
                store(dst,dict(kind='array' if containers.family(ty)=='Array' else 'dictionary',type=ty,args=[]))
                continue
            if ty=='Callable' and len(a)==2 and a[1]['kind']!='literal' and reg.dynamic_methods is not None:
                check(a[0]['type']=='Variant' or 'Object' in reg.lineage(a[0]['type']),'METHOD_SCOPE',loc,'Callable')
                check(a[1]['type'] in ('Variant','String','StringName'),'METHOD_SCOPE',loc,'Callable')
                reg.feature('script_methods',loc)
                store(dst,dict(kind='scoped_method',action='callable',type='Callable',args=a,targets=reg.dynamic_methods))
                continue
            if ty in space.TYPES:
                store(dst,space.construct(reg,ty,a,loc))
                continue
            if ty in VALUE_MODULES:reg.feature(VALUE_MODULES[ty],loc)
            if ty=='Transform2D' and len(a) in (2,4):
                formal=['float','Vector2'] if len(a)==2 else ['float','Vector2','float','Vector2']
                for i,arg in enumerate(a):
                    if arg['type']=='Variant':
                        reg.feature('collections',loc)
                        a[i]=dict(kind='collection',type=formal[i],args=[arg],
                                  helper='collectionVector' if formal[i]=='Vector2' else 'collectionNumber')
            if ty in (*VECTORS,'Vector3','Vector3i') and len(a)==1 and a[0]['type']=='Variant':
                reg.feature('script_convert',loc)
                tag={'Vector2':5,'Vector2i':6,'Vector3':9,'Vector3i':10}[ty]
                store(dst,dict(kind='collection',type=ty,helper='gdConvert',
                               args=[*a,dict(kind='literal',type='int',value=tag)]))
                continue
            if ty=='Color' and len(a) in (1,2):
                check(a[0]['type'] in ('Variant','String','StringName','Color') and
                      (len(a)==1 or a[1]['type'] in (*NUMBERS,'Variant')),'CONSTRUCTOR',loc,ty)
                reg.feature('color_string',loc)
                store(dst,dict(kind='collection',type=ty,helper='colorFromValue',args=a))
                continue
            if ty in VALUE_FIELDS and len(a) in ((3,4) if ty=='Color' else (len(VALUE_FIELDS[ty]),)) and any(v['type']=='Variant' for v in a):
                reg.feature('collections',loc)
                a=[dict(kind='collection',type='float',helper='collectionNumber',args=[v])
                   if v['type']=='Variant' else v for v in a]
            if ty in containers.PACKED:
                check(not a or len(a)==1 and (containers.family(a[0]['type'])=='Array' or a[0]['type'] in (ty,'Variant')),
                      'CONSTRUCTOR',loc,ty)
                packed=containers.PACKED[ty]
                reg.feature(packed.feature,loc)
                store(dst,dict(kind='collection',helper=packed.construct,type=ty,args=a)
                      if a else dict(kind='array',type=ty,args=[],packed_kind=packed.tag))
                continue
            if ty in NUMBERS and len(a)==1 and a[0]['type'] in ('String','StringName'):
                reg.feature('script_strings',loc)
                store(dst,dict(kind='collection',type=ty,helper='stringToFloat' if ty=='float' else 'stringToInt',args=a))
                continue
            if ty in NUMBERS and len(a)==1 and a[0]['type']=='bool':
                reg.feature('collections',loc)
                store(dst,dict(kind='collection',type=ty,helper='boolInteger',args=a))
                continue
            if ty in ('StringName','NodePath') and not a:
                store(dst,dict(kind='literal',type=ty,value=''));continue
            if ty in ('String','StringName','NodePath') and len(a)==1 and a[0]['type'] in ('String','StringName','NodePath','Variant'):
                if a[0]['type']=='Variant':
                    reg.feature('collections',loc)
                    store(dst,dict(kind='collection',helper='checkedString',type=ty,args=a))
                else:store(dst,dict(a[0],type=ty))
                continue
            if ty=='bool' and len(a)==1:
                store(dst,truth(a[0]))
                continue
            if ty in NUMBERS and len(a)==1 and a[0]['type'] in (*NUMBERS,'Variant'):
                if a[0]['type']=='Variant':
                    reg.feature('script_convert',loc)
                    src=dict(kind='collection',type=ty,helper='gdConvert',
                             args=[*a,dict(kind='literal',type='int',value=2 if ty=='int' else 3)])
                else:src=a[0]
                store(dst,dict(kind='convert',type=ty,source=src))
                continue
            if ty=='Signal':
                if not a:
                    store(dst,dict(kind='nil',type='Signal'));continue
                if len(a)==1 and a[0]['type']=='Signal':
                    store(dst,a[0]);continue
                check(len(a)==2 and a[1]['kind']=='literal' and a[1]['type'] in ('String','StringName'),
                      'SIGNAL_TARGET',loc,ty,'literal signal name required')
                owner='script:'+path if a[0]['kind']=='self' else a[0]['type']
                key=symbol(a[1]['value'],loc)
                arity=reg.signal(owner,key,loc)
                store(dst,dict(kind='get',base=a[0],name=key,type='Signal',signal_arity=arity,
                               signal_owner=owner,signal_name=key))
                continue
            if ty=='Callable':
                reg.feature('async',loc)
                if not a:
                    store(dst,dict(kind='nil',type='Callable'));continue
                if len(a)==1 and a[0]['type'] in ('Callable','Variant'):
                    store(dst,dict(kind='collection',type='Callable',helper='checkedCallable',args=a,
                                   callable_copy=True,**(metadata(a[0],reg,path) or {})));continue
                check(len(a)==2 and a[0]['kind']=='self' and a[1]['kind']=='literal' and
                      a[1]['type'] in ('StringName','String') and symbol(a[1]['value'],loc) in signatures,
                      'CALLABLE_TARGET',loc,'Callable','static own method required')
                store(dst,dict(kind='method',type='Callable',callable_name=a[1]['value']))
                continue
            if ty in ('Variant','Nil') or ty in reg.native or reg.script(ty):
                check(op=='clear_address','CONSTRUCTOR',loc,ty)
                store(dst,{'kind':'nil','type':'Nil'});continue
            check(can_construct(ty,a),'CONSTRUCTOR',loc,ty)
            store(dst,{'kind':'construct','type':ty,'args':a});continue
        if op=='write_binary_operator':
            a=operand(e['left_operand']);b=operand(e['right_operand']);operator=e['operator']
            if a['type'] in space.TYPES or b['type'] in space.TYPES:
                operation=space.binary(reg,operator,a,b,loc)
                if operation:
                    store(e['target'],operation)
                    continue
            if operator in ('==','!=','<','>','<=','>=') and 'int' in (a['type'],b['type']):
                # ClassDB keeps native enum names on MethodBind return types,
                # while the compiler emits numeric literals for their values.
                for value in (a,b):
                    if value['type'].startswith('enum::') and any(
                            m.get('return_value',{}).get('type')==value['type'] for m in reg.methods.values()):
                        if value is a:a=dict(a,type='int')
                        else:b=dict(b,type='int')
            # ClassDB resource picker hints can list several concrete types.
            # Keep the union for property dispatch, but all arms allow null.
            if operator in ('==','!=') and 'Nil' in (a['type'],b['type']):
                other=b['type'] if a['type']=='Nil' else a['type']
                if ',' in other and all('Resource' in reg.lineage(t) for t in other.split(',')):
                    store(e['target'],dict(kind='binary',left=a,right=b,operator=operator,type='bool'))
                    continue
            # The pattern compiler guards equality with a type check. A
            # Vector2 scrutinee can never match an integer enum arm. Do not
            # generalize this to arbitrary incompatible equality expressions.
            if (operator=='==' and a['type']=='Vector2' and b['type']=='int' and b['kind']=='literal'
                    and e['left_operand']['m']=='local' and index>0 and index+1<len(events)
                    and events[index-1]['op']=='write_and_left_operand'
                    and events[index+1]['op']=='write_and_right_operand'
                    and events[index+1]['right_operand']==e['target']
                    and next((v['name'] for v in reversed(events[:index]) if v['op']=='add_local' and
                              v['out']==e['left_operand']['i']),None)=='@match_value'):
                store(e['target'],dict(kind='literal',value=False,type='bool'))
                continue
            if operator=='%' and a['type'] in ('String','StringName') and containers.family(b['type'])=='Array':
                reg.feature('script_math',loc)
                store(e['target'],dict(kind='collection',helper='formatValues',type='String',args=[a,b]))
                continue
            if operator=='%' and a['type'] in ('String','StringName') and b['type'] in ('int','float','Nil','String','StringName','Variant'):
                reg.feature('script_math',loc)
                if b['type'] in ('String','StringName') and a['kind']=='literal' and a['value'].replace('%%','').count('%')==1 and '%s' in a['value'].replace('%%',''):
                    store(e['target'],dict(kind='collection',helper='formatText',type='String',args=[a,b]))
                else:
                    store(e['target'],dict(kind='collection',helper='formatSingle',type='String',args=[a,b]))
                continue
            if operator=='*' and a['type']==b['type']=='Color':
                reg.feature('script_math',loc)
                store(e['target'],dict(kind='collection',helper='colorProduct',type='Color',args=[a,b]))
                continue
            if (a['type']==b['type']=='Color' and operator in ('+','-','/') or
                    a['type']=='Color' and b['type'] in NUMBERS and operator in ('*','/') or
                    a['type'] in NUMBERS and b['type']=='Color' and operator=='*'):
                reg.feature('color_math',loc)
                left,right=(a,b) if a['type']=='Color' else (b,a)
                store(e['target'],dict(kind='collection',type='Color',helper='colorBinary',
                                      args=[left,right,dict(kind='literal',type='String',value=operator)]))
                continue
            if operator=='/' and a['type']=='Vector2' and b['type'] in NUMBERS:
                reg.feature('script_math',loc)
                store(e['target'],dict(kind='collection',helper='vectorDivide',type='Vector2',args=[a,b]))
                continue
            if operator in ('/','*') and a['type']==b['type']=='Vector2':
                reg.feature('script_math',loc)
                store(e['target'],dict(kind='collection',helper='vectorRatio' if operator=='/' else 'vectorProduct',
                                       type='Vector2',args=[a,b]))
                continue
            if a['type'] in ALL_VECTORS or b['type'] in ALL_VECTORS:
                left,right=(b,a) if a['type'] in NUMBERS and operator=='*' else (a,b)
                lt,rt=left['type'],right['type']
                if lt==rt and operator in ('<','>','<=','>='):
                    reg.feature('vector_math',loc)
                    store(e['target'],dict(kind='collection',type='bool',helper='vecCompare',
                        args=[left,right,dict(kind='literal',type='String',value=operator)]))
                    continue
                if (lt in ALL_VECTORS and (lt not in VECTORS or operator in ('/','%') or lt==rt and operator=='*')
                        and (lt==rt and operator in ('+','-','*','/') or rt in NUMBERS and operator in ('*','/')
                             or lt.endswith('i') and rt in ('int',lt) and operator=='%')):
                    reg.feature('vector_math',loc)
                    promote=lt.endswith('i') and rt=='float'
                    store(e['target'],dict(kind='collection',type=lt[:-1] if promote else lt,helper='vecBinary',
                        args=[left,right,dict(kind='literal',type='String',value=operator),
                              dict(kind='literal',type='bool',value=promote)]))
                    continue
            if (operator in ('+','==','!=') and ((containers.family(a['type'])=='Array' and containers.family(b['type'])=='Array')
                    or a['type']==b['type'] and a['type'] in containers.PACKED)):
                reg.feature('collections',loc)
                helper='arrayJoinCopy' if operator=='+' else 'arrayEquals'
                ty=(a['type'] if a['type']==b['type'] else 'Array') if operator=='+' else 'bool'
                value=dict(kind='collection',helper=helper,type=ty,args=[a,b])
                if operator=='!=':value=dict(kind='unary',type='bool',operator='not',source=value)
                store(e['target'],value)
                continue
            if a['type']=='Transform2D' and (operator=='*' and b['type'] in ('Vector2','Transform2D') or
                    operator in ('==','!=') and b['type']=='Transform2D'):
                reg.feature('transform_2d',loc)
                store(e['target'],dict(kind='binary',left=a,right=b,operator=operator,type=b['type'] if operator=='*' else 'bool'))
                continue
            if operator in ('&','|','^','<<','>>') and all(x['type'] in ('int','Variant') for x in (a,b)):
                reg.feature('collections',loc)
                a,b=[dict(kind='collection',helper='checkedInteger',type='int',args=[x])
                     if x['type']=='Variant' else x for x in (a,b)]
                store(e['target'],dict(kind='collection',helper='integerShift' if operator in ('<<','>>') else 'integerBits',type='int',
                      args=[a,b,dict(kind='literal',type='String',value=operator)]))
                continue
            if operator in ('==','!=') and 'Variant' in (a['type'],b['type']) and (
                    reg.script(a['type']) or reg.script(b['type'])):
                reg.feature('collections',loc)
                value=dict(kind='collection',helper='scriptIdentity',type='bool',args=[a,b])
                if operator=='!=':value=dict(kind='unary',type='bool',operator='not',source=value)
                store(e['target'],value)
                continue
            if operator in ('==','!=') and 'Nil' in (a['type'],b['type']) and any(
                    x['type'] in ('String','StringName') or containers.family(x['type']) for x in (a,b)):
                reg.feature('collections',loc)
                cmp=dict(kind='collection',helper='variantEqual',type='bool',args=[a,b])
                store(e['target'],cmp if operator=='==' else dict(kind='unary',type='bool',operator='not',source=cmp))
                continue
            if (operator=='in' and a['kind']=='literal' and a['type'] in ('String','StringName') and
                    'Object' in reg.lineage(b['type']) and absent_member(reg,a['value'])):
                reg.feature('collections',loc)
                store(e['target'],dict(kind='collection',type='bool',helper='noLinkedMethod',args=[b]))
                continue
            if operator=='in' and (containers.family(b['type']) in ('Array','Dictionary') or b['type'] in ('Variant','String','StringName',*containers.PACKED)):
                reg.feature('collections',loc)
                member={'Array':'arrayHas','Dictionary':'dictionaryHas'}.get(containers.family(b['type']),'variantContains')
                store(e['target'],dict(kind='collection',helper=member,type='bool',args=[b,a]))
                continue
            if 'Variant' in (a['type'],b['type']):
                reg.feature('collections',loc)
                if operator in ('==','!='):
                    value=dict(kind='collection',helper='variantEqual',type='bool',args=[a,b])
                    if operator=='!=':value=dict(kind='unary',type='bool',operator='not',source=value)
                    store(e['target'],value)
                    continue
                if operator in ('<','<=','>','>=') and all(v['type'] in (*NUMBERS,'Variant') for v in (a,b)):
                    a,b=[dict(kind='collection',helper='collectionNumber',type='float',args=[v])
                         if v['type']=='Variant' else v for v in (a,b)]
                if operator in ('/','%') and {a['type'],b['type']}<={'Variant','int'}:
                    helper='variantDivideInteger' if b['type']=='int' else 'variantDivide'
                    if operator=='%':helper='variantRemainder'
                    store(e['target'],dict(kind='collection',helper=helper,type='Variant',args=[a,b]))
                    continue
                if operator in ('+','-','*') or operator=='/' and 'float' in (a['type'],b['type']):
                    types={a['type'],b['type']}
                    check(types<={'Variant','int','float','Vector2'} or operator=='+' and 'String' in types,
                          'OPERATOR',loc,a['type']+operator+b['type'])
                    ty='Vector2' if 'Vector2' in types else 'Variant'
                    store(e['target'],dict(kind='collection',helper='variantArithmetic',type=ty,
                          args=[a,b,dict(kind='literal',type='String',value=operator)]))
                    continue
            if a['type']==b['type']=='bool' and operator in ('and','or'):
                # Both operands already evaluated by the compiler (e.g. match
                # patterns). Source short-circuiting uses write_*_operand.
                store(e['target'],dict(kind='binary',left=a,right=b,operator='&&' if operator=='and' else '||',type='bool'))
                continue
            check((a['type']==b['type']=='int' and operator=='%') or
                  (a['type'] in NUMBERS and b['type'] in NUMBERS and operator in ['+','-','*','/','>','<','>=','<=','==','!=']) or
                  (a['type'] in NUMBERS and b['type'] in VECTORS and operator=='*') or
                  (a['type'] in ('String','StringName') and b['type'] in ('String','StringName') and operator=='+') or
                  (operator in ('==','!=') and {a['type'],b['type']}=={'String','StringName'}) or
                  (a['type'] in VECTORS and ((b['type']==a['type'] and operator in ['+','-']) or (b['type'] in NUMBERS and operator=='*'))) or
                  (operator in ['==','!='] and a['type']==b['type'] in (*VALUE_FIELDS,*RECTS)) or
                  (operator in ['==','!='] and (a['type']==b['type'] in ('bool','String','StringName','NodePath','RID')
                   or {a['type'],b['type']} <= {'Nil','Signal'}
                   or {a['type'],b['type']} <= {'Nil','Callable'}
                   or all(ty=='Nil' or 'Object' in reg.lineage(ty) for ty in (a['type'],b['type'])))),'OPERATOR',loc,a['type']+operator+b['type'])
            ty=e['target']['t']
            if operator in ('>','<','>=','<=','==','!='):ty='bool'
            if operator in ('+','-','*','/','%') and a['type'] in NUMBERS and b['type'] in NUMBERS:
                ty='float' if 'float' in (a['type'],b['type']) else 'int'
            if VECTORS.intersection((a['type'],b['type'])) and operator in ('+','-','*'):
                ty='Vector2' if {'float','Vector2'}.intersection((a['type'],b['type'])) else 'Vector2i'
            store(e['target'],{'kind':'binary','left':a,'right':b,'operator':operator,'type':ty});continue
        if op=='write_unary_operator':
            a=operand(e['left_operand'])
            if a['type'] in ('Quaternion','Plane') and e['operator'] in ('unary-','unary+'):
                space.feature(reg,a['type'],loc)
                helper='planeNegative' if a['type']=='Plane' else 'quaternionNegative'
                store(e['target'],a if e['operator']=='unary+' else space.helper(a['type'],helper,a))
                continue
            if e['operator']=='unary-' and a['type']=='Color':
                reg.feature('color_math',loc)
                store(e['target'],dict(kind='collection',helper='colorNegative',type='Color',args=[a]))
                continue
            if e['operator']=='unary-' and a['type'] in ALL_VECTORS-VECTORS:
                reg.feature('vector_math',loc)
                store(e['target'],dict(kind='collection',helper='vecNegate',type=a['type'],args=[a]))
                continue
            if e['operator']=='unary-' and a['type'] in ('Variant','Vector2','Vector2i'):
                reg.feature('collections',loc)
                store(e['target'],dict(kind='collection',helper='variantNegate',type=a['type'],args=[a]))
                continue
            if e['operator']=='~' and a['type']=='int':
                reg.feature('collections',loc)
                store(e['target'],dict(kind='collection',helper='integerBits',type='int',
                      args=[a,dict(kind='literal',type='int',value=-1),dict(kind='literal',type='String',value='^')]))
                continue
            if e['operator']=='not':a=truth(a)
            check((a['type'] in NUMBERS and e['operator']=='unary-') or (a['type']=='bool' and e['operator']=='not'),'UNARY',loc,e['operator'])
            store(e['target'],{'kind':'unary','type':a['type'],'operator':e['operator'],'source':a});continue
        if op=='write_type_test':
            ty=e['type'];a=operand(e['source']);target=operand(e['target'])
            if ty in space.TYPES and target['kind']=='register':
                space.feature(reg,ty,loc)
                if e['source']['m'] in ('arg','local'):guards[target['id']]=((e['source']['m'],e['source']['i']),ty)
                store(e['target'],dict(kind='is',source=a,test=ty,type='bool'))
                continue
            if index in unavailable_tests:
                store(e['target'],dict(kind='literal',type='bool',value=False))
                continue
            native=reg.script(ty)['base'] if reg.script(ty) else ty
            if ty in ('String','Array','Dictionary','bool') and target['kind']=='register':
                reg.feature('collections',loc)
                check(a['type']!='Variant' or ty!='String' or any(
                    v.get('resource_settings') and v.get('arguments',[{}])[0]==e['source'] for v in events),
                    'TYPE_TEST',loc,ty,'unboxed StringName and String require a proven source')
                if e['source']['m'] in ('arg','local'):guards[target['id']]=((e['source']['m'],e['source']['i']),ty)
                value=dict(kind='collection',helper='scriptValueIs',type='bool',
                           args=[a,dict(kind='literal',type='String',value=ty)])
                if a['type'] in ('StringName','NodePath',*containers.PACKED):
                    value=dict(kind='literal',type='bool',value=False)
                store(e['target'],value)
                continue
            check((reg.script(ty) or native=='InputEventScreenTouch' or native in reg.classes and
                  (native in ('Tween','SceneState','TranslationDomain') or 'Tweener' in reg.lineage(native) or 'Node' in reg.lineage(native) or
                   'InputEvent' in reg.lineage(native) or 'Resource' in reg.lineage(native) or
                   'AudioStreamPlayback' in reg.lineage(native) or 'AudioEffectInstance' in reg.lineage(native) or
                   native=='WebRTCPeerConnection' or 'PacketPeer' in reg.lineage(native) or 'MultiplayerAPI' in reg.lineage(native))) and
                  target['kind']=='register' and (a['type'] in ('Variant','Nil') or 'Object' in reg.lineage(a['type'])),
                  'TYPE_TEST',loc,ty)
            reg.use(native,loc)
            if e['source']['m'] in ('arg','local'):
                guards[target['id']]=((e['source']['m'],e['source']['i']),ty)
            store(e['target'],{'kind':'is','source':a,'test':ty});continue
        if op in ('write_set_member','write_get_member','write_get_named','write_set_named'):
            base={'kind':'self','type':info['base']} if op.endswith('_member') else operand(e['target'] if op=='write_set_named' else e['source'])
            key=symbol(e['name'],loc);write=op.startswith('write_set')
            if op.endswith('_named'):guard_receiver(base,key,'write a property' if write else 'read a property')
            if base['kind']=='self' and key in info['fields'] and op.endswith('_named'):
                base=dict(base,type='script:'+path)
            if not write and key=='emit' and base['type']=='Signal' and 'signal_arity' in base:
                reg.feature('async',loc)
                count=base['signal_arity']
                store(e['target'],dict(kind='collection',type='Callable',helper='signalEmitter',
                    args=[base,dict(kind='literal',type='int',value=count)],callable_name='emit',
                    callable_params=['Variant']*count,callable_result='Nil',callable_suspends=False))
                continue
            if base['kind']=='script_ref':
                target_path=base['path']
                target_spec=reg.scripts[target_path]
                if not write and key in target_spec.get('statics',()):
                    reg.feature('async',loc)
                    store(e['target'],dict(kind='static_method',type='Callable',path=target_path,
                                           **callback_spec(reg,target_path,key)))
                    continue
                if not write and key in target_spec.get('inner_classes',{}):
                    inner_path=target_spec['inner_classes'][key]
                    store(e['target'],dict(kind='script_ref',type='GDScript',path=inner_path,script_path=inner_path))
                    continue
                sv_list=target_spec.get('static_vars',[])
                sv_idx=next((i for i,(n,_) in enumerate(sv_list) if n==key),None)
                if sv_idx is not None:
                    slot=dict(kind='static_slot',path=target_path,index=sv_idx,type=sv_list[sv_idx][1])
                    if write:emit('store',dst=slot,expr=operand(e['source']))
                    else:store(e['target'],slot)
                    continue
                if not write and key in target_spec.get('constants',{}):
                    cval=target_spec['constants'][key]
                    if isinstance(cval,dict) and 'k' in cval:
                        store(e['target'],dict(kind='literal',type=cval['k'],value=cval['v']))
                    else:
                        cty='bool' if type(cval) is bool else 'int' if type(cval) is int else 'float' if type(cval) is float else 'String'
                        store(e['target'],dict(kind='literal',type=cty,value=cval))
                    continue
            if base['type']=='Variant' and op=='write_set_named':
                targets=[p for p,s in sorted(reg.scripts.items()) if key in s['fields']]
                native=[t for t in reg.field_owners('Variant',key) if key not in reg.classes[t][1].get('readonly','').split()]
                if reg.closed_program or targets or native or key in VARIANT_FIELDS:
                    assigned=fields.assignment(reg,base,key,operand(e['source']),targets,native,loc)
                    if key in VARIANT_FIELDS and e['target']['m'] in ('local','member','arg','temp'):
                        store(e['target'],assigned)
                    else:
                        emit('do',expr=assigned)
                    continue
            if base['type']=='Variant' and not write and op=='write_get_named':
                targets=[p for p,s in sorted(reg.scripts.items()) if key in s['fields'] or key in s['signals']]
                methods=[p for p,s in sorted(reg.scripts.items()) if key in s['methods'] and key not in s.get('statics',())]
                native=reg.field_owners('Variant',key)
                # The same name can denote a Dictionary key and a method or
                # signal of an unrelated script. Only a proven callable use
                # selects the static signal/method binding path below.
                following=next((v for v in events[index+1:] if v['op'] not in META),{})
                invocation=(following.get('base')==e['target'] and
                            following.get('function_name',following.get('method')) in
                            ('emit','connect','disconnect','is_connected','call','bind','callv','call_deferred'))
                if (reg.closed_program or targets or native or key in VARIANT_FIELDS) and e['target']['t'] not in ('Signal','Callable') and not invocation:
                    reg.feature('collections',loc)
                    for owner in native:reg.prop(owner,key,loc)
                    store(e['target'],dict(kind='variant_field',type='Variant',source=base,name=key,targets=targets,native=native,methods=methods))
                    continue
            if containers.family(base['type'])=='Dictionary':
                key_expr=dict(kind='literal',type='String',value=key)
                item=operand(e['source']) if write else None
                operation=containers.access(reg,base,key_expr,loc,item)
                if write:emit('do',expr=operation)
                else:store(e['target'],operation)
                continue
            if base['type'] in space.WIDTH:
                store(e['target'],space.component(reg,base,key,operand(e['source']) if write else None,loc))
                continue
            if base['type'] in RECTS:
                check(key in ('position','size','end'),'RECT_FIELD',loc,key)
                if write:
                    value=operand(e['source'])
                    check(value['type']==RECTS[base['type']],'RECT_FIELD',loc,key)
                    reg.feature('rect_math',loc)
                    store(e['target'],dict(kind='collection',type=base['type'],helper='rectUpdate',
                        args=[base,dict(kind='literal',type='String',value=key),value]))
                else:
                    store(e['target'],dict(kind='get',base=base,name=key,type=RECTS[base['type']]))
                continue
            if base['type']=='Transform2D':
                reg.feature('transform_2d',loc)
                check(key in ('x','y','origin'),'TRANSFORM_FIELD',loc,key)
                if write:
                    value=operand(e['source'])
                    check(value['type']=='Vector2','TRANSFORM_FIELD',loc,key)
                    store(e['target'],dict(kind='component',type='Transform2D',base=base,name=key,value=value))
                else:store(e['target'],dict(kind='get',base=base,name=key,type='Vector2'))
                continue
            if base['type']=='Color' and key in ('h','s','v','r8','g8','b8','a8'):
                reg.feature('color_math',loc)
                args2=[base,dict(kind='literal',type='String',value=key)]
                if write:
                    value=operand(e['source'])
                    check(value['type'] in NUMBERS,'VECTOR_WRITE',loc,key)
                    store(e['target'],dict(kind='collection',type='Color',helper='colorUpdate',args=args2+[value]))
                else:
                    store(e['target'],dict(kind='collection',type='int' if key.endswith('8') else 'float',
                                           helper='colorField',args=args2))
                continue
            if base['type'] in VALUE_FIELDS:
                if base['type'] in VALUE_MODULES:reg.feature(VALUE_MODULES[base['type']],loc)
                check(key in tuple(VALUE_FIELDS[base['type']]),'VECTOR_FIELD',loc,key)
                if write:
                    value=operand(e['source'])
                    if value['type']=='Variant':
                        reg.feature('collections',loc)
                        value=dict(kind='collection',helper='collectionNumber',type='float',args=[value])
                    check(value['type'] in NUMBERS,'VECTOR_WRITE',loc,key)
                    store(e['target'],{'kind':'component','type':base['type'],'base':base,'name':key,'value':value})
                else:store(e['target'],{'kind':'get','base':base,'name':key,'type':'int' if base['type'] in ('Vector2i','Vector3i','Vector4i') else 'float'})
                continue
            if not write:
                if base['kind']=='self' and key in signatures:
                    store(e['target'],dict(kind='method',type='Callable',**callback_spec(reg,path,key)))
                    continue
                if reg.script(base['type']) and key in reg.signatures(base['type'][7:]):
                    target_path=base['type'][7:]
                    store(e['target'],dict(kind='method',type='Callable',receiver=base,
                                           **callback_spec(reg,target_path,key)))
                    continue
                if e['target']['t']=='Callable' or (base['kind']=='self' and key not in info['fields'] and
                        native_call(reg,base['type'],key,loc)) or (next((v for v in events[index+1:] if v['op'] not in META),{}).get('base')==e['target'] and
                        next((v for v in events[index+1:] if v['op'] not in META),{}).get('function_name') in ('call','callv','call_deferred','bind','unbind')):
                    ndesc=native_call(reg,base['type'],key,loc)
                    if ndesc:
                        reg.method(ndesc,ndesc['argc'],loc)
                        reg.feature('async',loc)
                        sig_info=reg.methods[ndesc['class'],key]
                        params=[p['type'] for p in sig_info.get('arguments',[])]
                        min_params=sum('default_value' not in p for p in sig_info.get('arguments',[]))
                        ret=sig_info.get('return_value',{}).get('type','Nil')
                        store(e['target'],dict(kind='method',type='Callable',receiver=base,
                                               callable_name=key,callable_params=params,callable_min_params=min_params,callable_result=ret,callable_suspends=False))
                        continue
                nargs=info.get('signal_arity',{}).get(key) if base['kind']=='self' else None
                if nargs is None:nargs=reg.signal(base['type'],key,loc,optional=True)
                if nargs is not None:
                    store(e['target'],{'kind':'get','base':base,'name':key,'type':'Signal','signal_arity':nargs,'signal_owner':base['type'],'signal_name':key})
                    continue
                if base['kind']!='self':
                    candidates,nargs=reg.signal_receivers(base['type'],key,loc)
                    if candidates:
                        receiver=dict(kind='receiver',source=base,targets=candidates,name=key)
                        store(e['target'],dict(kind='get',base=receiver,name=key,type='Signal',signal_arity=nargs,
                                               signal_owner='script:'+candidates[0],signal_name=key))
                        continue
                    nsig_owners,nargs=reg.native_signals(base['type'],key,loc)
                    if nsig_owners:
                        receiver=dict(kind='receiver',source=base,native=nsig_owners,name=key)
                        store(e['target'],dict(kind='get',base=receiver,name=key,type='Signal',signal_arity=nargs,
                                               signal_owner=nsig_owners[0],signal_name=key))
                        continue
                candidates,_=reg.receivers(base['type'],key,loc,'reference')
                if candidates and base['kind']!='self':
                    receiver=dict(kind='receiver',source=base,targets=candidates,name=key)
                    signatures_for_key=[callback_spec(reg,p,key) for p in candidates]
                    meta=signatures_for_key[0] if all(v==signatures_for_key[0] for v in signatures_for_key) else {}
                    store(e['target'],dict(kind='method',type='Callable',receiver=receiver,
                                           method_name=key,**meta))
                    continue
            targets=[]
            try:prop_type=reg.prop(base['type'],key,loc,write)
            except Unsupported as error:
                if error.issue['code']!='MISSING_PROPERTY':raise
                if base['kind']=='self':
                    # A base Node script can be attached to a more specific
                    # class. Require every reachable scene attachment to
                    # supply the same property contract and check it at use.
                    native=sorted({node['type'] for _,node in reg.node_origins[path]})
                    if not native:raise
                    properties={reg.prop(t,key,loc,write) for t in native}
                    check(len(properties)==1,'AMBIGUOUS_FIELD',loc,key)
                    targets=[];prop_type=properties.pop()
                    base=dict(kind='receiver',source=base,native=native,name=key)
                else:
                    targets,script_type=reg.receivers(base['type'],key,loc)
                    native,native_type=reg.native_properties(base['type'],key,loc,write)
                    if not native and not targets:raise
                    prop_type=fields.common_type(reg,script_type,native_type,loc,key)
                    if write and native:
                        emit('do',expr=fields.assignment(reg,base,key,operand(e['source']),targets,native,loc))
                        continue
                    base=dict(kind='receiver',source=base,native=native,targets=targets,name=key)
            if write:
                value=operand(e['value'] if op.endswith('member') else e['source'])
                if (key=='stretch_mode' and base.get('type')=='TextureRect' and
                        (value['kind']!='literal' or value['value']==1)):
                    reg.feature('canvas_repeat',loc)
                if base.get('type')=='Engine' and key=='physics_jitter_fix':
                    check(value['type'] in NUMBERS,'JITTER_TYPE',loc,key)
                if base.get('type')=='Input' and key=='mouse_mode':
                    from input_bindings import display_usage
                    display_usage('set_mouse_mode',[value],loc)
                if key=='action' and base.get('type') in ('TouchScreenButton','InputEventAction'):
                    from input_bindings import written_action
                    written_action(reg,base['type'],value,loc)
                if targets:check(value['type']==prop_type,'SCRIPT_FIELD_TYPE',loc,key,prop_type)
                if key=='blend_mode' and base.get('type')=='CanvasItemMaterial' and value['kind']=='literal':
                    check(value['type']=='int' and value['value'] in (0,1),'MATERIAL_MODE',loc,key,'expected MIX or ADD')
                emit('set',base=base,name=key,value=value)
            else:
                recorded=trace_type(e['target']['t'])
                prop_type=trace_type(prop_type)
                if prop_type in ('Dictionary','Array') and containers.family(recorded)==prop_type and recorded!=prop_type:
                    containers.element_types(reg,recorded,loc)
                    prop_type=recorded
                field=dict(kind='get',base=base,name=key,type=prop_type)
                if prop_type=='Callable':field['callable_copy']=True
                store(e['target'],field)
            continue
        if op=='write_call_utility':
            fn=symbol(e['function'],loc)
            a=[operand(v) for v in e['arguments']]
            ty=reg.utility(fn,len(a),loc)
            if fn=='clamp':
                check(all(v['type'] in NUMBERS for v in a),'CLAMP_TYPE',loc,'numeric operands required')
                ty='float' if any(v['type']=='float' for v in a) else 'int'
            if fn=='seed':check(a[0]['type']=='int','SEED_TYPE',loc,fn)
            if fn in ('mini','maxi','clampi','absi','signi','randi_range','posmod','nearest_po2','wrapi','error_string','type_string','rand_from_seed'):
                if any(v['type']=='Variant' for v in a):
                    reg.feature('collections',loc)
                    a=[dict(kind='collection',helper='checkedInteger',type='int',args=[v])
                       if v['type']=='Variant' else v for v in a]
                check(all(v['type']=='int' for v in a),'INTEGER_UTILITY',loc,fn)
            if fn in ('tan','tanh','sinh','cosh','asinh','acosh','atanh','snappedi','is_nan','is_inf','is_finite',
                      'ease','step_decimals','cubic_interpolate','cubic_interpolate_in_time','cubic_interpolate_angle',
                      'cubic_interpolate_angle_in_time','bezier_interpolate','bezier_derivative','angle_difference',
                      'inverse_lerp','remap','rotate_toward','wrap','pingpong','randfn',
                      'sin','cos','sqrt','asin','acos','atan','atan2','exp','log','fmod','signf',
                      'deg_to_rad','rad_to_deg','is_equal_approx','is_zero_approx','smoothstep','move_toward',
                      'fposmod','snappedf','ceilf','ceili','floorf','roundf','wrapf',
                      'abs','absf','minf','maxf','clampf','floori','roundi','lerpf','lerp_angle','randf_range','pow','min','max'):
                if any(v['type']=='Variant' for v in a):
                    reg.feature('collections',loc)
                    a=[dict(kind='collection',helper='collectionNumber',type='float',args=[v])
                       if v['type']=='Variant' else v for v in a]
                check(all(v['type'] in NUMBERS for v in a),'NUMERIC_UTILITY',loc,fn)
                if fn=='abs':ty=a[0]['type']
                if fn=='wrap':ty='int' if all(v['type']=='int' for v in a) else 'float'
                if fn=='snappedi':check(a[1]['type']=='int','INTEGER_UTILITY',loc,fn)
                if fn in ('min','max'):
                    check(len(a)>=2,'ARGC',loc,fn)
                    ty='float' if any(v['type']=='float' for v in a) else 'int'
            if fn in ('sign','floor','ceil','round'):
                check(a[0]['type'] in (*NUMBERS,'Vector2','Vector2i','Variant'),'NUMERIC_UTILITY',loc,fn)
                ty=a[0]['type'] if a[0]['type'] in (*NUMBERS,'Vector2','Vector2i') else 'Variant'
            if fn=='snapped':
                check(all(v['type'] in (*NUMBERS,'Vector2','Vector2i','Variant') for v in a),'NUMERIC_UTILITY',loc,fn)
                ty=a[0]['type'] if a[0]['type'] in (*NUMBERS,'Vector2','Vector2i') else 'float'
            if fn=='lerp':
                left,right,weight=(v['type'] for v in a)
                if weight=='Variant':
                    reg.feature('collections',loc)
                    a[2]=dict(kind='collection',helper='collectionNumber',type='float',args=[a[2]])
                    weight='float'
                if left==right and left in space.LERP and weight in NUMBERS:
                    reg.feature(VALUE_MODULES[left],loc)
                    store(e['target'],space.helper(left,space.LERP[left],*a))
                    continue
                check(weight in NUMBERS and (left in (*NUMBERS,'Variant') and right in (*NUMBERS,'Variant') or
                      left in ('Vector2','Color','Variant') and right in ('Vector2','Color','Variant')),'LERP_TYPE',loc,fn)
                ty='float' if left in NUMBERS or right in NUMBERS else (left if left!='Variant' else right)
            if fn in ('str','print','printerr','prints','print_rich','printraw','print_verbose','printt','push_error','push_warning'):
                plain=('Nil','bool','String','StringName','NodePath','int','float')
                if any(v['type'] in ('Callable','Signal') for v in a):
                    reg.feature('callable_info',loc)
                    reg.feature('native_names',loc)
                    reg.feature('scripts',loc)
                check(all(v['type'] in (*plain,'Variant','Callable','Signal',*CAST_VALUES,*RECTS,'Transform2D',*containers.PACKED) or
                          containers.family(v['type']) for v in a),
                      'STRING_FORMAT',loc,fn,'scalar, built-in value or linked collection required')
                if any(v['type'] not in plain for v in a):reg.feature('value_text',loc)
            if fn=='type_convert':
                check(a[1]['type'] in ('int','Variant'),'CONVERT_TARGET',loc,fn)
                if a[1]['kind']=='literal':
                    tag=a[1]['value']
                    check(type(tag)==int and 0<=tag<len(reg.variant_names) and tag!=23,
                          'CONVERT_TARGET',loc,fn,'expected a supported Variant type')
                    ty=reg.variant_names[tag]
                    if ty in space.TYPES:space.feature(reg,ty,loc)
                    if ty in containers.PACKED:reg.feature(containers.PACKED[ty].feature,loc)
            if fn=='weakref':
                reg.use('WeakRef',loc)
                ty='WeakRef'
            if fn in ('instance_from_id','is_instance_id_valid'):
                check(a[0]['type'] in ('int','Variant'),'OBJECT_DOMAIN',loc,fn,'an instance ID is required')
            if fn in ('is_instance_valid','weakref'):
                check(a[0]['type'] in ('Nil','Object','Variant','RefCounted') or 'Object' in reg.lineage(a[0]['type']) or
                      reg.script(a[0]['type']),
                      'OBJECT_DOMAIN',loc,fn,'tracked runtime objects or null required')
            store(e['target'],dict(kind='utility',type=ty,name=fn,args=a))
            continue
        if op in ('write_get','write_set') and services.parameter_owner(reg,operand(
                e['target' if op=='write_set' else 'source'])):
            write=op=='write_set'
            base=operand(e['target'] if write else e['source'])
            key=operand(e['index'])
            arguments=[key,operand(e['source'])] if write else [key]
            call=services.animation_call(reg,base,arguments,loc,write)
            if write:emit('do',expr=call)
            else:store(e['target'],call)
            continue
        if op=='write_set' and containers.family(operand(e['target'])['type']):
            base=operand(e['target'])
            emit('do',expr=containers.access(reg,base,operand(e['index']),loc,operand(e['source'])))
            continue
        if op=='write_set' and operand(e['target'])['type']=='Variant':
            base=operand(e['target'])
            reg.feature('collections',loc)
            emit('do',expr=dict(kind='collection',type='Nil',helper='variantWrite',
                 args=[base,operand(e['index']),operand(e['source'])]))
            continue
        if op=='write_set' and operand(e['target'])['type'] in containers.PACKED:
            base=operand(e['target']);item=operand(e['source']);axis=operand(e['index'])
            packed=containers.PACKED[base['type']]
            check(axis['type'] in ('int','Variant'),'ARRAY_INDEX',loc,base['type'])
            containers.assignable(reg,packed.element,item,loc)
            reg.feature(packed.feature,loc)
            if axis['type']=='Variant':
                axis=dict(kind='collection',helper='checkedInteger',type='int',args=[axis])
            emit('do',expr=dict(kind='collection',type='Nil',helper=packed.write,args=[base,axis,item]))
            continue
        if op=='write_set' and operand(e['target'])['type'] in ('Basis','Quaternion','Projection'):
            store(e['target'],space.component(reg,operand(e['target']),operand(e['index']),operand(e['source']),loc))
            continue
        if op=='write_set' and operand(e['target'])['type'] in ('Vector2i','Vector4','Vector4i'):
            item=operand(e['source']);axis=operand(e['index']);base=operand(e['target'])
            check(axis['type'] in ('int','Variant') and item['type'] in (*NUMBERS,'Variant'),'VECTOR_INDEX',loc,base['type'])
            reg.feature('vector_math',loc)
            store(e['target'],dict(kind='collection',helper='vecSet',type=base['type'],args=[base,axis,item]))
            continue
        if op=='write_set' and operand(e['target'])['type'] in ('Vector3','Vector3i'):
            item=operand(e['source']);axis=operand(e['index']);base=operand(e['target'])
            check(axis['type'] in ('int','Variant') and item['type'] in (*NUMBERS,'Variant'),'VECTOR_INDEX',loc,base['type'])
            reg.feature('vector3_values',loc)
            store(e['target'],dict(kind='collection',helper='vector3WithComponent',type=base['type'],args=[base,axis,item]))
            continue
        if op=='write_set' and operand(e['target'])['type']=='Vector2':
            item=operand(e['source']);axis=operand(e['index']);base=operand(e['target'])
            check(axis['type']=='int' and item['type'] in (*NUMBERS,'Variant'),'VECTOR_INDEX',loc,'Vector2')
            reg.feature('script_math',loc)
            store(e['target'],dict(kind='collection',helper='vectorWithComponent',type='Vector2',args=[base,axis,item]))
            continue
        if op=='write_get':
            base=operand(e['source']);index=operand(e['index']);kind=base['type']
            if kind in ('Basis','Projection'):
                store(e['target'],space.component(reg,base,index,None,loc))
                continue
            if kind=='Variant' and index['type'] in (*containers.KEYS,'Variant'):
                reg.feature('collections',loc)
                store(e['target'],dict(kind='collection',helper='variantElement',type='Variant',args=[base,index]))
                continue
            if kind in ('Vector2','String') and index['type']=='int':
                helper,ty=('vectorComponent','float') if kind=='Vector2' else ('stringAt','String')
                reg.feature('script_math',loc)
                store(e['target'],dict(kind='collection',helper=helper,type=ty,args=[base,index]))
                continue
            if kind in VALUE_FIELDS and index['type'] in ('String','StringName','int','Variant'):
                reg.feature('collections',loc)
                value='int' if kind in ('Vector2i','Vector3i','Vector4i') else 'float'
                store(e['target'],dict(kind='collection',type=value,helper='valueComponent',
                    args=[base,index,dict(kind='literal',type='String',value=VALUE_FIELDS[kind])]))
                continue
            if kind=='Array' and index['type']=='Variant':
                index=dict(kind='collection',helper='checkedInteger',type='int',args=[index])
            if containers.family(kind)=='Dictionary' or kind=='Array':
                operation=containers.access(reg,base,index,loc)
                check(operation['type']=='Variant' or e['target']['t'] in ('Variant',operation['type']),'COLLECTION_TYPE',loc,kind)
                store(e['target'],operation)
                continue
            ty=kind[6:-1] if kind.startswith('Array[') and kind.endswith(']') else None
            if kind in containers.PACKED:
                ty=containers.PACKED[kind].element
                reg.feature(containers.PACKED[kind].feature,loc)
            if ty and index['type']=='Variant':
                reg.feature('collections',loc)
                index=dict(kind='collection',helper='checkedInteger',type='int',args=[index])
            check(ty and index['type']=='int' and (ty in VALUE_FIELDS or containers.value_type(reg,ty))
                  and e['target']['t'] in ('Variant',ty),'ARRAY_INDEX',loc,kind,'typed array and integer index required')
            reg.feature('variants',loc)
            item=dict(kind='index',type=ty,base=base,index=index)
            if base.get('descriptor')=='methods':item['descriptor']='method'
            store(e['target'],item)
            continue
        if op in ('write_call','write_call_self') and e['function_name'].startswith('@'):
            method=e['function_name'];prop=accessor(info,method,loc)
            a=[operand(v) for v in e['arguments']]
            check((op=='write_call_self' or e['base']['m']=='self') and
                  len(a)==(1 if prop['mode']=='set' else 0) and not awaited,'SCRIPT_ACCESSOR',loc,method)
            store(e['target'],dict(kind='call',base=dict(kind='self',type=info['base']),name=method,
                                   link='self.'+method,accessor=prop,args=a))
            continue
        if index in property_sites:
            store(e['target'],introspection.operation(reg,property_sites[index],e,operand(e['base']),loc))
            continue
        resolved=None;narrow=None
        if reg.dynamic_properties is not None and scoped_methods.method_name(e) in reflection.ACTIONS:
            scope=reflection.operation(reg,e,operand(e['base']),[operand(v) for v in e['arguments']],events,index,loc)
            if scope:
                store(e['target'],scope)
                continue
        if op=='write_call' and e['function_name'] in ('get','set') and e['arguments'] and (
                'Node' in reg.lineage(operand(e['base'])['type'])) and operand(e['arguments'][0])['kind']=='literal':
            method=e['function_name']
            api=next(m for m in reg.native['Object']['methods'] if m['name']==method)
            op='write_call_method_bind'
            e=dict(e,op=op,method={'class':'Object','name':method,'signature':api['hash'],'argc':len(api['arguments'])})
        if scoped_methods.method_name(e)=='call' and e['arguments'] and op!='write_call_async' and (
                'Object' in reg.lineage(operand(e['base'])['type'])):
            target=operand(e['arguments'][0])
            if target['kind']=='literal' and target['type'] in ('String','StringName'):
                native=symbol(target['value'],loc)
                api=next(m for m in reg.native['Object']['methods'] if m['name']=='call')
                check(op=='write_call' or e['method']['signature']==api['hash'] and e['method']['argc']==1,
                      'SIGNATURE',loc,'Object.call')
                owner=operand(e['base'])['type']
                if native not in ('call','callv','call_deferred') and not any(
                        native in s['methods'] for s in reg.scripts.values()):
                    resolved=native_call(reg,owner,native,loc)
                    if resolved:
                        params=reg.methods[resolved['class'],native].get('arguments',[])
                        values=[operand(v) for v in e['arguments'][1:]]
                        check_arguments(reg,values,[p['type'] for p in params[:len(values)]],loc,native)
                        op='write_call_method_bind'
                        e=dict(e,op=op,method=resolved,arguments=e['arguments'][1:])
        if reg.dynamic_methods is not None and scoped_methods.method_name(e) in scoped_methods.METHODS:
            bound=scoped_methods.reflective(reg,e,operand(e['base']),[operand(v) for v in e['arguments']],loc,awaited)
            if bound:
                store(e['target'],bound)
                continue
        if op=='write_call' and e.get('function_name')=='is_class':
            args_for_test=[operand(v) for v in e['arguments']]
            store(e['target'],services.class_test(reg,operand(e['base']),args_for_test,loc,True))
            continue
        if op=='write_call' and e['base']['m'] in ('temp','local','self','arg','member'):
            proven=operand(e['base'])['type']
            if proven=='Variant' and e['function_name'] in ('add_child','remove_child','move_child','get_children','get_child','get_child_count','queue_free','get_path','get_parent','get_node','get_node_or_null','add_sibling','reparent') and not any(
                    e['function_name'] in s['methods'] for s in reg.scripts.values()):
                narrow='Node'
                resolved=native_call(reg,narrow,e['function_name'],loc)
            if proven=='Variant' and e['function_name'] in ('tween_property','tween_callback','tween_method','tween_interval','tween_subtween','tween_await','parallel','chain','set_parallel','set_ease','set_trans','kill','is_running','custom_step','has_tweeners','get_total_elapsed_time','get_loops_left') and not any(
                    e['function_name'] in s['methods'] for s in reg.scripts.values()):
                narrow='Tween'
                resolved=native_call(reg,narrow,e['function_name'],loc)
            if proven=='Variant' and e['function_name'] in ('is_playing','play_backwards','advance') and not any(
                    e['function_name'] in s['methods'] for s in reg.scripts.values()):
                narrow='AnimationPlayer'
                resolved=native_call(reg,narrow,e['function_name'],loc)
            if proven=='Variant' and e['function_name'] in ('show','hide','get_global_mouse_position','get_local_mouse_position','set_material','get_material') and not any(
                    e['function_name'] in s['methods'] for s in reg.scripts.values()):
                narrow='CanvasItem'
                resolved=native_call(reg,narrow,e['function_name'],loc)
            if proven=='Variant' and e['function_name'] in ('grab_focus','add_theme_color_override','add_theme_font_size_override','add_theme_constant_override') and not any(
                    e['function_name'] in s['methods'] for s in reg.scripts.values()):
                narrow='Control'
                resolved=native_call(reg,narrow,e['function_name'],loc)
            if proven=='Variant' and e['function_name'] in ('set_shader_parameter','get_shader_parameter') and not any(
                    e['function_name'] in s['methods'] for s in reg.scripts.values()):
                narrow='ShaderMaterial'
                resolved=native_call(reg,narrow,e['function_name'],loc)
            if proven=='Variant' and e['function_name'] in ('get_instance_id','get_script') and not any(
                    e['function_name'] in s['methods'] for s in reg.scripts.values()):
                narrow='Object'
                resolved=native_call(reg,narrow,e['function_name'],loc)
            if proven=='Variant' and e['function_name'] in ('search','search_all') and not any(
                    e['function_name'] in s['methods'] for s in reg.scripts.values()):
                narrow='RegEx'
                resolved=native_call(reg,narrow,e['function_name'],loc)
            if (proven in reg.classes and (e['base']['t']=='Variant' or proven!=e['base']['t'])) or (
                    reg.script(proven) and e['function_name'] not in reg.signatures(proven[7:])):
                resolved=native_call(reg,proven,e['function_name'],loc)
            if not resolved and proven in reg.classes and (
                    'Node' in reg.lineage(proven) or 'Resource' in reg.lineage(proven)):
                call_name=e['function_name']
                choices=[t for (t,m),desc in reg.methods.items() if m==call_name and t!=proven and
                         proven in reg.lineage(t) and not desc['is_virtual']]
                if len(choices)==1 and not any(proven in reg.lineage(s['base']) and call_name in reg.signatures(p)
                                               for p,s in reg.scripts.items()):
                    narrow=choices[0]
                    resolved=native_call(reg,narrow,call_name,loc)
            if not resolved and ',' in proven:
                # A Resource property can declare an explicit ClassDB type
                # union. Accept a unique implementation and guard the cast.
                choices=proven.split(',')
                if all(t in reg.classes and 'Resource' in reg.lineage(t) for t in choices):
                    candidates=[t for t in choices if native_call(reg,t,e['function_name'],loc)]
                    if len(candidates)==1 and not any(
                            any(t in reg.lineage(s['base']) for t in choices)
                            and e['function_name'] in reg.signatures(p) for p,s in reg.scripts.items()):
                        narrow=candidates[0]
                        resolved=native_call(reg,narrow,e['function_name'],loc)
            if resolved:
                op='write_call_method_bind'
                e=dict(e,method=resolved)
        if op in ('write_call','write_call_builtin_type'):
            method=e.get('function_name',e.get('method'))
            if op=='write_call' and method=='new' and e['base']['t']=='GDScriptNativeClass':
                address=e['base']
                record=pool.get(address['i'],{}) if address['m']=='const' else {}
                native_name=record.get('native_type')
                check(record.get('t')=='Object' and not record.get('unsupported') and native_name in reg.classes
                      and reg.classes[native_name][1].get('constructible') is True and e['target']['t']==native_name
                      and reg.native[native_name].get('is_instantiable') and not e['arguments'],
                      'NATIVE_CONSTRUCTOR',loc,str(native_name),'requires a statically linked zero-argument constructor')
                reg.use(native_name,loc)
                if native_name in ('Animation','AnimationLibrary'):reg.feature('timeline_events',loc)
                if native_name=='Expression':
                    check(reg.script_metadata,'METADATA_SCOPE',loc,'Expression','declare scriptMetadata and finite fields and methods')
                    reg.metadata_sites.add(loc+'::Expression')
                value=dict(kind='new_native',type=native_name)
                if native_name in TEXT_CONSTRUCTORS:value['constructor_script']=path
                store(e['target'],value)
                continue
            base=operand(e['base'])
            a=[operand(v) for v in e['arguments']]
            if (op=='write_call' and method=='free' and not a and e['target']['m']=='nil' and
                    'Node' in reg.lineage(base['type']) and
                    (not reg.script(base['type']) or method not in reg.signatures(base['type'][7:]))):
                reg.use('Node',loc)
                store(e['target'],dict(kind='call',base=base,name=method,args=[],link='Node.free',type='Nil'))
                continue
            if op=='write_call' and base['kind']=='script_ref':
                target_path=base['path']
                member=symbol(method,loc)
                if (member=='new' and e['base']['m']=='class' and static and not a and
                        reg.scripts[target_path]['base']=='RefCounted' and
                        ('_init' not in reg.signatures(target_path) or reg.accepts(target_path,'_init',0))):
                    reg.use('GDScript',loc)
                    desc=native_call(reg,'GDScript','new',loc)
                    check(desc,'MISSING_METHOD',loc,'GDScript.new')
                    store(e['target'],dict(kind='call',base=base,name='new',link=reg.method(desc,0,loc),
                                           type='script:'+target_path,args=[]))
                    continue
                check(member in reg.scripts[target_path].get('statics',()) and reg.accepts(target_path,member,len(a)),
                      'STATIC_METHOD',loc,member)
                meta=callback_spec(reg,target_path,member)
                for n,formal in enumerate(meta['callable_params'][:len(a)]):
                    if a[n]['type']!='Variant':continue
                    helper={'Array':'collectionArray','Dictionary':'collectionDictionary',
                            'String':'checkedString','StringName':'checkedString',
                            'bool':'checkedBool','int':'checkedInteger','float':'collectionNumber'}.get(formal)
                    if helper:
                        reg.feature('collections',loc)
                        a[n]=dict(kind='collection',type=formal,helper=helper,args=[a[n]])
                    elif formal in CAST_VALUES:
                        reg.feature('collections',loc)
                        if formal in VALUE_MODULES:reg.feature(VALUE_MODULES[formal],loc)
                        a[n]=dict(kind='value_cast',type=formal,source=a[n])
                check_arguments(reg,a,meta['callable_params'][:len(a)],loc,member)
                if not awaited and e['target']['m']!='nil':
                    check(not meta['callable_suspends'],'MISSING_AWAIT',loc,member)
                store(e['target'],dict(kind='call',base=dict(kind='script_class',path=target_path),name=member,
                    link='script:'+target_path+'.'+member,args=a,type=meta['callable_result']))
                continue
            if op=='write_call' and method in ('set','get') and services.parameter_owner(reg,base):
                store(e['target'],services.animation_call(reg,base,a,loc,method=='set'))
                continue
            if op=='write_call' and base['type']=='Variant' and not awaited:
                if method=='duplicate':
                    operation=containers.variant_call(reg,base,method,a,loc)
                    if operation:
                        store(e['target'],operation)
                        continue
                if not any(method in s['methods'] for s in reg.scripts.values()):
                    if method in ('map','reduce','any','filter','insert','sort_custom','resize','assign'):
                        reg.feature('collections',loc)
                        helper='scriptArray' if method in ('resize','assign') else 'collectionArray'
                        base=dict(kind='collection',type='Array',helper=helper,args=[base])
                    if method in ('substr','begins_with','ends_with','split','strip_edges','replace','to_float','to_int','to_lower','to_upper'):
                        reg.feature('collections',loc)
                        base=dict(kind='collection',type='String',helper='checkedString',args=[base])
                    if (method in ('keys','values') or a and (method=='get' and (len(a)==2 or a[0]['type']=='int') or
                              method in ('get','erase') and a[0]['type'] in ('String','StringName'))):
                        reg.feature('collections',loc)
                        base=dict(kind='collection',type='Dictionary',helper='collectionDictionary',args=[base])
                    operation=containers.variant_call(reg,base,method,a,loc)
                    if operation:
                        store(e['target'],operation)
                        continue
            if op=='write_call' and base['type']=='Variant' and method in (
                    'angle','angle_to','distance_to','distance_squared_to','normalized','rotated','min','max'):
                reg.feature('collections',loc)
                base=dict(kind='collection',helper='collectionVector',type='Vector2',args=[base])
            if base['type']=='Callable':
                check(e.get('type','Callable')=='Callable','BUILTIN_METHOD',loc,'Callable.'+str(method))
                call=callable_op(reg,path,base,method,a,loc,awaited,e['target']['m']!='nil')
                if method=='bindv' and metadata(base,reg,path):
                    array=a[0]
                    if (array['kind']=='register' and body and body[-1].get('dst',{}).get('id')==array['id']
                            and body[-1]['expr']['kind']=='array'):
                        array=body[-1]['expr']
                    if array['kind'] in ('array','constant_collection'):
                        bound=callable_op(reg,path,base,'bind',array['args'],loc,False,True)
                        call.update(metadata(bound,reg,path))
                store(e['target'],call)
                continue
            if base['type']=='Signal' and 'Signal.'+method in reg.features['signal_info']['builtins']:
                link,ty=reg.builtin('Signal',method,a,loc)
                helper=reg.features['signal_info']['helpers']['Signal.'+method]
                store(e['target'],dict(kind='call',base=base,name=method,link=link,type=ty,helper=helper,args=a))
                continue
            collection=containers.family(base['type'])
            if collection and (collection,method)!=('Array','size'):
                check(e.get('type',collection)==collection,'BUILTIN_METHOD',loc,method)
                if collection=='Array' and method in ('map','filter','any','all','reduce','find_custom','rfind_custom'):
                    meta=metadata(a[0],reg,path) if a else None
                    expected=2 if method=='reduce' else 1
                    check(meta and len(meta['callable_params'])==expected,
                          'ARRAY_CALLABLE',loc,method,'matching callback arity required')
                if collection=='Array' and method in ('sort_custom','bsearch_custom'):
                    fn=0 if method=='sort_custom' else 1
                    meta=metadata(a[fn],reg,path) if len(a)>fn else None
                    check(meta and len(meta['callable_params'])==2 and not meta['callable_suspends'] and
                          meta['callable_result'] in ('bool','Variant'),'SORT_CALLABLE',loc,method)
                store(e['target'],containers.method_call(reg,base,method,a,loc))
                continue
            if base['kind']=='singleton' and base['type'] in ('NavigationServer2D','PhysicsServer2D','Geometry2D'):
                # The recorder identifies concrete servers by pointer equality.
                # Bind against the public interface and its exact signature.
                owner=base['type']
                signature=reg.methods.get((owner,method))
                check(signature,'MISSING_METHOD',loc,owner+'.'+method)
                desc={'class':owner,'name':method,'signature':signature['hash'],'argc':len(signature.get('arguments',[]))}
                link=reg.method(desc,len(a),loc)
                for v,arg in zip(a,signature.get('arguments',[])):
                    expected=arg['type']
                    if owner in ('PhysicsServer2D','Geometry2D'):
                        actual=v['type']
                        check(expected=='Variant' or actual in (expected,'Variant') or
                              (actual=='int' and (expected=='float' or expected.startswith('enum::'))) or
                              (expected=='PackedVector2Array' and containers.family(actual)=='Array') or
                              (actual=='Nil' and arg.get('default_value')=='null'),
                              'PHYSICS_ARG' if owner=='PhysicsServer2D' else 'GEOMETRY_ARG',
                              loc,method,arg['name']+' requires '+expected)
                    else:
                        actual=v['type']
                        check(actual==expected or actual=='int' and expected=='float' or
                              actual=='Nil' and expected=='NavigationPolygon' or
                              actual=='Variant' or expected=='PackedVector2Array' and containers.family(actual)=='Array',
                              'NAVIGATION_ARG',loc,method,arg['name']+' requires '+expected)
                result_type=trace_type(signature.get('return_value',{}).get('type','Nil'))
                if result_type.startswith('enum::'):result_type='int'
                store(e['target'],dict(kind='call',base=base,name=method,link=link,args=a,type=result_type))
                continue
            if collection or (op=='write_call_builtin_type' and base['type']!='Signal') or (
                    base['type'] in (*CAST_VALUES,*RECTS,'String','StringName','NodePath',*containers.PACKED,'Transform2D') and base['type']+'.'+method in reg.builtins):
                ty=base['type']
                if ty.startswith('Array['):ty='Array'
                check(e.get('type',ty)==ty,'BUILTIN_METHOD',loc,ty+'.'+method)
                key=ty+'.'+method
                if ty in containers.PACKED and method=='append_array' and len(a)==1 and containers.family(a[0]['type'])=='Array':
                    packed=containers.PACKED[ty]
                    reg.feature(packed.feature,loc)
                    a=[dict(kind='collection',type=ty,helper=packed.construct,args=a)]
                if key in reg.builtins and ty in ('String','StringName'):
                    formals=reg.builtins[key][1].get('arguments',[])
                    for n,formal in enumerate(formals[:len(a)]):
                        helper={'String':'checkedString','int':'checkedInteger','bool':'checkedBool'}.get(formal['type'])
                        if helper and a[n]['type']=='Variant':
                            reg.feature('collections',loc)
                            a[n]=dict(kind='collection',type=formal['type'],helper=helper,args=[a[n]])
                if key in ('String.join','StringName.join') and len(a)==1 and containers.family(a[0]['type'])=='Array':
                    reg.feature('packed_strings',loc)
                    a=[dict(kind='collection',type='PackedStringArray',helper='packedStrings',args=a)]
                check_data_call(ty,method,a,loc)
                link,ty=reg.builtin(ty,method,a,loc)
                call=dict(kind='call',base=base,name=method,link=link,args=a,type=ty)
                helper=reg.features[reg.builtins[key][0]].get('helpers',{}).get(key)
                if helper:call['helper']=symbol(helper,loc)
                store(e['target'],call)
                continue
            if reg.script(base['type']):
                method=symbol(method,loc)
                owner=base['type'][7:]
                check(reg.accepts(owner,method,len(a)),'SCRIPT_METHOD',loc,method)
                guard_receiver(base,method)
                if not awaited and e['target']['m']!='nil':
                    check(not callback_spec(reg,owner,method)['callable_suspends'],'MISSING_AWAIT',loc,method)
                store(e['target'],dict(kind='call',base=base,name=method,link='script:'+owner+'.'+method,args=a))
                continue
            if 'signal_arity' not in base:
                targets,_=reg.receivers(base['type'],method,loc,len(a))
                if targets:
                    receiver=dict(kind='receiver',source=base,targets=targets,name=method)
                    store(e['target'],dict(kind='call',base=receiver,name=method,
                                           link='script-dispatch.'+method,args=a))
                    continue
                native_owners,ret_ty=reg.native_methods(base['type'],method,len(a),loc)
                if native_owners:
                    receiver=dict(kind='receiver',source=base,native=native_owners,name=method)
                    store(e['target'],dict(kind='call',base=receiver,name=method,
                                           link='native-dispatch.'+method,args=a,type=ret_ty))
                    continue
            check('signal_arity' in base and method in ('connect','disconnect','emit','is_connected'),
                  'DYNAMIC_CALL',loc,str(method),'only statically resolved signal operations are enabled')
            link,ty=reg.builtin('Signal',method,a,loc)
            call=dict(kind='call',base=base,name=method,link=link,type=ty,args=a)
            if method=='emit':
                check(len(a)==base['signal_arity'] or base['signal_arity']==0,'SIGNAL_ARGS',loc,method)
            else:
                check(len(a)==1 or (method=='connect' and len(a)==2 and a[1]['kind']=='literal'
                    and a[1]['type']=='int' and 0<=a[1]['value']<=15),'CONNECTION_FLAGS',loc,method)
                handler=a[0].get('callable_name')
                meta=metadata(a[0],reg,path)
                check(meta and (method!='connect' or len(meta['callable_params'])==base['signal_arity'] or base['signal_arity']==0),
                      'CONNECTION_METHOD',loc,str(handler))
                if method=='connect':
                    call['signal_target']=handler
                    if 'signal_owner' in base:
                        reg.check_listener(base['signal_owner'],base['signal_name'],path,handler,loc,meta['callable_params'])
            store(e['target'],call)
            continue
        if op in ('write_call_method_bind','write_call_method_bind_validated','write_call_self'):
            a=[operand(v) for v in e['arguments']]
            extra={}
            if op=='write_call_self':
                method=symbol(e['function_name'],loc)
                check(reg.accepts(path,method,len(a)),'SCRIPT_METHOD',loc,method)
                if not awaited and e['target']['m']!='nil':
                    check(not callback_spec(reg,path,method)['callable_suspends'],'MISSING_AWAIT',loc,method)
                base={'kind':'self','type':info['base']};link='self.'+method
            else:
                desc=e['method'];method=desc['name'];base=operand(e['base'])
                check_data_call(desc['class'],method,a,loc)
                guard_receiver(base,method)
                if narrow:base=dict(kind='convert',type=narrow,source=base)
                if desc['class']=='Object' and method in ('get','set') and services.parameter_owner(reg,base):
                    store(e['target'],services.animation_call(reg,base,a,loc,method=='set',desc))
                    continue
                if (desc['class']=='Object' and method in ('get','set') and a and a[0]['kind']=='literal'
                        and a[0]['type'] in ('String','StringName') and ('Node' in reg.lineage(base['type']) or
                        reg.script(base['type']))):
                    field=symbol(a[0]['value'],loc)
                    api=next(m for m in reg.native['Object']['methods'] if m['name']==method)
                    check(desc['signature']==api['hash'] and desc['argc']==len(a)==len(api['arguments']),
                          'SIGNATURE',loc,'Object.'+method)
                    sig=reg.prop(base['type'],field,loc,method=='set')
                    if method=='get':
                        store(e['target'],dict(kind='get',base=base,name=field,type=sig))
                    else:
                        check(e['target']['m']=='nil','SERVICE_TARGET',loc,'Object.set')
                        check_arguments(reg,a[1:],[sig],loc,'Object.set')
                        emit('set',base=base,name=field,value=a[1])
                    continue
                link=reg.method(desc,len(a),loc)
                check(desc['class'] in reg.lineage(base['type']),'RECEIVER',loc,base['type']+'.'+method)
                owner=desc['class']
                reg.check_popup_receiver(owner,method,base['type'],loc)
                if owner in ('ZIPReader','ZIPPacker') and method=='open':
                    from compression_bindings import archive_call
                    archive_call(reg,owner,a,loc,body,extra)
                if owner=='ConfigFile' and method in ('load','save'):
                    from audio_storage_bindings import user_prefix
                    from p6_script_resources import data_path
                    a[0]=native_calls.file_operand(a[0],body)
                    if not user_prefix(a[0],body):
                        check(method=='load','FILE_MODE',loc,'ConfigFile.save','write under user://')
                        if a[0]['kind']=='literal':
                            data_path(a[0]['value'],loc)
                            extra['link_file']=True
                        else:
                            check((reg.resource_scope or {}).get('dataFiles'),'FILE_SCOPE',loc,'ConfigFile.load')
                            extra['declared_config']=True
                if (owner,method)==('Texture2D','get_size'):extra['helper']='textureSize'
                if owner=='Image':
                    from image_files import image_arguments
                    image_arguments(method,a,loc)
                if owner=='RichTextLabel':
                    if method=='push_paragraph':
                        check(len(a)==1,'UI_BBCODE',loc,method,'only alignment is supported')
                    if method=='push_font_size' and a and a[0]['kind']=='literal':
                        check(type(a[0]['value']) is int and 1<=a[0]['value']<=128,'FONT_SIZE',loc,method)
                if (owner,method)==('Font','get_string_size'):extra['helper']='fontStringSize'
                if (owner,method)==('CanvasItem','draw_rect') and len(a)>=5:reg.feature('custom_paint',loc)
                if ((owner,method)==('CanvasItem','draw_texture_rect') and len(a)>=3 and
                        (a[2]['kind']!='literal' or a[2]['value'])):
                    reg.feature('canvas_repeat',loc)
                if ((owner,method)==('TextureRect','set_stretch_mode') and a and
                        (a[0]['kind']!='literal' or a[0]['value']==1)):
                    reg.feature('canvas_repeat',loc)
                if owner=='Node' and method=='move_child':
                    reg.feature('script_diagnostics',loc)
                    extra['node_issue']=dict(code='NODE_MOVE_CHILD',script=path,method=name,line=line,member=method)
                if owner=='Node' and method=='get_path':
                    # Absolute NodePaths include /root even if there are no
                    # autoloads or external resources in the source project.
                    reg.feature('viewports',loc)
                if method in ('get_node_or_null','get_stream_playback'):
                    extra['nullable']=True
                    extra['type']=trace_type(reg.methods[owner,method].get('return_value',{}).get('type','Variant'))
                if owner=='Object' and method=='is_class':
                    store(e['target'],services.class_test(reg,base,a,loc,False))
                    continue
                if resolved:
                    extra['type']=trace_type(reg.methods[owner,method].get('return_value',{}).get('type','Nil'))
                if owner in ('Engine','ProjectSettings'):
                    if (owner=='ProjectSettings' and method in ('get_setting','has_setting','get_setting_with_override',
                            'get_setting_with_override_and_custom_features') and a and
                            a[0]['kind']=='literal' and a[0]['type'] in ('String','StringName') and
                            a[0]['value'] in reg.missing_settings and a[0]['value'] not in services.SETTINGS):
                        value=(dict(kind='literal',type='bool',value=False) if method=='has_setting' else
                               a[1] if method=='get_setting' and len(a)>1 else dict(kind='nil',type='Nil'))
                        store(e['target'],value)
                        continue
                    if owner=='ProjectSettings' and (path,name) in reg.setting_wrappers:
                        keys=reg.setting_wrappers[path,name]
                        a[0]=dict(kind='collection',helper='checkedSettingKey',type='String',
                                  args=[a[0],*(dict(kind='literal',type='String',value=k) for k in keys)])
                        extra['type']='bool' if method=='has_setting' else 'String'
                    else:services.singleton_call(reg,path,owner,method,a,loc,extra)
                if owner=='RegEx' and method=='compile':native_calls.pattern(reg,a,loc)
                if owner=='RegEx' and method=='search':extra.update(type='RegExMatch',nullable=True)
                if owner=='RegEx' and method=='search_all':extra['type']='Array[RegExMatch]'
                if owner=='DisplayServer':
                    from input_bindings import display_usage
                    display_usage(method,a,loc)
                if owner in ('TouchScreenButton','InputEventAction') and method=='set_action':
                    from input_bindings import written_action
                    written_action(reg,owner,a[0],loc)
                if owner=='GDScript' and method=='new':
                    check(base['kind']=='script_ref' and
                          e['target']['t'] in ('Variant','script:'+base['path']),
                          'SCRIPT_CONSTRUCTOR',loc,method,'a direct script class is required')
                    script=base['path']
                    if a or '_init' in reg.signatures(script) and not reg.accepts(script,'_init',0):
                        check(reg.scripts[script]['base']=='RefCounted' and reg.accepts(script,'_init',len(a)),
                              'SCRIPT_CONSTRUCTOR',loc,method,'expected linked RefCounted initializer arguments')
                        params=callback_spec(reg,script,'_init')['callable_params']
                        for i,formal in enumerate(params[:len(a)]):
                            helper={'String':'checkedString','StringName':'checkedString','bool':'checkedBool',
                                    'int':'checkedInteger','float':'collectionNumber'}.get(formal)
                            if helper and a[i]['type']=='Variant':
                                reg.feature('collections',loc)
                                a[i]=dict(kind='collection',type=formal,helper=helper,args=[a[i]])
                        check_arguments(reg,a,params[:len(a)],loc,'_init')
                    extra['type']='script:'+base['path']
                if owner=='Object' and method=='get_signal_list':
                    extra.update(type='Array[Dictionary]',descriptor='methods')
                if owner=='Object' and method=='get_script':
                    extra['type']='GDScript'
                if owner=='Object' and method in ('set_deferred','has_method','connect','emit_signal','disconnect',
                                                  'is_connected','has_connections','get_signal_connection_list'):
                    if (method=='has_method' and a[0]['kind']=='literal' and a[0]['type'] in ('String','StringName')
                            and absent_method(reg,a[0]['value'])):
                        symbol(a[0]['value'],loc)
                        reg.feature('collections',loc)
                        store(e['target'],dict(kind='collection',type='bool',helper='noLinkedMethod',args=[base]))
                        continue
                    base=services.service(reg,path,base,method,a,loc,extra)
                if owner=='Object' and method in ('set_meta','get_meta','has_meta','remove_meta'):
                    check(a[0]['type'] in ('String','StringName'),'METADATA_KEY',loc,method)
                if owner=='Theme' and 'theme_item' in method and a and a[0]['kind']=='literal':
                    check(a[0]['value'] in (0,1,3,5),'UI_THEME',loc,method,
                          'expected color, constant, font size or style box category')
                if owner=='Node' and method=='duplicate':
                    check(not a or a[0]['kind']=='literal' and a[0]['type']=='int' and a[0]['value'] in (7,15),
                          'NODE_DUPLICATE_FLAGS',loc,method,'expected constant 7 or 15')
                    from node_duplicate import supported
                    receiver=reg.script(base['type'])
                    native=receiver['base'] if receiver else base['type']
                    if native in reg.classes:
                        check(supported(native),'NODE_DUPLICATE_TYPE',loc,native,'unsupported storage profile')
                if owner=='Resource' and method=='duplicate':
                    if base['type'] in ('Image','StyleBox','StyleBoxFlat','StyleBoxEmpty','StyleBoxTexture','StyleBoxLine',
                                        'ButtonGroup','FoldableGroup','Theme','LabelSettings'):
                        extra['type']=base['type']
                    elif base['type'] in ('Animation','AnimationLibrary'):
                        check(not a or a[0]['kind']=='literal' and a[0]['value'] is False,
                              'RESOURCE_DUPLICATE',loc,method,'expected shallow animation duplication')
                        reg.feature('timeline_events',loc)
                        extra['type']=base['type']
                    elif (base['kind']=='self' or reg.script(base['type'])) and a:
                        if a[0]['kind']!='literal' or a[0]['value'] is not False:
                            reg.feature('deep_copy',loc)
                    else:
                        check((base['kind']=='self' or reg.script(base['type']) or base['type'] in ('ShaderMaterial','CanvasItemMaterial','Material','Resource')) and
                              (not a or a[0]['kind']=='literal' and a[0]['value'] is False),
                              'RESOURCE_DUPLICATE',loc,method,'expected Image, shallow scripted or material resource')
                if owner=='CanvasItemMaterial' and method=='set_blend_mode' and a[0]['kind']=='literal':
                    check(a[0]['type']=='int' and a[0]['value'] in (0,1),'MATERIAL_MODE',loc,method,'expected MIX or ADD')
                if owner=='Tween' or owner.endswith('Tweener'):
                    from tween_bindings import link_call
                    link_call(reg,path,owner,method,a,loc,extra)
                if owner=='SceneTree' and method=='create_timer':
                    check(a[0]['type'] in NUMBERS and all(v['type']=='bool' for v in a[1:]),
                          'TIMER_ARGUMENT',loc,method,'time in seconds followed by bool flags')
                if owner in ('Animation','AnimationPlayer','AnimationMixer'):
                    from animations import check_call
                    check_call(reg,owner,method,a,loc)
                if owner=='PackedScene' and method=='instantiate':
                    check(not a or (a[0]['kind']=='literal' and a[0]['value']==0),'EDIT_STATE',loc,method)
                    if base['kind']=='resource' and base['path'] in reg.scene_roots:
                        root=reg.scene_roots[base['path']]
                        if root!='Node':
                            extra.update(type=root,node_type=root)
                if owner=='ResourceLoader' and event_index in saved_sites:
                    base=dict(kind='singleton',name='ResourceSaver',type='ResourceSaver')
                elif owner=='ResourceLoader':
                    paths=None
                    if method=='load':
                        check(len(a)<3 or (a[2]['kind']=='literal' and a[2]['value']==1),'CACHE_MODE',loc,method)
                        if e.get('resource_settings'):
                            a[0],extra['type'],paths=configured_operand(reg,e,a[0],loc)
                        elif reg.resource_scope and e['arguments'][0]['m'] in ('temp','local','member','arg'):
                            a[0]=scoped_operand(reg,a[0],loc)
                            extra['type']='Resource'
                            paths=reg.resource_scope['resources']
                    if method=='load_threaded_request':
                        check(len(a)<3 or (a[2]['kind']=='literal' and a[2]['value'] is False),
                              'SUB_THREADS',loc,method,'request multiple host jobs without worker threads')
                        check(len(a)<4 or (a[3]['kind']=='literal' and a[3]['value']==1),'CACHE_MODE',loc,method)
                    if method=='load_threaded_get_status' and len(a)>1:
                        check(a[1]['type'] in ('Array','Array[float]'),'PROGRESS_ARRAY',loc,method)
                    elif len(a)>1:
                        check(a[1]['kind']=='literal' and a[1]['value'] in ('','PackedScene','Texture2D','RectangleShape2D','Resource',*reg.scene_types.values()),
                              'RESOURCE_HINT',loc,method)
                        if method in ('load','load_threaded_request') and a[1]['value'] not in ('','Resource'):
                            if a[0]['kind']=='scoped_path':
                                extra['type']=a[1]['value']
                            else:
                                for key in paths or [reg.aliases.get(a[0]['value'],a[0]['value'])]:
                                    check(a[1]['value'] in reg.lineage(reg.scene_types.get(key,'')),'RESOURCE_HINT',loc,key,a[1]['value'])
                if owner in ('Input','InputMap') or owner=='InputEvent' and method in (
                        'is_action_pressed','is_action_released','is_action','get_action_strength'):
                    from input_bindings import action_usage
                    action_usage(reg,owner,method,a,loc,extra)
                if (desc['class'],method)==('Object','call_deferred'):
                    check(base['kind']=='self' and a[0]['kind']=='literal' and a[0]['type'] in ('String','StringName')
                        and a[0]['value'] in info['methods'] and signatures.get(a[0]['value'])==len(a)-1,
                        'DEFERRED_TARGET',loc,method,'constant own script method with known arguments required')
                    extra['deferred_target']=a[0]['value']
                if desc['class']=='Node' and method in ('add_child','get_child','get_child_count'):
                    if method=='add_child' and narrow=='Node':
                        check(a[0]['type']=='Variant' or 'Node' in reg.lineage(a[0]['type']),'NODE_MODE',loc,method)
                        if a[0]['type']=='Variant':a[0]=dict(kind='convert',type='Node',source=a[0])
                    if method=='add_child' and len(a)>1:
                        check(a[1]['kind']=='literal' and type(a[1]['value']) is bool,'NODE_MODE',loc,method)
                        if len(a)>2:
                            check(a[2]['kind']=='literal' and a[2]['value'] in (0,1,2),
                                  'NODE_MODE',loc,method,'expected a constant internal child mode')
                if owner=='Node' and method in ('get_node','get_node_or_null'):
                    if (reg.closed_program and a and a[0]['kind']=='arg' and a[0]['type']=='NodePath' and
                            (method=='get_node_or_null' or index in path_guards)):
                        reg.feature('node_groups',loc)
                        reg.feature('project',loc)
                        checked=dict(kind='collection',helper='checkedNodePath',type='NodePath',
                                     args=[a[0],dict(kind='literal',type='bool',value=True)])
                        store(e['target'],dict(kind='call',base=base,name=method,link=link,args=[checked],
                                               validated_path=True,**extra))
                        continue
                    # A soft relative lookup may miss. It never reads the
                    # filesystem or resolves a property or standalone script.
                    if a and a[0]['kind']!='literal' and (
                            a[0]['type'] in ('String','StringName','NodePath','Variant')):
                        reg.feature('node_groups',loc)
                        reg.feature('project',loc)
                        reg.feature('viewports',loc)
                        checked=dict(kind='collection',helper='checkedNodePath',type='NodePath',
                                     args=[a[0],dict(kind='literal',type='bool',value=True)])
                        store(e['target'],dict(kind='call',base=base,name=method,link=link,args=[checked],
                                               validated_path=True,**extra))
                        continue
                    if a and a[0]['kind']=='field' and a[0]['name'] in info.get('exports',()) and (
                            a[0]['type'] in ('String','StringName','NodePath')):
                        reg.feature('node_groups',loc)
                        checked=dict(kind='collection',helper='checkedNodePath',type='NodePath',args=a)
                        store(e['target'],dict(kind='call',base=base,name=method,link=link,args=[checked],**extra))
                        continue
                    check(a and a[0]['kind']=='literal' and a[0]['type'] in ('NodePath','String') and '://' not in a[0]['value'],'DYNAMIC_PATH',loc,method)
                    rel=a[0]['value']
                    if ':' in rel:
                        # get_node resolves only the node portion of a NodePath.
                        rel='' if rel==':' or '::' in rel else (rel.partition(':')[0] or '.')
                        a[0]=dict(a[0],value=rel)
                    if base['kind']=='self' and e['target']['t'] in ('Node','Variant'):
                        if method=='get_node' and reg.partial_path(path,rel):
                            reg.feature('diagnostic_paths',loc)
                            extra.update(type='Node',nullable=True,path_issue=dict(code='NODE_NOT_FOUND',
                                script=path,method=name,line=line,member=rel,detail='Node not found in this instance'))
                        found=reg.node_result(path,rel,allow_null='path_issue' in extra)
                        if found and found!='Node':
                            extra['type']=found
                            extra['node_type']=found
                    if any(part.startswith('%') for part in rel.split('/')):
                        check(all(not part.startswith('%') or len(part)>1 and '%' not in part[1:]
                                  for part in rel.split('/')),'DYNAMIC_PATH',loc,method)
                        reg.feature('node_groups',loc)
                    if rel.startswith('/'):
                        check(rel=='/root' or (rel.startswith('/root/') and len(rel.split('/'))>=3 and all(p and p!='..' for p in rel.split('/')[2:])),
                              'DYNAMIC_PATH',loc,rel)
                        reg.feature('project',loc)
                        reg.feature('viewports',loc)
            store(e['target'],{'kind':'call','base':base,'name':method,'link':link,'args':a,**extra});continue
        raise Unsupported('UNSUPPORTED_OP',loc,op,name)
    check(not stack,'CONTROL',loc,name)
    check(prologue is None and not optional and (private or
          info.get('optional',{}).get(name,0)==reg.optional[path][name]),'DEFAULT_PARAMETER',loc,name)
    result['registers']=len(used)
    if temporary:result['temporary_locals']=sorted(used['local',i] for i in temporary if ('local',i) in used)
    return result

def normalize(scripts,rows,reg,issues):
    by_path=defaultdict(list);out={}
    for r in rows:by_path[r['path']].append(reg.typed_row(r))
    for path,info in sorted(scripts.items()):
        try:
            reg.verify_script(path,info)
            for callback in ('_input','_gui_input'):
                if callback in info['methods']:reg.feature('touch',path+'::'+callback)
            if '_unhandled_input' in info['methods']:reg.feature('mouse_input',path+'::_unhandled_input')
            for callback in ('_shortcut_input','_unhandled_key_input'):
                if callback in info['methods']:reg.feature('key_input',path+'::'+callback)
            if 'CollisionObject2D' in reg.lineage(info['base']):
                for callback in ('_input_event','_mouse_enter','_mouse_exit','_mouse_shape_enter','_mouse_shape_exit'):
                    if callback in info['methods']:reg.feature('picking',path+'::'+callback)
            traces=by_path[path]
            lambdas=lambda_table(path,traces,info.get('global_name'))
            public=[r for r in traces if r['events'][-1].get('serial') not in lambdas]
            arities={r['events'][0]['function_name']:sum(e['op']=='add_parameter' for e in r['events']) for r in public}
            signatures=reg.signatures(path)
            check(len(arities)==len(public) and set(info['methods']).issubset(signatures) and '@implicit_new' in arities,
                  'SCRIPT_COVERAGE',path,'incomplete, anonymous or duplicate function records')
            required_args=0
            if arities.get('_init',0) and not reg.accepts(path,'_init',0):
                check(info['base']=='RefCounted' and not info.get('parent') and not any(
                      s.get('parent')==path for s in reg.scripts.values()),'REQUIRED_INIT',path,'_init')
                required_args=arities['_init']-reg.optional[path]['_init']
            methods=[]
            traces,unreachable=runtime_rows(traces,reg,lambdas)
            for row in traces:
                if row['events'][-1].get('serial') in unreachable:continue
                try:methods.append(normalize_function(row,info,reg,signatures,lambdas))
                except Unsupported as error:issues.append(error.issue)
            parent=info.get('parent')
            inherited=set(scripts[parent]['signals']) if parent else set()
            out[path]={'base':info['base'],'fields':info['fields'],
                       'signals':{k:v for k,v in info.get('signal_arity',{}).items() if k not in inherited},
                       'functions':methods,'constructor':'_init' in signatures}
            from p6_accessors import declaration
            bindings=declaration(path,info,traces,reg,closed=True)
            if bindings:out[path]['accessors']=bindings
            if parent:out[path]['parent']=parent
            if 'global_name' in info:out[path]['global_name']=info['global_name']
            if info.get('static_vars'):out[path]['static_vars']=info['static_vars']
            if info['base']=='Resource':out[path]['storage']=info['exports']
            for tag in ('tool','abstract'):
                if info.get(tag):out[path][tag]=True
            if info['base']=='RefCounted' and signatures.get('_init'):
                out[path]['initializer_args']=signatures['_init']
                if required_args:out[path]['initializer_required']=required_args
        except Unsupported as error:issues.append(error.issue)
    return out
