// Translate browser identifiers at the boundary. Physical bindings follow
// KeyboardEvent.code, while logical bindings follow the current keyboard layout.
const special=/* @__PURE__ */makeSpecialKeys()
function makeSpecialKeys(){
  const special={Escape:4194305,Tab:4194306,Backspace:4194308,Enter:4194309,Delete:4194312,
    NumpadEnter:4194310,Home:4194317,End:4194318,PageUp:4194323,PageDown:4194324,
    ArrowLeft:4194319,ArrowUp:4194320,ArrowRight:4194321,ArrowDown:4194322,Space:32,
    Insert:4194311,Pause:4194313,PrintScreen:4194314,Clear:4194316,CapsLock:4194329,
    NumLock:4194330,ScrollLock:4194331,ContextMenu:4194370,NumpadMultiply:4194433,
    NumpadDivide:4194434,NumpadSubtract:4194435,NumpadDecimal:4194436,NumpadAdd:4194437}
  for(const [name,value] of Object.entries({Shift:4194325,Control:4194326,Meta:4194327,Alt:4194328}))
    special[name]=special[name+'Left']=special[name+'Right']=value
  for(let i=1;i<=35;i++)special['F'+i]=4194331+i
  for(let i=0;i<10;i++)special['Numpad'+i]=4194438+i
  return special
}
const punctuation={Backquote:96,Minus:45,Equal:61,BracketLeft:91,BracketRight:93,Backslash:92,
  Semicolon:59,Quote:39,Comma:44,Period:46,Slash:47}
export function keyCodes(code,key){
  const single=s=>s?.length===1?s.toUpperCase().charCodeAt(0):0
  const logical=code?.startsWith('Numpad')&&special[code]?special[code]:special[key]??single(key)
  const physical=special[code]??punctuation[code]??(/^(Key[A-Z]|Digit[0-9])$/.test(code)?single(code.slice(-1)):0)
  return [physical,logical]
}
export function keyParams(e,textInput){
  const [physical,logical]=keyCodes(e.code,e.key)
  const char=e.key&&Array.from(e.key).length===1?e.key:''
  const label=char?char.toUpperCase().codePointAt(0):logical
  const location=e.location===1||e.location===2?e.location:
    /^(Alt|Control|Meta|OS|Shift)Left$/.test(e.code)?1:/^(Alt|Control|Meta|OS|Shift)Right$/.test(e.code)?2:0
  return [physical,logical,e.type==='keydown',{alt:e.altKey,ctrl:e.ctrlKey,shift:e.shiftKey,meta:e.metaKey},
    !!e.repeat,e.type==='keydown'&&char?char.codePointAt(0):0,!!textInput?.owns(e.target),label,location]
}
export function listenActions(target,canvas,input,dispatchKey,textInput,dispatchPointer=false,hostFocus=false){
  const mods=e=>({alt:e.altKey,ctrl:e.ctrlKey,shift:e.shiftKey,meta:e.metaKey})
  const keys=e=>{
    if(dispatchKey){
      dispatchKey(...keyParams(e,textInput))
    }
    else if(!e.repeat){
      const [physical,logical,down,modifiers,,,,label,location]=keyParams(e)
      input.key(physical,logical,down,modifiers,false,undefined,label,location)
    }
  }
  const mouse=e=>{
    const button=[1,3,2,8,9][e.button]
    if(e.pointerType==='mouse'&&button)input.button(button,e.type==='pointerdown',mods(e))
  }
  target.addEventListener('keydown',keys)
  target.addEventListener('keyup',keys)
  if(dispatchPointer)return
  if(!hostFocus)target.addEventListener('blur',()=>input.reset())
  canvas.addEventListener('pointerdown',mouse)
  target.addEventListener('pointerup',mouse)
  target.addEventListener('pointercancel',e=>{
    if(e.pointerType==='mouse'){
      for(const button of [1,2,3,8,9])input.button(button,false)
    }
  })
}
