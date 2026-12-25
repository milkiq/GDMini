"""Bound property metadata to verified nonescaping, pristine native nodes.

No user script or reflected class name is instantiated by the metadata reader.
The recorder and the official binary must agree on the complete property list.
"""
from source import check

_ALLOWED={'Node2D','Timer','TextureRect'}
_FIELDS=('name','class_name','type','hint','hint_string','usage')
_BINDS=('write_call_method_bind','write_call_method_bind_validated')

def _addresses(item):
    if isinstance(item,dict):
        if 'm' in item and 'i' in item and 't' in item:yield item
        else:
            for child in item.values():yield from _addresses(child)
    elif isinstance(item,list):
        for child in item:yield from _addresses(child)

def _read(e):
    return e['op'] in _BINDS and e['method']['class']=='Object' and e['method']['name']=='get_property_list'

def sites(row):
    events=row['events']
    if not any(map(_read,events)):return {}
    constants={};levels=[];depth=0
    for e in events:
        if e['op']=='add_or_get_constant':constants[e['out']]=e['constant']
        if e['op'] in ('write_endif','write_endwhile','write_endfor','write_end_ternary'):depth-=1
        levels.append(depth)
        if e['op'] in ('write_if','start_for','start_while_condition','write_start_ternary'):depth+=1
    known={}
    for i,e in enumerate(events[:-1]):
        if not (levels[i]==0 and e['op']=='write_call' and e['function_name']=='new' and not e['arguments']
                and e['base']['m']=='const' and e['base']['t']=='GDScriptNativeClass'
                and e['target']['m']=='temp' and e['target']['t'] in _ALLOWED):continue
        owner=e['target']['t']
        if constants.get(e['base']['i'])!={'native_type':owner,'t':'Object'}:continue
        store=events[i+1]
        if store['op']!='write_assign' or store['source']!=e['target']:continue
        slot=store['target']
        if slot['m']!='local' or slot['t']!=owner:continue
        # The compiler's constructor temporary must be popped before it
        # could be read a second time to manufacture a hidden alias.
        if events[i+2]['op']!='pop_temporary':continue
        reads=[];free=None;valid=True
        for j in range(i+3,len(events)):
            use=events[j]
            if use['op']=='add_local' and use['out']==slot['i']:break
            refs=[a for a in _addresses(use) if a['m']=='local' and a['i']==slot['i']]
            if not refs:continue
            if refs!=[slot] or use.get('base')!=slot or use.get('arguments')!=[] or free is not None:
                valid=False;break
            if _read(use):reads.append(j)
            elif use['op']=='write_call' and use['function_name']=='free' and use['target']['m']=='nil' and levels[j]==0:
                free=j
            else:valid=False;break
        if valid and reads and free is not None:
            for j in reads:known[j]=('read',owner)
            known[free]=('free',owner)
    return known

def requested(records):
    return {owner for row in records for action,owner in sites(row).values() if action=='read'}

def operation(reg,site,event,base,loc):
    action,owner=site
    reg.feature('script_introspection',loc)
    check(base['type']==owner,'NATIVE_PROPERTIES',loc,owner)
    if action=='free':return dict(kind='fresh_free',type='Nil',owner=owner,source=base)
    method=event['method']
    sig=next(m for m in reg.native['Object']['methods'] if m['name']=='get_property_list')
    check(method.get('signature')==sig['hash'] and method.get('argc')==0 and not sig.get('arguments') and
          event['target']['t']=='Array[Dictionary]' and sig['return_value']['type']=='typedarray::Dictionary',
          'METHOD_SIGNATURE',loc,'Object.get_property_list')
    rows=reg.default_properties.get(owner)
    check(isinstance(rows,list) and rows and all(isinstance(row,dict) and set(row)==set(_FIELDS)
          and all(type(row[k])==str for k in ('name','class_name','hint_string'))
          and all(type(row[k])==int and 0<=row[k]<2**32 for k in ('type','hint','usage')) for row in rows),
          'NATIVE_PROPERTIES',loc,owner,'missing or malformed dual-read metadata')
    key='Object.get_property_list@'+str(sig['hash'])
    reg.uses[key]=dict(owner='Object',name='get_property_list',kind='instance',hash=sig['hash'],required=0,maximum=0)
    return dict(kind='fresh_properties',type='Array[Dictionary]',owner=owner,source=base,
                rows=[[row[key] for key in _FIELDS] for row in rows])
