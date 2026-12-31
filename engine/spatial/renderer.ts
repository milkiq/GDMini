import type {Handle} from './graphics-port.js'
import {childrenOf,Node} from '../tree.js'
import {Color} from '../value.js'
import {identity,bounds,intersect,compose,type Bounds} from '../affine.js'
import type {Affine} from '../ports.js'
import {Geometry3D,SpatialNode,SpatialWindow,Light3D} from './nodes.js'
import {CanvasNode} from './canvas.js'
import {Device,tint,white,linearRGB,type Frame,type GL} from './gpu.js'
import {Paint} from './paint.js'
import {CanvasRenderer,type CanvasItem} from './canvas-render.js'
import {WorldRenderer} from './world-render.js'
import type {SpatialGame} from './runtime.js'

declare const GDMINI_SPATIAL_GRID:boolean

type Target={fbo:Handle,color:Handle,depth:Handle,width:number,height:number}
export class SpatialRenderer {
  readonly device:Device
  private ui:CanvasRenderer
  private world:WorldRenderer
  private readonly targets=new Map<SpatialWindow,Target>()
  private readonly active=new Set<SpatialWindow>()
  constructor(private readonly gl:GL){
    this.device=new Device(gl)
    const paint=new Paint()
    this.ui=new CanvasRenderer(this.device,paint)
    this.world=new WorldRenderer(this.device,node=>paint.text(node))
  }
  dispose(){
    for(const [node,target] of this.targets)this.release(node,target)
    this.world.dispose()
    this.device.finish(true)
  }
  private release(node:SpatialWindow,target:Target){
    const gl=this.gl
    gl.deleteFramebuffer(target.fbo)
    gl.deleteRenderbuffer(target.depth)
    gl.deleteTexture(target.color)
    node.$target=undefined
    this.targets.delete(node)
  }
  private output(node:SpatialWindow):Target{
    this.active.add(node)
    const width=Math.max(1,Math.round(node.size.x)),height=Math.max(1,Math.round(node.size.y))
    const last=this.targets.get(node)
    if(last&&last.width===width&&last.height===height)return last
    if(last)this.release(node,last)
    const gl=this.gl
    let result:Target
    try{
      result=this.allocate(width,height,gl.DEPTH_COMPONENT24)
    }catch{
      // Some mini-game bridges throw instead of reporting an unsupported format.
      result=this.allocate(width,height,gl.DEPTH_COMPONENT16)
    }
    this.targets.set(node,result)
    return node.$target=result
  }
  private allocate(width:number,height:number,format:number):Target{
    const gl=this.gl
    let fbo:Handle|null=null,depth:Handle|null=null,color:Handle|null=null
    try{
      fbo=gl.createFramebuffer()
      depth=gl.createRenderbuffer()
      color=gl.createTexture()
      if(!depth||!color||!fbo)throw Error('SubViewport allocation failed')
      gl.bindFramebuffer(gl.FRAMEBUFFER,fbo)
      gl.bindTexture(gl.TEXTURE_2D,color)
      gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA8,width,height,0,gl.RGBA,gl.UNSIGNED_BYTE,null)
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR)
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR)
      gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,color,0)
      gl.bindRenderbuffer(gl.RENDERBUFFER,depth)
      gl.renderbufferStorage(gl.RENDERBUFFER,format,width,height)
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER,gl.DEPTH_ATTACHMENT,gl.RENDERBUFFER,depth)
      const status=gl.checkFramebufferStatus(gl.FRAMEBUFFER)
      if(status==null||status!==gl.FRAMEBUFFER_COMPLETE)throw Error('Incomplete SubViewport')
      gl.bindTexture(gl.TEXTURE_2D,null)
      gl.bindRenderbuffer(gl.RENDERBUFFER,null)
      gl.bindFramebuffer(gl.FRAMEBUFFER,null)
      return {fbo,depth,color,width,height}
    }catch(error){
      // Preserve the original error and still try every release if the bridge throws again.
      try{gl.bindTexture(gl.TEXTURE_2D,null)}catch{}
      try{gl.bindRenderbuffer(gl.RENDERBUFFER,null)}catch{}
      try{gl.bindFramebuffer(gl.FRAMEBUFFER,null)}catch{}
      try{if(fbo)gl.deleteFramebuffer(fbo)}catch{}
      try{if(depth)gl.deleteRenderbuffer(depth)}catch{}
      try{if(color)gl.deleteTexture(color)}catch{}
      throw error
    }
  }
  render(game:SpatialGame){
    this.device.begin()
    this.active.clear()
    this.scene(game,game.root)
    for(const [node,target] of this.targets)if(!this.active.has(node))this.release(node,target)
    this.device.finish()
  }
  private scene(game:SpatialGame,view:SpatialWindow){
    const gl=this.gl
    const items:CanvasItem[]=[],geometry:Geometry3D[]=[],lights:Light3D[]=[]
    let environment:any
    const traverse=(node:Node,layer:number,z:number,matrix:Affine,ink:Color,clip?:Bounds)=>{
      if(!(node instanceof SpatialNode)||!node.visible)return
      if(node instanceof SpatialWindow&&node!==view){
        this.scene(game,node)
        return
      }
      if(node instanceof CanvasNode){
        if(!(node.visibility_layer&view.canvas_cull_mask))return
        matrix=compose(matrix,node.$local())
        ink=tint(ink,node.modulate)
        z=node.z_as_relative?z+node.z_index:node.z_index
        if(ink.a<.0001)return
        if(node.clip_contents)clip=intersect(clip,bounds(matrix,node.size))
        for(const child of childrenOf(node))if(child instanceof CanvasNode&&child.show_behind_parent)
          traverse(child,layer,z,matrix,ink,clip)
        items.push({node,matrix,layer,z,color:tint(ink,node.self_modulate),clip})
      }else if(node.$kind==='CanvasLayer'){
        layer=node.layer;z=0;matrix=node.transform?.affine??identity;ink=white;clip=undefined
      }else if((typeof GDMINI_SPATIAL_GRID==='undefined'||GDMINI_SPATIAL_GRID)&&node.$gridBatches){
        geometry.push(...node.$gridBatches())
      }else if(node instanceof Geometry3D){
        if(node.$particleBatches)geometry.push(...node.$particleBatches(view.$camera?.global_transform))
        else geometry.push(node)
      }
      else if(node instanceof Light3D)lights.push(node)
      else if(node.$kind==='WorldEnvironment')environment=node.environment
      for(const child of childrenOf(node)){
        if(node instanceof CanvasNode&&child instanceof CanvasNode&&child.show_behind_parent)continue
        traverse(child,layer,z,matrix,ink,clip)
      }
    }
    traverse(view,0,0,identity,white)
    environment=view.$camera?.environment??environment
    items.sort((a,b)=>a.layer-b.layer||a.z-b.z)
    const {x:width,y:height}=view.size
    const root=view===game.root,output=root?null:this.output(view)
    const mapping=root?game.viewport.display:null
    const viewport:Frame['viewport']=mapping?[mapping.matrix[4],mapping.pixelHeight-mapping.renderHeight-mapping.matrix[5],
      mapping.renderWidth,mapping.renderHeight]:[0,0,output?.width??gl.drawingBufferWidth,output?.height??gl.drawingBufferHeight]
    const frame:Frame={width,height,time:game.time,viewport,
      projection:new Float32Array([2/width,0,0,0,0,-2/height,0,0,0,0,1,0,-1,1,0,1])}
    const fbo=output?.fbo??null
    gl.bindFramebuffer(gl.FRAMEBUFFER,fbo);gl.viewport(...viewport)
    gl.disable(gl.SCISSOR_TEST)
    gl.depthMask(true)
    const bg:Color=(environment?.background_mode===1?environment.background_color:game.decode(game.project.project.background))??new Color()
    if(view.transparent_bg)gl.clearColor(0,0,0,0)
    else{
      const energy=environment?.background_energy_multiplier??1
      const [r,g,b]=linearRGB(bg,energy).map(c=>c<=.0031308?12.92*c:1.055*c**(1/2.4)-.055)
      gl.clearColor(r,g,b,1)
    }
    gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT)
    this.ui.render(frame,items.filter(item=>item.layer<0))
    if(view.$camera)this.world.render(frame,view.$camera,lights,environment,bg,geometry,fbo,view.transparent_bg)
    this.ui.render(frame,items.filter(item=>item.layer>=0))
  }
}
