import {Color,Vector2} from './value.js'
import {canvasViewport,childrenOf,hasSubCanvas,type Node} from './tree.js'
import type {Affine,DrawCommand,SurfacePass,FrameCommands} from './ports.js'
import type {Viewport2D,Sampling} from './viewport.js'
import {CanvasItem,CanvasGroup,layerOf,renderMatrix,topLevel,customCommands,parentRepeat} from './canvas.js'
import {bounds,compose,identity,intersect,type Bounds} from './affine.js'
import {CanvasLighting} from './canvas-lighting.js'
import {ScreenFrame,ScreenPass,VisibleOnScreenNotifier2D,screenBounds} from './screen-notifier.js'
declare const GDMINI_SCREEN_NOTIFIER:boolean
import {parallaxRepeat,parallaxBounds,repeatCommands,type ParallaxRepeat} from './parallax-repeat.js'
declare const GDMINI_PARALLAX:boolean
declare const GDMINI_CANVAS_MODULATION:boolean
declare const GDMINI_CANVAS_TEXTURE:boolean
declare const GDMINI_CANVAS_REPEAT:boolean

type Canvas={matrix:Affine;layer:number;order:number;visible:boolean}
type Batch={layer:number;order:number;z:number;command:DrawCommand;owner?:CanvasItem;lightMask?:number;lightMode?:number}
declare const GDMINI_MASKS:boolean
declare const GDMINI_CANVAS_MASK:boolean
declare const GDMINI_CANVAS_GROUPS:boolean
function maskItems(items:Batch[],owner:CanvasItem,mode:1|2,start:number,own:number,count:number,masked?:Batch[]){
  if(!count)return
  if(count!==1)throw Error('clip_children requires a single mask drawing primitive')
  const batch=items[own],shape=batch.command,children:DrawCommand[]=[]
  let write=start
  for(let i=start;i<items.length;i++){
    const candidate=items[i]
    if(i===own)continue
    if(candidate.owner===owner&&candidate.z===batch.z&&candidate.order===batch.order&&candidate.layer===batch.layer){
      children.push(candidate.command)
      masked?.push(candidate)
    }else items[write++]=candidate
  }
  items.length=write
  if(children.length){
    if(shape.effect||shape.additive||children.some(c=>c.mask||c.effect||c.additive))
      throw Error('clip_children requires an unshaded, normally blended group without another mask')
    if(mode===2){
      const copy={...shape}
      children.unshift(copy)
      masked?.push({...batch,command:copy})
    }
    // Modulation applies to the painted children. Keep the clipping primitive's alpha unchanged.
    batch.lightMode=1
    shape.mask={mode,items:children}
  }
  if(children.length||mode===2)items.push(batch)
}
declare const GDMINI_Y_SORT:boolean
type YSlot={y:number;start:number;end:number}
type YContext={relative:Affine;slots:YSlot[]}

// Sort relative to the first enabled ancestor, including that ancestor's own
// origin. A child that disables y sorting contributes one contiguous subtree.
// Canvas roots detached by top_level or a non-CanvasItem are separate passes.
function reorderY(result:Batch[],slots:YSlot[]){
  const start=slots[0].start
  let cursor=start
  const detached:Batch[]=[]
  for(const item of slots){
    while(cursor<item.start)detached.push(result[cursor++])
    cursor=item.end
  }
  while(cursor<result.length)detached.push(result[cursor++])
  const original=result.splice(start)
  slots.sort((a,b)=>Math.abs(a.y-b.y)<1e-5*Math.max(1,Math.abs(a.y))?0:a.y-b.y)
  for(const slot of slots)for(let i=slot.start;i<slot.end;i++)result.push(original[i-start])
  for(const batch of detached)result.push(batch)
}
declare const GDMINI_MATERIALS:boolean
declare const GDMINI_CUSTOM_DRAW:boolean
declare const GDMINI_SHADERS:boolean
declare const GDMINI_SUBVIEWPORTS:boolean
declare const GDMINI_LINES:boolean
type ChildView=Node&{[canvasViewport]:Viewport2D;get_texture():{asset:string};transparent_bg:boolean;
  render_target_update_mode:number;render_target_clear_mode:number;msaa_2d:number}
