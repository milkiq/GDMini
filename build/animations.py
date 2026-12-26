"""Bind tracks against each instance's actual scene; do not infer types from node names."""
from math import isfinite
from source import check
from registry import symbol

FIELDS={'Vector2':'xy','Color':'rgba'}
NUMBERS=('int','float')
SAMPLES=('AudioStreamWAV','AudioStreamOggVorbis','AudioStreamMP3')
REFERENCES=('Texture2D','AtlasTexture','AudioStreamInteractive',*SAMPLES)
TEXT=('String','StringName')
def number(v):return type(v) in (int,float) and isfinite(v)

def _key(v,path,raw,deps):
    if isinstance(v,dict):
        k=v.get('k')
        if k in FIELDS:
            check(isinstance(v.get('v'),list) and len(v['v'])==len(FIELDS[k]) and all(map(number,v['v'])),
                  'ANIMATION_TYPE',path,str(k))
        else:
            target=v.get('path')
            check(k in REFERENCES and isinstance(target,str) and
                  (target in raw['textures'] if k=='Texture2D' else raw['catalog'].get(target,{}).get('kind')==k),
                  'ANIMATION_RESOURCE',path,str(target))
            deps.add(target)
        return k
    if v is None:return 'Nil'
    if isinstance(v,bool):return 'bool'
    if isinstance(v,str):return 'String'
    check(number(v),'ANIMATION_TYPE',path,str(v))
    return 'int' if type(v)==int else 'float'

def validate(path,spec,raw,reg):
    if spec['kind']=='AnimationLibrary':
        names=set()
        for name,dep in spec['clips']:
            check(name and name not in names and '/' not in name and
                  raw['catalog'].get(dep,{}).get('kind')=='Animation','ANIMATION_LIBRARY',path,name)
            names.add(name)
        check(spec['dependencies']==sorted({p for _,p in spec['clips']}),'ANIMATION_LIBRARY',path,'dependency list')
        return
    check(number(spec['length']) and spec['length']>0 and spec['loop'] in (0,1,2),
          'ANIMATION_LENGTH',path,'loop and duration')
    used=set();deps=set()
    for track in spec['tracks']:
        name=track['path'];times=track['times']
        mode=track.get('kind','value')
        check(mode in ('value','bezier','method','animation','audio') and isinstance(name,str) and name and
              track['update'] in (0,1) and track['interpolation'] in (0,1),
              'ANIMATION_MODE',path,name)
        if mode in ('value','bezier'):
            check(name not in used,'ANIMATION_MODE',path,name)
            used.add(name)
        check(0<len(times)==len(track['kinds'])==len(track['values'])==len(track['transitions'])
              and all(number(t) and (mode=='bezier' or t<=spec['length']+1e-6) for t in times)
              and all(t<u for t,u in zip(times,times[1:]))
              and all(number(x) for x in track['transitions']),'ANIMATION_KEYS',path,name)
        if mode!='value' or set(track['kinds']).intersection((*TEXT,*REFERENCES,'Nil')):
            reg.feature('timeline_events',path)
        if mode=='value' and spec['loop']==2 and track['wrap'] and not track['update'] and len(times)>1:
            check(times[0]==0 and abs(times[-1]-spec['length'])<1e-6,'ANIMATION_WRAP',path,name)
        kinds=set(track['kinds'])
        for ty,v in zip(track['kinds'],track['values']):
            value_type=_key(v,path,raw,deps)
            check(ty==value_type or ty=='float' and value_type=='int' or ty=='StringName' and value_type=='String',
                  'ANIMATION_TYPE',path,name)
        def rows(key,width,positive=False):
            data=track.get(key,[])
            check(len(data)==len(times) and all(isinstance(row,list) and len(row)==width and
                  all(number(x) and (not positive or x>=0) for x in row) for row in data),'ANIMATION_KEYS',path,name)
        if mode=='value':
            check(len(kinds)==1 or kinds.issubset(NUMBERS) or kinds.issubset(TEXT) or
                  kinds.issubset((*REFERENCES,'Nil')),'ANIMATION_TYPE',path,name)
            if kinds.intersection((*TEXT,*REFERENCES,'Nil')):
                check(track['update']==1 or track['interpolation']==0 or len(times)==1,'ANIMATION_TYPE',path,name)
        elif mode=='bezier':
            check(kinds=={'float'},'ANIMATION_TYPE',path,name)
            rows('handles',4)
            check(all(a<=0<=c for a,_,c,_ in track['handles']),'ANIMATION_KEYS',path,name)
        elif mode=='audio':
            check(kinds.issubset(SAMPLES),'ANIMATION_TYPE',path,name)
            rows('offsets',2,True)
            for stream,(start,end) in zip(track['values'],track['offsets']):
                check(start+end<raw['catalog'][stream['path']]['duration'],'ANIMATION_AUDIO',path,name)
        elif mode=='method':
            check(kinds=={'String'} and len(track.get('args',[]))==len(times),'ANIMATION_METHOD',path,name)
            for method,args in zip(track['values'],track['args']):
                symbol(method,path)
                check(isinstance(args,list),'ANIMATION_METHOD',path,method)
                for arg in args:_key(arg,path,raw,deps)
        elif mode=='animation':
            check(kinds=={'String'} and all(track['values']),'ANIMATION_NAME',path,name)
    check(spec['dependencies']==sorted(deps),'ANIMATION_RESOURCE',path,'dependency list')


