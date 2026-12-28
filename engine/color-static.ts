// HSV, RGBE9995 and named colors follow Godot 4.8 core/math/color.cpp
// and color_names.inc. Copyright Godot Engine contributors, Godot-MIT.txt.
// OKHSL is adapted from thirdparty/misc/ok_color.h, build/OkColor-MIT.txt.
/*!
Copyright(c) 2021 Björn Ottosson

Permission is hereby granted, free of charge, to any person obtaining a copy of
this software and associated documentation files (the "Software"), to deal in
the Software without restriction, including without limitation the rights to
use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies
of the Software, and to permit persons to whom the Software is furnished to do
so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
*/
import {Color} from './value.js'

const f=Math.fround
function scalar(n:number){
  if(typeof n!=='number'||!Number.isFinite(f(n)))throw TypeError('Expected a finite float for Color')
  return f(n)
}

export function color_from_hsv(h:number,s:number,v:number,alpha=1):Color{
  if(arguments.length<3||arguments.length>4)throw TypeError('Color.from_hsv expects 3 or 4 arguments')
  h=scalar(h);s=scalar(s);v=scalar(v);alpha=scalar(alpha)
  if(s===0)return new Color(v,v,v,alpha)
  // fmod preserves the sign. Negative sectors take Godot's default branch.
  const phase=f(h*6)%6,i=Math.floor(phase),x=f(phase-i)
  const p=f(v*f(1-s)),q=f(v*f(1-f(s*x))),t=f(v*f(1-f(s*f(1-x))))
  switch(i){
    case 0:return new Color(v,t,p,alpha)
    case 1:return new Color(q,v,p,alpha)
    case 2:return new Color(p,v,t,alpha)
    case 3:return new Color(p,q,v,alpha)
    case 4:return new Color(t,p,v,alpha)
    default:return new Color(v,p,q,alpha)
  }
}

export function color_from_rgbe9995(packed:number):Color{
  if(arguments.length!==1||!Number.isSafeInteger(packed))throw TypeError('Color.from_rgbe9995 expects an exact integer')
  const unit=2**((packed>>>27)-24)
  return new Color((packed&511)*unit,(packed>>>9&511)*unit,(packed>>>18&511)*unit)
}

