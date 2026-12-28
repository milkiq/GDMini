"""Check engine call phases on the complete linked program, across scene boundaries."""
from collections import defaultdict,deque
from source import Unsupported


def calls(body):
    for statement in body:
        op=statement['op']
        if op=='if':
            yield from calls(statement['yes'])
            yield from calls(statement['no'])
        elif op in ('for','while','default'):
            yield from calls(statement.get('test',()))
            yield from calls(statement['body'])
        expr=statement.get('expr',{})
        if expr.get('kind')=='call':
            yield statement['line'],expr


def verify_phases(scripts,scenes,reg,errors):
    constraints={key:set(allowed) for name in reg.needed
                 for key,allowed in reg.features[name].get('callPhases',{}).items()}
    if not constraints:return
    methods={(path,f['name']):f for path,script in scripts.items() for f in script['functions']}
    # Native callbacks begin a domain. An ordinary method has no domain by
    # itself. It inherits the union of every reachable call site, including
    # callers on other nodes, autoloads, wrappers and separately loaded scenes.
    roots={'@implicit_new','@implicit_ready','@static_initializer','_init','_ready','_enter_tree',
           '_exit_tree','_physics_process','_process','_input','_gui_input','_shortcut_input','_unhandled_key_input','_unhandled_input',
           '_input_event','_draw','_mouse_enter','_mouse_exit','_mouse_shape_enter','_mouse_shape_exit'}
    children=defaultdict(set)
    chains={}
    for path in scripts:
        chains[path]=list(reg.parents(path))
        for parent in chains[path]:children[parent].add(path)

    def resolve(path,name):
        for owner in chains.get(path,()):
            if (owner,name) in methods:return (owner,name)
        return None

    def virtual(path,name):
        # A typed reference can point at a subclass. Never approve a method
        # based only on its base implementation.
        return {key for p in children[path] if (key:=resolve(p,name)) is not None}

    domains=defaultdict(set)
    edges=defaultdict(set)
    sites=[]
    for key,f in methods.items():
        path,name=key
        if name in roots:domains[key].add('physics' if name=='_physics_process' else name)
        if f.get('coroutine'):domains[key].add('continuation')
        for line,expr in calls(f['body']):
            link=expr['link']
            member=expr.get('name')
            method=link.split('@',1)[0]
            if method in constraints:sites.append((key,line,method))
            if link.startswith('self.'):
                edges[key].update(virtual(path,member))
            elif link.startswith('super.'):
                if len(chains[path])>1 and (target:=resolve(chains[path][1],member)):
                    edges[key].add(target)
            elif link.startswith('script:'):
                owner=link[7:].rsplit('.',1)[0]
                if expr.get('base',{}).get('kind')=='script_class':
                    if target:=resolve(owner,member):edges[key].add(target)
                else:edges[key].update(virtual(owner,member))
            elif link.startswith('script-dispatch.'):
                for owner in expr['base']['targets']:
                    edges[key].update(virtual(owner,member))
            if expr.get('called_target'):
                edges[key].update(virtual(path,expr['called_target']))
            for label,phase in (('deferred_target','deferred'),('signal_target','signal')):
                if expr.get(label):
                    for target in virtual(path,expr[label]):domains[target].add(phase)

    for scene in scenes.values():
        by_path={n['path']:n.get('script') for n in scene['nodes']}
        for c in scene['connections']:
            if target:=resolve(by_path.get(c['to']),c['method']):
                domains[target].add('signal')
    pending=deque(domains)
    while pending:
        key=pending.popleft()
        for target in edges[key]:
            delta=domains[key]-domains[target]
            if delta:
                domains[target].update(delta)
                pending.append(target)
    for key,line,method in sites:
        phases=domains[key]
        if not phases or not phases.issubset(constraints[method]):
            errors.append(Unsupported('PHASE',f'{key[0]}:{line}',method,'call phases '+str(sorted(phases))).issue)
