import {InputEventMIDI} from '../dist/ports.js'

// Web MIDI supplies complete messages. Voice messages use the status high
// nibble and a separate channel. System messages keep the full status byte.
export function midiEvent(device,bytes){
  if(!bytes?.length)return
  const [status,a,b]=bytes
  if(status<0x80||status===0xf0||status===0xf7)return
  const message=status<0xf0?status>>4:status
  let length=1
  if([8,9,10,11,14,0xf2].includes(message))length=3
  if([12,13,0xf1,0xf3].includes(message))length=2
  if(bytes.length!==length||a>=128||b>=128)return
  const event=new InputEventMIDI()
  event.device=device
  event.channel=status<0xf0?status&15:0
  event.message=message
  switch(message){
    case 8:case 9:event.pitch=a;event.velocity=b;break
    case 10:event.pitch=a;event.pressure=b;break
    case 11:event.controller_number=a;event.controller_value=b;break
    case 12:event.instrument=a;break
    case 13:event.pressure=a;break
    case 14:event.pitch=a|(b<<7);break
  }
  return event
}

export function browserMIDI(navigator,dispatch){
  let session
  function close(){
    const active=session
    session=undefined
    if(active)for(const [input,listener] of active.listeners)input.removeEventListener('midimessage',listener)
  }
  async function open(){
    if(session||!navigator?.requestMIDIAccess)return
    const active=session={names:[],listeners:[]}
    try{
      const access=await navigator.requestMIDIAccess()
      // Permission may be granted after close, dispose, or a second open.
      if(session!==active)return
      for(const input of access.inputs.values()){
        const device=active.names.length
        const listener=e=>{
          if(session!==active)return
          const event=midiEvent(device,e.data)
          if(event)dispatch(event)
        }
        input.addEventListener('midimessage',listener)
        active.listeners.push([input,listener])
        active.names.push(input.name??'')
      }
    }catch{
      if(session===active)close()
    }
  }
  return {open,close,names:()=>session?.names??[]}
}
