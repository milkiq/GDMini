import test from 'node:test'
import assert from 'node:assert/strict'
import {ClassDB,Node,Performance,SceneState,Translation,TranslationServer,ResourceLoader} from '../dist/index.js'

test('ClassDB filters metadata without exposing prototypes or mutating its lookup table',()=>{
  const db=new ClassDB({
    Object:{methods:{get_class:0}},
    Node:{parent:'Object',methods:{add_child:3},signals:[['entered',[['who',24,'Node']]]],
      enums:{Mode:[false,['MODE_A','MODE_B']]},constants:{MODE_A:0,MODE_B:1}},
    Child:{parent:'Node'}
  })
  assert.equal(db.class_exists('__proto__'),false)
  assert.equal(db.class_has_method('Node','constructor'),false)
  assert.equal(db.class_has_method('Object','get_class'),true)
  assert.equal(db.class_has_method('Child','add_child',true),false)
  assert.equal(db.class_get_method_argument_count('Child','add_child'),3)
  assert.equal(db.class_get_integer_constant_enum('Child','MODE_A'),'Mode')
  assert.equal(db.class_has_integer_constant('Child','MODE_A'),true)
  assert.equal(db.class_has_enum('Child','Mode',true),false)
  const names=db.class_get_enum_constants('Child','Mode')
  names.pop()
  assert.equal(db.class_get_enum_constants('Child','Mode').length,2)
  db.class_get_signal('Child','entered').get('args')[0].set('name','bad')
  assert.equal(db.class_get_signal('Child','entered').get('args')[0].get('name'),'who')
  assert.equal(db.class_get_signal('Child','__proto__').size,0)
})

test('SceneState metadata is independent of instantiation and values are loaded only on demand',()=>{
  let loads=0,created=0
  const layout={nodes:[{name:'Example',type:'Node',path:'.',parent:'',index:-1,props:['data'],groups:['g']}],connections:[]}
  const loader=new ResourceLoader({'res://level.tscn':{kind:'PackedScene',
    create:()=>{created++;return new Node()},
    readState:()=>new SceneState('res://level.tscn',layout,key=>loader.scene(key),()=>{loads++;return [5]})}})
  const packed=loader.scene('res://level.tscn'),state=packed.get_state()
  assert.equal(state,packed.get_state())
  assert.equal(state.get_node_property_name(0,0),'data')
  state.get_node_groups(0).pop()
  assert.equal(state.get_node_groups(0)[0],'g')
  assert.equal(state.get_node_property_value(-1,0),null)
  assert.equal(state.get_node_property_value(0,1),null)
  assert.equal(state.get_connection_flags(0),-1)
  assert.equal(loads,0)
  assert.equal(state.get_node_property_value(0,0),state.get_node_property_value(0,0))
  assert.equal(loads,1)
  assert.equal(created,0)
})

test('Monitors sample on request, keep argument values and measure process and physics independently',()=>{
  let us=123,calls=0
  const monitor=new Performance(()=>60,()=>17,()=>us,()=>0.064)
  const args=[3,8]
  monitor.add_custom_monitor('level/done',(a,b)=>{calls++;return a*b},args,3)
  monitor.add_custom_monitor('level/done',()=>false)
  args.length=0
  assert.equal(monitor.get_monitor_modification_time(),123)
  assert.equal(monitor.get_monitor(9),17)
  assert.equal(monitor.get_monitor(23),0.064)
  us+=2000
  monitor.record(true,123)
  monitor.record(false,1123)
  assert.equal(monitor.get_monitor(2),0.002)
  assert.equal(monitor.get_monitor(1),0.001)
  assert.equal(calls,0)
  assert.equal(monitor.get_custom_monitor('level/done'),24)
  assert.equal(calls,1)
  assert.equal(monitor.get_custom_monitor_types()[0],3)
  monitor.remove_custom_monitor('level/done')
  assert.equal(monitor.get_custom_monitor('level/done'),null)
  assert.equal(monitor.get_monitor_modification_time(),2123)
  assert.throws(()=>monitor.get_monitor(4),/PERFORMANCE_MONITOR/)
})

test('Translation domains stay local to each game and detached handles retain their messages',()=>{
  const a=new TranslationServer('fr','en'),b=new TranslationServer('fr','en')
  const menu=a.get_or_add_domain('__proto__')
  const table=new Translation()
  table.locale='fr'
  table.add_message('start','Début')
  menu.add_translation(table)
  assert.equal(menu.translate('start'),'Début')
  assert.equal(a.translate('start'),'start')
  assert.equal(b.has_domain('__proto__'),false)
  a.remove_domain('__proto__')
  assert.equal(menu.translate('start'),'Début')
  assert.equal(a.get_or_add_domain('__proto__').translate('start'),'start')
  menu.pseudolocalization_override_enabled=true
  assert.equal(menu.pseudolocalize('🙂%s'), '[*%s]')
  assert.equal(a.get_locale_name('zh_Hant_TW'), 'Chinese ('+a.get_script_name('Hant')+'), '+a.get_country_name('TW'))
  assert.equal(b.parse_number(b.format_number('0,1e3','ar'),'ar'),'0.1e3')
})
