import test from 'node:test'
import assert from 'node:assert/strict'
import { NearVoiceGate } from '../src/audio/near-voice-gate.ts'
const pcm=amplitude=>Int16Array.from({length:1600},(_,i)=>Math.round(amplitude*32767*Math.sin(i*.2))).buffer
const silent=b=>new Int16Array(b).every(v=>v===0)
test('distant low-energy audio does not interrupt; strong nearby voice passes',()=>{
 const g=new NearVoiceGate()
 assert.ok(silent(g.filter(pcm(.008),true)))
 assert.ok(!silent(g.filter(pcm(.10),true)))
})
test('manual microphone override preserves quiet speech',()=>{
 const g=new NearVoiceGate()
 assert.ok(!silent(g.filter(pcm(.008),true,true)))
})
