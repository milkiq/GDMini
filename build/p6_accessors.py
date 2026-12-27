"""Bind user-named GDScript property accessors from compiler metadata.

The script's member addresses denote raw storage, even in user-named
getters and setters. Serialized/reflective property reads and writes use
the public descriptor instead. No method spelling is used to infer one.
"""
from collections import defaultdict
from source import check
from registry import symbol


def declaration(path,info,rows,reg,closed=False):
    init=next((r for r in rows if r['events'][0]['function_name']=='@implicit_new'),None)
    table=init['events'][0].get('accessors',{}) if init else {}
    check(isinstance(table,dict),'SCRIPT_ACCESSOR',path,'invalid named accessor table')
    omitted=set(info.get('omitted_accessors',())) if closed and reg.closed_program else set()
    result={}
    for field,modes in table.items():
        symbol(field,path)
        check(field in info['fields'] and isinstance(modes,dict) and modes and set(modes)<={'get','set'},
              'SCRIPT_ACCESSOR',path,field)
        result[field]={}
        for mode,target in modes.items():
            symbol(target,path)
            check('@'+field+'_'+mode+'ter' not in info['methods'],'SCRIPT_ACCESSOR',path,field,'duplicate binding')
            if target in omitted:
                check(target not in reg.signatures(path),'SCRIPT_ACCESSOR',path,target,'omitted and declared')
                result[field][mode]=None
                continue
            check(target in info['methods'] and target not in info.get('statics',()) and
                  reg.signatures(path).get(target)==int(mode=='set') and
                  (mode!='get' or (path,target) not in reg.coroutines),
                  'SCRIPT_ACCESSOR',path,field+'.'+mode,'missing or invalid accessor '+target)
            result[field][mode]=target
    return result


class PropertyEdges:
    """A property access retains the correct side and its transitive calls."""

    def __init__(self,tables):
        self.edges=defaultdict(set)
        for table in tables.values():
            for field,modes in table.items():
                for mode,method in modes.items():self.edges[field,mode].add(method)

    def all(self):
        for methods in self.edges.values():yield from methods

    def use(self,key,mode=None):
        if not isinstance(key,str):return
        if mode!='set':yield from self.edges.get((key,'get'),())
        if mode!='get':yield from self.edges.get((key,'set'),())

    def row(self,row):
        if not self.edges:return
        pool={}
        for e in row['events']:
            op=e['op']
            if op=='add_or_get_constant':pool[e['out']]=e['constant']
            if op in ('write_get_member','write_get_named','write_set_member','write_set_named'):
                yield from self.use(e['name'],'get' if op.startswith('write_get') else 'set')
            if op in ('write_call','write_call_async','write_call_self','write_call_self_async'):
                method=e['function_name']
            elif op in ('write_call_method_bind','write_call_method_bind_validated'):
                method=e['method']['name']
            else:continue
            args=e.get('arguments',())
            if method in ('get','get_indexed','set','set_deferred','set_indexed','set_deferred_thread_group') and args:
                side='set' if method.startswith('set') else 'get'
                arg=args[0]
            elif method=='tween_property' and len(args)>1:
                side=None
                arg=args[1]
            else:continue
            literal=pool.get(arg.get('i'),{}) if arg.get('m')=='const' else {}
            if literal.get('t') in ('String','StringName','NodePath'):
                yield from self.use(literal['v'].removeprefix(':').split(':')[0],side)
