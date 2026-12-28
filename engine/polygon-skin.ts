import type {Node2D} from './canvas.js'
import type {Transform2D} from './affine.js'
import {Vector2} from './value.js'
import {Bone2D,Skeleton2D,skinPose} from './skeleton.js'

export interface BoneWeights {path:string;weights:number[]}
type Influence={transform:Transform2D;weight:number}

// Polygon2D builds the four strongest influences in path order, retaining
// earlier entries on ties. The renderer then stores normalized UNORM16.
export function skinVertices(node:Node2D,path:string,bones:BoneWeights[],points:Vector2[]){
  const rig=node.get_node_or_null(path)
  if(!(rig instanceof Skeleton2D)||!rig.is_inside_tree())return points
  const pose=rig[skinPose]()
  if(!pose.size)return points
  const toLocal=node.global_transform.affine_inverse().times(rig.global_transform)
  const toRig=toLocal.affine_inverse()
  const influences:Influence[][]=points.map(()=>[])
  for(const entry of bones){
    if(entry.weights.length!==points.length)continue
    const bone=rig.get_node_or_null(entry.path)
    if(!(bone instanceof Bone2D))continue
    const transform=pose.get(bone)
    if(transform===null&&entry.weights.some(v=>v>0))
      throw RangeError('Weighted Bone2D needs an invertible rest: '+entry.path)
    if(!transform)continue
    for(let i=0;i<points.length;i++){
      const weight=entry.weights[i],list=influences[i]
      if(!(weight>0))continue
      let j=0
      while(j<list.length&&list[j].weight>=weight)j++
      if(j===4)continue
      list.splice(j,0,{transform,weight})
      if(list.length>4)list.pop()
    }
  }
  return points.map((point,i)=>{
    const source=toRig.times(point),list=influences[i]
    let total=0,x=0,y=0
    for(const {weight} of list)total=Math.fround(total+weight)
    for(const {weight,transform} of list){
      const w=Math.trunc(Math.fround(Math.fround(weight/total)*65535))/65535
      const moved=transform.times(source)
      x+=w*moved.x
      y+=w*moved.y
    }
    // The compatibility shader keeps a homogeneous w of 1 even if all
    // four weights are zero. Such vertices map to the skeleton origin.
    return toLocal.times(new Vector2(x,y))
  })
}
