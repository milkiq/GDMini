// Jump-point successor rules follow Godot 4.8 AStarGrid2D (Godot-MIT.txt).
// Scans are iterative so long, open corridors do not consume the JS stack.
type Cell={x:number;y:number}
export function jumpGrid(origin:Cell,size:Cell,solid:Uint8Array,mode:number,end:Cell){
  const x0=origin.x,y0=origin.y,w=size.x,x1=x0+w,y1=y0+size.y
  const open=(x:number,y:number)=>x>=x0&&x<x1&&y>=y0&&y<y1&&!solid[(y-y0)*w+x-x0]
  const goal=(x:number,y:number)=>x===end.x&&y===end.y
  function sides(x:number,y:number,dx:number,dy:number){
    return Number(open(x-dy,y-dx))|Number(open(x+dy,y+dx))<<1
  }
  // A new opening on either side forces a stop. If diagonal corner-cutting
  // is allowed, stop one cell before the opening instead of beside it.
  function scan(x:number,y:number,dx:number,dy:number,early:boolean){
    let u=early?x:x-dx,v=early?y:y-dy
    let previous=sides(u,v,dx,dy)
    while(open(x,y)){
      if(goal(x,y))return {x,y}
      u+=dx;v+=dy
      const next=sides(u,v,dx,dy)
      if(next&~previous)return {x,y}
      previous=next
      x+=dx;y+=dy
    }
  }
  return function jump(x:number,y:number,dx:number,dy:number):Cell|undefined{
    if(!dy||!dx&&mode!==1)return scan(x,y,dx,dy,mode===0||mode===2)
    while(open(x,y)){
      if(mode===1){
        if(goal(x,y)||sides(x,y,0,dy)&~sides(x,y-dy,0,dy)||
           scan(x+1,y,1,0,false)||scan(x-1,y,-1,0,false))return {x,y}
      }else{
        const a=open(x-dx,y),b=open(x,y-dy)
        if(mode===3?!(a&&b):mode===2&&!a&&!b)break
        if(goal(x,y))return {x,y}
        if(mode===3){
          if(!open(x+dx,y)||!open(x,y+dy)&&open(x+dx,y+dy)||
             scan(x,y,dx,0,true)||scan(x,y,0,dy,true))return {x,y}
        }else if(!a&&open(x-dx,y+dy)||!b&&open(x+dx,y-dy)||
                 scan(x+dx,y,dx,0,true)||scan(x,y+dy,0,dy,true))return {x,y}
      }
      x+=dx;y+=dy
    }
  }
}
