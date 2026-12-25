import {InputEventKey,InputEventMouseButton,InputEventMouseMotion} from '@gdmini/engine2d'

// Version 2 uses logical viewport coordinates. Letterbox pixels never belong
// to a control. A finger is assigned once at press, not on every move.
function inside(p,[x,y,w,h],view){
  return x*view.width<=p.x&&p.x<(x+w)*view.width&&y*view.height<=p.y&&p.y<(y+h)*view.height
}
function center(rect,view){
  return {x:(rect[0]+rect[2]/2)*view.width,y:(rect[1]+rect[3]/2)*view.height}
}
function gate(root,when){
  if(!when)return true
  if(!root?.is_inside_tree())return false
  for(const kind in when)for(const path of when[kind]){
    const item=root.get_node_or_null(path)
    if(!item||typeof item.is_visible_in_tree!=='function')return false
    const visible=item.is_visible_in_tree()
    if(kind==='hidden'){if(visible)return false;continue}
    if(!visible||!item.can_process())return false
    if(kind==='on_screen'){
      // An animated HUD can stay visible while translated off-screen.
      // Test the center in its own viewport, including subviewports.
      const [a,b,c,d,x,y]=item.screenMatrix(),size=item.size,view=item.get_viewport_rect().size
      if(!size||size.x<=0||size.y<=0)return false
      const u=x+(a*size.x+c*size.y)/2,v=y+(b*size.x+d*size.y)/2
      if(!(0<=u&&u<view.x&&0<=v&&v<view.y))return false
    }
  }
  return true
}
function digital(stick,r,origin,p){
  const x=p.x-origin.x,y=p.y-origin.y,distance=Math.hypot(x,y),keys=[]
  if(distance>r*stick.deadzone){
    // Eight equal sectors. Immediate release inside the circular deadzone.
    const k=Math.SQRT2-1
    if(Math.abs(x)>=Math.abs(y)*k)keys.push(x<0?stick.keys.left:stick.keys.right)
    if(Math.abs(y)>=Math.abs(x)*k)keys.push(y<0?stick.keys.up:stick.keys.down)
  }
  const scale=distance?Math.min(1,r/distance):0
  return {keys,x:x*scale,y:y*scale}
}

