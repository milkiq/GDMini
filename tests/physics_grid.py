"""Collision queries against authored and edited GridMap cells."""
import json
from pathlib import Path
import subprocess
import tempfile

from physics3d import compare, project_build, source
from spatial_grid import fixture


def grid_scene(game):
    fixture(game)
    palette = game / 'palette.tres'
    palette.write_text(palette.read_text('utf8').replace('[resource]', '''[sub_resource type="BoxShape3D" id="Block"]
size = Vector3(1.4,0.6,0.5)
[sub_resource type="SphereShape3D" id="Orb"]
radius = 0.35
[resource]''') + '''
item/2/shapes = [SubResource("Block"), Transform3D(1,0,0,0,1,0,0,0,1,0,0,0.15)]
item/5/shapes = [SubResource("Orb"), Transform3D(1,0,0,0,1,0,0,0,1,0,0,0.25)]''', 'utf8')
    scene = game / 'main.tscn'
    scene.write_text(scene.read_text('utf8').replace('[node name="Lab"',
        '[sub_resource type="SphereShape3D" id="Foot"]\nradius = 0.2\n[node name="Lab"')
        .replace('cell_center_z = false','''cell_center_z = false
position = Vector3(5,2,1)
collision_layer = 8''') + '''
[node name="Hero" type="CharacterBody3D" parent="."]
position = Vector3(-10,2,3)
collision_layer = 2
collision_mask = 8
[node name="Shape" type="CollisionShape3D" parent="Hero"]
shape = SubResource("Foot")
''', 'utf8')
    (game / 'lab.gd').write_text('''extends Node3D
@onready var board: GridMap = $Board
@onready var actor: CharacterBody3D = $Hero
var trace: Array = []
var groups: Array = []
var tick := 0

func cell_query(x: int, mask: int):
    var origin := board.to_global(board.map_to_local(Vector3i(x,0,0)))
    return PhysicsRayQueryParameters3D.create(origin + Vector3(0,0,3), origin - Vector3(0,0,3), mask)

func sections(mask: int):
    var state := get_world_3d().direct_space_state
    var b_query: PhysicsRayQueryParameters3D = cell_query(1,mask)
    var c_query: PhysicsRayQueryParameters3D = cell_query(3,mask)
    var a := state.intersect_ray(cell_query(0,mask))
    var b := state.intersect_ray(b_query)
    var c := state.intersect_ray(c_query)
    var target: RID = a.rid
    var out := PhysicsIntersectRayResult3D.new()
    var found := state.intersect_ray_into(c_query, out)
    b_query.exclude = [target]
    c_query.exclude = [target]
    actor.collision_mask = mask
    var move := PhysicsTestMotionParameters3D.new()
    move.from = Transform3D(Basis(),c_query.from)
    move.motion = c_query.to - c_query.from
    var contact := PhysicsTestMotionResult3D.new()
    var collision := PhysicsServer3D.body_test_motion(actor.get_rid(), move, contact)
    move.exclude_bodies = [target]
    groups.append([tick, target == b.rid, target == c.rid, a.shape, b.shape, c.shape,
        state.intersect_ray(b_query).is_empty(), state.intersect_ray(c_query).is_empty(),
        found, out.get_collider_rid() == c.rid, collision, contact.get_collider_rid() == c.rid,
        PhysicsServer3D.body_test_motion(actor.get_rid(), move)])

func inspect(cell: Vector3i, mask: int, offset: float):
    var state := get_world_3d().direct_space_state
    var origin := board.to_global(board.map_to_local(cell)) + Vector3(offset, 0, 0)
    var query := PhysicsRayQueryParameters3D.create(origin + Vector3(0,0,3), origin - Vector3(0,0,3), mask)
    var hit := state.intersect_ray(query)
    if hit.is_empty():
        trace.append([tick, false])
    else:
        var rid: RID = hit.rid
        query.exclude = [rid]
        trace.append([tick, true, hit.collider == board, rid.is_valid(), hit.position.z, hit.normal.z,
            state.intersect_ray(query).is_empty()])

func motion():
    var origin := Transform3D(Basis(), Vector3(4,3,5))
    var collision := KinematicCollision3D.new()
    if actor.test_move(origin, Vector3(0,0,-8), collision):
        trace.append([tick, collision.get_collider() == board, collision.get_normal().z,
            collision.get_collider_rid().is_valid()])
    else:
        trace.append([tick, false])

func _physics_process(_delta: float):
    tick += 1
    if tick == 2:
        inspect(Vector3i(-1,0,0), 8, 0)
        inspect(Vector3i(-1,0,0), 1, 0)
        inspect(Vector3i(-1,-1,0), 8, 0)
        inspect(Vector3i(0,0,0), 8, 0.55)
        inspect(Vector3i(-1,0,0), 8, 0.55)
        inspect(Vector3i(3,0,0), 8, 0)
        motion()
        board.set_cell_item(Vector3i(-1,0,0), GridMap.INVALID_CELL_ITEM)
        board.set_cell_item(Vector3i(3,0,0), 5)
    if tick == 4:
        inspect(Vector3i(-1,0,0), 8, 0)
        inspect(Vector3i(3,0,0), 8, 0)
        motion()
        sections(8)
        board.cell_scale = 1.5
        board.cell_octant_size = 2
        board.collision_layer = 4
    if tick == 6:
        inspect(Vector3i(1,0,0), 8, 0)
        inspect(Vector3i(1,0,0), 4, 0)
        inspect(Vector3i(3,0,0), 4, 0)
        sections(4)
        board.clear()
    if tick == 8:
        inspect(Vector3i(3,0,0), 4, 0)
        trace.append(groups[0])
        trace.append(groups[1])
        print("GRID ", JSON.stringify(trace))
''', 'utf8')


