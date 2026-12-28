"""Closed scene proofs for runtime code shared by multiple Godot targets.

No script, resource or project names are significant. Preserve every tested
expression at its original point and fail if a host, a signal callback or a
dynamic property assignment ever invalidates a selected arm.
"""
from collections import defaultdict
import json
from source import check,sha
from p6_script_profile import _prune, _drop_unused_constants, _strings


def _name(row):
    return row['events'][0]['function_name']


def _pool(events):
    return {e['out']: e['constant'] for e in events if e['op']=='add_or_get_constant'}


def _literal(pool,address):
    return pool.get(address['i'],{}) if address.get('m')=='const' else {}


def _bind(reg,e,owner,method):
    if e['op'] not in ('write_call_method_bind_validated','write_call_method_bind'):return False
    sig=reg.methods.get((owner,method))
    return bool(sig and e['method']==dict(name=method,**{'class':owner},signature=sig['hash'],
                argc=len(sig.get('arguments',()))) and len(e['arguments'])==e['method']['argc'])


def _ops(events):
    # Literal, pool and register book-keeping never evaluate script code.
    return [(i,e) for i,e in enumerate(events) if e['op'] not in
            ('add_temporary','pop_temporary','add_or_get_constant','is_local_dirty')]


def _scope(scene,rows):
    strings=set()
    for section in ('catalog','scenes'):
        strings.update(v for v in _strings(scene.get(section,{})) if v.startswith('_'))
    strings.update(_strings(scene.get('resourceScope',{}).get('dynamicProperties',[])))
    created={v.get('script') for v in scene.get('autoloads',())}
    for row in rows:
        strings.update(row['events'][0].get('accessors',{}))
        pool=_pool(row['events'])
        for value in pool.values():
            key=value.get('v')
            if type(key)==str and key.startswith('_'):strings.add(key)
        for e in row['events']:
            if e['op'] in ('write_get_member','write_set_member','write_get_named','write_set_named'):
                strings.add(e['name'])
            if e.get('function_name')=='new' or isinstance(e.get('method'),dict) and e['method']['name']=='new':
                created.add(_literal(pool,e.get('base',{})).get('script'))
    for path,spec in scene['scripts'].items():
        if spec.get('parent'):created.update((path,spec['parent']))
        for name in spec['methods']:
            if name.startswith('@') and name.endswith(('_getter','_setter')):strings.add(name[1:-7])
    return strings,created


def _eligible(spec,strings):
    return {k:t for k,t in spec['field_types'].items() if k.startswith('_')
            and k in spec['fields'] and k not in spec['exports'] and k not in strings}


def _parent_conditions(row,parents,reg):
    """A direct, single-assignment local alias of self.get_parent().

    Optional short-circuit RHS must be a validated Object.is_class(literal).
    The left operand stays live. If it becomes false the guarded branch fails
    before any code specialized on the original parent can run.
    """
    events=row['events'];pool=_pool(events);ops=_ops(events)
    aliases=[];guards={};replace={}
    for j,(i,e) in enumerate(ops[:-1]):
        if (_bind(reg,e,'Node','get_parent') and e['base']['m']=='self' and e['target']['m']=='temp'):
            move=ops[j+1][1]
            if (move['op']=='write_assign' and move['source']==e['target'] and move['target']['m']=='local'
                    and move['target']['t']=='Node' and
                    sum(q.get('target')==move['target'] for q in events)==1 and
                    sum(q['op']=='add_local' and q['out']==move['target']['i'] for q in events)==1):
                aliases.append(move['target'])
        if (e['op']!='write_type_test' or e['source'] not in aliases or e['target']['t']!='bool'
                or e['type'] not in reg.classes or 'Node2D' not in reg.lineage(e['type'])
                or not all(e['type'] in reg.lineage(t) for t in parents)):continue
        k,after=ops[j+1]
        if after['op']=='write_if' and after['condition']==e['target']:
            guards[k]=True
            continue
        if after['op']!='write_or_left_operand' or after['left_operand']!=e['target'] or j+5>=len(ops):continue
        (call_index,call),(_,right),(_,end),(branch,condition)=ops[j+2:j+6]
        if not (_bind(reg,call,'Object','is_class') and call['base']==e['source'] and
                _literal(pool,call['arguments'][0]).get('t') in ('String','StringName') and
                right['op']=='write_or_right_operand' and right['right_operand']==call['target'] and
                end['op']=='write_end_or' and condition['op']=='write_if' and condition['condition']==end['target']):
            continue
        replace[call_index]=dict(op='write_assign_false',target=call['target'])
        guards[branch]=True
    if not guards:return None
    return _prune(dict(row,events=[replace.get(i,e) for i,e in enumerate(events)]),guards,True)


