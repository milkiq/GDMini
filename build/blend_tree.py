"""Validate the shared animation graph, then bind its inputs per scene instance."""
from animations import _resolve, bind, number
from registry import DANGEROUS
from source import check

ROOTS=('AnimationNodeAnimation','AnimationNodeBlendTree','AnimationNodeStateMachine',
       'AnimationNodeBlendSpace1D','AnimationNodeBlendSpace2D')
EDGE='AnimationNodeStateMachineTransition'
ARITY={'Animation':0,'Root':0,'Blend2':2,'Blend3':3,'Add2':2,'Add3':3,'Sub2':2,
       'TimeScale':1,'TimeSeek':1,'OneShot':2,'Transition':None}
PARAMS={'Blend2':'blend_amount','Blend3':'blend_amount','Add2':'add_amount','Add3':'add_amount',
        'Sub2':'sub_amount','TimeScale':'scale','TimeSeek':'seek_request','OneShot':'request'}


def _name(name):
    return (isinstance(name,str) and bool(name) and name not in DANGEROUS and name not in ('.','..')
            and not name.startswith('__') and not set('/:').intersection(name))


def _vector(v):
    return isinstance(v,list) and len(v)==2 and all(map(number,v))


def _enum(v,max_value):
    return type(v)==int and 0<=v<=max_value


def _timeline(row,path):
    if 'timeline' not in row:return
    t=row['timeline']
    check(isinstance(t,list) and len(t)==5 and type(t[0])==bool and number(t[1]) and
          (not t[0] or t[1]>0) and number(t[2]) and type(t[3])==bool and _enum(t[4],2),
          'BLEND_TIMELINE',path,'expected a finite timeline with a positive active length')


def _graph(path,spec):
    nodes={}
    check(isinstance(spec.get('nodes'),list) and isinstance(spec.get('edges'),list),
          'BLEND_GRAPH',path,'graph expected')
    check(_vector(spec.get('graphOffset',[0,0])),'BLEND_GRAPH',path,'graph offset')
    check(_vector(spec.get('outputPosition',[300,150])),'BLEND_GRAPH',path,'output position')
    for row in spec['nodes']:
        check(isinstance(row,dict),'BLEND_NODE',path,'record expected')
        name,kind=row.get('name'),row.get('kind')
        check(_name(name) and name not in nodes and name!='output',
              'BLEND_NODE',path,str(name))
        check(isinstance(kind,str) and kind in ARITY,'BLEND_TYPE',path,name,str(kind))
        valid={'kind','name','position'}
        check(_vector(row.get('position',[0,0])),'BLEND_NODE',path,name,'position')
        if kind=='Animation':
            valid.update(('clip','backward','advance','ref','timeline'))
            _timeline(row,path)
            check(isinstance(row.get('clip'),str),'BLEND_CLIP',path,name)
        elif kind=='Root':
            valid.add('ref')
            check(isinstance(row.get('ref'),str),'BLEND_ROOT',path,name)
        elif kind=='TimeSeek':valid.add('explicit')
        elif kind=='Transition':
            valid.update(('ports','allowSelf','sync','xfade','curve'))
            parts=row.get('ports')
            check(number(row.get('xfade')) and row['xfade']>=0,'BLEND_FADE',path,name)
            check(isinstance(parts,list) and parts and all(isinstance(p,list) and len(p)==4 and
                  isinstance(p[0],str) and p[0] and all(type(b)==bool for b in p[1:]) for p in parts)
                  and len({p[0] for p in parts})==len(parts),'BLEND_PORT',path,name)
        elif kind!='TimeScale':
            valid.update(('sync','filters'))
            filters=row.get('filters',[])
            check(isinstance(filters,list) and all(isinstance(p,str) and p for p in filters),
                  'BLEND_FILTER',path,name)
            check(len(set(filters))==len(filters) and (kind!='Blend3' or 'filters' not in row),
                  'BLEND_FILTER',path,name)
        if kind=='OneShot':
            valid.update(('fadeIn','fadeOut','add','breakLoop','abortOnReset','restart','restartDelay',
                          'restartRandom','fadeInCurve','fadeOutCurve'))
            for key in ('fadeIn','fadeOut','restart','restartDelay','restartRandom'):
                if key.startswith('restart') and key not in row:continue
                check(number(row.get(key)) and row[key]>=0,'BLEND_FADE',path,name,key)
        check(set(row)<=valid and all(type(row[k])==bool for k in
              ('sync','backward','advance','add','breakLoop','abortOnReset','explicit','allowSelf') if k in row),
              'BLEND_NODE',path,name,'unknown or mistyped graph field')
        nodes[name]=row
    links={'output':[None],**{k:[None]*(ARITY[v['kind']] if v['kind']!='Transition' else len(v['ports'])) for k,v in nodes.items()}}
    routed=set()
    for edge in spec['edges']:
        check(isinstance(edge,list) and len(edge)==3,'BLEND_EDGE',path,str(edge))
        parent,i,source=edge
        check(isinstance(parent,str) and parent in links and type(i)==int and 0<=i<len(links[parent]) and
              links[parent][i] is None and isinstance(source,str) and source in nodes and source not in routed,
              'BLEND_EDGE',path,str(edge))
        links[parent][i]=source
        routed.add(source)
    # Each output has a single consumer in AnimationNodeBlendTree. Check all
    # components for cycles but permit incomplete editor drafts outside output.
    seen=set()
    live=set()
    def visit(key,connected,pending):
        check(key not in pending,'BLEND_CYCLE',path,key)
        if key in seen:return
        pending.add(key)
        if connected:live.add(key)
        for i,target in enumerate(links[key]):
            if target is None:
                check(not connected,'BLEND_INPUT',path,key,str(i))
            else:visit(target,connected,pending)
        pending.remove(key)
        seen.add(key)
    visit('output',True,set())
    for key in nodes:visit(key,False,set())
    return nodes,links,live


