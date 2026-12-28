import {AudioEffect,AudioEffectInstance,finite} from './audio-effect-core.js'
import type {AudioTap} from './audio-port.js'
import {Vector2,markPacked} from './value.js'

type Settings={buffer_length?:number;fft_size?:number}
const f=Math.fround

export class AudioEffectCapture extends AudioEffect {
  private seconds=f(.1)
  private left?:Float32Array
  private right?:Float32Array
  private used=0
  private head=0
  private pushed=0
  private discarded=0
  constructor(info:Settings={},path=''){
    super(path)
    this.buffer_length=info.buffer_length??.1
  }
  get buffer_length(){return this.seconds}
  set buffer_length(value:number){this.seconds=finite(value)}
  get_buffer_length(){return this.seconds}
  set_buffer_length(value:number){this.buffer_length=value}
  get_buffer_length_frames(){return this.left?.length??0}
  get_frames_available(){return this.used}
  can_get_buffer(count:number){return this.used>=count}
  get_pushed_frames(){return this.pushed}
  get_discarded_frames(){return this.discarded}
  clear_buffer(){this.used=this.head=0}
  get_buffer(count:number){
    const result=markPacked<Vector2>([],35)
    if(!Number.isInteger(count)||count<=0||count>this.used)return result
    const mask=this.left!.length-1
    for(let i=0;i<count;i++){
      result.push(new Vector2(this.left![this.head],this.right![this.head]))
      this.head=(this.head+1)&mask
    }
    this.used-=count
    return result
  }
  private write(left:Float32Array,right:Float32Array){
    const mask=this.left!.length-1
    if(left.length>mask-this.used){this.discarded+=left.length;return}
    let at=(this.head+this.used)&mask
    for(let i=0;i<left.length;i++){
      this.left![at]=left[i];this.right![at]=right[i]
      at=(at+1)&mask
    }
    this.used+=left.length
    this.pushed+=left.length
  }
  override _instantiate=(rate:number)=>{
    // As in Godot, the resource owns the ring, the instance writes to it.
    // Changing buffer_length after first use does not resize a live ring.
    if(!this.left){
      const frames=f(this.seconds*rate)
      if(!(frames>0&&frames<2**27))throw RangeError('Invalid capture buffer length')
      const size=2**(32-Math.clz32(Math.floor(frames)))
      this.left=new Float32Array(size)
      this.right=new Float32Array(size)
    }
    this.clear_buffer()
    return new AudioEffectInstance({kind:'capture',feed:(l,r)=>this.write(l,r)},'AudioEffectCaptureInstance')
  }
  override duplicate(){return new AudioEffectCapture({buffer_length:this.seconds})}
}

export class AudioEffectSpectrumAnalyzer extends AudioEffect {
  static get FFT_SIZE_256(){return 0}
  static get FFT_SIZE_512(){return 1}
  static get FFT_SIZE_1024(){return 2}
  static get FFT_SIZE_2048(){return 3}
  static get FFT_SIZE_4096(){return 4}
  static get FFT_SIZE_MAX(){return 5}
  private seconds=2
  private fft=2
  constructor(info:Settings={},path=''){
    super(path)
    this.buffer_length=info.buffer_length??2
    this.fft_size=info.fft_size??2
  }
  get buffer_length(){return this.seconds}
  set buffer_length(value:number){this.seconds=finite(value)}
  get_buffer_length(){return this.seconds}
  set_buffer_length(value:number){this.buffer_length=value}
  get fft_size(){return this.fft}
  set fft_size(value:number){if(Number.isInteger(value)&&value>=0&&value<5)this.fft=value}
  get_fft_size(){return this.fft}
  set_fft_size(value:number){this.fft_size=value}
  override _instantiate=(rate:number)=>new AudioEffectSpectrumAnalyzerInstance(256<<this.fft,rate)
  override duplicate(){return new AudioEffectSpectrumAnalyzer({buffer_length:this.seconds,fft_size:this.fft})}
}

// The public API exposes only the newest complete stereo FFT. Use one
// periodic Hann window, one scratch plane and one magnitude plane per side.
export class AudioEffectSpectrumAnalyzerInstance extends AudioEffectInstance {
  static get MAGNITUDE_AVERAGE(){return 0}
  static get MAGNITUDE_MAX(){return 1}
  private readonly monitor:AudioTap
  private readonly hann:Float32Array
  private readonly left:Float32Array
  private readonly right:Float32Array
  private readonly imag:Float32Array
  private readonly leftBins:Float32Array
  private readonly rightBins:Float32Array
  private offset=0
  constructor(private readonly bins=1024,private readonly rate=44100){
    const size=bins*2
    const monitor:AudioTap={kind:'spectrum',window:size,feed:(l,r)=>this.process(l,r)}
    super(monitor,'AudioEffectSpectrumAnalyzerInstance')
    this.monitor=monitor
    this.left=new Float32Array(size)
    this.right=new Float32Array(size)
    this.imag=new Float32Array(size)
    this.leftBins=new Float32Array(bins)
    this.rightBins=new Float32Array(bins)
    this.hann=Float32Array.from({length:size},(_,i)=>.5-.5*Math.cos(2*Math.PI*i/size))
  }
  private process(left:Float32Array,right:Float32Array){
    for(let i=0;i<left.length;i++){
      const j=this.offset++
      this.left[j]=left[i]*this.hann[j]
      this.right[j]=right[i]*this.hann[j]
      if(this.offset===this.hann.length){
        this.fft(this.left,this.leftBins)
        this.fft(this.right,this.rightBins)
        this.offset=0
      }
    }
  }
  private fft(real:Float32Array,out:Float32Array){
    const n=real.length,imag=this.imag
    imag.fill(0)
    for(let i=1,j=0;i<n;i++){
      let bit=n>>1
      while(j&bit){j^=bit;bit>>=1}
      j^=bit
      if(i<j){const temp=real[j];real[j]=real[i];real[i]=temp}
    }
    for(let half=1;half<n;half*=2){
      const wr=Math.cos(Math.PI/half),wi=-Math.sin(Math.PI/half)
      let c=1,s=0
      for(let i=0;i<half;i++){
        for(let a=i;a<n;a+=2*half){
          const b=a+half,x=c*real[b]-s*imag[b],y=s*real[b]+c*imag[b]
          real[b]=real[a]-x;imag[b]=imag[a]-y
          real[a]+=x;imag[a]+=y
        }
        const next=c*wr-s*wi
        s=s*wr+c*wi;c=next
      }
    }
    for(let i=0;i<this.bins;i++)out[i]=Math.sqrt(real[i]**2+imag[i]**2)/this.bins
  }
  get_magnitude_for_frequency_range(from:number,to:number,mode=1){
    this.monitor.read?.()
    const index=(hz:number)=>Math.max(0,Math.min(this.bins-1,Math.trunc(f(hz)*this.bins/(.5*this.rate))))
    let first=index(from),last=index(to)
    if(last<first)[first,last]=[last,first]
    let l=0,r=0
    if(mode===0){
      for(let i=first;i<=last;i++){l+=this.leftBins[i];r+=this.rightBins[i]}
      l/=last-first+1;r/=last-first+1
    }else for(let i=first;i<=last;i++){l=Math.max(l,this.leftBins[i]);r=Math.max(r,this.rightBins[i])}
    return new Vector2(f(l),f(r))
  }
}
