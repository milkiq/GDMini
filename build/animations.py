"""Bind tracks against each instance's actual scene; do not infer types from node names."""
from math import isfinite
from source import check
from registry import symbol
from sprites import TEXTURE_TYPES

FIELDS={'Vector2':'xy','Color':'rgba'}
NUMBERS=('int','float')
SAMPLES=('AudioStreamWAV','AudioStreamOggVorbis','AudioStreamMP3')
REFERENCES=(*TEXTURE_TYPES,'AudioStreamInteractive',*SAMPLES)
TEXT=('String','StringName')
def number(v):return type(v) in (int,float) and isfinite(v)
def valid_name(v):return isinstance(v,str) and not any(c in v for c in '/:,[')

def check_call(reg,owner,method,args,loc):
    """Validate known track modes and select dependencies for runtime tracks."""
    if owner=='AnimationPlayer' and method in ('play','play_backwards') and len(args)>1:
        blend=args[1]
        if blend['kind']!='literal' or not number(blend['value']) or blend['value']>0:
            reg.feature('timeline_events',loc)
    if owner!='Animation':return
    options={'add_track':(0,(0,5,6,7,8)),'track_set_interpolation_type':(1,range(7)),
             'value_track_set_update_mode':(1,range(3)),'set_loop_mode':(0,range(3))}
    if method in options:
        idx,valid=options[method]
        if args[idx]['kind']=='literal':
            check(args[idx]['value'] in valid,'ANIMATION_MODE',loc,method,str(args[idx]['value']))
    if method=='track_set_path':
        path=args[1]
        if path['kind']=='literal':
            check(isinstance(path['value'],str),'ANIMATION_PATH',loc,method,'expected NodePath')
            node,*parts=path['value'].split(':')
            for prop in parts:
                if prop.startswith(('parameters/','shader_parameter/')):continue
                symbol(prop,loc)
            if '%' in node:reg.feature('node_groups',loc)
            if any(p in ('modulate','self_modulate') for p in parts):reg.feature('tint',loc)
        else:
            reg.feature('node_groups',loc)
            reg.feature('tint',loc)
    if method in ('track_insert_key','track_set_key_value') and args[2]['type']=='int':
        # Preserve the Variant numeric tag even for e.g. 2 versus 2.0.
        if method=='track_insert_key' and len(args)==3:args.append(dict(kind='literal',type='float',value=1))
        args.append(dict(kind='literal',type='bool',value=True))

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
            check(name and valid_name(name) and name not in names and
                  raw['catalog'].get(dep,{}).get('kind')=='Animation','ANIMATION_LIBRARY',path,name)
            names.add(name)
        check(spec['dependencies']==sorted({p for _,p in spec['clips']}),'ANIMATION_LIBRARY',path,'dependency list')
        return
    check(number(spec['length']) and spec['length']>0 and spec['loop'] in (0,1,2) and number(spec.get('step',1/30)),
          'ANIMATION_LENGTH',path,'loop and duration')
    markers=spec.get('markers',[])
    check(isinstance(markers,list),'ANIMATION_MARKER',path,'expected marker list')
    previous=None
    for row in markers:
        check(isinstance(row,list) and len(row)==3 and isinstance(row[0],str) and number(row[1]) and
              (previous is None or previous<row[1]) and isinstance(row[2],list) and len(row[2])==4 and
              all(map(number,row[2])),'ANIMATION_MARKER',path,str(row))
        previous=row[1]
    if markers:reg.feature('timeline_events',path)
    used=set();deps=set()
    for track in spec['tracks']:
        name=track['path'];times=track['times']
        mode=track.get('kind','value')
        check(mode in ('value','bezier','method','animation','audio') and isinstance(name,str) and
              (name or not times or not track.get('enabled',True)) and
              type(track['update']) is int and track['update'] in (0,1,2) and
              type(track['interpolation']) is int and track['interpolation'] in range(7) and
              all(type(track.get(k,True)) is bool for k in ('enabled','imported','wrap')),
              'ANIMATION_MODE',path,name)
        if mode in ('value','bezier') and times and track.get('enabled',True):
            check(name not in used,'ANIMATION_MODE',path,name)
            used.add(name)
        check(len(times)==len(track['kinds'])==len(track['values'])==len(track['transitions'])
              and all(map(number,times))
              and all(t<u for t,u in zip(times,times[1:]))
              and all(number(x) for x in track['transitions']),'ANIMATION_KEYS',path,name)
        if mode!='value' or track['interpolation']>1 or track['update']==2 or set(track['kinds']).intersection((*TEXT,*REFERENCES,'Nil')):
            reg.feature('timeline_events',path)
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
            if track['interpolation'] in (3,4,6):
                check(kinds.issubset(NUMBERS),'ANIMATION_MODE',path,name,'angles require scalar keys')
            check(len(kinds)==1 or kinds.issubset(NUMBERS) or kinds.issubset(TEXT) or
                  kinds.issubset((*REFERENCES,'Nil')),'ANIMATION_TYPE',path,name)
            if kinds.intersection((*TEXT,*REFERENCES,'Nil')):
                check(track['update']==1 or track['interpolation']==0 or len(times)==1,'ANIMATION_TYPE',path,name)
        elif mode=='bezier':
            check(kinds.issubset({'float'}),'ANIMATION_TYPE',path,name)
            rows('handles',4)
            check(all(a<=0<=c for a,_,c,_ in track['handles']),'ANIMATION_KEYS',path,name)
        elif mode=='audio':
            check(kinds.issubset(SAMPLES),'ANIMATION_TYPE',path,name)
            rows('offsets',2,True)
            for stream,(start,end) in zip(track['values'],track['offsets']):
                check(start+end<raw['catalog'][stream['path']]['duration'],'ANIMATION_AUDIO',path,name)
        elif mode=='method':
            check(kinds.issubset({'String'}) and len(track.get('args',[]))==len(times),'ANIMATION_METHOD',path,name)
            for method,args in zip(track['values'],track['args']):
                symbol(method,path)
                check(isinstance(args,list),'ANIMATION_METHOD',path,method)
                for arg in args:_key(arg,path,raw,deps)
        elif mode=='animation':
            check(kinds.issubset({'String'}) and all(track['values']),'ANIMATION_NAME',path,name)
    check(spec['dependencies']==sorted(deps),'ANIMATION_RESOURCE',path,'dependency list')


