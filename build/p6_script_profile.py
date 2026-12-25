"""Runtime-only branch folding and opt-in closed-program method reachability.

Use compiler records, ClassDB and serialized metadata. No source expressions
or addon names determine whether code is retained.
"""
from collections import defaultdict,deque
from itertools import chain
from source import check

def _feature_values(row,reg):
    """The native-JS target has no editor or debug templates.

    Only replace a verified OS.has_feature call on the OS singleton with
    a literal tag, never a same-named script or a user-supplied predicate.
    """
    constants={}
    replace={}
    for i,e in enumerate(row['events']):
        if e['op']=='add_or_get_constant':
            constants[e['out']]=e['constant']
            continue
        if e['op'] not in ('write_call_method_bind','write_call_method_bind_validated'):continue
        desc=e['method'];base=e['base'];args=e['arguments']
        if (desc['class'],desc['name'])==('OS','is_debug_build'):
            sig=next((m for m in reg.native['OS']['methods'] if m['name']=='is_debug_build'),None)
            if (sig and desc['signature']==sig['hash'] and desc['argc']==0 and not args and
                    base['m']=='const' and base['t']=='OS' and constants.get(base['i'])=={'t':'Object','singleton':'OS'}
                    and e['target']['m']=='temp' and e['target']['t']=='bool'):
                replace[i]=dict(op='write_assign_false',target=e['target'])
            continue
        if (desc['class'],desc['name'])!=('OS','has_feature'):continue
        sig=next((m for m in reg.native['OS']['methods'] if m['name']=='has_feature'),None)
        if not (sig and desc['signature']==sig['hash'] and desc['argc']==len(args)==1 and
                base['m']=='const' and base['t']=='OS' and constants.get(base['i'])=={'t':'Object','singleton':'OS'}
                and args[0]['m']=='const' and args[0]['t']=='String' and
                e['target']['m']=='temp' and e['target']['t']=='bool'):continue
        tag=constants.get(args[0]['i'],{})
        if tag.get('t')=='String' and tag.get('v') in ('editor','debug'):
            replace[i]=dict(op='write_assign_false',target=e['target'])
    if not replace:return row
    return dict(row,events=[replace.get(i,e) for i,e in enumerate(row['events'])])

def absent_method(reg,key):
    # Only after script and resource discovery is complete. An external
    # script could otherwise retroactively supply an implementation.
    return (reg.closed_program and isinstance(key,str) and key and
            not any(key in s['methods'] for s in reg.scripts.values()) and
            not any(m['name']==key for c in reg.native.values() for m in c.get('methods',())))

def absent_member(reg,key):
    """A negative Object membership test must cover the complete interface.
    Reject unknown dynamic properties and reflected accessors before folding.
    """
    return (absent_method(reg,key) and key.isidentifier() and
            not any(key in s['fields'] or key in s['signals'] or
                    '_get' in s['methods'] or '_get_property_list' in s['methods'] for s in reg.scripts.values()) and
            not any(any(m['name']==key for kind in ('signals','properties','constants') for m in c.get(kind,()))
                    for c in reg.native.values()))

