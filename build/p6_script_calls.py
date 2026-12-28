"""Resolve GDScript callable metadata without parsing source or exposing private methods."""
from collections import Counter
from source import Unsupported,check

CALLABLE_FACTS=('callable_name','callable_params','callable_min_params','callable_result','callable_suspends')
FACTS=('type','descriptor','signal_arity','signal_owner','signal_name','nullable','callable_copy','script_path',*CALLABLE_FACTS)

def awaitable_locals(events):
    """Only propagate a unique, definitely assigned local callable or signal.

    Registers may be recycled. A write under a branch/loop is not guaranteed
    to dominate a later use and cannot provide a stable connection signature.
    """
    if not any(e['op']=='write_lambda' or e.get('type') in ('Callable','Signal','Variant','Array','Dictionary') or
               e.get('function_name') in ('bind','unbind') for e in events):
        return set()
    declarations=Counter(e['out'] for e in events if e['op']=='add_local')
    writes=Counter()
    direct=set()
    depth=0
    scopes={}
    for e in events:
        op=e['op']
        if op=='add_local':scopes[e['out']]=depth
        if op in ('write_if','start_for','start_while_condition','write_start_ternary',
                  'write_and_left_operand','write_or_left_operand'):depth+=1
        elif op in ('write_endif','write_endfor','write_endwhile','write_end_ternary',
                    'write_end_and','write_end_or'):depth-=1
        if op in ('write_set','write_set_named','clear_address'):continue
        for key in ('target','variable','dst','address'):
            arg=e.get(key)
            if isinstance(arg,dict) and arg.get('m')=='local':
                slot=arg['i']
                writes[slot]+=1
                # A local declared inside the loop/branch and initialized in
                # that same scope is re-created on each entry.
                if depth==scopes.get(slot):direct.add(slot)
    return {slot for slot in direct if declarations[slot]==writes[slot]==1}

def uniform_object_writes(events,reg):
    """Prove the class of a mutable local throughout one lexical lifetime.

    Compiled locals reuse slots when leaving a block. Each assignment must
    copy a member of one declared class, including every arm of a branch.
    The first store must execute at declaration depth.
    """
    if not any(e['op']=='add_local' and e['type']=='Variant' for e in events):return {}
    depth=0
    active={};lifetimes=[]
    for index,e in enumerate(events):
        op=e['op']
        if op=='add_local':
            active.pop(e['out'],None)
            if e['type']=='Variant':
                writes=[]
                lifetimes.append((depth,writes))
                active[e['out']]=writes
        if op in ('write_if','start_for','start_while_condition','write_start_ternary',
                  'write_and_left_operand','write_or_left_operand'):depth+=1
        elif op in ('write_endif','write_endfor','write_endwhile','write_end_ternary',
                    'write_end_and','write_end_or'):depth-=1
        if op in ('write_set','write_set_named','clear_address'):continue
        for key in ('target','variable','dst','address'):
            dst=e.get(key)
            if not isinstance(dst,dict) or dst.get('m')!='local' or dst['i'] not in active:continue
            src=e.get('source',{})
            ty=src.get('t') if op=='write_assign' and src.get('m')=='member' else None
            active[dst['i']].append((index,depth,ty))
    proven={}
    for initial,writes in lifetimes:
        if not writes or writes[0][1]!=initial:continue
        ty=writes[0][2]
        if ty in reg.classes and all(other==ty for _,_,other in writes):
            proven.update((index,ty) for index,_,_ in writes)
    return proven

def lambda_table(path,traces,owner=None):
    """Use trace serials only for the join. Stable IR IDs follow the record order."""
    if not any(e['op']=='write_lambda' for r in traces for e in r['events']):return {}
    rows={}
    for index,row in enumerate(traces):
        serial=row['events'][-1].get('serial')
        check(type(serial)==int and serial>=0 and serial not in rows,
              'LAMBDA_RECORD',path,'invalid or duplicate function serial')
        rows[serial]=(index,row)
    table={}
    for index,row in enumerate(traces):
        line=next((e['line'] for e in row['events'] if e['op']=='set_initial_line'),0)
        for e in row['events']:
            if e['op']=='write_newline':line=e['line']
            if e['op']!='write_lambda':continue
            where=f'{path}:{line}'
            ref=e.get('function',{})
            serial=ref.get('serial')
            check(type(serial)==int and serial in rows and serial not in table and rows[serial][0]<index,
                  'LAMBDA_RECORD',where,'missing, duplicate or cyclic lambda')
            ident,child=rows[serial]
            events=child['events']
            start=events[0]
            check(child['owner']==(owner or path) and path==ref.get('script')==start.get('script')
                  and start['function_name']==ref.get('name') and type(e.get('use_self'))==bool
                  and e['target']['t']=='Callable','LAMBDA_RECORD',where,str(ref.get('name')))
            params=[arg['type'] for arg in events if arg['op']=='add_parameter']
            captures=e.get('captures')
            check(isinstance(captures,list) and len(captures)<=len(params) and
                  all(arg.get('m') in ('local','arg') and arg.get('t')==ty for arg,ty in zip(captures,params)),
                  'LAMBDA_CAPTURE',where,'capture slots must match the leading parameters')
            if not e['use_self']:
                check(not any(v.get('m') in ('self','member') for event in events for v in event.values()
                              if isinstance(v,dict)) and not any(event['op'] in
                              ('write_call_self','write_call_self_async','write_super_call','write_get_member',
                               'write_set_member') or event.get('use_self') for event in events),
                      'LAMBDA_SELF',where,'missing instance capture')
            table[serial]=dict(id=ident,use_self=e['use_self'],lambda_name=ref['name'],callable_name='@lambda'+str(ident),
                  callable_params=params[len(captures):],callable_result=start['return_type'],
                  callable_suspends=any(event['op']=='write_await' for event in events))
    return table

