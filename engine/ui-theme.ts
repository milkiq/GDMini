import {Color} from './value.js'

type RGBA=readonly [number,number,number,number]
type ThemeValue=number|RGBA
type ThemeLookup={values:Map<string,ThemeValue>;size:number;scale:number}
type Field='color'|'size'|'constant'
type Style=Record<string,unknown>&{
  font?:{size:number}
  themeType?:string
  themeKeys?:readonly string[]
  themeBase?:Readonly<Record<string,ThemeValue>>
}
export type ThemeHost={gdmini_ui?:Style;is_inside_tree():boolean}
const white:RGBA=[1,1,1,1],ink:RGBA=[0,0,0,1],base:RGBA=[.875,.875,.875,1]
const hover:RGBA=[.95,.95,.95,1],disabled:RGBA=[.875,.875,.875,.5]
const outlined={font_outline_color:ink,outline_size:0}
const shadowed={...outlined,font_shadow_color:[0,0,0,0] as RGBA,shadow_offset_x:1,shadow_offset_y:1,shadow_outline_size:1}
const button={...outlined,font_color:base,font_disabled_color:disabled,font_pressed_color:white,font_hover_color:hover,
  font_focus_color:base,font_hover_pressed_color:white,
  h_separation:4,icon_max_width:0}
const tabs={...outlined,font_selected_color:hover,font_hovered_color:hover,font_disabled_color:disabled,
  font_unselected_color:[.7,.7,.7,1] as RGBA,icon_max_width:0}
const gap={separation:4},gaps={h_separation:4,v_separation:4}
const slider={center_grabber:0,grabber_offset:0,tick_offset:0}
declare const GDMINI_UI_LINK_BUTTON:boolean
declare const GDMINI_UI_SPIN_BOX:boolean
declare const GDMINI_UI_FOLDABLE:boolean
declare const GDMINI_UI_SPLIT:boolean
declare const GDMINI_UI_SPLIT_TOUCH:boolean
declare const GDMINI_UI_THEME:boolean
const split={separation:12,minimum_grab_thickness:6,autohide:1,
  ...(typeof GDMINI_UI_SPLIT_TOUCH==='undefined'||GDMINI_UI_SPLIT_TOUCH||
      typeof GDMINI_UI_THEME==='undefined'||GDMINI_UI_THEME?{
    touch_dragger_color:[1,1,1,.3] as RGBA,touch_dragger_hover_color:[1,1,1,.6] as RGBA,touch_dragger_pressed_color:white
  }:{})}
