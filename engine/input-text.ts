import {formatReal} from './number-text.js'

// Names are Godot key identifiers. They describe the binding independent
// of the DOM key string or the active input method's composed text.
type KeyNames={byCode:Map<number,string>;byName:Map<string,number>}
let names:KeyNames|undefined
const special=1<<22
function keys(){
  if(names)return names
  const byCode=new Map<number,string>(),byName=new Map<string,number>()
  const add=(key:number,name:string)=>{
    byCode.set(key,name)
    byName.set(name.toLowerCase(),key)
  }
  const range=(start:number,words:string)=>words.split(' ').forEach((s,i)=>add(start+i,s.replace(/_/g,' ')))
  range(32,'Space Exclam QuoteDbl NumberSign Dollar Percent Ampersand Apostrophe ParenLeft ParenRight Asterisk Plus Comma Minus Period Slash')
  range(58,'Colon Semicolon Less Equal Greater Question At')
  range(91,'BracketLeft BackSlash BracketRight AsciiCircum UnderScore QuoteLeft')
  range(123,'BraceLeft Bar BraceRight AsciiTilde')
  add(165,'Yen');add(167,'Section')
  for(let i=0;i<10;i++)add(48+i,String(i))
  for(let i=0;i<26;i++)add(65+i,String.fromCharCode(65+i))
  range(special+1,'Escape Tab Backtab Backspace Enter Kp_Enter Insert Delete Pause Print SysReq Clear Home End Left Up Right Down PageUp PageDown Shift Ctrl Meta Alt CapsLock NumLock ScrollLock')
  for(let i=1;i<=35;i++)add(special+27+i,'F'+i)
  range(special+66,'Menu Hyper')
  add(special+69,'Help')
  range(special+72,'Back Forward Stop Refresh VolumeDown VolumeMute VolumeUp')
  range(special+84,'MediaPlay MediaStop MediaPrevious MediaNext MediaRecord HomePage Favorites Search StandBy OpenURL LaunchMail LaunchMedia')
  for(let i=0;i<16;i++)add(special+96+i,'Launch'+i.toString(16).toUpperCase())
  range(special+112,'Globe On-screen_keyboard JIS_Eisu JIS_Kana')
  range(special+129,'Kp_Multiply Kp_Divide Kp_Subtract Kp_Period Kp_Add')
  for(let i=0;i<10;i++)add(special+134+i,'Kp '+i)
  add(0x7fffff,'Unknown')
  byName.set('windows',special+23);byName.set('command',special+23);byName.set('option',special+24)
  return names={byCode,byName}
}
export function keyString(code:number,preferMeta=false){
  const parts:string[]=[]
  if(code&1<<24&&!preferMeta)parts.push('Ctrl')
  if(code&1<<28)parts.push('Ctrl')
  if(code&1<<26)parts.push('Alt')
  if(code&1<<25)parts.push('Shift')
  if(code&1<<24&&preferMeta)parts.push('Meta')
  if(code&1<<27)parts.push('Meta')
  const k=code&0x7fffff
  if(k)parts.push(keys().byCode.get(k)??(k<=0x10ffff?String.fromCodePoint(k):''))
  return parts.join('+')
}
export function findKey(text:string){
  const parts=text.toLowerCase().split('+')
  let code=keys().byName.get(parts.pop()??'')??0
  for(const part of parts){
    if(part==='ctrl')code|=1<<28
    if(part==='alt')code|=1<<26
    if(part==='shift')code|=1<<25
    if(part==='meta')code|=1<<27
  }
  return code
}
export function unicodeKey(code:number){
  const n=code-special
  return !(n>0&&n<129&&keys().byCode.has(code))
}
export function mouseName(index:number){
  return ['Left Mouse Button','Right Mouse Button','Middle Mouse Button','Mouse Wheel Up','Mouse Wheel Down',
    'Mouse Wheel Left','Mouse Wheel Right','Mouse Thumb Button 1','Mouse Thumb Button 2'][index-1]??'Button #'+index
}
export function numberText(value:number){return Object.is(value,-0)?'-0.0':formatReal(value)}
export function pointText(p:{x:number,y:number}){
  const n=(v:number)=>Number.isInteger(v)?v+'.0':String(+v.toPrecision(7))
  return '('+n(p.x)+', '+n(p.y)+')'
}
export function joyName(index:number,pressure:number){
  const name=['Bottom Action, Sony Cross, Xbox A, Nintendo B','Right Action, Sony Circle, Xbox B, Nintendo A',
    'Left Action, Sony Square, Xbox X, Nintendo Y','Top Action, Sony Triangle, Xbox Y, Nintendo X',
    'Back, Sony Select, Xbox Back, Nintendo -','Guide, Sony PS, Xbox Home','Start, Xbox Menu, Nintendo +',
    'Left Stick, Sony L3, Xbox L/LS','Right Stick, Sony R3, Xbox R/RS','Left Shoulder, Sony L1, Xbox LB',
    'Right Shoulder, Sony R1, Xbox RB','D-pad Up','D-pad Down','D-pad Left','D-pad Right',
    'Xbox Share, PS5 Microphone, Nintendo Capture','Xbox Paddle 1','Xbox Paddle 2','Xbox Paddle 3',
    'Xbox Paddle 4','PS4/5 Touchpad'][index]
  return 'Joypad Button '+index+(name?' ('+name+')':'')+(pressure?', Pressure: '+pressure:'')
}
export function axisName(index:number,value:number){
  const name=['Left Stick X-Axis, Joystick 0 X-Axis','Left Stick Y-Axis, Joystick 0 Y-Axis',
    'Right Stick X-Axis, Joystick 1 X-Axis','Right Stick Y-Axis, Joystick 1 Y-Axis',
    'Joystick 2 X-Axis, Left Trigger, Sony L2, Xbox LT','Joystick 2 Y-Axis, Right Trigger, Sony R2, Xbox RT',
    'Joystick 3 X-Axis','Joystick 3 Y-Axis','Joystick 4 X-Axis','Joystick 4 Y-Axis'][index]??'Unknown Joypad Axis'
  return 'Joypad Motion on Axis '+index+' ('+name+') with Value '+value.toFixed(2)
}
