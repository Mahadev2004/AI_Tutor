import type { SpeechShape } from '../../audio/speech-shape'
export const PHOTO_LANDMARKS={female:{x:.498,y:.532,w:.106},kore:{x:.493,y:.566,w:.132},charon:{x:.499,y:.580,w:.125}} as const
export const MOTION_GAIN=.68
const clamp=(v:number,min:number,max:number)=>Math.max(min,Math.min(max,v))
const smooth=(v:number)=>{const t=clamp(v,0,1);return t*t*(3-2*t)}
export function mouthDisplacement(x:number,y:number,shape:SpeechShape):[number,number] {
 const jaw=clamp(Number.isFinite(shape.jaw)?shape.jaw:0,0,1)
 if(jaw<.035||Math.abs(x)>=1||Math.abs(y)>=1)return [0,0]
 const envelope=(1-smooth(Math.abs(x)))*(1-smooth(Math.abs(y)))
 const spread=clamp(shape.spread,0,1),round=clamp(shape.round,0,1),teeth=clamp(shape.teeth,0,1)
 // Horizontal corner movement, upper-lip lift and lower-lip/jaw descent are independent.
 const corner=smooth(Math.abs(x)/.55), lower=smooth((y+.12)/.45), upper=smooth((-y+.07)/.38)
 const horizontal=-(spread*.48-round*.52)*x*(.65+.35*corner)*jaw
 const vertical=(-.78*lower+.27*upper)*jaw*(1-.40*teeth)+.16*teeth*lower*jaw
 const anchor=1-.24*smooth((Math.abs(x)-.48)/.52)
 return [horizontal*envelope*anchor*MOTION_GAIN,vertical*envelope*anchor*MOTION_GAIN]

}
/** Catmull-Rom cubic weights, bounded by the local 2x2 source range to prevent halos. */
export function cubicWeights(t:number):number[]{
 const t2=t*t,t3=t2*t
 return [-.5*t+t2-.5*t3,1-2.5*t2+1.5*t3,.5*t+2*t2-1.5*t3,-.5*t2+.5*t3]
}
export function warpPortrait(source:Uint8ClampedArray,target:Uint8ClampedArray,width:number,height:number,landmark:{x:number;y:number;w:number},shape:SpeechShape){
 target.set(source)
 const cx=landmark.x*width,cy=landmark.y*height,rx=landmark.w*width*.86,ry=landmark.w*height*1.02
 for(let y=Math.max(0,Math.floor(cy-ry));y<Math.min(height,Math.ceil(cy+ry));y++){
  for(let x=Math.max(0,Math.floor(cx-rx));x<Math.min(width,Math.ceil(cx+rx));x++){
   const [dx,dy]=mouthDisplacement((x-cx)/rx,(y-cy)/ry,shape)
   if(!dx&&!dy)continue
   const sx=clamp(x+dx*rx,0,width-1),sy=clamp(y+dy*ry,0,height-1)
   const x0=Math.floor(sx),y0=Math.floor(sy),x1=Math.min(width-1,x0+1),y1=Math.min(height-1,y0+1),fx=sx-x0,fy=sy-y0
   const wx=cubicWeights(fx),wy=cubicWeights(fy)
   const xs=[Math.max(0,x0-1),x0,x1,Math.min(width-1,x0+2)]
   const ys=[Math.max(0,y0-1),y0,y1,Math.min(height-1,y0+2)]
   for(let c=0;c<4;c++){
    const i=(y*width+x)*4+c
    let value=0
    for(let j=0;j<4;j++)for(let k=0;k<4;k++)value+=source[(ys[j]*width+xs[k])*4+c]*wx[k]*wy[j]
    const a=source[(y0*width+x0)*4+c],b=source[(y0*width+x1)*4+c],d=source[(y1*width+x0)*4+c],e=source[(y1*width+x1)*4+c]
    target[i]=clamp(value,Math.min(a,b,d,e),Math.max(a,b,d,e))
   }
  }
 }
}
