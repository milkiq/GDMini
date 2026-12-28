"""Validate orthogonal TileSet data separately from script translation."""
import math
from source import check


def integer(n, lo=0, hi=2147483647):
    return type(n) is int and lo <= n <= hi


def pair(a, lo=0, hi=2147483647):
    return isinstance(a,list) and len(a)==2 and all(integer(n,lo,hi) for n in a)


def finite(values, size):
    return isinstance(values,list) and len(values)==size and all(
        type(n) in (int,float) and math.isfinite(n) for n in values)

def custom_value(value, depth=0):
    if depth>32:return False
    if value is None or type(value) in (str,bool):return True
    if type(value) is int:return abs(value)<=9007199254740991
    if type(value) is float:return math.isfinite(value)
    if type(value) is not list or len(value)!=2 or type(value[1]) is not list:return False
    tag,items=value
    if tag==28:return all(custom_value(v,depth+1) for v in items)
    if tag==27:return all(type(pair) is list and len(pair)==2 and type(pair[0]) in (str,bool,int) and
                          custom_value(pair[0],depth+1) and custom_value(pair[1],depth+1) for pair in items)
    return tag in (5,6,7,8,20) and finite(items,2 if tag in (5,6) else 4)


def pattern(path,spec):
    size,cells=spec.get('size'),spec.get('cells')
    check(pair(size) and isinstance(cells,list) and len(cells)%6==0 and not spec.get('dependencies'),
          'TILE_PATTERN',path,'invalid size or cell data')
    seen=set()
    for i in range(0,len(cells),6):
        x,y,source,u,v,alt=cells[i:i+6]
        check(integer(x,0,size[0]-1) and integer(y,0,size[1]-1) and (x,y) not in seen and
              all(integer(n,-1,32767) for n in (source,u,v,alt)),'TILE_PATTERN',path,str((x,y)))
        seen.add((x,y))


