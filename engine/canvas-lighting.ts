import {Color,Vector2,Vector4,colorProduct} from './value.js'
import {determinant,inverse} from './affine.js'
import {CanvasModulate,Light2D,LightOccluder2D,PointLight2D,DirectionalLight2D} from './lights.js'
import {CanvasShadows,shadowCode,type ShadowLight} from './light-shadows.js'
import {normalInput,normalValues,normalShader,normalContribution} from './canvas-normal.js'
import type {CanvasItem} from './canvas.js'
import type {Affine,DrawCommand,Texture,CanvasEffect,CanvasProgram,UniformSpec,UniformValue} from './ports.js'

declare const GDMINI_CANVAS_LIGHTS:boolean
declare const GDMINI_CANVAS_SHADOWS:boolean
declare const GDMINI_CANVAS_NORMALS:boolean
declare const GDMINI_SHADERS:boolean
type Surface=ReturnType<typeof normalInput>
const white=/* @__PURE__ */new Color(1,1,1)
const hidden=/* @__PURE__ */new Color(0,0,0,0)
type Box={left:number,right:number,top:number,bottom:number}
type Source=ShadowLight&{texture?:Texture,u?:Vector4,v?:Vector4,box?:Box}
type Item={command:DrawCommand,layer:number,order:number,z:number,lightMask?:number,lightMode?:number}
const plain:CanvasProgram={common:'',vertex:'',fragment:'',additive:false,uniforms:[]}
const programs=/* @__PURE__ */new WeakMap<CanvasProgram,Map<string,CanvasProgram>>()

function box(transform:Affine,x:number,y:number,w:number,h:number):Box{
  const [a,b,c,d,tx,ty]=transform
  const ox=tx+a*x+c*y,oy=ty+b*x+d*y
  return {left:ox+Math.min(0,a*w)+Math.min(0,c*h),right:ox+Math.max(0,a*w)+Math.max(0,c*h),
    top:oy+Math.min(0,b*w)+Math.min(0,d*h),bottom:oy+Math.max(0,b*w)+Math.max(0,d*h)}
}
function extent(command:DrawCommand):Box{
  const pose=command.transform
  if(command.kind==='rect')return box(pose,0,0,command.size.x,command.size.y)
  if(command.kind==='image')return box(pose,command.offset.x,command.offset.y,
    command.size?.x??command.texture.width,command.size?.y??command.texture.height)
  let left=Infinity,right=-Infinity,top=Infinity,bottom=-Infinity
  for(const point of command.points){
    const x=pose[0]*point.x+pose[2]*point.y+pose[4],y=pose[1]*point.x+pose[3]*point.y+pose[5]
    left=Math.min(left,x);right=Math.max(right,x);top=Math.min(top,y);bottom=Math.max(bottom,y)
  }
  return {left,right,top,bottom}
}
function overlap(a:Box,b:Box){
  return a.left<b.right&&b.left<a.right&&a.top<b.bottom&&b.top<a.bottom
}

