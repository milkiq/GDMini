"""Promote baked style slots only when scripts need live StyleBox resources."""

import math
from source import check

KINDS=('StyleBoxEmpty','StyleBoxFlat')


def promote(raw,events):
    active=raw.get('liveTheme',False) or any(spec.get('kind') in KINDS for spec in raw.get('catalog',{}).values()) or any(
        isinstance(e.get('method'),dict) and 'theme_stylebox' in e['method'].get('name','')
        or isinstance(e.get('function_name'),str) and 'theme_stylebox' in e['function_name']
        for row in events for e in row['events'])
    for path,scene in raw['scenes'].items():
        for node in scene['nodes']:
            slots=node.pop('styleBoxes',None)
            if not slots or not active:
                continue
            where=path+'#'+node['path']
            check('gdmini_styleboxes' not in dict(node['props']),'UI_FIELD',where,'private style resources')
            bindings=[]
            for name,values in slots.items():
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
                          'STYLEBOX_DATA',where,name,'expected an embedded or project-local flat or empty style box')
                    old=raw.setdefault('catalog',{}).setdefault(source,spec)
                    check(old==spec,'STYLEBOX_DATA',where,name,'conflicting style identity')
                    ref=dict(k=kind,path=source)
                    if not node['type'] and spec.get('local'):
                        ref['override_scene']=path
                    refs.append(ref)
                if 'slice' in node.get('ui',{}).get(name,{}):
                    continue
                bindings.append(dict(k='Array',v=[name,*refs]))
                node.get('ui',{}).pop(name,None)
            if bindings:
                node['props'].insert(0,['gdmini_styleboxes',dict(k='Array',v=bindings)])


def validate(path,spec,raw,reg):
    def quad(data,integer=False):
        return isinstance(data,list) and len(data)==4 and all(
            type(v) is int and 0<=v<=1024 if integer else type(v) in (int,float) and math.isfinite(v)
            for v in data)
    style=spec.get('style')
    check(spec.get('kind') in KINDS and spec.get('dependencies')==[] and type(spec.get('local')) is bool and
          isinstance(style,dict) and quad(style.get('content')),'STYLEBOX_DATA',path,'expected native content margins')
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
    return 'new '+imp(spec['kind'])+'('+q(path)+','+q(spec['style'])+')'
