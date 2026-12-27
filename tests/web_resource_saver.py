"""Data-only .tres save slots. Read each implementation's files in the other one."""
import json
import os
import shutil
import tempfile

from p5_shared import HOME, TESTS, Path, oracle, replay, compare
from web_values import PROBE, DRIVER
from cli import project_build
from source import toolcheck, Unsupported
from saved_resources import link_slots

ITEM = r'''class_name SaveData
extends Resource
@export var active := true
@export var points: int = 10
@export var text := "hi"
@export var pos: Vector2 = Vector2(1, 2)
@export var stage: Array[int] = [1,2]
@export var bag: Dictionary = {}
@export var binary: PackedByteArray = PackedByteArray()
@export_storage var id: int = 0
var session: int = 123
'''
MAIN = r'''extends Node

const SLOT = "user://run.tres"

func save_case() -> Array:
    var item := SaveData.new()
    item.active = false
    item.points = 51
    item.text = "line 1\nline 2 with \"quotes\""
    item.pos = Vector2(9,13)
    item.stage.append(5)
    item.bag = {"hello": "world","hp":23,"color": Color.RED, "list":[1,2,3]}
    item.binary = PackedByteArray([1,2,20,255])
    item.id = 49
    item.resource_name = "Game"
    item.session = 57
    var status := ResourceSaver.save(item, SLOT)
    return [status, item.resource_path, FileAccess.file_exists(SLOT), ResourceLoader.has_cached(SLOT),
        ResourceLoader.exists(SLOT), ResourceLoader.get_resource_type(SLOT)]

func read_case() -> Array:
    var a := ResourceLoader.load(SLOT) as SaveData
    var b := load(SLOT) as SaveData
    var c := ResourceLoader.load(SLOT, "", ResourceLoader.CACHE_MODE_IGNORE) as SaveData
    return [a.active, a.resource_name, a.points, a.text, a.pos, a.stage, a.bag["hp"], a.bag["color"],
        a.bag["list"], a.binary, a.id, a.session, a.resource_path, a.get_script() == SaveData,
        a == b, c == a, c.resource_path, c.points, ResourceLoader.get_cached_ref(SLOT) == a,
        ResourceLoader.has_cached(SLOT)]

func read_text() -> String:
    return FileAccess.get_file_as_string(SLOT)

func import_text(text: String) -> bool:
    var file := FileAccess.open(SLOT,FileAccess.WRITE)
    if not file:
        return false
    file.store_string(text)
    file.close()
    return true

func valid() -> bool:
    return ResourceLoader.load(SLOT,"",ResourceLoader.CACHE_MODE_IGNORE) != null
'''


def calls(*rows):
    return json.dumps(rows, ensure_ascii=False)


def contract():
    def mock(path,script='res://progress.gd',field='int',flags='0'):
        raw={'scripts':{script:{'base':'Resource','exports':['points'],'field_types':{'points':field}}}}
        events=[dict(op='add_or_get_constant',out=0,constant={'t':'String','v':path}),
                dict(op='add_or_get_constant',out=1,constant={'t':'int','v':flags}),
                dict(op='write_call_method_bind',method={'class':'ResourceSaver','name':'save'},
                     arguments=[dict(t='script:'+script,m='local'),dict(m='const',i=0),dict(m='const',i=1)])]
        return raw,dict(path='res://main.gd',events=events)
    valid='user://a.tres'
    raw,row=mock(valid)
    assert link_slots(raw,[row])[valid][1]=='res://progress.gd'
    for key,code,field,flags in [('res://a.tres','SAVE_PATH','int','0'),('user://../a.tres','FILE_PATH','int','0'),
                                 ('user://a.res','SAVE_PATH','int','0'),(valid,'SAVE_FLAGS','int','32'),
                                 (valid,'SAVE_FIELD','Object','0'),(valid,'SAVE_FIELD','Callable','0')]:
        spec,rec=mock(key,field=field,flags=flags)
        try:
            link_slots(spec,[rec])
        except Unsupported as error:
            assert error.issue['code']==code,error.issue
        else:raise AssertionError(code)
    load=dict(path='res://read.gd',events=[row['events'][0],
              dict(op='write_call_gdscript_utility',function='load',arguments=[dict(m='const',i=0)])])
    try:link_slots(raw,[load])
    except Unsupported as error:assert error.issue['code']=='SAVE_UNBOUND'
    else:raise AssertionError('no bound script')
    print('PASS 7 closed save-slot guards')


def run(work):
    project = work / 'project'
    project.mkdir()
    shutil.copy(TESTS / 'web_services/project.godot', project)
    scene = (TESTS / 'web_services/main.tscn').read_text('utf8').partition('[node name="API"')[0]
    (project / 'main.tscn').write_text(scene, 'utf8')
    (project / 'main.gd').write_text(MAIN, 'utf8')
    (project / 'item.gd').write_text(ITEM, 'utf8')
    write = calls(['save_case',[]],['read_case',[]],['read_text',[]])
    reference = oracle(project, PROBE.replace('CALLS',write))
    native = reference[2]
    assert reference[0][0] == 0 and 'script = ExtResource' in native, reference
    for renderer in ('webgl2', 'webgl3d'):
        dest = work / renderer
        result = project_build(project, dest, 'module', renderer=renderer, single_package=True)
        assert result['status'] == 'built', result.get('issues',result)
        path = dest / 'payload/game.mjs'
        saved = replay(path, DRIVER.replace('CALLS',write))
        compare(saved[:2], reference[:2], renderer)
        assert 'session =' not in saved[2]
        read = lambda text: calls(['import_text',[text]],['read_case',[]])
        from_native = replay(path,DRIVER.replace('CALLS',read(native)))
        compare(from_native,[True,reference[1]],renderer+' native to JS')
        from_js = oracle(project, PROBE.replace('CALLS',read(saved[2])))
        compare(from_js,[True,reference[1]],renderer+' JS to native')
        invalid = [native.replace('item.gd','main.gd'), native+'\nextra = 1\n',
                   native.replace('script = ExtResource','script = Object'),
                   native.replace('points = 51','points = "wrong"'),
                   native+'\n__proto__ = {}\n', native+'\n[other]\npoints = 9',
                   native.replace('points = 51','points = 51\npoints = 52')]
        probes = calls(*(command for value in invalid for command in (['import_text',[value]],['valid',[]])))
        assert replay(path,DRIVER.replace('CALLS',probes)) == [True,False]*len(invalid)
        print('PASS',renderer,'native and exported ResourceSaver interchange,',len(invalid),'malformed save rejections')


if __name__ == '__main__':
    contract()
    toolcheck()
    (HOME / '.work').mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory(prefix='web-saver-',dir=HOME / '.work') as folder:
        os.environ['GDMINI_TEMP']=folder
        run(Path(folder))
