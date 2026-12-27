"""Select mutable Theme resources before dependency discovery."""
import math
from source import check
from ui_stylebox import KINDS


def promote(raw,events):
    catalog=raw.get('catalog',{})
    active=any(v.get('kind')=='Theme' for v in catalog.values())
    if not active:
        active=any(k=='theme_type_variation' for s in raw['scenes'].values() for n in s['nodes'] for k,_ in n['props'])
    if not active:
        for row in events:
            for e in row['events']:
                method=e.get('method') if isinstance(e.get('method'),dict) else {}
                name=method.get('name') or e.get('function_name') or e.get('name')
                if method.get('class')=='Theme' or name in ('theme','theme_type_variation','set_theme','get_theme',
                                                            'set_theme_type_variation','get_theme_type_variation'):
                    active=True
                    break
            if active:break
    if active:
        raw['liveTheme']=True
        catalog=raw.setdefault('catalog',{})
    for path,scene in raw['scenes'].items():
        for node in scene['nodes']:
            data=node.pop('themeSource',None)
            inherited=node.pop('inheritedThemeSlots',())
            if not active:continue
            if data:
                where=path+'#'+node['path']
                check(not data.get('problem'),'UI_THEME',where,'theme',data.get('problem',''))
                source,spec=data.get('path',''),data.get('spec',{})
                check(isinstance(source,str) and source.startswith('res://') and ('::' in source or source.endswith('.tres'))
                      and '..' not in source.split('/') and spec.get('kind')=='Theme','UI_THEME',where,'native project theme')
                for key,box in data.get('boxes',{}).items():
                    check(key.startswith('res://') and '..' not in key.split('/') and box.get('kind') in KINDS and
                          catalog.setdefault(key,box)==box,'UI_THEME',where,key,'invalid theme style')
                check(catalog.setdefault(source,spec)==spec,'UI_THEME',where,source,'conflicting theme identity')
                node['props'].insert(0,['theme',dict(k='Theme',path=source)])
            # Authored overrides stay local. Parent values now follow the live
            # hierarchy, including when a nested scene moves between parents.
            ui=node.get('ui',{})
            ui.pop('themeBase',None)
            for key in inherited:ui.pop(key,None)
            slots=node.get('styleBoxes',{})
            for name in list(slots):
                slots[name].pop('inherited',None)
                if not slots[name]:slots.pop(name)


def validate(path,spec,raw,reg):
    def number(v):
        return type(v) in (int,float) and math.isfinite(v)
    check(spec.get('kind')=='Theme' and spec.get('local') is False and type(spec.get('size')) is int
          and number(spec.get('scale')) and isinstance(spec.get('entries'),list) and
          isinstance(spec.get('variations'),list),'UI_THEME',path,'expected native theme')
    seen=set()
    dependencies=set()
    for row in spec['entries']:
        check(isinstance(row,list) and len(row)==4 and type(row[0]) is int and
              all(isinstance(v,str) and v for v in row[1:3]),'UI_THEME',path,'invalid theme row')
        group,kind,name,value=row
        key=(group,kind,name)
        check(key not in seen,'UI_THEME',path,name,'duplicate item')
        seen.add(key)
        if group==0:
            ok=isinstance(value,list) and len(value)==4 and all(number(x) for x in value)
        elif group in (1,3):
            ok=type(value) is int
        elif group==5:
            ok=isinstance(value,str) and raw['catalog'].get(value,{}).get('kind') in KINDS
            if ok:dependencies.add(value)
        else:ok=False
        check(ok,'UI_THEME',path,name,'invalid color, constant, font size or style box')
    check(sorted(dependencies)==sorted(spec['dependencies']),'UI_THEME',path,'invalid theme dependency list')
    bases={}
    for row in spec['variations']:
        check(isinstance(row,list) and len(row)==2 and all(isinstance(v,str) and v for v in row),
              'UI_THEME',path,'invalid type variation')
        name,base=row
        check(name not in bases,'UI_THEME',path,name,'duplicate type variation')
        bases[name]=base
    for name in bases:
        chain=set()
        while name in bases:
            check(name not in chain,'UI_THEME',path,name,'cyclic type variation')
            chain.add(name)
            name=bases[name]


def factory(path,spec,imp,q):
    fields={key:spec[key] for key in ('scale','size','variations')}
    rows=[]
    for group,kind,name,value in spec['entries']:
        expr='resources.load('+q(value)+')' if group==5 else q(value)
        rows.append('['+','.join([q(group),q(kind),q(name),expr])+']')
    return 'new '+imp('Theme')+'('+q(path)+',{...'+q(fields)+',entries:['+','.join(rows)+']})'
