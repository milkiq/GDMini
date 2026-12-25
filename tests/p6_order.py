"""Native method argument errors report and return to the calling script."""
from p5_shared import TESTS,Path,sys,save,read,replay,invoke,stage,STOCK,compile_case
from source import Unsupported

PROJECT=TESTS/'p6_order'
DRIVER="""extends SceneTree
func _initialize():go.call_deferred()
func go():
    var shelf=load("res://rack.tscn").instantiate()
    root.add_child(shelf)
    shelf.probe()
    var rows=[shelf.received]
    for child in shelf.get_children():rows.append(str(child.name))
    rows.append(str(shelf.get_node("First/Pocket").get_parent().name))
    FileAccess.open("res://.godot/probe.json",FileAccess.WRITE).store_string(JSON.stringify(rows))
    quit()
"""
JS="""
const issues=[]
const display={width:320,height:180,onScriptError:issue=>issues.push(issue)}
const shelf=pkg.entryNode(pkg.createGame(undefined,undefined,display).tree.root)
shelf.probe()
const rows=[shelf.received,...shelf.get_children().map(n=>n.name),shelf.get_node('First/Pocket').get_parent().name]
console.log(JSON.stringify({rows,issues}))
"""
FREQUENT="""
const make=display=>pkg.entryNode(pkg.createGame(undefined,undefined,display).tree.root)
const errors=[],published=[]
const observed=make({width:320,height:180,onScriptError(issue){errors.push(issue)}})
const first=make({width:320,height:180}),second=make({width:320,height:180})
const original=console.error
try{
  console.error=issue=>published.push(issue)
  for(let i=0;i<1024;i++){first.probe();observed.probe()}
  second.probe()
}finally{console.error=original}
console.log(JSON.stringify({state:[first.received,second.received,observed.received],
  reports:errors.length,customSamples:errors.filter(issue=>'occurrences' in issue).length,
  console:published.map(row=>[row.line,row.occurrences??1])}))
"""

def run(out):
    dest=Path(out).resolve()
    dest.mkdir(parents=True)
    fixture=dest/'fixture'
    stage(PROJECT,fixture)
    invoke(STOCK,fixture,dest/'editor',['--editor','--import'])
    (fixture/'__watch.gd').write_text(DRIVER,'utf8')
    try:invoke(STOCK,fixture,dest/'native',['--script','res://__watch.gd','--quit-after','600'])
    except Unsupported as error:
        assert error.issue['code']=='FRONTEND',error.issue
        assert 'Child is not a child of this node.' in error.issue['detail']
        assert 'Invalid new child index: -1.' in error.issue['detail']
        save(dest/'diagnostics.json',error.issue)
    else:raise AssertionError('expected stock engine errors')
    expected=read(fixture/'.godot/probe.json')
    module,ir,raw,events=compile_case(PROJECT,dest/'game')
    actual=replay(module,JS)
    save(dest/'actual.json',actual)
    assert actual['rows']==expected==[31,'First','Third','Second','First'],(expected,actual)
    assert [(r['code'],r['script'],r['method'],r['member'],r['line'],r['detail']) for r in actual['issues']]==[
        ('NODE_MOVE_CHILD','res://rack.gd','probe','move_child',6,'Child is not a child of this node.'),
        ('NODE_MOVE_CHILD','res://rack.gd','probe','move_child',12,'Invalid new child index: -1.')],actual
    frequent=replay(module,FREQUENT)
    save(dest/'frequent.json',frequent)
    assert frequent['state']==[31*1024,31,31*1024] and frequent['reports']==2048
    assert not frequent['customSamples']
    assert frequent['console']==[[line,count] for count in [2**i for i in range(11)]+[1] for line in (6,12)],len(frequent['console'])
    print('order',expected,'reports',len(actual['issues']),'all',frequent['reports'],'console',len(frequent['console']))


if __name__=='__main__':run(sys.argv[1])
