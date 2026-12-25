// Godot 4.8 SortArray order, including ties. See core/templates/sort_array.h
// (Godot MIT). Array.prototype.sort has a different, stable order.
import {callableValid} from './object.js'

type Compare=(a:unknown,b:unknown)=>unknown
export function arraySortCustom(items:unknown[],compare:Compare){
  if(!callableValid(compare))throw TypeError('Invalid Array.sort_custom comparator')
  const count=items.length
  function before(a:unknown,b:unknown){
    const result=compare(a,b)
    if(typeof result!=='boolean')throw TypeError('Array.sort_custom expects a boolean result')
    if(items.length!==count)throw Error('Array size changed during sort')
    return result
  }
  function heap(start:number,limit:number){
    function adjust(hole:number,len:number,item:unknown){
      const top=hole
      let second=hole*2+2
      while(second<len){
        if(before(items[start+second],items[start+second-1]))second--
        items[start+hole]=items[start+second]
        hole=second
        second=2*(second+1)
      }
      if(second===len){
        items[start+hole]=items[start+second-1]
        hole=second-1
      }
      while(hole>top){
        const parent=Math.floor((hole-1)/2)
        if(!before(items[start+parent],item))break
        items[start+hole]=items[start+parent]
        hole=parent
      }
      items[start+hole]=item
    }
    const n=limit-start
    for(let i=Math.floor((n-2)/2);i>=0;i--)adjust(i,n,items[start+i])
    for(let tail=n-1;tail>0;tail--){
      const next=items[start+tail]
      items[start+tail]=items[start]
      adjust(0,tail,next)
    }
  }
  function median(lo:number,mid:number,hi:number){
    const a=items[lo],b=items[mid],c=items[hi]
    if(before(a,b))return before(b,c)?mid:before(a,c)?hi:lo
    return before(a,c)?lo:before(b,c)?hi:mid
  }
  function intro(start:number,end:number,depth:number){
    while(end-start>16){
      if(depth===0){heap(start,end);return}
      depth--
      const index=median(start,start+Math.floor((end-start)/2),end-1),pivot=items[index]
      let left=start,right=end
      for(;;){
        while(left!==index&&before(items[left],pivot)){
          if(++left===end)throw Error('Inconsistent sort comparator')
        }
        right--
        while(right!==index&&before(pivot,items[right])){
          if(--right<start)throw Error('Inconsistent sort comparator')
        }
        if(left>=right)break
        const tmp=items[left]
        items[left++]=items[right]
        items[right]=tmp
      }
      intro(left,end,depth)
      end=left
    }
  }
  if(count<2)return
  intro(0,count,Math.floor(Math.log2(count))*2)
  for(let i=1;i<count;i++){
    const item=items[i]
    let hole=i
    if(i<16&&before(item,items[0])){
      while(hole>0){items[hole]=items[hole-1];hole--}
    }else{
      while(before(item,items[hole-1])){
        if(!hole)throw Error('Inconsistent sort comparator')
        items[hole]=items[hole-1]
        hole--
      }
    }
    items[hole]=item
  }
}