def run(folder):
    game = folder / 'game'
    grid_scene(game)
    native = folder / 'native'
    source.stage(game, native)
    source.import_assets(native, folder / 'profile', None)
    lines = source.invoke(source.STOCK, native, folder / 'profile', ['--fixed-fps','60','--quit-after','10'])
    rows = [json.loads(line[5:]) for line in lines.splitlines() if line.startswith('GRID ')]
    assert len(rows) == 1, lines[-1400:]
    expected = rows[0]
    assert len(expected) == 16 and expected[0][1:4] == [True,True,True], expected
    assert expected[6][1] and not expected[7][1] and not expected[9][1] and not expected[13][1], expected
    assert expected[-2][1:3] == [True,True] and expected[-1][1:3] == [True,False], expected[-2:]
    output = folder / 'export'
    result = project_build(game, output, 'module', renderer='webgl3d')
    assert result['status'] == 'built', result['issues']
    assert 'dist/spatial/physics-grid.js' in result['modules']
    node = subprocess.run(['node','--input-type=module','-e', """
      import {pathToFileURL} from 'node:url'
      const {createGame}=await import(pathToFileURL(process.argv[1]))
      const game=createGame({log(level,prefix,text){
        if(level!=='log'||prefix!=='GRID ')throw Error(JSON.stringify([level,prefix,text]))
        console.log(text)
      }}).startGame()
      for(let i=0;i<10;i++)game.step(1/60)
    """, output / 'payload/game.mjs'], capture_output=True, timeout=45)
    assert node.returncode == 0, node.stderr.decode('utf8','replace')[-1300:]
    actual = json.loads(node.stdout)
    count = compare(actual, expected)
    print('PASS', count, 'GridMap fields, transformed shapes, masks, rays, movement, edits and scale')


if __name__ == '__main__':
    source.toolcheck()
    base = source.HOME / '.work'
    base.mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory(prefix='grid-physics-', dir=base) as directory:
        run(Path(directory))