def validate(path,spec,raw,reg):
    reg.feature('animation_tree',path)
    kind=spec['kind']
    deps=set()
    def ref(target,kinds):
        check(isinstance(target,str) and raw['catalog'].get(target,{}).get('kind') in kinds,
              'BLEND_ROOT',path,str(target))
        deps.add(target)
    if kind=='AnimationNodeBlendTree':
        nodes,_,_=_graph(path,spec)
        for row in nodes.values():
            if row['kind']=='Root':
                ref(row['ref'],ROOTS)
                continue
            if row['kind']=='Animation' and 'ref' in row:
                ref(row['ref'],('AnimationNodeAnimation',))
                check(row['clip']==raw['catalog'][row['ref']]['clip'],'BLEND_CLIP',path,row['name'],row['clip'])
            for key in ('curve','fadeInCurve','fadeOutCurve'):
                if key in row:ref(row[key],('Curve',))
            reg.use('AnimationNode'+row['kind'],path)
    elif kind=='AnimationNodeAnimation':
        _timeline(spec,path)
        check(isinstance(spec.get('clip'),str) and all(type(spec.get(k,False))==bool for k in ('backward','advance')),
              'BLEND_CLIP',path,'animation leaf')
    elif kind==EDGE:
        if 'curve' in spec:ref(spec['curve'],('Curve',))
        opt=spec.get('options')
        check(isinstance(opt,dict) and set(opt)=={'advance_mode','advance_condition','switch_mode','priority',
              'reset','xfade_time','break_loop_at_end'} and _enum(opt['advance_mode'],2) and _enum(opt['switch_mode'],2)
              and type(opt['priority'])==int and opt['priority']>=0 and type(opt['reset'])==bool
              and type(opt['break_loop_at_end'])==bool and number(opt['xfade_time']) and opt['xfade_time']>=0
              and (opt['advance_condition']=='' or _name(opt['advance_condition'])),'BLEND_TRANSITION',path,str(opt))
    elif kind=='AnimationNodeStateMachine':
        check(_vector(spec.get('graphOffset',[0,0])),'BLEND_GRAPH',path,'graph offset')
        check(isinstance(spec.get('states'),list) and isinstance(spec.get('transitions'),list) and
              all(type(spec.get(k))==bool for k in ('nested','allowSelf','resetEnds')),'BLEND_MACHINE',path,'state machine')
        names=set()
        for row in spec['states']:
            check(isinstance(row,list) and len(row)==3 and _name(row[0]) and row[0] not in names and _vector(row[2]),
                  'BLEND_STATE',path,str(row))
            name,target,_=row
            names.add(name)
            if name in ('Start','End'):check(target is None,'BLEND_STATE',path,name)
            else:ref(target,ROOTS)
        check({'Start','End'}<=names,'BLEND_STATE',path,'Start/End')
        pairs=set()
        for edge in spec['transitions']:
            check(isinstance(edge,list) and len(edge)==3 and all(isinstance(v,str) and v in names for v in edge[:2])
                  and edge[0]!=edge[1] and edge[0]!='End' and edge[1]!='Start' and tuple(edge[:2]) not in pairs,
                  'BLEND_TRANSITION',path,str(edge))
            pairs.add(tuple(edge[:2]))
            ref(edge[2],(EDGE,))
    else:
        planar=kind=='AnimationNodeBlendSpace2D'
        if 'bounds' in spec:
            bounds=spec['bounds']
            check(isinstance(bounds,list) and len(bounds)==(5 if planar else 4) and
                  all((_vector(x) if planar else number(x)) for x in bounds[:3]) and
                  all(isinstance(x,str) for x in bounds[3:]) and
                  (all(a<b for a,b in zip(*bounds[:2])) if planar else bounds[0]<bounds[1]),
                  'BLEND_SPACE',path,'invalid bounds, snap or labels')
        points=spec.get('points')
        check(isinstance(points,list) and 0<len(points)<=64 and _enum(spec.get('mode'),2) and
              _enum(spec.get('syncMode'),3) and number(spec.get('cycle')) and spec['cycle']>=0,
              'BLEND_SPACE',path,'points or mode')
        names=set()
        for row in points:
            check(isinstance(row,list) and len(row)==3 and _name(row[0]) and row[0] not in names and
                  (_vector(row[2]) if planar else number(row[2])),'BLEND_POINT',path,str(row))
            names.add(row[0])
            ref(row[1],ROOTS if spec['syncMode']<2 else ('AnimationNodeAnimation',))
        if planar:
            tris=spec.get('triangles')
            check(type(spec.get('auto'))==bool and isinstance(tris,list) and (tris or spec['mode']!=0),
                  'BLEND_TRIANGLE',path,'interpolated spaces require triangles')
            seen=set()
            for t in tris:
                check(isinstance(t,list) and len(t)==3 and all(_enum(i,len(points)-1) for i in t) and
                      len(set(t))==3 and tuple(sorted(t)) not in seen,'BLEND_TRIANGLE',path,str(t))
                seen.add(tuple(sorted(t)))
    check(spec.get('dependencies')==sorted(deps),'BLEND_GRAPH',path,'dependency list')


