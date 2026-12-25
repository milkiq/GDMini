import {test} from 'node:test'
import assert from 'node:assert/strict'
import {pixelAlignedSprite,pixelBoundary,rectangularFill} from '../dist/coverage.js'
import {Canvas2DRenderer} from '../dist/raster.js'
import {ViewportMapping} from '../dist/viewport.js'

const identity=[1,0,0,1,0,0]
test('an aligned rectangle keeps its affine path until a viewport edge becomes fractional',()=>{
  const p={kind:'polygon',transform:[1,0,0,1,64,72],
    points:[{x:-16,y:-10},{x:16,y:-10},{x:16,y:10},{x:-16,y:10}]}
  assert.equal(rectangularFill(p,[2,0,0,2,0,0]),false)
  assert.equal(rectangularFill(p,[2,0,0,2,0.5,0]),true)
  assert.equal(rectangularFill({...p,transform:[1,0,0,1,.25,0]},[2,0,0,2,0,0]),true)
  assert.equal(rectangularFill({...p,transform:[1,0,0,1,.25,0]},[4,0,0,4,0,0]),false)
  assert.equal(rectangularFill({...p,snap:true},[2,0,0,2,0.5,0]),false)
})
const unit={kind:'image',texture:{asset:'tex',width:6,height:4},offset:{x:-3,y:-2},
  sampling:'nearest',transform:[1,0,0,1,64.117353,63.485695]}

test('unit nearest texels obey half-open pixel-centre coverage, including negative coordinates',()=>{
  for(const [input,expected] of [[-3.50001,-4],[-3.5,-4],[-3.49999,-3],[3.49999,3],[3.5,3],[3.50001,4]])
    assert.equal(pixelBoundary(input),expected)
  assert.equal(pixelAlignedSprite(unit,identity),true)
  for(const transform of [[-1,0,0,1,8.5,4],[1,0,0,-1,8,4.5],[0,1,-1,0,8,4.5]])
    assert.equal(pixelAlignedSprite({...unit,transform},identity),true)
  assert.equal(pixelAlignedSprite({...unit,transform:[.5,0,0,.5,12.25,6]},[2,0,0,2,0,0]),true)
  const atlas={...unit.texture,source:[4,3,6,4]}
  assert.equal(pixelAlignedSprite({...unit,texture:atlas},identity),true)
  assert.equal(pixelAlignedSprite({...unit,texture:{...atlas,width:12,height:8},size:{x:6,y:4}},identity),true)
})

test('nearest coverage excludes resampling, fractional UVs, rotations and explicit snap',()=>{
  for(const override of [
    {sampling:'linear'}, {sampling:undefined}, {snap:true},
    {transform:identity}, {transform:[1.1,0,0,1,.5,0]}, {transform:[.8,.6,-.6,.8,.5,0]},
    {transform:[1,0,1,1,.5,0]}, {size:{x:6,y:5}},
    {texture:{...unit.texture,source:[1.25,3,6,4]}},
    {texture:{...unit.texture,source:[1,3,12,4]}}
  ])assert.equal(pixelAlignedSprite({...unit,...override},identity),false)
  assert.equal(pixelAlignedSprite(unit,[2,0,0,2,0,0]),false)
  assert.equal(pixelAlignedSprite({kind:'rect'},identity),false)
})

test('Canvas2D adjusts only framebuffer placement, preserving original scene transforms',()=>{
  let matrix
  const ctx={save(){},restore(){},fillRect(){},rect(){},clip(){},beginPath(){},drawImage(){},
    setTransform(...v){matrix=v},transform(...v){matrix=v}}
  const renderer=new Canvas2DRenderer(ctx,k=>k,[0,0,0,1])
  const view=new ViewportMapping(100,100,100,100)
  const before=unit.transform.slice()
  renderer.present(view,[unit])
  assert.deepEqual(matrix,[1,0,0,1,64,63])
  assert.deepEqual(unit.transform,before)
  renderer.present(view,[{...unit,sampling:'linear'}])
  assert.deepEqual(matrix,before)
  renderer.present(view,[{...unit,transform:[1,0,0,1,64.5,63.5]}])
  assert.deepEqual(matrix,[1,0,0,1,64,63])
  renderer.present(view,[{...unit,snap:true,transform:[1,0,0,1,64.5,63.5]}])
  assert.deepEqual(matrix,[1,0,0,1,65,64])
})
