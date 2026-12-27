import {InputEventJoypadMotion,InputEventJoypadButton} from '../dist/ports.js'

// Map W3C standard sticks, triggers, shoulders and D-pad onto JoyAxis/JoyButton.
// Unmapped controllers must be handled by an explicit host adapter.
export function pollGamepads(input){
  let active=new Set()
  function update(device,index,value,axis){
    if((typeof GDMINI_EVENT_ACTIONS==='undefined'||GDMINI_EVENT_ACTIONS)&&input.inject){
      if(axis?input.get_joy_axis(device,index)===Math.fround(value):input.is_joy_button_pressed(device,index)===value)return
      const event=axis?new InputEventJoypadMotion(index,value):new InputEventJoypadButton(index,value)
      event.device=device
      input.inject(event)
    }else if(axis)input.joyMotion(device,index,value)
    else input.joyButton(device,index,value)
  }
  return snapshots=>{
    const current=new Set()
    for(const pad of snapshots){
      if(!pad||!pad.connected||pad.mapping!=='standard')continue
      const id=pad.index
      current.add(id)
      input.joyConnect?.(id,pad.id??'')
      for(let i=0;i<Math.min(4,pad.axes.length);i++)update(id,i,pad.axes[i],true)
      for(let i=0;i<pad.buttons.length;i++){
        const b=pad.buttons[i]
        if(i===6||i===7)update(id,i-2,b.value,true)
        else{
          // W3C buttons 8..16 are Back/Start/sticks/D-pad/Home.
          const n=i<4?i:i<6?i+5:[4,6,7,8,11,12,13,14,5][i-8]
          if(n!==undefined)update(id,n,b.pressed,false)
        }
      }
    }
    for(const previous of active)if(!current.has(previous))input.joyDisconnect(previous)
    active=current
  }
}
