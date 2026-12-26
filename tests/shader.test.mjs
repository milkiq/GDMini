import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import test from 'node:test'
import {CanvasEffects} from '../dist/effects.js'

const entry='res://main.tscn',piece='res://piece.tscn',shader='res://count.gdshader'
const local=piece+'::ShaderMaterial_local',other='res://other.tres',shared='res://shared.tres'
const loop='for (int i=0; i<steps; i++) { sum += 0.005; }'

// Exercise the actual shader validator and ES emitter without requiring the
// Godot binaries on CI. The linker has already flattened nested instances.
async function exported(duplicate=false){
  const ref=path=>({k:'ShaderMaterial',path})
  const material=isLocal=>({kind:'ShaderMaterial',local:isLocal,shader,parameters:{},dependencies:[shader]})
  const catalog={
    [shader]:{kind:'Shader',defaults:{steps:null},dependencies:[],
      code:'shader_type canvas_item; uniform int steps = 200; void fragment(){float sum=0.0; '+loop+' COLOR=vec4(sum);}'},
    [local]:material(true),[other]:{...material(true),parameters:{steps:41}},[shared]:material(false)
  }
  function instance(name,path){
    const root={name,path,type:'Node2D',file:piece,props:[['material',ref(local)]],
      metadata:[['palette',{k:'Array',v:[{k:'Dictionary',v:[['ink',ref(local)]]}]}]]}
    if(path!=='.')root.owner='.'
    const rect=(name,value)=>({name,path:path+'/'+name,owner:path,type:'ColorRect',props:[['material',value]]})
    const b=rect('B',ref(local))
    if(name==='Overridden')b.props.push(['material',{...ref(other),override_scene:entry}])
    return [root,rect('A',ref(local)),b,rect('Other',ref(other)),rect('Shared',ref(shared))]
  }
  const templates={
    [entry]:{nodes:[{name:'Main',path:'.',type:'Node',file:entry,props:[]},
      ...instance('Left','./Left'),...instance('Right','./Right'),...instance('Overridden','./Overridden')],connections:[]},
    [piece]:{nodes:instance('Piece','.'),connections:[]}
  }
  const graph={}
  for(const [path,spec] of Object.entries(catalog))
    graph[path]={kind:spec.kind,dependencies:spec.dependencies,preloads:spec.dependencies}
  for(const path of [entry,piece]){
    const deps=path===entry?[piece,other]:[local,other,shared]
    graph[path]={kind:'PackedScene',dependencies:deps,preloads:deps}
  }
  const ir={schema:2,project_mode:true,project:{entry,fps:60,width:64,height:64},
    features:[{id:'canvas',services:{}}],bindings:{},autoloads:[],
    templates,graph,catalog,bases:{Shader:[],ShaderMaterial:['Material']},scripts:{},textures:{},aliases:{}}
  if(duplicate)ir.duplicate={native:{},scripts:{}}
  const code=execFileSync('python',['-X','utf8','-c',`
import json,sys
from emit import compile_js
from shaders import validate
ir=json.load(sys.stdin)
for path,spec in ir['catalog'].items():validate(path,spec,ir,None)
print(compile_js(ir))
`],{cwd:new URL('../build/',import.meta.url),input:JSON.stringify(ir),encoding:'utf8'})
  const source=code.replace('"@gdmini/engine2d"',JSON.stringify(import.meta.resolve('@gdmini/engine2d')))
  return import('data:text/javascript,'+encodeURIComponent(source))
}

for(const duplicate of [false,true])test('scene-local material identity with '+(duplicate?'duplicate templates':'ordinary factories'),async()=>{
  const pkg=await exported(duplicate)
  const {tree}=pkg.createGame()
  const a=tree.current_scene.get_node('Left'),b=tree.current_scene.get_node('Right')
  const c=tree.resources.scene(piece).instantiate(),d=tree.resources.scene(piece).instantiate()
  const overridden=tree.current_scene.get_node('Overridden')
  a.get_node('A').material.set_shader_parameter('steps',17)
  const roots=[a,b,c,d,overridden]
  assert.equal(new Set(roots.map(n=>n.material)).size,roots.length)
  assert.deepEqual(roots.map(n=>n.get_node('B').material.get_shader_parameter('steps')),[17,200,200,200,41])
  for(const root of roots){
    assert.equal(root.material,root.get_node('A').material)
    assert.equal(root.material,root.get_node('B').material)
    assert.equal(root.get_meta('palette')[0].get('ink'),root.material)
    assert.notEqual(root.get_node('Other').material,root.material)
    assert.equal(root.get_node('Shared').material,tree.resources.load(shared))
    assert.equal(root.material.shader,tree.resources.load(shader))
  }
  assert.notEqual(a.get_node('Other').material,b.get_node('Other').material)
  assert.equal(tree.resources.load(local).get_shader_parameter('steps'),200)
})

