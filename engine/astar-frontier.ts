// Binary heap shared by AStar2D and AStarGrid2D. Godot breaks ties by
// descending path cost, then the child chosen to fill a hole on removal.
// Replacing this with a stable queue changes routes on symmetric maps.
type Entry={g:number;total:number;slot:number}
function worse(a:Entry,b:Entry){return a.total>b.total||a.total===b.total&&a.g<b.g}

export class Frontier<T extends Entry> {
  readonly heap:T[]=[]
  #set(i:number,p:T){this.heap[i]=p;p.slot=i}
  update(p:T,i=this.heap.length){
    while(i>0){
      const parent=(i-1)>>>1
      if(!worse(this.heap[parent],p))break
      this.#set(i,this.heap[parent])
      i=parent
    }
    this.#set(i,p)
  }
  take(){
    const head=this.heap[0],tail=this.heap.pop()!
    head.slot=-1
    const n=this.heap.length
    if(!n)return head
    let hole=0
    for(let right=2;right<=n;right=hole*2+2){
      const child=right===n||worse(this.heap[right],this.heap[right-1])?right-1:right
      this.#set(hole,this.heap[child])
      hole=child
    }
    this.update(tail,hole)
    return head
  }
}
