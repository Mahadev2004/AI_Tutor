/** Lightweight acoustic mouth-shape estimator, not a phoneme recognizer. */
export type SpeechShape = { jaw: number; spread: number; round: number; teeth: number }
export const REST_SHAPE: SpeechShape = Object.freeze({jaw:0,spread:0,round:0,teeth:0})
const clamp=(n:number)=>Math.max(0,Math.min(1,n))
export function estimateSpeechShape(level:number,bins:Uint8Array,sampleRate:number,fftSize:number):SpeechShape {
  if (!Number.isFinite(level)||level<0.035||!bins.length||!(sampleRate>0)||!(fftSize>0)) return REST_SHAPE
  const band=(lo:number,hi:number)=>{
    const a=Math.max(1,Math.ceil(lo*fftSize/sampleRate)),b=Math.min(bins.length,Math.ceil(hi*fftSize/sampleRate))
    let sum=0;for(let i=a;i<b;i++)sum+=((bins[i]??0)/255)**2
    return sum/Math.max(1,b-a)
  }
  const low=band(150,850),mid=band(850,2200),high=band(2200,4000),sibilant=band(4000,7500)
  const total=low+mid+high+sibilant+0.00001
  const bright=clamp((mid+high)/total),hiss=clamp(sibilant/total*2.5),rounded=clamp((low/total-0.25)*1.8)
  // Compress loudness variation while retaining a wide articulation range.
  const energy=clamp((Math.sqrt(level)-.15)*1.75)
  const open=clamp((mid/total)*1.7)
  const spread=clamp(bright*1.45+hiss*.28)
  const round=clamp(rounded*1.3)*(1-hiss)
  return {jaw:clamp(energy*(.53+.65*open)*(1-.70*hiss)),spread,round,teeth:clamp(hiss+bright*.35)}

}
export function blendSpeechShape(from:SpeechShape,to:SpeechShape,dt:number):SpeechShape {
  const t=Math.max(0,Math.min(100,dt))
  const blend=(a:number,b:number)=>a+(b-a)*(1-Math.exp(-t/(b>a?26:38)))
  return {jaw:blend(from.jaw,to.jaw),spread:blend(from.spread,to.spread),round:blend(from.round,to.round),teeth:blend(from.teeth,to.teeth)}
}
