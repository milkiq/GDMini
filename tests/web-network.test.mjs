import test from 'node:test'
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {once} from 'node:events'
import {HTTPClient,HTTPRequest,WebSocketPeer,Node,SceneTree,packedType,utf8String,utf8Bytes,markPacked,
        hexEncode,base64Decode,base64Encode,writeBinary,readBinary,byteWidths,packedBytes,
        variantWrite,variantPushBack,copyArrayType} from '@gdmini/engine2d'
import {networkPort} from '../hosts/network.mjs'

function scene(network){
  const root=new Node(),tree=new SceneTree(60,{network}),request=new HTTPRequest(),events=[]
  root.add_child(request)
  tree.mount(root)
  request.request_completed.connect((...args)=>events.push(args))
  return {request,tree,root,events}
}
const address='https://example.invalid/api'
const ok={result:0,status:200,headers:['A: b'],data:Uint8Array.of(0,128,255)}

test('packed binary aliases, Unicode and numeric encodings use no host codecs',()=>{
  for(const s of ['','abc','新游戏🏝️','🐱'.repeat(4096)+'x','\u0301\u20ac']){
    const a=utf8Bytes(s)
    assert.equal(packedType(a),29)
    assert.deepEqual(a,[...Buffer.from(s)])
    assert.equal(utf8String(a),s)
    assert.equal(base64Encode(a),Buffer.from(s).toString('base64'))
    assert.deepEqual(base64Decode(base64Encode(a)),a)
  }
  assert.deepEqual(base64Decode('a==="'),[])
  assert.equal(utf8String([239,187,191,65,0,66]),'A')
  assert.throws(()=>utf8String([0xc0,0x80],true),/Invalid UTF/)
  const bytes=packedBytes([0,-1,256])
  variantWrite(bytes,-2,510)
  variantPushBack(bytes,257)
  assert.deepEqual(bytes,[0,254,0,1])
  assert.equal(packedType(copyArrayType(bytes,[])),29)
  for(const [kind,value] of Object.entries({u8:173,s8:-55,u16:65002,s16:-1665,u32:4026531840,s32:-1500000,
    u64:2**52+255,s64:-(2**51)-1,half:1.125,float:-75.5,double:Math.PI})){
    const little=new Uint8Array(byteWidths[kind]+2),big=little.slice()
    writeBinary(little,1,value,kind)
    writeBinary(big,1,value,kind,false)
    assert.equal(readBinary(little,1,kind),value,kind)
    assert.equal(readBinary(big,1,kind,false),value,kind)
    assert.deepEqual(big,little.reverse())
    assert.equal(readBinary(big,3,kind),0)
  }
  assert.throws(()=>readBinary([0,0,0,0,0,0,32,0],0,'s64'),/exact JS/)
})

test('HTTPRequest cancellation and removal invalidate pending callbacks, including same-frame restarts',()=>{
  const jobs=[]
  const {root,tree,request:r,events}=scene({request(info,complete,progress){
    const job={info,complete,progress};jobs.push(job)
    return ()=>job.cancelled=true
  }})
  assert.equal(new HTTPRequest().request(address),3)
  assert.equal(scene({}).request.request(address),2)
  for(const url of ['file:///secret','https://','ftp://wrong','http://x:99999','https://x\\a','https://user:pass@x'])
    assert.equal(r.request(url),31,url)
  assert.equal(r.request(address,['X-Token: a\r\nInjected: y']),31)
  assert.equal(r.request(address,[],6),2)
  assert.equal(r.request(address),0)
  assert.equal(r.request(address),44)
  jobs[0].progress(35)
  assert.equal(r.get_downloaded_bytes(),35)
  jobs[0].complete(ok)
  r.cancel_request()
  assert.ok(jobs[0].cancelled)
  assert.equal(r.request(address),0)
  jobs[0].complete(ok);jobs[0].progress(99)
  assert.equal(r.get_downloaded_bytes(),0)
  tree.process(1/60)
  assert.equal(events.length,0)
  jobs[1].complete(ok)
  root.remove_child(r);root.add_child(r)
  tree.process(1/60)
  assert.ok(jobs[1].cancelled)
  assert.equal(events.length,0)
  r.body_size_limit=2
  assert.equal(r.request(address),0)
  jobs[2].complete(ok)
  tree.process(1/60)
  assert.deepEqual(events[0],[7,200,['A: b'],[]])
  assert.equal(packedType(events[0][2]),34)
  assert.equal(packedType(events[0][3]),29)
})

