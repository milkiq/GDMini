import {compose,identity} from './affine.js'
import type {Affine,DrawCommand} from './ports.js'

// Thin primitives are expanded in framebuffer pixels after the item's full
// transform is known. Ordinary commands only need the composed transform.
type LocalCommand=DrawCommand & {project?:(matrix:Affine,display:Affine)=>DrawCommand}
type Slice=readonly [length:number,begin:number,end:number,offset:number]
type Step={commands:LocalCommand[];slice?:Slice;transform?:Affine}
export type DrawBuffer={transform:Affine;commands:LocalCommand[];steps?:Step[];repeat?:number}
export const recording=Symbol('recording')
export interface DrawTarget {[recording]():DrawBuffer}
declare const GDMINI_CUSTOM_SLICES:boolean
declare const GDMINI_CUSTOM_SHAPES:boolean

// Before the first slice, transforms are already baked into commands. After
// it, a transform can be skipped together with its slice. Keep those changes
// in order and start a new batch at every boundary, including empty slices.
function slice(out:DrawBuffer,range:Slice){
  if(!out.steps){
    out.steps=[{commands:out.commands},{transform:out.transform,commands:[]}]
    out.transform=identity
  }
  out.commands=[]
  out.steps.push({slice:range,commands:out.commands})
}

export function setDrawTransform(out:DrawBuffer,transform:Affine){
  if((typeof GDMINI_CUSTOM_SLICES==='undefined'||GDMINI_CUSTOM_SLICES)&&out.steps){
    out.commands=[]
    out.steps.push({transform,commands:out.commands})
  }else out.transform=transform
}

export const sliceMethods={
  draw_animation_slice(this:DrawTarget,length:number,begin:number,end:number,offset=0){
    const out=this[recording]()
    if(![length,begin,end,offset].every(Number.isFinite)||length<=0)
      throw RangeError('Canvas animation requires a positive length and finite times')
    slice(out,[length,begin,end,offset])
  },
  draw_end_animation(this:DrawTarget){
    slice(this[recording](),[1,0,2,0])
  }
}

function append(items:LocalCommand[],matrix:Affine,commands:DrawCommand[],display:Affine){
  for(const item of items){
    const transform=item.transform===identity?matrix:compose(matrix,item.transform)
    // Per-frame tint, clip and sampling must never mutate the retained commands.
    commands.push((typeof GDMINI_CUSTOM_SHAPES==='undefined'||GDMINI_CUSTOM_SHAPES)&&item.project?
      item.project(transform,display):{...item,transform})
  }
}

export function replayDraw(out:DrawBuffer,matrix:Affine,commands:DrawCommand[],time:number,display=identity){
  if((typeof GDMINI_CUSTOM_SLICES==='undefined'||GDMINI_CUSTOM_SLICES)&&out.steps){
    let active=true,transform=matrix
    for(const step of out.steps){
      if(step.slice){
        const [length,begin,end,offset]=step.slice
        const t=(time-offset)%length,phase=t<0?t+length:t
        active=phase>=begin&&phase<end
      }
      if(!active)continue
      if(step.transform)transform=step.transform===identity?matrix:compose(matrix,step.transform)
      append(step.commands,transform,commands,display)
    }
  }else append(out.commands,matrix,commands,display)
}
