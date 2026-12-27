"""Check real 4.8 compiler events and reject unsupported mutations before emission."""
import copy, sys
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'build'))
from source import HOME, extract, save
from link import link
from emit import compile_js


def test(out):
    passed={}
    sources={}
    def fixture(case):
        if case not in sources:
            folder=HOME/'compat/cases'/case/'project'
            data,events,issues=extract(folder)
            if issues:raise AssertionError(issues)
            linked,_,errors=link(folder,data,events)
            if errors:raise AssertionError(errors)
            js=compile_js(linked)
            if 'compat/' in js or 'probe.' in js:raise AssertionError('instrumentation leaked')
            sources[case]=(folder,data,events)
        return copy.deepcopy(sources[case])

    def negative(name,fixture,expected):
        folder,data,events=fixture
        _,_,issues=link(folder,data,events)
        if not any(e['code']==expected for e in issues):
            raise AssertionError((name,expected,issues))
        passed[name]=next(e for e in issues if e['code']==expected)

    def event(f,op,method=None):
        return next(e for row in f[2] for e in row['events'] if e['op']==op and
                    (not method or e.get('function_name',e.get('method',{}).get('name'))==method))

    f=fixture('deferred')
    event(f,'write_call_method_bind','call_deferred')['arguments'].pop()
    negative('deferred_arity',f,'DEFERRED_TARGET')
    f=fixture('deferred')
    call=event(f,'write_call_method_bind','call_deferred')
    call['arguments'][0]={'m':'member','name':'step','t':'String','i':0}
    negative('nonconstant_target',f,'DEFERRED_TARGET')
    f=fixture('deferred')
    f[1]['scenes']['res://order.tscn']['connections'][0]['flags']=18
    negative('unsupported_connection_flag',f,'CONNECTION_FLAGS')
    f=fixture('deferred')
    f[1]['scenes']['res://order.tscn']['connections'][0]['method']='unknown'
    negative('unknown_listener',f,'CONNECTION_METHOD')
    f=fixture('signal')
    event(f,'write_call','emit')['arguments']=[]
    negative('signal_emit_arity',f,'SIGNAL_ARGS')
    f=fixture('signal')
    event(f,'write_call','emit')['function_name']='unknown_operation'
    negative('dynamic_signal_operation',f,'DYNAMIC_CALL')
    f=fixture('signal')
    f[1]['scripts']['res://chain.gd']['signal_arity']['pulse']=0
    negative('listener_arity',f,'CONNECTION_METHOD')
    f=fixture('signal')
    e=next(i for row in f[2] for i in row['events'] if i.get('constant',{}).get('v') in ('4',4))
    e['constant']['v']='16'
    negative('unknown_connection_flag',f,'CONNECTION_FLAGS')
    f=fixture('lifecycle')
    event(f,'write_call_method_bind','add_child')['arguments'].append({'m':'self','t':'Variant','i':0})
    negative('unknown_child_mode',f,'NODE_MODE')
    f=fixture('values')
    event(f,'write_set_named')['name']='z'
    negative('invalid_vector_component',f,'VECTOR_FIELD')
    f=fixture('validity')
    event(f,'write_call_utility')['function']='unknown_utility'
    negative('utility_unregistered',f,'MISSING_UTILITY')
    f=fixture('validity')
    event(f,'write_call_utility')['arguments']=[]
    negative('utility_argument_count',f,'ARGC')
    # The compiler stores a narrowed input property in a Variant register.
    # Only a property proven boolean may be assigned to a bool without conversion.
    for prop in ('index','position'):
        f=fixture('glide')
        source=next(e for row in f[2] for e in row['events'] if e['op']=='write_get_named' and e['name']=='pressed')
        source['name']=prop
        negative('nonboolean_'+prop,f,'CONVERSION')
    save(out,dict(status='pass',fixtures=len(sources),mutations=passed))
    print('PASS',len(sources),'originals',len(passed),'rejected semantic mutations')


if __name__=='__main__':
    test(Path(sys.argv[1]) if len(sys.argv)>1 else HOME/'.work/p1-compiler.json')
