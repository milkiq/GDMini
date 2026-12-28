// Color space and field interactions follow Godot 4.8 color_picker_shape.cpp
// and color_mode.cpp. Copyright Godot Engine contributors, Godot-MIT.txt.
import {Control,guiFocusGained,guiFocusLost,guiKey,leaving} from './control.js'
import {Color,Vector2} from './value.js'
import {color_from_hsv,color_from_ok_hsl,linearToOkHsl} from './color-static.js'
import {colorHSV,colorLinear,colorSrgb} from './color-math.js'
import {compose} from './affine.js'
import {HSlider} from './ui-range.js'
import type {Affine,DrawCommand,InputEventKey,PointerEvent2D,RuntimePixels,Texture} from './ports.js'

const clamp=(v:number)=>Math.max(0,Math.min(1,v))
const tau=2*Math.PI
const wheelRadius=.42
const inner=wheelRadius*Math.SQRT1_2
const white=/* @__PURE__ */new Color(1,1,1),black=/* @__PURE__ */new Color()
function expose(c:Color,factor:number){
  return colorSrgb(new Color(c.r*factor,c.g*factor,c.b*factor,c.a))
}

// Keep the coordinates while dragging. Recomputing HSV from black would
// throw away the hue the user has just chosen.
export class PickerColor {
  color=white
  base=white
  intensity=0
  hsv={h:0,s:0,v:1}
  ok={h:0,s:0,l:1}
  mode=0
  shape=0
  deferred=false
  set(value:Color){
    this.color=value
    const c=colorLinear(value),multiplier=Math.max(1,c.r,c.g,c.b)
    this.intensity=Math.log2(multiplier)
    this.base=multiplier===1?value:expose(c,1/multiplier)
    this.refresh()
  }
  refresh(){
    this.hsv=colorHSV(this.base)
    this.ok=linearToOkHsl(colorLinear(this.base))
  }
  #apply(base:Color){
    this.base=base
    this.color=this.intensity?expose(colorLinear(base),2**this.intensity):base
  }
  applyField(){
    const {h,s,v}=this.hsv,o=this.ok
    if(this.shape>=3){
      this.#apply(color_from_ok_hsl(o.h,o.s,o.l,this.base.a))
      this.hsv=colorHSV(this.base)
    }else{
      this.#apply(color_from_hsv(h,s,v,this.base.a))
      this.ok=linearToOkHsl(colorLinear(this.base))
    }
  }
  get limits(){
    return this.mode===0?[255,255,255,10,255]:this.mode===2?[1,1,1,10,1]:[359,100,100,10,255]
  }
  values(){
    const c=this.base,a=c.a*255
    if(this.mode===0)return [c.r*255,c.g*255,c.b*255,this.intensity,a]
    if(this.mode===2){
      const linear=colorLinear(c)
      return [linear.r,linear.g,linear.b,this.intensity,c.a]
    }
    const {hsv,ok}=this
    return this.mode===1?[hsv.h*360,hsv.s*100,hsv.v*100,this.intensity,a]:
      [ok.h*360,ok.s*100,ok.l*100,this.intensity,a]
  }
  channels([x,y,z,ev,a]:number[]){
    this.intensity=ev
    const c=this.mode===0?new Color(x/255,y/255,z/255,a/255):
      this.mode===1?color_from_hsv(x/360,y/100,z/100,a/255):
      this.mode===2?colorSrgb(new Color(x,y,z,a)):color_from_ok_hsl(x/360,y/100,z/100,a/255)
    this.#apply(c)
    this.refresh()
    if(this.mode===1)this.hsv={h:x/360,s:y/100,v:z/100}
    if(this.mode===3)this.ok={h:x/360,s:y/100,l:z/100}
  }
}

