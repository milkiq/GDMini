const f = Math.fround
export class Vector2 {
  readonly x: number; readonly y: number
  constructor(x=0, y=0) { this.x=f(x); this.y=f(y) }
  equals(b:Vector2){return this.x===b.x&&this.y===b.y}
  plus(b:Vector2){return new Vector2(this.x+b.x,this.y+b.y)}
  minus(b:Vector2){return new Vector2(this.x-b.x,this.y-b.y)}
  times(k:number){const m=f(k);return new Vector2(this.x*m,this.y*m)}
  length(){return f(Math.sqrt(f(f(this.x*this.x)+f(this.y*this.y))))}
  normalized(){const len=this.length();return len ? new Vector2(this.x/len,this.y/len) : new Vector2()}
}

export function vectorComponent(v:Vector2,index:number){
  if(index!==0&&index!==1)throw RangeError('Vector2 index out of bounds')
  return index===0?v.x:v.y
}
export function vectorLimitLength(v:Vector2,length=1){
  if(typeof length!=='number')throw TypeError('Vector2.limit_length expects a number')
  const size=v.length(),limit=f(length)
  return size>0&&limit<size?new Vector2(v.x/size,v.y/size).times(limit):v
}
export function colorProduct(a:Color,b:Color){
  return new Color(a.r*b.r,a.g*b.g,a.b*b.b,a.a*b.a)
}
export function vectorWithComponent(v:Vector2,index:number,value:number){
  if(index!==0&&index!==1)throw RangeError('Vector2 index out of bounds')
  if(typeof value!=='number')throw TypeError('Expected a numeric Vector2 component')
  return index===0?new Vector2(value,v.y):new Vector2(v.x,value)
}
export function vectorDivide(v:Vector2,k:number){
  const scalar=f(k)
  return new Vector2(v.x/scalar,v.y/scalar)
}
export function vectorRatio(v:Vector2,b:Vector2){return new Vector2(v.x/b.x,v.y/b.y)}
export function vectorProduct(v:Vector2,b:Vector2){return new Vector2(v.x*b.x,v.y*b.y)}
export function vectorRound(v:Vector2){
  const round=(x:number)=>x<0?-Math.round(-x):Math.round(x)
  return new Vector2(round(v.x),round(v.y))
}
export function rectExpand(r:Rect2,p:Vector2){
  const origin=new Vector2(Math.min(r.position.x,p.x),Math.min(r.position.y,p.y)),end=r.end
  return new Rect2(origin,new Vector2(Math.max(end.x,p.x),Math.max(end.y,p.y)).minus(origin))
}
export function rectGrowIndividual(r:Rect2,left:number,top:number,right:number,bottom:number){
  const start=new Vector2(left,top)
  return new Rect2(r.position.minus(start),r.size.plus(start.plus(new Vector2(right,bottom))))
}
export function rectGrow(r:Rect2,amount:number){return rectGrowIndividual(r,amount,amount,amount,amount)}
export function rectCenter(r:Rect2){return r.position.plus(r.size.times(.5))}
export function vectorAspect(v:Vector2|Vector2i){return f(f(v.x)/f(v.y))}

