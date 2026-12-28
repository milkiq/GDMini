// Godot's non-cryptographic table and MethodInfo hashes share these 32-bit steps.
export const seed=0x7f07c65
export function key(n:number){
  n=Math.imul(n,0xcc9e2d51)
  return Math.imul((n<<15)|(n>>>17),0x1b873593)
}
export function word(n:number,h=seed){
  h^=key(n)
  return (Math.imul((h<<13)|(h>>>19),5)+0xe6546b64)>>>0
}
export function finish(h:number){
  h=Math.imul(h^(h>>>16),0x85ebca6b)
  h=Math.imul(h^(h>>>13),0xc2b2ae35)
  return (h^(h>>>16))>>>0
}