def parameters(path,catalog,clips=None):
    """Walk each instance path. A shared resource may contribute several independent bindings."""
    allowed={}
    def visit(ref,prefix,live):
        spec=catalog[ref]
        kind=spec['kind']
        def clip(row,where):
            if clips is not None and live:check(row['clip'] in clips,'BLEND_CLIP',path,where,row['clip'])
        if kind=='AnimationNodeAnimation':
            clip(spec,prefix)
        elif kind=='AnimationNodeStateMachine':
            for _,_,edge in spec['transitions']:
                condition=catalog[edge]['options']['advance_condition']
                if condition:allowed[prefix+'conditions/'+condition]='bool'
            for name,child,_ in spec['states']:
                if child:visit(child,prefix+name+'/',live)
        elif kind=='AnimationNodeBlendTree':
            nodes,_,reachable=_graph(ref,spec)
            for name,row in nodes.items():
                key=prefix+name+'/'
                typ=row['kind']
                if typ=='Animation' and name in reachable:clip(row,key)
                if typ=='Root':visit(row['ref'],key,live and name in reachable)
                if typ in PARAMS:allowed[key+PARAMS[typ]]='request' if typ=='OneShot' else 'float'
                if typ=='Transition':
                    allowed[key+'transition_request']=[p[0] for p in row['ports']]
                    allowed[key+'current_index']=len(row['ports'])
        else:
            allowed[prefix+'blend_position']='Vector2' if kind=='AnimationNodeBlendSpace2D' else 'float'
            for name,child,_ in spec['points']:visit(child,prefix+name+'/',live)
    visit(path,'parameters/',True)
    return allowed


def _valid(ty,x):
    if ty=='bool':return type(x)==bool
    if ty=='float':return number(x)
    if ty=='Vector2':return _vector(x)
    if ty=='request':return _enum(x,3)
    if type(ty)==int:return _enum(x,ty-1)
    return isinstance(ty,list) and (x=='' or x in ty)


