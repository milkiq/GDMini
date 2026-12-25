// XSH-RR PCG32, Godot 4.8 global Math::randf (one uint32, unlike RandomPCG::randf).
// Use 32-bit limbs so the emitted module needs no BigInt or native extension.
const f=Math.fround
// @GlobalScope.randf_range uses RandomPCG::randd. The exponent draw and
// the two significand draws must advance the same global stream as randf().
export function randf_range(stream:RandomStream,from:number,to:number){
  const prefix=stream.randi()
  if(!prefix)return from
  const high=(stream.randi()|0x80000000)>>>0,low=(stream.randi()|1)>>>0
  const value=(high*4294967296+low)*2**(-64-Math.clz32(prefix))
  return value*(to-from)+from
}
function highProduct(a:number,b:number){
  const a0=a&65535,a1=a>>>16,b0=b&65535,b1=b>>>16
  return a1*b1+Math.floor((a1*b0+a0*b1+((a0*b0)>>>16))/65536)
}
export class RandomStream {
  #low=0
  #high=0
  constructor(seed=Math.floor(Math.random()*0x20000000000000)){this.seed(seed)}
  seed(value:number){
    if(!Number.isSafeInteger(value))throw RangeError('Random seed outside exact JS number range')
    // First LCG step from 0 yields (default_sequence << 1) | 1.
    const lo=0xeecf029f+(value>>>0)
    this.#low=lo>>>0
    this.#high=(0x280af6fd+Math.floor(value/4294967296)+Number(lo>0xffffffff))>>>0
    this.#next()
  }
  randi(){return this.#next()}
  randi_range(a:number,b:number){
    if(!Number.isSafeInteger(a)||!Number.isSafeInteger(b))throw TypeError('Expected integer random bounds')
    a|=0;b|=0
    if(a===b)return a
    const min=Math.min(a,b),span=Math.max(a,b)-min+1
    // Match the 32-bit PCG rejection threshold, including a full int32
    // range and the zero-draw path for equal bounds.
    const threshold=4294967296%span
    let bits=this.#next()
    while(bits<threshold)bits=this.#next()
    return min+bits%span
  }
  #next(){
    const lo=this.#low,hi=this.#high
    const product=(Math.imul(lo,0x4c957f2d)>>>0)+0xeecf029f
    this.#low=product>>>0
    this.#high=(highProduct(lo,0x4c957f2d)+Math.imul(hi,0x4c957f2d)+
      Math.imul(lo,0x5851f42d)+0x280af6fd+Number(product>0xffffffff))>>>0
    const bits=((hi^(hi>>>18))<<5)|((lo^(lo>>>18)^(hi<<14))>>>27),rot=hi>>>27
    return ((bits>>>rot)|(bits<<(-rot&31)))>>>0
  }
  randf(){
    return f(this.#next())/4294967296
  }
}
