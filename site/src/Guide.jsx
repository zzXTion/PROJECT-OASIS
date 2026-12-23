import React,{useEffect,useRef,useState} from 'react'
import {createRoot} from 'react-dom/client'
import {saveLanguage,resolveLanguage} from './language.js'
import {github,fluxer} from './links.js'
import {ArrowUpRight,ArrowRight,Book,Globe,Check,X} from './pixels.jsx'
import {chapters} from './guideContent.js'
import hero from '../guide/images/hero.jpg'
import './guide.css'

const shots=import.meta.glob('../guide/images/*/*.jpg',{eager:true,query:'?url',import:'default'})
const zip=github+'/releases/latest/download/PROJECT-OASIS-Windows-x64.zip'
const sample=github+'/releases/download/v0.16.16/Tushek-AEON-E-0.16.16.oasis'
const num=n=>String(n+1).padStart(2,'0')
const tabs=['zh','en']
const langFromUrl=()=>new URL(location.href).searchParams.get('lang')
// The shared guide URL follows the browser even if another visit set a lobby preference.
const currentLang=()=>tabs.includes(langFromUrl())?langFromUrl():resolveLanguage('auto',navigator)
const stages={web:['网页版 / Windows','Web / Windows'],windows:['Windows 桌面版','Windows app'],game:['游戏内','In game']}

function ViewImage({url,caption,t,close}){
  const dialog=useRef(null)
  const [zoom,setZoom]=useState(false)
  useEffect(()=>{ dialog.current.showModal() },[])
  return <dialog ref={dialog} onClose={close} onClick={e=>{if(e.target===dialog.current)dialog.current.close()}}>
    <div className="viewerTools"><span>{caption}</span>
      <button onClick={()=>setZoom(!zoom)}>{zoom?t('适应窗口','Fit'):t('原图','Actual size')}</button>
      <button onClick={()=>dialog.current.close()} aria-label={t('关闭','Close')}><X/></button>
    </div>
    <div className={'viewer '+(zoom?'zoom':'')} onClick={()=>setZoom(!zoom)}><img src={url} alt={caption}/></div>
  </dialog>
}
function Spawn({t}){
  const [vise,setVise]=useState(false)
  const steps=vise?['Insert', t('车辆菜单','Vehicle Menu'),'Installed Add-ons',t('检查注册','Check registration')]:
    ['F4', t('新增载具','Add-on vehicles')]
  return <>
    <div className="route">
      <div role="group" aria-label={t('选择刷车菜单','Choose your menu')}>
        <button aria-pressed={!vise} onClick={()=>setVise(false)}>{t('工坊 F4 菜单','Workshop F4')}</button>
        <button aria-pressed={vise} onClick={()=>setVise(true)}>VISE Menu</button>
      </div>
      <div aria-live="polite">
        <ol>{steps.map((step,i)=><li key={step}>{i===0?<kbd>{step}</kbd>:step}<ArrowRight/></li>)}</ol>
        <div className="carName"><b>2025 Tushek AEON E</b> <code>[tushek_aeon_e]</code></div>
        <p>{vise?t('确认注册成功后，回到已安装的新增车辆列表，选中 AEON E 并确认生成。','Once registration passes, return to Installed Add-ons. Select the AEON E and confirm the spawn.'):
          t('选中这行并确认生成。找自己的车时，按入库时的菜单名或车型 ID 搜索。','Select this entry and confirm the spawn. For your own car, search by its display name or vehicle ID.')}</p>
      </div>
    </div>
    <h3>{t('刷出来后，先做三件事','Three checks before you drive away')}</h3>
    <ul className="verify">{[
      t('上下车一次，观察蝶翼门、侧窗和座椅是否对齐。','Get in and out. Check the doors, side windows and seating position.'),
      t('原地打满方向，再缓慢起步，观察车轮有没有穿过翼子板。','Turn to full lock, then pull away slowly. Watch for tyres clipping through the fenders.'),
      t('夜间切换近光、远光，再踩刹车。核对实际灯带和点亮区域。','At night, switch from low to high beams, then brake. Check the lit areas and the shape of each strip.')
    ].map(s=><li key={s}><Check/>{s}</li>)}</ul>
    <p>{t('独立新增车进入改装店曾出现崩溃。试车时先避开改装店。','Mod shops have caused crashes with independent cars. Avoid them during your test drive.')}</p>
    <h3>{t('遇到问题','Troubleshooting')}</h3>
    {[
      [t('按 F4 没反应','F4 does nothing'),t('先确认装的是哪套菜单。退出游戏和启动器，在「我的车库」检查 ViceHook 和 F4 菜单状态及实际按键。使用 VISE Menu 时按 Insert 或自定义键。','Check which menu is installed. Close the game and launcher. In My Garage, check ViceHook, the F4 menu and its assigned key. VISE Menu uses Insert or your assigned key.')],
      [t('能看到车名，却刷不出来','The car is listed but won’t spawn'),t('完整重启游戏，让车辆在启动时注册。在「我的车库」打开「运行日志」，核对本次启动器路径和注册结果。替换车要按原车型名查找。','Restart the game fully so it can register the vehicle at startup. Check the current launcher path and registration in the garage log. For a replacement, search by the original car’s name.')],
      [t('旧 AEON 仍然是点状车灯','My old AEON still has dotted lights'),t('先保存自己的改动。用新版「编辑样车」确认连续灯面，按原 ID 重新生成、加入车库并重启游戏。程序升级会保留已安装的成品。','Save your edits first. In the new version, open Edit sample, select Continuous, rebuild with the original ID, add the car to the garage and restart the game. App updates preserve installed builds.')]
    ].map(([q,a])=><details key={q}><summary>{q}</summary><p>{a}</p></details>)}
  </>
}

