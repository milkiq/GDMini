import {InputEvent,InputEventShortcut} from './ports.js'
import {Resource} from './resource.js'

// Godot stores the assigned Array by reference. A Shortcut event is a direct
// resource reference, never a recursive description of another shortcut.
export class Shortcut extends Resource {
  #events:unknown[]=[]
  constructor(path='',events:unknown[]=[],name=''){
    super(path)
    this.#events=events
    if(name)this.resource_name=name
  }
  get events(){return this.#events}
  set events(value:unknown[]){
    if(!Array.isArray(value)||value.some(event=>event instanceof InputEventShortcut))return
    this.#events=value
    this.emit_changed()
  }
  set_events(value:unknown[]){this.events=value}
  get_events(){return this.events}
  has_valid_event(){return this.events.some(event=>event instanceof InputEvent)}
  matches_event(event:InputEvent){
    if(event instanceof InputEventShortcut&&event.shortcut===this)return true
    return this.events.some(binding=>binding instanceof InputEvent&&binding.is_match(event))
  }
  get_as_text(){
    for(const event of this.events)if(event instanceof InputEvent)return event.as_text()
    return 'None'
  }
}
