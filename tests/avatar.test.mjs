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

import { VISEMES } from '../src/audio/phoneme-lip-sync.ts'
test('fifteen viseme targets have independent phonetic configurations',()=>{
 assert.equal(Object.keys(VISEMES).length,15)
 assert.equal(phoneShape('m').jaw,0)
 assert.ok(phoneShape('a').jaw>phoneShape('ə').jaw)
 assert.ok(phoneShape('i').spread>phoneShape('u').spread)
 assert.ok(phoneShape('u').round>phoneShape('o').round)
 assert.ok(phoneShape('f').teeth>phoneShape('k').teeth)
})
test('coarticulation interpolates adjacent phones without erasing bilabial contact',()=>{
 const t=new PhoneTimeline();t.add([{time:1,phone:'a'},{time:1.04,phone:'i'}],.98)
 const s=t.at(1.02);assert.ok(s.jaw<VISEMES.open.jaw&&s.jaw>VISEMES.wide.jaw)
 t.clear();t.add([{time:2,phone:'m'},{time:2.04,phone:'a'}],1.98);assert.equal(t.at(2).jaw,0)
})

import { warpPortrait, mouthGeometry, mouthRegion, cubicWeights, PHOTO_LANDMARKS, MAX_OPENING } from '../src/components/ai-companion/portrait-warp.ts'

// A synthetic portrait: flat skin with a band of lip colour across the lip seam.
const SKIN=[214,160,140],LIP=[176,96,104]
function portrait(size,landmark){
 const data=new Uint8ClampedArray(size*size*4),cx=landmark.x*size,seam=landmark.y*size,half=landmark.w*size
 for(let y=0;y<size;y++)for(let x=0;x<size;x++){const lip=Math.abs(x+.5-cx)<half&&Math.abs(y+.5-seam)<half*.45,c=lip?LIP:SKIN,i=(y*size+x)*4;data[i]=c[0];data[i+1]=c[1];data[i+2]=c[2];data[i+3]=255}
 return data
}
const brightness=(d,size,x,y)=>{const i=(Math.round(y)*size+Math.round(x))*4;return (d[i]+d[i+1]+d[i+2])/3}

test('photo lips are exactly the original at rest and during bilabial closure',()=>{
 for(const landmark of Object.values(PHOTO_LANDMARKS)){
  const src=portrait(168,landmark),out=new Uint8ClampedArray(src.length)
  warpPortrait(src,out,168,168,landmark,REST_SHAPE);assert.deepEqual(out,src)
  warpPortrait(src,out,168,168,landmark,VISEMES.bilabial);assert.deepEqual(out,src)
 }
})

test('an open mouth shows a drawn interior instead of stretched lip texture',()=>{
 const size=336,landmark=PHOTO_LANDMARKS.female,src=portrait(size,landmark),out=new Uint8ClampedArray(src.length)
 warpPortrait(src,out,size,size,landmark,VISEMES.open)
 const cx=landmark.x*size,seam=landmark.y*size,half=landmark.w*size
 // Old renderer: the gap kept lip brightness (smear). Now the centre of the gap is a dim cavity.
 let darkest=255;for(let y=seam-half*.3;y<=seam+half*.3;y++)darkest=Math.min(darkest,brightness(out,size,cx,y))
 assert.ok(darkest<(LIP[0]+LIP[1]+LIP[2])/3*.6,`cavity too bright: ${darkest}`)
 // Warm, not flat black: red stays above blue in the cavity.
 const i=(Math.round(seam+half*.12)*size+Math.round(cx))*4;assert.ok(out[i]>out[i+2])
 // The interior stays inside the lips: nothing changes far from the mouth.
 assert.deepEqual(out.slice(0,size*4*Math.floor(seam-half*1.3)),src.slice(0,size*4*Math.floor(seam-half*1.3)))
})

test('a barely parted mouth fades from the lip seam, never a hard dark line',()=>{
 const size=336,landmark=PHOTO_LANDMARKS.kore,src=portrait(size,landmark)
 const cx=landmark.x*size,seam=landmark.y*size,half=landmark.w*size,lip=(LIP[0]+LIP[1]+LIP[2])/3
 const darkest=jaw=>{const out=new Uint8ClampedArray(src.length);warpPortrait(src,out,size,size,landmark,{jaw,spread:.3,round:0,teeth:0});let m=255;for(let y=seam-half*.5;y<=seam+half*.5;y++)m=Math.min(m,brightness(out,size,cx,y));return m}
 assert.ok(darkest(.2)>lip*.9)
 // The cavity darkens gradually as the jaw opens; no sudden switch to a dark line.
 let previous=darkest(.1)
 for(let jaw=.15;jaw<=.6;jaw+=.05){const now=darkest(jaw);assert.ok(previous-now<35,`jump at jaw ${jaw.toFixed(2)}`);previous=now}
})

test('mouth shape follows the viseme: rounded is narrower, open is taller',()=>{
 const half=20
 assert.ok(mouthGeometry(VISEMES.rounded,half).width<mouthGeometry(VISEMES.wide,half).width)
 assert.ok(mouthGeometry(VISEMES.open,half).open>mouthGeometry(VISEMES.mid,half).open)
 for(const s of Object.values(VISEMES)){const g=mouthGeometry(s,half);assert.ok(g.open<=half*MAX_OPENING+1e-9);assert.ok(g.teeth>=0&&g.teeth<=1)}
 assert.equal(mouthGeometry(REST_SHAPE,half).open,0)
})

test('only the returned dirty region changes, so the canvas can redraw just the mouth',()=>{
 for(const [name,landmark] of Object.entries(PHOTO_LANDMARKS))for(const viseme of Object.values(VISEMES)){
  const size=168,src=portrait(size,landmark),out=new Uint8ClampedArray(src.length)
  const r=warpPortrait(src,out,size,size,landmark,viseme)
  assert.deepEqual(r,mouthRegion(size,size,landmark),name)
  assert.ok(r.x>=0&&r.y>=0&&r.x+r.width<=size&&r.y+r.height<=size)
  for(let y=0;y<size;y++)for(let x=0;x<size;x++){if(x>=r.x&&x<r.x+r.width&&y>=r.y&&y<r.y+r.height)continue;const i=(y*size+x)*4;if(out[i]!==src[i]||out[i+1]!==src[i+1]||out[i+2]!==src[i+2]||out[i+3]!==src[i+3])assert.fail(`${name} changed pixel outside region at ${x},${y}`)}
 }
})

test('bounded cubic interpolation weights sum to one',()=>{
 for(const t of [0,.1,.25,.5,.75,.99,1])assert.ok(Math.abs(cubicWeights(t).reduce((a,b)=>a+b,0)-1)<1e-10)
})