function Guide(){
  const [lang,setLang]=useState(currentLang)
  const [active,setActive]=useState(0)
  const [image,show]=useState(null)
  const nav=useRef(null)
  const t=(zh,en)=>lang==='zh'?zh:en
  const editLink={href:'../vehicles/',target:'_blank',rel:'noopener',onClick:()=>{if(tabs.includes(langFromUrl()))saveLanguage(window,lang)}}
  function select(value){
    if(lang===value)return
    const uri=new URL(location.href)
    uri.searchParams.set('lang',value)
    history.replaceState(null,'',uri)
    saveLanguage(window,value)
    setLang(value)
  }
  useEffect(()=>{
    document.documentElement.lang=t('zh-CN','en')
    document.title=t('车辆图文教程','Vehicle guide')+' · PROJECT OASIS'
    document.querySelector('meta[name="description"]').content=t('从第一辆 GLB 到游戏内刷车，用 AEON E 逐步练习车辆工坊。','Learn how to import, tune, build and spawn a car with the AEON E sample in PROJECT OASIS.')
  },[lang])
  useEffect(()=>{
    const sections=chapters.map(c=>document.getElementById(c.id))
    const track=()=>setActive(Math.max(0,sections.findLastIndex(s=>s.getBoundingClientRect().top<Math.min(innerHeight*.42,200))))
    const onLanguage=()=>setLang(currentLang())
    const open=()=>sections.find(s=>'#'+s.id===location.hash)?.scrollIntoView()
    open();track()
    window.addEventListener('scroll',track,{passive:true})
    window.addEventListener('resize',track)
    window.addEventListener('languagechange',onLanguage)
    return ()=>{window.removeEventListener('scroll',track);window.removeEventListener('resize',track);window.removeEventListener('languagechange',onLanguage)}
  },[])
  useEffect(()=>{
    const el=nav.current.querySelector('[aria-current]')
    if(el&&nav.current.scrollWidth>nav.current.clientWidth)
      nav.current.scrollLeft=el.offsetLeft-(nav.current.offsetWidth-el.offsetWidth)/2
  },[active,lang])
  return <>
    <header><div className="wrap bar">
      <a href="../" aria-label={t('返回 OASIS 大厅','Back to the OASIS lobby')}><img width="136" height="35" src="../logo.svg" alt="PROJECT OASIS"/></a>
      <a className="barEdit" {...editLink}>{t('车辆工坊','Vehicle Workshop')} <ArrowUpRight/></a>
      <div className="langs" role="group" aria-label={t('切换语言','Change language')}><Globe/>
        {tabs.map(l=><button key={l} lang={l} aria-pressed={lang===l} onClick={()=>select(l)}>{l==='zh'?'中文':'EN'}</button>)}
      </div>
    </div></header>
    <main>
      <div className="hero"><div className="wrap cover">
        <div className="coverPhoto"><img src={hero} fetchPriority="high" alt={t('橙色落日下的白色 AEON E','White AEON E on the sunset turntable')}/></div>
        <div className="copy">
          <div className="eyebrow"><Book/> {t('车辆工坊  /  图文教程','Vehicle workshop  /  Field guide')}</div>
          <h1>{t('把你的车','Take your car')}<br/>{t('开进游戏','into the game')}<span>.</span></h1>
          <p>{t('用 AEON E 跑一遍完整流程。从导入模型、调整车门和灯光，到在游戏里刷出第一辆车。','Follow the AEON E from a GLB file to your first drive. Fit the doors, tune the lights and spawn your car in game.')}</p>
          <div className="actions"><a className="start" href="#import">{t('开始制作','Start the guide')} <ArrowRight/></a><a className="line" href={sample}>{t('下载样车工程','Get the sample')} ↓</a></div>
        </div>
        <div className="credit">2025 TUSHEK AEON E <span>/</span> DDIAZ DESIGN</div>
      </div></div>
      <div className="wrap layout">
        <aside><div className="navStack">
          <b>{t('教程目录','Contents')}</b>
          <nav ref={nav} aria-label={t('教程目录','Contents')}>{chapters.map((c,i)=>
            <a key={c.id} href={'#'+c.id} aria-current={i===active?'step':undefined}><span>{num(i)}</span>{t(...c.short)}</a>)}</nav>
          <div className="resources">
            <a {...editLink}>{t('打开网页版','Web editor')} <ArrowUpRight/></a>
            <a href={zip}>{t('下载 Windows 版','Windows x64')} ↓</a>
            <a href={github}>GitHub <ArrowUpRight/></a>
          </div>
        </div></aside>
        <article>
          {chapters.map(({id,stage,heading,panels,note},i)=>
            <section id={id} key={id}>
              <div className="kicker"><span>{num(i)} / 06</span> {t(...stages[stage])}</div>
              <h2>{t(...heading)}</h2>
              {id==='import'&&<a {...editLink} className="inline">{t('打开网页版跟着做','Follow along in the web editor')} <ArrowUpRight/></a>}
              {id==='garage'&&<a href={zip} className="inline">{t('下载 Windows x64 完整包','Download for Windows x64')} ↓</a>}
              {panels.map(([name,sub,body,caption])=>{
                const url=shots['../guide/images/'+lang+'/'+name+'.jpg']
                return <div key={name} className="panel">
                  <h3>{t(...sub)}</h3><p>{t(...body)}</p>
                  <figure>
                    <button onClick={()=>show({url,caption:t(...sub)})} aria-label={t('放大查看','Enlarge')+' · '+t(...sub)}>
                      <img loading={i?'lazy':'eager'} src={url} width={name==='garage'?1434:name==='add'?1800:stage==='web'?1440:1776}
                        height={name==='garage'?1230:name==='add'?1163:stage==='web'?900:1302} alt={t(...sub)+' · '+t(...caption)}/>
                      <span className="expand"><ArrowUpRight/></span>
                    </button>
                    <figcaption>{t(...caption)}</figcaption>
                  </figure>
                  {id==='garage'&&name==='setup'&&<p className="note">{t(...note)}</p>}
                </div>
              })}
              {note&&id!=='garage'&&<p className="note">{t(...note)}</p>}
              {id==='spawn'&&<Spawn t={t}/>}
            </section>
          )}
          <div className="actions finish"><a {...editLink} className="start">{t('去制作下一辆车','Build another car')} <ArrowUpRight/></a>
            <a href={fluxer}>{t('加入 Fluxer 社区','Join Fluxer')} ↗</a></div>
        </article>
      </div>
    </main>
    <footer><div className="wrap">
      <a href="../">← {t('返回浮岛大厅','Back to the lobby')}</a>
      <p><a href="https://sketchfab.com/3d-models/2025-tushek-aeon-e-55526da30c4d40adbfbc0f17a66f4e10">2025 Tushek AEON E</a> · Ddiaz Design · <a href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a><br/>
      {t('转换为 GLB，调整比例、材质、分件、灯光及独立车型设置。原作者致谢 Asphalt Legends、3D Models Destination 和 @amogusstrikesback2。','Converted to GLB with changes to scale, materials, parts, lights and add-on settings. The creator credits Asphalt Legends, 3D Models Destination and @amogusstrikesback2.')}</p>
    </div></footer>
    {image&&<ViewImage {...image} t={t} close={()=>show(null)}/>}
  </>
}
createRoot(document.getElementById('guide')).render(<Guide/>)