def property_type(reg,owner,key,where,node=None,catalog=None):
    parts=key.split(':')
    check(parts[0] and all(parts),'ANIMATION_PATH',where,key)
    if key.startswith('parameters/'):
        lineage=set(reg.lineage(owner))
        if key=='parameters/switch_to_clip' and lineage.intersection(('AudioStreamPlayer','AudioStreamPlayer2D')):
            reg.feature('interactive_music',where)
            return 'StringName'
        field=key.split('/')
        condition=len(field)>=3 and field[-2]=='conditions'
        check('AnimationTree' in lineage and len(field)>=(2 if field[-1]=='blend_position' else 3) and all(field) and
              (condition or field[-1] in ('add_amount','sub_amount','blend_amount','blend_position','scale','seek_request')) and
              all(p not in ('..','.','constructor','prototype') and not p.startswith('__') for p in field),
              'ANIMATION_PROPERTY',where,key)
        if node and catalog:
            from blend_tree import ROOTS,parameters
            ref=dict(node['props']).get('tree_root')
            if (isinstance(ref,dict) and ref.get('k') in ROOTS and isinstance(ref.get('path'),str) and
                    catalog.get(ref['path'],{}).get('kind')==ref['k']):
                ty=parameters(ref['path'],catalog).get(key)
                check(ty in ('bool','float','Vector2'),'ANIMATION_PROPERTY',where,key)
                return ty
        return 'bool' if condition else 'float'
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
    check(props.get('callback_mode_discrete',1) in (0,1,2),'ANIMATION_MODE',loc,'callback discrete mode')
    check(props.get('playback_auto_capture_transition_type',0) in range(12) and
          props.get('playback_auto_capture_ease_type',0) in range(4),'ANIMATION_MODE',loc,'capture easing')
    check(number(props.get('playback_default_blend_time',0)) and props.get('playback_default_blend_time',0)>=0,
          'ANIMATION_BLEND',loc,'default blend time')
    names=set()
    libraries=set()
    for k,v in player['props']:
        if k!='gdmini_animations':continue
        for prefix,path in v['v']:
            check(valid_name(prefix) and prefix not in libraries and raw['catalog'].get(path,{}).get('kind')=='AnimationLibrary',
                  'ANIMATION_LIBRARY',loc,prefix)
            libraries.add(prefix)
            for key,clip in raw['catalog'][path]['clips']:
                names.add(prefix+'/'+key if prefix else key)
                for track in raw['catalog'][clip]['tracks']:
                    if not track['times'] or not track.get('enabled',True):continue
                    address=track['path']
                    node_name,_,channel=address.partition(':')
                    root=_resolve(by_path,player,props.get('root_node','..'),reg,loc)
                    node=_resolve(by_path,root,node_name,reg,loc)
                    check(node,'ANIMATION_TARGET',loc,address)
                    owner='script:'+node['script'] if node.get('script') else node['type']
                    mode=track.get('kind','value')
                    if mode in ('value','bezier'):
                        expected=property_type(reg,owner,channel,loc,node,raw['catalog'])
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
    for key,value in player['props']:
        if key!='gdmini_playback':continue
        reg.feature('timeline_events',loc)
        data=value.get('v')
        check(isinstance(data,dict) and set(data) in ({'next'},{'blends'}),'ANIMATION_BLEND',loc,str(data))
        if 'next' in data:
            pair=data['next']
            check(isinstance(pair,list) and len(pair)==2 and all(isinstance(x,str) and x in names for x in pair),
                  'ANIMATION_NAME',loc,str(pair))
        if 'blends' in data:
            blends=data['blends']
            check(isinstance(blends,list) and all(isinstance(row,list) and len(row)==3 and
                  all(isinstance(x,str) and x in names for x in row[:2]) and number(row[2]) and row[2]>=0
                  for row in blends),'ANIMATION_BLEND',loc,str(blends))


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
        metadata={k:v for k,v in track.items() if k not in ('kinds','values','args')}
        if metadata.get('wrap') is True:metadata.pop('wrap')
        if track.get('kind','value')=='value' and 'int' in track['kinds']:
            if set(track['kinds'])=={'int'}:metadata['round']=True
            else:metadata['integers']=[kind=='int' for kind in track['kinds']]
        extra=''
        if 'args' in track:
            extra=',"args":['+','.join('['+','.join(map(item,args))+']' for args in track['args'])+']'
        tracks.append(q(metadata)[:-1]+extra+',"values":['+','.join(map(item,track['values']))+']}')
    markers=','.join('['+q(name)+','+q(time)+',new '+imp('Color')+'('+','.join(map(q,color))+')]'
                     for name,time,color in spec.get('markers',[]))
    return ('new '+imp('Animation')+'('+q(path)+','+q(spec['length'])+','+q(spec['loop'])+
            ',['+','.join(tracks)+'],'+q(spec.get('step',1/30))+',['+markers+'])')
