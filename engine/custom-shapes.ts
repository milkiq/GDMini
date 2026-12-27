import {Color,Vector2,vectorDot} from './value.js'
import {recording,type DrawBuffer,type DrawTarget} from './custom-replay.js'
import type {Affine,Texture,TriangleMesh} from './ports.js'

const white=/* @__PURE__ */new Color(1,1,1)
const zero=/* @__PURE__ */new Vector2()
const f=Math.fround,turn=f(2*Math.PI),feather=1.25,limit=65536
const normal=(v:Vector2)=>new Vector2(v.y,-v.x)
const clear=(c:Color)=>new Color(c.r,c.g,c.b,0)

function check(points:readonly Vector2[],width:number){
  if(!Number.isFinite(width)||points.length>limit||points.some(p=>!Number.isFinite(p.x+p.y)))
    throw RangeError('Invalid canvas path coordinates, width or point count')
}

function quad(indices:number[],a:number,b:number,c:number,d:number){
  indices.push(a,b,c,a,c,d)
}

// GL_POINTS and GL_LINES stay one device pixel wide under a non-uniform
// scale. Expand along the minor screen axis so both backends can use their
// existing indexed triangle and texture paths. A translation reuses the mesh.
function hairline(out:DrawBuffer,path:readonly Vector2[],colors:readonly Color[],strip:boolean,
                  uvs?:readonly Vector2[],texture?:Texture){
  const points=path.slice(),dot=points.length===1
  const indices:number[]=[],ink=colors.length>1?[] as Color[]:undefined,uv=uvs?.length?[] as Vector2[]:undefined
  const step=strip?1:2,n=dot?1:points.length-1
  const color=ink?white:colors[0]??white
  for(let i=0;i<n;i+=step){
    const a=indices.length/6*4,j=dot?0:i+1
    quad(indices,a,a+1,a+2,a+3)
    if(ink){
      const first=colors[strip?Math.min(i,colors.length-1):i/2]
      const last=strip?colors[Math.min(j,colors.length-1)]:first
      ink.push(first,first,last,last)
    }
    if(uv&&uvs)uv.push(uvs[i],uvs[i],uvs[j],uvs[j])
  }
  const mesh={indices,colors:ink,uv,texture}
  let basis:Affine|undefined,sx=0,sy=0,vertices:Vector2[]=[]
  out.commands.push({kind:'polygon',points,color,transform:out.transform,
    project(matrix,display){
      const [a,b,c,d,x,y]=matrix
      if(!basis||a!==basis[0]||b!==basis[1]||c!==basis[2]||d!==basis[3]||sx!==display[0]||sy!==display[3]){
        basis=matrix;sx=display[0];sy=display[3]
        const hx=.5/sx,hy=.5/sy
        const map=(p:Vector2)=>new Vector2(a*p.x+c*p.y,b*p.x+d*p.y)
        vertices=[]
        if(dot){
          const p=map(points[0])
          vertices.push(new Vector2(p.x-hx,p.y-hy),new Vector2(p.x-hx,p.y+hy),
            new Vector2(p.x+hx,p.y+hy),new Vector2(p.x+hx,p.y-hy))
        }else for(let i=0;i<n;i+=step){
          const p=map(points[i]),q=map(points[i+1])
          const edge=Math.abs((q.x-p.x)*sx)>=Math.abs((q.y-p.y)*sy)?new Vector2(0,hy):new Vector2(hx,0)
          vertices.push(p.minus(edge),p.plus(edge),q.plus(edge),q.minus(edge))
        }
      }
      return {kind:'polygon',points:vertices,color,mesh,transform:[1,0,0,1,x,y]}
    }})
}

// Match the width compensation and transparent edge bands of the 4.8
// Compatibility renderer. The two inner vertices form the solid strip.
function strokeSize(width:number,aa:boolean){
  if(!aa)return [width/2,0]
  const t=Math.min(1,Math.max(0,(width-2*feather)/(2*feather)))
  const core=width*.5+(width*.5-feather*.5)*t
  return [core/2,feather*Math.min(1,core)]
}

