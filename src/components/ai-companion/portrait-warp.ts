import type { SpeechShape } from '../../audio/speech-shape'
export const PHOTO_LANDMARKS={female:{x:.498,y:.532,w:.106},kore:{x:.493,y:.566,w:.132},charon:{x:.499,y:.580,w:.125}} as const
const clamp=(v:number,min:number,max:number)=>Math.max(min,Math.min(max,v))
const smooth=(v:number)=>{const t=clamp(v,0,1);return t*t*(3-2*t)}
export function mouthDisplacement(x:number,y:number,shape:SpeechShape):[number,number] {
 const jaw=clamp(Number.isFinite(shape.jaw)?shape.jaw:0,0,1)
 if(jaw<.035||Math.abs(x)>=1||Math.abs(y)>=1)return [0,0]
 const envelope=(1-smooth(Math.abs(x)))*(1-smooth(Math.abs(y)))
 const spread=clamp(shape.spread,0,1),round=clamp(shape.round,0,1),teeth=clamp(shape.teeth,0,1)
 // Horizontal corner movement, upper-lip lift and lower-lip/jaw descent are independent.
 const corner=smooth(Math.abs(x)/.55), lower=smooth((y+.12)/.45), upper=smooth((-y+.07)/.38)
 const horizontal=-(spread*.36-round*.39)*x*(.65+.35*corner)*jaw
 const vertical=(-.585*lower+.2025*upper)*jaw*(1-.40*teeth)+.12*teeth*lower*jaw
 return [horizontal*envelope,vertical*envelope]

}
export function warpPortrait(source:Uint8ClampedArray,target:Uint8ClampedArray,width:number,height:number,landmark:{x:number;y:number;w:number},shape:SpeechShape){
 target.set(source)
 const cx=landmark.x*width,cy=landmark.y*height,rx=landmark.w*width*.86,ry=landmark.w*height*1.08
 for(let y=Math.max(0,Math.floor(cy-ry));y<Math.min(height,Math.ceil(cy+ry));y++){
  for(let x=Math.max(0,Math.floor(cx-rx));x<Math.min(width,Math.ceil(cx+rx));x++){
   const [dx,dy]=mouthDisplacement((x-cx)/rx,(y-cy)/ry,shape)
   if(!dx&&!dy)continue
   const sx=clamp(x+dx*rx,0,width-1),sy=clamp(y+dy*ry,0,height-1)
   const x0=Math.floor(sx),y0=Math.floor(sy),x1=Math.min(width-1,x0+1),y1=Math.min(height-1,y0+1),fx=sx-x0,fy=sy-y0
   for(let c=0;c<4;c++){const i=(y*width+x)*4+c;target[i]=(source[(y0*width+x0)*4+c]*(1-fx)+source[(y0*width+x1)*4+c]*fx)*(1-fy)+(source[(y1*width+x0)*4+c]*(1-fx)+source[(y1*width+x1)*4+c]*fx)*fy}
  }
 }
}