type State={parallax?:ParallaxRepeat;screenCulled?:boolean;tint?:Color;matrix:Affine;shown:boolean;z:number;filter:Sampling;repeat?:number;clip?:Bounds;additive?:boolean;effect?:DrawCommand['effect'];lightMode?:number}

function multiply(a:Color|undefined,b:Color){
  if(!a)return b
  return new Color(a.r*b.r,a.g*b.g,a.b*b.b,a.a*b.a)
}
function tint(parent:Color|undefined,c:Color){
  return c.r===1&&c.g===1&&c.b===1&&c.a===1?parent:multiply(parent,c)
}
function snapped(m:Affine):Affine{
  return [m[0],m[1],m[2],m[3],Math.floor(m[4]+.5),Math.floor(m[5]+.5)]
}

// Texture users, not node order, determine which viewport is rendered first.
// Never use a stale framebuffer to break a cycle between sibling viewports.
function visiblePasses(passes:SurfacePass[],commands:readonly DrawCommand[]){
  const byKey=new Map(passes.map(p=>[p.asset,p]))
  const sorted:SurfacePass[]=[],state=new Map<SurfacePass,number>()
  function visit(p:SurfacePass){
    if(state.get(p)===1)throw Error('Viewport texture feedback cycle')
    if(state.has(p))return
    state.set(p,1)
    dependencies(p.items)
    sorted.push(p)
    state.set(p,2)
  }
  function dependencies(items:readonly DrawCommand[]){
    for(const item of items){
      if((typeof GDMINI_MASKS==='undefined'||GDMINI_MASKS)&&item.mask)dependencies(item.mask.items)
      const texture=item.kind==='image'?item.texture:(typeof GDMINI_LINES==='undefined'||GDMINI_LINES)&&item.kind==='polygon'?item.mesh?.texture:undefined
      const pass=texture&&byKey.get(texture.asset)
      if(pass)visit(pass)
      if((typeof GDMINI_SHADERS==='undefined'||GDMINI_SHADERS)&&item.effect)for(const value of item.effect.values.values()){
        if(value&&typeof value==='object'&&'asset' in value){
          const p=byKey.get(value.asset)
          if(p)visit(p)
        }
      }
    }
  }
  for(const p of passes)if(p.always)visit(p)
  dependencies(commands)
  return sorted
}