function litProgram(base:CanvasProgram,uniforms:UniformSpec[],common:string,fragment:string):CanvasProgram{
  // An early return in fragment() exits only the material. Lighting and the
  // global canvas tint still run on the material's final COLOR.
  if(base.fragment){
    common+='\nvoid gmPaint();\n'
    fragment='gmPaint();\n'+fragment+'\n}\nvoid gmPaint(){\n'+base.fragment
  }
  return {...base,uniforms,common,fragment}
}
function modulated(base:CanvasEffect,color:Color):CanvasEffect{
  let programsForMaterial=programs.get(base.program)
  if(!programsForMaterial)programs.set(base.program,programsForMaterial=new Map())
  let result=programsForMaterial.get('ambient')
  if(!result){
    result=litProgram(base.program,[...base.program.uniforms,{name:'gmAmbient',type:'vec4'}],
      base.program.common+'\nuniform vec4 gmAmbient;\n','COLOR*=gmAmbient;')
    programsForMaterial.set('ambient',result)
  }
  return {...base,program:result,values:new Map(base.values).set('gmAmbient',color)}
}
function program(base:CanvasProgram,selected:Source[],cast:boolean,surface:Surface){
  const key=selected.length+':'+selected.filter(s=>s.point).length+':'+cast+':'+(surface?.key??0)
  let compiled=programs.get(base)
  if(!compiled)programs.set(base,compiled=new Map())
  const cached=compiled.get(key)
  if(cached)return cached
  const uniforms:UniformSpec[]=base.uniforms.slice()
  let common=base.common+'\n'
  function uniform(name:string,type:UniformSpec['type']='vec4'){
    uniforms.push({name,type})
    common+='uniform '+type+' '+name+';\n'
  }
  uniform('gmLogical','vec2');uniform('gmAmbient');uniform('gmOnly','bool')
  if((typeof GDMINI_CANVAS_SHADOWS==='undefined'||GDMINI_CANVAS_SHADOWS)&&cast){
    uniforms.push({name:'gmBlockers',type:'sampler2D',filter:'nearest'})
    common+=shadowCode
  }
  let fragment=`
    vec4 gmBase=COLOR;
    vec2 gmPixel=SCREEN_UV*gmLogical;
    float gmCovered=0.0;
    if(!gmOnly)COLOR*=gmAmbient;
  `
  if((typeof GDMINI_CANVAS_NORMALS==='undefined'||GDMINI_CANVAS_NORMALS)&&surface){
    const normal=normalShader(surface,uniforms)
    common+=normal.header;fragment+=normal.setup
  }
  for(let i=0;i<selected.length;i++){
    uniform('gmLamp'+i);uniform('gmPower'+i);uniform('gmMode'+i,'int')
    if((typeof GDMINI_CANVAS_NORMALS==='undefined'||GDMINI_CANVAS_NORMALS)&&surface)uniform('gmHeight'+i,'float')
    if(selected[i].point){
      uniform('gmU'+i);uniform('gmV'+i)
      uniforms.push({name:'gmCookie'+i,type:'sampler2D',filter:'linear'})
      common+='uniform sampler2D gmCookie'+i+';\nuniform bool gmOriginOfgmCookie'+i+';\n'
    }
    if((typeof GDMINI_CANVAS_SHADOWS==='undefined'||GDMINI_CANVAS_SHADOWS)&&cast){
      uniform('gmRange'+i);uniform('gmShade'+i)
    }
    fragment+=`{
      vec4 lamp=gmLamp${i},energy=gmPower${i};
      vec4 amount=vec4(gmBase.rgb*energy.rgb,energy.a);
      ${(typeof GDMINI_CANVAS_NORMALS==='undefined'||GDMINI_CANVAS_NORMALS)&&surface?
        normalContribution(i,selected[i].point,!!surface.shine):''}
      ${selected[i].point?`
      vec3 screen=vec3(gmPixel,1.0);
      vec2 q=vec2(dot(screen,gmU${i}.xyz),dot(screen,gmV${i}.xyz));
      if(all(greaterThanEqual(q,vec2(0.0)))&&all(lessThan(q,vec2(1.0)))){
        vec4 c=gmOriented(gmCookie${i},gmOriginOfgmCookie${i},q);
        amount=vec4(amount.rgb*energy.a*c.rgb,c.a);
      }else amount=vec4(0.0);
      `:''}
      ${(typeof GDMINI_CANVAS_SHADOWS==='undefined'||GDMINI_CANVAS_SHADOWS)&&cast?`
      if(amount.a>0.0){
        vec2 ray=gmPixel-${selected[i].point?'lamp.xy':'gmLogical*.5'};
        vec4 shade=gmShade${i};
        shade.a*=amount.a;
        amount=mix(amount,shade,gmOccluded(ray,lamp,gmRange${i}));
      }`:''}
      if(gmMode${i}==2)COLOR.rgb=mix(COLOR.rgb,amount.rgb,amount.a);
      else COLOR.rgb+=amount.rgb*amount.a*(gmMode${i}==1?-1.0:1.0);
      gmCovered+=amount.a;
    }\n`
  }
  fragment+='if(gmOnly)COLOR.a*=gmCovered;'
  const result=litProgram(base,uniforms,common,fragment)
  compiled.set(key,result)
  return result
}

