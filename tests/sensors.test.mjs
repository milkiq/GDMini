import test from 'node:test'
import assert from 'node:assert/strict'
import {InputState} from '../dist/ports.js'
import {Quaternion,Vector3} from '../dist/value.js'
import {browserSensors,miniSensors} from '../hosts/sensors.mjs'
import defines from '../build/defines.cjs'

function close(actual,...values){
  for(const [i,n] of values.entries()){
    const key='xyzw'[i]
    assert.ok(Math.abs(actual[key]-n)<1e-6,`${key} = ${actual[key]}, expected ${n}`)
  }
}

function events(){
  const listeners=new Map()
  return {listeners,
    addEventListener(name,handler){assert.ok(!listeners.has(name));listeners.set(name,handler)},
    removeEventListener(name,handler){if(listeners.get(name)===handler)listeners.delete(name)},
    emit(name,payload){listeners.get(name)?.(payload)}}
}

test('Input sensor values are copied, stay local to the game and survive focus reset',()=>{
  const input=new InputState(),other=new InputState()
  const vector=new Vector3(1,2,3),orientation=new Quaternion(1,2,3,4)
  input.set_accelerometer(vector)
  input.set_device_orientation(orientation)
  vector.x=8
  input.get_accelerometer().y=20
  orientation.w=8
  input.reset()
  assert.deepEqual(input.get_accelerometer(),new Vector3(1,2,3))
  assert.deepEqual(input.get_device_orientation(),new Quaternion(1,2,3,4))
  assert.deepEqual(other.get_accelerometer(),new Vector3())
  assert.deepEqual(other.get_device_orientation(),new Quaternion())
})

test('Sensor compilation excludes host data from modules and unsupported mini channels',()=>{
  const plan={features:[],actions:{}}
  const flags=target=>defines('.',plan,target,'webgl3d')
  assert.equal(flags('browser').GDMINI_INPUT_SENSORS,'false')
  plan.features.push({id:'input_sensors'})
  plan.sensorFeeds=['gravity','magnetometer']
  for(const target of ['module','wechat','douyin','taptap']){
    assert.equal(flags(target).GDMINI_INPUT_SENSORS,'true')
    assert.equal(flags(target).GDMINI_SENSOR_FEEDS,'null')
  }
  assert.equal(flags('browser').GDMINI_SENSOR_FIELD,'true')
  assert.equal(JSON.parse(flags('browser').GDMINI_SENSOR_FEEDS),'gravity,magnetometer')
  plan.sensorFeeds=['device_orientation']
  for(const target of ['browser','wechat','douyin','taptap']){
    const options=flags(target)
    assert.equal(options.GDMINI_SENSOR_MOTION,'false')
    assert.equal(options.GDMINI_SENSOR_FIELD,'false')
    assert.equal(options.GDMINI_SENSOR_ATTITUDE,'true')
    assert.equal(JSON.parse(options.GDMINI_SENSOR_FEEDS),'device_orientation')
  }
})

test('Web waits for activation and rotates complete vectors without rotating the device attitude',()=>{
  const input=new InputState(),view={...events(),screen:{orientation:{angle:90}}}
  let prompts=0
  view.DeviceMotionEvent=view.DeviceOrientationEvent={requestPermission(){prompts++}}
  const control=browserSensors(input,view,'accelerometer,gravity,gyroscope,device_orientation')
  view.emit('keydown',{isTrusted:false})
  assert.ok(!view.listeners.has('devicemotion'))
  view.emit('pointerdown',{isTrusted:true})
  view.emit('touchstart',{isTrusted:true})
  const sample={accelerationIncludingGravity:{x:1,y:2,z:10},acceleration:{x:1,y:2,z:0},
    rotationRate:{alpha:90,beta:180,gamma:-45}}
  view.emit('devicemotion',sample)
  close(input.get_accelerometer(),2,-1,-10)
  close(input.get_gravity(),0,0,-10)
  close(input.get_gyroscope(),Math.PI/4,Math.PI,Math.PI/2)
  view.emit('deviceorientation',{alpha:90,beta:90,gamma:0})
  close(input.get_device_orientation(),.5,.5,.5,.5)
  view.emit('devicemotion',{accelerationIncludingGravity:{x:1,y:null,z:0},rotationRate:{alpha:0}})
  view.emit('deviceorientation',{alpha:null,beta:0,gamma:0})
  close(input.get_accelerometer(),2,-1,-10)
  close(input.get_device_orientation(),.5,.5,.5,.5)
  close(input.get_gyroscope(),Math.PI/4,Math.PI,Math.PI/2)
  const stale=view.listeners.get('devicemotion')
  control.pause(true)
  assert.equal(view.listeners.size,0)
  control.pause(false)
  view.screen.orientation.angle=270
  view.emit('devicemotion',{...sample,acceleration:null})
  view.screen.orientation.angle=180
  stale(sample)
  close(input.get_accelerometer(),-2,1,-10)
  close(input.get_gravity(),0,0,-10)
  control.dispose()
  control.pause(false)
  assert.equal(view.listeners.size,0)
  assert.equal(prompts,0)
})

