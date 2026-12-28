// The host owns the listeners. Each foreground session has its own guards so
// late platform callbacks cannot overwrite a later session or a script sample.
function safely(fn){
  try{return fn()}catch{return undefined}
}
function sessions(paused,open){
  let close,disposed=false
  function pause(value){
    if(disposed)return
    if(value){close?.();close=undefined}
    else if(!close){
      let live=true
      const off=[]
      close=()=>{live=false;for(const fn of off)safely(fn)}
      open(off,()=>live)
    }
  }
  pause(paused)
  return {pause,dispose(){pause(true);disposed=true}}
}

const axes=v=>v&&Number.isFinite(v.x)&&Number.isFinite(v.y)&&Number.isFinite(v.z)
function screenAxes({x,y,z},angle,scale=1){
  switch((angle+360)%360){
    case 90:return {x:-y*scale,y:x*scale,z:z*scale}
    case 180:return {x:-x*scale,y:-y*scale,z:z*scale}
    case 270:return {x:y*scale,y:-x*scale,z:z*scale}
    default:return {x:x*scale,y:y*scale,z:z*scale}
  }
}

// Intrinsic Z-X'-Y'' rotation, independent of the current display orientation.
function attitude(input,event,unit){
  const {alpha,beta,gamma}=event
  if(![alpha,beta,gamma].every(Number.isFinite))return
  const a=alpha*unit/2,b=beta*unit/2,c=gamma*unit/2
  const sa=Math.sin(a),ca=Math.cos(a),sb=Math.sin(b),cb=Math.cos(b),sc=Math.sin(c),cc=Math.cos(c)
  input.set_device_orientation({x:ca*sb*cc-sa*cb*sc,y:ca*cb*sc+sa*sb*cc,
    z:sa*cb*cc+ca*sb*sc,w:ca*cb*cc-sa*sb*sc})
}

async function magneticField(view,input,angle,off,live){
  if(!view.Magnetometer||!view.navigator?.permissions?.query)return
  const status=await view.navigator.permissions.query({name:'magnetometer'})
  if(!live()||!status)return
  let stop
  function update(){
    if(!live()||status.state!=='granted'){stop?.();return}
    if(stop)return
    const sensor=safely(()=>new view.Magnetometer({frequency:30,referenceFrame:'device'}))
    if(!sensor)return
    function read(){
      if(live()&&stop===release&&status.state==='granted'&&axes(sensor))
        input.set_magnetometer(screenAxes(sensor,angle(),-1))
    }
    function release(){
      if(stop!==release)return
      stop=undefined
      safely(()=>sensor.removeEventListener('reading',read))
      safely(()=>sensor.removeEventListener('error',release))
      safely(()=>sensor.stop())
    }
    stop=release
    try{
      sensor.addEventListener('reading',read)
      sensor.addEventListener('error',release)
      sensor.start()
    }catch{release()}
  }
  off.push(()=>stop?.(),()=>status.removeEventListener?.('change',update))
  status.addEventListener?.('change',update)
  update()
}

function selectedFeeds(feeds){
  const names=typeof feeds==='string'?feeds.split(','):feeds
  return name=>names.includes(name)
}