def _writes(rows):
    values=defaultdict(list)
    for row in rows:
        for e in row['events']:
            address=e.get('address' if e['op']=='clear_address' else 'target',{})
            if isinstance(address,dict) and address.get('m')=='member':
                values[address['name']].append((_name(row),e))
    return values


def _assignment(pool,e):
    if e['op']=='write_assign':
        value=_literal(pool,e['source'])
        if value.get('t')=='bool' and type(value.get('v'))==bool:return value['v']
    return None


def specialize_parents(scene,profiled,reg,external):
    attachments=defaultdict(list)
    for doc in scene['scenes'].values():
        nodes={n['path']:n for n in doc['nodes']}
        for node in doc['nodes']:
            if node.get('script'):
                parent=nodes.get(node['path'].rsplit('/',1)[0]) if node['path']!='.' else None
                attachments[node['script']].append(parent and parent.get('type'))
    strings,created=_scope(scene,profiled.values())
    contracts={}
    for path,attached in attachments.items():
        if path in created or any(t not in reg.classes or 'Node2D' not in reg.lineage(t) for t in attached):continue
        rows={k:r for k,r in profiled.items() if k[0]==path}
        entry=next((k for k,r in rows.items() if _name(r)=='_enter_tree'),None)
        if not entry or '_enter_tree' in external:continue
        selected=_parent_conditions(rows[entry],set(attached),reg)
        if not selected:continue
        # Do not infer a latch from merely seeing a default or a single
        # write. Require opposite literal arms, with exactly one reached
        # assignment and no competing writer outside construction/entry.
        pool=_pool(rows[entry]['events']);writes=_writes(rows.values())
        remaining=_writes([selected]);fixed={}
        for field,ty in _eligible(scene['scripts'][path],strings).items():
            if ty!='bool':continue
            entry_writes=[e for method,e in writes[field] if method!='@implicit_new']
            if (len(entry_writes)!=2 or any(n not in ('@implicit_new','_enter_tree') for n,_ in writes[field])
                    or {_assignment(pool,e) for e in entry_writes}!={True,False}
                    or len(remaining[field])!=1):continue
            chosen=remaining[field][0][1]
            prefix=selected['events'][:selected['events'].index(chosen)]
            if (not any(e['op']=='write_profile_guard' for e in prefix) or
                    any(e['op'] in ('write_if','write_return','write_await','start_for','start_while_condition',
                                    'write_start_ternary') for e in prefix)):continue
            fixed[field]=_assignment(pool,chosen)
        if not fixed:continue
        rows[entry]=selected
        for key,row in rows.items():
            if _name(row) in external or _name(row) in ('@implicit_new','_init','_get_configuration_warnings'):continue
            guards={i:fixed[e['condition']['name']] for i,e in enumerate(row['events'])
                    if e['op']=='write_if' and e['condition']['m']=='member' and e['condition']['t']=='bool'
                    and e['condition']['name'] in fixed}
            profiled[key]=_prune(row,guards,True) if guards else row
        contracts[path]=dict(parent_types=sorted(set(attached)),entry_flags=fixed)
    return contracts


def _null_guards(row,immutable,reg):
    """A reachable null-only Node field cannot enter a legacy node arm."""
    ops=_ops(row['events']);guards={}
    for j,(_,event) in enumerate(ops[:-1]):
        if event['op']!='write_call_utility' or event['function']!='is_instance_valid' or len(event['arguments'])!=1:continue
        field=event['arguments'][0]
        if field['m']!='member' or field['name'] not in immutable:continue
        if not any(e['op']=='write_type_test' and e['source']==field and e['type'] not in reg.classes and
                   'Node' in reg.lineage(e['type']) for e in row['events']):continue
        tmp=event['target'];expected=False
        n,after=ops[j+1]
        if after['op']=='write_unary_operator' and after['operator']=='not' and after['left_operand']==tmp and j+2<len(ops):
            tmp=after['target'];expected=True
            n,after=ops[j+2]
        if after['op']=='write_if' and after['condition']==tmp:
            guards[n]=expected
    return guards


