// Only original code point indices cross this boundary. ECMAScript substring
// offsets are UTF-16 and can split an emoji in the middle.
import {markPacked,safeInteger,stringFind} from './value.js'
import {stringCount,stringSnake,stringSplit,stringUpper} from './script-string.js'

function digit(x:string){return x>='0'&&x<='9'}
function order(x:number,y:number){return x===y?0:x<y?-1:1}
export function stringCompare(s:string,other:string){
  const a=Array.from(s),b=Array.from(other)
  for(let i=0;i<Math.min(a.length,b.length);i++){
    if(a[i]!==b[i])return order(a[i].codePointAt(0)!,b[i].codePointAt(0)!)
  }
  return order(a.length,b.length)
}
export function stringCompareN(s:string,b:string){return stringCompare(stringUpper(s),stringUpper(b))}
function natural(s:string,other:string,file:boolean){
  const a=Array.from(s),b=Array.from(other)
  let i=0,j=0
  // Keep the leading dot and underscore ordering used by the file browser.
  if(file)while(a[i]&&b[j]&&(a[i]==='_'||b[j]==='_')){
    if(a[i]!==b[j])return a[i]==='.'||b[j]!=='_'&&b[j]!=='.'?-1:1
    i++;j++
  }
  while(a[i]&&b[j]&&(a[i]==='.'||b[j]==='.')){
    if(a[i]!==b[j])return a[i]==='.'?-1:1
    i++;j++
  }
  while(a[i]&&b[j]){
    if(digit(a[i])||digit(b[j])){
      if(!digit(a[i])||!digit(b[j]))return digit(a[i])?-1:1
      const x=i,y=j
      while(digit(a[i]))i++
      while(digit(b[j]))j++
      const one=a.slice(x,i).join('').replace(/^0+/,''),two=b.slice(y,j).join('').replace(/^0+/,'')
      if(one!==two)return order(one.length,two.length)||(one<two?-1:1)
    }else{
      if(a[i]!==b[j])return order(a[i].codePointAt(0)!,b[j].codePointAt(0)!)
      i++;j++
    }
  }
  return order(a.length-i,b.length-j)
}
export function stringNatural(s:string,b:string){return natural(s,b,false)}
export function stringNaturalN(s:string,b:string){return natural(stringUpper(s),stringUpper(b),false)}
export function stringFileCompare(s:string,b:string){return natural(s,b,true)}
export function stringFileCompareN(s:string,b:string){return natural(stringUpper(s),stringUpper(b),true)}

export function stringFindN(s:string,key:string,from=0){return stringFind(stringUpper(s),stringUpper(key),from)}
export function stringCountN(s:string,key:string,from=0,to=0){
  return stringCount(stringUpper(s),stringUpper(key),from,to)
}
export function stringRFind(s:string,key:string,from=-1){
  if(!key||!s)return -1
  const chars=Array.from(s),last=chars.length-Array.from(key).length
  const start=from<0?last+1+from:Math.min(last,from)
  if(start<0)return -1
  const n=s.lastIndexOf(key,chars.slice(0,start).join('').length)
  return n===-1?-1:Array.from(s.slice(0,n)).length
}
export function stringRFindN(s:string,key:string,from=-1){return stringRFind(stringUpper(s),stringUpper(key),from)}
export function stringContainsN(s:string,key:string){return stringFindN(s,key)>=0}
export function stringSubsequence(s:string,other:string){
  const needle=Array.from(s)
  let i=0
  for(const letter of other)if(needle[i]===letter)i++
  return i===needle.length
}
export function stringSubsequenceN(s:string,b:string){return stringSubsequence(stringUpper(s),stringUpper(b))}

