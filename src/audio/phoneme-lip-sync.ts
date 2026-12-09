import { REST_SHAPE, type SpeechShape } from './speech-shape'
export type PhoneFrame = {time:number;phone:string}
export const VISEMES = {
 rest:{jaw:0,spread:0,round:0,teeth:0},
 bilabial:{jaw:0,spread:.1,round:.1,teeth:0},
 labiodental:{jaw:.22,spread:.40,round:0,teeth:.95},
 dental:{jaw:.24,spread:.50,round:0,teeth:.65},
 sibilant:{jaw:.15,spread:.65,round:0,teeth:.85},
 postalveolar:{jaw:.30,spread:.20,round:.48,teeth:.35},
 retroflex:{jaw:.32,spread:.34,round:.08,teeth:.48},
 velar:{jaw:.45,spread:.20,round:.10,teeth:.10},
 rhotic:{jaw:.35,spread:.15,round:.38,teeth:.15},
 open:{jaw:.95,spread:.35,round:.04,teeth:.12},
 mid:{jaw:.60,spread:.40,round:.05,teeth:.20},
 wide:{jaw:.42,spread:.95,round:0,teeth:.35},
 rounded:{jaw:.60,spread:0,round:.85,teeth:.05},
 pursed:{jaw:.27,spread:0,round:1,teeth:0},
 schwa:{jaw:.37,spread:.22,round:.10,teeth:.08}
} satisfies Record<string,SpeechShape>
export function phoneShape(phone:string):SpeechShape | undefined {
 const p=phone.normalize('NFD').replace(/[\u0300-\u036fːˑʰʷʲˈˌ]/gu,'')
 if(!p||p.startsWith('<')||p==='|')return undefined
 if(/^[pbm]/u.test(p))return VISEMES.bilabial
 if(/^[fvʋ]/u.test(p))return VISEMES.labiodental
 if(/^[uʊwɯ]/u.test(p))return VISEMES.pursed
 if(/^[oɔ]/u.test(p))return VISEMES.rounded
 if(/^[iɪj]/u.test(p))return VISEMES.wide
 if(/^[eɛæ]/u.test(p))return VISEMES.mid
 if(/^[aɑɐʌɒ]/u.test(p))return VISEMES.open
 if(/^[əɜ]/u.test(p))return VISEMES.schwa
 if(/^[sz]/u.test(p))return VISEMES.sibilant
 if(/^[ʃʒɕʑ]/u.test(p))return VISEMES.postalveolar
 if(/^[ʈɖɳɭɽ]/u.test(p))return VISEMES.retroflex
 if(/^[tdnθðlɲ]/u.test(p))return VISEMES.dental
 if(/^[rɾɹ]/u.test(p))return VISEMES.rhotic
 if(/^[kgɡŋxɣhɦq]/u.test(p))return VISEMES.velar
 return undefined
}
/** Absolute AudioContext time; never replay late inference or extrapolate indefinitely. */
export class PhoneTimeline {
 private frames:PhoneFrame[]=[]
 add(frames:PhoneFrame[],now:number){
  this.frames=this.frames.filter(f=>f.time>=now-.08)
  this.frames.push(...frames.filter(f=>Number.isFinite(f.time)&&f.time>=now-.04&&f.time<=now+30&&typeof f.phone==='string'))
  this.frames.sort((a,b)=>a.time-b.time);this.frames=this.frames.slice(0,1800)
 }
 at(now:number):SpeechShape|undefined {
  while(this.frames.length>1&&this.frames[1]!.time<now-.08)this.frames.shift()
  let before:PhoneFrame|undefined,after:PhoneFrame|undefined
  for(const f of this.frames){if(f.time<=now)before=f;else{after=f;break}}
  const a=before&&now-before.time<=.07?phoneShape(before.phone):undefined
  const b=after&&after.time-now<=.055?phoneShape(after.phone):undefined
  if(!a)return b
  if(!b||!before||!after||after.time-before.time>.075)return a
  // Preserve closure of P/B/M; don't blend away the contact frame.
  if(a.jaw===0||b.jaw===0)return now-before.time<after.time-now?a:b
  const t=Math.max(0,Math.min(1,(now-before.time)/(after.time-before.time)))
  return {jaw:a.jaw+(b.jaw-a.jaw)*t,spread:a.spread+(b.spread-a.spread)*t,round:a.round+(b.round-a.round)*t,teeth:a.teeth+(b.teeth-a.teeth)*t}
 }
 clear(){this.frames=[]}
}
/** Only enable explicitly for research. No model downloads in normal sessions. */
export function experimentalPhonesEnabled(){
 try{return typeof window!=='undefined'&&new URL(window.location.href).searchParams.get('phonemeLipSync')==='1'}catch{return false}
}
export class PhoneRecognizer {
 private worker:Worker|null=null
 private ready=false
 private pending=false
 private epoch=0
 private chunks:Float32Array[]=[]
 private count=0
 private startTime=0
 private rate=0
 timeline=new PhoneTimeline()
 constructor(private clock:()=>number){
  if(!experimentalPhonesEnabled()||typeof Worker==='undefined')return
  try{
   const w=new Worker('/audio/phoneme-worker.mjs',{type:'module'})
   this.worker=w
   w.onmessage=e=>{
    if(w!==this.worker)return
    if(e.data?.type==='ready'){this.ready=true;return}
    if(e.data?.type==='error'){this.dispose();return}
    if(e.data?.type==='result'){this.pending=false;if(e.data.epoch===this.epoch&&Array.isArray(e.data.frames))this.timeline.add(e.data.frames,this.clock())}
   }
   w.onerror=()=>this.dispose()
  }catch{this.dispose()}
 }
 enqueue(samples:Float32Array,rate:number,when:number){
  if(!this.ready||!this.worker||!samples.length||!(rate>0))return
  if(this.count&&(this.rate!==rate||Math.abs(when-(this.startTime+this.count/this.rate))>.04)){this.chunks=[];this.count=0}
  if(!this.count){this.startTime=when;this.rate=rate}
  this.chunks.push(samples);this.count+=samples.length
  if(this.count<rate*.7)return
  // One in-flight job maximum. Drop rather than grow a delayed inference queue.
  if(this.pending||this.count>rate*2){this.chunks=[];this.count=0;return}
  const pcm=new Float32Array(this.count);let i=0
  for(const chunk of this.chunks){pcm.set(chunk,i);i+=chunk.length}
  this.chunks=[];this.count=0;this.pending=true
  try{this.worker.postMessage({pcm,rate,start:this.startTime,epoch:this.epoch},[pcm.buffer])}catch{this.dispose()}
 }
 reset(){this.epoch++;this.timeline.clear();this.chunks=[];this.count=0}
 dispose(){this.reset();this.worker?.terminate();this.worker=null;this.ready=false;this.pending=false}
}
