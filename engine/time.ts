import {safeInteger} from './value.js'

type Fields={year:number,month:number,day:number,hour:number,minute:number,second:number}
type Values=Map<string,number|boolean|string>
type Source=Map<string,unknown>|{entries:Map<string,unknown>}
const epoch:Fields={year:1970,month:1,day:1,hour:0,minute:0,second:0}
const secondsPerDay=86400
const pad=(n:number)=>String(n).padStart(2,'0')
const daysBefore=(year:number)=>{
  const y=year-1
  return 365*y+Math.floor(y/4)-Math.floor(y/100)+Math.floor(y/400)
}
function monthDays(year:number,month:number){
  if(month===2)return year%4===0&&(year%100!==0||year%400===0)?29:28
  return [4,6,9,11].includes(month)?30:31
}
function valid(d:Fields){
  return Object.values(d).every(Number.isSafeInteger)&&d.month>=1&&d.month<=12&&d.day>=1&&d.day<=monthDays(d.year,d.month)
    &&d.hour>=0&&d.hour<24&&d.minute>=0&&d.minute<60&&d.second>=0&&d.second<60
}
function days(d:Fields){
  let t=daysBefore(d.year)-daysBefore(1970)+d.day-1
  for(let i=1;i<d.month;i++)t+=monthDays(d.year,i)
  return t
}
function seconds(d:Fields){return safeInteger(days(d)*secondsPerDay+d.hour*3600+d.minute*60+d.second)}
function fields(unix:number):Fields{
  const dayNumber=Math.floor(safeInteger(unix)/secondsPerDay)
  const t=unix-dayNumber*secondsPerDay
  const absolute=daysBefore(1970)+dayNumber
  let year=1+Math.floor(absolute/365.2425)
  while(absolute<daysBefore(year))year--
  while(absolute>=daysBefore(year+1))year++
  let month=1,day=absolute-daysBefore(year)+1
  while(day>monthDays(year,month))day-=monthDays(year,month++)
  return {year,month,day,hour:Math.floor(t/3600),minute:Math.floor(t/60)%60,second:t%60}
}
function parse(value:string){
  // Godot reads civil fields. A fractional second or zone suffix does not
  // instruct this conversion to move the clock into the device time zone.
  const d={...epoch}
  const [date,time]=value.includes('T')||value.includes(' ')?value.split(/[T ]/,2):
    value.includes(':')?['',value]:[value,'']
  if(date){
    const match=/^(-?\d+)-(\d+)-(\d+)/.exec(date)
    if(!match)return
    d.year=Number(match[1]);d.month=Number(match[2]);d.day=Number(match[3])
  }
  if(time){
    const match=/^(\d+):(\d+):(\d+)/.exec(time)
    if(!match)return
    d.hour=Number(match[1]);d.minute=Number(match[2]);d.second=Number(match[3])
  }
  return d
}
function fromMap(value:Source){
  const map=value instanceof Map?value:value?.entries
  if(!(map instanceof Map)||!map.size)return
  const d={...epoch}
  for(const k of Object.keys(d) as (keyof Fields)[])if(map.has(k))d[k]=Math.trunc(Number(map.get(k)))
  return valid(d)?d:undefined
}
function dateText(d:Fields){
  const year=d.year<0?'-'+String(-d.year).padStart(3,'0'):String(d.year).padStart(4,'0')
  return year+'-'+pad(d.month)+'-'+pad(d.day)
}
function clockText(d:Fields){return pad(d.hour)+':'+pad(d.minute)+':'+pad(d.second)}
function full(d:Fields,useSpace:boolean){return dateText(d)+(useSpace?' ':'T')+clockText(d)}
function dict(d:Fields,date=true,time=true,weekday=true,dst?:boolean){
  const out:Values=new Map()
  if(date){
    out.set('year',d.year);out.set('month',d.month);out.set('day',d.day)
    if(weekday)out.set('weekday',((days(d)+4)%7+7)%7)
  }
  if(time){
    out.set('hour',d.hour);out.set('minute',d.minute);out.set('second',d.second)
  }
  if(dst!==undefined)out.set('dst',dst)
  return out
}
function local(date:Date,utc:boolean){
  return fields(Math.floor(date.getTime()/1000)-(utc?0:date.getTimezoneOffset()*60))
}

