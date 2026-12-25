import {Control,Game,HBoxContainer,VBoxContainer,Node,Vector2} from '@gdmini/engine2d'
import fs from 'node:fs'
const cases=JSON.parse(fs.readFileSync(process.argv[2]))
const root=new Node()
const boxes=cases.map(item=>{
  const box=item.vertical?new VBoxContainer():new HBoxContainer()
  box.alignment=item.align
  box.reverse_sort=item.reverse
  box.gdmini_ui={separation:item.gap}
  box.size=new Vector2(item.w,item.h)
  for(const spec of item.entries){
    const child=new Control()
    child.custom_minimum_size=new Vector2(spec.x,spec.y)
    child.size_flags_horizontal=spec.h
    child.size_flags_vertical=spec.v
    child.size_flags_stretch_ratio=spec.ratio
    box.add_child(child)
  }
  root.add_child(box)
  return box
})
const game=new Game(root)
const rectangle=c=>[c.position.x,c.position.y,c.size.x,c.size.y]
const output=[]
for(const action of ['mounted','hidden','stretched']){
  if(action!=='mounted')for(const box of boxes){
    if(action==='hidden')box.get_child(0).hide()
    else{
      box.get_child(0).show()
      box.get_child(0).size_flags_stretch_ratio=1.5
      box.reverse_sort=!box.reverse_sort
      box.size=new Vector2(203,125)
    }
  }
  game.frame(0)
  output.push(boxes.map(box=>{
    const min=box.get_minimum_size()
    return [[min.x,min.y],rectangle(box),...box.get_children().map(c=>c.visible?rectangle(c):null)]
  }))
}
console.log(JSON.stringify(output))
