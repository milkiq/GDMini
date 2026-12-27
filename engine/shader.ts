import type {CanvasEffect,CanvasProgram,UniformSpec,UniformValue} from './ports.js'
import {Color,Vector2,Vector4} from './value.js'
import {Resource} from './resource.js'
import {Material} from './material.js'

type Parameters=ReadonlyArray<readonly [string,UniformValue]>
export class Shader extends Resource {
  readonly defaults:ReadonlyMap<string,UniformValue>
  constructor(path='',readonly program:CanvasProgram={vertex:'',fragment:'',common:'',additive:false,uniforms:[]},values:Parameters=[]){
    super(path)
    this.defaults=new Map(values)
  }
}

function valid(t:UniformSpec['type'],v:UniformValue){
  switch(t){
    case 'color':return v instanceof Color
    case 'vec2':return v instanceof Vector2
    case 'vec4':return v instanceof Vector4
    case 'bool':return typeof v==='boolean'
    case 'float':return typeof v==='number'&&Number.isFinite(v)
    case 'int':return typeof v==='number'&&(v|0)===v
    case 'sampler2D':return !!v&&typeof v==='object'&&'asset' in v
  }
}

export class ShaderMaterial extends Material {
  readonly #values=new Map<string,UniformValue>()
  #shader:Shader|null=null
  constructor(path='',shader:Shader|null=null,parameters:Parameters=[]){
    super(path)
    this.shader=shader
    for(const [name,value] of parameters)this.set_shader_parameter(name,value)
  }
  get shader(){return this.#shader}
  set shader(shader:Shader|null){
    if(shader===this.#shader)return
    if(shader!==null&&!(shader instanceof Shader))throw TypeError('Expected a linked Shader')
    this.#shader=shader
    this.#values.clear()
    if(shader)for(const [key,value] of shader.defaults)this.#values.set(key,value)
  }
  set_shader(shader:Shader|null){this.shader=shader}
  get blend_mode(){return this.shader?.program.additive?1:0}
  get light_mode(){return this.shader?.program.lightMode??0}
  get_shader(){return this.shader}
  get_shader_parameter(name:string){return this.#values.get(name)??null}
  set_shader_parameter(name:string,v:UniformValue){
    if(!this.shader)throw TypeError('Cannot set a parameter before assigning a shader')
    const slot=this.shader.program.uniforms.find(s=>s.name===name&&!s.screen)
    if(!slot||v!==null&&!valid(slot.type,v))throw TypeError('Invalid shader parameter '+name+' on '+this.shader.resource_path)
    this.#values.set(name,v??this.shader.defaults.get(name)??null)
  }
  effect(time:number):CanvasEffect|undefined{
    if(!this.shader)return undefined
    return {program:this.shader.program,path:this.shader.resource_path,values:this.#values,time}
  }
  _getAnimationParameter(path:string){
    if(!path.startsWith('shader_parameter/'))throw Error('Invalid shader parameter '+path)
    return this.get_shader_parameter(path.slice(17))
  }
  _setAnimationParameter(path:string,value:UniformValue){
    if(!path.startsWith('shader_parameter/'))throw Error('Invalid shader parameter '+path)
    this.set_shader_parameter(path.slice(17),value)
  }
  duplicate(_subresources=false):ShaderMaterial{
    return new ShaderMaterial('',this.shader,Array.from(this.#values.entries()))
  }
}
