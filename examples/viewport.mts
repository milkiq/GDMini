// A standalone TypeScript game. No scene file, generated code or browser globals.
import {
  Camera2D, CanvasLayer, ColorRect, Game, InputEventScreenTouch, Node2D,
  Polygon2D, Vector2, Viewport2D, ViewportMapping
} from '@gdmini/engine2d'

class Counter extends ColorRect {
  hits = 0
  override _gui_input(event: InputEventScreenTouch) {
    if (event.pressed && event.position.x === 12 && event.position.y === 8) this.hits++
    this.accept_event()
  }
}

const v = (x: number, y: number) => new Vector2(x, y)
const world = new Node2D()
const lens = new Camera2D()
lens.position = v(100, 60)
lens.zoom = v(2, 2)
world.add_child(lens)
const diamond = new Polygon2D()
diamond.position = v(108, 64)
diamond.polygon = [v(-4, 0), v(0, -4), v(4, 0), v(0, 4)]
world.add_child(diamond)
const hud = new CanvasLayer()
world.add_child(hud)
const counter = new Counter()
counter.position = v(16, 12)
counter.size = v(24, 16)
hud.add_child(counter)

const view = new Viewport2D(256, 144, 'nearest')
const game = new Game(world, 60, {viewport: view})
const screen = new ViewportMapping(256, 144, 960, 432, 'keep')
const rect = {left: 10, top: 20, width: 640, height: 288}
function tap(x: number, y: number) {
  const p = screen.fromClient(x, y, rect)
  for (const down of [true, false]) {
    game.tree.inputEvent(new InputEventScreenTouch(p, 1, down))
  }
}

const [target, label] = game.frame(0)
if (target.transform[4] !== 144 || target.transform[5] !== 80) throw Error('Camera')
if (label.transform[4] !== 16 || label.transform[5] !== 12) throw Error('HUD')
tap(130, 60) // logical (28,20), inside the button
tap(20, 60)  // left letterbox
lens.translate(v(8, 4))
const [moved] = game.frame(1 / 60)
if (moved.transform[4] !== 128 || moved.transform[5] !== 72) throw Error('Follow')
tap(130, 60)
if (counter.hits !== 2) throw Error('HUD hit testing')
const local = diamond.make_canvas_position_local(screen.fromClient(330, 164, rect))
if (local.x !== 0 || local.y !== 0) throw Error('Local coordinates')
console.log('TypeScript viewport consumer passed')
