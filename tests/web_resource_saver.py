"""Read Godot and exported .tres/.res files in both implementations."""
import base64
import json
import os
import re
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
CHILD = '''class_name SaveChild
extends Resource
@export var level := 3
@export var next: SaveChild
var session := 7
'''
PROFILE = '''class_name SaveProfile
extends Resource
@export var first: SaveChild
@export_storage var second: SaveChild
@export var children: Array[SaveChild] = []
@export var by_name: Dictionary[String, SaveChild] = {}
@export var scores: Array[int] = []
@export var coins: int = 0
@export var power: float = 1.0
@export var spawn := Vector2.ZERO
@export var data: Dictionary = {}
@export var bytes: PackedByteArray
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

func slot_path(slot: int) -> String:
    return "user://slot_%02d.tres" % slot

func save_slots(slot: int, score: int) -> Array:
    var p := SaveProfile.new()
    p.resource_name = "冒险"
    p.first = SaveChild.new()
    p.first.level = score
    p.first.resource_name = "hero"
    p.first.session = 99
    p.second = p.first
    p.first.next = SaveChild.new()
    p.first.next.level = score + 1
    p.children.append(p.first)
    p.children.append(null)
    p.children.append(p.first.next)
    p.by_name["player"] = p.second
    p.scores = [score, 123]
    p.coins = 5000000000
    p.power = 0.1
    p.spawn = Vector2(1.25, -9)
    p.data = {"list":[1, 2], "color": Color.RED}
    p.bytes = PackedByteArray([0,255,3])
    p.bytes.resize(67)
    p.bytes[66] = 5
    var path := slot_path(slot)
    var binary := "user://bin_" + str(slot) + ".res"
    var a := ResourceSaver.save(p, path)
    var b := ResourceSaver.save(p, binary, ResourceSaver.FLAG_CHANGE_PATH)
    return [a, b, ResourceLoader.exists(path), ResourceLoader.get_resource_type(binary),
            ResourceLoader.has_cached(path), ResourceLoader.has_cached(binary)]

func snapshot(p: SaveProfile) -> Array:
    return [p.resource_name, p.first.level, p.first.resource_name, p.first.session,
            p.first == p.second, p.first == p.children[0], p.children[1] == null,
            p.first.next == p.children[2], p.first == p.by_name["player"],
            p.first.next.level, p.first.next.next == null, p.first.get_script() == SaveChild,
            p.first.resource_path.begins_with(p.resource_path + "::"), p.first.is_built_in(),
            p.scores, p.coins, p.power, p.spawn, p.data["color"], p.data["list"], p.bytes]

func read_slots(slot: int) -> Array:
    var path := slot_path(slot)
    if not ResourceLoader.exists(path):
        return []
    var a := load(path) as SaveProfile
    var b := ResourceLoader.load("user://slot_%02d.tres" % slot, "Resource") as SaveProfile
    var c := ResourceLoader.load(path, "", ResourceLoader.CACHE_MODE_IGNORE_DEEP) as SaveProfile
    var binary := "user://bin_" + str(slot) + ".res"
    var d := ResourceLoader.load(binary) as SaveProfile
    var deps := ResourceLoader.get_dependencies(binary)
    return [snapshot(a), snapshot(d), a == b, c != a, c.first != a.first, c.first == c.second,
            ResourceLoader.get_cached_ref(path) == a, ResourceLoader.get_cached_ref(binary) == d,
            deps.size(), deps.has("res://child.gd"), deps.has("res://profile.gd"),
            ResourceLoader.get_dependencies(path)]

func save_named(slot: String) -> Array:
    var data := SaveData.new()
    data.points = 85
    var path := "user://named_{slot}.tres".format({"slot":slot})
    var result := ResourceSaver.save(data, path)
    var other := load("user://".path_join("named_%s.tres" % slot)) as SaveData
    return [result, other.points, other.resource_path, ResourceLoader.has_cached(path)]

func export_slots() -> Array:
    return [FileAccess.get_file_as_string("user://slot_01.tres"),
            Marshalls.raw_to_base64(FileAccess.get_file_as_bytes("user://bin_1.res"))]

func import_slots(text: String, data: String) -> bool:
    var f := FileAccess.open("user://slot_01.tres", FileAccess.WRITE)
    f.store_string(text)
    f.close()
    var b := FileAccess.open("user://bin_1.res", FileAccess.WRITE)
    b.store_buffer(Marshalls.base64_to_raw(data))
    b.close()
    return true

func valid_slots() -> Array:
    return [ResourceLoader.load("user://slot_01.tres","",ResourceLoader.CACHE_MODE_IGNORE) != null,
            ResourceLoader.load("user://bin_1.res","",ResourceLoader.CACHE_MODE_IGNORE) != null]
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
                                 ('user://a.tscn','SAVE_PATH','int','0'),(valid,'SAVE_FLAGS','int','32'),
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
    raw,row=mock('user://slot_%d.res')
    row['events'].insert(2,dict(op='write_binary_operator',operator='%',left_operand=dict(m='const',i=0),
                                right_operand=dict(m='arg',i=3,t='int'),target=dict(m='temp',i=1,t='String')))
    row['events'][-1]['arguments'][1]=dict(m='temp',i=1,t='String')
    assert 'user://slot_?.res' in link_slots(raw,[row])
    other,conflict=mock('user://slot_23.res','res://other.gd')
    raw['scripts'].update(other['scripts'])
    try:link_slots(raw,[row,conflict])
    except Unsupported as error:assert error.issue['code']=='SAVE_TYPE'
    else:raise AssertionError('overlapping slot types')
    row['events'][-1]['arguments'][1]=dict(m='arg',i=3,t='String')
    try:link_slots(raw,[row])
    except Unsupported as error:assert error.issue['code']=='SAVE_PATH'
    else:raise AssertionError('unknown path')
    for field,base,code in [('Object','Resource','SAVE_FIELD'),('int','Node','SAVE_FIELD'),
                             ('int','Resource','SAVE_TYPE')]:
        raw,row=mock(valid,field='SaveChild')
        raw['scripts']['res://child.gd']={'base':base,'global_name':'SaveChild',
                'exports':['level'],'field_types':{'level':field}}
        required=dict(path='res://child.gd',events=[dict(op='write_start',function_name='_init'),
                      dict(op='add_parameter',is_optional=False)])
        rows=[row,required] if code=='SAVE_TYPE' else [row]
        try:link_slots(raw,rows)
        except Unsupported as error:assert error.issue['code']==code,error.issue
        else:raise AssertionError('unlinked or unsafe child')
    print('PASS closed save-slot guards, dynamic paths and ambiguous type rejection')


def run(work):
    project = work / 'project'
    project.mkdir()
    shutil.copy(TESTS / 'web_services/project.godot', project)
    scene = (TESTS / 'web_services/main.tscn').read_text('utf8').partition('[node name="API"')[0]
    (project / 'main.tscn').write_text(scene, 'utf8')
    (project / 'main.gd').write_text(MAIN, 'utf8')
    (project / 'item.gd').write_text(ITEM, 'utf8')
    (project / 'child.gd').write_text(CHILD, 'utf8')
    (project / 'profile.gd').write_text(PROFILE, 'utf8')
    write = calls(['save_case',[]],['read_case',[]],['read_text',[]],
                  ['save_slots',[1,42]],['save_slots',[2,17]],['read_slots',[1]],['read_slots',[2]],
                  ['save_named',['玩家']],['export_slots',[]])
    reference = oracle(project, PROBE.replace('CALLS',write))
    native = reference[2]
    assert reference[0][0] == 0 and 'script = ExtResource' in native, reference
    text,binary=reference[-1]
    assert reference[3][:2]==reference[4][:2]==[0,0] and 'SubResource(' in text and 'format=4' in text
    data=base64.b64decode(binary)
    assert data.startswith(b'RSRC') and data.endswith(b'RSRC')
    for renderer in ('webgl2', 'webgl3d'):
        dest = work / renderer
        result = project_build(project, dest, 'module', renderer=renderer, single_package=True)
        assert result['status'] == 'built', result.get('issues',result)
        path = dest / 'payload/game.mjs'
        saved = replay(path, DRIVER.replace('CALLS',write))
        compare(saved[:2], reference[:2], renderer)
        compare(saved[3:-1], reference[3:-1], renderer+' multiple slots')
        assert 'session =' not in saved[2]
        assert 'session =' not in saved[-1][0] and base64.b64decode(saved[-1][1]).startswith(b'RSRC')
        read = lambda rows: calls(['import_text',[rows[2]]],['read_case',[]],['import_slots',rows[-1]],['read_slots',[1]])
        expected=[True,reference[1],True,reference[5]]
        from_native = replay(path,DRIVER.replace('CALLS',read(reference)))
        compare(from_native,expected,renderer+' native to JS')
        from_js = oracle(project, PROBE.replace('CALLS',read(saved)))
        compare(from_js,expected,renderer+' JS to native')
        invalid = [native.replace('item.gd','main.gd'), native+'\nextra = 1\n',
                   native.replace('script = ExtResource','script = Object'),
                   native.replace('points = 51','points = "wrong"'),
                   native+'\n__proto__ = {}\n', native+'\n[other]\npoints = 9',
                   native.replace('points = 51','points = 51\npoints = 52')]
        probes = calls(*(command for value in invalid for command in (['import_text',[value]],['valid',[]])))
        assert replay(path,DRIVER.replace('CALLS',probes)) == [True,False]*len(invalid)
        wrong=[text.replace('child.gd','main.gd'),text.replace('type="Resource"','type="Node"',1),
               re.sub(r'first = SubResource\("[^"]+"\)','first = SubResource("missing")',text),
               text.replace('level = 42','level = "wrong"'),
               text.replace('scores = Array[int]','scores = Array[float]')]
        broken=[data[:-1],data.replace(b'child.gd',b'other.gd'),b'RSCC'+data[4:],
                data[:24]+b'\xff'*4+data[28:],data+b'junk']
        for bad,raw in zip(wrong,broken,strict=True):
            assert bad!=text and raw!=data
            probe=calls(['import_slots',[bad,base64.b64encode(raw).decode()]],['valid_slots',[]])
            assert replay(path,DRIVER.replace('CALLS',probe))==[True,[False,False]]
        print('PASS',renderer,'native .tres/.res, shared typed children, slots and',len(invalid)+2*len(wrong),'bad files')


if __name__ == '__main__':
    contract()
    toolcheck()
    (HOME / '.work').mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory(prefix='web-saver-',dir=HOME / '.work') as folder:
        os.environ['GDMINI_TEMP']=folder
        run(Path(folder))
