'use client'
import { useLayoutEffect, useRef } from 'react'
import { avatarVariant } from './avatar-mouth'
import type { ClyOrbState } from './cly-orb-state'
import { AVATAR_IMAGES } from './avatar-images'
import { blendSpeechShape, REST_SHAPE, type SpeechShape } from '@/audio/speech-shape'

const GEOMETRY = {female:{x:47,y:74,w:12},kore:{x:50,y:80,w:24},charon:{x:51.5,y:84,w:17}}
export function ClyAvatar({size,state='idle',levelRef,speechShapeRef,voice,paused=false,className}:{
  size:number;state?:ClyOrbState;levelRef?:{current:number};speechShapeRef?:{current:SpeechShape};voice?:string;paused?:boolean;className?:string
}) {
  const mouth=useRef<SVGPathElement>(null)
  const teeth=useRef<SVGPathElement>(null)
  const variant=avatarVariant(voice)
  useLayoutEffect(()=>{
    const node=mouth.current, tooth=teeth.current
    if(!node||!tooth)return
    let frame=0,last=0,shape=REST_SHAPE
    const reduced=window.matchMedia('(prefers-reduced-motion: reduce)')
    const hide=()=>{node.setAttribute('visibility','hidden');node.setAttribute('data-mouth','closed');tooth.setAttribute('visibility','hidden')}
    const draw=(s:SpeechShape)=>{
      if(s.jaw<0.035){hide();return}
      const {x,y,w}=GEOMETRY[variant]
      const half=w*(0.40+0.10*s.spread-0.22*s.round), top=y-0.5-1.7*s.round*s.jaw, bottom=y+0.4+s.jaw*(variant==='female'?6:8), left=x-half,right=x+half
      node.setAttribute('d',`M${left} ${y} Q${x} ${top} ${right} ${y} Q${x+half*0.6} ${bottom} ${x} ${bottom} Q${x-half*0.6} ${bottom} ${left} ${y}Z`)
      node.setAttribute('visibility','visible');node.setAttribute('data-mouth',s.jaw<0.3?'slight':'open')
      tooth.setAttribute('d',`M${left+half*0.25} ${y+0.35} Q${x} ${y+1.1} ${right-half*0.25} ${y+0.35} Q${x} ${y+1.9} ${left+half*0.25} ${y+0.35}Z`)
      tooth.setAttribute('opacity',String(Math.min(0.8,s.teeth*s.jaw*1.7)))
      tooth.setAttribute('visibility',s.teeth>0.22&&s.jaw>0.2?'visible':'hidden')
    }
    const tick=(now:number)=>{
      const dt=last?now-last:16;last=now
      const level=levelRef?.current??0
      const target=speechShapeRef?.current??(level>0.035?{jaw:Math.min(1,level),spread:0.3,round:0,teeth:0}:REST_SHAPE)
      shape=blendSpeechShape(shape,target,dt);draw(shape)
      frame=requestAnimationFrame(tick)
    }
    const sync=()=>{cancelAnimationFrame(frame);shape=REST_SHAPE;last=0;hide();if(state==='speaking'&&!paused&&(levelRef||speechShapeRef)&&!reduced.matches&&!document.hidden)frame=requestAnimationFrame(tick)}
    sync();document.addEventListener('visibilitychange',sync);reduced.addEventListener('change',sync)
    return()=>{cancelAnimationFrame(frame);document.removeEventListener('visibilitychange',sync);reduced.removeEventListener('change',sync);hide()}
  },[state,paused,levelRef,speechShapeRef,variant])
  return <span aria-hidden="true" data-cly-avatar={variant} data-avatar-state={paused?'paused':state} className={className}
    style={{display:'inline-grid',width:size,height:size,maxWidth:'100%',flexShrink:0,placeItems:'center',pointerEvents:'none'}}>
    <svg width={size} height={size} viewBox="0 0 100 100" style={{display:'block',maxWidth:'100%',height:'auto',borderRadius:'50%',overflow:'hidden'}}>
      <image href={AVATAR_IMAGES[variant]} width="100" height="100" />
      <path ref={mouth} d="" data-mouth="closed" fill="#542d30" stroke="#a86c60" strokeWidth="0.45" visibility="hidden"/>
      <path ref={teeth} d="" fill="#f4e7db" visibility="hidden"/>
      <circle cx="50" cy="50" r="48.8" fill="none" stroke={state==='listening'?'#7b63d9':'#d6cef9'} strokeWidth="2.4"/>
    </svg>
  </span>
}
