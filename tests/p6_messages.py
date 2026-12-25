"""A standalone .po is a project resource. The global catalog remains optional."""
from p5_shared import TESTS,Path,sys,save,read,link,build_payload,replay,extract,oracle
from source import Unsupported
from copy import deepcopy

PROJECT=TESTS/'p6_messages'
SCOPE={'version':1,'resources':['res://l10n/fr.po'],'includeLinked':False,'dynamicMethods':[]}
DRIVER="""extends SceneTree
func _initialize():go.call_deferred()
func go():
    var board=load("res://board.tscn").instantiate()
    root.add_child(board)
    var rows=[TranslationServer.get_tool_locale(),board.has_book("res://l10n/fr.po"),board.has_book("res://l10n/jp.po"),
        board.lookup("save",""),board.lookup("save","noun"),board.lookup("__proto__",""),board.lookup("nope","")]
    FileAccess.open("res://.godot/probe.json",FileAccess.WRITE).store_string(JSON.stringify(rows))
    quit()
"""
JS="""
const n=pkg.entryNode(pkg.createGame().tree.root)
for(const path of ['res://../secret.po','user://l10n/fr.po','res://l10n//fr.po']){
  let rejected=false
  try{n.has_book(path)}catch(e){rejected=/outside declared scope/.test(e.message)}
  if(!rejected)throw Error('invalid path '+path)
}
console.log(JSON.stringify([n.locale(),n.has_book('res://l10n/fr.po'),n.has_book('res://l10n/jp.po'),
  n.lookup('save',''),n.lookup('save','noun'),n.lookup('__proto__',''),n.lookup('nope','')]))
"""

def run(out):
    dest=Path(out).resolve()
    dest.mkdir(parents=True)
    raw,events,issues=extract(PROJECT,True,('has_book','lookup','locale'),SCOPE)
    assert not issues,issues
    save(dest/'trace.json',[raw,events])
    ir,files,issues=link(PROJECT,raw,events)
    assert not issues,issues
    build_payload(dest,'module',ir,files)
    expected=oracle(PROJECT,DRIVER)
    rows=replay(dest/'payload/game.mjs',JS)
    save(dest/'official.json',expected)
    save(dest/'actual.json',rows)
    assert rows==expected==['fr',True,False,'Sauvegarder','Sauvegarde','Texte',''],(rows,expected)
    rules={'version':1,'packages':[]}
    ir,files,issues=link(PROJECT,raw,events,rules=rules)
    assert not issues,issues
    separate=dest/'packaged'
    separate.mkdir()
    build_payload(separate,'module',ir,files,rules=rules)
    generated=read(separate/'report/linked.json')
    (key,asset),=generated['package_data'].items()
    assert asset=={'owners':SCOPE['resources'],'role':'translation'}
    assert read(separate/'payload'/key)==raw['catalog'][SCOPE['resources'][0]]['messages']
    module=separate/'payload/game.mjs'
    assert 'Sauvegarder' not in module.read_text('utf8')
    driver="""
import {packageHost} from './hosts/packages.mjs'
import {readFileSync} from 'node:fs'
import {resolve} from 'node:path'
const sdk={getFileSystemManager:()=>({readFile:({filePath,success})=>{
  success({data:readFileSync(resolve(process.argv[1],filePath))})
}})}
const manager=new pkg.PackageManager(pkg.packageManifest,packageHost({},sdk))
await manager.start()
"""+JS.replace('pkg.createGame()','pkg.createGame(undefined,undefined,undefined,undefined,manager)')
    assert replay(module,driver,[module.parent])==expected
    for mode in ('scope','duplicate'):
        changed=deepcopy(raw)
        if mode=='scope':changed.pop('resourceScope')
        else:
            messages=changed['catalog']['res://l10n/fr.po']['messages']
            messages.append(messages[0])
        try:issues=link(PROJECT,changed,events)[2]
        except Unsupported as e:issues=[e.issue]
        rejected={'RESOURCE_SCOPE','RESOURCE_LITERAL'} if mode=='scope' else {'TRANSLATION'}
        assert any(i['code'] in rejected for i in issues),issues
    print('translation',rows,'plain and external package, 5 denied lookups or malformed inputs')

if __name__=='__main__':run(sys.argv[1])