export class Time<T=Values>{
  readonly #start:number
  #last=0
  readonly #clock:()=>number
  readonly #calendar:()=>number
  readonly #wrap:(v:Values)=>T
  constructor(now:()=>number=Date.now,calendar:()=>number=Date.now,wrap?:(v:Values)=>T){
    this.#start=now();this.#clock=now;this.#calendar=calendar
    this.#wrap=wrap??(v=>v as T)
  }
  get_ticks_usec(){
    this.#last=Math.max(this.#last,safeInteger(Math.trunc((this.#clock()-this.#start)*1000)))
    return this.#last
  }
  get_ticks_msec(){return Math.floor(this.get_ticks_usec()/1000)}
  get_datetime_dict_from_unix_time(unix:number){return this.#wrap(dict(fields(unix)))}
  get_date_dict_from_unix_time(unix:number){return this.#wrap(dict(fields(unix),true,false))}
  get_time_dict_from_unix_time(unix:number){return this.#wrap(dict(fields(unix),false))}
  get_datetime_string_from_unix_time(unix:number,useSpace=false){return full(fields(unix),useSpace)}
  get_date_string_from_unix_time(unix:number){return dateText(fields(unix))}
  get_time_string_from_unix_time(unix:number){return clockText(fields(unix))}
  get_datetime_dict_from_datetime_string(value:string,weekday=false){
    const d=parse(value)
    return this.#wrap(d&&valid(d)?dict(d,true,true,weekday):new Map())
  }
  get_datetime_string_from_datetime_dict(value:Source,useSpace=false){
    const d=fromMap(value)
    return d?full(d,useSpace):''
  }
  get_unix_time_from_datetime_dict(value:Source){
    const d=fromMap(value)
    return d?seconds(d):0
  }
  get_unix_time_from_datetime_string(value:string){
    const d=parse(value)
    return !d?-1:valid(d)?seconds(d):0
  }
  get_offset_string_from_offset_minutes(offset:number){
    const m=Math.abs(safeInteger(offset))
    return (offset<0?'-':'+')+pad(Math.floor(m/60))+':'+pad(m%60)
  }
  #system(utc:boolean){return local(new Date(this.#calendar()),utc)}
  get_date_dict_from_system(utc=false){return this.#wrap(dict(this.#system(utc),true,false))}
  get_time_dict_from_system(utc=false){return this.#wrap(dict(this.#system(utc),false))}
  get_datetime_dict_from_system(utc=false){
    const date=new Date(this.#calendar()),year=date.getFullYear()
    const dst=!utc&&date.getTimezoneOffset()<Math.max(new Date(year,0,1).getTimezoneOffset(),new Date(year,6,1).getTimezoneOffset())
    return this.#wrap(dict(local(date,utc),true,true,true,dst))
  }
  get_date_string_from_system(utc=false){return dateText(this.#system(utc))}
  get_time_string_from_system(utc=false){return clockText(this.#system(utc))}
  get_datetime_string_from_system(utc=false,useSpace=false){return full(this.#system(utc),useSpace)}
  get_unix_time_from_system(){return this.#calendar()/1000}
  get_time_zone_from_system(){
    const bias=-new Date(this.#calendar()).getTimezoneOffset()||0
    let name='UTC'+this.get_offset_string_from_offset_minutes(bias)
    try{name=Intl.DateTimeFormat().resolvedOptions().timeZone||name}catch{/* mini-game without Intl */}
    return this.#wrap(new Map<string,number|string>([['bias',bias],['name',name]]))
  }
}
