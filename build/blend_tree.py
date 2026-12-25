"""Validate the shared animation graph, then bind its inputs per scene instance."""
from animations import _resolve, bind, number
from registry import DANGEROUS
from source import check

ARITY={'Animation':0,'Blend2':2,'Blend3':3,'Add2':2,'Add3':3,'TimeScale':1,'OneShot':2}
PARAMS={'Blend2':'blend_amount','Blend3':'blend_amount','Add2':'add_amount',
        'Add3':'add_amount','TimeScale':'scale','OneShot':'request'}


def _graph(path,spec):
    nodes={}
    check(spec.get('dependencies')==[] and isinstance(spec.get('nodes'),list) and isinstance(spec.get('edges'),list),
          'BLEND_GRAPH',path,'graph expected')
    for row in spec['nodes']:
        check(isinstance(row,dict),'BLEND_NODE',path,'record expected')
        name,kind=row.get('name'),row.get('kind')
        check(isinstance(name,str) and name and name not in nodes and name not in DANGEROUS and
              not name.startswith('__') and not set('/:').intersection(name) and name!='output',
              'BLEND_NODE',path,str(name))
        check(isinstance(kind,str) and kind in ARITY,'BLEND_TYPE',path,name,str(kind))
        valid={'kind','name'}
        if kind=='Animation':
            valid.update(('clip','backward','advance'))
            check(isinstance(row.get('clip'),str),'BLEND_CLIP',path,name)
        elif kind!='TimeScale':
            valid.update(('sync','filters'))
            filters=row.get('filters',[])
            check(isinstance(filters,list) and all(isinstance(p,str) and p for p in filters),
                  'BLEND_FILTER',path,name)
            check(len(set(filters))==len(filters) and (kind!='Blend3' or 'filters' not in row),
                  'BLEND_FILTER',path,name)
        if kind=='OneShot':
            valid.update(('fadeIn','fadeOut','add','breakLoop','abortOnReset','restart'))
            for key in ('fadeIn','fadeOut','restart'):
                if key=='restart' and key not in row:continue
                check(number(row.get(key)) and row[key]>=0,'BLEND_FADE',path,name,key)
        check(set(row)<=valid and all(type(row[k])==bool for k in
              ('sync','backward','advance','add','breakLoop','abortOnReset') if k in row),
              'BLEND_NODE',path,name,'unknown or mistyped graph field')
        nodes[name]=row
    links={'output':[None],**{k:[None]*ARITY[v['kind']] for k,v in nodes.items()}}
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
    _graph(path,spec)


def bind_tree(tree,by_path,raw,reg):
    loc=tree['source']
    props=dict(tree['props'])
    check(props.get('callback_mode_process',1) in (0,1,2) and props.get('callback_mode_method',0) in (0,1),
          'ANIMATION_MODE',loc,'callback mode')
    ref=props.get('tree_root')
    check(isinstance(ref,dict) and ref.get('k')=='AnimationNodeBlendTree' and
          raw.get('catalog',{}).get(ref.get('path'),{}).get('kind')=='AnimationNodeBlendTree',
          'BLEND_ROOT',loc,'expected a shared AnimationNodeBlendTree')
    nodes,_,live=_graph(loc,raw['catalog'][ref['path']])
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
    for name,row in nodes.items():
        if name in live and row['kind']=='Animation':
            check(row['clip'] in clips,'BLEND_CLIP',loc,name,row['clip'])
    allowed={'parameters/'+name+'/'+PARAMS[row['kind']] for name,row in nodes.items() if row['kind'] in PARAMS}
    for prop,value in tree['props']:
        if prop!='gdmini_parameters':continue
        check(isinstance(value,dict) and isinstance(value.get('v'),dict),'BLEND_PARAMETER',loc,prop)
        for key,x in value['v'].items():
            check(key in allowed and number(x) and (not key.endswith('/request') or type(x)==int and 0<=x<=3),
                  'BLEND_PARAMETER',loc,key,str(x))


def factory(path,spec,imp,q):
    nodes,links,_=_graph(path,spec)
    rows=[dict(node,inputs=links[name]) for name,node in nodes.items()]
    return 'new '+imp('AnimationNodeBlendTree')+'('+q(path)+','+q(rows)+','+q(links['output'][0])+')'
