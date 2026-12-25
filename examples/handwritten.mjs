// A consumer of the public library. No importer, script compiler or scene file.
import {Game, CharacterBody2D, Vector2, EmptySpace2D, Polygon2D, Color, Signal} from '@gdmini/engine2d'

export class Glider extends CharacterBody2D {
  reached=new Signal()
  destination=new Vector2(340,110)
  _input(event){
    if(event.pressed)this.destination=event.position
  }
  _physics_process(delta){
    const d=this.destination.minus(this.position)
    if(d.length()<0.01)return
    const travel=Math.min(210,d.length()/delta)
    this.velocity=d.normalized().times(travel)
    this.rotation=Math.atan2(d.y,d.x)
    this.move_and_slide()
    if(this.destination.minus(this.position).length()<0.01)this.reached.emit()
  }
}
export function createGame(){
  const player=new Glider(), icon=new Polygon2D()
  player.name='Glider';player.position=new Vector2(70,110)
  icon.polygon=[[18,0],[-12,-11],[-7,0],[-12,11]].map(p=>new Vector2(...p))
  icon.color=new Color(.15,.87,.69)
  player.reached.connect(()=>{icon.color=icon.color.r<.5 ? new Color(1,.7,.2):new Color(.15,.87,.69)})
  player.add_child(icon)
  return new Game(player,60,{motion:new EmptySpace2D()})
}