// Keep additional Vector2 builtins as individual functions. A game linking
// only normalized() can omit the other methods from a minified bundle.
export function vectorLengthSquared(v:Vector2){return f(f(v.x*v.x)+f(v.y*v.y))}
export function vectorAngle(v:Vector2){return f(Math.atan2(v.y,v.x))}
export function vectorDot(v:Vector2,b:Vector2){return f(f(v.x*b.x)+f(v.y*b.y))}
export function vectorAngleTo(v:Vector2,b:Vector2){
  const cross=f(f(v.x*b.y)-f(v.y*b.x))
  return f(Math.atan2(cross,vectorDot(v,b)))
}
export function vectorDistanceSquared(v:Vector2,b:Vector2){return vectorLengthSquared(v.minus(b))}
export function vectorDistance(v:Vector2,b:Vector2){return v.minus(b).length()}
export function vectorRotated(v:Vector2,angle:number){
  const s=f(Math.sin(f(angle))),c=f(Math.cos(f(angle)))
  return new Vector2(f(v.x*c)-f(v.y*s),f(v.x*s)+f(v.y*c))
}
export function vectorLerp(v:Vector2,b:Vector2,t:number){return v.plus(b.minus(v).times(t))}
export function vectorMin(v:Vector2,b:Vector2){return new Vector2(Math.min(v.x,b.x),Math.min(v.y,b.y))}
export function vectorMax(v:Vector2,b:Vector2){return new Vector2(Math.max(v.x,b.x),Math.max(v.y,b.y))}
export function vectoriMin(v:Vector2i,b:Vector2i){return new Vector2i(Math.min(v.x,b.x),Math.min(v.y,b.y))}
export function vectoriMax(v:Vector2i,b:Vector2i){return new Vector2i(Math.max(v.x,b.x),Math.max(v.y,b.y))}
// Four-component data also occurs in 2D margins and camera limits.
export class Vector3 {
  constructor(readonly x=0,readonly y=0,readonly z=0){
    this.x=f(x);this.y=f(y);this.z=f(z)
  }
  equals(b:Vector3){return this.x===b.x&&this.y===b.y&&this.z===b.z}
}
export class Vector3i {
  constructor(readonly x=0,readonly y=0,readonly z=0){
    this.x=x|0;this.y=y|0;this.z=z|0
  }
  equals(b:Vector3i){return this.x===b.x&&this.y===b.y&&this.z===b.z}
}
export function vectorFromAngle(radians:number) {
  if(typeof radians!=='number')throw TypeError('Vector2.from_angle expects a number')
  const angle=f(radians)
  return new Vector2(Math.cos(angle),Math.sin(angle))
}
// Data used by scripts that handle multiple kinds of values. This introduces
// no camera, rendering or physics dependency.
export class Quaternion {
  constructor(readonly x=0,readonly y=0,readonly z=0,readonly w=1){
    this.x=f(x);this.y=f(y);this.z=f(z);this.w=f(w)
  }
  equals(b:Quaternion){return this.x===b.x&&this.y===b.y&&this.z===b.z&&this.w===b.w}
}
export function quaternionFromEuler(angles:Vector3){
  if(!(angles instanceof Vector3))throw TypeError('Quaternion.from_euler expects Vector3')
  // Multiply the Y, X and Z rotations in Godot's default order, with a
  // single precision rounding step after each real_t operation.
  const sx=f(Math.sin(f(angles.x*.5))),cx=f(Math.cos(f(angles.x*.5)))
  const sy=f(Math.sin(f(angles.y*.5))),cy=f(Math.cos(f(angles.y*.5)))
  const sz=f(Math.sin(f(angles.z*.5))),cz=f(Math.cos(f(angles.z*.5)))
  const x=f(cy*sx),y=f(sy*cx),z=f(-sy*sx),w=f(cy*cx)
  return new Quaternion(f(x*cz)+f(y*sz),f(y*cz)-f(x*sz),f(z*cz)+f(w*sz),f(w*cz)-f(z*sz))
}
export class Vector4 {
  constructor(readonly x=0,readonly y=0,readonly z=0,readonly w=0){
    this.x=f(x);this.y=f(y);this.z=f(z);this.w=f(w)
  }
  equals(b:Vector4){return this.x===b.x&&this.y===b.y&&this.z===b.z&&this.w===b.w}
}
export class Vector4i {
  constructor(readonly x=0,readonly y=0,readonly z=0,readonly w=0){
    this.x=x|0;this.y=y|0;this.z=z|0;this.w=w|0
  }
  equals(b:Vector4i){return this.x===b.x&&this.y===b.y&&this.z===b.z&&this.w===b.w}
}
export class Color {
  constructor(readonly r=0,readonly g=0,readonly b=0,readonly a=1){
    this.r=f(r);this.g=f(g);this.b=f(b);this.a=f(a)
  }
  equals(b:Color){return this.r===b.r&&this.g===b.g&&this.b===b.b&&this.a===b.a}
}

// Integer grid coordinates are signed 32-bit, independent of real_t rounding.
export class Vector2i {
  readonly x:number
  readonly y:number
  constructor(x=0,y=0){this.x=x|0;this.y=y|0}
  equals(b:Vector2i){return this.x===b.x&&this.y===b.y}
  plus(b:Vector2i){return new Vector2i(this.x+b.x,this.y+b.y)}
  minus(b:Vector2i){return new Vector2i(this.x-b.x,this.y-b.y)}
  times(k:number){return new Vector2i(Math.imul(this.x,k),Math.imul(this.y,k))}
}

export class Rect2i {
  constructor(readonly position=new Vector2i(),readonly size=new Vector2i()){}
  equals(b:Rect2i){return this.position.equals(b.position)&&this.size.equals(b.size)}
  get end(){return this.position.plus(this.size)}
  has_point(p:Vector2i){return p.x>=this.position.x&&p.y>=this.position.y&&p.x<this.end.x&&p.y<this.end.y}
}

// Keep packed storage distinguishable after a GDScript Variant erases its
// declared type. A WeakMap keeps array indices and enumeration unchanged.
let packedKinds:WeakMap<readonly unknown[],number>|undefined
export function markPacked<T>(items:T[],kind:29|30|31|32|33|34|35|36|37|38):T[]{
  packedKinds??=new WeakMap()
  packedKinds.set(items,kind)
  return items
}
export function packedType(items:readonly unknown[]){return packedKinds?.get(items)??28}
export function safeInteger(x:number){
  if(!Number.isSafeInteger(x))throw RangeError('Integer outside exact JS number range')
  return x
}
// Both typed and Variant String.find use code point indices, including
// negative offsets relative to the last possible match.
export function stringFind(s:string,needle:string,start=0){
  const letters=Array.from(s)
  safeInteger(start)
  if(!needle.length)return -1
  if(start<0)start+=letters.length-Array.from(needle).length+1
  if(start<0||start>=letters.length)return -1
  const at=s.indexOf(needle,letters.slice(0,start).join('').length)
  return at<0?-1:Array.from(s.slice(0,at)).length
}
export function checkedCast<T>(value:unknown,ctor:new()=>T):T|null{
  if(value==null)return null
  if(!(value instanceof ctor))throw TypeError('Incompatible script reference')
  return value
}

// GDScript "as" on native references is a soft cast. Evaluate its source once.
export function nativeAs<T>(value:unknown,ctor:abstract new(...args:never[])=>T):T|null{
  return value instanceof ctor?value:null
}

export class Rect2 {
  constructor(readonly position=new Vector2(),readonly size=new Vector2()){}
  equals(b:Rect2){return this.position.equals(b.position)&&this.size.equals(b.size)}
  get end(){return this.position.plus(this.size)}
  has_point(point:Vector2){
    const x=point.x-this.position.x,y=point.y-this.position.y
    return x>=0&&y>=0&&x<this.size.x&&y<this.size.y
  }
}
