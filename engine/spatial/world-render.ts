import type {Handle} from './graphics-port.js'
import {Color,Vector2,Vector3} from '../value.js'
import {Device,linearRGB,white,type Draw,type Frame} from './gpu.js'
import {Mesh,Texture,Material,quad,type Surface} from './resources.js'
import {shaderSource} from './shader.js'
import {Geometry3D,Sun,Camera3D} from './nodes.js'
import {Basis,CameraProjection,Transform3D,multiply4,plus,minus,times,normalized,up,right,rad} from './math.js'

type Item=Draw&{order:number,depth:number,cull:number,cast:number,blend:boolean,test:boolean,write:boolean,flip:boolean}
function standard(material:Material|null,sprite:boolean,shaded:boolean){
  const unlit=sprite?!shaded:material?.shading_mode===0
  const blend=sprite||!!material?.transparency
  const vertex=sprite||!!material?.vertex_color_use_as_albedo
  return shaderSource(`shader_type spatial;
  ${unlit?'render_mode unshaded;':''}
  uniform vec4 albedo : source_color = vec4(1.0);
  uniform sampler2D base_map : source_color,filter_linear_mipmap;
  void fragment(){
    vec4 sample_color=texture(base_map,UV)*albedo${vertex?'*COLOR':''};
    ALBEDO=sample_color.rgb;
    ${blend?'ALPHA=sample_color.a;':''}
  }`)
}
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
  private collect(eye:Transform3D,geometry:Geometry3D[],mask:number){
    const items:Item[]=[]
    for(const n of geometry){
      if(!(n.layers&mask)||n.transparency>=1)continue
      let pose=n.global_transform
      let image:Texture|null=null,rect:number[]|undefined
      const sprite=n.$kind==='Sprite3D'||n.$kind==='Label3D'
      const mesh:Mesh=n.mesh??n.multimesh?.mesh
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
      const z=eye.basis.inverseTransform(minus(pose.origin,eye.origin)).z-(n.sorting_offset??0)
      const model=pose.matrix(),flip=pose.basis.determinant()<0
      const add=(surface:Surface,mat:Material|null)=>{
        const shader=mat?.shader?.code?shaderSource(mat.shader.code):standard(mat,sprite,n.shaded)
        const modes=shader.modes
        const blend=shader.alpha||modes.has('blend_mul')||modes.has('blend_add')||n.transparency>0
        const cull=modes.has('cull_disabled')||sprite?2:modes.has('cull_front')?1:mat?.cull_mode??0
        const cast=n.cast_shadow
        const params=mat?.shader?mat.$params:{albedo:sprite?n.modulate:mat?.albedo_color??white,
          base_map:image??mat?.albedo_texture}
        items.push({surface,shader,model,instance:n.$params,params,rect,texture:image,multi:n.multimesh,
          path:mat?.shader?.resource_path,opacity:1-n.transparency,order:mat?.render_priority??n.render_priority,
          depth:z,cull,cast,blend,flip,test:!modes.has('depth_test_disabled')&&!n.no_depth_test&&!mat?.no_depth_test,
          write:!modes.has('depth_draw_never')&&(!blend||modes.has('depth_draw_always'))})
      }
      const surfaces=sprite?[plane]:mesh.get_surfaces()
      for(let i=0;i<surfaces.length;i++){
        add(surfaces[i],n.get_active_material(i)??surfaces[i].material??mesh?.material)
        if(n.material_overlay)add(surfaces[i],n.material_overlay)
      }
    }
    return items.sort((a,b)=>+a.blend-+b.blend||a.order-b.order||(a.blend?a.depth-b.depth:b.depth-a.depth))
  }
  private cull(cmd:Item,shadow:boolean){
    const gl=this.device.gl
    if(cmd.cull===2||shadow&&cmd.cast===2)gl.disable(gl.CULL_FACE)
    else{
      gl.enable(gl.CULL_FACE)
      gl.cullFace((cmd.cull===1)!==cmd.flip?gl.FRONT:gl.BACK)
    }
  }
  private shadow(scene:Frame,items:Item[],sun:Sun,frustum:CameraProjection){
    const gl=this.device.gl
    const {depth,width,fbo}=this.target??=this.createShadow()
    const basis=sun.global_basis.orthonormalized()
    // Fit one stable orthographic map to the visible receivers. Snap its
    // origin to texels to prevent crawling shadows under a moving camera.
    const range=Math.min(sun.directional_shadow_max_distance??100,frustum.far)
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
    const frame:Frame={width,height:width,viewport:[0,0,width,width],projection,view,eye:eye.matrix(),time:scene.time}
    gl.bindFramebuffer(gl.FRAMEBUFFER,fbo)
    gl.viewport(0,0,width,width)
    gl.disable(gl.SCISSOR_TEST);gl.disable(gl.BLEND)
    gl.enable(gl.DEPTH_TEST);gl.depthMask(true);gl.clear(gl.DEPTH_BUFFER_BIT)
    gl.enable(gl.POLYGON_OFFSET_FILL);gl.polygonOffset(1,2)
    for(const cmd of items){
      if(!cmd.cast||cmd.blend&&cmd.cast!==3)continue
      this.cull(cmd,true)
      this.device.draw(frame,cmd,true)
    }
    gl.disable(gl.POLYGON_OFFSET_FILL)
    scene.shadow={depth,matrix:multiply4(projection,view),
      bias:[step*(sun.shadow_bias+sun.shadow_normal_bias*.25)/(2*range),sun.shadow_blur/width,sun.shadow_opacity]}
  }
  render(view:Frame,camera:Camera3D,sun:Sun|undefined,env:any,geometry:Geometry3D[],fbo:Handle|null){
    const gl=this.device.gl
    const frustum=camera.frustum(),eye=frustum.eye,inv=eye.inverse()
    const items=this.collect(eye,geometry,camera.cull_mask)
    const light=sun?linearRGB(sun.light_color,sun.light_energy):[.85,.85,.85]
    const ambient=env?.ambient_light_color?linearRGB(env.ambient_light_color,env.ambient_light_energy??1):[.32,.32,.32]
    const dir=sun?sun.global_basis.z:new Vector3(-.5,1,.6)
    const scene:Frame={...view,view:inv.matrix(),eye:eye.matrix(),projection:frustum.matrix(),light,ambient,
      sun:normalized(inv.basis.transform(dir))}
    gl.depthFunc(gl.LEQUAL)
    if(sun?.shadow_enabled&&items.some(i=>i.cast))this.shadow(scene,items,sun,frustum)
    gl.bindFramebuffer(gl.FRAMEBUFFER,fbo)
    gl.viewport(...scene.viewport)
    gl.disable(gl.SCISSOR_TEST)
    gl.depthMask(true);gl.clear(gl.DEPTH_BUFFER_BIT)
    for(const cmd of items){
      if(cmd.cast===3)continue
      this.cull(cmd,false)
      gl.depthMask(cmd.write)
      if(cmd.test)gl.enable(gl.DEPTH_TEST)
      else gl.disable(gl.DEPTH_TEST)
      if(!cmd.blend)gl.disable(gl.BLEND)
      else{
        gl.enable(gl.BLEND)
        if(cmd.shader.modes.has('blend_mul'))gl.blendFunc(gl.DST_COLOR,gl.ZERO)
        else if(cmd.shader.modes.has('blend_add'))gl.blendFunc(gl.SRC_ALPHA,gl.ONE)
        else gl.blendFuncSeparate(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA,gl.ONE,gl.ONE_MINUS_SRC_ALPHA)
      }
      this.device.draw(scene,cmd)
    }
    gl.depthMask(true);gl.disable(gl.CULL_FACE);gl.disable(gl.DEPTH_TEST)
  }
}
