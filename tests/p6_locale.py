"""Locales are per running project. No catalog must give the original message."""
from p5_shared import TESTS,Path,sys,compile_case,oracle,replay,save,link
from source import Unsupported
PROJECT=TESTS/'p6_locale'
DRIVER="""extends SceneTree
func _initialize():go.call_deferred()
func go():
    var rows=[]
    for key in ["zh-Hans-CN","de-DE","fr","zh-Hant-HK","pt-BR","ja-JP"]:
        TranslationServer.set_locale(key)
        var page=load("res://page.tscn").instantiate()
        root.add_child(page)
        rows.append([page.code,page.current(),page.locales,page.welcome,page.secondary,page.files,page.untyped,page.configured])
    FileAccess.open("res://.godot/probe.json",FileAccess.WRITE).store_string(JSON.stringify(rows))
    quit()
"""
JS="""
const roots=['zh-Hans-CN','de-DE','fr','zh-Hant-HK','pt-BR','ja-JP'].map(locale=>
  pkg.entryNode(pkg.createGame(undefined,undefined,{width:128,height:72,locale}).tree.root))
console.log(JSON.stringify(roots.map(n=>[n.code,n.current(),n.locales,n.welcome,n.secondary,n.files,n.untyped,n.configured])))
"""

def run(out):
    dest=Path(out).resolve()
    module,_,raw,events=compile_case(PROJECT,dest)
    expected=oracle(PROJECT,DRIVER)
    rows=replay(module,JS)
    save(dest/'actual.json',rows)
    save(dest/'official.json',expected)
    assert rows==expected,(rows,expected)
    raw['project']['translation_catalog']=True
    try:link(PROJECT,raw,events)
    except Unsupported as e:assert e.issue['code']=='TRANSLATION_CATALOG'
    else:raise AssertionError('dropped runtime translation catalog')
    print('locales',len(rows),'games and a rejected catalog')

if __name__=='__main__':run(sys.argv[1])
