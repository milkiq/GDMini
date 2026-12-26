import test from 'node:test'
import assert from 'node:assert/strict'
import {AtlasTexture, Color, Game, NinePatchRect, Rect2, RichTextLabel, TextureProgressBar,
        Vector2, ViewportMapping} from '@gdmini/engine2d'
import {LineRaster} from '../dist/line-raster.js'

const identity=[1,0,0,1,0,0]
const sheet={asset:'sheet',width:20,height:12}
function draw(node){
  const commands=[]
  node.drawCommands(identity,commands)
  return commands
}
function near(actual,expected){
  assert.equal(actual.length,expected.length)
  actual.forEach((v,i)=>assert.ok(Math.abs(v-expected[i])<1e-5,`${actual} != ${expected}`))
}

test('Range snaps from min before rounding and clamping, signaling only final changes in tree',()=>{
  const bar=new TextureProgressBar(),changes=[]
  bar.value_changed.connect(v=>changes.push(v))
  bar.step=5
  bar.value=12
  assert.equal(bar.value,10)
  assert.deepEqual(changes,[])
  new Game(bar)
  bar.value=11
  bar.value=12.5
  bar.min_value=1
  bar.allow_lesser=true
  bar.value=-1.5
  bar.value=-1.6
  assert.equal(bar.ratio,0)
  bar.allow_greater=true
  bar.value=106.8
  assert.equal(bar.ratio,1)
  bar.ratio=1.3
  assert.deepEqual(changes,[15,16,1,-4,106,101])
  bar.allow_greater=bar.allow_lesser=false
  bar.step=0
  bar.min_value=-2.4
  bar.max_value=7.8
  bar.rounded=true
  bar.value=7.8
  bar.value=-1.5
  bar.value=-3
  assert.deepEqual(changes.slice(6),[100,7.8,-2,-2.4])
  bar.max_value=-4
  assert.equal(bar.max_value,bar.min_value)
  assert.equal(bar.ratio,1)
})

test('Range handles decimal ties, silent edits and exponential ratio read/write',()=>{
  const bar=new TextureProgressBar(),changes=[]
  new Game(bar)
  bar.value_changed.connect(v=>changes.push(v))
  bar.step=.1
  for(const v of [.15,.35,.3,.1+.2])bar.value=v
  bar.set_value_no_signal(.55)
  bar.value=.6
  assert.deepEqual(changes,[.2,.4,.3])
  bar.step=0
  bar.exp_edit=true
  bar.ratio=0
  assert.equal(bar.value,1)
  bar.ratio=.5
  near([bar.value,bar.ratio],[10,.5])
  bar.min_value=2
  bar.max_value=128
  bar.set_as_ratio(.5)
  assert.equal(bar.value,16)
  bar.value=32
  near([bar.get_as_ratio()],[2/3])
  bar.min_value=-2
  bar.ratio=.5
  assert.equal(bar.value,63)
  bar.value=NaN
  bar.value=NaN
  assert.equal(changes.filter(Number.isNaN).length,1)
})

test('TextureProgressBar clips source and destination for all six linear and centered modes',()=>{
  const bar=new TextureProgressBar()
  bar.texture_progress=sheet
  bar.value=40
  for(const [mode,rect] of [[0,[0,0,8,12]],[1,[12,0,8,12]],[2,[0,0,20,4.8]],
                           [3,[0,7.2,20,4.8]],[6,[6,0,8,12]],[7,[0,3.6,20,4.8]]]){
    bar.fill_mode=mode
    const [cmd]=draw(bar)
    assert.equal(cmd.kind,'image')
    near(cmd.texture.source,rect)
    near([cmd.offset.x,cmd.offset.y,cmd.size.x,cmd.size.y],rect)
  }
  bar.nine_patch_stretch=true
  bar.size=new Vector2(31,19)
  bar.fill_mode=6
  const [center]=draw(bar)
  near([center.offset.x,center.size.x,center.size.y],[9.3,12.4,19])
  assert.throws(()=>{bar.fill_mode=9},RangeError)
})

// Run the same textured triangles the Canvas2D backend consumes, using a
// white in-memory texture so the alpha mask can be read without a browser.
function coverage(cmd,w,h){
  const rows=Array.from({length:h},()=>Array(w).fill('.'))
  const context={
    getImageData(){},
    createImageData:(width,height)=>({width,height,data:new Uint8ClampedArray(width*height*4)}),
    putImageData(image){this.pixels=image}
  }
  const raster=new LineRaster(()=>({getContext:()=>context}),()=>assert.fail('unexpected asset lookup'))
  raster.draw({drawImage(_,left,top){
    const {width,height,data}=context.pixels
    for(let y=0;y<height;y++)for(let x=0;x<width;x++){
      if(data[(y*width+x)*4+3])rows[top+y][left+x]='#'
    }
  }},new ViewportMapping(w,h,w,h),cmd)
  return rows.map(row=>row.join(''))
}

