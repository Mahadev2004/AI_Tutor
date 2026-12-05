import test from 'node:test'
import assert from 'node:assert/strict'
import { toneForMinutes, toneForActiveSeconds, resolveQuestionTone, validActiveSeconds } from '../server/tone.mjs'
import { buildLiveSetup, parseClientMessage, attachLiveSession } from '../server/live.mjs'
import { EventEmitter } from 'node:events'

test('soft under 5, moderate through 15, strict after 15 minutes', () => {
  for (const [seconds,style] of [[0,'soft'],[299,'soft'],[300,'moderate'],[900,'moderate'],[901,'strict']]) {
    assert.equal(toneForActiveSeconds(seconds),style)
    assert.equal(resolveQuestionTone(null,'u','q',seconds).style,style)
  }
  assert.equal(toneForMinutes(15),'moderate')
  for (const value of [-1,1.2,21601,Infinity,'300',null]) assert.equal(validActiveSeconds(value),false)
})
test('only bounded activity metadata is accepted', () => {
  assert.deepEqual(parseClientMessage(JSON.stringify({type:'question_activity',activeSeconds:901})),{type:'question_activity',activeSeconds:901})
  for (const value of [-1,21601,'901']) assert.throws(()=>parseClientMessage(JSON.stringify({type:'question_activity',activeSeconds:value})))
  assert.throws(()=>parseClientMessage(JSON.stringify({type:'question_activity',activeSeconds:1,voice:'Kore'})))
})
test('adaptive tool keeps configured voice identity unchanged', () => {
  const setup = buildLiveSetup({model:'gemini-3.8-live',voice:'Charon',systemInstruction:'x',adaptiveTone:true,toneTool:true}).setup
  assert.equal(setup.generationConfig.speechConfig.voiceConfig.prebuiltVoiceConfig.voiceName,'Charon')
  assert.ok(setup.tools[0].functionDeclarations.some(t=>t.name==='get_teaching_tone'))
  assert.match(setup.systemInstruction.parts[0].text,/once before each genuine learner response/)
})
test('same upstream voice session reads updated attitude from question activity', async () => {
  class Socket extends EventEmitter { readyState=1; bufferedAmount=0; sent=[]; send(value){this.sent.push(JSON.parse(value))} close(){this.readyState=3} terminate(){this.readyState=3} }
  const client=new Socket(); const upstream=new Socket()
  const session=attachLiveSession(client,{apiKey:'k',model:'gemini-3.8-live',voice:'Charon',systemInstruction:'x',initialActiveSeconds:299,getTeachingTone:toneForActiveSeconds,cost:{toneTool:true},getProgress:()=>({}),onTranscript:()=>({id:'m'}),upstreamFactory:()=>upstream})
  upstream.emit('open')
  const provider=async event=>{upstream.emit('message',JSON.stringify(event));await new Promise(r=>setTimeout(r,5))}
  await provider({setupComplete:{}})
  for (const [seconds,expected] of [[299,'soft'],[300,'moderate'],[901,'strict']]) {
    client.emit('message',JSON.stringify({type:'question_activity',activeSeconds:seconds}),false)
    await provider({toolCall:{functionCalls:[{id:'tone-'+seconds,name:'get_teaching_tone',args:{}}]}})
    assert.equal(upstream.sent.filter(e=>e.toolResponse).at(-1).toolResponse.functionResponses[0].response.teachingTone,expected)
  }
  assert.equal(upstream.sent.filter(e=>e.setup).length,1)
  assert.equal(upstream.sent.find(e=>e.setup).setup.generationConfig.speechConfig.voiceConfig.prebuiltVoiceConfig.voiceName,'Charon')
  await session.close('ended')
})
