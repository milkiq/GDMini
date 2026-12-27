// pako 3 ships Uint8Array<ArrayBuffer> types, which require TypeScript 5.7.
// Keep the SDK's TS 5.5 type check active with the byte-only zlib API we use.
export class ZStream {
  input: Uint8Array
  avail_in: number
  output: Uint8Array
  avail_out: number
  next_out: number
}
export function zlibInflateInit2(stream:ZStream,windowBits:number):number
export function zlibInflate(stream:ZStream,flush:0):number
export function zlibInflateEnd(stream:ZStream):number
export function zlibDeflateInit2(stream:ZStream,level:number,method:8,windowBits:number,
                                memLevel:8,strategy:0,legacyHash:boolean):number
export function zlibDeflate(stream:ZStream,flush:4):number
export function zlibDeflateEnd(stream:ZStream):number
