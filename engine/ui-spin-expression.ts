// SpinBox accepts numeric input independently of script Expression bindings.
// This small grammar has no object access, user-defined calls or host names.
type Numeric={value:number;integer:boolean}
function number(value:number,integer=false):Numeric{return {value,integer}}
function builtin(name:string,args:Numeric[]){
  const a=args[0]?.value,b=args[1]?.value
  if(args.length===1)switch(name){
    case 'sin':return number(Math.sin(a))
    case 'cos':return number(Math.cos(a))
    case 'tan':return number(Math.tan(a))
    case 'sqrt':return number(Math.sqrt(a))
    case 'abs':return number(Math.abs(a),args[0].integer)
    case 'floor':return number(Math.floor(a))
    case 'ceil':return number(Math.ceil(a))
    case 'round':return number(Math.sign(a)*Math.round(Math.abs(a)))
  }
  if(args.length===2)switch(name){
    case 'pow':return number(a**b)
    case 'min':return a<b?args[0]:args[1]
    case 'max':return a>b?args[0]:args[1]
  }
  if(args.length===3&&name==='clamp')return number(Math.max(b,Math.min(args[2].value,a)))
  throw SyntaxError()
}

export function spinNumber(source:string):number|undefined{
  if(source.length>1024)return
  let index=0
  function skip(){while(index<source.length&&/\s/.test(source[index]))index++}
  function take(text:string){
    skip()
    if(!source.startsWith(text,index))return false
    index+=text.length
    return true
  }
  function atom(depth:number):Numeric{
    if(take('(')){
      const val=expression(0,depth+1)
      if(!take(')'))throw SyntaxError()
      return val
    }
    if(take('+'))return expression(3,depth+1)
    if(take('-')){
      const n=expression(3,depth+1)
      return number(-n.value,n.integer)
    }
    const token=/^(?:(?:\d+(?:\.\d*)?|\.\d+)(?:[Ee][-+]?\d+)?|[a-zA-Z_]+)/.exec(source.slice(index))?.[0]
    if(!token)throw SyntaxError()
    index+=token.length
    if(token==='PI')return number(Math.PI)
    if(token==='TAU')return number(2*Math.PI)
    if(/^[\d.]/.test(token))return number(Number(token),/^\d+$/.test(token))
    if(!take('('))throw SyntaxError()
    const args:Numeric[]=[]
    do{args.push(expression(0,depth+1))}while(take(',')||take(';'))
    if(!take(')'))throw SyntaxError()
    return builtin(token,args)
  }
  function expression(min:number,depth:number):Numeric{
    if(depth>48)throw SyntaxError()
    let left=atom(depth)
    while(true){
      skip()
      const op=source.startsWith('**',index)?'**':source[index]
      const level=op==='**'?3:op==='*'||op==='/'||op==='%'?2:op==='+'||op==='-'?1:-1
      if(level<min)return left
      index+=op.length
      const right=expression(op==='**'?level:level+1,depth+1)
      const a=left.value,b=right.value,both=left.integer&&right.integer
      if(op==='%'&&!both)throw SyntaxError()
      const value=op==='+'?a+b:op==='-'?a-b:op==='*'?a*b:op==='/'?
        both?Math.trunc(a/b):a/b:op==='%'?a%b:a**b
      if(!Number.isFinite(value))throw SyntaxError()
      left=number(value,both&&op!=='**')
    }
  }
  try{
    const value=expression(0,0).value
    // An optional suffix (e.g. "12 kg") or decimal comma can follow a
    // complete expression. Only live editing treats comma as a decimal point.
    if(index<source.length&&!/^(?:,|[a-zA-Z\u0080-\uffff])/.test(source.slice(index)))return
    if(Number.isFinite(value))return value
  }catch{return}
}
