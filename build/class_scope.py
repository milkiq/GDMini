"""Closed constructor table for direct enumeration of editor global classes."""
from source import check
from registry import symbol

def classes(reg):
    if reg.dynamic_classes is None:
        check(not reg.class_rows,'CLASS_SCOPE','project.godot','unexpected global classes')
        return None
    rows=reg.class_rows
    where='gdmini.resources.json'
    check(type(rows) is list and all(type(r) is dict and type(r.get('path')) is str
          for r in rows) and sorted(r['path'] for r in rows)==reg.dynamic_classes,
          'CLASS_SCOPE',where,'declared classes and Godot global class list do not match')
    for row in rows:
        path=row['path']
        name=symbol(row.get('class'),where)
        check(set(row)<={'path','class','base','icon','is_abstract','is_tool','language'} and
              all(type(v) in (str,bool) for v in row.values()) and not row.get('is_abstract') and
              not row.get('is_tool') and row.get('language','GDScript')=='GDScript' and
              reg.global_names.get(name)=='script:'+path and reg.scripts[path]['base']=='RefCounted' and
              ('_init' not in reg.signatures(path) or reg.accepts(path,'_init',0)),
              'CLASS_SCOPE',path,'expected a linked zero-argument RefCounted script')
    return rows

def sites(events):
    """Recognize only for row in ...: ... load(row.path).new().

    Validate the key again through a dedicated constructor table at runtime.
    The path never reaches ResourceLoader's ordinary data allowlist.
    """
    loads=set();constructs=set();enumerations=set()
    relevant=[(i,e) for i,e in enumerate(events) if e['op'] not in (
        'pop_temporary','is_local_dirty','clear_temporaries','start_block','end_block','add_temporary')]
    loops=[]
    for i,(index,e) in enumerate(relevant):
        if e['op']=='write_endfor':
            if loops:loops.pop()
        if e['op']=='write_for':
            var=None
            if i>=2:
                (at,call),(_,assignment)=relevant[i-2:i]
                m=call.get('method')
                if (isinstance(m,dict) and m.get('class')=='ProjectSettings' and m.get('name')=='get_global_class_list'
                    and assignment['op']=='write_for_list_assignment' and call['target']==assignment['list']
                    and call['target']['m']=='temp' and e['variable']['t']=='Dictionary'):
                    var=e['variable']
                    enumerations.add(at)
            loops.append(var)
        if not (i>=2 and e['op']=='write_call' and e['function_name']=='new' and not e['arguments']):continue
        (_,read),(at,load)=relevant[i-2:i]
        if (read['op']=='write_get_named' and read['name']=='path' and read['source'] in loops
            and read['target']['m']=='temp' and load['op']=='write_call_gdscript_utility' and
            load['function']=='load' and load['arguments']==[read['target']] and load['target']['m']=='temp'
            and e['base']==load['target']):
            loads.add(at)
            constructs.add(index)
    return enumerations,loads,constructs