def _conditions(row,reg):
    """Prove fully known boolean expressions. Keep the tests themselves in
    emitted code so their evaluation order never moves across side effects.
    """
    method=reg.methods.get(('Engine','is_editor_hint'))
    if not method:return {}
    constants={}
    proven={}
    temp=None;boolean=[]
    for index,e in enumerate(row['events']):
        op=e['op']
        if op=='add_or_get_constant':
            constants[e['out']]=e['constant']
        if op in ('pop_temporary','is_local_dirty','add_or_get_constant'):continue
        if op=='add_temporary':
            if temp and temp[0]['i']==e['out']:temp=None
            continue
        if op=='write_binary_operator' and e['operator']=='in':
            key=e['left_operand'];base=e['right_operand']
            literal=constants.get(key['i'],{}) if key['m']=='const' else {}
            if (literal.get('t') in ('String','StringName') and 'Object' in reg.lineage(base['t']) and
                    e['target']['m']=='temp' and absent_member(reg,literal.get('v'))):
                temp=(e['target'],False)
                continue
        if op in ('write_assign_true','write_assign_false') and e['target']['m']=='temp' and e['target']['t']=='bool':
            temp=(e['target'],op=='write_assign_true')
            continue
        if op in ('write_or_left_operand','write_and_left_operand'):
            boolean.append([op.split('_')[1],temp[1] if temp and temp[0]==e['left_operand'] else None,None])
            temp=None
            continue
        if op in ('write_or_right_operand','write_and_right_operand'):
            check(boolean and boolean[-1][0]==op.split('_')[1],'CONTROL',row['path'],op)
            boolean[-1][2]=temp[1] if temp and temp[0]==e['right_operand'] else None
            temp=None
            continue
        if op in ('write_end_or','write_end_and'):
            check(boolean and boolean[-1][0]==op.split('_')[2],'CONTROL',row['path'],op)
            operator,left,right=boolean.pop()
            temp=None
            if left is not None and right is not None and e['target']['m']=='temp' and e['target']['t']=='bool':
                temp=(e['target'],(left or right) if operator=='or' else (left and right))
            continue
        if op in ('write_call_method_bind','write_call_method_bind_validated'):
            desc=e['method'];base=e['base']
            probe=reg.methods.get(('Object','has_method'))
            if (probe and desc['class']=='Object' and desc['name']=='has_method' and
                    desc['signature']==probe['hash'] and desc['argc']==len(e['arguments'])==1 and
                    e['target']['m']=='temp' and e['target']['t']=='bool'):
                arg=e['arguments'][0]
                literal=constants.get(arg['i'],{}) if arg['m']=='const' else {}
                if literal.get('t') in ('String','StringName') and absent_method(reg,literal.get('v')):
                    temp=(e['target'],False)
                    continue
            if (desc['class']=='Engine' and desc['name']=='is_editor_hint' and
                desc['signature']==method['hash'] and desc['argc']==0 and not e['arguments'] and
                base['m']=='const' and base['t']=='Engine' and
                constants.get(base['i'])=={'singleton':'Engine','t':'Object'} and
                e['target']['t']=='bool' and e['target']['m']=='temp'):
                temp=(e['target'],False)
                continue
        if temp and op=='write_unary_operator' and e['operator']=='not' and e['left_operand']==temp[0] and (
            e['target']['t']=='bool' and e['target']['m']=='temp'):
            temp=(e['target'],not temp[1])
            continue
        if temp and op=='write_if' and e['condition']==temp[0]:proven[index]=temp[1]
        temp=None
    check(not boolean,'CONTROL',row['path'],'unterminated boolean expression')
    return proven

def _release_assertions(row):
    # GDScriptCompiler::_parse_block emits ASSERT, including both expressions,
    # exclusively inside DEBUG_ENABLED. The recorder is a tools build. Match
    # only a whole, delimited statement. Never erase a neighbouring call.
    events=row['events'];dead=set()
    for i,e in enumerate(events):
        if e['op']!='write_assert':continue
        start=i-1
        while start>=0 and events[start]['op']!='write_newline':start-=1
        end=i+1
        while end<len(events) and events[end]['op']=='pop_temporary':end+=1
        check(start>0 and events[start-1]['op'] in ('start_block','clear_temporaries')
              and end<len(events) and events[end]['op']=='clear_temporaries'
              and all(v['op'] in ('add_temporary','add_or_get_constant','pop_temporary','is_local_dirty')
                or v['op'].startswith(('write_call','write_construct','write_get_','write_unary_operator',
                                       'write_binary_operator','write_cast','write_type_test','write_is'))
                and v.get('target',{}).get('m')=='temp' for v in events[start+1:i]),
              'ASSERT_BOUNDARY',row['path'],events[start].get('line',0),'unsupported release assertion shape')
        dead.update(range(start,end))
    if not dead:return row
    return dict(row,events=[e for i,e in enumerate(events) if i not in dead or e['op']=='add_or_get_constant'])

