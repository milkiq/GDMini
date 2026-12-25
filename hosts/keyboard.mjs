// Translate browser identifiers at the boundary. Physical bindings follow
// KeyboardEvent.code, while logical bindings follow the current keyboard layout.
const special={Escape:4194305,Tab:4194306,Backspace:4194308,Enter:4194309,Delete:4194312,
  NumpadEnter:4194310,Home:4194317,End:4194318,PageUp:4194323,PageDown:4194324,
  ArrowLeft:4194319,ArrowUp:4194320,ArrowRight:4194321,ArrowDown:4194322,Space:32}
const punctuation={Backquote:96,Minus:45,Equal:61,BracketLeft:91,BracketRight:93,Backslash:92,
  Semicolon:59,Quote:39,Comma:44,Period:46,Slash:47}
export function keyCodes(code,key){
  const single=s=>s?.length===1?s.toUpperCase().charCodeAt(0):0
  const logical=code==='NumpadEnter'?special.NumpadEnter:special[key]??single(key)
  const physical=special[code]??punctuation[code]??(/^(Key[A-Z]|Digit[0-9])$/.test(code)?single(code.slice(-1)):0)
  return [physical,logical]
}
export function listenActions(target,canvas,input,dispatchKey){
  const mods=e=>({alt:e.altKey,ctrl:e.ctrlKey,shift:e.shiftKey,meta:e.metaKey})
  const keys=e=>{
    if(dispatchKey)dispatchKey(...keyCodes(e.code,e.key),e.type==='keydown',mods(e),!!e.repeat)
    else if(!e.repeat)input.key(...keyCodes(e.code,e.key),e.type==='keydown',mods(e))
  }
  const mouse=e=>{
    const button=[1,3,2][e.button]
    if(e.pointerType==='mouse'&&button)input.button(button,e.type==='pointerdown',mods(e))
  }
  target.addEventListener('keydown',keys)
  target.addEventListener('keyup',keys)
  target.addEventListener('blur',()=>input.reset())
  canvas.addEventListener('pointerdown',mouse)
  target.addEventListener('pointerup',mouse)
  target.addEventListener('pointercancel',e=>{
    if(e.pointerType==='mouse'){
      for(const button of [1,2,3])input.button(button,false)
    }
  })
}
