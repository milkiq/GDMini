import test from 'node:test'
import assert from 'node:assert/strict'
import {AtlasTexture,Color,Image,ImageTexture,Rect2i,Sprite2D,Texture2D,Vector2,Vector2i} from '@gdmini/engine2d'

const rect=(x,y,w,h)=>new Rect2i(new Vector2i(x,y),new Vector2i(w,h))
const red=new Color(1,0,0,1),clear=new Color(0,0,0,0)
const bytes=image=>Array.from(image.get_data())

test('Image owns its data and clips, masks, blends and copies overlapping areas',()=>{
  const data=new Uint8Array([10,20,30,40]),img=Image.create_from_data(4,1,false,2,data)
  data[0]=80
  img.get_data()[1]=77
  assert.deepEqual(bytes(img),[10,20,30,40])
  img.blit_rect(img,rect(0,0,3,1),new Vector2i(1,0))
  assert.deepEqual(bytes(img),[10,10,20,30])
  const copy=img.get_region(rect(-1,-1,4,2))
  img.fill(red)
  assert.deepEqual(bytes(copy),[0,0,0,0,0,10,10,20])
  const mask=Image.create(2,1,false,1),src=Image.create(2,1,false,5)
  const canvas=src.duplicate()
  mask.set_pixel(1,0,red)
  src.fill(new Color(0,1,0,.5))
  canvas.fill(red)
  canvas.blend_rect_mask(src,mask,rect(0,0,2,1),new Vector2i())
  assert.deepEqual(bytes(canvas),[255,0,0,255,127,128,0,255])
  assert.throws(()=>canvas.blit_rect(img,rect(0,0,1,1),new Vector2i()),/formats/)
  assert.throws(()=>canvas.blit_rect_mask(src,img,rect(0,0,1,1),new Vector2i()),/Mask/)
})

test('Image validates storage before allocation and preserves existing storage on bad writes',()=>{
  const img=new Image()
  assert.ok(img.is_empty())
  assert.throws(()=>Image.create(0,1,false,5),/dimensions/)
  assert.throws(()=>Image.create(16384,16384,true,5),/256 MiB/)
  assert.throws(()=>Image.create(1,1,false,17),/format/)
  assert.throws(()=>Image.create_from_data(2,2,true,5,new Uint8Array(16)),/data/)
  img.set_data(1,1,false,2,[7])
  assert.throws(()=>img.set_data(2,2,false,2,[1]),/data/)
  assert.throws(()=>img.get_pixel(-1,0),/outside/)
  assert.throws(()=>img.set_pixel(1,0,clear),/outside/)
  assert.throws(()=>img.generate_mipmaps(false,true),/coverage/)
  assert.throws(()=>img.resize(4,2,99),/interpolation/)
  assert.deepEqual(bytes(img),[7])
})

test('Mip offsets are measured in bytes, survive uploads, and convert along with every level',()=>{
  const img=Image.create_from_data(1,4,false,2,[0,2,4,6])
  assert.equal(img.generate_mipmaps(),0)
  assert.deepEqual(bytes(img),[0,2,4,6,1,5,3])
  img.convert(5)
  assert.equal(img.get_mipmap_offset(2),24)
  assert.throws(()=>img.get_mipmap_offset(3),/mipmap/)
  const texture=ImageTexture.create_from_image(img)
  assert.equal(texture.get_mipmap_count(),2)
  assert.deepEqual(bytes(texture.get_image()),bytes(img))
  assert.equal(texture.runtimePixels().data.length,16)
  img.clear_mipmaps()
  assert.equal(img.get_data_size(),16)
  assert.throws(()=>texture.update(img),/matching/)
})

test('ImageTexture snapshots, uploads, size overrides and cached sheet crops stay coherent',()=>{
  const texture=new ImageTexture(),img=Image.create(4,1,false,5)
  let changes=0
  texture.changed.connect(()=>changes++)
  assert.equal(texture.get_image(),null)
  assert.throws(()=>texture.update(img),/initial/)
  assert.throws(()=>texture.set_image(new Image()),/empty/)
  img.set_pixel(2,0,red)
  texture.set_image(img)
  const uploaded=texture.runtimePixels()
  assert.equal(uploaded.transient,true)
  img.fill(clear)
  texture.get_image().fill(clear)
  assert.equal(texture.get_image().get_pixel(2,0).a,1)
  assert.equal(texture.runtimePixels(),uploaded)
  const sprite=new Sprite2D()
  sprite.texture=texture;sprite.centered=false;sprite.hframes=2;sprite.frame=1
  const hit=x=>sprite.is_pixel_opaque(new Vector2(x,.5))
  assert.deepEqual([hit(-.5),hit(.5),hit(1.5),hit(2.5)],[false,true,false,false])
  sprite.flip_h=true
  assert.deepEqual([hit(.5),hit(1.5)],[false,true])
  const crop=()=>{
    const cmds=[]
    sprite.drawCommands([1,0,0,1,0,0],cmds)
    return cmds[0].texture
  }
  const before=crop()
  assert.deepEqual(before.source,[2,0,2,1])
  texture.update(img)
  assert.equal(changes,2)
  assert.equal(hit(1.5),false)
  assert.notEqual(before.runtimePixels(),uploaded)
  assert.equal(before.runtimePixels().id,uploaded.id)
  texture.set_size_override(new Vector2i(8,0))
  assert.equal(crop().width,4)
  assert.deepEqual(crop().source,[2,0,2,1])
  assert.throws(()=>texture.update(img),/matching/)
  texture.set_image(Image.create(8,1,false,4))
  assert.deepEqual(crop().source,[4,0,4,1])
  assert.equal(texture.has_alpha(),false)
  assert.equal(changes,3)
})

test('Host pixel readers provide independent Texture2D snapshots, including nested atlas cuts',()=>{
  const data=new Uint8Array([1,2,3,255,4,5,6,0,7,8,9,255])
  const texture=new Texture2D('res://source.png','decoded',3,1,0,5,key=>{
    assert.equal(key,'decoded')
    return {width:3,height:1,data}
  })
  const slice=new AtlasTexture(new AtlasTexture(texture,[1,0,2,1]),[1,0,1,1])
  assert.deepEqual(bytes(slice.get_image()),[7,8,9,255])
  assert.equal(texture.opaqueAt(1,0),false)
  const img=texture.get_image()
  img.fill(red)
  assert.deepEqual(bytes(texture.get_image()),Array.from(data))
  assert.equal(new Texture2D().get_image(),null)
  const snapshot=ImageTexture.create_from_image(img)
  const sub=new AtlasTexture(snapshot,[0,0,1,1])
  assert.ok(sub.opaqueAt(0,0))
  img.fill(clear);snapshot.update(img)
  assert.equal(sub.opaqueAt(0,0),false)
})
