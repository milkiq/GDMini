// A NodePath has an optional absolute prefix, slash-separated node names,
// then colon-separated properties. Slicing counts names and properties together.
function parts(path:string){
  const [nodes,...properties]=path.split(':')
  return {absolute:path.startsWith('/'),names:nodes.split('/').filter(Boolean),properties:properties.filter(Boolean)}
}
function join(absolute:boolean,names:string[],properties:string[]){
  const prefix=absolute?'/':''
  return prefix+names.join('/')+(properties.length?':'+properties.join(':'):'')
}
export function pathAbsolute(path:string){return path.startsWith('/')}
export function pathNameCount(path:string){return parts(path).names.length}
export function pathName(path:string,index:number){return parts(path).names[index]??''}
export function pathSubCount(path:string){return parts(path).properties.length}
export function pathSubname(path:string,index:number){return parts(path).properties[index]??''}
export function pathNames(path:string){return parts(path).names.join('/')}
export function pathSubnames(path:string){return parts(path).properties.join(':')}
export function pathProperty(path:string){
  const {names,properties}=parts(path)
  return names.length?join(false,[],[names.join('/'),...properties]):path
}
export function pathSlice(path:string,begin:number,end=0x7fffffff){
  const {names,properties,absolute}=parts(path),n=names.length,total=n+properties.length
  const bound=(k:number)=>k<0?Math.max(total+k,0):Math.min(k,total)
  const start=bound(begin),stop=bound(end)
  if(stop<=start)return ''
  return join(absolute&&start===0,names.slice(start,stop),properties.slice(Math.max(start-n,0),Math.max(stop-n,0)))
}
