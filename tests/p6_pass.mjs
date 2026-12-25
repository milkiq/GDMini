import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'

const api=await import(pathToFileURL(resolve(process.env.GDMINI_DIST??'dist','index.js')))
const {Game,Viewport2D,Control,TextureRect,Button,Vector2,InputEventMouseButton,
  InputEventMouseMotion,InputEventScreenTouch,InputEventScreenDrag}=api
const base=resolve(process.argv[2],'probe')
const cases=JSON.parse(readFileSync(resolve(base,'actions.json'),'utf8'))
const expected=JSON.parse(readFileSync(resolve(base,'.godot/propagation.json'),'utf8'))
const rows=[]
for(const [name,filter,steps] of cases){
  const screen=new Control(),button=new Button(),image=new TextureRect(),actions=[],slices=[]
  screen.size=new Vector2(256,144)
  button.name='Owner';button.position=new Vector2(8,8);button.size=new Vector2(8,8)
  image.position=new Vector2(30,0);image.size=new Vector2(82,30);image.mouse_filter=filter
  button.add_child(image);screen.add_child(button)
  const game=new Game(screen,60,{viewport:new Viewport2D(256,144)})
  button.button_down.connect(()=>actions.push('down'))
  button.button_up.connect(()=>actions.push('up'))
  button.pressed.connect(()=>actions.push('pressed'))
  for(const [kind,x,y,pressed] of steps){
    const p=new Vector2(x,y)
    const event=kind==='move'?new InputEventMouseMotion(p,new Vector2(),pressed):
      kind==='mouse'?new InputEventMouseButton(p,1,!!pressed):
      kind==='drag'?new InputEventScreenDrag(p,1,new Vector2(12,3)):
      new InputEventScreenTouch(p,1,!!pressed)
    game.tree.inputEvent(event)
    slices.push([kind,button.button_pressed,actions.splice(0)])
  }
  rows.push([name,slices])
}
assert.deepEqual(rows,expected)
assert.deepEqual(rows[0][1][2][2],['pressed','up'])
console.log(cases.length+' nested GUI routes matched native press, motion and release behavior.')
