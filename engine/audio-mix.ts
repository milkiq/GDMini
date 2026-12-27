import {Vector2} from './value.js'

const block=128,unit=65536
type Fill=(left:Float32Array,right:Float32Array)=>number
function interpolate(a:Float32Array,at:number,h01:number,h10:number,h11:number){
  return a[at-2]+(a[at-1]-a[at-2])*h01+((a[at-1]-a[at-3])*h10+(a[at]-a[at-2])*h11)*.5
}

// The native software mixer pulls 128 source frames at a time and keeps
// four history samples. Its fixed point cursor survives short mix_audio calls.
export class AudioResampler {
  #left=new Float32Array(block+4)
  #right=new Float32Array(block+4)
  #phase=0
  #end=Infinity
  reset(fill?:Fill){
    this.#left.fill(0)
    this.#right.fill(0)
    this.#phase=0
    this.#end=Infinity
    fill?.(this.#left,this.#right)
  }
  mix(frames:number,ratio:number,fill:Fill){
    const output:Vector2[]=[]
    const stride=Math.trunc(ratio*unit)
    if(!Number.isFinite(stride)||stride<0||stride>unit*4096)throw RangeError('Invalid audio resampling ratio')
    const l=this.#left,r=this.#right
    for(let i=0;i<frames;i++){
      const at=Math.floor(this.#phase/unit)+4
      if(at>=this.#end)break
      const t=this.#phase%unit/unit,square=t*t,h11=square*(t-1)
      const h01=square-2*h11,h10=t-square+h11
      output.push(new Vector2(interpolate(l,at,h01,h10,h11),interpolate(r,at,h01,h10,h11)))
      this.#phase+=stride
      while(this.#phase>=block*unit){
        this.#phase-=block*unit
        l.copyWithin(0,block);r.copyWithin(0,block)
        const read=fill(l,r)
        this.#end=read===block?Infinity:read
      }
    }
    return output
  }
}
