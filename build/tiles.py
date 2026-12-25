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


def validate(path,spec,raw,reg):
    check(pair(spec['size'],1) and type(spec['clip']) is bool,'TILE_GRID',path,'size')
    physics=spec['physics']
    check(all(pair(p,0,4294967295) for p in physics),'TILE_PHYSICS',path,'layer/mask')
    keys=set()
    ids=set()
    for source in spec['sources']:
        sid=source['id']
        check(integer(sid,0,32767) and sid not in ids,'TILE_SOURCE',path,str(sid))
        ids.add(sid)
        where=f'{path} source {sid}'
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
            check(0 in alts,'TILE_ALTERNATIVE',where,str(xy),'no base tile')
    check(sorted(keys)==spec['dependencies'],'TILE_DEPENDENCIES',path,'textures')


def validate_node(node,raw):
    where=node['source']
    props=dict(node['props'])
    for name in ('enabled','collision_enabled'):
        check(name not in props or type(props[name]) is bool,'TILE_LAYER',where,name)
    check(integer(props.get('rendering_quadrant_size',16),1),'TILE_LAYER',where,'rendering_quadrant_size')
    ref=props.get('tile_set')
    spec=None
    if ref is not None:
        check(isinstance(ref,dict) and ref.get('k')=='TileSet','TILE_SET',where,'tile_set')
        spec=raw.get('catalog',{}).get(ref.get('path'))
        check(spec and spec.get('kind')=='TileSet','TILE_SET',where,'tile_set')
    if 'tile_map_data' not in props:
        return
    data=props['tile_map_data']
    check(isinstance(data,dict) and data.get('k')=='Data' and isinstance(data.get('v'),dict),
          'TILE_DATA',where,'tile_map_data')
    runs=data['v'].get('runs')
    check(isinstance(runs,list) and len(runs)%7==0 and all(type(n) is int for n in runs),
          'TILE_DATA',where,'cell runs')
    if not runs:
        return
    check(spec,'TILE_SET',where,'tile_set','nonempty layer needs a TileSet')
    valid={(s['id'],*t['coords'],a['id']) for s in spec['sources']
           for t in s['tiles'] for a in t['alternatives']}
    for i in range(0,len(runs),7):
        x,y,n,source,u,v,alt=runs[i:i+7]
        check(-32768<=x<=x+n-1<=32767 and -32768<=y<=32767 and 0<=alt<=32767,
              'TILE_DATA',where,f'cell ({x},{y})')
        check((source,u,v,alt&4095) in valid,'TILE_CELL',where,f'cell ({x},{y})',
              f'unknown source {source}, atlas ({u},{v}), alternative {alt&4095}')


def factory(path,spec,imp,q):
    # Keep resource references in the ordinary dependency graph. Region data
    # only indexes a shared atlas. No duplicated images or inline image bytes.
    data={k:spec[k] for k in ('size','clip','physics')}
    data['sources']=[{k:v for k,v in s.items() if k!='texture'} for s in spec['sources']]
    textures=','.join('resources.load('+q(s['texture'])+')' for s in spec['sources'])
    return 'new '+imp('TileSet')+'('+q(data)+',['+textures+'],'+q(path)+')'
