"""Shared Resource instances backed by a compiled GDScript class."""
from dependencies import value_paths
from registry import symbol
from source import check


def validate(path,spec,raw,reg):
    script=spec.get('script')
    info=raw['scripts'].get(script)
    check(info and 'Resource' in reg.lineage(info['base']),'RESOURCE_SCRIPT',path,str(script))
    reg.use(info['base'],path)
    reg.feature('scripts',path)
    seen=set()
    deps={script}
    for key,value in spec['props']:
        symbol(key,path)
        check(key in info['exports'] and key not in seen,'RESOURCE_FIELD',path,key)
        seen.add(key)
        deps.update(value_paths(value))
    check(sorted(deps)==sorted(spec['dependencies']),'RESOURCE_EDGE',path,'factory references')
    for parent in reg.parents(script):
        if '_init' in reg.arities[parent]:
            check(reg.arities[parent]['_init']==raw['scripts'][parent].get('optional',{}).get('_init',0),
                  'RESOURCE_CONSTRUCTOR',path,script,'required _init argument')
            break


def factory(path,spec,classes,scene_val,q):
    # Use linked symbols, never runtime dispatch by reflection on a JSON key.
    cls=classes[spec['script']]
    body=['const value=new '+cls+'('+q(path)+');']
    for name,node in spec['props']:
        body.append('value.'+symbol(name,path)+'='+scene_val(node)+';')
    return '{'+''.join(body)+'return value;}'
