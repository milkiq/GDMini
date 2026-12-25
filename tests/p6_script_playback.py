"""Optional end-to-end oracle for linked, linear Dialogue Manager chapters.

Run the official engine on an isolated copy. Replay the same chapter keys on
the exported module, comparing returned lines and visible input checkpoints.
The test advances via the balloon's next() API, not injected input or screenshots.
"""
import argparse,json,shutil,subprocess,tempfile
from p5_shared import Path,compare,save
from source import STOCK,PIN,stage,import_assets,invoke,read,sha

DRIVER="""extends SceneTree
func _initialize():
    call_deferred("run")

func run():
    var files=JSON.parse_string(FileAccess.get_file_as_string("res://__cases.json"))
    var dm=root.get_node("DialogueManager")
    var entry=load(ProjectSettings.get_setting("application/run/main_scene")).instantiate()
    root.add_child(entry)
    current_scene=entry
    var rows=[]
    for path in files:
        var resource=load(path)
        var titles=resource.titles.keys()
        titles.sort()
        if titles.is_empty():titles.append("")
        for title in titles:
            var lines=[]
            var key=title
            for i in range(257):
                var line=await dm.get_next_dialogue_line(resource,key)
                if line==null:break
                assert(i<256 and line.responses.size()==0,"A linear chapter is required")
                lines.append([line.id,line.type,line.next_id,line.character,line.text,line.responses.size(),line.tags.size()])
                key=line.next_id
            assert(not lines.is_empty(),"Expected one or more lines")
            var item=dm.show_dialogue_balloon(resource,title)
            var checkpoints=[]
            for j in range(lines.size()):
                for k in range(600):
                    if item.is_waiting_for_input:break
                    await process_frame
                assert(item.is_waiting_for_input and item.dialogue_line!=null,"Balloon did not reach input")
                var label=item.dialogue_label
                var d=item.dialogue_line
                checkpoints.append([d.id,d.next_id,item.character_label.text,label.text,label.is_typing,
                    label.visible_characters,label.get_total_character_count(),item.balloon.visible])
                item.next(d.next_id)
            assert(item.is_queued_for_deletion(),"Expected queue_free at the end of the chapter")
            await process_frame
            await process_frame
            assert(not is_instance_valid(item),"Balloon was still live after the deletion queue")
            rows.append([[path,title],lines,checkpoints])
    # At fixed FPS the test can complete faster than the headless audio
    # mixer releases a menu voice. Drain only after all observations.
    for player in root.find_children("*","AudioStreamPlayer",true,false):
        player.stop()
    for player in root.find_children("*","AudioStreamPlayer2D",true,false):
        player.stop()
    for i in range(4):
        OS.delay_msec(20)
        await process_frame
    current_scene=null
    entry.queue_free()
    await process_frame
    await process_frame
    FileAccess.open("res://.godot/__dialogue_results.json",FileAccess.WRITE).store_string(JSON.stringify(rows))
    quit()
"""

