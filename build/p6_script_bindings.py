"""Static linking for Object's name-based services and AnimationTree's typed parameters."""
from source import check
from registry import symbol,DANGEROUS
from p6_script_calls import metadata,check_arguments

from project_values import SETTINGS

def singleton_call(reg,path,owner,method,args,where,extra):
    if owner=='ProjectSettings' and method in ('get_setting','has_setting','get_setting_with_override',
                                                'get_setting_with_override_and_custom_features'):
        key=args[0]
        check(key['kind']=='literal' and key['type'] in ('String','StringName') and (
                key['value'] in SETTINGS or key['value'] in reg.resource_settings),
              'PROJECT_SETTING',where,str(key.get('value','dynamic')))
        extra['type']='bool' if method=='has_setting' else SETTINGS.get(key['value'],'String')
        if extra['type']=='PackedStringArray':reg.feature('packed_strings',where)
    if owner=='Engine':
        if method=='get_main_loop':
            reg.use('SceneTree',where)
            extra['type']='SceneTree'
        if method=='get_version_info':
            reg.feature('collections',where)
            extra['type']='Dictionary'
        if method=='set_physics_jitter_fix':
            check(args[0]['type'] in ('float','int'),'JITTER_TYPE',where,method)
        if method not in ('has_singleton','get_singleton','register_singleton','unregister_singleton'):return
        key=args[0]
        if (method in ('has_singleton','get_singleton') and reg.script_metadata and
                key['kind']!='literal' and key['type'] in ('StringName','String')):
            # This service can only see instances registered through this
            # game's checked register_singleton calls, never a host object.
            reg.feature('script_reflection',where)
            reg.metadata_sites.add(where+'::'+method)
            return
        check(key['kind']=='literal' and key['type'] in ('StringName','String') and
              key['value'] in reg.autoloads and reg.script(reg.autoloads[key['value']]),
              'ENGINE_SINGLETON',where,str(key.get('value','dynamic')),'a linked script autoload is required')
        target=reg.autoloads[key['value']]
        if method=='register_singleton':
            check(target=='script:'+path and args[1]['kind']=='self','ENGINE_SINGLETON',where,key['value'])
        elif method=='get_singleton':
            extra['type']=target
            extra['node_type']=target

PARAMETER_OWNERS=('AnimationTree','AudioStreamPlayer','AudioStreamPlayer2D')
def class_test(reg,base,args,where,dynamic):
    check(len(args)==1 and args[0]['kind']=='literal' and args[0]['type'] in ('String','StringName'),
          'CLASS_TEST',where,'is_class','a literal class name is required')
    key=symbol(args[0]['value'],where)
    reg.member('Object','is_class',where)
    native=key if key in reg.native else None
    if native:reg.use(native,where)
    scripts=[]
    if dynamic:
        scripts=[p for p in sorted(reg.scripts) if reg.accepts(p,'is_class',1)]
    return dict(kind='class_test',type='bool',source=base,name=key,native=native,overrides=scripts)

def parameter_owner(reg,base):
    return next((t for t in reg.lineage(base['type']) if t in PARAMETER_OWNERS),None)

def animation_path(key,where,write=False):
    check(key['kind']=='literal' and key['type'] in ('String','StringName'),
          'ANIMATION_PARAMETER',where,'set' if write else 'get','constant parameter path required')
    parts=key['value'].split('/')
    types={'request':'int','add_amount':'float','sub_amount':'float','blend_amount':'float','scale':'float',
           'seek_request':'float','transition_request':'String','blend_position':'Variant'}
    if not write:
        types.update(active='bool',internal_active='bool',playback='AnimationNodeStateMachinePlayback',
                     current_state='String',current_index='int',current_position='float',current_length='float',
                     current_delta='float')
    root_fields=('playback','blend_position','current_position','current_length','current_delta')
    condition=len(parts)>=3 and parts[-2]=='conditions'
    check(len(parts)>=(2 if parts[-1] in root_fields else 3) and parts[0]=='parameters' and
          (condition or parts[-1] in types) and
          all(p and p not in DANGEROUS and p not in ('.','..') and ':' not in p and not p.startswith('__')
              for p in parts),'ANIMATION_PARAMETER',where,key['value'])
    return 'bool' if condition else types[parts[-1]]

