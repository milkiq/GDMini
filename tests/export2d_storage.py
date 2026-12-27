"""Check save-path guards, then optionally compile and replay an isolated stock project."""
import os
import subprocess
from tempfile import TemporaryDirectory
from types import SimpleNamespace
from p5_shared import HOME,Path,sys,extract,link,save
from emit import compile_js
from native_calls import static_call
from source import Unsupported,invoke,STOCK


def portable():
    used=set()
    reg=SimpleNamespace(resource_scope=None,uses={},use=lambda *_:None,member=lambda *_:None,
        feature=lambda key,*_:used.add(key),
        static_methods={('FileAccess',name):dict(hash=1,arguments=[{}]*count)
                        for name,count in [('open',2),('get_file_as_string',1),('file_exists',1)]})
    def literal(text):return dict(kind='literal',type='String',value=text)
    def call(method,path,flags=None):
        event=dict(op='write_call_native_static',method=method,**{'class':'FileAccess'})
        args=[literal(path) if isinstance(path,str) else path]
        if flags is not None:args.append(dict(kind='literal',type='int',value=flags) if type(flags) is int else flags)
        return static_call(reg,event,args,'res://entry.gd:1','res://entry.gd','save')
    def rejected(code,*args):
        try:call(*args)
        except Unsupported as err:assert err.issue['code']==code,err
        else:raise AssertionError(args)
    for method in ['file_exists','get_file_as_string','open']:
        result=call(method,'user://run_1.a-2.json',1 if method=='open' else None)
        assert result.get('user_file') and not result.get('data_files')
        for name in ['','./save','../save','a//b','a/../b','a\\b','a..b','hidden.','.cfg','C:save','x\n','a'*97]:
            rejected('FILE_PATH',method,'user://'+name,1 if method=='open' else None)
    assert used=={'user_storage'}
    assert call('open','user://save.json',2)['user_file']
    for flags in [1,2,3,7]:
        assert call('open','user://玩家/slot-1.bin',flags)['user_file']
    for flags in [0,4,5,6,dict(kind='arg',type='int',id=1)]:
        rejected('FILE_MODE','open','user://save.json',flags)
    rejected('FILE_MODE','open','res://save.json',2)
    rejected('FILE_MODE','open',dict(kind='arg',type='String',id=0),2)
    rejected('FILE_SCOPE','get_file_as_string',dict(kind='arg',type='String',id=0))
    print('PASS user save slot mode, inventory and literal name guards')


SCRIPT='''extends Node
const PATH := "user://save.json"
func save_run():
    var file := FileAccess.open(PATH, FileAccess.WRITE)
    if file == null:
        return false
    var ok := file.store_string(JSON.stringify({"streak": 7, "name": "示例😀"}))
    file.close()
    return ok

func read_run():
    if not FileAccess.file_exists(PATH):
        return []
    var parsed: Variant = JSON.parse_string(FileAccess.get_file_as_string(PATH))
    if parsed is Dictionary:
        var file := FileAccess.open(PATH, FileAccess.READ)
        var count := file.get_length()
        file.close()
        return [parsed.get("streak", 0), parsed.get("name", ""), count]
    return []

func device():
    Input.vibrate_handheld(20)
    return [DisplayServer.get_display_safe_area().position.y, DisplayServer.screen_get_dpi()]
'''


def integration(work):
    project=work/'project'
    project.mkdir()
    (project/'project.godot').write_text('''config_version=5
[application]
config/name="Storage test"
run/main_scene="res://entry.tscn"
[gdmini]
audio/sync_looping_audio=true
''','utf8')
    (project/'entry.tscn').write_text('''[gd_scene format=3]
[ext_resource type="Script" path="res://entry.gd" id="1"]
[node name="Root" type="Node"]
script = ExtResource("1")
''','utf8')
    (project/'entry.gd').write_text(SCRIPT,'utf8')
    raw,events,issues=extract(project)
    assert not issues,issues
    ir,_,issues=link(project,raw,events)
    assert not issues,issues
    assert not ir.get('data_files')
    assert 'user_storage' in {v['id'] for v in ir['features']}
    assert ir['project']['storage_namespace']=='Storage test'
    assert ir['project']['sync_looping_audio'] is True
    save(work/'linked.json',ir)
    (work/'generated.mjs').write_text(compile_js(ir),'utf8')
    (project/'probe.gd').write_text('''extends SceneTree
func _initialize():
    var n = load("res://entry.tscn").instantiate()
    var rows = [n.read_run(), n.save_run(), n.read_run()]
    var out = FileAccess.open("res://native.json", FileAccess.WRITE)
    out.store_string(JSON.stringify(rows))
    out.close()
    n.free()
    quit()
''','utf8')
    invoke(STOCK,project,work/'profile',['--script','res://probe.gd','--quit-after','4'])
    subprocess.run(['node',HOME/'tests/export2d_storage.mjs',work],cwd=HOME,check=True,timeout=60)


if __name__=='__main__':
    portable()
    if '--godot' in sys.argv:
        (HOME/'.work').mkdir(exist_ok=True)
        with TemporaryDirectory(prefix='export2d-audio-storage-',dir=HOME/'.work') as folder:
            os.environ['GDMINI_TEMP']=folder
            integration(Path(folder))
