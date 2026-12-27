import {Color} from './value.js'
import {color_from_hsv} from './color-static.js'
import {nearReal} from './vector-math.js'

const f=Math.fround
type Channel='r'|'g'|'b'|'a'
type Extra='r8'|'g8'|'b8'|'a8'|'h'|'s'|'v'
function channel(x:number){
  const v=f(x*255)
  return Math.sign(v)*Math.round(Math.abs(v))
}
const byte=(x:number)=>Math.min(255,Math.max(0,x))
export function colorHSV({r,g,b}:Color){
  const v=Math.max(r,g,b),chroma=f(v-Math.min(r,g,b))
  const h=chroma===0?0:v===r?(g-b)/chroma:v===g?2+(b-r)/chroma:4+(r-g)/chroma
  return {h:f((h<0?h+6:h)/6),s:v===0?0:f(chroma/v),v}
}
export function colorField(c:Color,key:Extra){
  if(key==='h'||key==='s'||key==='v')return colorHSV(c)[key]
  return byte(channel(c[key[0] as Channel]))
}
export function colorUpdate(c:Color,key:Extra,value:number){
  if(key==='h'||key==='s'||key==='v'){
    const hsv=colorHSV(c)
    hsv[key]=value
    return color_from_hsv(hsv.h,hsv.s,hsv.v,c.a)
  }
  const x=byte(Math.trunc(value))/255
  return new Color(key==='r8'?x:c.r,key==='g8'?x:c.g,key==='b8'?x:c.b,key==='a8'?x:c.a)
}
export function color8(r:number,g:number,b:number,a=255){return new Color(r/255,g/255,b/255,a/255)}
export function colorHex(n:number){return color8(n>>>24,n>>>16&255,n>>>8&255,n&255)}
export function colorHTMLValid(s:string){return /^#?(?:[a-f\d]{3,4}|[a-f\d]{6}|[a-f\d]{8})$/i.test(s)}
export function colorHTML(s:string){
  if(!colorHTMLValid(s))return new Color()
  let raw=s[0]==='#'?s.slice(1):s
  if(raw.length<5)raw=raw.replace(/./g,c=>c+c)
  return colorHex(parseInt(raw.length===6?raw+'ff':raw,16))
}
export function colorToHTML(c:Color,alpha=true){
  return (alpha?[c.r,c.g,c.b,c.a]:[c.r,c.g,c.b]).map(x=>byte(channel(x)).toString(16).padStart(2,'0')).join('')
}
function pack(r:number,g:number,b:number,a:number){
  return ((channel(r)<<24)|((channel(g)&255)<<16)|((channel(b)&255)<<8)|(channel(a)&255))>>>0
}
export function colorRGBA(c:Color){return pack(c.r,c.g,c.b,c.a)}
export function colorARGB(c:Color){return pack(c.a,c.r,c.g,c.b)}
export function colorABGR(c:Color){return pack(c.a,c.b,c.g,c.r)}
function rgb(c:Color,op:(x:number)=>number){return new Color(op(c.r),op(c.g),op(c.b),c.a)}
export function colorLinear(c:Color){
  return rgb(c,x=>x<f(.04045)?x*f(1/12.92):f((x+.055)/1.055)**f(2.4))
}
export function colorSrgb(c:Color){return rgb(c,x=>x<f(.0031308)?x*f(12.92):1.055*x**f(1/f(2.4))-.055)}
export function colorLuminance(c:Color){return f(f(f(f(.2126)*c.r)+f(f(.7152)*c.g))+f(f(.0722)*c.b))}
export function colorInvert(c:Color){return rgb(c,x=>1-x)}
export function colorLight(c:Color,weight:number){return rgb(c,x=>x+f(f(1-x)*f(weight)))}
export function colorDark(c:Color,weight:number){return rgb(c,x=>x*f(1-f(weight)))}
export function colorClamp(c:Color,min=new Color(0,0,0,0),max=new Color(1,1,1)){
  const clip=(k:Channel)=>c[k]<min[k]?min[k]:c[k]>max[k]?max[k]:c[k]
  return new Color(clip('r'),clip('g'),clip('b'),clip('a'))
}
export function colorBlend(c:Color,over:Color){
  const remaining=f(1-over.a),alpha=f(f(c.a*remaining)+over.a)
  if(!alpha)return new Color(0,0,0,0)
  const mix=(x:number,y:number)=>f(f(f(x*c.a)*remaining)+f(y*over.a))/alpha
  return new Color(mix(c.r,over.r),mix(c.g,over.g),mix(c.b,over.b),alpha)
}
export function colorIsEqual(c:Color,b:Color){
  return nearReal(c.r,b.r)&&nearReal(c.g,b.g)&&nearReal(c.b,b.b)&&nearReal(c.a,b.a)
}
export function colorBinary(c:Color,b:Color|number,op:string){
  const apply=(k:Channel)=>{
    const y=typeof b==='number'?f(b):b[k]
    switch(op){
      case '+':return c[k]+y
      case '-':return c[k]-y
      case '*':return c[k]*y
      case '/':return c[k]/y
    }
    throw TypeError('Invalid color operator')
  }
  return new Color(apply('r'),apply('g'),apply('b'),apply('a'))
}
export function colorNegative(c:Color){return new Color(1-c.r,1-c.g,1-c.b,1-c.a)}
