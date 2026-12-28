import {markPacked} from './value.js'
import {keyString,findKey,unicodeKey} from './input-text.js'

declare const GDMINI_INPUT_TEXT:boolean
export interface MidiInputPort {
  open():void
  close():void
  names():readonly string[]
}

// The host exposes device names and events only after an explicit open.
export class OS {
  readonly #features:Set<string>
  readonly #locale:string
  constructor(features:readonly string[]=[],locale='en',private readonly args:readonly string[]=[],
              private readonly midi?:MidiInputPort){
    this.#features=new Set([...features,'template','template_release','release','single'])
    this.#locale=(locale||'en').replace(/-/g,'_').split('.')[0]
  }
  has_feature(tag:string){return this.#features.has(tag)}
  open_midi_inputs(){this.midi?.open()}
  close_midi_inputs(){this.midi?.close()}
  get_connected_midi_inputs(){return markPacked([...(this.midi?.names()??[])],34)}
  get_name(){return this.has_feature('web')?'Web':this.has_feature('ios')?'iOS':this.has_feature('android')?'Android':'MiniGame'}
  is_debug_build(){return false}
  get_locale(){return this.#locale}
  get_locale_language(){return this.#locale.split('_')[0]}
  get_preferred_locales(){return markPacked([this.#locale],34)}
  get_cmdline_user_args(){return markPacked([...this.args],34)}
  get_keycode_string(code:number){
    return typeof GDMINI_INPUT_TEXT==='undefined'||GDMINI_INPUT_TEXT?
      keyString(code,this.has_feature('web_macos')||this.has_feature('web_ios')||this.has_feature('ios')):''
  }
  find_keycode_from_string(text:string){return typeof GDMINI_INPUT_TEXT==='undefined'||GDMINI_INPUT_TEXT?findKey(text):0}
  is_keycode_unicode(code:number){return (typeof GDMINI_INPUT_TEXT==='undefined'||GDMINI_INPUT_TEXT)&&unicodeKey(code)}
}
