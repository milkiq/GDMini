import test from 'node:test'
import assert from 'node:assert/strict'
import {Camera2D,Color,Control,Game,Node2D,Parallax2D,Rect2,SubViewport,Vector2,Vector2i,Viewport2D,
  VisibleOnScreenEnabler2D as Gate,VisibleOnScreenNotifier2D as Sensor,canvasCommands} from '@gdmini/engine2d'

const v=(x,y)=>new Vector2(x,y)
function scene(){
  const room=new Node2D(),holder=new Node2D(),peer=new Node2D()
  room.visibility_layer=3
  holder.name='Holder';peer.name='Peer'
  holder.process_mode=3;peer.process_mode=2
  holder.position=v(40,40)
  room.add_child(holder);room.add_child(peer)
  const viewport=new Viewport2D(160,100),game=new Game(room,60,{viewport})
  return {game,room,holder,peer,viewport,frame:()=>game.frame(1/60)}
}

test('screen events update state before listeners and enable the target after listeners',()=>{
  const {frame,room,holder}=scene(),gate=new Gate(),sensor=new Sensor(),log=[]
  for(const key of ['visibility_changed','tree_entered','screen_entered','screen_exited','tree_exiting','tree_exited'])
    gate[key].connect(()=>log.push([key,gate.is_on_screen(),holder.process_mode]))
  assert.deepEqual([gate.get_enable_node_path(),gate.get_enable_mode(),gate.is_showing_rect()],['..',0,true])
  assert.ok(sensor.get_rect().equals(new Rect2(v(-10,-10),v(20,20))))
  holder.add_child(sensor);holder.add_child(gate)
  assert.deepEqual(log,[['visibility_changed',false,3],['tree_entered',false,4]])
  gate.set_show_rect(false);gate.set_enable_mode(Gate.ENABLE_MODE_ALWAYS)
  canvasCommands(room)
  assert.equal(gate.is_on_screen(),false)
  assert.equal(holder.can_process(),false)
  frame();frame()
  assert.deepEqual(log.slice(2),[['screen_entered',true,4]])
  assert.equal(holder.process_mode,3)
  sensor.hide();assert.equal(sensor.is_on_screen(),true);frame()
  assert.deepEqual([sensor.is_on_screen(),gate.is_on_screen()],[false,true])
  sensor.show();holder.hide();frame()
  assert.deepEqual(log.at(-1),['screen_exited',false,3])
  assert.equal(holder.process_mode,4)
  holder.show();frame();holder.remove_child(gate);frame()
  assert.deepEqual(log.slice(-2),[['tree_exiting',true,3],['tree_exited',false,3]])
  holder.add_child(gate)
  assert.deepEqual(log.slice(-2),[['visibility_changed',false,3],['tree_entered',false,4]])
})

test('newly visible items precede prior entries and retain their registration order on exit',()=>{
  const {frame,holder}=scene(),a=new Sensor(),b=new Sensor(),events=[]
  for(const [node,label] of [[a,'A'],[b,'B']]){
    holder.add_child(node)
    node.screen_entered.connect(()=>events.push(label+'+'))
    node.screen_exited.connect(()=>events.push(label+'-'))
  }
  frame();a.hide();frame();a.show();frame();holder.hide();frame()
  assert.deepEqual(events,['B+','A+','A-','A+','A-','B-'])
  holder.show();a.hide();frame();b.hide();a.show();frame()
  assert.deepEqual(events.slice(-3),['B+','A+','B-'])
})

test('the enabler tracks identity, empty paths, paused processing and detached targets',()=>{
  const {frame,game,holder,peer,room}=scene(),gate=new Gate()
  holder.add_child(gate);frame()
  assert.equal(holder.process_mode,0)
  gate.enable_mode=Gate.ENABLE_MODE_WHEN_PAUSED
  assert.equal(holder.can_process(),false)
  game.tree.paused=true;assert.equal(holder.can_process(),true);game.tree.paused=false
  gate.set_enable_node_path('../../Peer');gate.enable_mode=Gate.ENABLE_MODE_ALWAYS
  assert.deepEqual([holder.process_mode,peer.process_mode],[2,3])
  gate.enable_node_path='';peer.process_mode=0;gate.enable_mode=1;assert.equal(peer.process_mode,0)
  gate.enable_node_path='../../Peer';peer.process_mode=1;gate.enable_node_path='../../Peer'
  assert.equal(peer.process_mode,1);gate.enable_mode=1;assert.equal(peer.process_mode,3)
  room.remove_child(peer);gate.hide();frame();assert.equal(peer.process_mode,4)
  peer.free();gate.show();frame()
  holder.remove_child(gate);gate.enable_node_path='..';assert.equal(holder.process_mode,2)
  holder.add_child(gate);assert.equal(holder.process_mode,4);frame();assert.equal(holder.process_mode,3)
})