def _script_suffixes(row,reg):
    """After discovery, a script path suffix absent from *all* linked
    scripts cannot select a branch. Keep the actual evaluation and emit
    an assertion so host-supplied objects cannot violate that assumption.
    Match an immediate chain only, without aliasing or intervening writes.
    """
    if (not reg.closed_program and reg.dynamic_methods!=[] or not reg.scripts or
            any('get_script' in s['methods'] for s in reg.scripts.values())):return {}
    constants={};proof={};window=[]
    for index,e in enumerate(row['events']):
        op=e['op']
        if op=='add_or_get_constant':
            constants[e['out']]=e['constant']
            continue
        if op in ('pop_temporary','is_local_dirty'):continue
        if op=='write_if' and len(window)>=3:
            end=len(window);condition=e['condition']
            if (window[-1]['op']=='write_end_and' and window[-1]['target']==condition and
                    window[-2]['op']=='write_and_right_operand'):
                # The true arm requires a truthy right operand, independent
                # of the (possibly unknown) left hand side.
                condition=window[-2]['right_operand'];end-=2
            if end>=3:
                script,path,suffix=window[end-3:end]
                if (script['op']=='write_call' and script['function_name']=='get_script' and
                        not script['arguments'] and script['target']['m']=='temp' and
                        path['op']=='write_get_named' and path['name']=='resource_path' and
                        path['source']==script['target'] and path['target']['m']=='temp' and
                        suffix['op']=='write_call' and suffix['function_name']=='ends_with' and
                        suffix['base']==path['target'] and suffix['target']==condition and
                        condition['m']=='temp' and len(suffix['arguments'])==1):
                    arg=suffix['arguments'][0]
                    literal=constants.get(arg['i'],{}) if arg['m']=='const' else {}
                    # Before resource discovery stabilizes only the supported
                    # script format is invariant, not a particular basename.
                    value=literal.get('v')
                    if (literal.get('t')=='String' and isinstance(value,str) and
                            (reg.closed_program or value.startswith('.') and value.count('.')==1 and
                             all(p.endswith('.gd') for p in reg.scripts)) and
                            not any(p.endswith(value) for p in reg.scripts)):
                        proof[index]=False
        window=(window+[e])[-5:]
    return proof

def _empty_scope(row,reg):
    """Only a direct dynamic method probe against an explicitly *empty*
    allowlist is a guaranteed error. Leave the call in place, preserve all
    earlier exits, and guard the success arm in case this contract changes.
    Calls with a literal, a different receiver or a short circuit don't qualify.
    """
    if (reg.dynamic_methods!=[] or not any(e.get('function_name')=='has_method' for e in row['events']) or
            'has_method' in reg.builtin_method_names or any('has_method' in s['methods'] for s in reg.scripts.values()) or
            any(c!='Object' and any(m['name']=='has_method' for m in d.get('methods',()))
                for c,d in reg.native.items())):return {}
    prior=None;proof={};depth=0
    for i,e in enumerate(row['events']):
        op=e['op']
        if op in ('pop_temporary','is_local_dirty'):continue
        if op=='write_if':
            if (not depth and prior and prior['op']=='write_call' and prior['function_name']=='has_method'
                    and prior['target']==e['condition'] and e['condition']['m']=='temp'
                    and prior['base']['m']=='arg' and prior['base']['t']=='Variant' and len(prior['arguments'])==1
                    and prior['arguments'][0]['m']=='arg' and prior['arguments'][0]['t'] in ('String','StringName')):
                # Only fold a complete top-level conditional with a guaranteed
                # return from its positive arm. A loop or nested branch alone
                # cannot prove that the rest of the method is unreachable.
                level=0
                for sub in row['events'][i+1:]:
                    kind=sub['op']
                    if kind in ('write_else','write_endif') and level==0:break
                    if kind=='write_return' and not level:
                        proof[i]=True
                        break
                    if kind in ('write_if','start_for','start_while_condition'):level+=1
                    elif kind in ('write_endif','write_endfor','write_endwhile'):level-=1
            depth+=1
        elif op in ('start_for','start_while_condition'):depth+=1
        elif op in ('write_endif','write_endfor','write_endwhile'):depth-=1
        prior=e
    return proof

def _profile(row,reg):
    released=_release_assertions(row)
    assertions=released is not row
    row=_feature_values(released,reg)
    proven=_conditions(row,reg)
    if proven or assertions:row=_prune(row,proven)
    suffixes=_script_suffixes(row,reg)
    if suffixes:row=_prune(row,suffixes,guarded='script_path')
    denied=_empty_scope(row,reg)
    return _prune(row,denied,guarded='empty_dynamic_methods') if denied else row

