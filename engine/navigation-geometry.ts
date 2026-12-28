import {Resource} from './resource.js'
import {Vector2,Rect2,markPacked} from './value.js'
import {typedArray} from './collection-tags.js'

type Outline=Vector2[]
type Projected={vertices:number[];carve:boolean}
type Geometry={traversable:[number,number][][];obstructions:[number,number][][];projected:Projected[]}
type Dict=Map<unknown,unknown>
const f=Math.fround
function copy(points:Outline){return markPacked(points.map(p=>new Vector2(p.x,p.y)),35)}
function outlines(rows:Outline[]){return typedArray(rows.map(copy),'PackedVector2Array')}
function append(target:Outline[],input:Outline[]){
  // 4.8 resizes first and uses the destination index in the source too.
  // With [a] and input [b,c], this yields [a,c,[]]. merge() is different.
  const end=target.length+input.length
  for(let i=target.length;i<end;i++)target.push(i<input.length?copy(input[i]):[])
}

export class NavigationMeshSourceGeometryData2D extends Resource {
  #traversable:Outline[]=[]
  #obstructions:Outline[]=[]
  #projected:Projected[]=[]
  #bounds?:Rect2
  constructor(path='',data?:Geometry){
    super(path)
    if(!data)return
    const points=(row:[number,number][])=>row.map(([x,y])=>new Vector2(x,y))
    this.#traversable=data.traversable.map(points)
    this.#obstructions=data.obstructions.map(points)
    this.#projected=data.projected.map(({vertices,carve})=>({vertices:vertices.map(f),carve}))
  }
  clear(){
    this.#traversable=[]
    this.#obstructions=[]
    this.clear_projected_obstructions()
  }
  has_data(){return this.#traversable.length>0}
  get traversable_outlines(){return outlines(this.#traversable)}
  set traversable_outlines(value:Outline[]){this.#traversable=value.map(copy);this.#bounds=undefined}
  get obstruction_outlines(){return outlines(this.#obstructions)}
  set obstruction_outlines(value:Outline[]){this.#obstructions=value.map(copy);this.#bounds=undefined}
  get_traversable_outlines(){return this.traversable_outlines}
  set_traversable_outlines(value:Outline[]){this.traversable_outlines=value}
  get_obstruction_outlines(){return this.obstruction_outlines}
  set_obstruction_outlines(value:Outline[]){this.obstruction_outlines=value}
  append_traversable_outlines(value:Outline[]){append(this.#traversable,value);this.#bounds=undefined}
  append_obstruction_outlines(value:Outline[]){append(this.#obstructions,value);this.#bounds=undefined}
  add_traversable_outline(points:Outline){
    if(points.length>1){this.#traversable.push(copy(points));this.#bounds=undefined}
  }
  add_obstruction_outline(points:Outline){
    if(points.length>1){this.#obstructions.push(copy(points));this.#bounds=undefined}
  }
  merge(other:NavigationMeshSourceGeometryData2D|null){
    if(!other)return
    // Stored rows are immutable. Concatenation also snapshots a self merge.
    this.#traversable=this.#traversable.concat(other.#traversable)
    this.#obstructions=this.#obstructions.concat(other.#obstructions)
    this.#projected=this.#projected.concat(other.#projected)
    this.#bounds=undefined
  }
  add_projected_obstruction(points:Outline,carve:boolean){
    if(points.length<2)return
    const vertices:number[]=[]
    for(const p of points)vertices.push(f(p.x),f(p.y))
    this.#projected.push({vertices,carve})
    this.#bounds=undefined
  }
  clear_projected_obstructions(){this.#projected=[];this.#bounds=undefined}
  get projected_obstructions():Dict[]{
    return this.#projected.map(({vertices,carve})=>new Map<unknown,unknown>([
      ['version',1],['vertices',markPacked(vertices.slice(),32)],['carve',carve]
    ]))
  }
  set projected_obstructions(value:Dict[]){
    this.clear_projected_obstructions()
    for(const row of value){
      if(!(row instanceof Map)||!row.has('version'))return
      if(row.get('version')===1&&(!row.has('vertices')||!row.has('carve')))return
      const data=row.get('vertices')
      this.#projected.push({vertices:Array.isArray(data)?data.map(f):[],carve:!!row.get('carve')})
    }
  }
  get_projected_obstructions(){return this.projected_obstructions}
  set_projected_obstructions(value:Dict[]){this.projected_obstructions=value}
  get_bounds(){
    if(this.#bounds)return this.#bounds
    let first=true,x=0,y=0,w=0,h=0
    const include=(px:number,py:number)=>{
      if(first){x=px;y=py;first=false;return}
      const endX=Math.max(f(x+w),px),endY=Math.max(f(y+h),py)
      x=Math.min(x,px);y=Math.min(y,py)
      w=f(endX-x);h=f(endY-y)
    }
    for(const rows of [this.#traversable,this.#obstructions])
      for(const row of rows)for(const point of row)include(point.x,point.y)
    for(const {vertices} of this.#projected)
      for(let i=0;i+1<vertices.length;i+=2)include(vertices[i],vertices[i+1])
    return this.#bounds=new Rect2(new Vector2(x,y),new Vector2(w,h))
  }
}