test('HTTPClient matches the Web poll, consuming headers and chunk contract',()=>{
  let deliver
  const c=new HTTPClient({request(info,done){
    assert.equal(info.url,'https://example.invalid:8443/hello?A=2')
    deliver=done
    return ()=>{}
  }})
  assert.equal(c.poll(),3)
  assert.equal(c.connect_to_host('https://example.invalid',8443),0)
  assert.equal(c.get_status(),1)
  c.poll();assert.equal(c.get_status(),3)
  c.poll();assert.equal(c.get_status(),5)
  assert.equal(c.request(0,'relative',[]),31)
  assert.equal(c.request(0,'/hello?A=2',[]),0)
  assert.equal(c.get_status(),6)
  deliver(ok)
  assert.equal(c.get_status(),6)
  assert.equal(c.poll(),0)
  assert.equal(c.get_status(),7)
  assert.equal(c.has_response(),true)
  assert.equal(c.get_response_code(),200)
  assert.deepEqual(c.get_response_headers_as_dictionary(),new Map([['A','b']]))
  assert.equal(c.has_response(),false)
  assert.equal(c.get_response_body_length(),-1)
  c.set_read_chunk_size(2)
  assert.deepEqual(c.read_response_body_chunk(),[0,128])
  assert.deepEqual(c.read_response_body_chunk(),[255])
  assert.equal(c.get_status(),0)
  c.close()
  assert.equal(c.get_response_code(),0)
})

test('browser fetch transport uses actual local HTTP response codes, timeouts, limits and binary payloads',async t=>{
  const server=createServer(async(req,res)=>{
    if(req.url==='/wait')return
    if(req.url==='/redirect'){res.writeHead(302,{location:'/ok'});res.end();return}
    const data=[]
    for await(const chunk of req)data.push(chunk)
    res.writeHead(418,{'Content-Type':'application/octet-stream','X-Mode':req.method})
    res.write(Buffer.of(255,0))
    res.end(Buffer.concat(data))
  })
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  t.after(()=>{server.closeAllConnections?.();server.close()})
  const port=networkPort()
  t.after(()=>port.dispose())
  const base='http://127.0.0.1:'+server.address().port
  const {tree,request:r,events}=scene(port)
  async function send(path){
    assert.equal(r.request_raw(base+path,['X-Test: network'],2,[195,186]),0)
    const start=Date.now()
    while(!events.length&&Date.now()-start<3000){
      await new Promise(resolve=>setTimeout(resolve,5))
      tree.process(1/60)
    }
    assert.equal(events.length,1)
    return events.shift()
  }
  const [result,code,headers,data]=await send('/ok')
  assert.deepEqual([result,code,hexEncode(data)],[0,418,'ff00c3ba'])
  assert.ok(headers.includes('x-mode: POST'))
  r.body_size_limit=3
  assert.equal((await send('/ok'))[0],7)
  r.max_redirects=0
  assert.equal((await send('/redirect'))[0],12)
  r.timeout=.03
  assert.equal((await send('/wait'))[0],13)
})

test('SocketTask queues text and binary independently, enforces limits and ignores late events',()=>{
  const callbacks=[],sent=[]
  const port=networkPort({connectSocket(){
    const e={}
    callbacks.push(e)
    return {onOpen:f=>e.open=f,onMessage:f=>e.message=f,onError:f=>e.error=f,onClose:f=>e.close=f,
      send:({data})=>sent.push(data),close:({code,reason})=>{e.request={code,reason}}}
  }})
  const peer=new WebSocketPeer(port)
  const url='wss://example.invalid/room'
  assert.equal(peer.connect_to_url(address),31)
  assert.equal(peer.get_ready_state(),3)
  assert.equal(peer.connect_to_url(url),0)
  assert.equal(peer.connect_to_url(url),22)
  assert.equal(peer.get_ready_state(),0)
  const first=callbacks[0]
  first.open({protocol:'v1'})
  peer.poll()
  assert.equal(peer.get_selected_protocol(),'v1')
  peer.max_queued_packets=2
  first.message({data:'好'})
  first.message({data:Uint8Array.of(254,2).buffer})
  first.message({data:'dropped'})
  assert.equal(peer.get_available_packet_count(),2)
  assert.equal(utf8String(peer.get_packet()),'好')
  assert.equal(peer.was_string_packet(),true)
  assert.deepEqual(peer.get_packet(),[254,2])
  assert.equal(peer.was_string_packet(),false)
  peer.outbound_buffer_size=2
  assert.equal(peer.send_text('好'),6)
  assert.equal(peer.send([254],0),30)
  assert.equal(peer.send_text('ok'),0)
  assert.equal(peer.send([255,128]),0)
  assert.equal(sent[0],'ok')
  assert.deepEqual([...new Uint8Array(sent[1])],[255,128])
  peer.close(1000,'bye')
  assert.equal(peer.get_ready_state(),2)
  first.close(first.request)
  assert.equal(peer.get_close_code(),1000)
  assert.equal(peer.connect_to_url(url),0)
  callbacks[1].open({})
  first.message({data:'stale'});first.error()
  assert.equal(peer.get_ready_state(),1)
  assert.equal(peer.get_available_packet_count(),0)
  port.dispose()
  assert.equal(peer.get_ready_state(),3)
})
