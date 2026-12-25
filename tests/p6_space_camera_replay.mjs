import assert from 'node:assert/strict'
import {readFileSync,writeFileSync} from 'node:fs'
import {pathToFileURL} from 'node:url'

const [file,steps,out]=process.argv.slice(2)
const api=await import(pathToFileURL(file).href)
const errors=[]
const display={onScriptError:e=>errors.push(e)}
const root=api.instantiateScene(undefined,display)
const {tree}=api.createGame(root,undefined,display)
const manager=tree.singleton('PhantomCameraManager'),observer=tree.singleton('Observer')
const oldHost=tree.current_scene.get_node('Rig/Mount'),oldActor=tree.current_scene.get_node('Follower')
const rows=[]
function snapshot(label){
  const scene=tree.current_scene,cam=scene.get_node('Rig'),host=cam.get_node('Mount')
  const target=scene.get_node('Anchor'),actor=scene.get_node('Follower'),center=cam.get_screen_center_position()
  rows.push([label,scene.name,manager.phantom_camera_hosts.length,manager.phantom_camera_2ds.length,
    host._is_2d,host._active_pcam_2d===actor,actor._is_active,target.position.x,target.position.y,
    actor.global_position.x,actor.global_position.y,cam.global_position.x,cam.global_position.y,
    cam.zoom.x,cam.zoom.y,center.x,center.y,observer.valid(oldHost),observer.valid(oldActor),
    manager===tree.singleton('PhantomCameraManager'),cam.limit_left,cam.limit_top,cam.limit_right,cam.limit_bottom])
}
function move(x,y){
  const target=tree.current_scene.get_node('Anchor')
  target.position=new (target.position.constructor)(x,y)
}
snapshot('attached')
tree.scene_changed.connect(()=>snapshot('replaced'))
let phase=0
observer.phase.connect(()=>{
  switch(++phase){
    case 1:snapshot('first-frame');break
    case 2:snapshot('ready');move(136.5,90.25);break
    case 3:snapshot('follow');break
    case 4:snapshot('camera');tree.current_scene.use_tiles();snapshot('tiles');break
    case 5:snapshot('tile-center');tree.current_scene.use_shape();snapshot('shape');break
    case 6:snapshot('shape-center');tree.current_scene.clear_limit();snapshot('reset');tree.current_scene.replace_stage();break
    case 8:snapshot('changed');move(-12.5,-41);break
    case 9:snapshot('follow-again');break
    case 10:snapshot('camera-again');break
  }
})
for(const [fixed,delta,alpha] of JSON.parse(readFileSync(steps,'utf8'))){
  tree.interpolationFraction=alpha
  for(let k=0;k<fixed;k++)tree.physicsStep(delta)
  tree.process(delta)
}
assert.equal(phase,10)
assert.deepEqual(errors,[])
writeFileSync(out,JSON.stringify(rows)+'\n')
