"""Closed expression state and script class construction. No general string evaluation."""
from copy import deepcopy
from p5_shared import TESTS,Path,sys,save,link,build_payload,replay,extract,oracle
from source import Unsupported

PROJECT=TESTS/'p6_expression'
SCOPE={'version':1,'resources':['res://side.tscn'],'dynamicMethods':['offset','amount'],
       'dynamicProperties':{'res://board.gd':['points','optional']},'scriptMetadata':True,
       'dynamicClasses':['res://token.gd']}
ROOTS=('probe','invoke_entry','named_class','external')
DRIVER="""extends SceneTree
func _initialize():go.call_deferred()
func go():
    var board=load("res://board.tscn").instantiate()
    root.add_child(board)
    var coin=board.named_class("PaintToken")
    var response=[board.probe("points"),board.probe("optional"),board.probe("missing"),board.invoke_entry("offset"),
        coin.amount(),board.named_class("Absent")==null,board.external("Unregistered")]
    FileAccess.open("res://.godot/probe.json",FileAccess.WRITE).store_string(JSON.stringify(response))
    quit()
"""
JS="""
const n=pkg.entryNode(pkg.createGame().tree.root)
const coin=n.named_class('PaintToken')
const out=[n.probe('points'),n.probe('optional'),n.probe('missing'),n.invoke_entry('offset'),
           coin.amount(),n.named_class('Absent')===null,n.external('Unregistered')]
if(n.named_class('PaintToken')===coin)throw Error('shared constructor instance')
if(JSON.stringify(n.probe('extra'))!=='[0,null,true]')throw Error('undeclared field exposed')
for(const [method,source] of [['probe','constructor'],['probe','__proto__'],['probe','self.points'],
                              ['probe','OS.execute()'],['invoke_entry','offset.call'],['invoke_entry','free'],
                              ['invoke_entry','constructor'],['invoke_entry','offset() || globalThis.send']]){
  let failed=false
  try{n[method](source)}catch(e){failed=e instanceof TypeError}
  if(!failed)throw Error('out-of-scope expression accepted '+source)
}
console.log(JSON.stringify(out))
"""

def run(out):
    dest=Path(out).resolve()
    dest.mkdir(parents=True)
    raw,events,issues=extract(PROJECT,True,ROOTS,SCOPE)
    assert not issues,issues
    save(dest/'trace.json',[raw,events])
    ir,files,issues=link(PROJECT,raw,events)
    assert not issues,issues
    build_payload(dest,'module',ir,files)
    expected=oracle(PROJECT,DRIVER)
    rows=replay(dest/'payload/game.mjs',JS)
    save(dest/'official.json',expected)
    save(dest/'actual.json',rows)
    assert rows==expected==[[0,7,False],[0,None,False],[0,None,True],[0,10,False],12,True,False],(rows,expected)
    for mutation in ('unlinked','wrong-name','tool','metadata','class-path'):
        changed=deepcopy(raw)
        if mutation=='unlinked':changed['resourceScope']['dynamicClasses']=[]
        if mutation=='wrong-name':changed['projectClasses'][0]['class']='Unknown'
        if mutation=='tool':changed['projectClasses'][0]['is_tool']=True
        if mutation=='metadata':changed['resourceScope']['scriptMetadata']=False
        if mutation=='class-path':changed['resourceScope']['dynamicClasses']=['res://../private.gd']
        try:issues=link(PROJECT,changed,events)[2]
        except Unsupported as e:issues=[e.issue]
        assert issues,mutation
    print('Expression',len(rows),'stock observations and 14 project scope guards')

if __name__=='__main__':run(sys.argv[1])
