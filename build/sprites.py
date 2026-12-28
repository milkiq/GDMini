"""Shared 2D texture, atlas and frame resource codecs."""
import math
from source import check

TEXTURE_TYPES = ('Texture2D','AtlasTexture','AnimatedTexture','PlaceholderTexture2D')
KINDS = (*TEXTURE_TYPES[1:], 'SpriteFrames')


def _number(value):
    return type(value) in (int, float) and math.isfinite(value)


def _texture_size(key, raw, where, *, region=False):
    # Atlas children have been validated by the catalog traversal. A zero
    # extent inherits that axis from the parent, even in a nested atlas.
    seen=set()
    w=h=0
    while key not in raw['textures']:
        atlas=raw.get('catalog',{}).get(key)
        check(atlas and atlas['kind'] in TEXTURE_TYPES[1:],'SPRITE_TEXTURE',where,str(key))
        check(key not in seen,'RESOURCE_CYCLE',where,key)
        seen.add(key)
        if atlas['kind']=='PlaceholderTexture2D':
            return w or atlas['size'][0],h or atlas['size'][1]
        if atlas['kind']=='AnimatedTexture':
            key=atlas['frames'][0][0]
            if key is None:return w or 1,h or 1
            continue
        w=w or atlas['region'][2]
        h=h or atlas['region'][3]
        if w and h:
            return w,h
        key=atlas['atlas']
    tex=raw['textures'][key]
    if region and 'portable' in tex:
        x,y=map(int,tex['portable']['override'])
        if 0<x<=16384 and 0<y<=16384:return w or x,h or y
    return w or tex['width'],h or tex['height']


def _region(box, size, where, atlas=False):
    check(isinstance(box,list) and len(box)==4 and all(_number(x) and x>=0 for x in box),
          'SPRITE_REGION',where,'region','expected four finite non-negative components')
    x,y,w,h=box
    if atlas:
        check(all(n==int(n) for n in box),'SPRITE_REGION',where,'region','integer atlas texels required')
        w,h=w or size[0],h or size[1]
    # Independent decimal formatting of the origin and extent in a text
    # scene can leave a few real_t ULPs at the far edge. Atlas regions are
    # integral and remain exact. The renderer clamps only this residue.
    slack=lambda extent:0 if atlas else min(.001,extent*5e-7)
    check(w>0 and h>0 and x<size[0] and y<size[1] and
          x+w-size[0]<=slack(size[0]) and y+h-size[1]<=slack(size[1]),
          'SPRITE_REGION',where,'region','expected positive area within the source texture')


def validate(path,spec,raw,reg):
    if spec['kind']=='PlaceholderTexture2D':
        size=spec.get('size')
        check(isinstance(size,list) and len(size)==2 and all(type(n) is int for n in size),
              'TEXTURE',path,'expected a placeholder size')
        keys=set()
    elif spec['kind']=='AnimatedTexture':
        info=spec.get('settings',{})
        frames=spec.get('frames')
        check(isinstance(info,dict) and type(info.get('pause')) is bool and type(info.get('one_shot')) is bool
              and _number(info.get('speed_scale')) and -1000<=info['speed_scale']<1000
              and isinstance(frames,list) and 1<=len(frames)<=256,'SPRITE_FRAMES',path,'invalid AnimatedTexture')
        keys=set()
        for frame in frames:
            check(isinstance(frame,list) and len(frame)==2 and _number(frame[1]),'SPRITE_DURATION',path,'invalid frame')
            if frame[0] is not None:
                check(isinstance(frame[0],str),'SPRITE_TEXTURE',path,'invalid frame texture')
                _texture_size(frame[0],raw,path)
                keys.add(frame[0])
    elif spec['kind']=='AtlasTexture':
        size=_texture_size(spec['atlas'],raw,path,region=True)
        check(spec.get('margin')==[0,0,0,0],'ATLAS_MARGIN',path,'margin','trimmed margins are unsupported')
        _region(spec['region'],size,path,True)
        check(type(spec['filterClip']) is bool,'ATLAS_FILTER',path,'filter_clip')
        keys={spec['atlas']}
    else:
        keys=set()
        names=set()
        for item in spec['animations']:
            name=item['name']
            check(isinstance(name,str) and name and name not in names,'SPRITE_ANIMATION',path,str(name))
            names.add(name)
            check(_number(item['speed']) and item['speed']>=0 and type(item['loop']) is int and item['loop'] in (0,1,2),
                  'SPRITE_ANIMATION',path,name,'expected non-negative FPS and a supported loop mode')
            for texture,duration in item['frames']:
                check(_number(duration) and duration>0,'SPRITE_DURATION',path,name)
                if texture is not None:
                    _texture_size(texture,raw,path)
                    keys.add(texture)
        check((not names and not spec['initial']) or spec['initial'] in names,
              'SPRITE_ANIMATION',path,'initial')
    check(sorted(keys)==spec['dependencies'],'SPRITE_DEPENDENCIES',path,spec['kind'])