// Values for the supported slots of the pinned 4.8 built-in theme. Unknown
// slots can still be stored locally, but never become arbitrary style fields.
const defaults:Record<string,Record<string,ThemeValue>>={
  Label:{...shadowed,font_color:white,line_spacing:3},
  RichTextLabel:{...shadowed,default_color:white,line_separation:0,paragraph_separation:0,
    text_highlight_h_padding:3,text_highlight_v_padding:3,underline_alpha:50,strikethrough_alpha:50},
  Button:button,OptionButton:button,MenuButton:button,
  ...(typeof GDMINI_UI_SPLIT==='undefined'||GDMINI_UI_SPLIT?{
    SplitContainer:split,HSplitContainer:split,VSplitContainer:split
  }:{}),
  ...(typeof GDMINI_UI_FOLDABLE==='undefined'||GDMINI_UI_FOLDABLE?{
    FoldableContainer:{font_color:base,hover_font_color:hover,collapsed_font_color:white,
      font_outline_color:white,outline_size:0,h_separation:2}
  }:{}),
  ...(typeof GDMINI_UI_LINK_BUTTON==='undefined'||GDMINI_UI_LINK_BUTTON?{
    LinkButton:{...outlined,font_color:base,font_focus_color:hover,font_hover_color:hover,
      font_pressed_color:white,underline_spacing:2}
  }:{}),
  ...(typeof GDMINI_UI_SPIN_BOX==='undefined'||GDMINI_UI_SPIN_BOX?{
    SpinBox:{buttons_width:16,field_and_buttons_separation:2,buttons_vertical_separation:0,
      set_min_buttons_width_from_icons:1,up_icon_modulate:base,down_icon_modulate:base,
      up_hover_icon_modulate:hover,down_hover_icon_modulate:hover,up_pressed_icon_modulate:hover,
      down_pressed_icon_modulate:hover,up_disabled_icon_modulate:disabled,down_disabled_icon_modulate:disabled}
  }:{}),
  ColorPickerButton:{...button,font_color:white,font_hover_color:white,font_focus_color:white,
    font_pressed_color:[.8,.8,.8,1],font_disabled_color:[.9,.9,.9,.3]},
  ColorPicker:{...gap,margin:4,sv_width:256,sv_height:256,h_width:30,label_width:10,center_slider_grabbers:1},
  Tree:{...gaps,font_color:[.65,.65,.65,1],font_hovered_color:hover,font_selected_color:white,
    font_hovered_selected_color:white,font_disabled_color:disabled,title_button_color:base,
    guide_color:[.7,.7,.7,.25],item_margin:16,icon_h_separation:4,check_h_separation:4,button_margin:4},
  CheckBox:{...button,check_v_offset:0,checkbox_checked_color:white,checkbox_unchecked_color:white},
  CheckButton:{...button,check_v_offset:0,button_checked_color:white,button_unchecked_color:white},
  TabBar:{...tabs,h_separation:4},TabContainer:{...tabs,side_margin:8},
  ItemList:{...outlined,...gaps,font_color:[.65,.65,.65,1],font_hovered_color:hover,font_selected_color:white,
    font_hovered_selected_color:white,font_disabled_color:disabled,font_disabled_hovered_color:disabled,
    guide_color:[.7,.7,.7,.25],icon_margin:4,line_separation:2,scrollbar_h_separation:4},
  ProgressBar:{...outlined,font_color:hover},
  LineEdit:{...outlined,font_color:base,font_uneditable_color:disabled,font_selected_color:white,
    font_placeholder_color:[.875,.875,.875,.6],caret_color:hover,caret_width:1,minimum_character_width:4,
    selection_color:[.5,.5,.5,1],clear_button_color:base,clear_button_color_pressed:white},
  TextEdit:{...outlined,font_color:base,font_readonly_color:disabled,font_selected_color:[0,0,0,0],
    font_placeholder_color:[.875,.875,.875,.6],caret_color:base,caret_width:1,line_spacing:4,
    selection_color:[.5,.5,.5,1],current_line_color:[.25,.25,.26,.8]},
  HSlider:slider,VSlider:slider,HBoxContainer:gap,VBoxContainer:gap,HSeparator:gap,VSeparator:gap,
  GridContainer:gaps,HFlowContainer:gaps,VFlowContainer:gaps,FlowContainer:gaps,
  MarginContainer:{margin_left:0,margin_top:0,margin_right:0,margin_bottom:0}
}
const aliases:Record<string,string>={normal_font_size:'font_size',default_color:'font_color',
  line_separation:'line_spacing',paragraph_separation:'paragraph_spacing'}
function own(obj:object|undefined,key:string){
  return obj!==undefined&&Object.prototype.hasOwnProperty.call(obj,key)
}
function fieldName(name:string,kind:string){
  if(typeof name!=='string'||!name)throw RangeError('Expected a theme item name')
  return kind==='RichTextLabel'&&own(aliases,name)?aliases[name]:name
}
function sizeKey(name:string){
  return /^(?:(?:normal|mono|bold|bold_italics|italics)_)?font_size$/.test(name)
}
function builtin(kind:string,field:Field,name:string){
  if(field==='size')return 16
  const values=own(defaults,kind)?defaults[kind]:undefined
  const value=own(values,name)?values![name]:undefined
  return field==='color'?Array.isArray(value)?value:undefined:typeof value==='number'?value:undefined
}
function typed(value:unknown,field:Field):ThemeValue|undefined{
  return field==='color'?(Array.isArray(value)&&value.length===4?value as unknown as RGBA:undefined):
    typeof value==='number'?value:undefined
}
function supported(field:Field,name:string){
  if(field==='size')return sizeKey(name)
  if(field==='color'&&/^icon_(normal|disabled|focus|hover|hover_pressed|pressed)_color$/.test(name))return true
  if(field==='constant'&&['paragraph_spacing','tab_separation','scrollbar_h_separation','scrollbar_v_separation'].includes(name))return true
  return Object.values(defaults).some(values=>own(values,name)&&typed(values[name],field)!==undefined)
}

/** Runtime writes have per-control identity. Inherited and authored values
 * must be distinguished when an override is subsequently removed. */
