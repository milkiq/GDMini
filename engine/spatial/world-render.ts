import type {Handle} from './graphics-port.js'
import {Color,Vector2,Vector3} from '../value.js'
import {Device,type Draw,type Frame} from './gpu.js'
import {Mesh,Texture,Material,quad,type Surface} from './resources.js'
import {shaderSource} from './shader.js'
import {standard} from './standard.js'
import {Lights,environmentFrame} from './lighting.js'
import {skinShader} from './skin-gpu.js'
import {drawSky,skyFrame} from './sky-render.js'
import {drawFog} from './solid-fog.js'
import type {Palette} from './skeleton.js'
declare const GDMINI_SPATIAL_SKIN:boolean
declare const GDMINI_SPATIAL_SKY:boolean
declare const GDMINI_SPATIAL_ENVIRONMENT:boolean
declare const GDMINI_SPATIAL_CSG:boolean
import {Geometry3D,Light3D,Camera3D} from './nodes.js'
import {Basis,CameraProjection,Transform3D,multiply4,minus,length,up,right,rad} from './math.js'

type Item=Draw&{order:number,depth:number,cull:number,cast:number,blend:boolean,test:boolean,write:boolean,flip:boolean,layers:number}
type ShadowTarget={fbo:Handle,depth:Handle,buffer:Handle|null,width:number}
const plane=quad()
export class WorldRenderer {
  // undefined until the first caster, null if this context cannot render shadows.
  private target?:ShadowTarget|null
  constructor(readonly device:Device,private readonly label:(n:Geometry3D)=>Texture|null){}
  private freeShadow(fbo:Handle|null,depth:Handle|null,buffer:Handle|null){
    const gl=this.device.gl
    if(fbo)gl.deleteFramebuffer?.(fbo)
    if(depth)gl.deleteTexture?.(depth)
    if(buffer)gl.deleteRenderbuffer(buffer)
  }
  private shadowTarget(width:number,format:24|16|'rgba'):ShadowTarget|null{
    const gl=this.device.gl,packed=format==='rgba'
    if(packed&&[gl.createRenderbuffer,gl.bindRenderbuffer,gl.renderbufferStorage,
        gl.framebufferRenderbuffer,gl.deleteRenderbuffer].some(fn=>typeof fn!=='function'))return null
    let fbo:Handle|null=null,depth:Handle|null=null,buffer:Handle|null=null,complete=false
    try{
      fbo=gl.createFramebuffer()
      if(!fbo)return null
      depth=gl.createTexture()
      if(!depth)return null
      gl.bindFramebuffer(gl.FRAMEBUFFER,fbo)
      gl.bindTexture(gl.TEXTURE_2D,depth)
      const internal=packed?gl.RGBA8:format===24?gl.DEPTH_COMPONENT24:gl.DEPTH_COMPONENT16
      const type=packed?gl.UNSIGNED_BYTE:format===24?gl.UNSIGNED_INT:gl.UNSIGNED_SHORT
      gl.texImage2D(gl.TEXTURE_2D,0,internal,width,width,0,packed?gl.RGBA:gl.DEPTH_COMPONENT,type,null)
      // Packed bytes must be decoded and compared before filtering.
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,packed?gl.NEAREST:gl.LINEAR)
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,packed?gl.NEAREST:gl.LINEAR)
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE)
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE)
      if(packed){
        buffer=gl.createRenderbuffer()
        if(!buffer)return null
        gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,depth,0)
        gl.bindRenderbuffer(gl.RENDERBUFFER,buffer)
        gl.renderbufferStorage(gl.RENDERBUFFER,gl.DEPTH_COMPONENT16,width,width)
        gl.framebufferRenderbuffer(gl.FRAMEBUFFER,gl.DEPTH_ATTACHMENT,gl.RENDERBUFFER,buffer)
      }else{
        gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_COMPARE_MODE,gl.COMPARE_REF_TO_TEXTURE)
        gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_COMPARE_FUNC,gl.LEQUAL)
        gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.DEPTH_ATTACHMENT,gl.TEXTURE_2D,depth,0)
        gl.drawBuffers?.([gl.NONE]);gl.readBuffer?.(gl.NONE)
      }
      const status=gl.checkFramebufferStatus(gl.FRAMEBUFFER)
      if(buffer)gl.bindRenderbuffer(gl.RENDERBUFFER,null)
      gl.bindTexture(gl.TEXTURE_2D,null)
      gl.bindFramebuffer(gl.FRAMEBUFFER,null)
      complete=status!=null&&status===gl.FRAMEBUFFER_COMPLETE
      return complete?{fbo,depth,buffer,width}:null
    }catch{
      // Some mini-game bridges throw for unsupported attachments.
      return null
    }finally{
      if(!complete)this.freeShadow(fbo,depth,buffer)
    }
  }
  private createShadow(){
    const gl=this.device.gl,width=Math.min(Number(gl.getParameter(gl.MAX_TEXTURE_SIZE)),1024)
    if(!(width>0))return null
    return this.shadowTarget(width,24)??this.shadowTarget(width,16)??this.shadowTarget(width,'rgba')
  }
  dispose(){
    if(this.target)this.freeShadow(this.target.fbo,this.target.depth,this.target.buffer)
    this.target=undefined
  }
  private collect(eye:Transform3D,geometry:Geometry3D[],mask:number,lights:Lights){
    const items:Item[]=[]
    for(const n of geometry){
      if(!(n.layers&mask)||n.transparency>=1)continue
      let pose=n.global_transform
      let image:Texture|null=null,rect:number[]|undefined
      const label=n.$kind==='Label3D'
      const sprite=n.$spriteDraw?.()
      const mesh:Mesh=(typeof GDMINI_SPATIAL_CSG==='undefined'||GDMINI_SPATIAL_CSG)&&n.$bakedCsg!==undefined?
        n.$bakedCsg:n.mesh??n.multimesh?.mesh
      if(n.$spriteDraw){
        if(!sprite)continue
        image=sprite.texture
        rect=sprite.rect
      }else if(label){
        image=this.label(n)
        if(!image)continue
        const w=image.get_width()*n.pixel_size,h=image.get_height()*n.pixel_size
        if(n.billboard){
          const basis=n.billboard===2?Basis.looking_at(minus(pose.origin,eye.origin),up):eye.basis
          pose=new Transform3D(basis.compose(Basis.from_scale(pose.basis.get_scale())),pose.origin)
        }
        if(n.axis===1)pose=pose.compose(new Transform3D(Basis.fromAxis(right,-90*rad)))
        if(n.axis===0)pose=pose.compose(new Transform3D(Basis.fromAxis(up,90*rad)))
        const shift=new Vector3(n.offset.x*n.pixel_size+(n.centered?0:w/2),n.offset.y*n.pixel_size-(n.centered?0:h/2),0)
        pose=pose.compose(new Transform3D(Basis.from_scale(new Vector3(w,h,1)),shift))
      }else if(!mesh)continue
      const position=eye.basis.inverseTransform(minus(pose.origin,eye.origin))
      if(n.visibility_range_begin>0||n.visibility_range_end>0){
        const distance=length(position)
        if(distance<n.visibility_range_begin||n.visibility_range_end>0&&distance>=n.visibility_range_end)continue
      }
      const z=position.z-n.sorting_offset,selected=lights.select(n.layers,position)
      const model=pose.matrix(),flip=pose.basis.determinant()<0
      const add=(surface:Surface,mat:Material|null)=>{
        let shader=mat?.shader?.code?shaderSource(mat.shader.code):standard(mat,label,n.shaded)
        let skin:Palette|undefined
        if((typeof GDMINI_SPATIAL_SKIN==='undefined'||GDMINI_SPATIAL_SKIN)&&surface[10]?.length){
          skin=n.$skinPalette?.()
          if(skin?.data.length)shader=skinShader(shader,surface)
        }
        const modes=shader.modes
        const blend=shader.alpha||modes.has('blend_mul')||modes.has('blend_add')||modes.has('blend_sub')||
          modes.has('blend_premul_alpha')||n.transparency>0
        const cull=modes.has('cull_disabled')||label?2:modes.has('cull_front')?1:mat?.cull_mode??0
        const cast=n.cast_shadow
        const params=mat?.shader?mat.$params:label?{albedo_color:n.modulate,albedo_texture:image}:mat??undefined
        items.push({surface,shader,model,instance:n.$params,params,rect,texture:image,multi:n.multimesh,
          layers:n.layers,lights:selected,skin,tint:sprite?.tint,
          path:mat?.shader?.resource_path,opacity:1-n.transparency,order:mat?.render_priority??n.render_priority,
          depth:z,cull,cast,blend,flip,test:!modes.has('depth_test_disabled')&&!n.no_depth_test&&!mat?.no_depth_test,
          write:!modes.has('depth_draw_never')&&(!blend||modes.has('depth_draw_always'))})
      }
      const passes=(surface:Surface,mat:Material|null)=>{
        add(surface,mat)
        if(!mat?.next_pass)return
        const seen=new Set([mat])
        for(let m:Material|null=mat.next_pass;m;m=m.next_pass){
          if(seen.has(m))throw Error('Cyclic material next_pass')
          seen.add(m)
          add(surface,m)
        }
      }
      const surfaces:Surface[]=sprite?[sprite.surface]:label?[plane]:n.$morph?.surfaces()??mesh.get_surfaces()
      for(let i=0;i<surfaces.length;i++){
        passes(surfaces[i],n.get_active_material(i)??sprite?.material??mesh?.surface_get_material(i)??null)
        if(n.material_overlay)passes(surfaces[i],n.material_overlay)
      }
    }
    return items.sort((a,b)=>+a.blend-+b.blend||a.order-b.order||(a.blend?a.depth-b.depth:b.depth-a.depth))
  }
  private cull(cmd:Item,shadow:boolean,reverse=false){
    const gl=this.device.gl
    if(cmd.cull===2||shadow&&cmd.cast===2)gl.disable(gl.CULL_FACE)
    else{
      gl.enable(gl.CULL_FACE)
      gl.cullFace(((cmd.cull===1)!==cmd.flip)!==reverse?gl.FRONT:gl.BACK)
    }
  }
  private shadow(scene:Frame,items:Item[],sun:Light3D,frustum:CameraProjection){
    const gl=this.device.gl
    if(this.target===undefined)this.target=this.createShadow()
    if(!this.target)return
    const {depth,width,fbo,buffer}=this.target,packed=!!buffer
    const basis=sun.global_basis.orthonormalized()
    // Fit one stable orthographic map to the visible receivers. Snap its
    // origin to texels to prevent crawling shadows under a moving camera.
    const range=Math.min(sun.directional_shadow_max_distance||frustum.far,frustum.far)
    const distances=items.filter(c=>c.depth<0&&c.depth>=-range).map(c=>-c.depth)
    distances.sort((a,b)=>a-b)
    const distance=distances[distances.length>>1]??range*.5
    const extent=Math.max(1,Math.max(frustum.half.x,frustum.half.y)*(frustum.ortho?1:distance)*2.2)
    const center=frustum.eye.transform(new Vector3(0,0,-distance))
    const local=basis.inverseTransform(center),step=extent/width
    const snap=(v:number)=>Math.round(v/step)*step
    const eye=new Transform3D(basis,basis.transform(new Vector3(snap(local.x),snap(local.y),local.z+range)))
    const projection=new CameraProjection(eye,new Vector2(width,width),true,true,extent,.001,2*range).matrix()
    const view=eye.inverse().matrix()
    const frame:Frame={width,height:width,viewport:[0,0,width,width],projection,view,
      eye:eye.matrix(),camera:scene.eye,time:scene.time,packDepth:packed}
    gl.bindFramebuffer(gl.FRAMEBUFFER,fbo)
    gl.viewport(0,0,width,width)
    gl.disable(gl.SCISSOR_TEST);gl.disable(gl.BLEND)
    gl.enable(gl.DEPTH_TEST);gl.depthMask(true)
    if(packed){gl.disable(gl.DITHER);gl.clearColor(1,1,1,1)}
    gl.clear(gl.DEPTH_BUFFER_BIT|(packed?gl.COLOR_BUFFER_BIT:0))
    gl.enable(gl.POLYGON_OFFSET_FILL);gl.polygonOffset(1,2)
    for(const cmd of items){
      if(!cmd.cast||!(cmd.layers&sun.shadow_caster_mask)||
         cmd.blend&&cmd.cast!==3&&!cmd.shader.modes.has('depth_prepass_alpha'))continue
      this.cull(cmd,true,sun.shadow_reverse_cull_face)
      this.device.draw(frame,cmd,true)
    }
    gl.disable(gl.POLYGON_OFFSET_FILL)
    if(packed)gl.enable(gl.DITHER)
    scene.shadow={depth,packed,matrix:multiply4(projection,view),
      bias:[step*(sun.shadow_bias+sun.shadow_normal_bias*.25)/(2*range),sun.shadow_blur/width,sun.shadow_opacity]}
  }
  render(view:Frame,camera:Camera3D,nodes:Light3D[],env:any,background:Color,geometry:Geometry3D[],fbo:Handle|null,
         transparent=false){
    const gl=this.device.gl
    const frustum=camera.frustum(),eye=frustum.eye,inv=eye.inverse()
    const lights=new Lights(inv,nodes,camera.cull_mask)
    const items=this.collect(eye,geometry,camera.cull_mask,lights)
    const scene:Frame={...view,view:inv.matrix(),eye:eye.matrix(),projection:frustum.matrix()}
    environmentFrame(scene,env,background,frustum.far)
    gl.depthFunc(gl.LEQUAL)
    if(lights.shadow&&items.some(i=>i.cast))this.shadow(scene,items,lights.shadow,frustum)
    gl.bindFramebuffer(gl.FRAMEBUFFER,fbo)
    gl.viewport(...scene.viewport)
    gl.disable(gl.SCISSOR_TEST)
    gl.depthMask(true);gl.clear(gl.DEPTH_BUFFER_BIT)
    if((typeof GDMINI_SPATIAL_SKY==='undefined'||GDMINI_SPATIAL_SKY)&&env?.sky){
      skyFrame(scene,env,frustum,nodes,camera.cull_mask)
      if(scene.sky&&!transparent&&env.background_mode===2)drawSky(this.device,scene)
    }
    if((typeof GDMINI_SPATIAL_ENVIRONMENT==='undefined'||GDMINI_SPATIAL_ENVIRONMENT)&&
        !transparent&&scene.fog&&env.background_mode<=1)
      drawFog(this.device,scene,env,background,frustum,nodes,camera.cull_mask)
    const prepass=items.filter(cmd=>cmd.cast!==3&&cmd.test&&cmd.shader.modes.has('depth_prepass_alpha'))
    if(prepass.length){
      gl.enable(gl.DEPTH_TEST)
      gl.colorMask(false,false,false,false)
      try{
        for(const cmd of prepass){
          this.cull(cmd,false)
          this.device.draw(scene,cmd,true)
        }
      }finally{gl.colorMask(true,true,true,true)}
    }
    for(const cmd of items){
      if(cmd.cast===3)continue
      this.cull(cmd,false)
      gl.depthMask(cmd.write)
      gl.depthFunc(cmd.shader.modes.has('depth_test_inverted')?gl.GREATER:gl.LEQUAL)
      if(cmd.test)gl.enable(gl.DEPTH_TEST)
      else gl.disable(gl.DEPTH_TEST)
      if(!cmd.blend)gl.disable(gl.BLEND)
      else{
        gl.enable(gl.BLEND)
        gl.blendEquation(cmd.shader.modes.has('blend_sub')?gl.FUNC_REVERSE_SUBTRACT:gl.FUNC_ADD)
        if(cmd.shader.modes.has('blend_mul'))gl.blendFunc(gl.DST_COLOR,gl.ZERO)
        else if(cmd.shader.modes.has('blend_add')||cmd.shader.modes.has('blend_sub'))gl.blendFunc(gl.SRC_ALPHA,gl.ONE)
        else if(cmd.shader.modes.has('blend_premul_alpha'))gl.blendFunc(gl.ONE,gl.ONE_MINUS_SRC_ALPHA)
        else gl.blendFuncSeparate(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA,gl.ONE,gl.ONE_MINUS_SRC_ALPHA)
      }
      this.device.draw(scene,cmd)
    }
    gl.blendEquation(gl.FUNC_ADD)
    gl.depthMask(true);gl.disable(gl.CULL_FACE);gl.disable(gl.DEPTH_TEST)
  }
}
