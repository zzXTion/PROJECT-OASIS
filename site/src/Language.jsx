import React,{createContext,useContext,useEffect,useId,useLayoutEffect,useRef,useState} from 'react'
import {Globe,Check} from './pixels.jsx'
import {languageKey,loadLanguage,messages,preference,resolveLanguage,saveLanguage} from './language.js'

const Language=createContext(null)
export const useLanguage=()=>useContext(Language)

export function LanguageProvider({children}){
  const [mode,setMode]=useState(()=>loadLanguage(window))
  const [system,setSystem]=useState(()=>resolveLanguage('auto',navigator))
  const lang=mode==='auto'?system:mode
  const t=messages[lang]
  useEffect(()=>{
    const syncSystem=()=>setSystem(resolveLanguage('auto',navigator))
    function syncTabs(event){
      if(event.key===languageKey||event.key===null)setMode(loadLanguage(window))
    }
    window.addEventListener('languagechange',syncSystem)
    window.addEventListener('pageshow',syncSystem)
    document.addEventListener('visibilitychange',syncSystem)
    window.addEventListener('storage',syncTabs)
    return ()=>{
      window.removeEventListener('languagechange',syncSystem)
      window.removeEventListener('pageshow',syncSystem)
      document.removeEventListener('visibilitychange',syncSystem)
      window.removeEventListener('storage',syncTabs)
    }
  },[])
  useLayoutEffect(()=>{
    document.documentElement.lang=lang==='zh'?'zh-CN':'en'
    document.querySelector('meta[name="description"]')?.setAttribute('content',t.description)
  },[lang,t])
  function select(value){
    const next=preference(value)
    setSystem(resolveLanguage('auto',navigator))
    setMode(next)
    saveLanguage(window,next)
  }
  return <Language.Provider value={{mode,lang,t,select}}>{children}</Language.Provider>
}

export function LanguagePicker(){
  const {mode,lang,t,select}=useLanguage()
  const [open,setOpen]=useState(false)
  const root=useRef(null),toggle=useRef(null)
  const listId=useId()
  useEffect(()=>{
    if(!open)return
    const dismiss=e=>{if(!root.current?.contains(e.target))setOpen(false)}
    document.addEventListener('pointerdown',dismiss,true)
    document.addEventListener('focusin',dismiss,true)
    return ()=>{
      document.removeEventListener('pointerdown',dismiss,true)
      document.removeEventListener('focusin',dismiss,true)
    }
  },[open])
  function finish(){
    setOpen(false)
    toggle.current?.focus({preventScroll:true})
  }
  function keys(e){
    if(!open)return
    if(e.key!=='Tab')e.stopPropagation()
    if(e.key==='Escape'){e.preventDefault();finish()}
    if(e.key==='ArrowDown'||e.key==='ArrowUp'){
      e.preventDefault()
      const options=Array.from(root.current.querySelectorAll('[aria-pressed]'))
      const at=options.indexOf(document.activeElement)
      const next=e.key==='ArrowDown'?at+1:at<0?options.length-1:at-1
      options[(next+options.length)%options.length].focus()
    }
  }
  return <div className="languagePicker" ref={root} onKeyDown={keys}>
    <button ref={toggle} type="button" className="square languageToggle" aria-label={t.language} title={t.language}
      aria-expanded={open} aria-controls={open?listId:undefined} onClick={()=>setOpen(!open)}>
      <Globe/><span>{lang==='zh'?'中文':'EN'}</span>
    </button>
    {open&&<div id={listId} className="languageChoices" role="group" aria-label={t.language}>
      {[['auto',t.auto],['zh','简体中文'],['en','English']].map(([value,label])=>
        <button key={value} type="button" lang={value==='auto'?undefined:value==='zh'?'zh-CN':'en'}
          aria-pressed={mode===value} onClick={()=>{select(value);finish()}}>
          <span>{label}</span>{mode===value&&<Check/>}
        </button>
      )}
    </div>}
  </div>
}
