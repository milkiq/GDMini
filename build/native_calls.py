"""Native static calls bind exactly one declared 4.8 ClassDB entry."""
import json,subprocess
from source import HOME,check


def pattern(reg,args,where):
    value=args[0]
    check(value['kind']=='literal' and value['type'] in ('String','StringName')
          and type(value.get('value')) is str,'REGEX_LITERAL',where,'RegEx',
          'Only an immutable pattern checked during export can be compiled')
    reg.regex_patterns.setdefault(value['value'],where)


def verify_patterns(reg):
    if not reg.regex_patterns:return
    # Compile, never execute, user expressions. Parse with the exact matcher
    # being shipped, so both builds reject unsupported syntax consistently.
    validator="""import {RegEx} from './dist/regex.js'
import {readFileSync} from 'node:fs'
const errors=[]
for(const [i,pattern] of JSON.parse(readFileSync(0,'utf8')).entries()){
    try{RegEx.create_from_string(pattern)}catch{errors.push(i)}
}
console.log(JSON.stringify(errors))"""
    result=subprocess.run(['node','--input-type=module','-e',validator],cwd=HOME,capture_output=True,
        input=json.dumps(list(reg.regex_patterns)).encode('ascii'),timeout=20)
    check(result.returncode==0,'REGEX_BACKEND','export','RegEx',result.stderr.decode('utf8','replace')[-400:])
    for i in json.loads(result.stdout):
        value=list(reg.regex_patterns)[i]
        check(False,'REGEX_PATTERN',reg.regex_patterns[value],'RegEx','outside the portable PCRE2 subset')


def file_operand(arg,body):
    """Follow copies of scalar literals within the current straight-line block."""
    value=arg
    for statement in reversed(body):
        if value['kind']!='register':break
        if statement['op'] in ('if','for','while','default'):break
        dst=statement.get('dst',{})
        if dst.get('kind')=='register' and dst['id']==value['id']:
            value=statement['expr']
    return value if value['kind']=='literal' else arg


