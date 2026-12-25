// Map W3C standard sticks, triggers, shoulders and D-pad onto JoyAxis/JoyButton.
// Unmapped controllers must be handled by an explicit host adapter.
export function pollGamepads(input){
  let active=new Set()
  return snapshots=>{
    const current=new Set()
    for(const pad of snapshots){
      if(!pad||!pad.connected||pad.mapping!=='standard')continue
      const id=pad.index
      current.add(id)
      for(let i=0;i<Math.min(4,pad.axes.length);i++)input.joyMotion(id,i,pad.axes[i])
      for(let i=0;i<pad.buttons.length;i++){
        const b=pad.buttons[i]
        if(i===6||i===7)input.joyMotion(id,i-2,b.value)
        else{
          // W3C buttons 8..16 are Back/Start/sticks/D-pad/Home.
          const n=i<4?i:i<6?i+5:[4,6,7,8,11,12,13,14,5][i-8]
          if(n!==undefined)input.joyButton(id,n,b.pressed)
        }
      }
    }
    for(const previous of active)if(!current.has(previous))input.joyDisconnect(previous)
    active=current
  }
}