test('the camera, mask, inherited alpha and merged origin determine the screen rectangle',()=>{
  const {frame,room,holder,viewport}=scene(),sensor=new Sensor()
  holder.add_child(sensor)
  holder.position=v(170,40);frame();assert.ok(sensor.is_on_screen())
  holder.position=v(170.25,40);frame();assert.ok(!sensor.is_on_screen())
  const camera=new Camera2D()
  camera.position=v(170.25,50);room.add_child(camera);camera.force_update_scroll();frame()
  assert.ok(sensor.is_on_screen())
  viewport.canvasCullMask=2;frame();assert.ok(!sensor.is_on_screen())
  sensor.visibility_layer=2;frame();assert.ok(!sensor.is_on_screen())
  holder.visibility_layer=2;frame();assert.ok(sensor.is_on_screen())
  holder.modulate=new Color(1,1,1,.006);frame();assert.ok(!sensor.is_on_screen())
  holder.modulate=new Color(1,1,1,.008);sensor.self_modulate=new Color(1,1,1,0)
  frame();assert.ok(sensor.is_on_screen())
  holder.position=v(500,40);sensor.set_rect(new Rect2(v(-300,-10),v(20,20)));frame();assert.ok(sensor.is_on_screen())
  holder.position=v(170,40);sensor.rect=new Rect2(v(400,-10),v(20,20));frame();assert.ok(sensor.is_on_screen())
  sensor.rect=new Rect2(v(400,400),v(0,0));frame();assert.ok(sensor.is_on_screen())
})

test('an unused SubViewport does not count until rendered, including after a resize',()=>{
  const {room,frame}=scene(),sub=new SubViewport(),sensor=new Sensor()
  sub.size=new Vector2i(32,24);sub.add_child(sensor);room.add_child(sub)
  frame();assert.ok(!sensor.is_on_screen())
  sub.render_target_update_mode=4;frame();assert.ok(sensor.is_on_screen())
  sensor.rect=new Rect2(v(-1,-12),v(2,24));sensor.position=v(37,12);frame();assert.ok(!sensor.is_on_screen())
  sensor.rotation=Math.PI/2;frame();assert.ok(sensor.is_on_screen())
  sub.size=new Vector2i(20,24);frame();assert.ok(!sensor.is_on_screen())
  sensor.position=v(2,12);frame();assert.ok(sensor.is_on_screen())
  sub.render_target_update_mode=2;frame();assert.ok(!sensor.is_on_screen())
})

test('listeners can detach an enabler or remount a sibling before its queued signal',()=>{
  const {holder,frame}=scene(),gate=new Gate(),sibling=new Sensor()
  gate.enable_mode=Gate.ENABLE_MODE_ALWAYS
  holder.add_child(sibling);holder.add_child(gate)
  gate.screen_entered.connect(()=>{
    holder.remove_child(gate)
    holder.remove_child(sibling)
    holder.add_child(sibling)
  })
  frame()
  assert.deepEqual([gate.is_on_screen(),sibling.is_on_screen(),holder.process_mode],[false,false,4])
  frame();assert.ok(sibling.is_on_screen())
})

test('a clipping ancestor with no viewport coverage suppresses its subtree',()=>{
  const {room,frame}=scene(),clip=new Control(),sensor=new Sensor()
  clip.clip_contents=true;clip.size=v(30,20)
  clip.position=v(170,30);sensor.position=v(-30,0)
  clip.add_child(sensor);room.add_child(clip)
  frame();assert.ok(!sensor.is_on_screen())
  clip.position=v(150,30);frame();assert.ok(sensor.is_on_screen())
  clip.position=v(159.75,30);frame();assert.ok(!sensor.is_on_screen())
})

test('custom drawing and repeated parallax copies extend notifier bounds',()=>{
  const {room,frame}=scene()
  class Painted extends Sensor {
    _draw(){this.draw_rect(new Rect2(v(-120,-5),v(12,10)),new Color(1,0,0))}
  }
  const painted=new Painted(),layer=new Parallax2D(),repeat=new Sensor()
  painted.position=v(210,20);room.add_child(painted)
  layer.repeat_size=v(100,0);layer.repeat_times=2
  repeat.position=v(210,20);layer.add_child(repeat);room.add_child(layer)
  frame();assert.deepEqual([painted.is_on_screen(),repeat.is_on_screen()],[true,true])
  layer.repeat_size=v(0,0);painted.position=v(310,20)
  frame();assert.deepEqual([painted.is_on_screen(),repeat.is_on_screen()],[false,false])
})
