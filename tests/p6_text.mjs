import assert from 'node:assert/strict'
import {buildSync} from 'esbuild'
import {readFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import defines from '../build/defines.cjs'

const work=resolve(process.argv[2]),entry=resolve(work,'story.mjs')
const expected=JSON.parse(readFileSync(resolve(work,'input/.godot/rows.json'),'utf8'))
const plan=JSON.parse(readFileSync(resolve(work,'plan.json'),'utf8'))
buildSync({entryPoints:[resolve(work,'book.mjs')],platform:'neutral',format:'esm',target:'es2020',
  alias:{'@gdmini/engine2d':resolve(process.env.GDMINI_DIST??'dist','index.js')},
  minify:true,bundle:true,outfile:entry,define:defines(work,plan,'browser','webgl2')})
const api=await import(pathToFileURL(entry))
const game=api.createGame(),book=game.tree.current_scene
const choices=JSON.parse(readFileSync(resolve(work,'input/.godot/choices.json'),'utf8'))
for(const [index,flag] of [true,false].entries()){
  const button=book.choice(flag)
  button.name='Dynamic'
  for(let step=0;step<3;step++){
    if(step===1)book.add_child(button)
    if(step===2)book.remove_child(button)
    const size=button.get_minimum_size()
    assert.deepEqual([button.text,button.visible,size.x,size.y],choices[3*index+step])
  }
}
const samples=[]
for(const row of expected){
  const [op]=row
  if(op==='step')book.step()
  if(op==='skip')book.skip()
  if(op==='restart')book.visible_ratio=0
  if(op==='half')book.visible_ratio=.5
  game.frame(0)
  const actual=[op,book.get_node('Heading').text,book.get_parsed_text(),book.get_total_character_count(),
    book.visible_characters,book.visible_ratio,book.get_line_count(),book.size.x,book.size.y]
  for(const [i,value] of actual.entries()){
    if(typeof value==='number')assert.ok(Math.abs(row[i]-value)<1e-6,op+' field '+i+': '+value+' expected '+row[i])
    else assert.equal(value,row[i],op+' field '+i)
  }
  const draw=[]
  book.drawCommands([1,0,0,1,0,0],draw)
  const expectedGlyphs=Array.from(row[2]).slice(0,row[4]).filter(c=>c!=='\n').length
  assert.equal(draw.length,expectedGlyphs,op)
  samples.push(draw.map(cmd=>[cmd.texture.source,cmd.offset,cmd.tint]))
}
const final=samples.at(-1)
assert.equal(final.length,5)
assert.ok(final[4][1].y>final[2][1].y)
for(const sample of samples)assert.deepEqual(sample,final.slice(0,sample.length))
const edits=JSON.parse(readFileSync(resolve(work,'input/.godot/edits.json'),'utf8'))
const state=()=>[book.text,book.get_parsed_text(),book.get_total_character_count()]
book.clear()
assert.deepEqual(state(),edits[0])
assert.equal(book.get_total_character_count(),0)
book.append_text('[color=#112233]A[/color]')
book.append_text('𠮷')
assert.equal(book.get_parsed_text(),'A𠮷')
assert.equal(book.get_total_character_count(),2)
assert.deepEqual(state(),edits[1])
book.bbcode_enabled=false
assert.deepEqual(state(),edits[2])
console.log('Serialized resource text, BBCode and character reveal slices:',samples.length)