const named:Readonly<Record<string,number>>={
  ALICEBLUE:0xF0F8FFFF,ANTIQUEWHITE:0xFAEBD7FF,AQUA:0x00FFFFFF,AQUAMARINE:0x7FFFD4FF,
  AZURE:0xF0FFFFFF,BEIGE:0xF5F5DCFF,BISQUE:0xFFE4C4FF,BLACK:0x000000FF,
  BLANCHEDALMOND:0xFFEBCDFF,BLUE:0x0000FFFF,BLUEVIOLET:0x8A2BE2FF,BROWN:0xA52A2AFF,
  BURLYWOOD:0xDEB887FF,CADETBLUE:0x5F9EA0FF,CHARTREUSE:0x7FFF00FF,CHOCOLATE:0xD2691EFF,
  CORAL:0xFF7F50FF,CORNFLOWERBLUE:0x6495EDFF,CORNSILK:0xFFF8DCFF,CRIMSON:0xDC143CFF,
  CYAN:0x00FFFFFF,DARKBLUE:0x00008BFF,DARKCYAN:0x008B8BFF,DARKGOLDENROD:0xB8860BFF,
  DARKGRAY:0xA9A9A9FF,DARKGREEN:0x006400FF,DARKKHAKI:0xBDB76BFF,DARKMAGENTA:0x8B008BFF,
  DARKOLIVEGREEN:0x556B2FFF,DARKORANGE:0xFF8C00FF,DARKORCHID:0x9932CCFF,DARKRED:0x8B0000FF,
  DARKSALMON:0xE9967AFF,DARKSEAGREEN:0x8FBC8FFF,DARKSLATEBLUE:0x483D8BFF,DARKSLATEGRAY:0x2F4F4FFF,
  DARKTURQUOISE:0x00CED1FF,DARKVIOLET:0x9400D3FF,DEEPPINK:0xFF1493FF,DEEPSKYBLUE:0x00BFFFFF,
  DIMGRAY:0x696969FF,DODGERBLUE:0x1E90FFFF,FIREBRICK:0xB22222FF,FLORALWHITE:0xFFFAF0FF,
  FORESTGREEN:0x228B22FF,FUCHSIA:0xFF00FFFF,GAINSBORO:0xDCDCDCFF,GHOSTWHITE:0xF8F8FFFF,
  GOLD:0xFFD700FF,GOLDENROD:0xDAA520FF,GRAY:0xBEBEBEFF,GREEN:0x00FF00FF,
  GREENYELLOW:0xADFF2FFF,HONEYDEW:0xF0FFF0FF,HOTPINK:0xFF69B4FF,INDIANRED:0xCD5C5CFF,
  INDIGO:0x4B0082FF,IVORY:0xFFFFF0FF,KHAKI:0xF0E68CFF,LAVENDER:0xE6E6FAFF,
  LAVENDERBLUSH:0xFFF0F5FF,LAWNGREEN:0x7CFC00FF,LEMONCHIFFON:0xFFFACDFF,LIGHTBLUE:0xADD8E6FF,
  LIGHTCORAL:0xF08080FF,LIGHTCYAN:0xE0FFFFFF,LIGHTGOLDENROD:0xFAFAD2FF,LIGHTGRAY:0xD3D3D3FF,
  LIGHTGREEN:0x90EE90FF,LIGHTPINK:0xFFB6C1FF,LIGHTSALMON:0xFFA07AFF,LIGHTSEAGREEN:0x20B2AAFF,
  LIGHTSKYBLUE:0x87CEFAFF,LIGHTSLATEGRAY:0x778899FF,LIGHTSTEELBLUE:0xB0C4DEFF,LIGHTYELLOW:0xFFFFE0FF,
  LIME:0x00FF00FF,LIMEGREEN:0x32CD32FF,LINEN:0xFAF0E6FF,MAGENTA:0xFF00FFFF,
  MAROON:0xB03060FF,MEDIUMAQUAMARINE:0x66CDAAFF,MEDIUMBLUE:0x0000CDFF,MEDIUMORCHID:0xBA55D3FF,
  MEDIUMPURPLE:0x9370DBFF,MEDIUMSEAGREEN:0x3CB371FF,MEDIUMSLATEBLUE:0x7B68EEFF,MEDIUMSPRINGGREEN:0x00FA9AFF,
  MEDIUMTURQUOISE:0x48D1CCFF,MEDIUMVIOLETRED:0xC71585FF,MIDNIGHTBLUE:0x191970FF,MINTCREAM:0xF5FFFAFF,
  MISTYROSE:0xFFE4E1FF,MOCCASIN:0xFFE4B5FF,NAVAJOWHITE:0xFFDEADFF,NAVYBLUE:0x000080FF,
  OLDLACE:0xFDF5E6FF,OLIVE:0x808000FF,OLIVEDRAB:0x6B8E23FF,ORANGE:0xFFA500FF,
  ORANGERED:0xFF4500FF,ORCHID:0xDA70D6FF,PALEGOLDENROD:0xEEE8AAFF,PALEGREEN:0x98FB98FF,
  PALETURQUOISE:0xAFEEEEFF,PALEVIOLETRED:0xDB7093FF,PAPAYAWHIP:0xFFEFD5FF,PEACHPUFF:0xFFDAB9FF,
  PERU:0xCD853FFF,PINK:0xFFC0CBFF,PLUM:0xDDA0DDFF,POWDERBLUE:0xB0E0E6FF,
  PURPLE:0xA020F0FF,REBECCAPURPLE:0x663399FF,RED:0xFF0000FF,ROSYBROWN:0xBC8F8FFF,
  ROYALBLUE:0x4169E1FF,SADDLEBROWN:0x8B4513FF,SALMON:0xFA8072FF,SANDYBROWN:0xF4A460FF,
  SEAGREEN:0x2E8B57FF,SEASHELL:0xFFF5EEFF,SIENNA:0xA0522DFF,SILVER:0xC0C0C0FF,
  SKYBLUE:0x87CEEBFF,SLATEBLUE:0x6A5ACDFF,SLATEGRAY:0x708090FF,SNOW:0xFFFAFAFF,
  SPRINGGREEN:0x00FF7FFF,STEELBLUE:0x4682B4FF,TAN:0xD2B48CFF,TEAL:0x008080FF,
  THISTLE:0xD8BFD8FF,TOMATO:0xFF6347FF,TRANSPARENT:0xFFFFFF00,TURQUOISE:0x40E0D0FF,
  VIOLET:0xEE82EEFF,WEBGRAY:0x808080FF,WEBGREEN:0x008000FF,WEBMAROON:0x800000FF,
  WEBPURPLE:0x800080FF,WHEAT:0xF5DEB3FF,WHITE:0xFFFFFFFF,WHITESMOKE:0xF5F5F5FF,
  YELLOW:0xFFFF00FF,YELLOWGREEN:0x9ACD32FF
}

