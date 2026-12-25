import test from 'node:test'
import assert from 'node:assert/strict'
import {DisplayServer,SubViewport,Vector2,Viewport2D,ViewportMapping,Window} from '@gdmini/engine2d'

test('root window projection includes Godot 4.8 margins exactly once, including fractional CSS and DPR',()=>{
  // Godot 4.8.stable.official.6b1d9928d, 1920x1080 canvas_items/keep.
  // Each row stores client size, DPR, floor-fitted pixels, rounded origin.
  const view=new Viewport2D(1920,1080),window=new Window(view),sub=new SubViewport()
  const display=new DisplayServer(view)
  for(const [w,h,dpr,rw,rh,ox,oy] of [[852,393,1,698,393,77,0],[1920,1080,1,1920,1080,0,0],
    [600,1200,1.5,900,506,0,647],[852,393,2,1397,786,154,0],[1024,393,2,1397,786,326,0]]){
    const map=new ViewportMapping(1920,1080,w*dpr,h*dpr)
    view.setDisplay(map)
    view.resize(map.width,map.height,map.renderWidth,map.renderHeight)
    const t=window.get_final_transform()
    assert.deepEqual(t.affine,[Math.fround(rw/1920),0,0,Math.fround(rh/1080),ox,oy])
    assert.deepEqual(sub.get_final_transform().affine,[1,0,0,1,0,0])
    const rect={left:5.25,top:12.5,width:w,height:h}
    for(const p of [new Vector2(960,540),new Vector2(960,112),new Vector2(1460,492)]){
      const pixel=t.times(p)
      view.mousePosition=map.fromClient(rect.left+pixel.x/dpr,rect.top+pixel.y/dpr,rect)
      const mouse=display.mouse_get_position()
      assert.ok(view.mousePosition.minus(p).length()<.001)
      assert.ok(Math.abs(mouse.x-pixel.x)<=1&&Math.abs(mouse.y-pixel.y)<=1)
      assert.ok(map.toPixels(p).minus(pixel).length()<.001)
    }
  }
})