def _prune(row,proven,guarded=False):
    """Guarded proofs are invalidated by runtime reparenting or field edits."""
    frames=[]
    live=True
    events=[]
    loops=0;line=0
    for index,e in enumerate(row['events']):
        op=e['op']
        if op=='write_newline':line=e['line']
        if op=='write_if':
            condition=proven.get(index)
            if live and condition is None:events.append(e)
            elif live and guarded:
                guard=dict(op='write_profile_guard',condition=e['condition'],expected=condition)
                if isinstance(guarded,str):guard.update(reason=guarded,line=line)
                events.append(guard)
            frames.append(dict(parent=live,value=condition,alternate=False,exits=False))
            live=live and condition is not False
        elif op=='write_else':
            check(frames and not frames[-1]['alternate'],'CONTROL',row['path'],op)
            frame=frames[-1]
            frame['alternate']=True
            if frame['parent'] and frame['value'] is None:events.append(e)
            live=frame['parent'] and frame['value'] is not True
        elif op=='write_endif':
            check(frames,'CONTROL',row['path'],op)
            frame=frames.pop()
            if frame['parent'] and frame['value'] is None:events.append(e)
            live=frame['parent'] and not frame['exits']
        else:
            if op in ('start_for','start_while_condition'):loops+=1
            if op in ('write_endfor','write_endwhile'):loops-=1
            # A top-level guard returning from its selected arm proves that
            # the remaining statements in the function cannot be reached.
            if live and op=='write_return' and len(frames)==1 and not loops and frames[0]['value'] is not None:
                frames[0]['exits']=True
            # Constant IDs may be referenced again in the live arm. Keep
            # temporary allocations to invalidate old facts. Declarations for
            # branch-local variables disappear with their unreachable block.
            if live or op in ('add_or_get_constant','add_temporary','write_end'):events.append(e)
    check(not frames and not loops,'CONTROL',row['path'],'editor-guard structure')
    return _drop_unused_constants(row,events)

def _drop_unused_constants(row,events):
    # A constant can be introduced in the dead branch and reused later.
    # Drop only constants with no surviving address anywhere in the method.
    used=set()
    def scan(value):
        if isinstance(value,dict):
            if value.get('m')=='const':used.add(value['i'])
            for child in value.values():scan(child)
        elif isinstance(value,list):
            for child in value:scan(child)
    for e in events:
        if e['op']!='add_or_get_constant':scan(e)
    return dict(row,events=[e for e in events if e['op']!='add_or_get_constant' or e['out'] in used])

def runtime_rows(rows,reg,lambdas):
    """Original lambda records must have passed lambda_table before pruning.
    Only a private lambda with no live creation site can be removed.
    """
    filtered=[_profile(row,reg) for row in rows]
    if not lambdas:return filtered,set()
    reachable=set()
    for row in reversed(filtered):
        serial=row['events'][-1].get('serial')
        if serial in lambdas and serial not in reachable:continue
        reachable.update(e['function']['serial'] for e in row['events'] if e['op']=='write_lambda')
    return filtered,set(lambdas)-reachable

_LOOKUPS={
    'call':0,'callv':0,'call_deferred':0,'call_thread_safe':0,'call_deferred_thread_group':0,
    'has_method':0,'rpc':0,'rpc_id':1,'call_group':1,'call_group_flags':2,
    'callv_deferred':0,'get_method_argument_count':0,'get_rpc_config':0,
}
_ENUMERATE={'get_method_list','get_script_method_list','get_signal_connection_list',
            'get_incoming_connections','get_rpc_config'}
_SPECIAL={'_init','_static_init','_notification','_get','_set','_to_string',
          '_get_property_list','_property_can_revert','_property_get_revert','_validate_property'}

def _strings(value):
    if isinstance(value,str):
        yield value
    elif isinstance(value,dict):
        for child in value.values():yield from _strings(child)
    elif isinstance(value,list):
        for child in value:yield from _strings(child)

