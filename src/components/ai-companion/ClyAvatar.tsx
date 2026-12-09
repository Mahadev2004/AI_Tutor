'use client'
import { useId, useLayoutEffect, useRef } from 'react'
import { avatarVariant } from './avatar-mouth'
import type { ClyOrbState } from './cly-orb-state'
import { REALISTIC_AVATAR_IMAGES } from './realistic-avatar-images'
import { blendSpeechShape, REST_SHAPE, type SpeechShape } from '@/audio/speech-shape'

const GEOMETRY = {female:{x:49.8,y:53.2,w:10.6},kore:{x:49.3,y:56.6,w:13.2},charon:{x:49.9,y:58.0,w:12.5}}
// Photographic eyes stay intact; the earlier cartoon eyelid overlay is not suited to these portraits.
export function ClyAvatar({size,state='idle',levelRef,speechShapeRef,voice,paused=false,className}:{
  size:number;state?:ClyOrbState;levelRef?:{current:number};speechShapeRef?:{current:SpeechShape};voice?:string;paused?:boolean;className?:string
}) {
  const mouth=useRef<SVGPathElement>(null)
  const teeth=useRef<SVGPathElement>(null)
  const jaw=useRef<SVGGElement>(null)
  const clip=useId().replace(/:/g,'')
  const variant=avatarVariant(voice)
  useLayoutEffect(()=>{
    const node=mouth.current, tooth=teeth.current
    if(!node||!tooth)return
    let frame=0,last=0,shape=REST_SHAPE
    const reduced=window.matchMedia('(prefers-reduced-motion: reduce)')
    const hide=()=>{jaw.current?.removeAttribute('transform');node.setAttribute('visibility','hidden');node.setAttribute('data-mouth','closed');tooth.setAttribute('visibility','hidden')}
    const draw=(s:SpeechShape)=>{
      if(s.jaw<0.045){hide();return}
      const {x,y,w}=GEOMETRY[variant]
      jaw.current?.setAttribute('transform',`translate(${x} ${y}) scale(${1+0.018*s.spread-0.018*s.round} ${1+0.075*s.jaw}) translate(${-x} ${-y})`)
      const half=w*(0.40+0.10*s.spread-0.22*s.round), top=y-0.5-1.7*s.round*s.jaw, bottom=y+0.35+s.jaw*3.6, left=x-half,right=x+half
      node.setAttribute('d',`M${left} ${y} Q${x} ${top} ${right} ${y} Q${x+half*0.6} ${bottom} ${x} ${bottom} Q${x-half*0.6} ${bottom} ${left} ${y}Z`)
      node.setAttribute('visibility','visible');node.setAttribute('data-mouth',s.jaw<0.3?'slight':'open')
      tooth.setAttribute('d',`M${left+half*0.25} ${y+0.35} Q${x} ${y+1.1} ${right-half*0.25} ${y+0.35} Q${x} ${y+1.9} ${left+half*0.25} ${y+0.35}Z`)
      tooth.setAttribute('opacity',String(Math.min(0.8,s.teeth*s.jaw*1.7)))
      tooth.setAttribute('visibility',s.teeth>0.22&&s.jaw>0.2?'visible':'hidden')
    }
    const tick=(now:number)=>{
      const dt=last?now-last:16;last=now
      const level=levelRef?.current??0
      const target=levelRef && level<0.035 ? REST_SHAPE : speechShapeRef?.current??(level>0.035?{jaw:Math.min(1,level),spread:0.3,round:0,teeth:0}:REST_SHAPE)
      shape=blendSpeechShape(shape,target,dt);draw(shape)
      frame=requestAnimationFrame(tick)
    }
    const sync=()=>{cancelAnimationFrame(frame);shape=REST_SHAPE;last=0;hide();if(state==='speaking'&&!paused&&(levelRef||speechShapeRef)&&!reduced.matches&&!document.hidden)frame=requestAnimationFrame(tick)}
    sync();document.addEventListener('visibilitychange',sync);reduced.addEventListener('change',sync)
    return()=>{cancelAnimationFrame(frame);document.removeEventListener('visibilitychange',sync);reduced.removeEventListener('change',sync);hide()}
  },[state,paused,levelRef,speechShapeRef,variant])
  const g=GEOMETRY[variant]
  return <span aria-hidden="true" data-cly-avatar={variant} data-avatar-renderer="photographic" data-avatar-state={paused?'paused':state} className={className}
    style={{display:'inline-grid',width:size,height:size,maxWidth:'100%',flexShrink:0,placeItems:'center',pointerEvents:'none'}}>
    <svg width={size} height={size} viewBox="0 0 100 100" style={{display:'block',maxWidth:'100%',height:'auto',borderRadius:'50%',overflow:'hidden'}}>
      <defs><linearGradient id={`${clip}-mouth`} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#301a1b"/><stop offset="1" stopColor="#5b3334"/></linearGradient><clipPath id={clip}><ellipse cx={g.x} cy={g.y+6} rx={g.w*.9} ry="7"/></clipPath></defs>
      <image href={REALISTIC_AVATAR_IMAGES[variant]} width="100" height="100" />
      <g clipPath={`url(#${clip})`}><g ref={jaw}><image href={REALISTIC_AVATAR_IMAGES[variant]} width="100" height="100"/></g></g>
      <path ref={mouth} d="" data-mouth="closed" fill={`url(#${clip}-mouth)`} stroke="#8b5854" strokeWidth="0.30" visibility="hidden"/>
      <path ref={teeth} d="" fill="#f0e5da" visibility="hidden"/>
      <circle cx="50" cy="50" r="48.8" fill="none" stroke={state==='listening'?'#7b63d9':'#d6cef9'} strokeWidth="2.4"/>
    </svg>
  </span>
}