function lines(out:DrawBuffer,path:readonly Vector2[],colors:readonly Color[],width:number,aa:boolean,strip:boolean){
  check(path,width)
  if(!strip&&(!path.length||path.length%2!==0))
    throw RangeError('Multiline requires non-empty point pairs')
  if(!strip&&colors.length!==1&&colors.length*2!==path.length)
    throw RangeError('Multiline requires one color or one per segment')
  if(path.length<2||width===0)return
  if(width<0)return hairline(out,path,colors,strip)
  const [half,rim]=strokeSize(width,aa)
  const points:Vector2[]=[],indices:number[]=[],ink=aa||colors.length>1?[] as Color[]:undefined
  const color=ink?white:colors[0]??white
  let last=-1
  function row(p:Vector2,axis:Vector2,c:Color,cap=false,end=false){
    const i=points.length,offset=axis.times(half)
    points.push(p.plus(offset),p.minus(offset))
    if(ink){
      const fade=clear(c),inner=cap?fade:c
      ink.push(inner,inner)
      if(aa){
        const outer=axis.times(half+rim)
        points.push(p.plus(outer),p.minus(outer))
        ink.push(fade,fade)
      }
    }
    if(last>=0){
      quad(indices,last+1,i+1,i,last)
      if(aa){
        for(let k=0;k<2;k++){
          const a=last+k,b=i+k
          if(end)quad(indices,a,a+2,b+2,b)
          else quad(indices,a+2,a,b,b+2)
        }
      }
    }
    last=i
  }
  if(!strip){
    for(let i=0;i<path.length;i+=2){
      const p=path[i],q=path[i+1]
      if(p.equals(q))continue
      const c=colors[i/2]??colors[0],dir=q.minus(p).normalized(),axis=normal(dir)
      last=-1
      if(aa)row(p.minus(dir.times(rim)),axis,c,true)
      row(p,axis,c)
      row(q,axis,c)
      if(aa)row(q.plus(dir.times(rim)),axis,c,true,true)
    }
  }else{
    const final=path.length-1
    const near=(a:number,b:number)=>Math.abs(a-b)<1e-5*Math.max(1,Math.abs(a))
    const loop=near(path[0].x,path[final].x)&&near(path[0].y,path[final].y)
    let first=1,back=final-1
    while(first<=final&&path[first].equals(path[0]))first++
    if(first>final)return
    while(path[back].equals(path[final]))back--
    const startDir=path[first].minus(path[0]).normalized(),endDir=path[final].minus(path[back]).normalized()
    let prev=loop?endDir:startDir
    for(let i=0;i<=final;i++){
      const p=path[i],c=colors[Math.min(i,colors.length-1)]??white
      const dir=i===final?(loop?startDir:endDir):p.equals(path[i+1])?prev:path[i+1].minus(p).normalized()
      const mid=normal(prev.plus(dir)).normalized(),dot=vectorDot(mid,normal(dir))
      const axis=dot<1e-5?normal(dir):mid.times(Math.min(3,1/dot))
      if(aa&&!loop&&i===0)row(p.minus(startDir.times(rim)),axis,c,true)
      row(p,axis,c)
      if(aa&&!loop&&i===final)row(p.plus(endDir.times(rim)),axis,c,true,true)
      prev=dir
    }
  }
  if(indices.length)out.commands.push({kind:'polygon',transform:out.transform,points,color,mesh:{indices,colors:ink}})
}

function dashed(out:DrawBuffer,from:Vector2,to:Vector2,color:Color,width:number,dash:number,aligned:boolean,aa:boolean){
  check([from,to],width)
  dash=f(dash)
  if(!Number.isFinite(dash)||dash<=0)throw RangeError('Dash length must be finite and positive')
  const diff=to.minus(from),length=diff.length()
  if(length<dash)return lines(out,[from,to],[color],width,aa,false)
  const ratio=f(length/dash)
  let steps=aligned?Math.ceil(ratio):Math.floor(ratio)
  if(steps%2===0)steps--
  if(steps>=limit)throw RangeError('Too many dash endpoints')
  // Only the first and last dashes absorb the residual length. An unaligned
  // path stops at its last complete dash, even when another dash would fit partly.
  const dir=diff.normalized(),step=dir.times(dash),stride=step.times(2)
  let cursor=aligned?from.plus(dir.times((length-f(steps*dash))*.5)):from
  const pairs:Vector2[]=[]
  for(let i=0;i<steps;i+=2){
    pairs.push(i?cursor:from,aligned&&i===steps-1?to:cursor.plus(step))
    cursor=cursor.plus(stride)
  }
  lines(out,pairs,[color],width,aa,false)
}