def animation(source,tile,texture,where,reg):
    spec=tile['animation']
    check(isinstance(spec,dict) and integer(spec.get('columns')) and pair(spec.get('separation')) and
          finite([spec.get('speed')],1) and spec['speed']>0,'TILE_ANIMATION',where,'animation layout or speed')
    durations=spec.get('durations')
    check(isinstance(durations,list) and durations and finite(durations,len(durations)) and min(durations)>0,
          'TILE_ANIMATION',where,'frame durations')
    columns=spec['columns'] or len(durations)
    for frame in range(len(durations)):
        for axis,key in enumerate(('width','height')):
            offset=(frame%columns,frame//columns)[axis]*(tile['span'][axis]+spec['separation'][axis])
            pitch=source['region'][axis]+source['separation'][axis]
            end=source['margins'][axis]+(tile['coords'][axis]+offset+tile['span'][axis])*pitch-source['separation'][axis]
            check(end<=texture[key],'TILE_ANIMATION',where,str(frame),'frame outside source texture')
    reg.feature('tile_animation',where)


def validate(path,spec,raw,reg):
    if spec['kind']=='TileMapPattern':return pattern(path,spec)
    if spec['kind']=='TileSetScenesCollectionSource':
        scene_ids=set()
        keys=set()
        for row in spec['scenes']:
            sid=row.get('id')
            check(integer(sid,0,4095) and sid not in scene_ids and type(row.get('placeholder')) is bool,
                  'TILE_SCENE_ID',path,str(sid),'expected unique IDs from 0 to 4095')
            scene_ids.add(sid)
            key=row['scene']
            if key is None:continue
            check(isinstance(key,str) and key in raw['scenes'],'TILE_SCENE',path,str(key),'expected a linked PackedScene')
            keys.add(key)
        check(integer(spec.get('next'),1,4096) and spec['next'] not in scene_ids,
              'TILE_SCENE_ID',path,'next scene ID')
        check(sorted(keys)==spec['dependencies'],'TILE_DEPENDENCIES',path,'scenes')
        return
    check(pair(spec['size'],1) and type(spec['clip']) is bool,'TILE_GRID',path,'size')
    physics=spec['physics']
    check(all(pair(p,0,4294967295) for p in physics),'TILE_PHYSICS',path,'layer/mask')
    if 'priorities' in spec:
        values=spec['priorities']
        check(finite(values,len(physics)) and all(p>0 for p in values),'TILE_PHYSICS',path,'layer priority')
    keys=set()
    for resource in spec.get('patterns',()):
        check(raw.get('catalog',{}).get(resource,{}).get('kind')=='TileMapPattern','TILE_PATTERN',path,resource)
        keys.add(resource)
    custom=spec.get('custom',[])
    check(isinstance(custom,list) and all(isinstance(row,list) and len(row)==2 and type(row[0]) is str and
          row[1] in (0,1,2,3,4,5,6,7,8,20,21,22,27,28) for row in custom),'TILE_METADATA',path,'custom layers')
    if custom or spec.get('terrains'):reg.feature('tile_metadata',path)
    for terrain in spec.get('terrains',()):
        check(integer(terrain.get('mode'),0,2) and all(type(item['name']) is str and finite(item['color'],4)
              for item in terrain['items']),'TILE_METADATA',path,'terrain layers')
    ids=set()
    for source in spec['sources']:
        sid=source['id']
        check(integer(sid,0,32767) and sid not in ids,'TILE_SOURCE',path,str(sid))
        ids.add(sid)
        where=f'{path} source {sid}'
        if 'collection' in source:
            key=source['collection']
            check(raw.get('catalog',{}).get(key,{}).get('kind')=='TileSetScenesCollectionSource',
                  'TILE_SCENE_SOURCE',where,str(key))
            check(key not in keys,'TILE_SCENE_SOURCE',where,key,'duplicate collection')
            keys.add(key)
            continue
        key=source['texture']
        texture=raw['textures'].get(key)
        check(texture,'TILE_TEXTURE',where,key)
        keys.add(key)
        check(pair(source['region'],1) and pair(source['margins']) and pair(source['separation'])
              and type(source['padding']) is bool,'TILE_GRID',where,'atlas dimensions')
        coords=set()
        for tile in source['tiles']:
            xy=tile['coords']
            check(pair(xy,0,32767) and tuple(xy) not in coords and pair(tile['span'],1),
                  'TILE_INDEX',where,str(xy))
            coords.add(tuple(xy))
            if 'animation' in tile:animation(source,tile,texture,where,reg)
            for i,k in enumerate(('width','height')):
                pitch=source['region'][i]+source['separation'][i]
                end=source['margins'][i]+(xy[i]+tile['span'][i])*pitch-source['separation'][i]
                check(end<=texture[k],'TILE_REGION',where,str(xy),'outside source texture')
            alts=set()
            for alt in tile['alternatives']:
                aid=alt['id']
                check(integer(aid,0,4095) and aid not in alts,'TILE_ALTERNATIVE',where,str(aid))
                alts.add(aid)
                flags=alt.get('flags',0)
                check(integer(flags,0,28672) and flags%4096==0 and
                      integer(alt.get('z',0),-4096,4096) and pair(alt.get('origin',[0,0]),-2147483648),
                      'TILE_TRANSFORM',where,str(xy))
                if 'color' in alt:
                    check(finite(alt['color'],4) and all(0<=c<=1 for c in alt['color']),
                          'TILE_COLOR',where,str(xy))
                    reg.feature('tint',where)
                for rect in alt.get('rects',()):
                    check(finite(rect,5) and rect[2]>0 and rect[3]>0 and integer(rect[4],0,len(physics)-1),
                          'TILE_PHYSICS',where,str(xy))
                values=alt.get('custom',[])
                check(isinstance(values,list) and len(values)==len(custom) and all(custom_value(v) for v in values) and
                      finite([alt.get('probability',1)],1) and alt.get('probability',1)>=0 and
                      integer(alt.get('y',0),-2147483648),'TILE_METADATA',where,str(xy))
                if 'y' in alt or 'probability' in alt:reg.feature('tile_metadata',where)
                motion=alt.get('motion',[])
                check(isinstance(motion,list) and all(finite(v,4) and integer(v[0],0,len(physics)-1) for v in motion)
                      and len({v[0] for v in motion})==len(motion),'TILE_PHYSICS',where,'surface motion')
                if motion:
                    reg.feature('tile_surfaces',where)
                    reg.feature('moving_platform',where)
                for outline in alt.get('outlines',()):
                    check(integer(outline.get('layer'),0,len(physics)-1) and
                          type(outline.get('oneWay',False)) is bool and
                          finite([outline.get('margin',1)],1) and outline.get('margin',1)>=0 and
                          isinstance(outline.get('points'),list) and len(outline['points'])>=3 and
                          all(finite(p,2) for p in outline['points']),'TILE_PHYSICS',where,str(xy))
                    if outline.get('oneWay'):
                        reg.feature('tile_surfaces',where)
                        reg.feature('one_way',where)
                    elif outline.get('margin',1)!=1:
                        reg.feature('tile_surfaces',where)
                    if 'pieces' in outline:
                        from physics import _contour
                        _contour({'k':'Data','v':outline},where,raw)
                        reg.feature('tile_polygons',where)
            check(0 in alts,'TILE_ALTERNATIVE',where,str(xy),'no base tile')
    check(sorted(keys)==spec['dependencies'],'TILE_DEPENDENCIES',path,'tile resources')


def validate_scene_tiles(scenes,raw,reg):
    """Reject recursive instance graphs, without treating unused alternatives as live cells."""
    catalog=raw.get('catalog',{})
    edges={key:set() for key in scenes}
    for path,spec in catalog.items():
        if spec['kind']!='TileSetScenesCollectionSource':continue
        for key in spec['dependencies']:
            nodes=scenes[key]['nodes']
            check(nodes and {'Node2D','Control'}.intersection(reg.lineage(nodes[0]['type'])),
                  'TILE_SCENE_ROOT',path,key,'expected a Node2D or Control scene root')
    for path,scene in scenes.items():
        for node in scene['nodes']:
            if node['type'] not in ('TileMapLayer','TileMap'):continue
            props=dict(node['props'])
            ref=props.get('tile_set')
            if not ref:continue
            sources=catalog[ref['path']]['sources']
            tiles={(source['id'],row['id']):row['scene'] for source in sources if 'collection' in source
                   for row in catalog[source['collection']]['scenes']}
            if not tiles:continue
            layers=props.get('gdmini_tilemap',{}).get('v',[])
            if 'tile_map_data' in props:layers=[props['tile_map_data']['v']]
            for layer in layers:
                runs=layer.get('runs',[])
                for i in range(0,len(runs),7):
                    target=tiles.get((runs[i+3],runs[i+6]&4095))
                    if target:edges[path].add(target)
    done=set()
    def visit(path,stack):
        if path in done:return
        check(path not in stack,'TILE_SCENE_CYCLE',path,' -> '.join((*stack,path)))
        for dep in sorted(edges[path]):visit(dep,(*stack,path))
        done.add(path)
    for path in sorted(edges):visit(path,())


def validate_node(node,raw):
    where=node['source']
    props=dict(node['props'])
    for name in ('enabled','collision_enabled'):
        check(name not in props or type(props[name]) is bool,'TILE_LAYER',where,name)
    check(integer(props.get('rendering_quadrant_size',16),1),'TILE_LAYER',where,'rendering_quadrant_size')
    check(integer(props.get('physics_quadrant_size',16),1),'TILE_LAYER',where,'physics_quadrant_size')
    valid=cell_ids(props.get('tile_set'),raw,where)
    if 'tile_map_data' in props:
        validate_data(props['tile_map_data'],valid,where)


def cell_ids(ref,raw,where):
    """Share one atlas lookup across all layers of a TileMap."""
    if ref is not None:
        check(isinstance(ref,dict) and ref.get('k')=='TileSet' and isinstance(ref.get('path'),str),
              'TILE_SET',where,'tile_set')
        spec=raw.get('catalog',{}).get(ref.get('path'))
        check(spec and spec.get('kind')=='TileSet','TILE_SET',where,'tile_set')
        atlas={(s['id'],*t['coords'],a['id']) for s in spec['sources']
               for t in s.get('tiles',()) for a in t['alternatives']}
        scenes={(s['id'],0,0,row['id']) for s in spec['sources'] if 'collection' in s
                for row in raw['catalog'][s['collection']]['scenes']}
        return atlas|scenes


def validate_data(data,valid,where):
    check(isinstance(data,dict) and data.get('k')=='Data' and isinstance(data.get('v'),dict),
          'TILE_DATA',where,'tile_map_data')
    runs=data['v'].get('runs')
    check(isinstance(runs,list) and len(runs)%7==0 and all(type(n) is int for n in runs),
          'TILE_DATA',where,'cell runs')
    check(not runs or valid is not None,'TILE_SET',where,'tile_set','nonempty layer needs a TileSet')
    for i in range(0,len(runs),7):
        x,y,n,source,u,v,alt=runs[i:i+7]
        check(-32768<=x<=x+n-1<=32767 and -32768<=y<=32767 and 0<=alt<=32767,
              'TILE_DATA',where,f'cell ({x},{y})')
        check((source,u,v,alt&4095) in valid,'TILE_CELL',where,f'cell ({x},{y})',
              f'unknown source {source}, atlas ({u},{v}), alternative {alt&4095}')
    return runs


def factory(path,spec,imp,q):
    # Keep resource references in the ordinary dependency graph. Region data
    # only indexes a shared atlas. No duplicated images or inline image bytes.
    if spec['kind']=='TileMapPattern':
        data={k:spec[k] for k in ('size','cells')}
        return 'new '+imp('TileMapPattern')+'('+q(data)+','+q(path)+')'
    if spec['kind']=='TileSetScenesCollectionSource':
        rows=[]
        for row in spec['scenes']:
            scene='resources.scene('+q(row['scene'])+')' if row['scene'] else 'null'
            rows.append('['+q(row['id'])+','+scene+','+q(row['placeholder'])+']')
        return 'new '+imp(spec['kind'])+'('+q(path)+',['+','.join(rows)+'],'+q(spec['next'])+')'
    data={k:spec[k] for k in ('size','clip','physics','priorities','next','axis','layout','custom','terrains') if k in spec}
    data['sources']=[{k:v for k,v in s.items() if k not in ('texture','collection')} for s in spec['sources']]
    textures=','.join('resources.load('+q(s.get('texture') or s['collection'])+')' for s in spec['sources'])
    patterns=''
    if spec.get('patterns'):
        patterns=', ['+','.join('resources.load('+q(p)+')' for p in spec['patterns'])+']'
    return 'new '+imp('TileSet')+'('+q(data)+',['+textures+'],'+q(path)+patterns+')'
