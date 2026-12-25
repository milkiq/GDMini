// A typed engine consumer. No editor, generated code, DOM or platform globals.
import {
  ActionState, Game, InputMap, Node, Node2D, ProjectTree, ResourceLoader, Vector2
} from '@gdmini/engine2d'

class Rounds extends Node { count = 0 }

function createSession() {
  const bindings = new InputMap({ start: { events: [{kind:'key', physical:32}] } })
  const input = new ActionState(bindings)
  const rounds = new Rounds()
  class Menu extends Node2D {
    override _physics_process() {
      if (input.is_action_just_pressed('start')) tree.change_scene_to_file('uid://room')
    }
  }
  class Room extends Node2D {
    override _ready() {
      rounds.count++
      this.position = new Vector2(rounds.count * 8, 0)
    }
  }
  const catalog = new ResourceLoader({
    'res://menu.tscn': {kind:'PackedScene', create:() => new Menu()},
    'res://room.tscn': {kind:'PackedScene', create:() => new Room()}
  }, {'uid://room':'res://room.tscn'})
  const tree = new ProjectTree(catalog, 60, {input})
  const root = tree.prepare('res://menu.tscn', [
    {name:'Rounds', singleton:true, create:() => rounds}
  ])
  const game = new Game(root, 60, tree.services, tree)
  return {game, tree, input, rounds}
}

const active = createSession()
const untouched = createSession()
active.input.key(32, 32, true)
active.game.frame(1/60)
const first = active.tree.current_scene
if (!(first instanceof Node2D) || first.position.x !== 8) throw Error('Transition failed')
active.tree.reload_current_scene()
active.game.frame(1/60)
if (active.tree.current_scene === first || active.rounds.count !== 2) throw Error('Reload failed')
if (untouched.rounds.count !== 0) throw Error('Shared state across games')
console.log('TypeScript project consumer passed')