def bind_tree(tree,by_path,raw,reg):
    loc=tree['source']
    props=dict(tree['props'])
    check(props.get('callback_mode_process',1) in (0,1,2) and props.get('callback_mode_method',0) in (0,1),
          'ANIMATION_MODE',loc,'callback mode')
    ref=props.get('tree_root')
    check('tree_root' not in props or isinstance(ref,dict) and ref.get('k') in ROOTS and
          isinstance(ref.get('path'),str) and raw.get('catalog',{}).get(ref['path'],{}).get('kind')==ref['k'],
          'BLEND_ROOT',loc,'expected a shared AnimationRootNode')
    path=props.get('anim_player','')
    if path:
        check(isinstance(path,str) and 'gdmini_animations' not in props,'BLEND_PLAYER',loc,str(path))
        player=_resolve(by_path,tree,path,reg,loc)
        check(player and player['type']=='AnimationPlayer','BLEND_PLAYER',loc,path)
    else:
        player=tree
        bind(tree,by_path,raw,reg)
    clips={p+'/'+k if p else k:r for prop,value in player['props'] if prop=='gdmini_animations'
           for p,s in value['v'] for k,r in raw['catalog'][s]['clips']}
    allowed=parameters(ref['path'],raw['catalog'],clips) if ref else {}
    for prop,value in tree['props']:
        if prop!='gdmini_parameters':continue
        check(isinstance(value,dict) and isinstance(value.get('v'),dict),'BLEND_PARAMETER',loc,prop)
        for key,x in value['v'].items():
            check(_valid(allowed.get(key),x),
                  'BLEND_PARAMETER',loc,key,str(x))


def factory(path,spec,imp,q):
    kind=spec['kind']
    def load(ref):return 'resources.load('+q(ref)+')' if ref else 'null'
    def create(*args):return 'new '+imp(kind)+'('+','.join((q(path),*args))+')'
    if kind=='AnimationNodeAnimation':
        return create(q(spec['clip']),q(int(spec.get('backward',False))),q(spec.get('advance',False)),q(spec.get('timeline')))
    if kind==EDGE:return create(q(spec['options']),load(spec.get('curve')))
    if kind=='AnimationNodeStateMachine':
        states=','.join('['+q(n)+','+load(r)+','+q(p)+']' for n,r,p in spec['states'])
        edges=','.join('['+q(a)+','+q(b)+','+load(r)+']' for a,b,r in spec['transitions'])
        return create('['+states+']','['+edges+']',q(int(spec['nested'])),q(spec['allowSelf']),q(spec['resetEnds']),q(spec.get('graphOffset',[0,0])))
    if kind=='AnimationNodeBlendTree':
        nodes,links,_=_graph(path,spec)
        rows=[]
        for name,row in nodes.items():
            typ=row['kind']
            if 'ref' in row:node=load(row['ref'])
            else:
                if typ=='Animation':args=['',row['clip'],int(row.get('backward',False)),row.get('advance',False),row.get('timeline')]
                elif typ=='Transition':args=[row[k] for k in ('ports','xfade','allowSelf')]+[row.get('sync',False)]
                elif typ=='TimeSeek':args=['',row.get('explicit',True)]
                elif typ=='TimeScale':args=[]
                else:
                    settings={k:v for k,v in row.items() if k not in ('kind','name','position')}
                    args=['',settings] if settings else []
                if typ=='OneShot':
                    for field in ('fadeInCurve','fadeOutCurve'):settings.pop(field,None)
                    values=[q(''),q(settings),'random',load(row.get('fadeInCurve')),load(row.get('fadeOutCurve'))]
                else:
                    values=list(map(q,args))
                    if typ=='Transition':values.append(load(row.get('curve')))
                node='new '+imp('AnimationNode'+typ)+'('+','.join(values)+')'
            pos=','+q(row['position']) if 'position' in row else ''
            rows.append('['+q(name)+','+node+','+q(links[name])+pos+']')
        return create('['+','.join(rows)+']',q(links['output'][0]),q(spec.get('outputPosition',[300,150])),q(spec.get('graphOffset',[0,0])))
    def position(pos):
        return 'new '+imp('Vector2')+'('+','.join(map(q,pos))+')' if isinstance(pos,list) else q(pos)
    points=','.join('['+q(n)+','+load(r)+','+position(p)+']' for n,r,p in spec['points'])
    extra=[q(spec['triangles']),q(spec['auto'])] if 'triangles' in spec else []
    if 'bounds' in spec:extra.append(q(spec['bounds']))
    return create('['+points+']',q(spec['mode']),q(spec['syncMode']),q(spec['cycle']),*extra)