def signature(reg,path,method):
    owner=next((p for p in reg.parents(path) if method in reg.parameters[p]),None)
    if owner is None:return None
    params=reg.parameters[owner][method]
    result=dict(callable_name=method,callable_params=params,callable_result=reg.results[owner][method],
                callable_suspends=(owner,method) in reg.coroutines)
    optional=reg.optional[owner][method]
    if optional:result['callable_min_params']=len(params)-optional
    return result

def native_call(reg,base,method,where):
    # A soft-typed `var t = ...` may still have exactly one compiler-proven
    # receiver. Resolve against the registered ClassDB surface, then feed it
    # through the same argument/feature checks as a validated method bind.
    for owner in reg.lineage(base):
        desc=reg.methods.get((owner,method))
        if desc and not desc['is_virtual']:
            return {'class':owner,'name':method,'signature':desc['hash'],'argc':len(desc.get('arguments',[]))}
    return None

def metadata(base,reg,path):
    if 'callable_params' in base:return {k:base[k] for k in CALLABLE_FACTS if k in base}
    if 'callable_name' in base:return signature(reg,path,base['callable_name'])
    return None

def check_arguments(reg,args,params,where,name,min_params=None):
    lo=len(params) if min_params is None else min_params
    check(lo<=len(args)<=len(params),'CALLABLE_ARITY',where,name)
    for arg,formal in zip(args,params[:len(args)]):
        actual=arg['type']
        check(formal in ('Variant',actual) or formal in reg.lineage(actual) or
              (formal=='Array' and actual.startswith('Array[')) or
              (formal.startswith('Array[') and actual in ('Array','Variant')) or
              (formal=='Dictionary' and actual.startswith('Dictionary[')) or
              (formal.startswith('Dictionary[') and actual in ('Dictionary','Variant')) or
              (actual=='Nil' and 'Object' in reg.lineage(formal)) or
              (actual=='Variant' and ('Object' in reg.lineage(formal) or reg.script(formal))) or
              {actual,formal}=={'String','StringName'} or (actual=='int' and formal=='float'),
              'CALLABLE_ARGUMENT',where,name,actual+' -> '+formal)

def callable_op(reg,path,base,method,args,where,awaited,used):
    link,ty=reg.builtin('Callable',method,args,where)
    call=dict(kind='call',base=base,name=method,args=args,link=link,type=ty)
    meta=metadata(base,reg,path)
    if method in ('rpc','rpc_id'):
        check(method=='rpc' or args and args[0]['type'] in ('int','Variant'),'RPC_TARGET',where,method)
        call['helper']=reg.features['callable_rpc']['helpers']['Callable.'+method]
        return call
    if reg.builtins['Callable.'+method][0]=='callable_info':
        call['helper']=reg.features['callable_info']['helpers']['Callable.'+method]
        if method=='bindv':call['callable_copy']=True
    if method in ('bind','unbind'):
        check(meta is not None,'CALLABLE_TARGET',where,method,'static callable required')
        params=meta['callable_params']
        minimum=meta.get('callable_min_params',len(params))
        if method=='bind':
            check(len(args)<=len(params),'CALLABLE_ARITY',where,method)
            # Bound values follow the caller's arguments, before any omitted
            # defaults. Find the contiguous range of valid invocation arities.
            matches=[]
            for offset in range(max(0,minimum-len(args)),len(params)-len(args)+1):
                formal=params[offset:offset+len(args)]
                converted=list(args)
                for i,(arg,ty) in enumerate(zip(args,formal)):
                    if arg['type']!='Variant':continue
                    helper={'String':'checkedString','StringName':'checkedString','bool':'checkedBool',
                            'float':'collectionNumber','int':'checkedInteger'}.get(ty)
                    if helper:converted[i]=dict(kind='collection',type=ty,helper=helper,args=[arg])
                try:check_arguments(reg,converted,formal,where,method)
                except Unsupported as error:
                    if error.issue['code']!='CALLABLE_ARGUMENT':raise
                    continue
                matches.append((offset,converted))
            check(matches,'CALLABLE_ARGUMENT',where,method,'bound arguments do not match this signature')
            minimum,converted=matches[0]
            maximum=matches[-1][0]
            check(len(matches)==maximum-minimum+1 and all(values==converted for _,values in matches),
                  'CALLABLE_ARGUMENT',where,method,'ambiguous bound argument conversions')
            if converted!=args:
                reg.feature('collections',where)
                call['args']=converted
            params=params[:maximum]
        else:
            check(args[0]['kind']=='literal' and type(args[0]['value'])==int and
                  0<=args[0]['value']<=255,'CALLABLE_UNBIND',where,method,'constant 0..255 expected')
            params=params+['Variant']*args[0]['value']
            minimum+=args[0]['value']
        call.update(meta)
        call['callable_params']=params
        if 'callable_min_params' in meta:call['callable_min_params']=minimum
    if method in ('call','callv','call_deferred'):
        if meta:
            if method!='callv':check_arguments(reg,args,meta['callable_params'],where,meta['callable_name'],meta.get('callable_min_params'))
            if method in ('call','callv'):
                check(not (used and meta['callable_suspends'] and not awaited),
                      'MISSING_AWAIT',where,meta['callable_name'])
                call['type']=meta['callable_result']
                call['called_target']=meta['callable_name']
            else:call['deferred_target']=meta['callable_name']
        elif used and method in ('call','callv'):
            if not awaited and (base['kind'] in ('field','arg') or base.get('callable_copy')) and base['type']=='Callable':
                call['immediate_result']=True
            else:check(awaited,'CALLABLE_TARGET',where,method,'a dynamically typed result must be awaited')
    return call
