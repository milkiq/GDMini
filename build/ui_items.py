"""Lower Godot's indexed scene properties without widening script property access."""
import re
from source import check
from sprites import TEXTURE_TYPES

_MENU={'text':str,'id':int,'separator':bool,'disabled':bool,'icon':dict,
       'checkable':int,'checked':bool,'indeterminate':bool}
_FIELDS={
    'MenuButton':_MENU,'PopupMenu':_MENU,
    'OptionButton':{'text':str,'id':int,'separator':bool,'disabled':bool,'icon':dict},
    'ItemList':{'text':str,'icon':dict,'disabled':bool,'selectable':bool},
    'TabBar':{'title':str,'tooltip':str,'disabled':bool,'icon':dict},
    'TabContainer':{'title':str,'hidden':bool,'disabled':bool,'icon':dict},
}


def collect_items(node,scene,kind,where):
    props=dict(node['props'])
    check('gdmini_items' not in props,'UI_FIELD',where,'private item table')
    option=kind=='OptionButton'
    listing=kind in ('ItemList','MenuButton','PopupMenu')
    names='popup/item_' if option or kind=='MenuButton' else 'item_' if listing else 'tab_'
    selection='selected' if option else None if listing else 'current_tab'
    count=props.get('item_count' if option or listing else 'tab_count')
    if count is not None:
        check(type(count) is int and count>=0,'UI_ITEMS',where,'invalid item count')
    fields=_FIELDS[kind]
    entries=[]
    kept=[]
    words=[]
    for key,value in node['props']:
        match=re.fullmatch(names+r'([0-9]+)/(.+)',key)
        if not match:
            if key!=selection:kept.append([key,value])
            continue
        index,field=int(match[1]),match[2]
        check(count is None or index<count,'UI_ITEMS',where,key,'index outside declared count')
        check(field in fields and (type(value) is fields[field] or field=='icon' and value is None),
              'UI_ITEMS',where,key,'unsupported item property or value')
        if field=='checkable':
            check(value in (0,1,2),'UI_ITEMS',where,key,'expected none, checkbox or radio button')
        if field=='icon' and value is not None:
            check(value.get('k') in TEXTURE_TYPES,'UI_ITEMS',where,key,'expected a linked texture')
        if field in ('title','text'):
            check('\n' not in value,'UI_ITEMS',where,key,'expected single-line item text')
            words.append(value)
        entries.append({'k':'Array','v':[index,field,value]})
    if entries:
        kept.append(['gdmini_items',{'k':'Array','v':entries}])
    if selection in props:
        kept.append([selection,props[selection]])
    node['props']=kept
    if kind=='TabContainer':
        # Page names provide the default titles even without tab_N/title.
        words.extend(n['name'] for n in scene['nodes'] if n['path'].rpartition('/')[0]==node['path'])
    return words