// Capture the text and uniforms submitted by CanvasEffects. A permissive
// driver makes accidental reliance on the driver's loop checks visible.
function surface(gl2){
  const sources=[],steps=[]
  const noop=()=>{},handle=()=>({})
  const gl={
    creates:0,createProgram(){this.creates++;return {}},createShader:handle,
    shaderSource:(_,s)=>sources.push(s),compileShader:noop,getShaderParameter:()=>true,
    attachShader:noop,deleteShader:noop,linkProgram:noop,getProgramParameter:()=>true,
    getUniformLocation:(_,name)=>name==='steps'?{}:null,uniform1i:(_,value)=>steps.push(value),
    useProgram:noop,activeTexture:noop,bindTexture:noop,texParameteri:noop,createBuffer:handle,
    bindBuffer:noop,bufferData:noop,bufferSubData:noop,enableVertexAttribArray:noop,
    vertexAttribPointer:noop,drawArrays:noop
  }
  if(gl2)Object.assign(gl,{createSampler:handle,texStorage2D:noop,samplerParameteri:noop,bindSampler:noop})
  const effects=new CanvasEffects(gl),box=[0,0,1,1],texture={id:{},w:1,h:1}
  return {gl,sources,steps,draw:e=>effects.draw(e,1,1,[1,0,0,1,0,0],box,box,box,texture,0,
    false,false,noop,texture,()=>false,box)}
}

test('a uniform controlling 200 iterations requires WebGL 2 and keeps the original source and uniform',async()=>{
  const pkg=await exported()
  const mat=pkg.createGame().tree.current_scene.get_node('Left/A').material
  const legacy=surface(false),modern=surface(true)
  assert.throws(()=>legacy.draw(mat.effect(0)),/count\.gdshader.*fragment.*loop requires WebGL 2/)
  assert.equal(legacy.gl.creates,0)
  modern.draw(mat.effect(0))
  assert.ok(modern.sources[1].includes(loop))
  mat.set_shader_parameter('steps',7)
  modern.draw(mat.effect(0))
  assert.deepEqual(modern.steps,[200,7])
  assert.throws(()=>legacy.draw(mat.effect(0)),/WebGL 2/)
})

test('WebGL 1 preserves static 200-step loops and rejects dynamic ranges in every stage',()=>{
  const program={common:'',vertex:'',fragment:'',uniforms:[]}
  const effect={path:shader,values:new Map(),time:0,program}
  const legacy=surface(false)
  for(const [stage,text] of [
    ['common','float f(int n){ for(int i=n; i>0; --i) {} return 1.0; }'],
    ['common','float f(int n){for(int i=0;i<n;i++){} return 1.;} int g(){const int n=3;return n;}'],
    ['vertex','for(int i=0;i<200;i+=stride) VERTEX.x+=1.0;'],
    ['fragment','for(int i=0;i<=steps;++i) COLOR+=vec4(1.0);'],
    ['fragment','while (steps>0) { break; }']
  ])assert.throws(()=>legacy.draw({...effect,program:{...program,[stage]:text}}),new RegExp(stage+'.*WebGL 2'))
  assert.equal(legacy.gl.creates,0)
  const fixed=loop.replace('steps','200')
  legacy.draw({...effect,program:{...program,fragment:'float sum=0.0f; '+fixed+' COLOR=vec4(sum);'}})
  assert.ok(legacy.sources[1].includes('float sum=0.0; '+fixed))
  const named='for (int i=COUNT; i>0; i-=2) { sum+=0.01; }'
  legacy.draw({...effect,program:{...program,common:'const int COUNT = 400;',fragment:'float sum=0.0; '+named}})
  assert.ok(legacy.sources[3].includes(named))
})