export function solid(out:DrawCommand[],m:Affine,x:number,y:number,w:number,h:number,color:Color){
  if(w>0&&h>0)out.push({kind:'rect',transform:compose(m,[1,0,0,1,x,y]),size:new Vector2(w,h),color})
}
export function outline(out:DrawCommand[],m:Affine,x:number,y:number,w:number,h:number,color:Color){
  solid(out,m,x,y,w,1,color);solid(out,m,x,y+h-1,w,1,color)
  solid(out,m,x,y+1,1,h-2,color);solid(out,m,x+w-1,y+1,1,h-2,color)
}
const light=/* @__PURE__ */new Color(.7,.7,.7),dark=/* @__PURE__ */new Color(.42,.42,.42)
export function swatch(out:DrawCommand[],m:Affine,x:number,y:number,w:number,h:number,c:Color){
  if(w<=0||h<=0)return
  if(c.a<1){
    const unit=Math.max(6,Math.ceil(w/48),Math.ceil(h/16))
    solid(out,m,x,y,w,h,light)
    for(let j=0;j*unit<h;j++)for(let i=j%2;i*unit<w;i+=2)
      solid(out,m,x+i*unit,y+j*unit,Math.min(unit,w-i*unit),Math.min(unit,h-j*unit),dark)
  }
  solid(out,m,x,y,w,h,c)
  if(Math.max(c.r,c.g,c.b)>1)for(let i=0;i<Math.min(10,h);i++)
    solid(out,m,x,y+i,Math.min(w,10-i),1,i<2?black:white)
}