# The menu starts an unrelated sound. Provide only a deterministic audio sink.
# Failure to load a dialogue, calculate its lines or show the UI remains fatal.
REPLAY="""
import {readFileSync,realpathSync,statSync} from 'node:fs'
import {isAbsolute,relative,resolve} from 'node:path'
const issues=[],rows=[]
const boot={mode:pkg.packageManifest?'packages':'single',mounts:[],reads:0,bytes:0}
const payload=realpathSync(payloadRoot)
function local(path){
    const file=realpathSync(resolve(payload,path)),name=relative(payload,file)
    if(!name||name.startsWith('..')||isAbsolute(name))throw Error('File outside payload '+path)
    return file
}
function asset(path){
    const file=local(path)
    if(path.startsWith('packs/')&&!boot.mounts.includes(path.split('/')[1]))throw Error('Read before package mount '+path)
    const stat=statSync(file)
    if(!stat.isFile()||!stat.size)throw Error('Invalid payload asset '+path)
    return file
}
const sounds=new Set()
const host={
    async loadImage(key,path=key){asset(path)},
    audio:{
        async load(key,path=key){asset(path);sounds.add(key)},
        release(key){sounds.delete(key)},
        play(key,options){
            if(!sounds.has(key))throw Error('Unloaded audio stream '+key)
            return {position:()=>options.offset,mix(){},stop(){}}
        }
    }
}
let packages
if(pkg.packageManifest){
    const sdk={
        loadSubpackage({name,success}){
            if(!statSync(local('packs/'+name)).isDirectory())throw Error('Missing package '+name)
            boot.mounts.push(name)
            success({})
        },
        getFileSystemManager:()=>({
            readFile({filePath,success}){
                const data=readFileSync(asset(filePath))
                boot.bytes+=data.byteLength
                boot.reads++
                success({data})
            }
        })
    }
    packages=new pkg.PackageManager(pkg.packageManifest,packageHost(host,sdk))
    await packages.start()
    if(!packages.ready())throw Error('Package manager did not finish startup')
}else{
    await Promise.all(pkg.assets.map(key=>host.loadImage(key)))
    await Promise.all(pkg.audioAssets.map(key=>host.audio.load(key)))
}
const game=pkg.createGame(undefined,host.loadImage,{onScriptError:e=>issues.push(e)},host.audio,packages)
const dm=game.tree.singleton('DialogueManager')
for(const [path,title] of chapters){
    const loader=game.tree.resources
    const res=packages?await loader.preload(path):loader.load(path),lines=[],checkpoints=[]
    let key=title
    for(let i=0;i<=256;i++){
        const line=dm.get_next_dialogue_line(res,key)
        if(line===null)break
        if(i===256||typeof line?.id!=='string'||line.responses.length)throw Error('Expected a linear dialogue line')
        lines.push([line.id,line.type,line.next_id,line.character,line.text,line.responses.length,line.tags.length])
        key=line.next_id
    }
    if(!lines.length)throw Error('Expected one or more lines')
    const item=dm.show_dialogue_balloon(res,title)
    for(const line of lines){
        for(let k=0;k<600&&!item.is_waiting_for_input;k++)game.tree.process(1/60)
        if(!item.is_waiting_for_input||!item.dialogue_line)throw Error('Did not reach input at '+path+'/'+line[0])
        const label=item.dialogue_label,d=item.dialogue_line
        checkpoints.push([d.id,d.next_id,item.character_label.text,label.text,label.is_typing,
                          label.visible_characters,label.get_total_character_count(),item.balloon.visible])
        item.next(d.next_id)
    }
    if(!item.is_queued_for_deletion())throw Error('Balloon was not queued for deletion')
    game.tree.process(1/60)
    game.tree.process(1/60)
    if(item.is_inside_tree())throw Error('Expected balloon removal')
    if(packages)loader.release(path)
    rows.push([[path,title],lines,checkpoints])
}
if(issues.length)throw Error(JSON.stringify(issues.slice(0,3)))
packages?.dispose()
console.log('__GDMINI_DIALOGUE__'+JSON.stringify({rows,boot}))
"""

