// An optional export profile. No game names, layout defaults or gameplay rules.
// A touch keeps one independent input source across moves, cancels and resizes.
export function zoneInput(zones,input){
  const touches=new Map()
  function end(id){
    if(!touches.has(id))return
    input.zone(id,null)
    touches.delete(id)
  }
  function update(id,x,y,begin=false){
    if(begin===touches.has(id))return
    const choice=zones.find(({rect:[l,t,w,h]})=>l<=x&&x<l+w&&t<=y&&y<t+h)
    const next=choice?.action??null
    if(touches.get(id)!==next)input.zone(id,next)
    touches.set(id,next)
  }
  function cancel(){for(const id of touches.keys())end(id)}
  return {update,end,cancel}
}

export function pointerZones(target,canvas,zones,input){
  const touch=zoneInput(zones,input)
  const update=e=>{
    const r=canvas.getBoundingClientRect(),begin=e.type==='pointerdown'
    if(begin)canvas.setPointerCapture(e.pointerId)
    touch.update(e.pointerId,(e.clientX-r.left)/r.width,(e.clientY-r.top)/r.height,begin)
  }
  canvas.addEventListener('pointerdown',update)
  canvas.addEventListener('pointermove',update)
  for(const type of ['pointerup','pointercancel','lostpointercapture'])
    canvas.addEventListener(type,e=>touch.end(e.pointerId))
  target.addEventListener('blur',touch.cancel)
  return touch.cancel
}
