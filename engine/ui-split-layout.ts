// A split offset is relative to a baseline, not to the preceding divider.
// Keep geometry independent of the drag controls so a resize need not discard
// requested offsets which temporarily fall outside the available space.
export type Pane={min:number;max:number;weight:number}
const f=Math.fround
function bound(value:number,min:number,max:number){return Math.max(min,Math.min(max,value))}

export function splitOrigins(panes:Pane[],length:number,gap:number){
  const n=panes.length
  if(n<2)return []
  const weights=panes.map(p=>p.weight)
  const lengths=panes.map(p=>p.min)
  let count=0,total=0,room=length-gap*(n-1)
  for(let i=0;i<n;i++){
    if(!weights[i]){room-=lengths[i];continue}
    count++
    total=f(total+weights[i])
  }
  // Godot retains the two-expanded-pane convention of splitting the full
  // dimension at the requested fraction, centering the gap on that point.
  if(n===2&&count===2)return [Math.trunc(f(length*f(weights[0]/total))-gap/2)]
  while(total>0&&room>0){
    let retry=false,carry=0
    for(let i=0;i<n;i++){
      if(!weights[i])continue
      const {min,max}=panes[i],share=f(f(weights[i]/total)*room)
      if(share<min||max>=0&&share>max){
        lengths[i]=share<min?min:max
        room-=lengths[i]
        total=f(total-weights[i]);weights[i]=0
        retry=true
        break
      }
      const whole=Math.trunc(share)
      carry=f(carry+share-whole)
      lengths[i]=whole
      if(carry>=1){lengths[i]++;carry--}
    }
    if(!retry)break
  }
  let edge=0,seen=0
  return panes.slice(0,-1).map(({weight},i)=>{
    edge+=lengths[i]+gap
    if(weight)seen++
    return !seen?0:seen===count?length-gap:edge-gap
  })
}

export function splitPositions(panes:Pane[],origins:number[],offsets:number[],length:number,gap:number,
                               collapsed:boolean,priority=-1){
  // Prefix and suffix limits let every divider see the budget of both
  // sides in linear time. A single unlimited pane removes that side's cap.
  const upper=panes.map(p=>p.max<0?Infinity:p.max)
  const positions:number[]=[]
  let min=0,max=0
  for(let i=0;i<origins.length;i++){
    min+=panes[i].min;max+=upper[i]
    positions.push(bound(origins[i]+(collapsed?0:offsets[i]),min,max))
    min+=gap;max+=gap
  }
  min=max=length
  for(let i=positions.length-1;i>=0;i--){
    max-=panes[i+1].min+gap;min-=upper[i+1]+gap
    positions[i]=bound(positions[i],min,max)
  }
  if(!collapsed){
    for(let i=priority-1;i>=0;i--){
      const end=positions[i+1]-gap
      positions[i]=bound(positions[i],end-upper[i+1],end-panes[i+1].min)
    }
    for(let i=Math.max(1,priority+1);i<positions.length;i++){
      const start=positions[i-1]+gap
      positions[i]=bound(positions[i],start+panes[i].min,priority<0?Infinity:start+upper[i])
    }
  }
  if(priority>=0)positions.forEach((v,i)=>{offsets[i]=v-origins[i]})
  return positions
}

// Moving, removing or restoring a pane preserves each other pane's requested
// extent. Expanding panes absorb the difference first. A restored pane gives
// up space last, so hiding and showing a folded sidebar is reversible.
export function reflowSplits(panes:Pane[],desired:number[],origins:number[],length:number,gap:number,priority:number){
  const widths=panes.map((p,i)=>Math.max(p.min,desired[i]))
  let spare=length-gap*origins.length-widths.reduce((a,b)=>a+b,0)
  const grow=spare>0
  for(let pass=0;pass<panes.length&&Math.abs(spare)>1e-5;pass++){
    const eligible=panes.map((p,i)=>i!==priority&&p.weight>0&&
      (grow?p.max<0||widths[i]<p.max:widths[i]>p.min))
    let total=0
    for(let i=0;i<panes.length;i++)if(eligible[i])total+=panes[i].weight
    if(!total)break
    const unit=spare/total
    for(let i=0;i<panes.length;i++)if(eligible[i]){
      const {min,max,weight}=panes[i],before=widths[i]
      widths[i]=bound(before+unit*weight,min,grow&&max>=0?max:Infinity)
      spare-=widths[i]-before
    }
  }
  // With no stretch room left, lower the largest widths to the next level.
  for(let keep=priority;spare< -1e-5;){
    let largest=0,next=0,count=0
    for(let i=0;i<panes.length;i++){
      const value=widths[i]
      if(i===keep||value<=panes[i].min)continue
      if(value>largest){next=largest;largest=value;count=1}
      else if(value===largest)count++
      else next=Math.max(next,value)
    }
    if(!count){
      if(keep===-1)break
      keep=-1
      continue
    }
    const limit=Math.max(next,largest+spare/count)
    if(limit>=largest)break
    for(let i=0;i<panes.length;i++)if(i!==keep&&widths[i]===largest){
      widths[i]=Math.max(panes[i].min,limit)
      spare+=largest-widths[i]
    }
  }
  let edge=0
  return origins.map((origin,i)=>{
    edge+=Math.trunc(widths[i])+gap
    return edge-gap-origin
  })
}
