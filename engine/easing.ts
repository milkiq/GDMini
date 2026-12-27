// Normalized 4.8 scene/animation/easing_equations.h (Godot-MIT.txt).
// Expo is asymmetric. Elastic and Back change coefficients in IN_OUT.
function bounce(t:number){
  if(t<1/2.75)return 7.5625*t*t
  if(t<2/2.75)return 7.5625*(t-1.5/2.75)**2+.75
  if(t<2.5/2.75)return 7.5625*(t-2.25/2.75)**2+.9375
  return 7.5625*(t-2.625/2.75)**2+.984375
}
export function tweenProgress(trans:number,ease:number,t:number){
  // Static interpolation evaluates the equation at d as well. Expo's
  // IN and OUT_IN differ there from a completed Tweener's forced end.
  if(!trans||!t||t===1&&(trans!==5||ease===1||ease===2))return t
  const inside=(x:number)=>{
    switch(trans){
      case 1:return 1-Math.cos(x*Math.PI*.5)
      case 5:return x===0?0:2**(10*(x-1))-.001
      case 6:return x===0?0:2**(10*(x-1))*Math.cos((x-1)*Math.PI*2/(ease===2?.45:.3))
      case 8:return 1-Math.sqrt(1-x*x)
      case 9:return 1-bounce(1-x)
      case 10:{
        const s=1.70158*(ease===2?1.525:1)
        return x*x*((s+1)*x-s)
      }
      case 11:{
        const y=1-x
        return 1-(Math.sin(y*Math.PI*(.2+2.5*y*y*y))*x**2.2+y)*(1+1.2*x)
      }
      default:return Math.pow(x,[1,1,5,4,2,0,0,3][trans])
    }
  }
  const outside=(x:number)=>trans===5?(x===1?1:1.001*(1-2**(-10*x))):1-inside(1-x)
  if(ease===0)return inside(t)
  if(ease===1)return outside(t)
  if(ease===2){
    if(t<.5)return inside(2*t)*.5
    return trans===5?.50025*(2-2**(-10*(2*t-1))):1-inside(2-2*t)*.5
  }
  return t<.5?outside(2*t)*.5:.5+inside(2*t-1)*.5
}