def validate_node(node,raw,*,canvas_repeat=False):
    where=node['source']
    props=dict(node['props'])
    if node['type']=='Sprite2D':
        columns=rows=1
        for field,value in node['props']:
            if field in ('hframes','vframes'):
                check(type(value) is int and value>0,'SPRITE_GRID',where,field,'positive integer required')
                if field=='hframes':columns=value
                else:rows=value
                check(columns*rows<=2147483647,'SPRITE_GRID',where,field,'frame count overflows int32')
            elif field=='frame':
                check(type(value) is int and 0<=value<columns*rows,'SPRITE_FRAME',where,field)
            elif field=='frame_coords':
                point=value.get('v') if isinstance(value,dict) else None
                check(point and value.get('k')=='Vector2i' and len(point)==2 and
                      all(type(v) is int and 0<=v<size for v,size in zip(point,(columns,rows))),
                      'SPRITE_FRAME',where,field)
        texture=props.get('texture')
        if texture is not None:
            check(isinstance(texture,dict) and texture.get('k') in TEXTURE_TYPES,
                  'SPRITE_TEXTURE',where,'texture')
            size=_texture_size(texture['path'],raw,where,region=True)
            if props.get('region_enabled'):
                box=props.get('region_rect')
                check(isinstance(box,dict) and box.get('k')=='Rect2','SPRITE_REGION',where,'region_rect')
                # An atlas cut always stays inside its own cell. A full image
                # may have arbitrary finite UVs when repeat is selected by
                # a script, a parent, the item, its CanvasTexture or project.
                mode=props.get('texture_repeat') or raw.get('project',{}).get('texture_repeat') or (
                    raw['textures'].get(texture['path'],{}).get('repeat'))
                if texture['k']=='Texture2D' and (canvas_repeat or mode):
                    rect=box.get('v')
                    check(isinstance(rect,list) and len(rect)==4 and all(map(_number,rect)) and
                          rect[2]>0 and rect[3]>0,'SPRITE_REGION',where,'region','expected finite, positive area')
                else:_region(box.get('v'),size,where)
    elif node['type']=='AnimatedSprite2D':
        frames=props.get('sprite_frames')
        if frames is not None:
            check(isinstance(frames,dict) and frames.get('k')=='SpriteFrames' and
                  raw.get('catalog',{}).get(frames.get('path'),{}).get('kind')=='SpriteFrames',
                  'SPRITE_FRAMES',where,'sprite_frames')
            names={item['name'] for item in raw['catalog'][frames['path']]['animations']}
            for field in ('animation','autoplay'):
                name=props.get(field)
                check(not name or name in names,'SPRITE_ANIMATION',where,field,str(name))
        for field in ('speed_scale','frame_progress'):
            check(field not in props or _number(props[field]),'SPRITE_VALUE',where,field)


def factory(path,spec,imp,q):
    def load(key):
        return 'resources.load('+q(key)+')' if key is not None else 'null'
    if spec['kind']=='PlaceholderTexture2D':
        args=[q(path),*map(q,spec['size'])]
    elif spec['kind']=='AnimatedTexture':
        frames=','.join('['+load(k)+','+q(d)+']' for k,d in spec['frames'])
        args=[q(path),'textureClock','['+frames+']',q(spec['settings'])]
    elif spec['kind']=='AtlasTexture':
        args=[load(spec['atlas']),q(spec['region']),q(spec['filterClip']),q(path)]
    else:
        # The first entry reproduces the original resource's implicit clip.
        animations=[]
        for item in sorted(spec['animations'],key=lambda row:row['name']!=spec['initial']):
            frames=','.join('['+load(k)+','+q(d)+']' for k,d in item['frames'])
            fields=[q(item['name']),q(item['speed']),q(item['loop']),'['+frames+']']
            animations.append('['+','.join(fields)+']')
        args=['['+','.join(animations)+']',q(path)]
    return 'new '+imp(spec['kind'])+'('+','.join(args)+')'
