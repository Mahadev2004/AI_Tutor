import test from 'node:test'
import assert from 'node:assert/strict'
import { normalizeVisual, sanitizeVisuals, visualFence, SHOW_VISUAL_KEYS, VISUAL_LIMITS } from '../server/visuals.mjs'
const q = { stem: 'A mixture contains 60 L acid and 140 L water.' }
const table = { type: 'table', columns: ['Name','Day'], rows: [['A','?'],['B','Tue']], active: [{row:1,col:1}] }
const arrangement = {type:'arrangement',layout:'circle',items:[{label:'A'},{label:'?',active:true}]}
const ratio = {type:'ratio',unit:'L',groups:[{label:'Before',parts:[{label:'Acid',value:60},{label:'Water',value:140}]}]}
const equation = {type:'equation',terms:[{label:'a +'},{label:'b − c',active:true}]}
test('table keeps unknown cells and checked zero-based positions',()=>{
  assert.deepEqual(normalizeVisual(table,q),table)
  assert.equal(normalizeVisual({...table,active:[{row:2,col:0}]},q),null)
  assert.equal(normalizeVisual({...table,rows:[['A']]},q),null)
})
test('arrangements preserve order and active state',()=>{
  assert.deepEqual(normalizeVisual(arrangement,q),arrangement)
  assert.equal(normalizeVisual({...arrangement,items:[]},q),null)
})
test('ratios preserve quantities and reject impossible bars',()=>{
  assert.deepEqual(normalizeVisual(ratio,q),ratio)
  for(const value of [-1,NaN,Infinity]) assert.equal(normalizeVisual({type:'ratio',groups:[{label:'Bad',parts:[{label:'A',value}]}]},q),null)
  assert.equal(normalizeVisual({type:'ratio',groups:[{label:'Empty',parts:[{label:'A',value:0}]}]},q),null)
})
test('equation requires an active fragment and strips markup',()=>{
  assert.deepEqual(normalizeVisual(equation,q),equation)
  assert.equal(normalizeVisual({...equation,terms:[{label:'x'}]},q),null)
  assert.equal(normalizeVisual({type:'equation',terms:[{label:'<x>',active:true}]},q).terms[0].label,'x')
})
test('new visuals share the existing reply budget and hint restriction',()=>{
  const answer=[table,arrangement,ratio,equation].map(visualFence).join('\n\n')
  assert.equal((sanitizeVisuals(answer,q).match(/cly-visual/g)||[]).length,VISUAL_LIMITS.perReply)
  assert.equal(sanitizeVisuals(answer,{...q,mode:'hint'}),'')
  assert.ok(sanitizeVisuals(visualFence({type:'highlight',quote:'60 L acid'}),{...q,mode:'hint'}).includes('60 L acid'))
  for(const key of ['rows','columns','active','items','groups','terms']) assert.ok(SHOW_VISUAL_KEYS.includes(key))
})