export function browserSensors(input,view,feeds,paused=false){
  const rad=Math.PI/180
  const wants=selectedFeeds(feeds)
  const angle=()=>view.screen?.orientation?.angle??view.orientation??0
  let activated=!!view.navigator?.userActivation?.hasBeenActive
  return sessions(paused,(off,live)=>{
    if(view.isSecureContext===false)return
    const listen=(name,fn,cleanup=off)=>{
      const handler=event=>{if(live())fn(event)}
      safely(()=>view.addEventListener(name,handler,{passive:true,capture:true}))
      cleanup.push(()=>view.removeEventListener(name,handler,true))
    }
    const motion=event=>{
      const total=event.accelerationIncludingGravity,linear=event.acceleration,r=event.rotationRate
      const turn=angle()
      // A stationary screen-up W3C device reports +g on Z. Godot reports -g.
      if(axes(total)){
        if(wants('accelerometer'))input.set_accelerometer(screenAxes(total,turn,-1))
        if(wants('gravity')&&axes(linear))
          input.set_gravity(screenAxes({x:linear.x-total.x,y:linear.y-total.y,z:linear.z-total.z},turn))
      }
      if(wants('gyroscope')&&r&&[r.beta,r.gamma,r.alpha].every(Number.isFinite))
        input.set_gyroscope(screenAxes({x:r.beta,y:r.gamma,z:r.alpha},turn,rad))
    }
    let started=false
    const gestures=[]
    const disarm=()=>{for(const remove of gestures.splice(0))safely(remove)}
    function start(event){
      if(started||event&&event.isTrusted!==true)return
      started=activated=true
      disarm()
      if(typeof GDMINI_SENSOR_MOTION==='undefined'?
        wants('accelerometer')||wants('gravity')||wants('gyroscope'):GDMINI_SENSOR_MOTION)
        listen('devicemotion',motion)
      if(typeof GDMINI_SENSOR_ATTITUDE==='undefined'?wants('device_orientation'):GDMINI_SENSOR_ATTITUDE)
        listen('deviceorientation',e=>attitude(input,e,rad))
      if(typeof GDMINI_SENSOR_FIELD==='undefined'?wants('magnetometer'):GDMINI_SENSOR_FIELD)
        magneticField(view,input,angle,off,live).catch(()=>{})
    }
    // Never invoke a browser permission prompt. An embedding page may obtain
    // permission in its own UI on platforms requiring requestPermission().
    if(activated||view.navigator?.userActivation?.hasBeenActive)start()
    else{
      off.push(disarm)
      for(const kind of ['pointerdown','touchstart','keydown'])listen(kind,start,gestures)
    }
  })
}

function miniAngle(name){
  if(name==='landscape'||name==='landscapeRight')return 90
  if(name==='landscapeReverse'||name==='landscapeLeft')return 270
  if(name==='portraitReverse')return 180
  if(name==='portrait')return 0
}

export function miniSensors(input,sdk,feeds,paused=false){
  const wants=selectedFeeds(feeds)
  let turn
  return sessions(paused,(off,live)=>{
    // Subscribe only to detachable callbacks. A failed or unavailable stream
    // must not affect other streams or erase script-provided values.
    function subscribe(name,receive,source){
      const on=sdk['on'+name+'Change'],remove=sdk['off'+name+'Change']
      if(typeof on!=='function'||typeof remove!=='function')return
      const start=source&&sdk['start'+source],stop=source&&sdk['stop'+source]
      if(source&&(typeof start!=='function'||typeof stop!=='function'))return
      let active=true
      const listener=sample=>{if(active&&live()&&sample)receive(sample)}
      function release(){
        if(!active)return
        active=false
        safely(()=>remove.call(sdk,listener))
        if(source)safely(()=>stop.call(sdk,{}))?.catch?.(()=>{})
      }
      off.push(release)
      try{
        if(source)start.call(sdk,{interval:'game',fail:release})?.catch?.(release)
        if(active)on.call(sdk,listener)
      }catch{release()}
    }
    if(typeof GDMINI_SENSOR_MOTION==='undefined'?wants('accelerometer')||wants('gyroscope'):GDMINI_SENSOR_MOTION){
      const info=safely(()=>sdk.getWindowInfo?.())??safely(()=>sdk.getSystemInfoSync?.())
      turn=miniAngle(info?.deviceOrientation)??turn??(info?.windowWidth>info?.windowHeight?90:0)
      subscribe('DeviceOrientation',e=>{turn=miniAngle(e.value)??turn})
      // Mini game accelerometers report g with gravity already pointing down.
      // Angular velocity and attitude angles use radians.
      if(wants('accelerometer'))subscribe('Accelerometer',sample=>{
        if(axes(sample))input.set_accelerometer(screenAxes(sample,turn,9.80665))
      },'Accelerometer')
      if(wants('gyroscope'))subscribe('Gyroscope',sample=>{
        if(axes(sample))input.set_gyroscope(screenAxes(sample,turn))
      },'Gyroscope')
    }
    if(typeof GDMINI_SENSOR_ATTITUDE==='undefined'?wants('device_orientation'):GDMINI_SENSOR_ATTITUDE)
      subscribe('DeviceMotion',sample=>attitude(input,sample,1),'DeviceMotionListening')
  })
}