export function color_from_string(text:string,fallback:Color):Color{
  if(arguments.length!==2||typeof text!=='string'||!(fallback instanceof Color))
    throw TypeError('Color.from_string expects a String and a Color')
  const digits=text.startsWith('#')?text.slice(1):text
  if(/^(?:[a-fA-F0-9]{3,4}|[a-fA-F0-9]{6}|[a-fA-F0-9]{8})$/.test(digits)){
    const n=Number.parseInt(digits,16),length=digits.length
    if(length<5){
      const rgba=length===4?n:n*16+15
      return new Color((rgba>>>12)/15,(rgba>>>8&15)/15,(rgba>>>4&15)/15,(rgba&15)/15)
    }
    return rgbaBytes(length===8?n:n*256+255)
  }
  const name=text.replace(/[ _'.-]/g,'').toUpperCase()
  return Object.prototype.hasOwnProperty.call(named,name)?rgbaBytes(named[name]):fallback
}

function rgbaBytes(n:number){
  return new Color((n>>>24)/255,(n>>>16&255)/255,(n>>>8&255)/255,(n&255)/255)
}

export function colorFromValue(input:unknown,alpha?:unknown):Color{
  if(arguments.length<1||arguments.length>2||arguments.length===2&&typeof alpha!=='number')
    throw TypeError('Color requires a String or Color and optional float alpha')
  const color=typeof input==='string'?color_from_string(input,new Color()):input
  if(!(color instanceof Color))throw TypeError('Color requires a String or Color')
  return new Color(color.r,color.g,color.b,typeof alpha==='number'?scalar(alpha):color.a)
}

// Reference arithmetic uses float intermediates, including the fitted
// polynomial coefficients. Rounding only at the end changes saturated hues.
type Triple=readonly [number,number,number]
const add=(a:number,b:number)=>f(f(a)+f(b))
const mul=(a:number,b:number)=>f(f(a)*f(b))
const div=(a:number,b:number)=>f(f(a)/f(b))
const cube=(x:number)=>mul(mul(x,x),x)
const fourth=(x:number)=>mul(cube(x),x)
const clip=(x:number)=>Math.max(0,Math.min(1,x))
const red:Triple=[4.0767416621,-3.3077115913,.2309699292]
const green:Triple=[-1.2684380046,2.6097574011,-.3413193965]
const blue:Triple=[-.0041960863,-.7034186147,1.7076147010]

function dot(row:Triple,x:number,y:number,z:number){
  return add(add(mul(row[0],x),mul(row[1],y)),mul(row[2],z))
}
function linear(L:number,a:number,b:number):Triple{
  const l=cube(add(add(L,mul(.3963377774,a)),mul(.2158037573,b)))
  const m=cube(add(add(L,mul(-.1055613458,a)),mul(-.0638541728,b)))
  const s=cube(add(add(L,mul(-.0894841775,a)),mul(-1.291485548,b)))
  return [dot(red,l,m,s),dot(green,l,m,s),dot(blue,l,m,s)]
}
function transfer(x:number){
  return clip(x<=f(.0031308)?mul(12.92,x):add(mul(1.055,Math.pow(x,f(1/2.4))),-.055))
}
function derivative(k:number,x:number){
  return mul(mul(mul(3,k),x),x)
}
function second(k:number,x:number){
  return mul(mul(mul(6,k),k),x)
}
function halley(row:Triple,k:Triple,L:number,C:number,upper:boolean){
  const l=add(L,mul(C,k[0])),m=add(L,mul(C,k[1])),s=add(L,mul(C,k[2]))
  const value=add(dot(row,cube(l),cube(m),cube(s)),upper?-1:0)
  const d=dot(row,derivative(k[0],l),derivative(k[1],m),derivative(k[2],s))
  const d2=dot(row,second(k[0],l),second(k[1],m),second(k[2],s))
  const den=add(mul(d,d),-mul(mul(.5,value),d2))
  if(!upper)return div(mul(-value,d),den)
  const u=div(d,den)
  return u>=0?mul(-value,u):3.4028234663852886e38
}

function cusp(a:number,b:number,k:Triple){
  let row:Triple,c0:number,c1:number,c2:number,c3:number,c4:number
  if(add(mul(-1.88170328,a),mul(-.80936493,b))>1){
    row=red;c0=1.19086277;c1=1.76576728;c2=.59662641;c3=.75515197;c4=.56771245
  }else if(add(mul(1.81444104,a),mul(-1.19445276,b))>1){
    row=green;c0=.73956515;c1=-.45954404;c2=.08285427;c3=.1254107;c4=.14503204
  }else{
    row=blue;c0=1.35733652;c1=-.00915799;c2=-1.1513021;c3=-.50559606;c4=.00692167
  }
  let sat=add(add(add(add(c0,mul(c1,a)),mul(c2,b)),mul(mul(c3,a),a)),mul(mul(c4,a),b))
  sat=add(sat,halley(row,k,1,sat,false))
  const [r,g,z]=linear(1,mul(sat,a),mul(sat,b))
  const L=f(Math.cbrt(div(1,Math.max(r,g,z))))
  return {L,C:mul(L,sat)}
}

// Intersect a constant-lightness ray with the sRGB gamut, then interpolate
// smoothly between its neutral, intermediate and maximum chroma.
function chromaRange(L:number,a:number,b:number):Triple{
  const k:Triple=[add(mul(.3963377774,a),mul(.2158037573,b)),
    add(mul(-.1055613458,a),mul(-.0638541728,b)),add(mul(-.0894841775,a),mul(-1.291485548,b))]
  const tip=cusp(a,b,k)
  let max:number
  if(L<=tip.L)max=div(mul(tip.C,L),tip.L)
  else{
    max=div(mul(tip.C,add(L,-1)),add(tip.L,-1))
    const level=add(mul(L,add(1,-max)),mul(max,L))
    max=add(max,Math.min(halley(red,k,level,max,true),halley(green,k,level,max,true),halley(blue,k,level,max,true)))
  }
  const scale=div(max,Math.min(mul(L,div(tip.C,tip.L)),mul(add(1,-L),div(tip.C,add(1,-tip.L)))))
  let u=add(add(-4.24894561,mul(5.38770819,b)),mul(4.69891013,a))
  u=add(add(-2.13704948,mul(-10.02301043,b)),mul(a,u))
  u=add(add(-2.19557347,mul(1.75198401,b)),mul(a,u))
  u=add(.11516993,div(1,add(add(7.44778970,mul(4.15901240,b)),mul(a,u))))
  let v=add(add(.00299215,mul(-.45399568,b)),mul(-.14661872,a))
  v=add(add(-.27087943,mul(.61223990,b)),mul(a,v))
  v=add(add(.40370612,mul(.90148123,b)),mul(a,v))
  v=add(.11239642,div(1,add(add(1.61320320,mul(-.68124379,b)),mul(a,v))))
  const x=mul(L,u),y=mul(add(1,-L),v)
  const mid=mul(mul(.9,scale),Math.sqrt(f(Math.sqrt(div(1,add(div(1,fourth(x)),div(1,fourth(y))))))))
  const p=mul(L,.4),q=mul(add(1,-L),.8)
  const base=f(Math.sqrt(div(1,add(div(1,mul(p,p)),div(1,mul(q,q))))))
  return [base,mid,max]
}

function chroma(L:number,a:number,b:number,s:number){
  const [base,mid,max]=chromaRange(L,a,b)
  const low=s<f(.8),width=add(1,-.8)
  const t=low?mul(1.25,s):div(add(s,-.8),width)
  const slope=low?mul(.8,base):div(mul(mul(mul(mul(width,mid),mid),1.25),1.25),base)
  const bend=add(1,-div(slope,low?mid:add(max,-mid)))
  return add(low?0:mid,div(mul(t,slope),add(1,-mul(bend,t))))
}

export function color_from_ok_hsl(h:number,s:number,l:number,alpha=1):Color{
  if(arguments.length<3||arguments.length>4)throw TypeError('Color.from_ok_hsl expects 3 or 4 arguments')
  h=scalar(h);s=scalar(s);l=scalar(l);alpha=clip(scalar(alpha))
  if(l===1||l===0)return new Color(l,l,l,alpha)
  const angle=mul(mul(2,Math.PI),h),a=f(Math.cos(angle)),b=f(Math.sin(angle))
  const L=div(add(mul(l,l),mul(.206,l)),mul(div(add(1,.206),add(1,.03)),add(l,.03)))
  const C=chroma(L,a,b,s)
  const rgb=linear(L,mul(C,a),mul(C,b))
  return new Color(transfer(rgb[0]),transfer(rgb[1]),transfer(rgb[2]),alpha)
}

// Inverse used by the color picker. Each segment of the chroma curve above
// has C - offset = t * slope / (1 - bend * t), so it can be inverted directly.
export function linearToOkHsl({r,g,b}:Color){
  const l=Math.cbrt(.4122214708*r+.5363325363*g+.0514459929*b)
  const m=Math.cbrt(.2119034982*r+.6806995451*g+.1073969566*b)
  const z=Math.cbrt(.0883024619*r+.2817188376*g+.6299787005*b)
  const L=clip(.2104542553*l+.793617785*m-.0040720468*z)
  const x=1.9779984951*l-2.428592205*m+.4505937099*z
  const y=.0259040371*l+.7827717662*m-.808675766*z
  const C=Math.hypot(x,y),t=1.206/1.03*L-.206
  const light=clip((t+Math.sqrt(t*t+4*.03*1.206/1.03*L))/2)
  if(C<1e-7||L<=0||L>=1)return {h:0,s:0,l:light}
  const axisA=x/C,axisB=y/C
  const [base,mid,max]=chromaRange(L,axisA,axisB)
  const low=C<mid,delta=low?C:C-mid
  const slope=low?.8*base:.2*mid*mid*1.25*1.25/base
  const bend=1-slope/(low?mid:max-mid)
  const s=delta/(slope+bend*delta)
  return {h:(Math.atan2(axisB,axisA)/(2*Math.PI)+1)%1,s:clip(low?.8*s:.8+.2*s),l:light}
}
