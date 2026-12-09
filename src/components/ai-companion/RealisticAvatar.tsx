'use client'
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { PORTRAIT_POSES, portraitPose, type PortraitPack, type PortraitPose } from './realistic-avatar'
import { REST_SHAPE, type SpeechShape } from '@/audio/speech-shape'

export function RealisticAvatar({pack,size,speaking,paused=false,shapeRef,fallback}:{pack:PortraitPack;size:number;speaking:boolean;paused?:boolean;shapeRef?:{current:SpeechShape};fallback:ReactNode}) {
  const [ready,setReady]=useState(false)
  const images=useRef<Partial<Record<PortraitPose,HTMLImageElement>>>({})
  useEffect(()=>{
    let active=true
    setReady(false)
    const loaders=PORTRAIT_POSES.map(p=>new Promise<void>((resolve,reject)=>{
      const img=new Image()
      img.onload=()=>resolve()
      img.onerror=()=>reject(new Error('Portrait image failed to load'))
      img.src=pack[p]
    }))
    Promise.all(loaders).then(()=>{if(active)setReady(true)}).catch(()=>{if(active)setReady(false)})
    return()=>{active=false}
  },[pack])
  useLayoutEffect(()=>{
    if(!ready)return
    let frame=0, last:PortraitPose|undefined
    const reduced=window.matchMedia('(prefers-reduced-motion: reduce)')
    const draw=(pose:PortraitPose)=>{
      if(pose===last)return
      last=pose
      for(const p of PORTRAIT_POSES){
        const img=images.current[p]
        if(img)img.style.opacity=p===pose?'1':'0'
      }
    }
    const tick=()=>{
      draw(portraitPose(shapeRef?.current??REST_SHAPE,true))
      frame=requestAnimationFrame(tick)
    }
    const sync=()=>{
      cancelAnimationFrame(frame);draw('rest')
      if(speaking&&!paused&&shapeRef&&!document.hidden&&!reduced.matches)frame=requestAnimationFrame(tick)
    }
    sync();document.addEventListener('visibilitychange',sync);reduced.addEventListener('change',sync)
    return()=>{cancelAnimationFrame(frame);document.removeEventListener('visibilitychange',sync);reduced.removeEventListener('change',sync);draw('rest')}
  },[ready,speaking,paused,shapeRef,pack])
  if(!ready)return <>{fallback}</>
  return <span aria-hidden="true" data-cly-realistic-avatar className="relative inline-block overflow-hidden rounded-full" style={{width:size,height:size,maxWidth:'100%',flexShrink:0,pointerEvents:'none'}}>
    {PORTRAIT_POSES.map(p=><img key={p} ref={node=>{if(node)images.current[p]=node;else delete images.current[p]}} src={pack[p]} alt="" draggable={false} style={{position:'absolute',inset:0,width:'100%',height:'100%',objectFit:'cover',opacity:p==='rest'?1:0,transition:speaking&&!paused?'opacity 35ms linear':'none'}}/>)}
  </span>
}
