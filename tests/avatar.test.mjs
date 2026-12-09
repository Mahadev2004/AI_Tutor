import test from 'node:test'
import assert from 'node:assert/strict'
import { avatarMouthPose, avatarVariant } from '../src/components/ai-companion/avatar-mouth.ts'

test('Cly mouth has three output-driven poses, never a canned loop', () => {
  assert.equal(avatarMouthPose(0, true), 'closed')
  assert.equal(avatarMouthPose(0.03, true), 'closed')
  assert.equal(avatarMouthPose(0.12, true), 'slight')
  assert.equal(avatarMouthPose(0.6, true), 'open')
  assert.equal(avatarMouthPose(1, false), 'closed')
  assert.equal(avatarMouthPose(1, true, true), 'closed')
  assert.equal(avatarMouthPose(NaN, true), 'closed')
})
test('each configured voice has its own approved avatar', () => {
  assert.equal(avatarVariant(), 'female')
  assert.equal(avatarVariant('Achernar'), 'female')
  assert.equal(avatarVariant('Charon'), 'charon')
  assert.equal(avatarVariant('Puck'), 'kore')
})

import { estimateSpeechShape, blendSpeechShape, REST_SHAPE } from '../src/audio/speech-shape.ts'
test('acoustic lip sync distinguishes spectral shapes and returns to rest',()=>{
 const low=new Uint8Array(256),high=new Uint8Array(256);low.fill(220,4,16);high.fill(220,90,150)
 const a=estimateSpeechShape(.5,low,24000,512),b=estimateSpeechShape(.5,high,24000,512)
 assert.ok(a.round>b.round);assert.ok(b.teeth>a.teeth);assert.ok(a.jaw>b.jaw)
 assert.deepEqual(estimateSpeechShape(0,high,24000,512),REST_SHAPE)
 const step=blendSpeechShape(REST_SHAPE,a,16);assert.ok(step.jaw>0&&step.jaw<a.jaw)
 assert.ok(blendSpeechShape(a,REST_SHAPE,50).jaw<a.jaw)
})

import { phoneShape, PhoneTimeline } from '../src/audio/phoneme-lip-sync.ts'
test('IPA visemes cover bilabial, rounded, dental and retroflex sounds',()=>{
 assert.equal(phoneShape('m')?.jaw,0);assert.equal(phoneShape('pʰ')?.jaw,0);assert.ok(phoneShape('uː').round>.8);assert.ok(phoneShape('i').spread>.8);assert.ok(phoneShape('ʈʰ').teeth>.4);assert.equal(phoneShape('<pad>'),undefined)
})
test('phoneme timeline ignores stale results and clears on interrupt',()=>{
 const t=new PhoneTimeline();t.add([{time:1,phone:'p'},{time:2,phone:'u'}],1.8);assert.equal(t.at(1),undefined);assert.ok(t.at(2).round>.8);t.clear();assert.equal(t.at(2),undefined)
})

import { REALISTIC_AVATAR_IMAGES } from '../src/components/ai-companion/realistic-avatar-images.ts'
test('each configured voice has a distinct bundled photographic WebP',()=>{
 const sources=['Achernar','Puck','Charon'].map(voice=>REALISTIC_AVATAR_IMAGES[avatarVariant(voice)])
 assert.equal(new Set(sources).size,3)
 for(const source of sources){assert.ok(source.startsWith('data:image/webp;base64,'));const bytes=Buffer.from(source.split(',')[1],'base64');assert.equal(bytes.toString('ascii',0,4),'RIFF');assert.equal(bytes.toString('ascii',8,12),'WEBP');assert.equal(bytes.readUInt32LE(4)+8,bytes.length)}
})

import { mouthDisplacement, warpPortrait, PHOTO_LANDMARKS } from '../src/components/ai-companion/portrait-warp.ts'
test('photo warp is exactly identity at rest and outside the lip region',()=>{
 const original=Uint8ClampedArray.from({length:32*32*4},(_,i)=>i%251),out=new Uint8ClampedArray(original.length)
 warpPortrait(original,out,32,32,PHOTO_LANDMARKS.female,REST_SHAPE);assert.deepEqual(out,original)
 const talking={jaw:.9,spread:.8,round:0,teeth:0};assert.deepEqual(mouthDisplacement(1,.1,talking),[0,0]);assert.deepEqual(mouthDisplacement(.1,-1,talking),[0,0]);assert.ok(mouthDisplacement(.2,.4,talking)[1]<0)
 warpPortrait(original,out,32,32,PHOTO_LANDMARKS.female,talking);assert.notDeepEqual(out,original);assert.deepEqual(out.slice(0,128),original.slice(0,128))
})

import { VISEMES } from '../src/audio/phoneme-lip-sync.ts'
test('fifteen viseme targets have independent phonetic configurations',()=>{
 assert.equal(Object.keys(VISEMES).length,15)
 assert.equal(phoneShape('m').jaw,0)
 assert.ok(phoneShape('a').jaw>phoneShape('ə').jaw)
 assert.ok(phoneShape('i').spread>phoneShape('u').spread)
 assert.ok(phoneShape('u').round>phoneShape('o').round)
 assert.ok(phoneShape('f').teeth>phoneShape('k').teeth)
 assert.ok(mouthDisplacement(.4,.1,VISEMES.wide)[0]<0)
 assert.ok(mouthDisplacement(.4,.1,VISEMES.pursed)[0]>0)
 assert.ok(mouthDisplacement(0,-.35,VISEMES.open)[1]>0)
 assert.ok(mouthDisplacement(0,.35,VISEMES.open)[1]<0)
})
test('coarticulation interpolates adjacent phones without erasing bilabial contact',()=>{
 const t=new PhoneTimeline();t.add([{time:1,phone:'a'},{time:1.04,phone:'i'}],.98)
 const s=t.at(1.02);assert.ok(s.jaw<VISEMES.open.jaw&&s.jaw>VISEMES.wide.jaw)
 t.clear();t.add([{time:2,phone:'m'},{time:2.04,phone:'a'}],1.98);assert.equal(t.at(2).jaw,0)
})

test('calibrated portrait displacement avoids exaggerated stretch',()=>{
 for(const s of Object.values(VISEMES))for(let x=-.95;x<=.95;x+=.1)for(let y=-.95;y<=.95;y+=.1){const [dx,dy]=mouthDisplacement(x,y,s);assert.ok(Math.abs(dx)<.15);assert.ok(Math.abs(dy)<.40)}
})

import { MOTION_GAIN, cubicWeights } from '../src/components/ai-companion/portrait-warp.ts'
test('68 percent motion and bounded cubic interpolation preserve constant texture',()=>{
 assert.equal(MOTION_GAIN,.68)
 for(const t of [0,.1,.25,.5,.75,.99,1])assert.ok(Math.abs(cubicWeights(t).reduce((a,b)=>a+b,0)-1)<1e-10)
 const src=new Uint8ClampedArray(64*64*4).fill(137),dst=new Uint8ClampedArray(src.length)
 warpPortrait(src,dst,64,64,PHOTO_LANDMARKS.female,VISEMES.open);assert.deepEqual(dst,src)
})
