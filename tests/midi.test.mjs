import {test} from 'node:test'
import assert from 'node:assert/strict'
import {browserMIDI,midiEvent} from '../hosts/midi.mjs'
import {InputEventMIDI} from '../dist/ports.js'
import {OS} from '../dist/platform.js'

test('MIDI voice channel and one or two data bytes, system status and validation',()=>{
  const fields=['message','channel','pitch','velocity','pressure','instrument','controller_number','controller_value']
  const check=(bytes,values)=>{
    const event=midiEvent(4,Uint8Array.from(bytes))
    assert(event instanceof InputEventMIDI)
    assert.equal(event.device,4)
    assert.deepEqual(fields.map(k=>event[k]),values)
  }
  check([0x83,12,33],[8,3,12,33,0,0,0,0])
  check([0x9e,12,0],[9,14,12,0,0,0,0,0])
  check([0xaf,15,51],[10,15,15,0,51,0,0,0])
  check([0xb3,9,74],[11,3,0,0,0,0,9,74])
  check([0xc4,8],[12,4,0,0,0,8,0,0])
  check([0xd5,67],[13,5,0,0,67,0,0,0])
  check([0xe0,127,127],[14,0,16383,0,0,0,0,0])
  check([0xf8],[248,0,0,0,0,0,0,0])
  for(const bytes of [[],[0xf0,0xf7],[0x70],[0x90,1],[0x90,254,0],[0xc0,1,2]])
    assert.equal(midiEvent(0,Uint8Array.from(bytes)),undefined)
})

test('Web MIDI opens on demand, ignores stale permission results and releases devices',async()=>{
  const requests=[],events=[],dev=new EventTarget()
  dev.name='Controller'
  const port=browserMIDI({requestMIDIAccess:()=>new Promise(resolve=>requests.push(resolve))},e=>events.push(e))
  const os=new OS(['web'],'en',[],port)
  const send=()=>dev.dispatchEvent(Object.assign(new Event('midimessage'),{data:new Uint8Array([0xb2,1,6])}))
  assert.equal(requests.length,0)
  os.open_midi_inputs()
  os.open_midi_inputs()
  assert.equal(requests.length,1)
  os.close_midi_inputs()
  os.open_midi_inputs()
  requests[0]({inputs:[dev]})
  await Promise.resolve()
  send()
  assert.equal(events.length,0)
  requests[1]({inputs:[dev]})
  await Promise.resolve()
  const names=os.get_connected_midi_inputs()
  assert.equal(names[0],'Controller')
  names[0]='Edited'
  assert.equal(os.get_connected_midi_inputs()[0],'Controller')
  send()
  assert.equal(events[0].controller_value,6)
  os.close_midi_inputs()
  send()
  assert.equal(events.length,1)
  assert.equal(os.get_connected_midi_inputs().length,0)
})

test('unavailable or denied MIDI access leaves an empty device list and can retry',async()=>{
  const empty=new OS()
  empty.open_midi_inputs()
  assert.equal(empty.get_connected_midi_inputs().length,0)
  empty.close_midi_inputs()
  let attempts=0
  const port=browserMIDI({async requestMIDIAccess(){attempts++;throw Error('denied')}},()=>assert.fail())
  await port.open()
  await port.open()
  assert.equal(attempts,2)
  assert.equal(port.names().length,0)
})