// A stable id lets the two renderers replace each upload. Reuse the same
// pixel record until a parameter of the *gradient* changes, not the cursor.
let serial=0
class GradientImage {
  readonly #id='picker://'+(++serial)
  #key?:string
  #texture?:Texture
  draw(out:DrawCommand[],transform:Affine,size:Vector2,width:number,height:number,key:string,
       sample:(x:number,y:number)=>Color|undefined){
    if(size.x<=0||size.y<=0)return
    if(!this.#texture||this.#key!==key){
      const data=new Uint8Array(width*height*4)
      let pos=0
      for(let j=0;j<height;j++)for(let i=0;i<width;i++){
        const c=sample(i/Math.max(1,width-1),j/Math.max(1,height-1))
        if(c){
          data[pos]=Math.round(clamp(c.r)*255);data[pos+1]=Math.round(clamp(c.g)*255)
          data[pos+2]=Math.round(clamp(c.b)*255);data[pos+3]=Math.round(clamp(c.a)*255)
        }
        pos+=4
      }
      const pixels:RuntimePixels={id:this.#id,width,height,data,transient:true}
      this.#texture={asset:this.#id,width,height,runtimePixels:()=>pixels}
      this.#key=key
    }
    out.push({kind:'image',transform,offset:new Vector2(),size,texture:this.#texture,sampling:'linear'})
  }
}

const hue=(x:number,y:number)=>(Math.atan2(y,x)/tau+1)%1
function cursor(out:DrawCommand[],m:Affine,x:number,y:number){
  x=Math.round(x);y=Math.round(y)
  outline(out,m,x-5,y-5,11,11,black)
  outline(out,m,x-4,y-4,9,9,white)
  outline(out,m,x-3,y-3,7,7,black)
}
export class ColorField extends Control {
  readonly #image=new GradientImage()
  #drag?:{id:number;ring:boolean;outside:boolean}
  #editing=true
  #ring=false
  constructor(readonly model:PickerColor,readonly bar:boolean,
              readonly change:()=>void,readonly finish:()=>void){
    super()
    this.focus_mode=2
    this[guiFocusGained]=()=>{this.#editing=true}
    this[guiFocusLost]=()=>{this.#editing=false;this.#drag=undefined}
    this[guiKey]=e=>this.#key(e)
  }
  override [leaving](){this.#drag=undefined;super[leaving]()}
  #apply(){this.model.applyField();this.change()}
  #key(e:InputEventKey){
    if(!e.pressed)return
    if(e.is_action('ui_accept',true)||e.keycode===4194309||e.keycode===32){
      if(!e.echo)this.#editing=!this.#editing
    }else if(e.keycode===4194305&&this.#editing)this.#editing=false
    else{
      const dx=Number(e.keycode===4194321)-Number(e.keycode===4194319)
      const dy=Number(e.keycode===4194322)-Number(e.keycode===4194320)
      if(!this.#editing||!dx&&!dy)return
      const {shape,hsv,ok}=this.model
      if(this.bar){
        if(shape===0)hsv.h=clamp(hsv.h+dy/360)
        else if(shape===2)hsv.v=clamp(hsv.v-dy/100)
        else if(shape===6)ok.s=clamp(ok.s-dy/100)
        else ok.l=clamp(ok.l-dy/100)
      }else if(shape===2||shape===3){
        const c=shape===2?hsv:ok
        const x=c.s*Math.cos(tau*c.h)+dx*2/Math.max(1,this.size.x)
        const y=c.s*Math.sin(tau*c.h)+dy*2/Math.max(1,this.size.y)
        c.h=hue(x,y);c.s=clamp(Math.hypot(x,y))
      }else if(shape===1&&this.#ring)hsv.h=(hsv.h+(dx+dy)/360+1)%1
      else if(shape>=5){
        ok.h=clamp(ok.h+dx/360)
        if(shape===5)ok.s=clamp(ok.s-dy/100)
        else ok.l=clamp(ok.l-dy/100)
      }else{hsv.s=clamp(hsv.s+dx/100);hsv.v=clamp(hsv.v-dy/100)}
      this.#apply()
    }
    this.accept_event()
  }
  override nativeGuiInput(e:PointerEvent2D){
    if(('emulated' in e?e.emulated:e.emulatesMouse)||'button_index' in e&&e.button_index!==1)return
    const {shape,hsv,ok}=this.model,{x:w,y:h}=this.size
    if(w<=0||h<=0)return
    const x=e.position.x/w,y=e.position.y/h,dx=x-.5,dy=(y-.5)*h/w
    const distance=Math.hypot(dx,dy)
    if(!('relative' in e)){
      if(!e.pressed){
        if(this.#drag?.id===e.index){
          this.#drag=undefined
          if(!e.canceled)this.finish()
        }
        return
      }
      if(this.#drag)return
      this.grab_focus(true)
      this.#ring=shape===1&&distance>=wheelRadius&&distance<=.5
      const outside=!this.bar&&(shape>=1&&shape<=3&&distance>.5||
        shape===1&&!this.#ring&&(Math.abs(dx)>inner||Math.abs(y-.5)>inner))
      this.#drag={id:e.index,ring:this.#ring,outside}
    }
    if(this.#drag?.id!==e.index||this.#drag.outside)return
    if(this.bar){
      if(shape===0)hsv.h=clamp(y)
      else if(shape===2)hsv.v=1-clamp(y)
      else if(shape===6)ok.s=1-clamp(y)
      else ok.l=1-clamp(y)
    }else if(shape===0){hsv.s=clamp(x);hsv.v=1-clamp(y)}
    else if(shape===1){
      if(this.#drag.ring)hsv.h=hue(dx,dy)
      else{hsv.s=clamp(.5+dx/(2*inner));hsv.v=clamp(.5-(y-.5)/(2*inner))}
    }else if(shape===2||shape===3){
      hsv.h=ok.h=hue(dx,dy)
      hsv.s=ok.s=clamp(2*distance)
    }else{
      ok.h=clamp(x)
      if(shape===5)ok.s=1-clamp(y)
      else ok.l=1-clamp(y)
    }
    this.#apply()
  }
  override drawCommands(m:Affine,out:DrawCommand[]){
    const {hsv:c,ok:o,shape}=this.model,size=this.size,{x:w,y:h}=size
    if(this.bar){
      const key=[shape,...(shape===0?[]:shape===2?[c.h,c.s]:[o.h,shape===6?o.l:o.s])].join(',')
      this.#image.draw(out,m,size,1,256,key,(_,y)=>shape===0?color_from_hsv(y,1,1):
        shape===2?color_from_hsv(c.h,c.s,1-y):shape===6?color_from_ok_hsl(o.h,1-y,o.l):color_from_ok_hsl(o.h,o.s,1-y))
      const y=Math.round(h*(shape===0?c.h:1-(shape===2?c.v:shape===6?o.s:o.l)))
      solid(out,m,0,y-1,w,3,black);solid(out,m,0,y,w,1,white)
    }else if(shape===2||shape===3){
      const ok=shape===3,n=ok?96:192,hs=ok?o:c
      this.#image.draw(out,m,size,n,n,shape+':'+(ok?o.l:c.v),(x,y)=>{
        const s=Math.hypot(x-.5,y-.5)*2
        if(s>1)return
        const a=hue(x-.5,y-.5)
        return ok?color_from_ok_hsl(a,s,o.l):color_from_hsv(a,s,c.v)
      })
      cursor(out,m,w*(.5+.5*hs.s*Math.cos(tau*hs.h)),h*(.5+.5*hs.s*Math.sin(tau*hs.h)))
    }else if(shape>=5){
      this.#image.draw(out,m,size,96,64,shape+':'+(shape===5?o.l:o.s),(x,y)=>
        shape===5?color_from_ok_hsl(x,1-y,o.l):color_from_ok_hsl(x,o.s,1-y))
      cursor(out,m,w*o.h,h*(1-(shape===5?o.s:o.l)))
    }else{
      const wheel=shape===1,r=wheel?inner:.5,n=wheel?192:64
      this.#image.draw(out,m,size,n,n,shape+':'+c.h,(x,y)=>{
        x-=.5;y-=.5
        if(wheel&&(Math.abs(x)>r||Math.abs(y)>r)){
          const d=Math.hypot(x,y)
          return d<=.5&&d>=wheelRadius?color_from_hsv(hue(x,y),1,1):undefined
        }
        return color_from_hsv(c.h,.5+x/(2*r),.5-y/(2*r))
      })
      cursor(out,m,w*(.5+(c.s*2-1)*r),h*(.5+(1-2*c.v)*r))
      if(wheel)cursor(out,m,w*(.5+.46*Math.cos(tau*c.h)),h*(.5+.46*Math.sin(tau*c.h)))
    }
    if(this.has_focus(true))outline(out,m,0,0,w,h,white)
  }
}

export class ColorSlider extends HSlider {
  readonly #image=new GradientImage()
  constructor(readonly model:PickerColor,readonly channel:number){
    super()
    this.gdmini_ui={center_grabber:1}
  }
  override drawCommands(m:Affine,out:DrawCommand[]){
    const {mode,base}=this.model,k=this.channel
    if(k===3){super.drawCommands(m,out);return}
    const v=this.model.values()
    const key=k===4?[base.r,base.g,base.b].join(','):[mode,...v.slice(0,3).map((n,i)=>i===k?0:n)].join(',')
    const w=this.size.x
    if(k===4)swatch(out,m,0,2,w,12,new Color(0,0,0,0))
    this.#image.draw(out,compose(m,[1,0,0,1,0,2]),new Vector2(w,12),96,1,key,x=>{
      if(k===4)return new Color(base.r,base.g,base.b,x)
      if(mode===0||mode===2){
        v[k]=x*(mode===0?255:1)
        return mode===0?new Color(v[0]/255,v[1]/255,v[2]/255):colorSrgb(new Color(v[0],v[1],v[2]))
      }
      if(k===0)return mode===1?color_from_hsv(x,1,1):color_from_ok_hsl(x,1,.65)
      v[k]=x*100
      return (mode===1?color_from_hsv:color_from_ok_hsl)(v[0]/360,v[1]/100,v[2]/100)
    })
    const pad=this.gdmini_ui.center_grabber?0:8,x=Math.round(pad+(w-pad*2)*this.ratio)
    outline(out,m,x-3,0,7,16,black);outline(out,m,x-2,1,5,14,white)
    if(this.has_focus(true))outline(out,m,-1,-1,w+2,18,white)
  }
}