def animation_call(reg,base,args,where,write,desc=None):
    # No generic Object.get/set. Only statically recognized parameter paths
    # on concrete registered receivers use the same port as animation tracks.
    owner=parameter_owner(reg,base)
    method='set' if write else 'get'
    check(owner and len(args)==(2 if write else 1),'ANIMATION_PARAMETER',where,method)
    if desc is not None:
        native=next(m for m in reg.native['Object']['methods'] if m['name']==method)
        check(desc['class']=='Object' and desc['name']==method and desc['argc']==len(args) and
              desc['signature']==native['hash'],'SIGNATURE',where,'Object.'+method)
    reg.use(owner,where)
    key=args[0]
    if owner=='AnimationTree':
        ty=animation_path(key,where,write)
        if ty=='AnimationNodeStateMachinePlayback':reg.use(ty,where)
        if ty=='Variant' and write:ty='Vector2' if args[1]['type']=='Vector2' else 'float'
    else:
        check(key['kind']=='literal' and key['type'] in ('String','StringName') and
              key['value']=='parameters/switch_to_clip','ANIMATION_PARAMETER',where,method)
        reg.feature('interactive_music',where)
        ty='String'
    if write:
        value=args[1]
        check(value['type']==ty or ty=='float' and value['type']=='int' or ty=='String' and value['type']=='StringName',
              'ANIMATION_PARAMETER_TYPE',where,key['value'],value['type'])
        if ty=='int' and value['kind']=='literal':
            enum=next(e for e in reg.native['AnimationNodeOneShot']['enums'] if e['name']=='OneShotRequest')
            check(value['value'] in {v['value'] for v in enum['values']},'ANIMATION_REQUEST',where,str(value['value']))
    return dict(kind='call',base=base,name='_'+method+'AnimationParameter',link=owner+'.'+method,
                args=args,type='Nil' if write else ty)

def service(reg,path,base,method,args,where,extra):
    owner='script:'+path if base['kind']=='self' else base['type']
    key=args[0]
    if method in ('emit_signal','connect','disconnect','is_connected','has_connections','get_signal_connection_list'):
        literal=key.get('value') if key['kind']=='literal' else None
        if (reg.user_signal_names and (literal is None or literal in reg.user_signal_names or None in reg.user_signal_names)
                and (literal is None or reg.signal(owner,literal,where,optional=True) is None)):
            # A computed name may only reach the per-instance user signal map.
            # Keep ordinary script and native signals on the checked path below.
            check(key['type'] in ('String','StringName','Variant'),'SERVICE_TARGET',where,method)
            if method in ('connect','disconnect','is_connected'):
                check(len(args)>=2 and args[1]['type']=='Callable','CONNECTION_METHOD',where,method)
            if method=='connect' and len(args)>2:
                check(args[2]['kind']=='literal' and args[2]['type']=='int' and 0<=args[2]['value']<=15,
                      'CONNECTION_FLAGS',where,method)
            reg.feature('user_signals',where)
            extra['user_signal']=True
            return base
    check(key['kind']=='literal' and key['type'] in ('StringName','String'),
          'SERVICE_TARGET',where,method,'a literal registered name is required')
    name=symbol(key['value'],where)
    if method=='has_method':
        # A method implemented only by a derived script is a legitimate probe.
        # Never reveal backend-only helpers via the JS prototype.
        scripts=[p for p,s in reg.scripts.items() if (
            owner[7:] in reg.parents(p) if reg.script(owner) else owner in reg.lineage(s['base']))]
        known=any(name in reg.signatures(p) for p in scripts)
        native=next((t for t in reg.lineage(owner) if (t,name) in reg.methods),None)
        check(known or native,'SERVICE_TARGET',where,name,'a linked method is required')
        if native:
            reg.use(native,where)
            reg.member(native,name,where)
    elif method=='set_deferred':
        # Broad Node fields may intentionally point at a native subclass.
        # Narrow only if a unique ClassDB declaration owns the property, then
        # check the receiver at runtime before scheduling any side effects.
        if owner in reg.classes and not any(name in reg.attributes[t] for t in reg.lineage(owner)):
            choices=[t for t in reg.classes if owner in reg.lineage(t) and name in reg.attributes[t]]
            check(len(choices)==1,'MISSING_PROPERTY',where,owner+'.'+name)
            owner=choices[0]
            base=dict(kind='convert',type=owner,source=base)
        ty=reg.prop(owner,name,where,write=True)
        check_arguments(reg,args[1:],[ty],where,method+'.'+name)
    else:
        arity=reg.signal(owner,name,where)
        if method=='emit_signal':
            check(len(args)==arity+1,'SIGNAL_ARGS',where,name)
        elif method in ('has_connections','get_signal_connection_list'):
            check(len(args)==1,'SIGNAL_ARGS',where,name)
        elif method in ('disconnect','is_connected'):
            check(len(args)==2 and args[1]['type']=='Callable','CONNECTION_METHOD',where,name)
        else:
            check(len(args)==2 or len(args)==3 and args[2]['kind']=='literal' and
                  args[2]['type']=='int' and 0<=args[2]['value']<=15,'CONNECTION_FLAGS',where,name)
            meta=metadata(args[1],reg,path)
            check(meta and len(meta['callable_params'])==arity,'CONNECTION_METHOD',where,name)
            extra['signal_target']=meta['callable_name']
            reg.check_listener(owner,name,path,meta['callable_name'],where,meta['callable_params'])
    return base