// Scene compilation for a single frame. Hosts only consume drawing primitives.
// No tests or platform APIs are involved in visibility, clipping or ordering.
declare const GDMINI_UI_OPTION:boolean
declare const GDMINI_UI_DIALOG:boolean
export class Renderer2D {
  private time=0
  advance(seconds:number){this.time=(this.time+seconds)%3600}
  constructor(readonly viewport?:Viewport2D){}
  collect(root:Node|null,nested=false,frame?:ScreenFrame):FrameCommands{
    if(!root)return []
    const time=this.time
    const view=this.viewport??(root.is_inside_tree()?root.get_tree().viewport:undefined)
    // A standalone canvasCommands() inspection must not advance screen state.
    const tree=(typeof GDMINI_SCREEN_NOTIFIER==='undefined'||GDMINI_SCREEN_NOTIFIER)&&!nested&&this.viewport&&
      root.is_inside_tree()?root.get_tree():undefined
    if((typeof GDMINI_SCREEN_NOTIFIER==='undefined'||GDMINI_SCREEN_NOTIFIER)&&tree?.root===root)frame=new ScreenFrame()
    const pass=(typeof GDMINI_SCREEN_NOTIFIER==='undefined'||GDMINI_SCREEN_NOTIFIER)&&frame?new ScreenPass():undefined
    const camera=view?view.drawTransform(view.canvasTransform):identity
    const base:State={matrix:identity,shown:true,z:0,filter:view?.sampling??'linear'}
    if(typeof GDMINI_CANVAS_REPEAT==='undefined'||GDMINI_CANVAS_REPEAT){
      const mode=view?.defaultTextureRepeat??0
      base.repeat=mode===3?parentRepeat(root):mode+1
    }
    const result:Batch[]=[]
    const masked:Batch[]|undefined=(typeof GDMINI_MASKS==='undefined'||GDMINI_MASKS)&&
      (typeof GDMINI_CANVAS_MODULATION==='undefined'||GDMINI_CANVAS_MODULATION)?[]:undefined
    const illumination=typeof GDMINI_CANVAS_MODULATION==='undefined'||GDMINI_CANVAS_MODULATION?
      new CanvasLighting(view?.size??new Vector2(1,1),root):undefined
    const scratch:DrawCommand[]=[]
    let serial=0
    let passes:SurfacePass[]|undefined
    function visit(n:Node,canvas:Canvas,parent:State,sorted?:YContext,owner?:CanvasItem){
      if(!(n instanceof CanvasItem)){
        // Embedded popup windows draw into the parent viewport's overlay.
        if((typeof GDMINI_UI_DIALOG==='undefined'||GDMINI_UI_DIALOG)&&n!==root&&canvasViewport in n&&'guiDialogDraw' in n)return
        if((typeof GDMINI_UI_OPTION==='undefined'||GDMINI_UI_OPTION)&&n!==root&&canvasViewport in n&&'popup_hide' in n)return
        if((typeof GDMINI_SUBVIEWPORTS==='undefined'||GDMINI_SUBVIEWPORTS)&&n!==root&&canvasViewport in n){
          const child=n as ChildView,service=child[canvasViewport]
          if(![2,4].includes(child.render_target_update_mode)||child.render_target_clear_mode!==0)
            throw Error('Unsupported SubViewport update/clear policy')
          service.flushTransforms()
          const renderer=new Renderer2D(service)
          renderer.time=time
          const sub=renderer.collect(n,true,frame)
          passes??=[]
          if(sub.passes)passes.push(...sub.passes)
          passes.push({asset:child.get_texture().asset,width:service.size.x,height:service.size.y,
            // Godot 4.8 Compatibility's GLES3 texture storage ignores MSAA 2D.
            transparent:child.transparent_bg,samples:1,items:sub,always:child.render_target_update_mode===4})
          return
        }
        const layer=layerOf(n,view?.size)
        if(layer)canvas={...layer,matrix:view?view.drawTransform(layer.matrix):layer.matrix,order:++serial}
        if(!canvas.visible&&!hasSubCanvas(n))return
        for(const child of childrenOf(n))visit(child,canvas,base)
        return
      }
      const excluded=(typeof GDMINI_CANVAS_MASK==='undefined'||GDMINI_CANVAS_MASK)&&
        !(n.visibility_layer&(view?.canvasCullMask??0xffffffff))
      const masking=(typeof GDMINI_MASKS==='undefined'||GDMINI_MASKS)&&n.clip_children
      if((excluded||!parent.shown||!canvas.visible||!n.visible)&&!hasSubCanvas(n)&&!masking)return
      const pose=renderMatrix(n),local=view?.snap?snapped(pose):pose
      if((typeof GDMINI_MASKS==='undefined'||GDMINI_MASKS)&&topLevel(n))owner=undefined
      if(topLevel(n)){parent={...base,shown:parent.shown};if((typeof GDMINI_Y_SORT==='undefined'||GDMINI_Y_SORT))sorted=undefined}
      const matrix=parent.matrix===identity?local:compose(parent.matrix,local)
      const inherited=tint(parent.tint,n.modulate)
      const transform=canvas.matrix===identity?matrix:compose(canvas.matrix,matrix)
      const plan=typeof GDMINI_PARALLAX==='undefined'||GDMINI_PARALLAX?parallaxRepeat(n,transform,parent.parallax):undefined
      const size=n.clipSize()
      const region=size?bounds(transform,size):undefined
      const clip=region?intersect(parent.clip,(typeof GDMINI_PARALLAX==='undefined'||GDMINI_PARALLAX)&&plan?
        parallaxBounds(region,plan):region):parent.clip
      const shown=!excluded&&parent.shown&&canvas.visible&&n.visible&&(!clip||clip[2]>0&&clip[3]>0)
      if(!shown&&!hasSubCanvas(n)&&!masking)return
      const z=Math.max(-4096,Math.min(4096,n.z_index+(n.z_as_relative?parent.z:0)))
      const filter=n.texture_filter===0?parent.filter:n.texture_filter===1?'nearest':'linear'
      const state:State={matrix,shown,z,clip,filter,tint:inherited}
      if((typeof GDMINI_SCREEN_NOTIFIER==='undefined'||GDMINI_SCREEN_NOTIFIER)&&pass&&view)
        state.screenCulled=parent.screenCulled||(inherited?.a??1)<.007||!!size&&!!clip&&pass.emptyClip(clip,view.size)
      if(typeof GDMINI_PARALLAX==='undefined'||GDMINI_PARALLAX)state.parallax=plan
      if(typeof GDMINI_CANVAS_REPEAT==='undefined'||GDMINI_CANVAS_REPEAT)state.repeat=n.texture_repeat||parent.repeat
      if((typeof GDMINI_CANVAS_MODULATION==='undefined'||GDMINI_CANVAS_MODULATION)&&shown)
        illumination!.add(n,transform,canvas.order,canvas.matrix)
      if(typeof GDMINI_MATERIALS==='undefined'||GDMINI_MATERIALS){
        // Godot inherits the nearest material owner, including a null material.
        // A canvas root has no eligible parent and keeps its local material.
        state.additive=n.use_parent_material&&parent!==base?parent.additive:n.material?.blend_mode===1
        state.lightMode=n.use_parent_material&&parent!==base?parent.lightMode:n.material?.light_mode
        if((typeof GDMINI_SHADERS==='undefined'||GDMINI_SHADERS))state.effect=n.use_parent_material&&parent!==base?parent.effect:
          n.material&&'effect' in n.material?n.material.effect(time):undefined
      }
      // The group material samples the composed children, never the canvas
      // underneath. Keep its tint for the composite so overlaps only fade once.
      let groupEffect:DrawCommand['effect']
      if((typeof GDMINI_CANVAS_GROUPS==='undefined'||GDMINI_CANVAS_GROUPS)&&n instanceof CanvasGroup){
        groupEffect=state.effect
        state.effect=undefined;state.additive=false;state.tint=undefined
      }
      const children=childrenOf(n)
      const start=result.length
      if((typeof GDMINI_MASKS==='undefined'||GDMINI_MASKS)&&masking){
        if(owner)throw Error('Nested clip_children masks are unsupported')
        if((typeof GDMINI_Y_SORT==='undefined'||GDMINI_Y_SORT)&&(n.y_sort_enabled||sorted))throw Error('A Y-sorted item cannot own a clip_children mask')
        owner=n
      }
      let slot:YSlot|undefined,group:YContext|undefined
      if((typeof GDMINI_Y_SORT==='undefined'||GDMINI_Y_SORT)&&(sorted||n.y_sort_enabled)){
        const relative=sorted?(sorted.relative===identity?local:compose(sorted.relative,local)):identity
        const slots=sorted?.slots??[]
        slot={y:relative[5],start:result.length,end:result.length}
        slots.push(slot)
        if(n.y_sort_enabled)group={relative,slots}
      }
      if(!(typeof GDMINI_Y_SORT==='undefined'||GDMINI_Y_SORT)||!group)for(let i=0;i<children.length;i++){
        const c=children[i]
        if(c instanceof CanvasItem&&c.show_behind_parent)visit(c,canvas,state,undefined,owner)
      }
      const own=result.length
      if(shown){
        scratch.length=0
        if(n.drawCommands!==CanvasItem.prototype.drawCommands)n.drawCommands(transform,scratch,time)
        if(typeof GDMINI_CUSTOM_DRAW==='undefined'||GDMINI_CUSTOM_DRAW)n[customCommands](transform,scratch,time,view?.display?.matrix)
        if((typeof GDMINI_SCREEN_NOTIFIER==='undefined'||GDMINI_SCREEN_NOTIFIER)&&pass&&view&&!state.screenCulled&&
          n instanceof VisibleOnScreenNotifier2D){
          const area=screenBounds(n.rect,transform,scratch)
          pass.visit(n,(typeof GDMINI_PARALLAX==='undefined'||GDMINI_PARALLAX)&&plan?parallaxBounds(area,plan):area,view.size)
        }
        if(scratch.length&&(typeof GDMINI_CANVAS_MODULATION==='undefined'||GDMINI_CANVAS_MODULATION||state.lightMode!==2)){
          if((typeof GDMINI_PARALLAX==='undefined'||GDMINI_PARALLAX)&&plan){
            if(masking)throw Error('Repeated clip_children masks are unsupported')
            const extent:Bounds|undefined=view?[0,0,view.size.x,view.size.y]:undefined
            repeatCommands(scratch,plan,state.effect?.program.vertex?undefined:clip?intersect(extent,clip):extent)
          }
          const color=tint(inherited,n.self_modulate)
          for(let i=0;i<scratch.length;i++){
            const command=scratch[i]
            if((typeof GDMINI_MATERIALS==='undefined'||GDMINI_MATERIALS)&&state.additive)command.additive=true
            if((typeof GDMINI_SHADERS==='undefined'||GDMINI_SHADERS)&&state.effect){
              command.effect=state.effect
              // Two CanvasLayers with the same layer number are still two
              // canvases. In a pass their traversal serial is a unique key.
              command.effectCanvas=canvas.order
            }
            if(clip)command.clip=command.clip?intersect(clip,command.clip):clip
            if(view?.snap)command.snap=true
            if((typeof GDMINI_LINES==='undefined'||GDMINI_LINES)&&command.kind==='polygon'&&command.mesh)command.sampling??=filter
            if(command.kind==='image'){
              command.sampling??=filter
              if(color)command.tint=command.tint?multiply(color,command.tint):color
            }else if(color)command.color=multiply(color,command.color)
            if((typeof GDMINI_CANVAS_REPEAT==='undefined'||GDMINI_CANVAS_REPEAT)&&command.kind!=='rect'){
              const tex=command.kind==='image'?command.texture:command.mesh?.texture
              if(tex){
                // CanvasTexture overrides the per-command tile flag, which
                // in turn overrides the inherited CanvasItem default.
                const mode=(tex.canvasMaps?.texture_repeat??tex.texture_repeat??tex.repeat)||command.repeat||state.repeat
                if((mode&&mode>1)||command.repeat)command.repeat=mode
              }
            }
            if((typeof GDMINI_CANVAS_TEXTURE==='undefined'||GDMINI_CANVAS_TEXTURE)&&command.kind!=='rect'){
              const tex=command.kind==='image'?command.texture:command.mesh?.texture
              const mode=tex?.canvasMaps?.texture_filter
              if(mode)command.sampling=mode%2?'nearest':'linear'
            }
            result.push({layer:canvas.layer,order:canvas.order,z:Math.max(-4096,Math.min(4096,z+(command.z??0))),command})
            if(typeof GDMINI_CANVAS_MODULATION==='undefined'||GDMINI_CANVAS_MODULATION){
              const item=result[result.length-1]
              item.lightMask=n.light_mask;item.lightMode=state.lightMode
            }
            if((typeof GDMINI_MASKS==='undefined'||GDMINI_MASKS)&&owner)result[result.length-1].owner=owner
          }
        }
      }
      const count=result.length-own
      if((typeof GDMINI_Y_SORT==='undefined'||GDMINI_Y_SORT)&&group&&slot){
        slot.end=result.length
        for(let i=0;i<children.length;i++)visit(children[i],canvas,state,group,owner)
        if(!sorted)reorderY(result,group.slots)
      }else{
        for(let i=0;i<children.length;i++){
          const c=children[i]
          if(!(c instanceof CanvasItem&&c.show_behind_parent))visit(c,canvas,state,undefined,owner)
        }
        if((typeof GDMINI_Y_SORT==='undefined'||GDMINI_Y_SORT)&&slot)slot.end=result.length
      }
      if((typeof GDMINI_MASKS==='undefined'||GDMINI_MASKS)&&masking)maskItems(result,n,masking,start,own,count,masked)
      if((typeof GDMINI_CANVAS_GROUPS==='undefined'||GDMINI_CANVAS_GROUPS)&&n instanceof CanvasGroup&&shown&&result.length>start){
        if(!view)throw Error('CanvasGroup requires a viewport')
        const members:Batch[]=[]
        let write=start
        for(let i=start;i<result.length;i++){
          const batch=result[i]
          if(batch.order===canvas.order)members.push(batch)
          else result[write++]=batch
        }
        result.length=write
        if(!members.length)return
        members.sort((a,b)=>a.z-b.z)
        const size=view.size,asset=n.groupAsset
        const width=view.display?.renderWidth??size.x,height=view.display?.renderHeight??size.y
        const mipmaps=n.use_mipmaps
        passes??=[]
        passes.push({asset,width,height,logicalSize:size,transparent:true,samples:1,always:false,mipmaps,
          items:members.map(b=>b.command)})
        const command:DrawCommand={kind:'image',transform:identity,texture:{asset,width,height},
          offset:new Vector2(),size,tint:tint(inherited,n.self_modulate),sampling:filter}
        if(clip)command.clip=clip
        if(groupEffect){
          command.effect={...groupEffect,groupScreen:true,groupMipmaps:mipmaps}
          command.effectCanvas=canvas.order
          if(groupEffect.program.additive)command.additive=true
        }
        result.push({layer:canvas.layer,order:canvas.order,z,command,owner,lightMask:n.light_mask,lightMode:state.lightMode})
      }
    }
    visit(root,{matrix:camera,layer:0,order:0,visible:true},base)
    if(typeof GDMINI_CANVAS_MODULATION==='undefined'||GDMINI_CANVAS_MODULATION){
      illumination!.apply(result)
      if(masked?.length)illumination!.apply(masked)
    }
    result.sort((a,b)=>a.layer-b.layer||a.order-b.order||a.z-b.z)
    const commands:FrameCommands=result.map(r=>r.command)
    if(typeof GDMINI_UI_OPTION==='undefined'||GDMINI_UI_OPTION)view?.guiPopup?.draw(commands)
    if((typeof GDMINI_UI_DIALOG==='undefined'||GDMINI_UI_DIALOG)&&view?.guiDialogs?.length){
      for(const dialog of [...view.guiDialogs])dialog.guiDialogDraw(commands,(owner,service)=>{
        service.flushTransforms()
        const renderer=new Renderer2D(service)
        renderer.time=time
        const content=renderer.collect(owner as Node,true,frame)
        if((typeof GDMINI_SUBVIEWPORTS==='undefined'||GDMINI_SUBVIEWPORTS)&&content.passes)
          (passes??=[]).push(...content.passes)
        return content
      })
    }
    if((typeof GDMINI_SUBVIEWPORTS==='undefined'||GDMINI_SUBVIEWPORTS)&&passes)commands.passes=nested?passes:visiblePasses(passes,commands)
    if((typeof GDMINI_SCREEN_NOTIFIER==='undefined'||GDMINI_SCREEN_NOTIFIER)&&frame&&pass){
      frame.bind(commands,pass)
      if(tree)frame.finish(tree,commands)
    }
    return commands
  }
}
export function canvasCommands(root:Node|null){return new Renderer2D().collect(root)}
