import test from 'node:test'
import assert from 'node:assert/strict'
import {ResourceUID} from '../dist/resource-uid.js'

const first='uid://cabcdefghijka',second='uid://cabcdefghijkb'
const records=[[first,'res://a.tscn'],[second,'res://b.tscn']]

test('ResourceUID strings remain lossless without a host BigInt',()=>{
  const native=globalThis.BigInt
  try{
    globalThis.BigInt=undefined
    const uid=new ResourceUID(records)
    assert.equal(uid.path_to_uid('foo/../a.tscn'),first)
    assert.equal(uid.ensure_path(second),'res://b.tscn')
    assert.equal(uid.uid_to_path(first),'res://a.tscn')
    assert.equal(uid.ensure_path('uid://unknown'),'')
    assert.equal(uid.path_to_uid('res://unlinked.tscn'),'res://unlinked.tscn')
    assert.equal(uid.path_to_uid('user://a.tscn'),'user://a.tscn')
    assert.equal(uid.id_to_text(uid.text_to_id('uid://small')),'uid://small')
    assert.throws(()=>uid.text_to_id(first),/BigInt/)
  }finally{globalThis.BigInt=native}
})

test('ResourceUID preserves all 63 bits without shared project state',()=>{
  const uid=new ResourceUID(records),other=new ResourceUID([[first,'res://other.tscn']])
  const a=uid.text_to_id(first),b=uid.text_to_id(second)
  assert.equal(b-a,1n)
  assert.equal(uid.get_id_path(a),'res://a.tscn')
  assert.equal(other.get_id_path(a),'res://other.tscn')
  assert.equal(other.has_id(b),false)
  assert.equal(uid.get_id_path(b),'res://b.tscn')
  assert.equal(uid.get_resource_uid('b.tscn'),b)
  assert.equal(uid.id_to_text(9223372036854775807n),'uid://d4n4ub6itg400')
  for(const n of [0,1,33,34,4294967295,4294967296,Number.MAX_SAFE_INTEGER,9007199254740992n,9223372036854775807n]){
    assert.equal(uid.text_to_id(uid.id_to_text(n)),n)
  }
  assert.throws(()=>uid.id_to_text(Number(b)),/Inexact/)
  assert.equal(uid.text_to_id('uid://<invalid>'),-1)
})