function effect(selected:Source[],ambient:Color,only:boolean,size:Vector2,mask:number,atlas?:Texture,base?:CanvasEffect,
    surface?:Surface,canvasScale=1){
  const cast=!!atlas&&selected.some(s=>s.shadowRow>=0&&(!s.point||(s.node.shadow_item_cull_mask&mask)))
  const values=new Map<string,UniformValue>(base?.values)
  values.set('gmLogical',size);values.set('gmAmbient',ambient);values.set('gmOnly',only)
  if((typeof GDMINI_CANVAS_NORMALS==='undefined'||GDMINI_CANVAS_NORMALS)&&surface)normalValues(surface,values)
  if((typeof GDMINI_CANVAS_SHADOWS==='undefined'||GDMINI_CANVAS_SHADOWS)&&cast)values.set('gmBlockers',atlas!)
  for(let i=0;i<selected.length;i++){
    const s=selected[i],n=s.node,c=n.color
    values.set('gmLamp'+i,new Vector4(s.x,s.y,s.point?0:1,s.range))
    values.set('gmPower'+i,new Color(c.r,c.g,c.b,c.a*n.energy))
    values.set('gmMode'+i,n.blend_mode)
    if((typeof GDMINI_CANVAS_NORMALS==='undefined'||GDMINI_CANVAS_NORMALS)&&surface)
      values.set('gmHeight'+i,s.point?n.height*canvasScale:n.height)
    if(s.point){
      values.set('gmU'+i,s.u!);values.set('gmV'+i,s.v!);values.set('gmCookie'+i,s.texture!)
    }
    if((typeof GDMINI_CANVAS_SHADOWS==='undefined'||GDMINI_CANVAS_SHADOWS)&&cast){
      const row=!s.point||(n.shadow_item_cull_mask&mask)?s.shadowRow:-1
      values.set('gmRange'+i,new Vector4(row,n.shadow_filter===2?6:n.shadow_filter===1?2:0,
        1+Math.max(0,n.shadow_filter_smooth),0))
      values.set('gmShade'+i,n.shadow_color)
    }
  }
  return {...base,program:program(base?.program??plain,selected,cast,surface),
    path:base?.path??'Canvas lighting',time:base?.time??0,values}
}

