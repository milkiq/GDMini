import { CharacterBody2D, EmptySpace2D, Game, Vector2 } from '@gdmini/engine2d'
class Player extends CharacterBody2D {
  override _physics_process(_delta: number) {
    this.velocity = new Vector2(60, 0)
    this.move_and_slide()
  }
}
const player = new Player()
const game = new Game(player, 60, { motion: new EmptySpace2D() })
game.tree.physicsStep()
if (player.position.x !== 1) throw new Error('Unexpected displacement')
console.log('TypeScript consumer passed')
