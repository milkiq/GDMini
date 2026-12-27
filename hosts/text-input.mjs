// Never store the editable value on the canvas or in game-global state. The
// currently focused field owns its DOM node / SDK listeners until it closes.
const units=(text,column)=>Array.from(text).slice(0,column).join('').length
const column=(text,offset)=>Array.from(text.slice(0,offset)).length

export function browserTextInput(doc){
  let active
  return {
    owns(target){return !!active&&active.field===target},
    editing(){return !!active},
    dismiss(){active?.dismiss()},
    open(initial,listener){
      if(!doc.body?.appendChild||!doc.createElement)return
      active?.dismiss()
      const field=doc.createElement(initial.multiline?'textarea':'input')
      if(initial.multiline)field.wrap='off'
      let composing=false,updating=false,last
      const dismiss=()=>{if(active?.field===field)listener.dismiss()}
      const close=()=>{
        if(active?.field!==field)return
        active=undefined
        field.value=''
        field.remove()
      }
      const read=()=>{
        if(composing||updating||active?.field!==field)return
        const value=field.value,start=field.selectionStart??value.length,end=field.selectionEnd??value.length
        const backward=start!==end&&field.selectionDirection==='backward'
        if(last&&last.value===value&&last.start===start&&last.end===end&&last.backward===backward)return
        listener.change(value,column(value,start),column(value,end),backward)
      }
      function update(state){
        if(composing||active?.field!==field)return
        updating=true
        try{
          const type=state.secret||state.keyboardType===6?'password':'text'
          if(!initial.multiline&&field.type!==type)field.type=type
          field.inputMode=([,, 'numeric','decimal','tel','email',,'url'][state.keyboardType]??'text')
          if(field.value!==state.text)field.value=state.text
          const a=units(state.text,state.start),b=units(state.text,state.end)
          if(field.selectionStart!==a||field.selectionEnd!==b||a!==b&&(field.selectionDirection==='backward')!==state.backward)
            field.setSelectionRange(a,b,state.backward?'backward':'forward')
          last={value:state.text,start:a,end:b,backward:state.backward}
        }finally{updating=false}
      }
      // Keep a focusable native editor so IMEs, clipboard and phone keyboards
      // can commit arbitrary text. All game visuals remain in the canvas.
      field.style.cssText='position:fixed;left:0;top:0;width:1px;height:1px;font-size:16px;opacity:0;pointer-events:none'
      field.autocomplete='off'
      field.spellcheck=false
      field.tabIndex=-1
      field.setAttribute('aria-label','Game text input')
      field.addEventListener('compositionstart',()=>{composing=true})
      field.addEventListener('compositionend',()=>{composing=false;read()})
      field.addEventListener('input',e=>{if(!e.isComposing)read()})
      field.addEventListener('select',read)
      field.addEventListener('keyup',read)
      field.addEventListener('keydown',e=>{
        // Let the viewport dispatch Tab/Enter/Escape once. Browser focus
        // traversal would otherwise close the newly focused LineEdit.
        if(composing||e.isComposing){e.stopPropagation();return}
        // Native multiline insertion handles Enter, including IME and mobile
        // line breaks. Visual row navigation and undo use the canvas layout.
        if(e.key==='Tab'||e.key==='Escape'||!initial.multiline&&e.key==='Enter'||
          initial.multiline&&(['ArrowUp','ArrowDown','Home','End','PageUp','PageDown'].includes(e.key)||
            (e.ctrlKey||e.metaKey)&&['z','y'].includes(e.key.toLowerCase())))e.preventDefault()
      })
      field.addEventListener('beforeinput',e=>{
        if(!initial.multiline&&!composing&&(e.inputType==='insertLineBreak'||e.inputType==='insertParagraph')){
          e.preventDefault()
          if(active?.field===field)listener.submit()
        }
      })
      field.addEventListener('blur',dismiss)
      active={field,dismiss}
      doc.body.appendChild(field)
      update(initial)
      field.focus({preventScroll:true})
      return {update,close}
    }
  }
}

export function miniTextInput(sdk){
  if(typeof sdk.showKeyboard!=='function'||typeof sdk.onKeyboardInput!=='function')return
  let active
  const permanent=new Set()
  function observe(name){
    // Some SDKs provide onKeyboard* without a matching offKeyboard*. Keep
    // one dispatcher in that case, never a closure over a previous field.
    if(permanent.has(name))return
    sdk['onKeyboard'+name](e=>active?.handlers[name]?.(e))
    permanent.add(name)
  }
  return {
    dismiss(){active?.dismiss()},
    open(initial,listener){
      active?.dismiss()
      // The common mini-game API exposes a plain native input box. Never
      // send a masked value to it. A richer embedder can supply its own port.
      if(initial.secret||initial.keyboardType===6)return
      let value=initial.text
      const bindings=[],handlers={}
      const current=()=>active?.close===close
      const dismiss=()=>{if(current())listener.dismiss()}
      function close(){
        if(!current())return
        active=undefined
        for(const [name,fn] of bindings)sdk['offKeyboard'+name]?.(fn)
        sdk.hideKeyboard?.({})
      }
      function update(state){
        if(!current())return
        if(state.secret||state.keyboardType===6){dismiss();return}
        if(state.text!==value){
          value=state.text
          sdk.updateKeyboard?.({value})
        }
      }
      function input(e){
        if(!current()||typeof e?.value!=='string'||e.value===value)return
        value=e.value
        listener.change(value)
      }
      function bind(name,fn){
        if(typeof sdk['onKeyboard'+name]!=='function')return
        if(typeof sdk['offKeyboard'+name]!=='function'){
          handlers[name]=fn
          observe(name)
          return
        }
        sdk['onKeyboard'+name](fn)
        bindings.push([name,fn])
      }
      active={close,dismiss,handlers}
      try{
        bind('Input',input)
        bind('Confirm',e=>{input(e);if(current())listener.submit()})
        bind('Complete',e=>{input(e);dismiss()})
        sdk.showKeyboard({defaultValue:value,maxLength:initial.maxLength||-1,multiple:!!initial.multiline,
          confirmType:'done',confirmHold:initial.keepEditing,fail:dismiss})
      }catch{
        close()
        return
      }
      if(current())return {update,close}
    }
  }
}