export class ThemeSlots {
  readonly #local=new Map<string,ThemeValue>()
  readonly #removed=new Set<string>()
  #bulk=false
  #pending=false
  #inherited?:ThemeLookup
  #lookup?:(kind:string)=>ThemeLookup
  constructor(private readonly control:ThemeHost,private readonly changed:()=>void){}
  get #style(){return this.control.gdmini_ui??{}}
  get #type(){return this.#style.themeType??this.control.constructor.name}
  inherit(data:ThemeLookup,lookup:(kind:string)=>ThemeLookup){
    const style=this.#style
    const type=this.#type
    const sizeName=type==='RichTextLabel'?'normal_font_size':'font_size'
    if(data.size>0&&!data.values.has('size:'+sizeName))data.values.set('size:'+sizeName,data.size)
    const keys=new Set([...(this.#inherited?.values.keys()??[]),...data.values.keys()])
    const next={...style}
    let changed=false
    if(!style.themeKeys){
      // Direct JS constructors can receive authored values without an
      // exporter-produced list. Remember them before overlaying a theme.
      const local:string[]=[]
      for(const key of Object.keys(style)){
        for(const field of ['color','constant','size'] as const)
          if(supported(field,key)&&typed(style[key],field)!==undefined)local.push(field+':'+key)
      }
      next.themeKeys=local
      changed=true
    }
    for(const id of keys){
      const split=id.indexOf(':'),field=id.slice(0,split) as Field,name=id.slice(split+1)
      if(!name||!supported(field,name)||this.hasOverride(field,name))continue
      const key=fieldName(name,type),value=data.values.get(id)??style.themeBase?.[key]
      if(value===next[key])continue
      if(value===undefined)Reflect.deleteProperty(next,key)
      else next[key]=value
      changed=true
    }
    this.#inherited=data
    this.#lookup=lookup
    if(changed)this.control.gdmini_ui=next
  }
  begin(){this.#bulk=true}
  end(){
    this.#bulk=false
    if(this.#pending){this.#pending=false;this.notify()}
  }
  notify(){
    if(this.#bulk)this.#pending=true
    else if(this.control.is_inside_tree())this.changed()
  }
  hasOverride(field:Field,name:string){
    const key=fieldName(name,this.#type),id=field+':'+name
    if(this.#local.has(id))return true
    if(this.#removed.has(id))return false
    const style=this.#style
    if(style.themeKeys)return style.themeKeys.includes(id)
    if(this.#inherited?.values.has(id))return false
    return supported(field,name)&&own(style,key)&&typed(style[key],field)!==undefined
  }
  read(field:Field,name:string,kind=''):ThemeValue|undefined{
    const key=fieldName(name,kind||this.#type),style=this.#style
    if(!kind||kind===this.#type){
      const id=field+':'+name
      const value=this.#local.get(id)??(!this.hasOverride(field,name)?this.#inherited?.values.get(id):undefined)
      if(value!==undefined)return value
      if(supported(field,name)){
        const slot=typed(style[key],field)
        if(slot!==undefined)return slot
        if(field==='size'&&key==='font_size'&&style.font)return style.font.size
        if(field==='size'&&style.richSizes){
          const sizes=style.richSizes as Record<string,number>,role=name.slice(0,-10)
          if(own(sizes,role))return sizes[role]
        }
      }
      if(field==='size'&&this.#inherited?.size&&this.#inherited.size>0)return this.#inherited.size
    }else if(this.#lookup){
      const other=this.#lookup(kind),value=other.values.get(field+':'+name)
      if(value!==undefined)return value
      if(field==='size'&&other.size>0)return other.size
    }
    return builtin(kind||this.#type,field,name)
  }
  color(name:string,kind=''){
    const c=this.read('color',name,kind)
    return new Color(...(c as RGBA??ink))
  }
  write(field:Field,name:string,value?:ThemeValue){
    const key=fieldName(name,this.#type),id=field+':'+name
    const style=this.#style
    if(value===undefined){
      if(!this.hasOverride(field,name))return
      this.#local.delete(id);this.#removed.add(id)
      value=this.#inherited?.values.get(id)??style.themeBase?.[key]??(field==='size'?16:undefined)
    }else{
      this.#local.set(id,value);this.#removed.delete(id)
    }
    if(supported(field,name)){
      // Never mutate a style or font shared with another scene instance.
      const next={...style}
      if(value===undefined)Reflect.deleteProperty(next,key)
      else next[key]=value
      this.control.gdmini_ui=next
    }
    this.notify()
  }
}
