import {Control,Signal,entered,fitChildRect,guiFocusLost,guiKey,invalidateMinSize} from './control.js'
import {Container,sortContainerChildren,VBoxContainer} from './ui.js'
import {LineEdit} from './ui-line-edit.js'
import {ColorField,ColorSlider,PickerColor,outline,solid,swatch} from './ui-color-field.js'
import {Color,Vector2,markPacked} from './value.js'
import {color_from_string} from './color-static.js'
import {colorToHTML} from './color-math.js'
import {fontLineHeight,hostFont,paintRun,shape,type TextStyle} from './font.js'
import type {Affine,DrawCommand,InputEventKey,PointerEvent2D} from './ports.js'

type PickerStyle=TextStyle&{
  sv_width?:number;sv_height?:number;h_width?:number;label_width?:number
  margin?:number;separation?:number;center_slider_grabbers?:number
}
type Option='edit_alpha'|'edit_intensity'|'sampler_visible'|'color_modes_visible'|'sliders_visible'|'hex_visible'|'presets_visible'
const modeNames=['RGB','HSV','Linear','OKHSL']
const channels=['RGBIA','HSVIA','RGBIA','HSLIA']
const white=/* @__PURE__ */new Color(1,1,1),dim=/* @__PURE__ */new Color(.5,.5,.5)
const normal=/* @__PURE__ */new Color(.115,.115,.13,.9),selected=/* @__PURE__ */new Color(.25,.37,.54)
const palettes=/* @__PURE__ */new WeakMap<object,Color[]>()
const columns=9
const amount=(v:number)=>String(Math.round(v*1000)/1000)
function erase(list:Color[],value:Color){
  const index=list.findIndex(c=>c.equals(value))
  if(index>=0)list.splice(index,1)
  return index>=0
}
function append(list:Color[],value:Color){erase(list,value);list.push(value)}
function onEdited(edit:LineEdit,commit:()=>void){
  // Focusing and leaving the editor must not quantize an untouched color
  // to the rounded RGB or HTML representation displayed in the field.
  let dirty=false
  edit.text_changed.connect(()=>{dirty=true})
  const submit=()=>{if(dirty){dirty=false;commit()}}
  edit.text_submitted.connect(submit)
  edit.focus_exited.connect(submit)
}
function standard(c:Color){return Math.min(c.r,c.g,c.b)>=0&&Math.max(c.r,c.g,c.b)<=1}
function parseColor(input:string,prior:Color,alpha:boolean){
  let text=input.trim().replace(/^#/,'')
  // Accept the same short hex forms and the picker-generated HDR literal.
  if(/^[\da-f]+$/i.test(text)){
    if(text.length<=2)text=text.repeat(6/text.length)
    if(text.length===5||text.length===7)text=text.slice(0,-1)
  }
  const literal=/^Color\(([^()]+)\)$/.exec(text)
  const rgba=literal?.[1].split(',').map(Number)
  const c=rgba&&(rgba.length===3||rgba.length===4)&&rgba.every(n=>Number.isFinite(Math.fround(n)))?
    new Color(rgba[0],rgba[1],rgba[2],rgba[3]):color_from_string(text,prior)
  return alpha?c:new Color(c.r,c.g,c.b,prior.a)
}

export const pickerOriginal=/* @__PURE__ */Symbol('pickerOriginal')
export const pickerFocus=/* @__PURE__ */Symbol('pickerFocus')
export class ColorPicker extends VBoxContainer {
  readonly color_changed=new Signal<[Color]>(this)
  readonly preset_added=new Signal<[Color]>(this)
  readonly preset_removed=new Signal<[Color]>(this)
  readonly #body:PickerBody
  #selectedRecent?:Color
  readonly #options:Record<Option,boolean>={edit_alpha:true,edit_intensity:true,sampler_visible:true,
    color_modes_visible:true,sliders_visible:true,hex_visible:true,presets_visible:true}
  can_add_swatches=true
  declare [pickerOriginal]?:Color
  constructor(style:PickerStyle={font:hostFont}){
    super()
    this.#body=new PickerBody(this)
    this.add_child(this.#body,false,1)
    this.gdmini_ui=style
    this.#body.sync()
  }
  override get gdmini_ui():PickerStyle{return super.gdmini_ui}
  [pickerFocus](){this.#body.focusEditor()}
  override set gdmini_ui(v:PickerStyle){
    super.gdmini_ui=v
    this.#body.setStyle(v)
  }
  override [entered](){
    super[entered]()
    // Godot seeds a newly mounted empty picker from the swatch cache.
    // Keep that cache scoped to a game. Existing palettes stay independent.
    const tree=this.get_tree(),cache=palettes.get(tree)??[]
    if(!this.#body.presets.length)this.#body.presets.push(...cache)
    else for(const c of this.#body.presets)append(cache,c)
    palettes.set(tree,cache)
    this.#body.layoutChanged()
  }
  get color(){return this.#body.model.color}
  set color(c:Color){this.set_pick_color(c)}
  get_pick_color(){return this.color}
  set_pick_color(c:Color){
    this.#body.model.set(c)
    this.#body.sync()
  }
  get color_mode(){return this.#body.model.mode}
  set color_mode(v:number){this.set_color_mode(v)}
  set_color_mode(v:number){
    if(!Number.isInteger(v)||v<0||v>3||v===this.color_mode)return
    this.#body.model.mode=v
    this.#body.sync()
    this.#body.layoutChanged()
  }
  get_color_mode(){return this.color_mode}
  get picker_shape(){return this.#body.model.shape}
  set picker_shape(v:number){this.set_picker_shape(v)}
  set_picker_shape(v:number){
    if(!Number.isInteger(v)||v<0||v>6||v===this.picker_shape)return
    this.#body.model.shape=v
    this.#body.model.refresh()
    this.#body.layoutChanged()
  }
  get_picker_shape(){return this.picker_shape}
  get deferred_mode(){return this.#body.model.deferred}
  set deferred_mode(v:boolean){this.#body.model.deferred=v}
  set_deferred_mode(v:boolean){this.deferred_mode=v}
  is_deferred_mode(){return this.deferred_mode}
  #show(name:Option,v:boolean){
    if(v===this.#options[name])return
    this.#options[name]=v
    if(name==='edit_intensity'){
      const state=this.#body.model
      if(v)state.set(this.color)
      else{state.base=this.color;state.intensity=0;state.refresh()}
    }
    this.#body.layoutChanged()
    this.#body.sync()
  }
  get edit_alpha(){return this.#options.edit_alpha}
  set edit_alpha(v:boolean){this.#show('edit_alpha',v)}
  set_edit_alpha(v:boolean){this.edit_alpha=v}
  is_editing_alpha(){return this.edit_alpha}
  get edit_intensity(){return this.#options.edit_intensity}
  set edit_intensity(v:boolean){this.#show('edit_intensity',v)}
  set_edit_intensity(v:boolean){this.edit_intensity=v}
  is_editing_intensity(){return this.edit_intensity}
  set_can_add_swatches(v:boolean){this.can_add_swatches=v}
  are_swatches_enabled(){return this.can_add_swatches}
  get sampler_visible(){return this.#options.sampler_visible}
  set sampler_visible(v:boolean){this.#show('sampler_visible',v)}
  set_sampler_visible(v:boolean){this.sampler_visible=v}
  is_sampler_visible(){return this.sampler_visible}
  get color_modes_visible(){return this.#options.color_modes_visible}
  set color_modes_visible(v:boolean){this.#show('color_modes_visible',v)}
  set_modes_visible(v:boolean){this.color_modes_visible=v}
  are_modes_visible(){return this.color_modes_visible}
  get sliders_visible(){return this.#options.sliders_visible}
  set sliders_visible(v:boolean){this.#show('sliders_visible',v)}
  set_sliders_visible(v:boolean){this.sliders_visible=v}
  are_sliders_visible(){return this.sliders_visible}
  get hex_visible(){return this.#options.hex_visible}
  set hex_visible(v:boolean){this.#show('hex_visible',v)}
  set_hex_visible(v:boolean){this.hex_visible=v}
  is_hex_visible(){return this.hex_visible}
  get presets_visible(){return this.#options.presets_visible}
  set presets_visible(v:boolean){this.#show('presets_visible',v)}
  set_presets_visible(v:boolean){this.presets_visible=v}
  are_presets_visible(){return this.presets_visible}
  add_preset(c:Color){
    append(this.#body.presets,c)
    if(this.is_inside_tree())append(palettes.get(this.get_tree())!,c)
    this.#body.layoutChanged()
  }
  erase_preset(c:Color){
    if(!erase(this.#body.presets,c))return
    if(this.is_inside_tree())erase(palettes.get(this.get_tree())!,c)
    this.#body.paletteEdited=this.#body.presets.length>0
    this.#body.layoutChanged()
  }
  get_presets(){return markPacked(this.#body.presets.slice(),37)}
  add_recent_preset(c:Color){
    const list=this.#body.recent
    if(this.#selectedRecent?.equals(c))return
    this.#selectedRecent=c
    // Adding an existing, unselected recent color toggles its button.
    // Godot then selects it, moves it to the newest slot, and emits once.
    if(erase(list,c)){
      list.push(c)
      if(!this.color.equals(c))this.set_pick_color(c)
      this.color_changed.emit(c)
      return
    }
    if(list.length>=columns)list.shift()
    list.push(c)
    this.#body.layoutChanged()
  }
  erase_recent_preset(c:Color){
    if(this.#selectedRecent?.equals(c))this.#selectedRecent=undefined
    if(erase(this.#body.recent,c))this.#body.layoutChanged()
  }
  get_recent_presets(){return markPacked(this.#body.recent.slice(),37)}
}

type Spot={kind:'sample'|'shape'|'mode'|'swatches'|'recent'|'preset'|'history'|'hex'|'step'
  x:number;y:number;w:number;h:number;index:number}
function contains(item:Spot,p:Vector2){
  return p.x>=item.x&&p.x<item.x+item.w&&p.y>=item.y&&p.y<item.y+item.h
}

// A single internal front child participates in the ordinary VBox sorter.
// Project children, clip_contents, focus, and hit-testing retain their normal
// Control semantics while the field and editors use local coordinates.
class PickerBody extends Container {
  readonly model=new PickerColor()
  readonly presets:Color[]=[]
  readonly recent:Color[]=[]
  paletteEdited=false
  readonly #field:ColorField
  readonly #bar:ColorField
  readonly #hex=new LineEdit()
  readonly #sliders:ColorSlider[]=[]
  readonly #inputs:LineEdit[]=[]
  #swatches=false
  #caption=false
  #history=false
  #syncing=false
  #down?:{pointer:number;spot:Spot}
  #focus?:Spot
  constructor(readonly picker:ColorPicker){
    super()
    this.clip_contents=true
    this.focus_mode=1
    this[guiKey]=e=>this.#key(e)
    this[guiFocusLost]=()=>{this.#down=undefined;this.#focus=undefined}
    const change=()=>{
      this.sync()
      if(!picker.deferred_mode)picker.color_changed.emit(picker.color)
    }
    const release=()=>{
      picker.color_changed.emit(picker.color)
      picker.add_recent_preset(picker.color)
    }
    this.#field=new ColorField(this.model,false,change,release)
    this.#bar=new ColorField(this.model,true,change,release)
    this.add_child(this.#field)
    this.add_child(this.#bar)
    for(let i=0;i<5;i++){
      const slider=new ColorSlider(this.model,i),edit=new LineEdit()
      this.#sliders.push(slider)
      this.#inputs.push(edit)
      this.add_child(slider)
      this.add_child(edit)
      edit.alignment=2
      edit.select_all_on_focus=true
      edit.max_length=16
      let dragging=false,typing=false
      slider.drag_started.connect(()=>{dragging=true})
      slider.focus_exited.connect(()=>{dragging=false})
      slider.drag_ended.connect(()=>{
        dragging=false
        picker.add_recent_preset(picker.color)
        if(picker.deferred_mode)picker.color_changed.emit(picker.color)
      })
      slider.value_changed.connect(()=>{
        if(this.#syncing)return
        this.model.channels(this.#sliders.map(s=>s.value))
        this.#format()
        if(typing)picker.add_recent_preset(picker.color)
        if(!picker.deferred_mode||!dragging)picker.color_changed.emit(picker.color)
      })
      onEdited(edit,()=>{
        const v=Number(edit.text.trim())
        if(edit.text.trim()&&Number.isFinite(v)){
          typing=true
          try{slider.value=v}finally{typing=false}
        }
        this.#format()
      })
    }
    this.#hex.select_all_on_focus=true
    this.#hex.max_length=128
    this.add_child(this.#hex)
    onEdited(this.#hex,()=>{
      const c=parseColor(this.#hex.text,picker.color,picker.edit_alpha)
      if(!c.equals(picker.color)){
        picker.set_pick_color(c)
        picker.add_recent_preset(c)
        picker.color_changed.emit(c)
      }else this.#format()
    })
  }
  setStyle(style:PickerStyle){
    const input={font:style.font??hostFont,font_size:style.font_size,minimum_character_width:1}
    this.#hex.gdmini_ui=input
    for(const edit of this.#inputs)edit.gdmini_ui=input
    for(const slider of this.#sliders)slider.gdmini_ui={center_grabber:slider.channel===3?0:style.center_slider_grabbers??1}
    this.layoutChanged()
  }
  focusEditor(){
    if(this.picker.hex_visible)this.#hex.edit()
    else if(this.picker.picker_shape!==4)this.#field.grab_focus()
  }
  sync(){
    const values=this.model.values(),limits=this.model.limits
    this.#syncing=true
    try{
      for(const s of this.#sliders){
        const k=s.channel
        s.min_value=k===3?-10:0
        s.step=k===3||this.model.mode===2?.001:1
        s.max_value=limits[k]
        s.set_value_no_signal(values[k])
      }
    }finally{this.#syncing=false}
    this.#format()
  }
  #format(){
    const c=this.model.color,a=this.picker.edit_alpha&&c.a<1
    const rgba=a?[c.r,c.g,c.b,c.a]:[c.r,c.g,c.b]
    this.#hex.text=standard(c)?colorToHTML(c,a):'Color('+rgba.map(amount).join(', ')+')'
    for(const s of this.#sliders)this.#inputs[s.channel].text=(s.channel===3&&s.value>=0?'+':'')+amount(s.value)
  }
  layoutChanged(){
    this[invalidateMinSize]()
    this.queue_sort()
  }
  #layout(width=0){
    const picker=this.picker,style=picker.gdmini_ui,shapeType=picker.picker_shape
    const margin=Math.max(0,style.margin??4),bar=Math.max(0,style.h_width??30)
    const line=Math.max(24,Math.ceil(fontLineHeight(style.font??hostFont,style.font_size))+8)
    const label=Math.max(style.label_width??10,picker.color_mode%2?13:12)
    const fieldWidth=Math.max(0,style.sv_width??256),fieldHeight=shapeType===4?0:Math.max(0,style.sv_height??256)
    const side=shapeType===1||shapeType===4?0:bar+4
    const minWidth=2*margin+Math.max(shapeType===4?0:fieldWidth+side,
      picker.sampler_visible?shapeType===4?32:64:0,picker.color_modes_visible?213:0,
      picker.sliders_visible?label+102:0,picker.hex_visible?175:0,picker.presets_visible?135:0)
    const available=Math.max(minWidth,width)-2*margin
    const fixed=shapeType>=1&&shapeType<=3
    const fieldX=margin+(fixed?Math.floor((available-fieldWidth-side)/2):0)
    const fieldW=fixed?fieldWidth:available-side
    const size=Math.max(1,Math.floor((minWidth-4*(columns-1))/columns))
    const spots:Spot[]=[],rows:number[]=[]
    let y=margin+fieldHeight
    const row=(h=line)=>{y+=h+4;return y-h}
    const spot=(kind:Spot['kind'],x:number,y:number,w:number,h:number,index=0)=>spots.push({kind,x,y,w,h,index})
    if(picker.sampler_visible){
      const top=row(24),extra=shapeType===4?0:32
      spot('sample',margin+32,top,available-32-extra,24)
      if(extra)spot('shape',margin+available-28,top,28,24)
    }
    if(picker.color_modes_visible){
      const top=row(),stride=(available-28)/3
      for(let i=0;i<3;i++)spot('mode',margin+Math.floor(stride*i),top,Math.floor(stride*(i+1))-Math.floor(stride*i)-4,line,i)
      spot('mode',margin+available-28,top,28,line,3)
    }
    if(picker.sliders_visible){
      for(let i=0;i<5;i++){
        if(i===3&&!picker.edit_intensity||i===4&&!picker.edit_alpha)continue
        rows[i]=row()
        spot('step',margin+available-18,rows[i],18,line,i)
      }
    }
    const hex=picker.hex_visible?row():-1
    if(hex>=0)spot('hex',margin,hex,74,line)
    let caption=-1
    if(picker.presets_visible){
      spot('swatches',margin,row(),available,line)
      if(this.#swatches){
        if(this.#caption&&this.paletteEdited)caption=row(line-8)
        const top=row(Math.ceil((this.presets.length+1)/columns)*(size+4)-4)
        for(let i=0;i<=this.presets.length;i++)
          spot('preset',margin+i%columns*(size+4),top+Math.floor(i/columns)*(size+4),size,size,i-1)
      }
      spot('recent',margin,row(),available,line)
      if(this.#history){
        const top=row(this.recent.length?size:0)
        for(let i=0;i<this.recent.length;i++)spot('history',margin+i*(size+4),top,size,size,this.recent.length-i-1)
      }
    }
    return {spots,rows,caption,hex,line,label,available,minWidth,height:y+margin,margin,fieldX,fieldW,fieldHeight,bar}
  }
  override get_minimum_size(){
    // Before entering the tree, the stock control hasn't resolved its theme.
    if(!this.picker.is_inside_tree())return new Vector2(157,327)
    const {minWidth,height}=this.#layout()
    return new Vector2(minWidth,height)
  }
  [sortContainerChildren](){
    const {rows,hex,line,label,available,margin,fieldX,fieldW,fieldHeight,bar}=this.#layout(this.size.x)
    const place=(item:Control,show:boolean,x:number,y:number,w:number,h:number)=>{
      item.visible=show
      if(show)item[fitChildRect](x,y,w,h)
    }
    place(this.#field,fieldHeight>0,fieldX,margin,fieldW,fieldHeight)
    place(this.#bar,fieldHeight>0&&this.model.shape!==1,fieldX+fieldW+4,margin,bar,fieldHeight)
    for(let i=0;i<5;i++){
      const show=rows[i]!==undefined
      place(this.#sliders[i],show,margin+label+4,rows[i]+Math.floor((line-16)/2),available-label-95,16)
      place(this.#inputs[i],show,margin+available-87,rows[i],69,line)
    }
    place(this.#hex,hex>=0,margin+74,hex,available-74,line)
  }
  #click(spot:Spot,right=false,down=false){
    const {kind,index}=spot,p=this.picker
    if(kind==='preset'&&index>=0){
      const c=this.presets[index]
      if(!c)return
      if(right){
        if(p.can_add_swatches){p.erase_preset(c);p.preset_removed.emit(c)}
      }else{p.set_pick_color(c);p.add_recent_preset(c);p.color_changed.emit(c)}
    }else if(!right){
      if(kind==='preset'&&p.can_add_swatches){p.add_preset(p.color);p.preset_added.emit(p.color)}
      else if(kind==='history'){
        const c=this.recent[index]
        if(!c)return
        p.add_recent_preset(c)
      }else if(kind==='mode')p.color_mode=index
      else if(kind==='swatches'){
        this.#swatches=!this.#swatches
        this.#caption=this.paletteEdited
        this.layoutChanged()
      }
      else if(kind==='recent'){this.#history=!this.#history;this.layoutChanged()}
      else if(kind==='shape')p.picker_shape=[1,2,3,5,0,6,0][p.picker_shape]
      else if(kind==='sample'&&p[pickerOriginal]){
        p.set_pick_color(p[pickerOriginal]!)
        p.color_changed.emit(p.color)
      }else if(kind==='hex'){this.#hex.edit();this.#hex.select_all()}
      else if(kind==='step'){
        const slider=this.#sliders[index]
        slider.value+=(down?-1:1)*(index===3?1:p.color_mode===2?.01:1)
      }
    }
  }
  override nativeGuiInput(e:PointerEvent2D){
    if(('emulated' in e?e.emulated:e.emulatesMouse)||'relative' in e)return
    const button='button_index' in e?e.button_index:1
    if(button!==1&&button!==2)return
    if(!e.pressed){
      const active=this.#down
      if(active?.pointer!==e.index||button!==1)return
      this.#down=undefined
      if(!e.canceled&&contains(active.spot,e.position))this.#click(active.spot)
      this.accept_event()
      return
    }
    const spot=this.#layout(this.size.x).spots.find(s=>contains(s,e.position))
    if(!spot||this.#down)return
    const {kind,x,w,y,h,index}=spot
    if(kind==='sample'&&(e.position.x>=x+w/2||!this.picker[pickerOriginal]))return
    if(button===2&&kind!=='preset')return
    this.grab_focus(true)
    this.#focus=spot
    if(kind==='sample'||kind==='step'||kind==='preset'&&index>=0)this.#click(spot,button===2,e.position.y>=y+h/2)
    else if(button===1)this.#down={pointer:e.index,spot}
    this.accept_event()
  }
  #key(e:InputEventKey){
    if(!e.pressed||!this.#focus)return
    const {kind,index}=this.#focus
    if(e.keycode===4194309||e.keycode===32){if(!e.echo)this.#click(this.#focus)}
    else if(kind==='preset'&&e.keycode===4194312)this.#click(this.#focus,true)
    else if((kind==='preset'||kind==='history'||kind==='mode')&&e.keycode>=4194319&&e.keycode<=4194322){
      const delta=[-1,-columns,1,columns][e.keycode-4194319]
      const target=index+(kind==='history'?-delta:delta)
      this.#focus=this.#layout(this.size.x).spots.find(s=>s.kind===kind&&s.index===target)??this.#focus
    }else return
    this.accept_event()
  }
  override drawCommands(m:Affine,out:DrawCommand[]){
    const p=this.picker,s=p.gdmini_ui,font=s.font??hostFont
    const {spots,rows,caption,line,label,margin}=this.#layout(this.size.x)
    const text=(str:string,x:number,y:number,w:number,h:number)=>{
      const run=shape(font,str,s.font_size)
      paintRun(out,m,font,run,Math.round(x+(w-run[1])/2),Math.round(y+(h-fontLineHeight(font,s.font_size))/2),
        s.font_color??[.915,.915,.915,1],false,Infinity,s.font_size)
    }
    rows.forEach((top,i)=>text(channels[p.color_mode][i],margin,top,label,line))
    if(caption>=0)text('*',margin,caption,12,line-8)
    for(const item of spots){
      const {kind,x,y,w,h,index}=item,cx=x+Math.floor(w/2),cy=y+Math.floor(h/2)
      if(kind==='sample'){
        const old=p[pickerOriginal]
        const half=old?Math.floor(w/2):0
        if(old)swatch(out,m,x,y,half,h,old)
        swatch(out,m,x+half,y,w-half,h,p.color)
        outline(out,m,x,y,w,h,dim)
      }else if(kind==='shape'){
        solid(out,m,x,y,w,h,normal)
        const round=p.picker_shape>=1&&p.picker_shape<=3
        for(let i=-7;i<=7;i++){
          const d=round?Math.floor(Math.sqrt(49-i*i)):7
          solid(out,m,cx-d,cy+i,2*d+1,1,new Color((7+i)/14,.65,(7-i)/14))
        }
      }else if(kind==='mode'){
        solid(out,m,x,y,w,h,p.color_mode===index?selected:normal)
        text(index===3?'OK':modeNames[index],x,y,w,h)
      }else if(kind==='hex'){
        text(standard(p.color)?'Hex':'Expr',x,y,38,h)
        if(standard(p.color))text('#',x+42,y,28,h)
      }else if(kind==='step'){
        solid(out,m,x,y,w,h,normal)
        for(let j=0;j<4;j++){
          solid(out,m,cx-j,cy-9+j,j*2+1,1,white)
          solid(out,m,cx-j,cy+8-j,j*2+1,1,white)
        }
      }else if(kind==='swatches'||kind==='recent'){
        const open=kind==='swatches'?this.#swatches:this.#history
        for(let j=0;j<5;j++)solid(out,m,x+8+(open?j:0),cy+(open?j-2:j-4),open?9-2*j:5-j,open?1:9-2*j,white)
        const caption=kind==='swatches'?'Swatches':'Recent Colors'
        text(caption,x+24,y,shape(font,caption,s.font_size)[1],h)
      }else if(index===-1){
        solid(out,m,x,y,w,h,normal)
        const color=p.can_add_swatches?white:dim
        solid(out,m,cx-6,cy-1,13,3,color);solid(out,m,cx-1,cy-6,3,13,color)
      }else{
        const c=kind==='preset'?this.presets[index]:this.recent[index]
        swatch(out,m,x,y,w,h,c)
        if(c.equals(p.color))outline(out,m,x-1,y-1,w+2,h+2,white)
      }
      if(this.#focus?.kind===kind&&this.#focus.index===index&&this.has_focus(true))outline(out,m,x,y,w,h,white)
    }
  }
}
