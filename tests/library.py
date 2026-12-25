"""Validate the packed ESM API from a clean npm consumer unrelated to the SDK."""
import sys,json,subprocess,tempfile,shutil,tarfile
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'build'))
from source import HOME,CACHE,sha,save,read
def run(cmd,wd):
    p=subprocess.run(cmd,cwd=wd,capture_output=True,timeout=80)
    t=(p.stdout+p.stderr).decode('utf8','replace')
    if p.returncode:raise RuntimeError(t[:1200])
    return p.stdout.decode('utf8')
with tempfile.TemporaryDirectory(dir=CACHE,prefix='lib-test-') as t:
    wd=Path(t)
    pkg=wd/'library';game=wd/'client'
    game.mkdir();pkg.mkdir()
    manifest=read(HOME/'package.json')
    save(pkg/'package.json',{k:manifest[k] for k in ('name','version','private','type','exports','sideEffects','files')})
    shutil.copytree(HOME/'dist',pkg/'dist')
    shutil.copyfile(HOME/'Godot-MIT.txt',pkg/'Godot-MIT.txt')
    shutil.copyfile(HOME/'design/library-readme.md',pkg/'README.md')
    npm=[shutil.which('npm.cmd')]
    args=['--cache',str(CACHE/'npm-cache'),'--ignore-scripts','--offline','--no-audit','--no-fund']
    obj=json.loads(run(npm+['pack','--json']+args,pkg))[0]
    tgz=pkg/obj['filename']
    with tarfile.open(tgz) as archive:
        names=archive.getnames()
        assert all(n in ('package/package.json','package/Godot-MIT.txt','package/README.md') or n.startswith('package/dist/') for n in names)
    save(game/'package.json',{'name':'isolated-client','type':'module','private':True})
    run(npm+['install',str(tgz),*args],game)
    shutil.copyfile(HOME/'examples/handwritten.mjs',game/'handwritten.mjs')
    examples=('consumer.mts','project.mts','viewport.mts','areas.mts','runtime.mts')
    for example in examples:
        shutil.copyfile(HOME/'examples'/example,game/example)
    js="""import {createGame} from './handwritten.mjs'
import {InputEventScreenTouch,Vector2} from '@gdmini/engine2d'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import assert from 'node:assert/strict'
assert.equal(import.meta.resolve('@gdmini/engine2d'),pathToFileURL(resolve('node_modules/@gdmini/engine2d/dist/index.js')).href)
const g=createGame()
let calls=0;g.tree.root.reached.connect(()=>calls++)
g.tree.inputEvent(new InputEventScreenTouch(new Vector2(120,110),0,true))
for(let i=0;i<30;i++)g.tree.physicsStep()
assert.equal(calls,1)
assert.equal(g.tree.root.position.x,120)
console.log(JSON.stringify({signal:calls,x:g.tree.root.position.x,primitives:g.frame(0).length}))
"""
    (game/'verify.mjs').write_text(js,'utf8')
    actual=json.loads(run(['node','verify.mjs'],game))
    run(['node',HOME/'node_modules/typescript/lib/tsc.js','--module','NodeNext','--target','es2020','--strict',*examples],game)
    assert 'passed' in run(['node','consumer.mjs'],game)
    assert 'project consumer passed' in run(['node','project.mjs'],game)
    assert 'viewport consumer passed' in run(['node','viewport.mjs'],game)
    assert 'area consumer passed' in run(['node','areas.mjs'],game)
    assert 'runtime consumer passed' in run(['node','runtime.mjs'],game)
    delivery=Path(sys.argv[1]).resolve() if len(sys.argv)>1 else HOME/'artifacts/library'
    delivery.mkdir(parents=True,exist_ok=len(sys.argv)==1)
    shutil.copyfile(tgz,delivery/tgz.name)
    record={'package':tgz.name,'sha256':sha(tgz.read_bytes()),'compressed_bytes':tgz.stat().st_size,'entry_count':len(names),'test':'offline local npm install, resolved path verified in consumer, JS and strict TS typed consumer','js':actual,'ts':'passed','typescript_project':'isolated actions, UID, transition and reload passed','typescript_viewport':'camera, independent HUD and letterbox passed','typescript_areas':'one-way signals, analog input and independent random streams passed','runtime_dependencies':[]}
    record['p5_consumer']='typed navigation, animation, tween scheduling and physics provider'
    save(delivery/'summary.json' if len(sys.argv)>1 else HOME/'records/p5/library.json',record)
    print(record)