def run(project,module,dest,imported=False,import_settings=None):
    project=project.resolve();module=module.resolve();dest=dest.resolve()
    if dest.is_relative_to(project) or dest.is_relative_to(module.parent):
        raise ValueError('Keep test output separate from both source and payload')
    if not (project/'project.godot').is_file() or not module.is_file():
        raise ValueError('Expected a trusted Godot project and module payload')
    ir=read(module.parent.parent/'report'/'linked.json')
    paths=sorted(p for p in ir['catalog'] if p.endswith('.dialogue'))
    if not paths:raise ValueError('No linked Dialogue Manager resources')
    for path in paths:
        if not path.startswith('res://') or not (project/path[6:]).resolve().is_relative_to(project):
            raise ValueError('Dialogue outside the project')
    dest.mkdir(parents=True,exist_ok=False)
    with tempfile.TemporaryDirectory(dir=dest) as temp:
        src=Path(temp)/'copy'
        stage(project,src,trusted_plugins=True)
        if imported:
            cache=project/'.godot'
            if not (cache/'imported').is_dir():raise ValueError('Expected a prepared import cache')
            def checked(directory,names):
                for name in names:
                    child=Path(directory)/name
                    if child.is_symlink() or getattr(child,'is_junction',lambda:False)():
                        raise ValueError('Import cache must not contain links')
                return set()
            if cache.resolve()!=cache:raise ValueError('Import cache must be local')
            shutil.copytree(cache,src/'.godot',ignore=checked)
        else:import_assets(src,dest/'editor',import_settings)
        target=src/'.godot/__dialogue_results.json'
        if target.exists() or (src/'__cases.json').exists() or (src/'__dialogue_test.gd').exists():
            raise ValueError('Reserved playback test path already exists')
        save(src/'__cases.json',paths)
        (src/'__dialogue_test.gd').write_text(DRIVER,'utf8')
        invoke(STOCK,src,dest/'oracle',['--script','res://__dialogue_test.gd','--fixed-fps','60','--quit-after','18000'])
        expected=read(target)
        save(dest/'official.json',expected)
    chapters=[row[0] for row in expected]
    assert {pair[0] for pair in chapters}==set(paths)
    transport=Path(__file__).resolve().parents[1]/'hosts/packages.mjs'
    driver=('import * as pkg from '+json.dumps(module.as_uri())+';\n'
            'import {packageHost} from '+json.dumps(transport.as_uri())+';\n'
            'const payloadRoot='+json.dumps(str(module.parent))+';\n'
            'const chapters='+json.dumps(chapters)+';\n'+REPLAY)
    proc=subprocess.run(['node','--input-type=module'],input=driver.encode('utf8'),capture_output=True,timeout=75)
    (dest/'node.log').write_bytes(proc.stdout+proc.stderr)
    proc.check_returncode()
    results=[l.removeprefix('__GDMINI_DIALOGUE__') for l in proc.stdout.decode('utf8').splitlines() if l.startswith('__GDMINI_DIALOGUE__')]
    if len(results)!=1:raise AssertionError('Expected one playback result')
    result=json.loads(results[0])
    got=result['rows'];boot=result['boot']
    manifest=ir.get('package_manifest')
    if manifest:
        assert boot['mode']=='packages'
        assert set(manifest.get('startup',())).issubset(boot['mounts']),boot
        assert boot['reads']>=len(manifest['packages']['main']['assets']),boot
    else:assert boot['mode']=='single' and not boot['mounts']
    save(dest/'js.json',got)
    save(dest/'boot.json',boot)
    compare(got,expected)
    for _,lines,points in got:
        assert len(points)==len(lines)>0
        assert all(point[0]==line[0] and point[4] is False and point[5]==point[6] and point[7] is True
                   for line,point in zip(lines,points))
    count=sum(len(r[1]) for r in expected)
    summary=dict(status='pass',reference=PIN['editor_version'],chapters=len(chapters),resources=len(paths),boot=boot,
                 lines=count,balloon_checkpoints=count,releases=len(chapters),events=2*count+len(chapters),
                 module_hash=sha(module.read_bytes()),source_hashes={p:sha((project/p[6:]).read_bytes()) for p in paths},
                 scope='Linear Dialogue Manager chapters, script next(), input readiness and release. No audio, pointer or pixel comparison.')
    save(dest/'summary.json',summary)
    print('PASS',len(paths),'resources,',len(chapters),'chapters,',count,'lines and',count,'input checkpoints')
    return summary

if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--trusted-project',required=True,type=Path,help='Execute scripts and active plugins of the reviewed project in a disposable copy')
    parser.add_argument('--module',required=True,type=Path,help='CLI module export, e.g. out/payload/game.mjs')
    parser.add_argument('--out',required=True,type=Path)
    parser.add_argument('--imported',action='store_true',help='Copy an already prepared Godot import cache instead of importing a fresh copy')
    parser.add_argument('--import-settings',type=Path)
    args=parser.parse_args()
    run(args.trusted_project,args.module,args.out,args.imported,args.import_settings)
