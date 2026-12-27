export type RequestInfo={
  url:string
  method:string
  headers:[string,string][]
  data:Uint8Array
  timeoutMs:number
  limit:number
  /** Browsers can either follow all redirects or disallow them. */
  followRedirects:boolean
}
export type ResponseInfo={
  /** A Godot HTTPRequest.Result. Non-2xx HTTP responses are still SUCCESS. */
  result:number
  status:number
  headers:string[]
  data:Uint8Array
}
export type SocketEvents={
  open(protocol:string):void
  message(data:Uint8Array|string):void
  close(code:number,reason:string):void
  error():void
}
export type SocketConnection={
  send(data:Uint8Array|string):boolean
  buffered():number
  close(code:number,reason:string):void
  /** Release listeners even when the host never acknowledges a close. */
  abort?():void
}
export type IceServer={urls:string[],username?:string,credential?:string}
export type PeerConfig={iceServers?:IceServer[],iceTransportPolicy?:'all'|'relay'}
export type ChannelConfig={
  negotiated?:boolean,id?:number,ordered?:boolean,protocol?:string,
  maxPacketLifeTime?:number,maxRetransmits?:number
}
/** Only the data-channel subset is exposed. Native peers and tracks stay in the host. */
export interface DataLink {
  readonly label:string
  readonly protocol:string
  readonly id:number
  readonly ordered:boolean
  readonly negotiated:boolean
  readonly maxPacketLifeTime:number
  readonly maxRetransmits:number
  readonly state:number
  readonly buffered:number
  listen(message:(value:string|Uint8Array)=>void,closed:()=>void):void
  send(value:string|Uint8Array):boolean
  close():void
}
export type PeerEvents={
  session(type:string,sdp:string):void
  candidate(media:string,index:number,candidate:string):void
  channel(link:DataLink):void
  closed(failed:boolean):void
}
export interface PeerConnection {
  readonly state:number
  readonly gathering:number
  readonly signaling:number
  channel(label:string,config:ChannelConfig):DataLink|null
  offer():void
  local(type:string,sdp:string):void
  remote(type:string,sdp:string):void
  candidate(media:string,index:number,candidate:string):void
  close():void
}
/** Each game receives its own network bridge. An omitted method disables that transport. */
export interface NetworkPort {
  request?(info:RequestInfo,complete:(response:ResponseInfo)=>void,progress:(bytes:number)=>void):()=>void
  connect?(url:string,protocols:string[],events:SocketEvents):SocketConnection
  rtc?(config:PeerConfig,events:PeerEvents):PeerConnection
  dispose?():void
}
