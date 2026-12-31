import {Transform2D} from '../affine.js'
import type {GL,Handle} from './graphics-port.js'
import type {MultiMesh} from './multi-mesh.js'

type InstanceBuffer={buffer:Handle,frame:number,version:number,values:Float32Array,uploaded:number}

export class InstanceDevice {
  private readonly instances=new Map<MultiMesh,InstanceBuffer>()
  constructor(private readonly gl:GL){}
  finish(cutoff:number){
    for(const [key,item] of this.instances)if(item.frame<cutoff){
      this.gl.deleteBuffer(item.buffer)
      this.instances.delete(key)
    }
  }
  bind(multi:MultiMesh,count:number,frame:number){
    const gl=this.gl,n=multi.instance_count
    let item=this.instances.get(multi)
    if(!item){
      const buffer=gl.createBuffer()
      if(!buffer)throw Error('WebGL instance buffer allocation failed')
      item={frame:-1,version:-1,buffer,values:new Float32Array(0),uploaded:0}
      this.instances.set(multi,item)
    }
    gl.bindBuffer(gl.ARRAY_BUFFER,item.buffer)
    item.frame=frame
    if(item.version!==multi.$version||count>item.uploaded){
      if(item.values.length!==n*24){
        item.values=new Float32Array(n*24)
        gl.bufferData(gl.ARRAY_BUFFER,item.values.byteLength,gl.DYNAMIC_DRAW)
      }
      const v=item.values
      multi.$changes(item.version,item.uploaded,count,(start,end)=>{
        for(let i=start;i<end;i++){
          const t=multi.$poses[i],j=i*24
          if(t instanceof Transform2D){
            const [a,b,c,d,x,y]=t.affine
            v[j]=a;v[j+1]=b;v[j+2]=0;v[j+3]=0
            v[j+4]=c;v[j+5]=d;v[j+6]=0;v[j+7]=0
            v[j+8]=0;v[j+9]=0;v[j+10]=1;v[j+11]=0
            v[j+12]=x;v[j+13]=y;v[j+14]=0;v[j+15]=1
          }else{
            const {x,y,z}=t.basis,o=t.origin
            v[j]=x.x;v[j+1]=x.y;v[j+2]=x.z;v[j+3]=0
            v[j+4]=y.x;v[j+5]=y.y;v[j+6]=y.z;v[j+7]=0
            v[j+8]=z.x;v[j+9]=z.y;v[j+10]=z.z;v[j+11]=0
            v[j+12]=o.x;v[j+13]=o.y;v[j+14]=o.z;v[j+15]=1
          }
          const c=multi.$colors[i],d=multi.$custom[i]
          v[j+16]=c.r;v[j+17]=c.g;v[j+18]=c.b;v[j+19]=c.a
          v[j+20]=d.r;v[j+21]=d.g;v[j+22]=d.b;v[j+23]=d.a
        }
        gl.bufferSubData(gl.ARRAY_BUFFER,start*96,start===0&&end===n?v:v.subarray(start*24,end*24))
      })
      item.uploaded=count
      item.version=multi.$version
    }
    for(let i=0;i<6;i++){
      gl.enableVertexAttribArray(5+i)
      gl.vertexAttribPointer(5+i,4,gl.FLOAT,false,96,i*16)
      gl.vertexAttribDivisor(5+i,1)
    }
  }
}
