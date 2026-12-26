// Per-surface LRU. Read untinted pixels once per cache miss. Alpha is applied
// at presentation and never becomes part of the color cache key.
export function tintCache(createSurface){
  const cache=new Map()
  let pixels=0
  const tint=(key,image,{r,g,b})=>{
    if(r===1&&g===1&&b===1)return image
    const name=key+'|'+[r,g,b].join(',')
    if(cache.has(name)){
      const old=cache.get(name)
      cache.delete(name);cache.set(name,old)
      return old
    }
    const surface=createSurface()
    const w=surface.width=image.width,h=surface.height=image.height
    const ctx=surface.getContext('2d')
    if(!ctx?.getImageData||!ctx.putImageData)throw Error('Tinted sprites require Canvas2D pixel access')
    ctx.drawImage(image,0,0)
    const data=ctx.getImageData(0,0,w,h),v=data.data
    for(let i=0;i<v.length;i+=4){
      v[i]=Math.round(v[i]*r);v[i+1]=Math.round(v[i+1]*g);v[i+2]=Math.round(v[i+2]*b)
    }
    ctx.putImageData(data,0,0)
    pixels+=w*h
    cache.set(name,surface)
    while(cache.size>1&&(pixels>2**20||cache.size>32)){
      const [first,old]=cache.entries().next().value
      pixels-=old.width*old.height
      cache.delete(first)
    }
    return surface
  }
  if(typeof GDMINI_PACKAGES==='undefined'||GDMINI_PACKAGES||
     typeof GDMINI_FONTS==='undefined'||GDMINI_FONTS||
     typeof GDMINI_GRADIENT_TEXTURE==='undefined'||GDMINI_GRADIENT_TEXTURE){
    tint.release=key=>{
      for(const [name,image] of cache){
        if(!name.startsWith(key+'|'))continue
        cache.delete(name)
        pixels-=image.width*image.height
      }
    }
  }
  return tint
}

// Keep a bounded pair of texture pages instead of allocating one canvas per
// tile. Each entry has a single replicated texel on all four sides, including
// corners. This requires ordinary drawImage only, no CPU readback. Cache the
// actual image identity so untinted and differently tinted cuts never alias.
export function filterCache(createSurface){
  const side=512
  let front,back,large
  function reset(page){
    const image=page?.image??createSurface()
    image.width=image.height=side
    const ctx=image.getContext('2d')
    if(page)ctx.clearRect(0,0,side,side)
    ctx.imageSmoothingEnabled=false
    return {image,ctx,entries:new WeakMap(),x:0,y:0,row:0}
  }
  const crop=(image,source)=>{
    const [x,y,w,h]=source
    if((!x&&!y&&w===image.width&&h===image.height)||!source.every(Number.isInteger))
      return {image,source}
    const key=source.join(',')
    if(w+2>side||h+2>side){
      // A standalone crop clamps at its own outer texture boundary.
      if(large?.input===image&&large.key===key)return large
      const target=large?.image??createSurface()
      target.width=w;target.height=h
      const ctx=target.getContext('2d')
      if(large)ctx.clearRect(0,0,w,h)
      ctx.imageSmoothingEnabled=false
      ctx.drawImage(image,x,y,w,h,0,0,w,h)
      return large={input:image,key,image:target,source:[0,0,w,h]}
    }
    const prior=front?.entries.get(image)?.get(key)??back?.entries.get(image)?.get(key)
    if(prior)return prior
    front??=reset()
    if(front.x+w+2>side){front.x=0;front.y+=front.row;front.row=0}
    if(front.y+h+2>side){
      const next=reset(back)
      back=front;front=next
    }
    const l=front.x+1,t=front.y+1
    for(let j=-1;j<=1;j++){
      const sy=j===1?y+h-1:y,dy=j===1?t+h:t+j,sh=j?1:h
      for(let i=-1;i<=1;i++){
        const sx=i===1?x+w-1:x,dx=i===1?l+w:l+i,sw=i?1:w
        front.ctx.drawImage(image,sx,sy,sw,sh,dx,dy,sw,sh)
      }
    }
    front.x+=w+2
    front.row=Math.max(front.row,h+2)
    const entry={image:front.image,source:[l,t,w,h]}
    if(!front.entries.has(image))front.entries.set(image,new Map())
    front.entries.get(image).set(key,entry)
    return entry
  }
  if(typeof GDMINI_PACKAGES==='undefined'||GDMINI_PACKAGES){
    crop.clear=()=>{front=back=large=undefined}
  }
  return crop
}