def property_type(reg,owner,key,where,node=None):
    parts=key.split(':')
    check(parts[0] and all(parts),'ANIMATION_PATH',where,key)
    if key.startswith('parameters/'):
        lineage=set(reg.lineage(owner))
        if key=='parameters/switch_to_clip' and lineage.intersection(('AudioStreamPlayer','AudioStreamPlayer2D')):
            reg.feature('interactive_music',where)
            return 'StringName'
        field=key.split('/')
        check('AnimationTree' in lineage and len(field)>=3 and all(field) and
              field[-1] in ('add_amount','blend_amount','blend_position','scale') and
              all(p not in ('..','.','constructor','prototype') and not p.startswith('__') for p in field),
              'ANIMATION_PROPERTY',where,key)
        return 'float'
    ty=owner
    for i,part in enumerate(parts):
        if part.startswith('shader_parameter/'):
            check(i==len(parts)-1,'ANIMATION_PATH',where,key)
            param=part[17:]
            symbol(param,where)
            check(ty in ('Material','ShaderMaterial','CanvasItemMaterial,ShaderMaterial','Variant') or
                  'Material' in reg.lineage(ty),'ANIMATION_PROPERTY',where,key,ty)
            reg.feature('shaders',where)
            return 'float'
        if ty in FIELDS:
            check(i==len(parts)-1,'ANIMATION_PATH',where,key)
            check(part in tuple(FIELDS[ty]),'ANIMATION_COMPONENT',where,key)
            return 'float'
        prop=symbol(part,where)
        ty=reg.prop(ty,prop,where,i==len(parts)-1)
        if node and i==0 and len(parts)>1:
            value=dict(node['props']).get(prop)
            if isinstance(value,dict) and value.get('k') in reg.classes and set(ty.split(',')).intersection(reg.lineage(value['k'])):
                ty=value['k']
    check(ty in (*NUMBERS,'bool',*FIELDS,*TEXT,'Texture2D','AudioStream',*REFERENCES),'ANIMATION_PROPERTY',where,key,ty)
    return ty


def _resolve(by_path,at,path,reg,where):
    from link import resolve_node
    check(path and not path.startswith('/') and ':' not in path and all(path.split('/')),'ANIMATION_PATH',where,path)
    if any(p.startswith('%') for p in path.split('/')):reg.feature('node_groups',where)
    return resolve_node(by_path,at,path)


def _bind_method(node,owner,method,args,reg,loc):
    if node.get('script') and method in reg.signatures(node['script']):
        check(reg.accepts(node['script'],method,len(args)),'ANIMATION_METHOD',loc,method,'script arity')
        return
    base=next((t for t in reg.lineage(owner) if (t,method) in reg.methods),None)
    check(base,'ANIMATION_METHOD',loc,method,'unresolved track method')
    signature=reg.methods[base,method]
    reg.method({'class':base,'name':method,'signature':signature.get('hash'),
                'argc':len(signature.get('arguments',[]))},len(args),loc)

