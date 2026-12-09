import test from 'node:test'
import assert from 'node:assert/strict'
import { portraitPose } from '../src/components/ai-companion/realistic-avatar.ts'
const shape={jaw:.7,spread:0,round:0,teeth:0}
test('portrait pose is playback gated and closes for pauses, silence and bilabials',()=>{
 assert.equal(portraitPose(shape,false),'rest')
 assert.equal(portraitPose(shape,true,true),'rest')
 assert.equal(portraitPose({...shape,jaw:0},true),'rest')
 assert.equal(portraitPose({...shape,jaw:NaN},true),'rest')
 assert.equal(portraitPose(shape,true),'open')
 assert.equal(portraitPose({...shape,jaw:.2},true),'slight')
})
test('portrait pose maps rounded, wide and teeth shapes',()=>{
 assert.equal(portraitPose({...shape,round:.9},true),'round')
 assert.equal(portraitPose({...shape,spread:.9},true),'wide')
 assert.equal(portraitPose({...shape,jaw:.2,teeth:.9},true),'teeth')
})
