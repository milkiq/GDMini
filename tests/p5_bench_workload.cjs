'use strict'
// Immutable event inputs. No Godot project, platform API or external texture.
const assert=require('node:assert/strict')
const {createHash}=require('node:crypto')
const {deflateSync,crc32}=require('node:zlib')

const stage={
  width:512,height:288,cell:8,pageSize:256,bands:4,
  layers:[[0,0],[1,0],[-1,0],[0,1]],
  events:[
    {name:'start',shift:0,palette:0},
    {name:'pan',shift:5,palette:0},
    {name:'palette',shift:5,palette:2},
    {name:'return',shift:0,palette:1}
  ]
}
const modes={
  webgl2:{gl:true},
  noBatch:{gl:true,single:true},
  noCull:{gl:true,unculled:true},
  noCache:{gl:true,evict:true},
  allOff:{gl:true,single:true,unculled:true,evict:true},
  canvas2d:{gl:false}
}
const order=Object.keys(modes)
const visible=stage.width*stage.height/(stage.cell**2)
const total=visible*stage.layers.length
const perPage=stage.pageSize**2*4
const pageCount=stage.bands*stage.layers.length
const digest=bytes=>createHash('sha256').update(bytes).digest('hex')

function chunk(name,data){
  const buffer=Buffer.alloc(12+data.length)
  buffer.writeUInt32BE(data.length,0)
  buffer.write(name,4,'ascii')
  data.copy(buffer,8)
  buffer.writeUInt32BE(crc32(buffer.subarray(4,-4)),buffer.length-4)
  return buffer
}
function png(width,height,bytes){
  assert.equal(bytes.length,width*height*4)
  const header=Buffer.alloc(13)
  header.writeUInt32BE(width,0);header.writeUInt32BE(height,4);header[8]=8;header[9]=6
  const scan=Buffer.alloc((4*width+1)*height)
  for(let y=0;y<height;y++)bytes.copy(scan,1+y*(1+4*width),4*y*width,4*(y+1)*width)
  return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk('IHDR',header),
                         chunk('IDAT',deflateSync(scan)),chunk('IEND',Buffer.alloc(0))])
}

// Procedural, opaque RGBA8. Distinct edge colours reveal one-texel mistakes.
function paint(data,i,page,x,y){
  data[i]=(x*5+page*31)&255
  data[i+1]=(y*3+page*67)&255
  data[i+2]=((x^y)+page*13)&255
  data[i+3]=255
}
function atlas(id){
  const side=stage.pageSize,raw=Buffer.alloc(side*side*4)
  for(let y=0;y<side;y++)for(let x=0;x<side;x++)paint(raw,4*(y*side+x),id,x,y)
  return png(side,side,raw)
}

// Compute each destination pixel from its atlas coordinates. The oracle
// never receives the JS draw list, a GPU screenshot, or a renderer instance.
function oracle(event,negative=false){
  const {width:w,height:h,bands,cell,pageSize}=stage
  const bytes=Buffer.alloc(w*h*4)
  for(let y=0;y<h;y++){
    const page=(Math.floor(y*bands/h)+event.palette)%bands
    for(let x=0;x<w;x++){
      paint(bytes,4*(y*w+x),page,(x+event.shift*cell)%pageSize,y%pageSize)
    }
  }
  if(negative)for(let y=0;y<cell;y++)paint(bytes,4*(y*w+w-1),bands,0,y)
  return bytes
}

function plan(rounds,warmup,samples,layout='grouped'){
  // Rotate each arm through all positions. Reverse order between paths.
  const jobs=[]
  for(let round=0;round<rounds;round++){
    for(const path of round%2?['readback','submit']:['submit','readback']){
      const rotated=order.map((_,i)=>order[(i+round)%order.length])
      for(const name of path==='submit'?rotated:rotated.reverse())jobs.push({round,path,name,warmup,samples,layout})
    }
  }
  return jobs
}

function replaceOnce(source,before,after){
  // Whitespace in the TypeScript compiler's emitted JS is irrelevant. The
  // condition itself must match in full. A changed backend needs re-review.
  const escaped=before.trim().split(/\s+/).map(word=>word.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')).join('\\s+')
  const re=new RegExp(escaped,'g')
  assert.equal(source.match(re)?.length,1,'Renderer changed. Re-check the benchmark control: '+before)
  return source.replace(re,after)
}
function variant(source,mode){
  if(mode.single)source=replaceOnce(source,'maxVertices = 6 * 1024','maxVertices = 6')
  if(mode.unculled)source=replaceOnce(source,
    'if (!dx || !dy || (!(shaders && item.effect?.program.vertex) && (px + Math.max(0, xx * dx) + Math.max(0, yx * dy) <= x0 || '+
    'px + Math.min(0, xx * dx) + Math.min(0, yx * dy) >= x1 || '+
    'py + Math.max(0, xy * dx) + Math.max(0, yy * dy) <= y0 || '+
    'py + Math.min(0, xy * dx) + Math.min(0, yy * dy) >= y1)))','if (!dx || !dy)')
  return source
}
module.exports={stage,modes,order,visible,total,perPage,pageCount,digest,atlas,png,oracle,plan,variant}