test('radial masks match Godot 4.8 Compatibility on a non-square texture',()=>{
  const bar=new TextureProgressBar()
  bar.texture_progress={...sheet,runtimePixels:()=>({...sheet,data:new Uint8Array(20*12*4).fill(255)})}
  bar.texture_filter=1
  bar.value=40
  const game=new Game(bar)
  const right=[10,10,10,10,10,10,9,8,7,6,5,3].map(n=>'#'.repeat(n).padStart(20,'.'))
  const both=[20,20,20,20,16,6,0,0,0,0,0,0].map(n=>'#'.repeat(n).padStart(10+n/2,'.').padEnd(20,'.'))
  for(const [mode,mask] of [[4,right],[5,right.map(row=>[...row].reverse().join(''))],[8,both]]){
    bar.fill_mode=mode
    const [cmd]=game.frame(0)
    assert.equal(cmd.kind,'polygon')
    assert.equal(cmd.sampling,'nearest')
    assert.deepEqual(coverage(cmd,20,12),mask)
  }
  bar.value=25
  assert.deepEqual(coverage(game.frame(0)[0],20,12).slice(0,6),[
    '.##################.','..###############...','....############....',
    '......########......','.......#####........','.........##.........'])
  bar.nine_patch_stretch=true
  bar.size=new Vector2(31,19)
  bar.value=75
  const stretched=coverage(game.frame(0)[0],31,19)
  assert.deepEqual(stretched.map(row=>row.replaceAll('.','').length),
    [31,31,31,31,31,31,31,31,31,31,28,24,22,18,14,12,8,4,2])
})

test('progress preserves layer order, tint, atlas UVs and empty/full boundaries',()=>{
  const bar=new TextureProgressBar()
  bar.texture_under={...sheet,asset:'under'}
  bar.texture_over={...sheet,asset:'over'}
  bar.texture_progress=new AtlasTexture(new AtlasTexture(sheet,[2,1,16,10]),[2,1,10,8])
  bar.tint_progress=new Color(1,.25,.5,.5)
  bar.fill_mode=4
  assert.deepEqual(draw(bar).map(c=>c.texture.asset),['under','over'])
  bar.value=25
  const [under,sector,over]=draw(bar)
  assert.equal(under.texture.asset,'under')
  assert.equal(over.texture.asset,'over')
  assert.equal(sector.color,bar.tint_progress)
  assert.equal(sector.mesh.texture,sheet)
  near(sector.mesh.uv.flatMap(p=>[p.x,p.y]),[9/20,6/12,9/20,2/12,14/20,2/12,14/20,6/12])
  bar.value=100
  assert.deepEqual(draw(bar)[1].texture.source,[4,2,10,8])
})

function patch(){
  const node=new NinePatchRect()
  node.texture=sheet
  node.region_rect=new Rect2(new Vector2(2,1),new Vector2(12,10))
  node.patch_margin_left=2
  node.patch_margin_right=3
  node.patch_margin_top=1
  node.patch_margin_bottom=3
  node.size=new Vector2(31,21)
  return node
}

test('NinePatchRect tiles non-divisible edges independently and omits only the center',()=>{
  const node=patch()
  const normal=draw(node)
  assert.equal(normal.length,9)
  assert.deepEqual(normal[4].texture.source,[4,2,7,6])
  assert.deepEqual(normal[4].size,new Vector2(26,17))
  for(const h of [0,1,2])for(const v of [0,1,2]){
    node.axis_stretch_horizontal=h
    node.axis_stretch_vertical=v
    node.draw_center=true
    const cmds=draw(node)
    const cols=h?4:1,rows=v?3:1
    assert.equal(cmds.length,(cols+2)*(rows+2))
    assert.deepEqual(cmds[0].texture.source,[2,1,2,1])
    assert.deepEqual(cmds.at(-1).texture.source,[11,8,3,3])
    const last=cmds[rows*(cols+2)+cols]
    near(last.texture.source,[4,2,h===1?5:7,v===1?5:6])
    near([last.size.x,last.size.y],[[26,5,6.5][h],[17,5,17/3][v]])
    near([last.offset.x+last.size.x,last.offset.y+last.size.y],[28,18])
    node.draw_center=false
    assert.equal(draw(node).length,2*(cols+rows)+4)
  }
  node.size=new Vector2(28,21)
  assert.equal(draw(node).filter(c=>c.offset.y===0).length,5)
  assert.throws(()=>{node.axis_stretch_horizontal=3},RangeError)
  assert.throws(()=>{node.axis_stretch_vertical=-1},RangeError)
})