function ellipsePoint(center:Vector2,x:number,y:number,angle:number){
  return center.plus(new Vector2(x*f(Math.cos(angle)),y*f(Math.sin(angle))))
}
function ellipse(out:DrawBuffer,center:Vector2,x:number,y:number,color:Color,fill:boolean,width:number,aa:boolean){
  if(![x,y,width,center.x,center.y].every(Number.isFinite))throw RangeError('Invalid ellipse')
  const segments=64,points:Vector2[]=[],step=turn/segments
  if(!fill&&width<2*Math.max(x,y)){
    for(let i=0;i<segments;i++)points.push(ellipsePoint(center,x,y,f(step*i)))
    points.push(points[0])
    return lines(out,points,[color],width,aa,true)
  }
  if(!fill){x+=width*.5;y+=width*.5}
  if(aa){x=Math.max(0,x-feather*.25);y=Math.max(0,y-feather*.25)}
  if((!x||!y)&&!aa)return
  const rim=feather*(Math.max(x,y)<.5?Math.max(x,y):1)
  const indices:number[]=[],colors=aa?[white]:undefined,fade=clear(white)
  points.push(center)
  for(let i=0;i<segments;i++){
    const angle=f(step*i),a=points.length,b=i===segments-1?1:a+(aa?2:1)
    points.push(ellipsePoint(center,x,y,angle))
    indices.push(0,a,b)
    if(colors){
      points.push(ellipsePoint(center,x+rim,y+rim,angle))
      colors.push(white,fade)
      quad(indices,a+1,a,b,b+1)
    }
  }
  out.commands.push({kind:'polygon',transform:out.transform,points,color,mesh:{indices,colors}})
}

export const shapeMethods={
  draw_dashed_line(this:DrawTarget,from:Vector2,to:Vector2,color:Color,width=-1,dash=2,aligned=true,antialiased=false){
    dashed(this[recording](),from,to,color,width,dash,aligned,antialiased)
  },
  draw_multiline(this:DrawTarget,points:readonly Vector2[],color:Color,width=-1,antialiased=false){
    lines(this[recording](),points,[color],width,antialiased,false)
  },
  draw_multiline_colors(this:DrawTarget,points:readonly Vector2[],colors:readonly Color[],width=-1,antialiased=false){
    lines(this[recording](),points,colors,width,antialiased,false)
  },
  draw_polyline_colors(this:DrawTarget,points:readonly Vector2[],colors:readonly Color[],width=-1,antialiased=false){
    lines(this[recording](),points,colors,width,antialiased,true)
  },
  draw_ellipse(this:DrawTarget,pos:Vector2,major:number,minor:number,color:Color,filled=true,width=-1,antialiased=false){
    ellipse(this[recording](),pos,major,minor,color,filled,width,antialiased)
  },
  draw_ellipse_arc(this:DrawTarget,center:Vector2,major:number,minor:number,from:number,to:number,count:number,
                   color:Color,width=-1,antialiased=false){
    const out=this[recording]()
    if(!Number.isSafeInteger(count)||count>limit||count<0)throw RangeError('Invalid ellipse arc point count')
    if(count<2||from===to)return
    const delta=Math.min(turn,Math.max(-turn,f(f(to)-f(from)))),points:Vector2[]=[]
    for(let i=0;i<count;i++){
      const angle=f(f(f(i/(count-1))*delta)+f(from))
      points.push(ellipsePoint(center,major,minor,angle))
    }
    lines(out,points,[color],width,antialiased,true)
  },
  draw_primitive(this:DrawTarget,path:readonly Vector2[],colors:readonly Color[],uvs:readonly Vector2[],texture:Texture|null=null){
    const out=this[recording](),n=path.length
    if(n<1||n>4)throw RangeError('A canvas primitive needs one to four points')
    check(path,1)
    const points=path.slice(),color=colors[0]??white
    const ink=points.map((_,i)=>colors[i]??color),uv=points.map((_,i)=>uvs[i]??zero)
    if(n<3)return hairline(out,points,ink,true,uv,texture??undefined)
    const mesh:TriangleMesh={indices:n===3?[0,1,2]:[0,1,2,0,2,3],colors:ink,uv,texture:texture??undefined}
    out.commands.push({kind:'polygon',transform:out.transform,points,color:white,mesh})
  }
}