def _compatible(expected,ty,reg):
    if expected==ty or expected=='float' and ty=='int' or expected in TEXT and ty in TEXT:return True
    return ty=='Nil' and expected in ('AudioStream',*REFERENCES) or ty in REFERENCES and expected in reg.lineage(ty)

def bind(player,by_path,raw,reg):
    loc=player['source'];props=dict(player['props'])
    check(props.get('callback_mode_process',1) in (0,1,2),'ANIMATION_MODE',loc,'callback mode')
    check(props.get('callback_mode_method',0) in (0,1),'ANIMATION_MODE',loc,'callback method mode')
    names=set()
    libraries=set()
    for k,v in player['props']:
        if k!='gdmini_animations':continue
        for prefix,path in v['v']:
            check(prefix not in libraries and '/' not in prefix and raw['catalog'].get(path,{}).get('kind')=='AnimationLibrary',
                  'ANIMATION_LIBRARY',loc,prefix)
            libraries.add(prefix)
            for key,clip in raw['catalog'][path]['clips']:
                names.add(prefix+'/'+key if prefix else key)
                for track in raw['catalog'][clip]['tracks']:
                    address=track['path']
                    node_name,_,channel=address.partition(':')
                    root=_resolve(by_path,player,props.get('root_node','..'),reg,loc)
                    node=_resolve(by_path,root,node_name,reg,loc)
                    check(node,'ANIMATION_TARGET',loc,address)
                    owner='script:'+node['script'] if node.get('script') else node['type']
                    mode=track.get('kind','value')
                    if mode in ('value','bezier'):
                        expected=property_type(reg,owner,channel,loc,node)
                        check(all(_compatible(expected,t,reg) for t in track['kinds']),'ANIMATION_TYPE',loc,address,expected)
                    else:
                        check(':' not in address,'ANIMATION_PATH',loc,address)
                        if mode=='method':
                            for name,args in zip(track['values'],track['args']):
                                _bind_method(node,owner,name,args,reg,loc)
                        elif mode=='audio':
                            check(node['type'] in ('AudioStreamPlayer','AudioStreamPlayer2D'),'ANIMATION_TARGET',loc,address)
                        elif mode=='animation':
                            check(node['type']=='AnimationPlayer' and node is not player,'ANIMATION_TARGET',loc,address)
                            available={p+'/'+n if p else n for k,v in node['props'] if k=='gdmini_animations'
                                       for p,r in v['v'] for n,_ in raw['catalog'][r]['clips']}
                            check(all(n=='[stop]' or n in available for n in track['values']),'ANIMATION_NAME',loc,address)
    for field in ('autoplay','assigned_animation','current_animation'):
        name=props.get(field,'')
        check(not name or name in names,'ANIMATION_NAME',loc,name)


def factory(path,spec,imp,q):
    if spec['kind']=='AnimationLibrary':
        refs=','.join('['+q(name)+',resources.load('+q(key)+')]' for name,key in spec['clips'])
        return 'new '+imp('AnimationLibrary')+'('+q(path)+',['+refs+'])'
    tracks=[]
    def item(v):
        if isinstance(v,dict):
            if 'path' in v:return 'resources.load('+q(v['path'])+')'
            return 'new '+imp(v['k'])+'('+','.join(map(q,v['v']))+')'
        return q(v)
    for track in spec['tracks']:
        metadata={k:v for k,v in track.items() if k not in ('kinds','values','wrap','args')}
        if track.get('kind','value')=='value' and not track['update']:
            times=track['times']
            if spec['loop']==1 and track['wrap'] and (times[0]>0 or times[-1]<spec['length']-1e-6):
                metadata['period']=spec['length']
        if track.get('kind','value')=='value' and set(track['kinds'])=={'int'}:metadata['round']=True
        extra=''
        if 'args' in track:
            extra=',"args":['+','.join('['+','.join(map(item,args))+']' for args in track['args'])+']'
        tracks.append(q(metadata)[:-1]+extra+',"values":['+','.join(map(item,track['values']))+']}')
    return ('new '+imp('Animation')+'('+q(path)+','+q(spec['length'])+','+q(spec['loop'])+
            ',['+','.join(tracks)+'])')