test('Web only subscribes requested streams and leaves unavailable samples untouched',()=>{
  const input=new InputState(),view={...events(),navigator:{userActivation:{hasBeenActive:true}}}
  const control=browserSensors(input,view,['gravity'])
  assert.deepEqual([...view.listeners.keys()],['devicemotion'])
  view.emit('devicemotion',{accelerationIncludingGravity:{x:1,y:2,z:9}})
  close(input.get_accelerometer(),0,0,0)
  close(input.get_gravity(),0,0,0)
  control.dispose()
  view.isSecureContext=false
  browserSensors(input,view,['accelerometer','gyroscope']).dispose()
  assert.equal(view.listeners.size,0)
})

test('Web magnetometer requires prior permission, drops stale results and stops on revocation',async()=>{
  const input=new InputState(),permission={...events(),state:'prompt'}
  let finish,started=0,stopped=0
  const sensor={...events(),x:4,y:-6,z:10,start(){started++},stop(){stopped++}}
  const view={...events(),navigator:{userActivation:{hasBeenActive:true},
    permissions:{query({name}){assert.equal(name,'magnetometer');return new Promise(resolve=>{finish=resolve})}}},
    Magnetometer:class {constructor(){return sensor}}}
  const control=browserSensors(input,view,['magnetometer'])
  finish(permission)
  await Promise.resolve()
  assert.equal(started,0)
  permission.state='granted'
  control.pause(true)
  control.pause(false)
  control.pause(true)
  finish(permission)
  await Promise.resolve()
  assert.equal(started,0)
  control.pause(false)
  finish(permission)
  await Promise.resolve()
  assert.equal(started,1)
  sensor.emit('reading')
  close(input.get_magnetometer(),-4,6,-10)
  permission.state='denied'
  permission.emit('change')
  assert.equal(stopped,1)
  assert.equal(sensor.listeners.size,0)
  permission.state='granted'
  permission.emit('change')
  assert.equal(started,2)
  sensor.emit('error')
  assert.equal(sensor.listeners.size,0)
  control.dispose()
  assert.equal(stopped,2)
  assert.equal(permission.listeners.size,0)
})

function mini(){
  const sdk={...events(),getWindowInfo(){return {deviceOrientation:'portrait'}}},started=[],stopped=[]
  for(const kind of ['Accelerometer','Gyroscope','DeviceMotion','DeviceOrientation']){
    sdk['on'+kind+'Change']=fn=>sdk.addEventListener(kind,fn)
    sdk['off'+kind+'Change']=fn=>sdk.removeEventListener(kind,fn)
    if(kind==='DeviceOrientation')continue
    const api=kind==='DeviceMotion'?'DeviceMotionListening':kind
    sdk['start'+api]=({interval})=>{assert.equal(interval,'game');started.push(api)}
    sdk['stop'+api]=()=>{stopped.push(api)}
  }
  return {sdk,started,stopped}
}

test('Mini SDK uses g, rad/s and radians, tracks landscape and never invents gravity or magnetic field',()=>{
  const {sdk,started,stopped}=mini(),input=new InputState()
  const control=miniSensors(input,sdk,['accelerometer','gyroscope','device_orientation','gravity','magnetometer'],true)
  assert.equal(started.length,0)
  control.pause(false)
  control.pause(false)
  assert.deepEqual(started,['Accelerometer','Gyroscope','DeviceMotionListening'])
  sdk.emit('DeviceOrientation',{value:'landscapeReverse'})
  sdk.emit('Accelerometer',{x:0,y:.5,z:-1})
  sdk.emit('Gyroscope',{x:1,y:2,z:3})
  sdk.emit('DeviceMotion',{alpha:0,beta:0,gamma:Math.PI/2})
  close(input.get_accelerometer(),4.903325,0,-9.80665)
  close(input.get_gyroscope(),2,-1,3)
  close(input.get_device_orientation(),0,Math.SQRT1_2,0,Math.SQRT1_2)
  close(input.get_gravity(),0,0,0)
  close(input.get_magnetometer(),0,0,0)
  const old=sdk.listeners.get('Accelerometer')
  control.pause(true)
  control.pause(true)
  assert.equal(sdk.listeners.size,0)
  assert.deepEqual(stopped,started)
  control.pause(false)
  sdk.emit('DeviceOrientation',{value:'landscape'})
  sdk.emit('Accelerometer',{x:1,y:0,z:0})
  old({x:8,y:8,z:8})
  close(input.get_accelerometer(),0,9.80665,0)
  control.dispose()
  control.pause(false)
  assert.equal(sdk.listeners.size,0)
  assert.equal(started.length,6)
  assert.deepEqual(stopped,started)
})

test('Mini SDK missing, rejected and failed sensors do not block independent data',()=>{
  const {sdk}=mini(),input=new InputState()
  delete sdk.offAccelerometerChange
  sdk.startGyroscope=({fail})=>fail()
  sdk.stopGyroscope=()=>{throw Error('unavailable')}
  const control=miniSensors(input,sdk,'accelerometer,gyroscope,device_orientation')
  assert.ok(!sdk.listeners.has('Accelerometer')&&!sdk.listeners.has('Gyroscope'))
  sdk.emit('DeviceMotion',{alpha:Math.PI,beta:0,gamma:0})
  close(input.get_device_orientation(),0,0,1,0)
  control.dispose()
  assert.equal(sdk.listeners.size,0)
})