def _method_references(row,own=()):
    """Yield method names, or None if open reflection defeats the proof."""
    constants={};callable_ref=None
    for e in row['events']:
        op=e['op']
        is_callable=callable_ref is not None and e.get('base')==callable_ref
        if op not in ('add_temporary','add_or_get_constant','pop_temporary','is_local_dirty') or (
                op=='add_temporary' and callable_ref and callable_ref['i']==e['out']):
            callable_ref=None
        if op=='add_or_get_constant':
            constants[e['out']]=e['constant']
            yield from _strings(e['constant'])
        if op in ('write_get_named','write_get_member','write_set_member','write_set_named'):
            yield e['name']
            if (op=='write_get_named' and e['source']['m']=='self' and e['name'] in own
                    and e['target']['m']=='temp'):
                callable_ref=e['target']
        if op=='write_construct' and e.get('type')=='Callable' and len(e['arguments'])==2:
            address=e['arguments'][1]
            if address['m']!='const':yield None
        if op in ('write_call','write_call_async','write_call_self','write_call_self_async','write_super_call'):
            method=e['function_name']
            yield method
        elif op in ('write_call_method_bind','write_call_method_bind_validated'):
            # A resolved native MethodBind never dispatches to an unrelated
            # script member with the same spelling, e.g. RegEx.compile.
            method=e['method']['name']
        else:continue
        if method in _ENUMERATE:yield None
        if method not in _LOOKUPS or e.get('base',{}).get('t')=='Callable' or is_callable:continue
        args=e.get('arguments',[])
        position=_LOOKUPS[method]
        address=args[position] if len(args)>position else {}
        literal=constants.get(address['i'],{}) if address.get('m')=='const' else {}
        if literal.get('t') not in ('String','StringName') or not isinstance(literal.get('v'),str):
            yield None
        else:yield literal['v']