export class CanvasLighting {
  private readonly tint=new Map<number,Color>()
  private scale?:Map<number,number>
  private readonly sources:Source[]=[]
  private blockers?:CanvasShadows
  constructor(private readonly size:Vector2,private readonly root:object){}
  add(item:CanvasItem,pose:Affine,canvas:number,matrix:Affine){
    if((typeof GDMINI_CANVAS_NORMALS==='undefined'||GDMINI_CANVAS_NORMALS)&&!this.scale?.has(canvas))
      (this.scale??=new Map()).set(canvas,(Math.hypot(matrix[0],matrix[1])+Math.hypot(matrix[2],matrix[3]))*.5)
    if(item instanceof CanvasModulate){
      if(!this.tint.has(canvas))this.tint.set(canvas,item.color)
      return
    }
    if(typeof GDMINI_CANVAS_LIGHTS==='undefined'||GDMINI_CANVAS_LIGHTS){
      if((typeof GDMINI_CANVAS_SHADOWS==='undefined'||GDMINI_CANVAS_SHADOWS)&&item instanceof LightOccluder2D)
        (this.blockers??=new CanvasShadows()).add(item,pose)
      if(!(item instanceof Light2D)||item.editor_only||!item.enabled)return
      if(item instanceof DirectionalLight2D){
        const axis=new Vector2(pose[2],pose[3]).normalized()
        if(!axis.length())return
        this.sources.push({node:item,point:false,x:axis.x,y:axis.y,range:this.size.length()+Math.max(0,item.max_distance),shadowRow:-1})
      }else if(item instanceof PointLight2D){
        const tex=item.texture
        if(!item.range_item_cull_mask||!tex||!tex.width||!tex.height||!item.texture_scale||!determinant(pose))return
        const w=tex.width*item.texture_scale,h=tex.height*item.texture_scale,a=inverse(pose)
        const rect=box(pose,item.offset.x-w*.5,item.offset.y-h*.5,w,h)
        if(rect.left>=this.size.x||rect.top>=this.size.y||rect.right<=0||rect.bottom<=0)return
        const u=new Vector4(a[0]/w,a[2]/w,.5+(a[4]-item.offset.x)/w,0)
        const v=new Vector4(a[1]/h,a[3]/h,.5+(a[5]-item.offset.y)/h,0)
        const reach=Math.hypot(pose[0],pose[1])*(Math.abs(w)*.5+Math.abs(item.offset.x))+
          Math.hypot(pose[2],pose[3])*(Math.abs(h)*.5+Math.abs(item.offset.y))
        this.sources.push({node:item,point:true,x:pose[4],y:pose[5],texture:tex,u,v,box:rect,range:reach,shadowRow:-1})
      }
    }
  }
  apply(items:Item[]){
    if(typeof GDMINI_CANVAS_LIGHTS==='undefined'||GDMINI_CANVAS_LIGHTS)this.sources.sort((a,b)=>+a.point-+b.point)
    const atlas=typeof GDMINI_CANVAS_SHADOWS==='undefined'||GDMINI_CANVAS_SHADOWS?
      this.blockers?.atlas(this.size,this.root,this.sources):undefined
    const cache=new Map<string,CanvasEffect>()
    for(const entry of items){
      if(entry.lightMode===1)continue
      const command=entry.command,only=entry.lightMode===2,ambient=this.tint.get(entry.order)??white
      if((typeof GDMINI_CANVAS_LIGHTS==='undefined'||GDMINI_CANVAS_LIGHTS)&&this.sources.length){
        const mask=entry.lightMask??1,selected:Source[]=[]
        let key=entry.order+'/'+mask+'/'+only,rect:Box|undefined
        // Count only intersecting lights towards the per-item and sampler
        // limits. The main texture, optional shadow atlas and user uniforms
        // share the sixteen fragment texture units guaranteed by WebGL2.
        let samplers=15-(atlas?1:0)-(command.effect?.program.uniforms.filter(s=>s.type==='sampler2D').length??0)
        const surface=typeof GDMINI_CANVAS_NORMALS==='undefined'||GDMINI_CANVAS_NORMALS?normalInput(command):undefined
        if(surface)samplers-=surface.shine?2:1
        for(let i=0;i<this.sources.length&&selected.length<8;i++){
          const source=this.sources[i],n=source.node
          if(entry.layer<n.range_layer_min||entry.layer>n.range_layer_max)continue
          // GLES3 evaluates directional lights across a whole canvas. Only
          // the per-item list of point lights uses z and receiver masks.
          if(source.point){
            if(samplers<=0||!(n.range_item_cull_mask&mask)||entry.z<n.range_z_min||entry.z>n.range_z_max)continue
            if(!command.effect?.program.vertex&&!overlap(source.box!,rect??=extent(command)))continue
            samplers--
          }
          selected.push(source)
          key+='/'+i
        }
        if(selected.length){
          let lighting=command.effect||surface?undefined:cache.get(key)
          if(!lighting){
            lighting=effect(selected,ambient,only,this.size,mask,atlas,command.effect,surface,this.scale?.get(entry.order))
            if(!command.effect&&!surface)cache.set(key,lighting)
          }
          command.effect=lighting;command.effectCanvas=entry.order
          continue
        }
      }
      const shade=only?hidden:ambient
      if(shade===white)continue
      if((typeof GDMINI_SHADERS==='undefined'||GDMINI_SHADERS)&&command.effect){
        command.effect=modulated(command.effect,shade)
        continue
      }
      if(command.kind==='image')command.tint=command.tint?colorProduct(command.tint,shade):shade
      else command.color=colorProduct(command.color,shade)
    }
  }
}
