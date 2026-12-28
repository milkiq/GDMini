// Shared by script values and input-event descriptions without importing Variant data.
export function formatReal(value:number,precision=14,forcePoint=true){
  if(Number.isNaN(value))return 'nan'
  if(value===Infinity)return 'inf'
  if(value===-Infinity)return '-inf'
  if(Number.isInteger(value)&&Math.abs(value)<1e21)return String(value)+(forcePoint?'.0':'')
  const places=precision-(Math.abs(value)>=10?Math.floor(Math.log10(Math.abs(value))):0)
  const s=value.toFixed(Math.max(0,places)).replace(/(\.\d*?)0+$/,'$1').replace(/\.$/,'')
  return forcePoint&&!/[.e]/.test(s)?s+'.0':s
}
