import React,{useEffect,useRef,useState} from 'react'
import {ArrowUpRight,Mouse,Play,LockKeyhole,Info,UsersRound,X,Copy,Check,RotateCcw,Pause,Move,Monitor,House,ArrowRight,Book} from './pixels.jsx'
import {createExperience} from './engine.js'
import {LanguagePicker,useLanguage} from './Language.jsx'
import {github,workshopUrl,guideUrl,fluxer} from './links.js'
import './loader.css'

const workshop=workshopUrl(location.href)
const guide=guideUrl(location.href)
const smallDevice=()=>/Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent)||
  (navigator.maxTouchPoints>1&&(/Macintosh/.test(navigator.userAgent)||matchMedia('(pointer:coarse)').matches))||
  Math.min(innerWidth,innerHeight)<=480 && Math.max(innerWidth,innerHeight)<1050 && Math.max(innerWidth,innerHeight)/Math.min(innerWidth,innerHeight)>1.55

function CopyButton({text,children}){
  const {t}=useLanguage()
  const [state,set]=useState('')
  const timer=useRef()
  useEffect(()=>()=>clearTimeout(timer.current),[])
  async function copy(){
    try{
      await navigator.clipboard.writeText(text)
      set('copied')
    }catch{
      set('manual')
    }
    clearTimeout(timer.current)
    timer.current=setTimeout(()=>set(''),4500)
  }
  return state==='manual'?<input className="manual" aria-label={t.manualCopy} readOnly value={text} autoFocus onFocus={e=>e.currentTarget.select()}/>:
    <button className="control secondary" onClick={copy}>{state?<Check/>:<Copy/>}{state?t.copied:children}</button>
}
// Rasterize the project's vector lettering on a small grid, keeping the
// silhouette and palette identical on the desktop monitor and in the HUD.
let logoSource
function PixelLogo(){
  const ref=useRef()
  useEffect(()=>{
    if(!logoSource){
      const img=new Image()
      img.src='./logo.svg'
      logoSource=img.decode().then(()=>{
        const tile=document.createElement('canvas')
        tile.width=160;tile.height=41
        const ctx=tile.getContext('2d')
        ctx.drawImage(img,0,0,tile.width,tile.height)
        const art=ctx.getImageData(0,0,tile.width,tile.height)
        for(let i=3;i<art.data.length;i+=4){
          const mark=((i-3)/4)%tile.width<43
          art.data[i]=art.data[i]>(mark?174:108)?255:0
        }
        ctx.putImageData(art,0,0)
        return tile.toDataURL()
      }).catch(()=>'./logo.svg')
    }
    logoSource.then(url=>{if(ref.current)ref.current.src=url})
  },[])
  return <img ref={ref} className="pixelLogo" src="./logo.svg" width="160" height="41" alt="PROJECT OASIS" draggable="false"/>
}
function Intro({start,phase}){
  const {t}=useLanguage()
  return <div className={'intro '+phase}>
      <h1><PixelLogo/></h1>
      <p className="motto" lang="en">Mod Your Way<span>.</span></p>
      <button className="launch" type="button" disabled={phase!=='title'} onClick={start}><Play/><b>{t.start}</b></button>
      <svg className="cursor" viewBox="0 0 16 19" aria-hidden shapeRendering="crispEdges">
        <path fill="currentColor" d="M1 0h2v1h1v1h1v1h1v1h1v1h1v1h1v1h1v1h1v1h1v1h1v1h1v2h-4v2h1v2h-1v1H7v-2H6v-2H5v-1H4v1H3v1H1z"/>
        <path fill="#fff4dc" d="M2 2h1v1h1v1h1v1h1v1h1v1h1v1h1v1h1v1h1v1h1v1H8v1h1v2h1v1H8v-1H7v-2H6v-2H5v1H4v1H2z"/>
      </svg>
  </div>
}
function Stick({game,rotated}){
  const {t}=useLanguage()
  const puck=useRef(null)
  function move(e){
    if(!e.currentTarget.hasPointerCapture(e.pointerId))return
    const {x,y,width,height}=e.currentTarget.getBoundingClientRect()
    const u=(e.clientX-x-width*.5)/(width*.37),v=(e.clientY-y-height*.5)/(height*.37)
    const l=Math.max(1,Math.hypot(u,v))
    const X=(rotated?v:u)/l,Z=(rotated?-u:v)/l
    game.current?.stick(X,Z)
    puck.current.style.transform='translate('+X*90+'%,'+Z*90+'%)'
  }
  function end(){
    game.current?.stick(0,0)
    if(puck.current)puck.current.style.transform=''
  }
  return <div className="stick" aria-label={t.stick} onPointerDown={e=>{e.currentTarget.setPointerCapture(e.pointerId);move(e)}} onPointerMove={move} onLostPointerCapture={end} onPointerCancel={end}>
    <span ref={puck}><Move/></span>
  </div>
}
function GitHub(){
  return <a className="control secondary" href={github} target="_blank" rel="noopener noreferrer">GitHub <ArrowUpRight/></a>
}
function ShopLinks({phone}){
  const {t}=useLanguage()
  return <div className="buttons">
    {phone?<CopyButton text={workshop}>{t.copyLink}</CopyButton>:<a href={workshop} className="control orange" target="_blank" rel="noopener">{t.editor} <ArrowUpRight/></a>}
    <GitHub/>
  </div>
}
function Popup({kind,close,go,phone}){
  const {t}=useLanguage()
  const isAbout=kind==='about',isJoin=kind==='join',locked=t.areas[kind]
  useEffect(()=>{
    const before=document.activeElement
    const el=document.querySelector('.dialog')
    el?.focus()
    const trap=e=>{
      if(e.key!=='Tab')return
      const items=el.querySelectorAll('button,a,input')
      if(e.shiftKey&&(document.activeElement===items[0]||document.activeElement===el)){
        e.preventDefault();items[items.length-1].focus()
      }else if(!e.shiftKey&&document.activeElement===items[items.length-1]){
        e.preventDefault();items[0].focus()
      }
    }
    el.addEventListener('keydown',trap)
    return ()=>{el.removeEventListener('keydown',trap);before?.focus?.()}
  },[kind])
  return <div className="veil" onPointerDown={e=>{if(e.target===e.currentTarget)close()}}>
    <section role="dialog" tabIndex={-1} aria-modal="true" aria-labelledby="caption" className="dialog">
      <div className="dialogTop"><PixelLogo/><LanguagePicker/><button className="square" aria-label={t.close} onClick={close}><X/></button></div>
      <h2 id="caption">{isAbout?'Mod Your Way.':isJoin?t.contact:locked?t.lockedTitle.replace('{name}',locked):t.workshop}</h2>
      {isAbout?<><p>{t.aboutIntro}</p>
        <p>{t.aboutCars}</p>
        <div className="buttons"><button className="control orange" onClick={()=>go('shop')}>{t.go} <ArrowRight/></button><button className="control secondary" onClick={()=>go('join')}>{t.join}</button></div></>:
      isJoin?<><p>{t.joinText}</p>
        <div className="buttons">
          <a className="control orange" href={fluxer} target="_blank" rel="noopener noreferrer">{t.openFluxer} <ArrowUpRight/></a>
          <CopyButton text={fluxer}>{t.copyCommunity}</CopyButton>
        </div></>:
      locked?<><p>{t.lockedText}</p>
        <div className="buttons"><button className="control orange" onClick={()=>go('shop')}>{t.go}</button><button className="control secondary" onClick={()=>go('join')}>{t.join}</button></div></>:
      <><p>{t.detail}</p>
        {phone&&<p className="win"><Monitor/>{t.windowsDetail}</p>}
        <ShopLinks phone={phone}/></>}
    </section>
  </div>
}
export function App(){
  const {lang,t}=useLanguage()
  const [{phone,turned},size]=useState(()=>({phone:smallDevice(),turned:smallDevice()&&innerHeight>innerWidth}))
  const [phase,setPhase]=useState('loading')
  const [retry,restart]=useState(0)
  const [zone,setZone]=useState('hub')
  const [focus,setFocus]=useState('')
  const [modal,setModal]=useState('')
  const [still,toggle]=useState(false)
  const canvas=useRef(),mount=useRef(),game=useRef(),guideSign=useRef()
  useEffect(()=>{
    function resize(){size({phone:smallDevice(),turned:smallDevice()&&innerHeight>innerWidth})}
    addEventListener('resize',resize)
    return ()=>removeEventListener('resize',resize)
  },[])
  useEffect(()=>{
    let active=true, instance
    async function boot(){
      try{
        if(!window.THREE && document.readyState!=='complete')await new Promise(done=>window.addEventListener('load',done,{once:true}))
        if(!active)return
        instance=await createExperience(canvas.current,{
          mount:mount.current,phone:smallDevice(),
          onLost:()=>{if(active)setPhase('unavailable')},
          onEntered:()=>{if(active)setPhase('playing')},
          onLocation(area,selected){if(active){setZone(area);setFocus(selected)}}
        })
        if(!active){instance.stop();return}
        game.current=instance
        instance.setLanguage(mount.current.dataset.language)
        instance.start()
        setPhase('title')
      }catch(err){
        if(active){console.error('OASIS 3D',err);setPhase('unavailable')}
      }
    }
    const frame=requestAnimationFrame(boot)
    return ()=>{
      active=false;cancelAnimationFrame(frame)
      instance?.stop()
      game.current=null
    }
  },[retry])
  useEffect(()=>{game.current?.setLanguage(lang)},[lang])
  useEffect(()=>{game.current?.pause(!!modal)},[modal])
  function go(where){
    if(where==='join'){setModal('join');return}
    setModal('')
    game.current?.go(where)
  }
  function home(){
    setZone('hub');setFocus('');setModal('');toggle(false)
    if(phase==='unavailable'){
      setPhase('loading');restart(n=>n+1)
    }else{
      game.current?.reset()
      setPhase('title')
    }
  }
  function start(){
    if(phase!=='title'||!game.current)return
    setPhase('entering')
    game.current.enter()
  }
  useEffect(()=>{
    const key=e=>{
      if(e.key==='Escape')setModal('')
      else if(phase==='playing'&&!modal&&!e.repeat){
        if(e.code==='KeyE'&&focus==='guide')guideSign.current?.click()
        else if(e.code==='KeyE'&&focus)setModal(focus)
        else if(e.code==='KeyE'&&zone==='shop')setModal('shop')
        else if(e.code==='KeyH')go('hub')
      }
    }
    addEventListener('keydown',key)
    return ()=>removeEventListener('keydown',key)
  },[phase,modal,zone,focus])
  const live=phase==='playing',hub=zone==='hub',shop=zone==='shop'
  const rotationLabel=still?t.resume:t.pause
  return <main className={'stage '+(turned?'turned ':'')+(phone?'phone':'')} ref={mount} data-rotated={turned} data-language={lang}>
    <div className="screenArt" data-phase={phase}>
      <img className="desk" src="./desk.png" alt="" draggable="false"/>
      <div className="monitor">
        <canvas ref={canvas} aria-hidden={!live} aria-label={phone?t.touchLobby:t.lobby} className="world"/>
        {phase==='loading'&&<div className="rendering" role="status"><img src="./engine.svg" alt="OASIS Native Engine · Independent Vehicle Generation Engine"/><span>{t.loading}</span></div>}
      </div>
      {phase==='title'&&<div className="titleTools"><LanguagePicker/></div>}
      {(phase==='title'||phase==='entering')&&<Intro phase={phase} start={start}/>}
    </div>
    <div className="hud" hidden={!live} inert={!!modal}>
      <button className="brand" onClick={()=>setModal('about')} title={t.about}><PixelLogo/></button>
      <div className="tools">
        <LanguagePicker/>
        {!hub&&<button className="square" aria-label={t.back} title={t.back+' (H)'} onClick={()=>go('hub')}><House/></button>}
        {shop&&<button className="square" aria-label={rotationLabel} title={rotationLabel} onClick={()=>{game.current.holdCar(!still);toggle(!still)}}>{still?<Play/>:<Pause/>}</button>}
        <button className="square" aria-label={t.home} title={t.home} onClick={home}><RotateCcw/></button>
      </div>
      {Object.entries(t.areas).map(([name,label])=><button key={name} data-tag={name} hidden onClick={()=>setModal(name)} className="tag locked"><LockKeyhole/><span>{label}<small>{t.locked}</small></span></button>)}
      {['about','join'].map(name=><button key={name} data-tag={name} hidden onClick={()=>setModal(name)} className={'tag board '+(name===focus?'active':'')}>{name==='about'?<Info/>:<UsersRound/>}{t[name]}{focus===name&&!phone&&<kbd>E</kbd>}</button>)}
      <a ref={guideSign} data-tag="guide" hidden href={guide} target="_blank" rel="noopener" className={'tag board guideSign '+(focus==='guide'?'active':'')}><Book/>{t.guide}{focus==='guide'&&!phone?<kbd>E</kbd>:<ArrowUpRight/>}</a>
      {phone?<Stick game={game} rotated={turned}/>:<div className="help">
        <div className="keys"><kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd></div>{t.move} <i/><Mouse/>{t.look}
      </div>}
      {shop?<div className="action">
        {phone?<p className="win"><Monitor/>{t.windows}</p>:<p>{t.summary}</p>}
        <ShopLinks phone={phone}/>
      </div>:<button className="control secondary quick" onClick={()=>go('shop')}>{t.quick} <ArrowUpRight/></button>}
      {phone&&hub&&<span className="touchHint">{t.touchHint}</span>}
    </div>
    {phase==='unavailable'&&<div className="veil"><section className="dialog">
      <div className="dialogTop"><PixelLogo/><LanguagePicker/></div><h2>{t.error}</h2>
      <p>{t.help}</p>
      <a href={guide} className="control secondary"><Book/>{t.guide}</a>
      {phone&&<p>{t.windows}</p>}<ShopLinks phone={phone}/>
      <button className="control secondary retry" onClick={home}>{t.home}</button>
    </section></div>}
    {modal&&<Popup kind={modal} phone={phone} close={()=>setModal('')} go={go}/>}
  </main>
}