export function touchControls(sink,layout,seenTouch){
  const {stick,buttons=[]}=layout
  const captures=new Map(),revoked=new Set()
  let dispatch,scene,previous,held=null,tilt={x:0,y:0,keys:[]},coalesce=false,movedInFrame=false,pendingMotion=null
  function flushMotion(){
    movedInFrame=false
    if(!pendingMotion)return
    const m=pendingMotion;pendingMotion=null
    dispatch(new InputEventMouseMotion(m.p,m.relative,m.buttons),true)
  }
  const radius=view=>Math.min(stick.radius*Math.min(view.width,view.height),
    stick.rect[2]*view.width/2,stick.rect[3]*view.height/2)
  function setTilt(next){
    const old=tilt
    tilt=next
    for(const k of old.keys)if(!next.keys.includes(k))dispatch(new InputEventKey(k,k,false),true)
    for(const k of next.keys)if(!old.keys.includes(k))dispatch(new InputEventKey(k,k,true),true)
  }
  function mask(){
    let value=0
    for(const c of captures.values())if(c!==held)value|=1<<(c.spec.mouse_button-1)
    return value
  }
  function release(id,p,canceled=false){
    const capture=captures.get(id)
    if(!capture)return
    if(capture!==held)flushMotion()
    captures.delete(id)
    if(capture===held){
      held=null
      setTilt({keys:[],x:0,y:0})
    }else {
      const point=p??capture.last
      dispatch(new InputEventMouseButton(point,capture.spec.mouse_button,false,canceled,false,point,mask()),true)
    }
  }
  function cancel(){
    pendingMotion=null;movedInFrame=false
    for(const id of [...captures.keys()])release(id,undefined,true)
    revoked.clear()
  }
  function revoke(id){
    // A menu or scene change may occur before the host reports touchend.
    // Suppress a duplicate touchstart until the original finger lifts.
    revoked.add(id)
    release(id,undefined,true)
  }
  function end(id,p,canceled=false){
    if(revoked.delete(id))return true
    if(!captures.has(id))return false
    if(!canceled)ready()
    if(!revoked.delete(id))release(id,p,canceled)
    return true
  }
  function ready(){
    if(!dispatch||!seenTouch)return false
    const root=scene?.()
    const enabled=(!scene||!!root)&&gate(root,layout.active_when)
    for(const [id,c] of captures)
      if(root!==previous||!enabled||!gate(root,c.spec.active_when))revoke(id)
    previous=root
    return enabled
  }
  function begin(id,p){
    seenTouch=true
    if(captures.has(id)||revoked.has(id))return true
    if(!ready())return false
    const view=sink.mapping()
    if(!held&&inside(p,stick.rect,view)){
      held={spec:stick,origin:stick.mode==='fixed'?center(stick.rect,view):p}
      captures.set(id,held)
      setTilt(digital(stick,radius(view),held.origin,p))
      return true
    }
    for(const b of buttons){
      if(!inside(p,b.rect,view)||!gate(previous,b.active_when))continue
      for(const c of captures.values())if(c.spec===b)return false
      flushMotion()
      captures.set(id,{spec:b,last:p})
      dispatch(new InputEventMouseButton(p,b.mouse_button,true,false,false,p,mask()),true)
      return true
    }
    return false
  }
  function move(id,p){
    if(revoked.has(id))return true
    const capture=captures.get(id)
    if(!capture)return false
    if(!p||!ready()||!captures.has(id))return true
    if(capture===held)setTilt(digital(stick,radius(sink.mapping()),capture.origin,p))
    else {
      const relative=p.minus(capture.last),buttons=mask()
      capture.last=p
      if(coalesce&&movedInFrame){
        pendingMotion=pendingMotion&&pendingMotion.buttons===buttons?
          {p,relative:pendingMotion.relative.plus(relative),buttons}:{p,relative,buttons}
      }else{
        if(coalesce)movedInFrame=true
        dispatch(new InputEventMouseMotion(p,relative,buttons),true)
      }
    }
    return true
  }

  // Draw the same untextured, convex primitives on both backends. Append
  // only to the main surface and leave subviewport passes untouched.
  const present=sink.present,paint=painter()
  sink.present=commands=>{
    if(!ready())return present(commands)
    const view=sink.mapping(),items=commands.slice()
    if(commands.passes)items.passes=commands.passes
    paint.stick(items,held?.origin??center(stick.rect,view),radius(view),tilt,stick.keys)
    for(const b of buttons){
      if(!gate(previous,b.active_when))continue
      let pressed=false
      for(const c of captures.values())if(c.spec===b)pressed=true
      const r=Math.min(b.rect[2]*view.width,b.rect[3]*view.height)/2
      paint.button(items,center(b.rect,view),r,b.mouse_button,pressed)
    }
    return present(items)
  }
  function attach(send,root,frame){
    dispatch=send;scene=root;coalesce=!!frame;movedInFrame=false;pendingMotion=null
    // A GUI action can invalidate a held direction between presentations.
    // Revoke it before the next physics step, then paint the new state.
    if(frame)return dt=>{flushMotion();if(captures.size)ready();frame(dt)}
  }
  return {attach,begin,move,end,cancel}
}

function painter(){
  const points=Array.from({length:32},(_,i)=>({x:Math.cos(i*Math.PI/16),y:Math.sin(i*Math.PI/16)}))
  const arrow=[{x:-.14,y:-.715},{x:0,y:-.89},{x:.14,y:-.715}]
  const border={r:1,g:1,b:1,a:.36},shade={r:.016,g:.03,b:.07,a:.39}
  const light={r:1,g:1,b:1,a:.7},down={r:.46,g:.94,b:1,a:.96}
  function disk(items,x,y,r,color){
    items.push({kind:'polygon',points,color,transform:[r,0,0,r,x,y]})
  }
  function base(items,x,y,r){
    disk(items,x,y,r,border);disk(items,x,y,r*.953,shade)
  }
  return {
    stick(items,{x,y},r,tilt,keys){
      base(items,x,y,r)
      const dirs=[keys.up,keys.right,keys.down,keys.left]
      for(let i=0;i<4;i++){
        const c=[r,0,-r,0][i],s=[0,r,0,-r][i]
        items.push({kind:'polygon',points:arrow,color:tilt.keys.includes(dirs[i])?down:light,transform:[c,s,-s,c,x,y]})
      }
      const u=x+tilt.x*.65,v=y+tilt.y*.65
      disk(items,u,v,r*.32,border);disk(items,u,v,r*.27,tilt.keys.length?down:light)
    },
    button(items,{x,y},r,key,pressed){
      base(items,x,y,r)
      const rect=(u,v,w,h,color)=>items.push({kind:'rect',size:{x:w,y:h},color,transform:[r,0,0,r,x+u*r,y+v*r]})
      rect(-.37,-.06,.74,.56,light)
      for(const [k,u,w] of [[1,-.37,.28],[3,-.055,.11],[2,.09,.28]])
        rect(u,-.54,w,.42,k===key?(pressed?down:light):shade)
    }
  }
}
