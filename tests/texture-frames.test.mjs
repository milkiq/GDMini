import test from 'node:test'
import assert from 'node:assert/strict'
import {AnimatedTexture,PlaceholderTexture2D,NoiseTexture2D,PortableCompressedTexture2D,TextureClock,Texture2D,AtlasTexture,
  ImageTexture,Image,Color,Vector2,Game,Node,Sprite2D} from '@gdmini/engine2d'

function solid(red){
  const image=Image.create_empty(4,4,false,5)
  image.fill(new Color(red,0,0,1))
  return ImageTexture.create_from_image(image)
}
function fixture(){
  const clock=new TextureClock(),root=new Node(),cycle=new AnimatedTexture('',clock)
  const first=solid(1),second=solid(0)
  cycle.frames=2
  cycle.set_frame_texture(0,first)
  cycle.set_frame_texture(1,second)
  cycle.set_frame_duration(0,.125)
  cycle.set_frame_duration(1,.25)
  for(let i=0;i<2;i++){
    const sprite=new Sprite2D()
    sprite.texture=cycle
    root.add_child(sprite)
  }
  const game=new Game(root,60,{textureClock:clock})
  return {cycle,first,second,game}
}

test('draw ticks advance a shared texture once across strict frame boundaries and reverse playback',()=>{
  const {cycle,game}=fixture()
  assert.equal(game.frame(.25).length,2)
  assert.equal(cycle.current_frame,0)
  game.frame(.125)
  assert.equal(cycle.current_frame,0)
  game.frame(.015625)
  assert.equal(cycle.current_frame,1)
  cycle.speed_scale=-2
  game.frame(.125)
  assert.equal(cycle.current_frame,0)
  cycle.one_shot=true
  game.frame(.125)
  assert.equal(cycle.current_frame,0)
  cycle.speed_scale=1
  cycle.current_frame=1
  game.frame(.375)
  assert.equal(cycle.current_frame,1)
  assert.equal(cycle.pause,false)
})

test('pause keeps elapsed draw time and explicit frame selection resets it',()=>{
  const {cycle,game}=fixture()
  game.frame(0)
  cycle.pause=true
  game.frame(.1875)
  assert.equal(cycle.current_frame,0)
  cycle.pause=false
  game.frame(0)
  assert.equal(cycle.current_frame,1)
  cycle.current_frame=0
  game.frame(.09375)
  assert.equal(cycle.current_frame,0)
  cycle.set_frame_duration(0,0)
  cycle.set_frame_duration(1,0)
  game.frame(.125)
  assert.equal(cycle.current_frame,0)
  cycle.one_shot=true
  cycle.speed_scale=0
  game.frame(.125)
  assert.equal(cycle.current_frame,0)
})

test('nested animated and atlas views retain the current upload, cut and pixel data',()=>{
  const {cycle,game,first,second}=fixture()
  const atlas=new AtlasTexture(cycle,[1,0,3,4],true)
  const nested=new AtlasTexture(atlas,[1,2,2,1])
  game.frame(0)
  assert.equal(nested.asset,first.asset)
  assert.deepEqual(nested.source,[2,2,2,1])
  assert.equal(nested.get_image().get_pixel(0,0).r,1)
  game.frame(.1875)
  assert.equal(nested.asset,second.asset)
  assert.equal(nested.runtimePixels(),second.runtimePixels())
  assert.equal(nested.get_image().get_pixel(0,0).r,0)
  cycle.set_frame_texture(0,nested)
  assert.equal(cycle.get_frame_texture(0),first)
  cycle.set_frame_texture(1,null)
  assert.equal(cycle.get_width(),1)
  assert.equal(cycle.get_image(),null)
  assert.equal(cycle.asset,second.asset)
})

test('placeholder uses logical extents and shared 4x4 checker storage, noise keeps native settings',()=>{
  const texture=new PlaceholderTexture2D()
  let changed=0
  texture.changed.connect(()=>changed++)
  texture.size=new Vector2(8.5,4.25)
  texture.size=texture.size
  assert.equal(changed,2)
  assert.deepEqual(texture.get_size(),new Vector2(8,4))
  assert.equal(texture.get_image(),null)
  assert.equal(texture.has_alpha(),false)
  const other=texture.duplicate()
  assert.ok(other instanceof Texture2D)
  assert.equal(other.runtimePixels(),texture.runtimePixels())
  assert.deepEqual([...texture.runtimePixels().data.slice(0,8)],[255,0,255,255,0,0,0,255])
  assert.deepEqual(new AtlasTexture(texture,[2,1,4,2]).source,[1,1,2,2])
  const baked=new NoiseTexture2D('res://grain.tres','noise.png',64,16,{invert:true,seamless:true,normalize:false})
  assert.equal(baked.resource_path,'res://grain.tres')
  assert.deepEqual(baked.get_size(),new Vector2(64,16))
  assert.equal(baked.get_seamless(),true)
  assert.equal(baked.get_invert(),true)
  assert.equal(baked.is_normalized(),false)
  assert.throws(()=>{baked.invert=false},TypeError)
})

test('portable GPU textures preserve their original mode while reading decoded pixels and scaling regions',()=>{
  const texture=new PortableCompressedTexture2D('res://mask.tres','mask.png',8,4,
    {mode:PortableCompressedTexture2D.COMPRESSION_MODE_S3TC,format:19,override:[16.5,8.25]})
  const data=new Uint8Array(8*4*4)
  data.set([255,0,0,255],(2+8)*4)
  texture.readPixels=asset=>{
    assert.equal(asset,'mask.png')
    return {width:8,height:4,data}
  }
  assert.equal(texture.get_compression_mode(),3)
  assert.equal(texture.get_format(),19)
  assert.equal(texture.has_alpha(),false)
  assert.deepEqual(texture.get_size(),new Vector2(8,4))
  assert.deepEqual(texture.get_size_override(),new Vector2(16.5,8.25))
  assert.equal(texture.get_image().get_format(),5)
  assert.equal(texture.get_image().get_pixel(2,1).r,1)
  const atlas=new AtlasTexture(texture,[4,2,8,4])
  assert.deepEqual(atlas.source,[2,1,4,2])
  const copy=texture.duplicate()
  texture.set_size_override(new Vector2(32,16))
  assert.deepEqual(atlas.source,[1,.5,2,1])
  assert.deepEqual(texture.get_size(),new Vector2(8,4))
  assert.deepEqual(copy.size_override,new Vector2(16.5,8.25))
  assert.equal(copy.get_image().get_pixel(2,1).r,1)
})