def finish_contracts(scene,profiled,reached,reg,contracts):
    """Only now do we know which field accesses and setters are live."""
    live={k:profiled[k] for k in reached}
    strings,created=_scope(scene,live.values())
    scripts=defaultdict(dict)
    for k,row in live.items():scripts[k[0]][k]=row
    for path,rows in sorted(scripts.items()):
        if path in created:continue
        key=next((k for k,r in rows.items() if _name(r)=='@implicit_new'),None)
        if not key:continue
        init=rows[key];pool=_pool(init['events']);writes=_writes(rows.values())
        candidates=_eligible(scene['scripts'][path],strings)
        immutable={f for f,t in candidates.items() if 'Node' in reg.lineage(t) and len(writes[f])==1 and
                   writes[f][0][0]=='@implicit_new' and writes[f][0][1]['op']=='write_assign' and
                   _literal(pool,writes[f][0][1]['source']).get('t')=='Nil'}
        if immutable:
            for k,row in rows.items():
                guards=_null_guards(row,immutable,reg)
                if guards:
                    profiled[k]=_prune(row,guards,True)
                    contracts.setdefault(path,{}).setdefault('null_guards',{})[_name(row)]=len(guards)
        if not contracts.get(path,{}).get('entry_flags'):continue
        # Keep access to a pruned value explicit. A reflective read or write
        # must throw, never return a plausible but incorrect default value.
        dead=set()
        for field,ty in candidates.items():
            if ty!='Transform3D' or not writes[field]:continue
            if any(n!='@implicit_new' or not (
                    e['op']=='write_construct' and e['type']==ty and not e['arguments'] or
                    e['op']=='write_assign' and _literal(pool,e['source']).get('t')==ty)
                   for n,e in writes[field]):continue
            if any(field in _strings({k:v for k,v in e.items() if k!='target'})
                   for row in rows.values() for e in row['events']):continue
            dead.add(field)
        if not dead:continue
        seen=set();events=[]
        for e in init['events']:
            target=e.get('target',{})
            if target.get('m')!='member' or target.get('name') not in dead:events.append(e)
            elif target['name'] not in seen:
                events.append(dict(op='write_unavailable_field',target=target))
                seen.add(target['name'])
        profiled[key]=_drop_unused_constants(init,events)
        contracts[path]['unavailable_fields']=sorted(dead)


def contract_digest(scene,records):
    """Reject stale incremental inputs before codec preparation mutates them.

    bind_loads adds resource_settings after this pass and verifies those
    annotations separately. All actual operands including lambdas are bound.
    """
    sections=('scenes','scripts','catalog','autoloads','aliases','project','nativeProperties',
              'resourceScope','resourceSettings','missingResourceSettings')
    doc={key:scene[key] for key in sections if key in scene}
    doc['scriptProfile']={k:v for k,v in scene['scriptProfile'].items() if k!='contract_digest'}
    doc['records']=[dict(r,events=[{k:v for k,v in e.items() if k!='resource_settings'}
                                   if 'resource_settings' in e else e for e in r['events']]) for r in records]
    return sha(json.dumps(doc,sort_keys=True,ensure_ascii=False,allow_nan=False,separators=(',',':')).encode())


def verify_capture(scene,records):
    report=scene.get('scriptProfile',{})
    protected=set();branches=[]
    for r in records:
        for e in r['events']:
            if e['op']=='write_profile_guard' and e.get('reason') in ('empty_dynamic_methods','script_path'):
                branches.append(dict(where=r['path']+'::'+r['events'][0]['function_name'],
                                     line=e.get('line'),reason=e['reason']))
            elif e['op'] in ('write_unavailable_field','write_profile_guard'):protected.add(r['path'])
    if not (protected or branches or report.get('guarded_branches') or report.get('scene_contracts') or report.get('contract_digest')
            or any(s.get('omitted_accessors') for s in scene['scripts'].values())):return
    declared=report.get('guarded_branches',[])
    def site(entry):return (entry['where'],entry['line'],entry['reason'])
    check(protected==set(report.get('scene_contracts',{})) and report.get('mode')=='declared'
          and isinstance(declared,list) and all(isinstance(b,dict) and type(b.get('line')) is int and
              isinstance(b.get('where'),str) and isinstance(b.get('reason'),str) for b in branches+declared)
          and sorted(branches,key=site)==sorted(declared,key=site)
          and (not any(b['reason']=='empty_dynamic_methods' for b in branches) or report.get('dynamic_methods')==[])
          and report.get('dynamic_methods')==scene.get('resourceScope',{}).get('dynamicMethods')
          and report.get('contract_digest')==contract_digest(scene,records),
          'STALE_SCENE_CONTRACT','script profile','capture changed','re-extract from the original 4.8 project')


