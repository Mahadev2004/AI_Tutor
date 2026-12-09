'use client'
import { useLayoutEffect, useRef } from 'react'
import { avatarVariant } from './avatar-mouth'
import type { ClyOrbState } from './cly-orb-state'
import { REALISTIC_AVATAR_IMAGES } from './realistic-avatar-images'
import { blendSpeechShape, REST_SHAPE, type SpeechShape } from '@/audio/speech-shape'
import { PHOTO_LANDMARKS, warpPortrait } from './portrait-warp'

export function ClyAvatar({size,state='idle',levelRef,speechShapeRef,voice,paused=false,className}:{
 size:number;state?:ClyOrbState;levelRef?:{current:number};speechShapeRef?:{current:SpeechShape};voice?:string;paused?:boolean;className?:string
}) {
 const canvas=useRef<HTMLCanvasElement>(null)
 const variant=avatarVariant(voice)
 useLayoutEffect(()=>{
  const node=canvas.current
  if(!node)return
  // Render at device resolution so the lips and mouth interior stay crisp on high-density screens.
  const pixels=Math.max(1,Math.round(size*Math.min(3,Math.max(1,window.devicePixelRatio||1))))
  if(node.width!==pixels)node.width=pixels
  if(node.height!==pixels)node.height=pixels
  const ctx=node.getContext('2d',{willReadFrequently:true})
  if(!ctx)return
  let active=true,frame=0,last=0,drawnAt=0,shape=REST_SHAPE,original:ImageData|undefined,output:ImageData|undefined
  const reduced=window.matchMedia('(prefers-reduced-motion: reduce)')
  const rest=()=>{shape=REST_SHAPE;last=0;drawnAt=0;if(original)ctx.putImageData(original,0,0);node.dataset.mouth='closed'}
  const tick=(now:number)=>{
   const dt=last?now-last:16;last=now
   const level=levelRef?.current??0
   const target=levelRef&&level<.035?REST_SHAPE:speechShapeRef?.current??(level>.035?{jaw:Math.min(1,level),spread:.3,round:0,teeth:0}:REST_SHAPE)
   shape=blendSpeechShape(shape,target,dt)
   if(original&&output&&now-drawnAt>=30){
    drawnAt=now
    if(shape.jaw<.035){if(node.dataset.mouth!=='closed')ctx.putImageData(original,0,0);node.dataset.mouth='closed'}
    else{
     // Only the mouth region changes, so only that part of the canvas is redrawn.
     const r=warpPortrait(original.data,output.data,node.width,node.height,PHOTO_LANDMARKS[variant],shape)
     ctx.putImageData(output,0,0,r.x,r.y,r.width,r.height);node.dataset.mouth=shape.jaw>.3?'open':'slight'
    }
   }
   frame=requestAnimationFrame(tick)
  }
  const sync=()=>{cancelAnimationFrame(frame);rest();if(original&&state==='speaking'&&!paused&&(levelRef||speechShapeRef)&&!document.hidden&&!reduced.matches)frame=requestAnimationFrame(tick)}
  const img=new Image()
  img.onload=()=>{if(!active)return;try{ctx.imageSmoothingEnabled=true;ctx.imageSmoothingQuality='high';ctx.clearRect(0,0,node.width,node.height);ctx.drawImage(img,0,0,node.width,node.height);original=ctx.getImageData(0,0,node.width,node.height);output=ctx.createImageData(node.width,node.height);node.style.opacity='1';sync()}catch{node.style.opacity='0'}}
  node.style.opacity='0';img.src=REALISTIC_AVATAR_IMAGES[variant]
  document.addEventListener('visibilitychange',sync);reduced.addEventListener('change',sync)
  return()=>{active=false;cancelAnimationFrame(frame);document.removeEventListener('visibilitychange',sync);reduced.removeEventListener('change',sync);rest()}
 },[state,paused,levelRef,speechShapeRef,variant,size])
 return <span aria-hidden="true" data-cly-avatar={variant} data-avatar-renderer="photo-lip-layers" data-avatar-state={paused?'paused':state} className={className} style={{position:'relative',display:'inline-grid',width:size,height:size,maxWidth:'100%',flexShrink:0,placeItems:'center',pointerEvents:'none',borderRadius:'50%',overflow:'hidden',boxShadow:'inset 0 0 0 2px '+(state==='listening'?'#7b63d9':'#d6cef9')}}>
  <img src={REALISTIC_AVATAR_IMAGES[variant]} alt="" draggable={false} style={{display:'block',width:'100%',height:'100%',objectFit:'cover'}}/>
  <canvas ref={canvas} width={size} height={size} data-mouth="closed" style={{position:'absolute',inset:0,width:'100%',height:'100%',opacity:0}}/>
 </span>
}
