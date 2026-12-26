"""A null method receiver must abort its call but leave the caller running."""
from p5_shared import TESTS,Path,sys,replay,compare,save,compile_case,read
from source import PIN,Unsupported,stage,STOCK,invoke

PROJECT=TESTS/'p6_script_errors'
DRIVER="""
extends SceneTree
func _initialize():
    call_deferred("run")
func run():
    var n=load("res://entry.tscn").instantiate()
    root.add_child(n)
    var rows=[["null",n.attempt(false)],["valid",n.attempt(true)]]
    FileAccess.open("res://.godot/probe.json",FileAccess.WRITE).store_string(JSON.stringify(rows))
    quit()
"""
REPLAY="""
const seen=[]
const display={width:640,height:360,onScriptError:issue=>seen.push(issue)}
const n=pkg.entryNode(pkg.createGame(undefined,undefined,display).tree.root)
const rows=[["null",n.attempt(false)],["valid",n.attempt(true)]]
const error=seen[0]
if(seen.length!==1||error.code!=="NULL_RECEIVER"||error.line!==10||error.script!=="res://entry.gd"||
   error.method!=="hide_icon"||error.member!=="hide")throw Error("missing diagnostic "+JSON.stringify(seen))
const failed=Error("injected engine failure")
n.get_node("Icon").hide=()=>{throw failed}
let raised
try{n.attempt(true)}catch(e){raised=e}
if(raised!==failed)throw Error("suppressed engine exception")
display.onScriptError=()=>{throw failed}
const other=pkg.entryNode(pkg.createGame(undefined,undefined,display).tree.root)
raised=null
try{other.attempt(false)}catch(e){raised=e}
if(raised!==failed)throw Error("suppressed diagnostic hook exception")
console.log(JSON.stringify(rows))
"""

def verify(module,ir,raw,records,dest):
    src=dest/'fixture'
    stage(PROJECT,src)
    invoke(STOCK,src,dest/'editor',['--editor','--import'])
    (src/'__probe.gd').write_text(DRIVER,encoding='utf8')
    try:invoke(STOCK,src,dest/'stock',['--script','res://__probe.gd','--quit-after','600'])
    except Unsupported as error:
        detail=error.issue['detail']
        assert error.issue['code']=='FRONTEND',error.issue
        message,_,context=detail.partition(' | ')
        assert message=="SCRIPT ERROR: Invalid call. Nonexistent function 'hide' in base 'Nil'.",detail
        assert not context or (context.startswith('at: hide_icon (res://entry.gd:10)') and 'ERROR:' not in context),detail
    else:raise AssertionError('stock did not reject the null receiver')
    log=(dest/'stock/run.log').read_text('utf8')
    assert 'hide_icon (res://entry.gd:10)' in log,log[-500:]
    expected=read(src/'.godot/probe.json')
    got=replay(module,REPLAY)
    save(dest/'official.json',expected);save(dest/'js.json',got)
    compare(got,expected)
    assert got==[['null',[1,0,1,True]],['valid',[2,1,2,False]]]
    save(dest/'summary.json',dict(status='pass',reference=PIN['editor_version'],events=len(got),
                                 diagnostics=1,propagated_exceptions=2))
    print('PASS',len(got),'script error slices, 1 null diagnostic and 2 propagated exceptions')

if __name__=='__main__':
    dest=Path(sys.argv[1]).resolve()
    verify(*compile_case(PROJECT,dest),dest)