def verify_attachments(scene,reg):
    """An inherited PackedScene may override the parent or serialized fields."""
    for path,contract in scene.get('scriptProfile',{}).get('scene_contracts',{}).items():
        expected=contract.get('parent_types',[])
        if not expected:continue
        parents=set()
        for nodes,node in reg.node_origins[path]:
            parent=reg.resolve_node(nodes,node,'..')
            if parent:parents.add(parent.get('type'))
            check(parent and parent.get('type') in expected and node.get('script')==path and
                  all(name not in contract['entry_flags'] and name not in contract.get('unavailable_fields',())
                      for name,_ in node.get('props',[])),
                  'SCENE_CONTRACT',path,node['path'],'incompatible inherited attachment')
        check(parents==set(expected),'SCENE_CONTRACT',path,'parent type changed')


def node_guards(events,reg):
    """Runtime NodePath checks and migrated TileMapLayer branches.

    Registry.bind_project retains TileMap for actual scenes, constructors
    and script bases. Only in its absence can a short-circuited alternative
    to Object.is_class("TileMapLayer") be reduced. A mixed map program must
    keep both live types and cannot narrow that union to TileMapLayer.
    """
    paths=set(); legacy=set(); narrowed={}; aliases={}
    if not reg.closed_program:return paths,legacy,narrowed,aliases
    pool=_pool(events)
    ops=[(i,e) for i,e in _ops(events) if e['op'] not in
         ('start_block','end_block','add_local','write_newline','clear_temporaries')]
    guards=[]
    for j,(i,e) in enumerate(ops):
        op=e['op']
        if op=='write_if':
            guard=None
            if j>=2:
                get=ops[j-2][1];test=ops[j-1][1]
                if (_bind(reg,get,'Node','get_node_or_null') and get['base']['m']=='self'
                    and test['op']=='write_call_utility' and test['function']=='is_instance_valid'
                    and test['arguments']==[get['target']] and test['target']==e['condition']):
                    arg=get['arguments'][0]
                    if (arg['m']=='arg' and arg['t']=='NodePath' and
                        not any(v.get('target')==arg or v.get('address')==arg for v in events)):guard=arg
            guards.append(guard)
        if op=='write_else' and guards:guards[-1]=None
        if op=='write_endif' and guards:guards.pop()
        if (_bind(reg,e,'Node','get_node') and e['base']['m']=='self' and e['arguments'][0] in guards):
            paths.add(i)
        if not (op=='write_type_test' and e['type']=='TileMap' and 'TileMap' not in reg.classes and
                'TileMapLayer' in reg.classes and 'Node2D' in reg.lineage(e['source']['t']) and
                e['source']['m'] in ('member','arg','local') and j+5<len(ops)):continue
        (_,left),(_,other),(_,right),(end_i,end),(_,branch)=ops[j+1:j+6]
        if not (left['op']=='write_or_left_operand' and left['left_operand']==e['target'] and
                _bind(reg,other,'Object','is_class') and other['base']==e['source'] and
                _literal(pool,other['arguments'][0])=={'t':'StringName','v':'TileMapLayer'} and
                right['op']=='write_or_right_operand' and right['right_operand']==other['target'] and
                end['op']=='write_end_or' and branch['op']=='write_if' and end['target']==branch['condition']):
            continue
        legacy.add(i)
        src=e['source']
        if src['m']!='member':narrowed[end_i]=((src['m'],src['i']),'TileMapLayer')
        elif j+6<len(ops):
            # A mutable member cannot remain narrowed across another call.
            # Capture only the first pure local copy in the selected arm.
            alias_i,move=ops[j+6]
            if move['op']=='write_assign' and move['source']==src and move['target']['m']=='local':
                aliases[alias_i]='TileMapLayer'
    return paths,legacy,narrowed,aliases