test('all nine axis pairs match the Godot 4.8 nearest texels of a coordinate-colored sheet',()=>{
  const node=patch()
  node.size=new Vector2(29,24)
  // The source texture encodes its x and y coordinates in R and G. These are
  // the decoded rows and columns from the Compatibility renderer.
  const columns=[
    [2,3,4,4,4,5,5,5,5,6,6,6,7,7,7,7,8,8,8,9,9,9,9,10,10,10,11,12,13],
    [2,3,4,5,6,7,8,9,10,4,5,6,7,8,9,10,4,5,6,7,8,9,10,4,5,6,11,12,13],
    [2,3,4,5,6,7,7,8,9,10,4,5,6,7,7,8,9,10,4,5,6,7,7,8,9,10,11,12,13]]
  const rows=[
    [1,2,2,2,3,3,3,3,4,4,4,5,5,5,6,6,6,6,7,7,7,8,9,10],
    [1,2,3,4,5,6,7,2,3,4,5,6,7,2,3,4,5,6,7,2,3,8,9,10],
    [1,2,3,4,5,6,6,7,2,3,4,5,6,7,2,3,3,4,5,6,7,8,9,10]]
  for(const h of [0,1,2])for(const v of [0,1,2]){
    node.axis_stretch_horizontal=h
    node.axis_stretch_vertical=v
    const pixels=new Array(29*24)
    for(const {texture,offset,size} of draw(node)){
      const [u,t,w,height]=texture.source
      for(let y=0;y<24;y++)for(let x=0;x<29;x++){
        const a=(x+.5-offset.x)/size.x,b=(y+.5-offset.y)/size.y
        if(a<0||b<0||a>=1||b>=1)continue
        assert.equal(pixels[y*29+x],undefined,'tile overlap')
        pixels[y*29+x]=Math.floor(u+w*a)+20*Math.floor(t+height*b)
      }
    }
    assert.deepEqual(pixels,rows[v].flatMap(y=>columns[h].map(x=>x+y*20)))
  }
})

function richLabel(){
  const label=new RichTextLabel()
  const letter=[10,10,[[1,0,0,1]]],space=[4,4,[[2,0,0,1]]]
  label.gdmini_ui={font:{size:10,height:12,ascent:9,units:1,pages:['font'],
    glyphs:{1:[[0,0,0,9,10,0,-9]],2:[[]]},runs:{'|A':letter,'|B':letter,'|C':letter,'| ':space}}}
  label.size=new Vector2(60,100)
  return label
}

test('RichTextLabel fills single-line paragraphs across BBCode, preserving other alignments and cache',()=>{
  const label=richLabel()
  label.autowrap_mode=0
  label.bbcode_enabled=true
  label.text='A [color=#ff0000]B[/color] C'
  for(const [alignment,xs] of [[0,[0,14,28]],[1,[11,25,39]],[2,[22,36,50]],[3,[0,25,50]],[0,[0,14,28]]]){
    label.horizontal_alignment=alignment
    const cmds=draw(label)
    assert.deepEqual(cmds.map(c=>c.offset.x),xs)
    assert.deepEqual(cmds[1].tint,new Color(1,0,0,1))
    assert.equal(label.get_content_width(),alignment===3?60:38)
  }
  label.horizontal_alignment=3
  label.size=new Vector2(80,100)
  assert.deepEqual(draw(label).map(c=>c.offset.x),[0,35,70])
  label.visible_characters_behavior=1
  label.visible_characters=3
  assert.deepEqual(draw(label).map(c=>c.offset.x),[0,35])
})

test('RichTextLabel trims wrap separators and skips only the last line in each wrapped paragraph',()=>{
  const label=richLabel()
  label.size=new Vector2(44,100)
  label.horizontal_alignment=3
  label.text='A B C A B\nA B\nA'
  assert.equal(label.get_line_count(),4)
  assert.deepEqual(draw(label).map(c=>[c.offset.x,c.offset.y]),[
    [0,0],[17,0],[34,0],[0,12],[14,12],[0,24],[34,24],[0,36]])
  label.horizontal_alignment=1
  assert.deepEqual(draw(label).slice(0,3).map(c=>c.offset.x),[3,17,31])
  label.horizontal_alignment=2
  assert.deepEqual(draw(label).slice(0,3).map(c=>c.offset.x),[6,20,34])
})

test('RichTextLabel uses cluster ends for ligatures and does not mutate shared baked glyphs',()=>{
  const label=richLabel()
  const glyphs=[[1,0,0,2],[2,10,0,3],[1,14,0,5],[2,24,0,6],[1,28,0,8]]
  label.gdmini_ui.font.runs['|fi fi fi']=[38,38,glyphs]
  label.autowrap_mode=0
  label.text='fi fi fi'
  label.horizontal_alignment=3
  assert.deepEqual(draw(label).map(c=>c.offset.x),[0,25,50])
  label.size=new Vector2(35,100)
  assert.deepEqual(draw(label).map(c=>c.offset.x),[0,12,25])
  label.horizontal_alignment=0
  assert.deepEqual(draw(label).map(c=>c.offset.x),[0,14,28])
})