// Remember the last wildcard and resume there after a mismatch. This
// avoids both recursive calls and user-controlled regular expressions.
export function stringMatch(s:string,pattern:string){
  if(!s||!pattern)return false
  const value=Array.from(s),tokens=Array.from(pattern)
  let i=0,j=0,star=-1,retry=0
  while(i<value.length){
    if(tokens[j]==='*'){star=j++;retry=i}
    else if(tokens[j]===value[i]||tokens[j]==='?'&&value[i]!=='.'){i++;j++}
    else if(star!==-1){i=++retry;j=star+1}
    else return false
  }
  while(tokens[j]==='*')j++
  return j===tokens.length
}
export function stringMatchN(s:string,p:string){return stringMatch(stringUpper(s),stringUpper(p))}
export function stringBigrams(s:string){
  const letters=Array.from(s)
  return markPacked(letters.slice(1).map((c,i)=>letters[i]+c),34)
}
export function stringSimilarity(a:string,b:string){
  if(a===b)return 1
  const x=stringBigrams(a),y=stringBigrams(b)
  if(!x.length||!y.length)return 0
  const keys=new Set(y)
  let hits=0
  for(const pair of x)if(keys.has(pair))hits++
  return Math.fround(2*hits/(x.length+y.length))
}
export function stringHash(s:string){
  let code=5381
  for(const ch of s)code=(Math.imul(code,33)+ch.codePointAt(0)!)>>>0
  return code
}
export function stringSliceCount(s:string,sep:string){return !s||!sep?0:s.split(sep).length}
export function stringGetSlice(s:string,sep:string,index:number){
  if(!s||!sep||index<0)return ''
  return s.includes(sep)?s.split(sep)[index]??'':s
}
export function stringGetSliceC(s:string,sep:number,index:number){
  return s.split(stringChr(sep))[index]??''
}
export function stringReverse(s:string){return Array.from(s).reverse().join('')}
export function stringRSplit(s:string,sep='',empty=true,max=0){
  if(!s&&!sep)return markPacked([''],34)
  const pieces=stringSplit(stringReverse(s),stringReverse(sep),empty,max)
  return markPacked(pieces.reverse().map(stringReverse),34)
}
export function stringChr(code:number){
  return Number.isInteger(code)&&code>0&&code<=0x10ffff&&(code<0xd800||code>0xdfff)?String.fromCodePoint(code):''
}
export function stringUnicode(s:string,index:number){return Array.from(s)[index]?.codePointAt(0)??0}
export function stringErase(s:string,from:number,count=1){
  const letters=Array.from(s)
  if(from>=0&&count>0)letters.splice(from,count)
  return letters.join('')
}
export function stringRepeat(s:string,count:number){return count>0?s.repeat(safeInteger(count)):''}
export function stringReplaceN(s:string,what:string,replacement:string){
  if(!what)return s
  const folded=stringUpper(s),key=stringUpper(what)
  let lo=0,out=''
  for(;;){
    const idx=folded.indexOf(key,lo)
    if(idx<0)return out+s.slice(lo)
    out+=s.slice(lo,idx)+replacement
    lo=idx+key.length
  }
}
function chars(s:string,filter:string,replacement:string){
  const match=new Set(filter)
  let out=''
  for(const c of s)out+=match.has(c)?replacement:c
  return out
}
export function stringReplaceChar(s:string,from:number,to:number){return chars(s,stringChr(from),stringChr(to))}
export function stringReplaceChars(s:string,from:string,to:number){return chars(s,from,stringChr(to))}
export function stringRemoveChar(s:string,from:number){return chars(s,stringChr(from),'')}
export function stringRemoveChars(s:string,from:string){return chars(s,from,'')}
export function stringLstrip(s:string,strip:string){
  const set=new Set(strip),letters=Array.from(s)
  let i=0
  while(set.has(letters[i]))i++
  return letters.slice(i).join('')
}
export function stringRstrip(s:string,strip:string){
  const set=new Set(strip),letters=Array.from(s)
  let n=letters.length
  while(set.has(letters[n-1]))n--
  return letters.slice(0,n).join('')
}
export function stringStripEscapes(s:string){return s.replace(/[\x00-\x1f]/g,'')}
function pad(s:string,n:number,fill:string){
  const missing=safeInteger(n)-Array.from(s).length
  return missing>0?fill.repeat(missing):''
}
export function stringLpad(s:string,n:number,fill=' '){return pad(s,n,fill)+s}
export function stringRpad(s:string,n:number,fill=' '){return s+pad(s,n,fill)}
export function stringCapitalize(s:string){
  return stringSnake(s).split('_').filter(Boolean).map(word=>{
    const [head,...rest]=Array.from(word)
    return stringUpper(head)+rest.join('')
  }).join(' ')
}
export function stringPascal(s:string){return stringCapitalize(s).replace(/ /g,'')}
export function stringCamel(s:string){
  const [first,...rest]=Array.from(stringPascal(s))
  return first?first.toLowerCase()+rest.join(''):''
}
export function stringKebab(s:string){return stringSnake(s).replace(/_/g,'-')}
export function stringIndent(s:string,prefix:string){
  return s.split('\n').map(line=>line?prefix+line:'').join('\n')
}
export function stringDedent(s:string){
  let indent:string|undefined
  return s.split('\n').map(line=>{
    const leading=/^[\x00-\x20]*/.exec(line)![0]
    if(leading===line)return ''
    indent??=leading
    let offset=0
    while(offset<indent.length&&indent[offset]===line[offset])offset++
    return line.slice(offset)
  }).join('\n')
}