def profile_program(scene,records,reg,script_roots=()):
    """Close a game over engine hooks, serialized calls and compiler edges.

    This runs on verified stock/recorder captures before resolving additional
    resources. Host-only entry points can be supplied explicitly. Retain every
    implementation of a referenced name, including overrides in other scenes.
    No folder is special. A live open-ended reflection request roots all
    public methods, leaving their normal lowering and diagnostics intact.
    """
    from p6_script_calls import lambda_table
    from p6_accessors import PropertyEdges,declaration
    from registry import symbol,accessor
    if scene.get('scriptProfile',{}).get('contract_digest') or scene.get('scriptProfile',{}).get('scene_contracts'):
        from p6_scene_contracts import verify_capture
        verify_capture(scene,records)
        check(list(sorted(set(script_roots)))==scene['scriptProfile']['external'],
              'STALE_SCENE_CONTRACT','script profile','external entry points changed','re-extract original project')
        return scene,records
    scripts=scene['scripts']
    by_path=defaultdict(list)
    for row in records:
        path=row['path'];events=row.get('events',[])
        check(path in scripts and events and events[0]['op']=='write_start' and events[-1]['op']=='write_end'
              and type(events[-1].get('serial'))==int and row['owner']==scripts[path].get('global_name',path)
              and events[0].get('script',path)==path,'FUNCTION',path,'invalid record owner or boundaries')
        by_path[path].append(row)
    reg.bind_project(scene,records)
    public=defaultdict(list);tables={}
    profiled={};roots=set();private=set()
    for path,spec in scripts.items():
        rows=by_path[path]
        lambdas=lambda_table(path,rows,spec.get('global_name'))
        available=reg.signatures(path)
        bindings=declaration(path,spec,rows,reg)
        if bindings:tables[path]=bindings
        declared=set(spec['methods'])
        check(declared<=available.keys(),'SCRIPT_COVERAGE',path,'declared method missing from capture')
        for name in declared:
            if not accessor(spec,name,path):symbol(name,path)
        hooks=set(_SPECIAL)
        for owner in reg.lineage(spec['base']):
            hooks.update(m['name'] for m in reg.native[owner].get('methods',[]) if m.get('is_virtual'))
        # Node configuration warnings are polled by the editor. Explicit
        # calls, serialized references and selected roots still retain them.
        hooks.discard('_get_configuration_warnings')
        seen=set()
        for row in rows:
            events=row['events'];start=events[0];name=start['function_name']
            serial=events[-1]['serial']
            key=(path,serial)
            check(key not in profiled,'SCRIPT_COVERAGE',path,'duplicate function serial')
            profiled[key]=_profile(row,reg)
            if serial in lambdas:
                private.add(key)
                continue
            check(name not in seen and (name in declared or name in
                  ('@implicit_new','@implicit_ready','@static_initializer')),'SCRIPT_COVERAGE',path,name)
            seen.add(name)
            public[name].append(key)
            if name.startswith('@') or name in hooks or start.get('rpc_config',{}).get('t','Nil')!='Nil':
                roots.add(key)
        check('@implicit_new' in seen,'SCRIPT_COVERAGE',path,'missing initializer')
    dynamic=scene.get('resourceScope',{}).get('dynamicMethods')
    named=set(script_roots)
    if dynamic is not None:named.update(dynamic)
    contracts={}
    if dynamic is not None:
        from p6_scene_contracts import specialize_parents
        contracts=specialize_parents(scene,profiled,reg,named)
    for name in named:symbol(name,'external script root')
    named.update(profiled[k]['events'][0]['function_name'] for k in roots)
    engine_roots=set(named)-set(script_roots)-set(dynamic or ())
    serialized=set()
    properties=PropertyEdges(tables)
    property_roots=set(properties.all()) if dynamic is None else set()
    dynamic_props=scene.get('resourceScope',{}).get('dynamicProperties',())
    for key in (chain.from_iterable(dynamic_props.values()) if isinstance(dynamic_props,dict) else dynamic_props):
        property_roots.update(properties.use(key))
    for source in ('scenes','catalog'):
        for name in _strings(scene.get(source,{})):
            if name in public:serialized.add(name)
            if tables:property_roots.update(properties.use(name))
    named.update(serialized)
    named.update(property_roots)
    for name in named:roots.update(public.get(name,()))
    reached=set();queue=deque(sorted(roots));reflection=None;sites=set()
    while queue:
        key=queue.popleft()
        if key in reached:continue
        reached.add(key)
        row=profiled[key]
        for e in row['events']:
            if e['op']=='write_lambda':queue.append((key[0],e['function']['serial']))
        for name in chain(_method_references(row,reg.signatures(key[0])),properties.row(row)):
            if name is None:
                site=key[0]+'::'+row['events'][0]['function_name']
                sites.add(site)
                if reflection is None and dynamic is None:
                    reflection=site
                    for implementations in public.values():queue.extend(implementations)
            elif name not in named:
                named.add(name)
                queue.extend(public.get(name,()))
    retained={name for name,keys in public.items() if any(k in reached for k in keys)}
    narrowed={}
    for path,spec in scripts.items():
        methods=[name for name in spec['methods'] if name in retained]
        narrowed[path]=dict(spec,methods=methods)
        missing={name for modes in tables.get(path,{}).values() for name in modes.values() if name not in methods}
        if missing:narrowed[path]['omitted_accessors']=sorted(missing)
        if 'statics' in spec:narrowed[path]['statics']=[k for k in spec['statics'] if k in retained]
        if 'optional' in spec:
            narrowed[path]['optional']={k:v for k,v in spec['optional'].items() if k in retained}
    def label(key):return key[0]+'::'+profiled[key]['events'][0]['function_name']
    report=dict(input=len(records),retained=len(reached),roots=sorted(map(label,roots)),
                release_assertions=sum(e['op']=='write_assert' for r in records for e in r['events']),
                omitted=sorted(label(k) for k in profiled.keys()-reached-private),
                omitted_lambdas=len(private-reached),open_reflection=reflection,
                external=sorted(set(script_roots)),dynamic_methods=dynamic,reflection_sites=sorted(sites),
                engine_hooks=sorted(engine_roots),serialized_methods=sorted(serialized),
                mode='declared' if dynamic is not None else 'conservative')
    if tables:report['property_roots']=sorted(property_roots)
    guards=[dict(where=label(k),line=e['line'],reason=e['reason']) for k in sorted(reached)
            for e in profiled[k]['events'] if e['op']=='write_profile_guard' and 'reason' in e]
    if guards:report['guarded_branches']=guards
    if scene.get('resourceScope',{}).get('scriptMetadata'):
        report['metadata_projection']=dict(methods=dynamic,properties=scene['resourceScope']['dynamicProperties'],
                                           scope='declared script members only')
    if dynamic is not None:
        from p6_scene_contracts import finish_contracts
        finish_contracts(scene,profiled,reached,reg,contracts)
        if contracts:report['scene_contracts']=contracts
    out=[]
    for row in records:
        key=(row['path'],row['events'][-1]['serial'])
        if key in reached:out.append(profiled[key])
    result=dict(scene,scripts=narrowed,scriptProfile=report)
    if contracts or guards or any(s.get('omitted_accessors') for s in narrowed.values()):
        from p6_scene_contracts import contract_digest
        report['contract_digest']=contract_digest(result,out)
    return result,out
