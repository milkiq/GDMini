"""Resolve erased inner GDScript addresses from the recorder's typed data flow.

The recorder encodes a script type as its resource path. Nested classes have
no independent resource path, but script constants retain their qualified
name. Link only declarations proven by these references or by a unique
declared member. Register lifetimes are scoped to each add_temporary/local.
"""
from collections import defaultdict
from copy import deepcopy


def reference(reg,constant):
    if constant.get('t')!='Object' or 'script' not in constant or constant.get('unsupported'):return None
    path=constant['script']
    qualified=constant.get('qualified')
    key=reg.global_names.get(qualified)
    if key and reg.script(key).get('outer')==path:
        inner=reg.script(key)
        if reg.scripts.get(path,{}).get('inner_classes',{}).get(inner.get('inner_name'))!=key[7:]:return None
        return key[7:]
    spec=reg.scripts.get(path)
    return path if spec and qualified==spec.get('global_name',path) else None


def resolve(reg,records):
    inner={p for p,s in reg.scripts.items() if 'outer' in s}
    if not inner:return {}
    erased={'script:','Array[script:]'}
    parents={}
    evidence=[]
    bindings=[]
    copies={}
    def root(node):
        parents.setdefault(node,node)
        while node!=parents[node]:
            parents[node]=parents[parents[node]]
            node=parents[node]
        return node
    def union(a,b):
        if a is not None and b is not None:parents[root(a)]=root(b)
    def bind(item,key,node):
        if node is not None and item.get(key) in erased:bindings.append((item,key,node))
    for row in records:
        path=row['path']
        if path not in reg.scripts:continue
        if not any(e.get('type') in erased or e.get('return_type') in erased or
                   any(isinstance(a,dict) and a.get('t') in erased for a in e.values()) or
                   any(a.get('t') in erased for a in e.get('arguments',())) for e in row['events']):continue
        copy=deepcopy(row)
        events=copy['events']
        serial=events[-1].get('serial')
        copies[path,serial]=copy
        name=events[0]['function_name']
        if name.startswith('<'):name=(name,serial)
        result=('return',path,name)
        bind(events[0],'return_type',result)
        if name=='_init' and path in inner:evidence.append((result,{path}))
        slots={};classes={};pending=[];ternaries=[];param=0
        def slot(a):
            if a.get('t') not in erased:return None
            if a.get('m')=='member':return ('member',path,a.get('name'))
            return slots.get((a.get('m'),a.get('i')))
        def script(a):
            if a.get('m') in ('self','class'):return path
            ty=a.get('t','')
            if ty.startswith('script:') and ty[7:] in reg.scripts:return ty[7:]
            return classes.get((a.get('m'),a.get('i')))
        for i,e in enumerate(events):
            op=e['op']
            if op in ('add_temporary','add_local','add_parameter'):
                key=({'add_temporary':'temp','add_local':'local','add_parameter':'arg'}[op],e['out'])
                node=('address',path,serial,i)
                if op=='add_parameter':
                    node=('parameter',path,name,param)
                    param+=1
                slots[key]=node
                classes.pop(key,None)
                bind(e,'type',node)
                continue
            if op in ('add_or_get_constant','add_local_constant'):
                classes['const',e['out']]=reference(reg,e['constant'])
                continue
            args=e.get('arguments',[])
            for a in (*e.values(),*args):
                if isinstance(a,dict) and 'm' in a:bind(a,'t',slot(a))
            target=e.get('target',{})
            source=e.get('source',{})
            base=e.get('base',{})
            dst=slot(target)
            if op in ('write_assign','write_assign_with_conversion'):
                union(dst,slot(source))
            elif op=='write_return':
                union(result,slot(e['return_value']))
            elif op=='write_get':
                if source.get('t')=='Array[script:]':union(dst,slot(source))
            elif op=='write_set':
                if target.get('t')=='Array[script:]':union(dst,slot(source))
            elif op=='write_construct_typed_array':
                bind(e,'element_type',dst)
                for arg in args:union(dst,slot(arg))
            elif op in ('write_get_named','write_set_named'):
                receiver=source if op=='write_get_named' else target
                member=e['name']
                if receiver.get('t')=='script:':
                    owners={p for p in inner if member in reg.scripts[p]['fields'] or member in reg.scripts[p]['methods']
                            or any(member in reg.attributes[t] for t in reg.lineage(reg.scripts[p]['base']))}
                    if owners:evidence.append((slot(receiver),owners))
                if op=='write_get_named' and target.get('t')=='GDScript':
                    owner=reg.scripts.get(script(source),{})
                    classes[target['m'],target['i']]=owner.get('inner_classes',{}).get(member)
            elif op.startswith('write_call'):
                method=e.get('function_name',e.get('method'))
                if isinstance(method,dict):method=method['name']
                owner=path if op.startswith('write_call_self') else script(base)
                if method=='new' and owner in inner:
                    evidence.append((dst,{owner}))
                    method='_init'
                if owner and method in reg.scripts[owner]['methods']:
                    union(dst,('return',owner,method))
                    for n,arg in enumerate(args):union(slot(arg),('parameter',owner,method,n))
                if base.get('t')=='Array[script:]':
                    if method in ('pop_back','pop_front','pop_at','front','back','get','duplicate','slice','filter','pick_random'):
                        union(dst,slot(base))
                    if method in ('append','push_back','push_front','append_array','insert') and args:
                        union(slot(base),slot(args[-1]))
            elif op=='start_for':
                loop=('loop',path,serial,i)
                pending.append(loop)
                bind(e,'iterator_type',loop);bind(e,'list_type',loop)
            elif op=='write_for_list_assignment' and pending:
                union(pending[-1],slot(e['list']))
            elif op=='write_for' and pending:union(pending.pop(),slot(e['variable']))
            elif op=='write_start_ternary':ternaries.append(dst)
            elif op in ('write_ternary_true_expr','write_ternary_false_expr') and ternaries:
                union(ternaries[-1],slot(e['expr']))
            elif op=='write_end_ternary' and ternaries:ternaries.pop()
    candidates=defaultdict(lambda:set(inner))
    for node,allowed in evidence:
        if node is not None:candidates[root(node)].intersection_update(allowed)
    for item,key,node in bindings:
        possible=candidates.get(root(node),())
        # Ambiguities remain erased and are rejected by the normal type checks.
        if len(possible)==1:item[key]=item[key].replace('script:','script:'+next(iter(possible)))
    return copies
