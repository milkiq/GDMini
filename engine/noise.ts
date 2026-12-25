// 2D OpenSimplex2S and Perlin from FastNoiseLite as pinned in Godot 4.8.
// Copyright (c) 2023 Jordan Peck and contributors, build/FastNoiseLite-MIT.txt.
import {Resource} from './resource.js'
import {Vector2} from './value.js'

const f=Math.fround
const ax=501125321,ay=1136930381
const floor=(x:number)=>x>=0?Math.trunc(x):Math.trunc(x)-1
const fade=(x:number)=>f(f(f(x*x)*x)*f(f(x*f(f(x*6)-15))+10))
const mix=(x:number,y:number,t:number)=>f(x+f(t*f(y-x)))
// The first 120 directions repeat every 24 entries. The last eight have
// 45 degree spacing. Construct the float table lazily for small bundles.
let gradients:Float32Array|undefined
function directions(){
  const a=new Float32Array(64)
  for(let i=0;i<32;i++){
    const angle=(i<24?i+.5:(i-24+.5)*3)*Math.PI/12
    a[i*2]=Math.sin(angle);a[i*2+1]=Math.cos(angle)
  }
  return a
}
function gradient(seed:number,u:number,v:number,x:number,y:number){
  const data=gradients??=directions()
  const hash=Math.imul(seed^Math.imul(u,ax)^Math.imul(v,ay),0x27d4eb2d)
  const bits=(hash^(hash>>15))&254
  const offset=bits<240?bits%48:bits-192
  return f(f(x*data[offset])+f(y*data[offset+1]))
}
function perlin(seed:number,x:number,y:number){
  const i=floor(x),j=floor(y),a=f(x-i),b=f(y-j),c=f(a-1),d=f(b-1)
  const t=fade(a)
  const left=mix(gradient(seed,i,j,a,b),gradient(seed,i+1,j,c,b),t)
  const right=mix(gradient(seed,i,j+1,a,d),gradient(seed,i+1,j+1,c,d),t)
  return f(mix(left,right,fade(b))*f(1.4247691104677813))
}
const skew=f(.5*f(f(Math.sqrt(3))-1)),unskew=f(f(3-f(Math.sqrt(3)))/6)
function smooth(seed:number,x:number,y:number){
  const i=floor(x),j=floor(y),a=f(x-i),b=f(y-j)
  const t=f(f(a+b)*unskew),u=f(a-t),v=f(b-t),diff=f(a-b)
  // Only four lattice points can contribute to this simplex.
  const contribution=(du:number,dv:number)=>{
    const shift=f((du+dv)*unskew)
    const px=f(u+f(shift-du)),py=f(v+f(shift-dv))
    const r=f(f(f(2/3)-f(px*px))-f(py*py))
    if(r<=0)return 0
    return f(f(f(r*r)*f(r*r))*gradient(seed,i+du,j+dv,px,py))
  }
  let value=f(contribution(0,0)+contribution(1,1))
  if(t>unskew){
    value=f(value+(f(a+diff)>1?contribution(2,1):contribution(0,1)))
    value=f(value+(f(b-diff)>1?contribution(1,2):contribution(1,0)))
  }else{
    value=f(value+(f(a+diff)<0?contribution(-1,0):contribution(1,0)))
    value=f(value+(f(b-diff)<0?contribution(0,-1):contribution(0,1)))
  }
  return f(value*f(18.24196194486065))
}

export class Noise extends Resource {
  get_noise_2d(_x:number,_y:number):number{throw Error('Abstract Noise')}
  get_noise_2dv(v:Vector2){return this.get_noise_2d(v.x,v.y)}
  get_noise_1d(x:number){return this.get_noise_2d(x,0)}
}

export class FastNoiseLite extends Noise {
  static get TYPE_SIMPLEX_SMOOTH(){return 1}
  static get TYPE_PERLIN(){return 3}
  static get FRACTAL_NONE(){return 0}
  static get FRACTAL_FBM(){return 1}
  #type=1
  #seed=0
  #frequency=f(.01)
  #fractal=1
  #octaves=5
  #gain=.5
  #lacunarity=2
  get noise_type(){return this.#type}
  set noise_type(v:number){
    if(v!==1&&v!==3)throw RangeError('Only 2D smooth simplex and Perlin noise are linked')
    this.#type=v
  }
  get seed(){return this.#seed}
  set seed(v:number){this.#seed=v|0}
  get frequency(){return this.#frequency}
  set frequency(v:number){this.#frequency=f(v)}
  get fractal_type(){return this.#fractal}
  set fractal_type(v:number){
    if(v!==0&&v!==1)throw RangeError('Only FBM or no fractal is linked')
    this.#fractal=v
  }
  get fractal_octaves(){return this.#octaves}
  set fractal_octaves(v:number){
    if(!Number.isInteger(v)||v<1||v>32)throw RangeError('Expected 1 to 32 noise octaves')
    this.#octaves=v
  }
  get fractal_gain(){return this.#gain}
  set fractal_gain(v:number){this.#gain=f(v)}
  get fractal_lacunarity(){return this.#lacunarity}
  set fractal_lacunarity(v:number){this.#lacunarity=f(v)}
  get_noise_type(){return this.noise_type}
  set_noise_type(t:number){this.noise_type=t}
  get_seed(){return this.seed}
  set_seed(v:number){this.seed=v}
  get_frequency(){return this.frequency}
  set_frequency(v:number){this.frequency=v}
  get_noise_2d(x:number,y:number){
    x=f(f(x)*this.#frequency);y=f(f(y)*this.#frequency)
    const sample=this.#type===1?smooth:perlin
    if(this.#type===1){const s=f(f(x+y)*skew);x=f(x+s);y=f(y+s)}
    if(this.#fractal===0)return sample(this.#seed,x,y)
    const gain=Math.abs(this.#gain)
    let bound=1,amp=gain,sum=0
    for(let i=1;i<this.#octaves;i++){
      bound=f(bound+amp);amp=f(amp*gain)
    }
    amp=f(1/bound)
    for(let i=0;i<this.#octaves;i++){
      sum=f(sum+f(sample(this.#seed+i,x,y)*amp))
      x=f(x*this.#lacunarity);y=f(y*this.#lacunarity)
      amp=f(amp*this.#gain)
    }
    return sum
  }
}
