"""Select the authored LabelSettings faces and outline masks for each package."""
import math
from source import check


def validate(path,spec,raw,reg):
    def number(v):
        return type(v) in (int,float) and math.isfinite(v)

    def vector(v,n):
        return isinstance(v,list) and len(v)==n and all(number(x) for x in v)

    def width(v):
        return type(v) is int and 0<=v<=32

    def layer(v):
        return isinstance(v,dict) and width(v.get('size')) and vector(v.get('color'),4)

    data=spec.get('settings')
    deps=spec.get('dependencies')
    check(spec.get('kind')=='LabelSettings' and type(spec.get('local')) is bool and
          isinstance(data,dict) and isinstance(deps,list) and len(deps)<=1 and
          all(isinstance(d,str) and raw.get('catalog',{}).get(d,{}).get('kind')=='FontFile' for d in deps),
          'LABEL_SETTINGS',path,'expected LabelSettings with an optional project FontFile')
    check(type(data.get('font_size')) is int and 1<=data['font_size']<=128 and
          all(number(data.get(k)) for k in ('line_spacing','paragraph_spacing')) and
          all(vector(data.get(k),4) for k in ('font_color','outline_color','shadow_color')) and
          vector(data.get('shadow_offset'),2) and width(data.get('shadow_size')) and width(data.get('outline_size')),
          'LABEL_SETTINGS',path,'expected font size 1..128, colors, offsets and strokes 0..32')
    check(isinstance(data.get('outlines'),list) and all(layer(v) for v in data['outlines']) and
          isinstance(data.get('shadows'),list) and all(layer(v) and vector(v.get('offset'),2) for v in data['shadows']) and
          data['outline_size']+sum(v['size'] for v in data['outlines'])<=32,
          'LABEL_SETTINGS',path,'invalid layers or cumulative outline exceeds 32')


def factory(path,spec,imp,q):
    font=',resources.load('+q(spec['dependencies'][0])+')' if spec['dependencies'] else ''
    return 'new '+imp('LabelSettings')+'('+q(path)+','+q(spec['settings'])+font+')'


def strokes(data):
    radius=data['outline_size']
    result=set()
    if radius and data['outline_color'][3]:
        result.add(radius)
    for outline in data['outlines']:
        radius+=outline['size']
        if outline['size'] and outline['color'][3]:
            result.add(radius)
    if data['shadow_size'] and data['shadow_color'][3]:
        result.add(data['shadow_size'])
    result.update(s['size'] for s in data['shadows'] if s['size'] and s['color'][3])
    return sorted(result or {0})


def prepare(raw,events,owners,jobs,kinds,labels):
    catalog=raw.get('catalog',{})
    resources={p:s for p,s in catalog.items() if s.get('kind')=='LabelSettings'}
    events=[e for row in events for e in row['events']]
    def name(e):
        method=e.get('method')
        return (method.get('name') if isinstance(method,dict) else e.get('name')) or e.get('function_name')
    dynamic=any(name(e) in ('label_settings','set_label_settings') for e in events)
    fonts=dynamic and any(name(e) in ('font','set_font') for e in events)
    if not resources and not fonts:
        return
    for path,spec in resources.items():
        validate(path,spec,raw,None)
    for owner,style,base,assigned in labels:
        tables=[]
        def table(font,size,stroke):
            # Font resources are shared. A later package's text stays on the
            # label style, never in an earlier package's FontFile tables.
            if font:
                spec=dict(path=font,settings=catalog[font]['settings'])
            elif 'path' in base:
                spec=dict(path=base['path'],settings=base['settings'])
            else:
                spec={}
            key=(owner,spec.get('path'),size,stroke)
            job=jobs.setdefault(key,dict(spec,id=len(jobs),size=size,outline=stroke,
                                         where=base['where'],required={''}))
            job['required'].update(base['required'])
            kinds.setdefault(key,set()).add('Label')
            if (font,job['id']) not in tables:
                tables.append((font,job['id']))
            if font and owners.get(font,'main')==owner:
                indices=catalog[font].setdefault('fontIndices',[])
                if job['id'] not in indices:
                    indices.append(job['id'])
        for path,spec in resources.items():
            if path!=assigned and (not dynamic or owners.get(path,'main') not in ('main',owner)):
                continue
            font=next(iter(spec['dependencies']),'')
            data=spec['settings']
            for stroke in strokes(data):
                table(font,data['font_size'],stroke)
                if font and fonts:
                    table('',data['font_size'],stroke)
        if fonts:
            for path,spec in catalog.items():
                if spec.get('kind')=='FontFile' and owners.get(path,'main') in ('main',owner):
                    table(path,base['size'],base['outline'])
        if tables:
            style['labelFontIndices']=tables
