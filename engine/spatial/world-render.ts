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
const plane=quad()
export class WorldRenderer {
  private target?:{fbo:Handle,depth:Handle,width:number}
  constructor(readonly device:Device,private readonly label:(n:Geometry3D)=>Texture|null){}
  private createShadow(){
    const gl=this.device.gl
    const fbo=gl.createFramebuffer(),depth=gl.createTexture()
    if(!depth||!fbo)throw Error('WebGL shadow target allocation failed')
    const width=Math.min(Number(gl.getParameter(gl.MAX_TEXTURE_SIZE)),1024)
    gl.bindFramebuffer(gl.FRAMEBUFFER,fbo)
    gl.bindTexture(gl.TEXTURE_2D,depth)
    gl.texImage2D(gl.TEXTURE_2D,0,gl.DEPTH_COMPONENT24,width,width,0,gl.DEPTH_COMPONENT,gl.UNSIGNED_INT,null)
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_COMPARE_MODE,gl.COMPARE_REF_TO_TEXTURE)
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_COMPARE_FUNC,gl.LEQUAL)
    gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.DEPTH_ATTACHMENT,gl.TEXTURE_2D,depth,0)
    gl.drawBuffers([gl.NONE]);gl.readBuffer(gl.NONE)
    if(gl.checkFramebufferStatus(gl.FRAMEBUFFER)!==gl.FRAMEBUFFER_COMPLETE)throw Error('WebGL depth textures required')
    gl.bindTexture(gl.TEXTURE_2D,null)
    return {fbo,depth,width}
  }
  dispose(){
    const gl=this.device.gl
    if(this.target){gl.deleteFramebuffer(this.target.fbo);gl.deleteTexture(this.target.depth);this.target=undefined}
  }
  private collect(eye:Transform3D,geometry:Geometry3D[],mask:number,lights:Lights){
    const items:Item[]=[]
    for(const n of geometry){
      if(!(n.layers&mask)||n.transparency>=1)continue
      let pose=n.global_transform
      let image:Texture|null=null,rect:number[]|undefined
      const sprite=n.$kind==='Sprite3D'||n.$kind==='Label3D'
      const mesh:Mesh=(typeof GDMINI_SPATIAL_CSG==='undefined'||GDMINI_SPATIAL_CSG)&&n.$bakedCsg!==undefined?
        n.$bakedCsg:n.mesh??n.multimesh?.mesh
      if(sprite){
        image=n.$kind==='Label3D'?this.label(n):n.texture
        if(!image)continue
        let w=image.get_width(),h=image.get_height(),x=0,y=0
        if(n.region_enabled&&n.region_rect){
          x=n.region_rect.position.x;y=n.region_rect.position.y
          w=n.region_rect.size.x;h=n.region_rect.size.y
        }
        if(image.atlas){
          x+=image.region.position.x;y+=image.region.position.y;image=image.atlas
        }
        const cols=n.hframes??1,rows=n.vframes??1,frame=n.frame??0
        w/=cols;h/=rows;x+=frame%cols*w;y+=Math.floor(frame/cols)*h
        if(n.flip_h){x+=w;w=-w}
        if(n.flip_v){y+=h;h=-h}
        rect=[x/image.get_width(),y/image.get_height(),w/image.get_width(),h/image.get_height()]
        w=Math.abs(w)*n.pixel_size;h=Math.abs(h)*n.pixel_size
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
        let shader=mat?.shader?.code?shaderSource(mat.shader.code):standard(mat,sprite,n.shaded)
        let skin:Palette|undefined
        if((typeof GDMINI_SPATIAL_SKIN==='undefined'||GDMINI_SPATIAL_SKIN)&&surface[10]?.length){
          skin=n.$skinPalette?.()
          if(skin?.data.length)shader=skinShader(shader,surface)
        }
        const modes=shader.modes
        const blend=shader.alpha||modes.has('blend_mul')||modes.has('blend_add')||modes.has('blend_sub')||
          modes.has('blend_premul_alpha')||n.transparency>0
        const cull=modes.has('cull_disabled')||sprite?2:modes.has('cull_front')?1:mat?.cull_mode??0
        const cast=n.cast_shadow
        const params=mat?.shader?mat.$params:sprite?{albedo_color:n.modulate,albedo_texture:image}:mat??undefined
        items.push({surface,shader,model,instance:n.$params,params,rect,texture:image,multi:n.multimesh,
          layers:n.layers,lights:selected,skin,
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
      const surfaces:Surface[]=sprite?[plane]:n.$morph?.surfaces()??mesh.get_surfaces()
      for(let i=0;i<surfaces.length;i++){
        passes(surfaces[i],n.get_active_material(i)??mesh?.surface_get_material(i)??null)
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
    const {depth,width,fbo}=this.target??=this.createShadow()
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
    const frame:Frame={width,height:width,viewport:[0,0,width,width],projection,view,eye:eye.matrix(),camera:scene.eye,time:scene.time}
    gl.bindFramebuffer(gl.FRAMEBUFFER,fbo)
    gl.viewport(0,0,width,width)
    gl.disable(gl.SCISSOR_TEST);gl.disable(gl.BLEND)
    gl.enable(gl.DEPTH_TEST);gl.depthMask(true);gl.clear(gl.DEPTH_BUFFER_BIT)
    gl.enable(gl.POLYGON_OFFSET_FILL);gl.polygonOffset(1,2)
    for(const cmd of items){
      if(!cmd.cast||!(cmd.layers&sun.shadow_caster_mask)||
         cmd.blend&&cmd.cast!==3&&!cmd.shader.modes.has('depth_prepass_alpha'))continue
      this.cull(cmd,true,sun.shadow_reverse_cull_face)
      this.device.draw(frame,cmd,true)
    }
    gl.disable(gl.POLYGON_OFFSET_FILL)
    scene.shadow={depth,matrix:multiply4(projection,view),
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
