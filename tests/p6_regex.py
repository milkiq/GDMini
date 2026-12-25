"""Check actual RegEx bindings and Unicode capture offsets against stock PCRE2-32."""
from copy import deepcopy
from p5_shared import TESTS,Path,sys,read,save,oracle,extract,link,replay,build_payload
from source import Unsupported

PROJECT=TESTS/'p6_regex'
DRIVER=r'''extends SceneTree
func _initialize():go.call_deferred()
func describe(hit):
    return [hit.subject,hit.strings,hit.names,hit.get_start(),hit.get_end(),hit.get_start("word"),
      hit.get_end("count"),hit.get_string("word"),hit.get_string("count"),hit.get_group_count()]
func go():
    var node=load("res://parser.tscn").instantiate()
    root.add_child(node)
    var rows=[[node.compiled,node.token.get_names(),node.token.get_pattern(),node.token.get_group_count()]]
    for p in [["🍊梨:3 / melon / アカ:12",0,-1],["🍊梨:3 / melon / アカ:12",2,10],
       ["_z:1_🪐å",0,4],["",0,-1],["5!",2,-1]]:
        rows.append([node.pick(p[0]),node.parse(p[0],p[1],p[2]).map(describe)])
    for p in [[node.blank,"🚦a树"],[node.gap," x\t \n 1 0"],[node.bracket,"a {{日}} {{🌟}}"],
              [node.line,"one\n"],[node.line,"two\rthree"]]:
        var hits=[]
        for hit in p[0].search_all(p[1]):
            hits.append([hit.strings,hit.get_start(),hit.get_end()])
        rows.append(hits)
    node.token.clear()
    rows.append([node.token.is_valid(),node.token.get_pattern()])
    FileAccess.open("res://.godot/probe.json",FileAccess.WRITE).store_string(JSON.stringify(rows))
    quit()
'''
JS=r'''
const node=pkg.entryNode(pkg.createGame().tree.root)
const describe=h=>[h.subject,h.strings,Object.fromEntries(h.names),h.get_start(),h.get_end(),
  h.get_start('word'),h.get_end('count'),h.get_string('word'),h.get_string('count'),h.get_group_count()]
const rows=[[node.compiled,node.token.get_names(),node.token.get_pattern(),node.token.get_group_count()]]
for(const p of [['🍊梨:3 / melon / アカ:12',0,-1],['🍊梨:3 / melon / アカ:12',2,10],
    ['_z:1_🪐å',0,4],['',0,-1],['5!',2,-1]]){
  rows.push([node.pick(p[0]),node.parse(...p).map(describe)])
}
for(const [reg,text] of [[node.blank,'🚦a树'],[node.gap,' x\t \n 1 0'],[node.bracket,'a {{日}} {{🌟}}'],
              [node.line,'one\n'],[node.line,'two\rthree']]){
  rows.push(reg.search_all(text).map(hit=>[hit.strings,hit.get_start(),hit.get_end()]))
}
node.token.clear()
rows.push([node.token.is_valid(),node.token.get_pattern()])
console.log(JSON.stringify(rows))
'''

def run(out):
    dest=Path(out).resolve()
    dest.mkdir(parents=True)
    raw,events,problems=extract(PROJECT,True,('pick','parse'))
    assert not problems,problems
    save(dest/'trace.json',[raw,events])
    ir,files,issues=link(PROJECT,raw,events)
    assert not issues,issues
    build_payload(dest,'module',ir,files)
    js=replay(dest/'payload/game.mjs',JS)
    stock=oracle(PROJECT,DRIVER)
    save(dest/'actual.json',js)
    save(dest/'official.json',stock)
    assert len(js)==len(stock)
    for n,(a,b) in enumerate(zip(js,stock)):assert a==b,(n,a,b)
    for invalid,expected in [('backreference','REGEX_PATTERN'),('name','STATIC_METHOD'),
                             ('signature','SIGNATURE'),('arguments','ARGC')]:
        trace=deepcopy(events)
        ops=next(row['events'] for row in trace if row['events'][0].get('function_name')=='@implicit_new')
        e=next(op for op in ops if op['op']=='write_call_native_static')
        if invalid=='backreference':
            record=next(op for op in ops if op['op']=='add_or_get_constant' and op['out']==e['arguments'][0]['i'])
            record['constant']['v']=r'(a)\1'
        elif invalid=='name':e['method']='get_start'
        elif invalid=='signature':
            e['op']='write_call_native_static_validated'
            e['method']=dict(name='create_from_string',argc=2,signature=0,**{'class':'RegEx'})
        else:e['arguments']=[]
        try:issues=link(PROJECT,deepcopy(raw),trace)[2]
        except Unsupported as error:issues=[error.issue]
        assert any(item['code']==expected for item in issues),(invalid,issues)
    print('regex',len(stock),'Unicode and group slices, 4 rejections')

if __name__=='__main__':run(sys.argv[1])