def static_call(reg,event,args,where,path,name,body=()):
    validated=event['op']=='write_call_native_static_validated'
    desc=event['method'] if validated else dict(name=event['method'],**{'class':event['class']})
    owner,method=desc['class'],desc['name']
    key=owner+'.'+method
    sig=reg.static_methods.get((owner,method))
    check(sig,'STATIC_METHOD',where,key,'unlinked native static method')
    params=sig.get('arguments',[])
    if validated:
        check(desc.get('signature')==sig['hash'] and desc.get('argc')==len(params),'SIGNATURE',where,key)
    required=sum('default_value' not in f for f in params)
    check(required<=len(args)<=len(params),'ARGC',where,key)
    reg.use(owner,where)
    reg.member(owner,method,where)
    link=key+'@'+str(sig['hash'])
    reg.uses[link]=dict(owner=owner,name=method,kind='static',hash=sig['hash'],required=required,maximum=len(params))
    ty=sig.get('return_value',{}).get('type','Nil')
    result=dict(kind='call',base=dict(kind='native_type',name=owner),name=method,args=args,link=link,type=ty)
    if owner=='ResourceUID':
        check(args[0]['type'] in ('String','StringName','Variant'),'STATIC_ARGUMENT',where,key)
        result['base']=dict(kind='singleton',name=owner)
    elif owner=='Image':
        from image_files import image_arguments
        check(all(a['type'] in ('int','Variant') for a in args[:2]) and
              args[2]['type'] in ('bool','Variant') and args[3]['type'] in ('int','Variant','enum::Image.Format')
              and (len(args)==4 or args[4]['type'] in ('PackedByteArray','Variant')),
              'STATIC_ARGUMENT',where,key)
        image_arguments(method,args,where)
    elif key=='ImageTexture.create_from_image':
        check(args[0]['type'] in ('Image','Variant'),'STATIC_ARGUMENT',where,key)
    elif key=='PhysicsRayQueryParameters2D.create':
        check(all(a['type'] in ('Vector2','Variant') for a in args[:2]) and
              (len(args)<3 or args[2]['type'] in ('int','Variant')) and
              (len(args)<4 or args[3]['type'] in ('Array','Array[RID]','Variant')),
              'STATIC_ARGUMENT',where,key)
    elif key=='TLSOptions.client':
        check(not args,'STATIC_ARGUMENT',where,key,'Web hosts use the default certificate store')
    elif key in ('MultiplayerAPI.create_default_interface','MultiplayerAPI.get_default_interface'):
        check(not args,'STATIC_ARGUMENT',where,key)
    elif key=='RegEx.create_from_string':
        pattern(reg,args,where)
        check(len(args)==1 or args[1]['type']=='bool','STATIC_ARGUMENT',where,key)
    elif key in ('DirAccess.create_temp','FileAccess.create_temp'):
        result['temporary']=len(params)
    elif owner=='DirAccess':
        result['directory']=len(params)
        if method=='copy_absolute' and str(args[0].get('value','')).startswith('res://'):
            from p6_script_resources import data_path
            data_path(args[0]['value'],where)
            result['link_file']=True
    elif key=='FileAccess.open_compressed':
        from compression_bindings import archive_call
        archive_call(reg,owner,args,where,body,result)
    elif key=='FileAccess.get_open_error':
        reg.feature('user_storage',where)
        result['user_file']=True
    elif key in ('FileAccess.file_exists','FileAccess.open','FileAccess.get_file_as_string',
                 'FileAccess.get_file_as_bytes','FileAccess.get_size'):
        from p6_script_resources import data_path,text_path
        args[0]=file_operand(args[0],body)
        from audio_storage_bindings import user_file
        if user_file(reg,result,where,body,file_operand):return result
        check(args[0]['type'] in ('String','StringName','Variant'),'STATIC_ARGUMENT',where,key)
        if key=='FileAccess.open':
            flags=file_operand(args[1],body)
            check(flags['kind']=='literal' and flags['type']=='int' and flags['value']==1,
                  'FILE_MODE',where,key,'expected FileAccess.READ (1), got '+str(flags.get('value','a dynamic mode')))
        declared=(reg.resource_scope or {}).get('dataFiles')
        if key=='FileAccess.file_exists' and not text_path(args[0].get('value')):
            check(reg.resource_scope,'RESOURCE_SCOPE',where,key,'an explicit project data scope is required')
            reg.scoped_loads.add(where)
            result['resource_scope']=True
            if declared:result['data_files']=True
            return result
        if args[0]['kind']=='literal':
            data_path(args[0]['value'],where)
        else:
            check(declared,'FILE_SCOPE',where,key,'declare dynamic paths in gdmini.resources.json dataFiles')
            result['dynamic_file']=True
        result['data_files']=True
    elif owner=='JSON':
        from variant_bindings import check_data_call
        check_data_call(owner,method,args,where)
        result['type']='String' if method=='stringify' else 'Variant'
    elif key=='Tween.interpolate_value':
        from tween_bindings import PACKED,compatible,require_value
        a,b,t,duration,transition,ease=[arg['type'] for arg in args]
        # A JS Number cannot prove whether the caller supplied 2 or 2.0.
        # A Variant wrapper must have a closed, non-integral set of callers.
        if a=='Variant' and args[0]['kind']=='arg' and reg.closed_program:
            result['numeric_proof']=args[0]['id']
        check(compatible(a,b) or 'numeric_proof' in result,
              'STATIC_ARGUMENT',where,key,a+' + '+b)
        if 'numeric_proof' not in result:require_value(reg,a,where)
        check(t in ('int','float') and duration in ('int','float','Variant') and
              all(k in ('int','Variant') or k.startswith('enum::Tween.') for k in (transition,ease)),
              'STATIC_ARGUMENT',where,key,'invalid timing or easing')
        result['type']=a if a==b else 'float'
        if a in PACKED and a not in ('PackedInt32Array','PackedInt64Array'):result['type']='Array'
        if a==b=='int':result['integral']=True
    else:check(False,'STATIC_METHOD',where,key)
    return result


def verify_interpolators(reg,scripts,scenes,errors):
    """Reject wrappers that could receive an int through any runtime entry."""
    from domains import calls
    from source import Unsupported
    sites=[]
    invocations=[]
    for path,spec in scripts.items():
        for f in spec['functions']:
            for line,item in calls(f['body']):
                invocations.append((path,item))
                if 'numeric_proof' in item:
                    sites.append((path,f,line,item))
    for owner,f,line,site in sites:
        name=f['name']
        index=site.pop('numeric_proof')
        sources=[]
        escaped=reg.dynamic_methods is None or name in reg.dynamic_methods
        # A symbol that might be supplied externally or dispatched by the
        # engine is not exclusively invoked by the observed self calls.
        escaped|=not name.startswith('_') or any(
            any(m['name']==name for m in reg.native[t].get('methods',()))
            for t in reg.lineage(reg.scripts[owner]['base']))
        escaped|=any(c['method']==name for scene in scenes.values() for c in scene['connections'])
        escaped|=any(name in spec.get('methods',()) for p,spec in reg.scripts.items() if p!=owner)
        for src,call in invocations:
            if name in (call.get('signal_target'),call.get('deferred_target'),call.get('called_target')):
                escaped=True
            if call.get('name')!=name:continue
            if src!=owner or call['link']!='self.'+name or len(call['args'])<=index:
                escaped=True
                continue
            sources.append(call['args'][index]['type'])
        if escaped or not sources or not set(sources)<={'Vector2','Color','float'}:
            errors.append(Unsupported('STATIC_ARGUMENT',f'{owner}:{line}','Tween.interpolate_value',
                          'ambiguous integer or escaped Variant argument').issue)
        else:site['initial_types']=sorted(set(sources))
