"""Promote baked style slots only when scripts need live StyleBox resources."""

import math
from source import check
from sprites import TEXTURE_TYPES

KINDS=('StyleBoxEmpty','StyleBoxFlat','StyleBoxLine','StyleBoxTexture')


def _static_slot(raw,node,name,values):
    """Keep immutable lines and simple panels out of the live resource graph."""
    spec=(values.get('local') or values.get('inherited') or {}).get('spec',{})
    kind=spec.get('kind')
    if kind not in ('StyleBoxLine','StyleBoxTexture'):
        return True
    slot=node.get('ui',{}).get(name)
    if not slot or spec.get('local'):
        return False
    # Baked slots bypass the catalog, so check the same geometry before
    # copying it into compact UI data. Texture references are linked later.
    validate(node['path']+'.'+name,spec,raw,None)
    style=spec['style']
    if kind=='StyleBoxLine':
        slot['color']=style['color']
        slot['line']={key:style[key] for key in ('begin','end','vertical','thickness')}
        return True
    texture=spec.get('texture')
    if (name!='panel' or node['type'] not in ('Panel','PanelContainer') or not texture
            or texture['k'] not in TEXTURE_TYPES or any(style['expand'])):
        return False
    from sprites import _texture_size
    region=style['region']
    if region[2]<=0 or region[3]<=0:
        region=[0,0,*_texture_size(texture['path'],raw,node['path'])]
    left,top,right,bottom=style['slice']
    if min(left,top,right,bottom,*region)<0 or left+right>region[2] or top+bottom>region[3]:
        return False
    slot.update(region=region,slice=style['slice'],tint=style['tint'],center=style['center'])
    for key in ('horizontal','vertical'):
        if style[key]:slot[key]=style[key]
    node['props'].append(['gdmini_panel_texture',texture])
    return True


def promote(raw,events):
    active=raw.get('liveTheme',False) or any(spec.get('kind') in KINDS for spec in raw.get('catalog',{}).values()) or any(
        isinstance(e.get('method'),dict) and 'theme_stylebox' in e['method'].get('name','')
        or isinstance(e.get('function_name'),str) and 'theme_stylebox' in e['function_name']
        for row in events for e in row['events'])
    for path,scene in raw['scenes'].items():
        for node in scene['nodes']:
            slots=node.pop('styleBoxes',None)
            if not slots:
                continue
            where=path+'#'+node['path']
            check('gdmini_styleboxes' not in dict(node['props']),'UI_FIELD',where,'private style resources')
            bindings=[]
            for name,values in slots.items():
                if not active and _static_slot(raw,node,name,values):
                    continue
                refs=[]
                for key in ('local','inherited'):
                    if key not in values:
                        refs.append(None)
                        continue
                    data=values[key]
                    source,spec=data.get('path',''),data.get('spec',{})
                    kind=spec.get('kind')
                    check(kind in KINDS and isinstance(source,str) and source.startswith('res://') and
                          ('::' in source or source.endswith('.tres')) and '..' not in source.split('/'),
                          'STYLEBOX_DATA',where,name,'expected an embedded or project-local native style box')
                    old=raw.setdefault('catalog',{}).setdefault(source,spec)
                    check(old==spec,'STYLEBOX_DATA',where,name,'conflicting style identity')
                    ref=dict(k=kind,path=source)
                    if not node['type'] and spec.get('local'):
                        ref['override_scene']=path
                    refs.append(ref)
                bindings.append(dict(k='Array',v=[name,*refs]))
                node.get('ui',{}).pop(name,None)
            if bindings:
                node['props'].insert(0,['gdmini_styleboxes',dict(k='Array',v=bindings)])


def validate(path,spec,raw,reg):
    def number(v):
        return type(v) in (int,float) and math.isfinite(v)
    def quad(data,integer=False):
        return isinstance(data,list) and len(data)==4 and all(
            type(v) is int and 0<=v<=1024 if integer else type(v) in (int,float) and math.isfinite(v)
            for v in data)
    style=spec.get('style')
    check(spec.get('kind') in KINDS and type(spec.get('local')) is bool and
          isinstance(style,dict) and quad(style.get('content')),'STYLEBOX_DATA',path,'expected native content margins')
    if spec['kind']=='StyleBoxTexture':
        check(set(style)=={'content','slice','expand','region','tint','center','horizontal','vertical'} and
              all(quad(style[k]) for k in ('slice','expand','region','tint')) and type(style['center']) is bool and
              all(type(style[k]) is int and style[k] in (0,1,2) for k in ('horizontal','vertical')),
              'STYLEBOX_DATA',path,'invalid texture style')
        texture=spec.get('texture')
        if texture is not None:
            check(isinstance(texture,dict) and isinstance(texture.get('path'),str) and isinstance(texture.get('k'),str),
                  'STYLEBOX_DATA',path,'expected a texture reference')
            if reg is not None:
                check(texture['k'] in reg.lineage(reg.scene_types.get(texture['path'],'')) and 'Texture2D' in reg.lineage(texture['k']),
                      'STYLEBOX_DATA',path,'expected a linked texture')
        check(spec.get('dependencies')==([texture['path']] if texture else []),
              'STYLEBOX_DATA',path,'unexpected texture dependencies')
        return
    check(spec.get('dependencies')==[],'STYLEBOX_DATA',path,'unexpected dependencies')
    if spec['kind']=='StyleBoxLine':
        check(set(style)=={'content','color','begin','end','vertical','thickness'} and
              quad(style['color']) and number(style['begin']) and number(style['end']) and
              type(style['vertical']) is bool and type(style['thickness']) is int,
              'STYLEBOX_DATA',path,'invalid line style')
        return
    if spec['kind']=='StyleBoxEmpty':
        check(set(style)=={'content'},'STYLEBOX_DATA',path,'invalid empty style')
        return
    check(set(style)=={'content','fill','edge','corners','widths','expand','center','smooth','detail'} and
          all(quad(style[key]) for key in ('fill','edge','expand')) and
          all(quad(style[key],True) for key in ('corners','widths')) and
          type(style['center']) is bool and type(style['smooth']) is bool and
          type(style['detail']) is int and 1<=style['detail']<=20,
          'STYLEBOX_DATA',path,'invalid flat style')


def factory(path,spec,imp,q):
    texture=spec.get('texture')
    source=',resources.load('+q(texture['path'])+')' if texture else ''
    return 'new '+imp(spec['kind'])+'('+q(path)+','+q(spec['style'])+source+')'
