// Handwritten consumer. No project files or generated GDScript needed.
import {
  ActionState, Area2D, CollisionShape2D, Game, InputMap, Node2D,
  RandomStream, RectangleShape2D, Vector2
} from '@gdmini/engine2d'

const root = new Node2D()
const bounds = new RectangleShape2D(new Vector2(8, 8))
function sensor(layer: number, mask: number) {
  const node = new Area2D()
  const hit = new CollisionShape2D()
  hit.shape = bounds
  node.collision_layer = layer
  node.collision_mask = mask
  node.add_child(hit)
  root.add_child(node)
  return node
}
const gate = sensor(1, 2)
const parcel = sensor(2, 0)
parcel.position = new Vector2(16, 0)
const events: string[] = []
gate.area_entered.connect((other: Area2D) => {
  if (other !== parcel || !gate.overlaps_area(other)) throw Error('Wrong peer')
  events.push('in')
})
gate.area_exited.connect((other: Area2D) => {
  if (other !== parcel || gate.overlaps_area(other)) throw Error('Expired peer')
  events.push('out')
})
parcel.area_entered.connect(() => { throw Error('One-way filter') })

const input = new ActionState(new InputMap({
  left: {deadzone: 0.5, events: [{kind: 'axis', axis: 0, direction: -1, device: 0}]}
}))
const game = new Game(root, 60, {input})
game.frame(1 / 60)
input.joyMotion(0, 0, -0.75)
parcel.translate(new Vector2(-16 * input.get_action_strength('left'), 0))
game.frame(1 / 60) // detection at the edge
if (gate.has_overlapping_areas()) throw Error('Contact delivered early')
game.frame(1 / 60) // notification before the next physics callback
if (gate.get_overlapping_areas()[0] !== parcel) throw Error('Missing contact')
parcel.translate(new Vector2(1, 0))
game.frame(1 / 60)
game.frame(1 / 60)
if (events.join(',') !== 'in,out') throw Error('Contact delivery order')
const a = new RandomStream(101), b = new RandomStream(101)
if (a.randf() !== b.randf()) throw Error('Seed isolation')
console.log('TypeScript area consumer passed')
