import React,{useEffect,useLayoutEffect,useRef,useState} from 'react'
import {createRoot} from 'react-dom/client'
import {saveLanguage,resolveLanguage} from './language.js'
import {github,fluxer} from './links.js'
import {ArrowUpRight,ArrowRight,Book,Globe,Check,X} from './pixels.jsx'
import {chapters} from './guideContent.js'
import hero from '../guide/images/hero.jpg'
import './guide.css'

const shots=import.meta.glob('../guide/images/*/*.jpg',{eager:true,query:'?url',import:'default'})
// Reserve the actual frame before lazy loading so direct links stay on the right step.
const sizes={garage:[1434,1230],add:[2160,1395],setup:[1776,1302],ready:[1776,1302],repair:[1776,1302]}
const zip=github+'/releases/latest/download/PROJECT-OASIS-Windows-x64.zip'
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
      t('夜间切换近光和远光，检查前灯。保持近光，松开、踩下再松开刹车。使用「整条增亮」时，两侧尾灯应整条亮起，制动时增亮，松开后恢复原亮度。','At night, check low and high beams. Leave the low beams on and watch the rear as you press and release the brake. With Brighten full strip, both strips should brighten along their full length and then return to their original brightness.')
    ].map(s=><li key={s}><Check/>{s}</li>)}</ul>
    <p>{t('独立新增车进入改装店曾出现崩溃。试车时先避开改装店。','Mod shops have caused crashes with independent cars. Avoid them during your test drive.')}</p>
    <h3>{t('遇到问题','Troubleshooting')}</h3>
    {[
      [t('按 F4 没反应','F4 does nothing'),t('先确认装的是哪套菜单。退出游戏和启动器，在「我的车库」检查 ViceHook 和 F4 菜单状态及实际按键。使用 VISE Menu 时按 Insert 或自定义键。','Check which menu is installed. Close the game and launcher. In My Garage, check ViceHook, the F4 menu and its assigned key. VISE Menu uses Insert or your assigned key.')],
      [t('能看到车名，却刷不出来','The car is listed but won’t spawn'),t('完整重启游戏，让车辆在启动时注册。在「我的车库」打开「运行日志」，核对本次启动器路径和注册结果。替换车要按原车型名查找。','Restart the game fully so it can register the vehicle at startup. Check the current launcher path and registration in the garage log. For a replacement, search by the original car’s name.')],
      [t('修改后，游戏里还是旧效果','My changes don’t appear in game'),t('先打开最近保存的作品，确认修改还在。退出游戏，在 Windows 版重新生成并加入车库。更新独立车型时沿用原 ID，替换车则核对目标原车。到「我的车库」检查新成品已启用，再从同一套启动配置重新进游戏。只保存作品或升级工具会保留车库里的旧成品。','Reopen your latest project and check that it contains your edits. Close the game, rebuild in the Windows app and add the new build to the garage. Use the original ID for an add-on or check the target for a replacement. Confirm the build is enabled in My Garage and relaunch with the same setup. Saving a project or updating the app leaves the installed build unchanged.')],
      [t('刷出的是另一辆车','The wrong car appears'),t('在「整车」核对车型 ID，在「完成」核对交付方式。两辆独立车共用 ID 时，后入库的成品会更新同一项。想保留两个版本，给其中一个换新 ID，再生成、入库并重启。替换车则从原车名进入。','Check the ID in Vehicle and the delivery option in Finish. Two add-ons with the same ID update the same entry. To keep both versions, assign a different ID to one, rebuild, install and restart. For a replacement, spawn the original vehicle.')],
      [t('换启动器后进度不对','My progress changed after switching launchers'),t('先退出游戏，备份现有存档。核对「我的车库」中的启动器和游戏目录。更换 VODKA 版本时，回「一键配置」查看可继承进度的来源与时间，确认是自己的存档再复制。复制完成后，两个车库会各自保存。','Exit the game and back up the current saves. Check the launcher and game directory in My Garage. When switching VODKA versions, open Quick setup and verify the source and timestamp before copying progress. Each garage keeps its own saves after that copy.')]
    ].map(([q,a])=><details key={q}><summary>{q}</summary><p>{a}</p></details>)}
  </>
}

function Guide(){
  const [lang,setLang]=useState(currentLang)
  const [active,setActive]=useState(0)
  const [image,show]=useState(null)
  const nav=useRef(null)
  const readingPosition=useRef(null)
  const t=(zh,en)=>lang==='zh'?zh:en
  const editLink={href:'../vehicles/',target:'_blank',rel:'noopener',onClick:()=>{if(tabs.includes(langFromUrl()))saveLanguage(window,lang)}}
  function switchText(value){
    if(lang===value)return
    // The two translations can have very different heights on a phone.
    const anchor=[...document.querySelectorAll('article .kicker,article h2,article h3,.instructions li,figure,.route,details')]
      .find(node=>node.getBoundingClientRect().bottom>140)
    if(anchor&&document.querySelector('article').getBoundingClientRect().top<=140)
      readingPosition.current={anchor,top:anchor.getBoundingClientRect().top}
    setLang(value)
  }
  function select(value){
    if(lang===value)return
    const uri=new URL(location.href)
    uri.searchParams.set('lang',value)
    history.replaceState(null,'',uri)
    saveLanguage(window,value)
    switchText(value)
  }
  useLayoutEffect(()=>{
    document.documentElement.lang=t('zh-CN','en')
    document.title=t('车辆图文教程','Vehicle guide')+' · PROJECT OASIS'
    document.querySelector('meta[name="description"]').content=t('从第一辆 GLB 到游戏内刷车，用 AEON E 逐步练习车辆工坊。','Learn how to import, tune, build and spawn a car with the AEON E sample in PROJECT OASIS.')
    if(readingPosition.current){
      const {anchor,top}=readingPosition.current
      window.scrollBy({top:anchor.getBoundingClientRect().top-top,behavior:'instant'})
      readingPosition.current=null
    }
  },[lang])
  useEffect(()=>{
    const sections=chapters.map(c=>document.getElementById(c.id))
    const track=()=>setActive(Math.max(0,sections.findLastIndex(s=>s.getBoundingClientRect().top<Math.min(innerHeight*.42,200))))
    const onLanguage=()=>setLang(currentLang())
    const open=()=>document.getElementById(location.hash.slice(1)==='fit'?'parts':location.hash.slice(1))?.scrollIntoView({behavior:'instant'})
    open();track()
    window.addEventListener('scroll',track,{passive:true})
    window.addEventListener('resize',track)
    window.addEventListener('languagechange',onLanguage)
    return ()=>{window.removeEventListener('scroll',track);window.removeEventListener('resize',track);window.removeEventListener('languagechange',onLanguage)}
  },[])
  useEffect(()=>{
    const el=nav.current.querySelector('[aria-current]')
    const stack=nav.current.parentElement
    if(el&&stack.scrollHeight>stack.clientHeight){
      const y=el.getBoundingClientRect().top-stack.getBoundingClientRect().top
      if(y<0||y+el.offsetHeight>stack.clientHeight)stack.scrollTop+=y-stack.clientHeight/3
    }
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
          <div className="eyebrow"><Book/> {t('车辆工坊  /  图文教程','Vehicle workshop  /  Field guide')} · 1.1.0</div>
          <h1>{t('把你的车','Take your car')}<br/>{t('开进游戏','into the game')}<span>.</span></h1>
          <p>{t('第一次用？用内置的 AEON E 试换车漆，保留其他默认设置，生成后在 Windows 版入库。导入自己的车时，再按需检查分件、灯光和内饰。','New here? Repaint the built-in AEON E, keep the other defaults and build it. Install it on Windows. When you import your own car, check how the parts move, which lights come on and how the cabin looks.')}</p>
          <div className="actions">
            <a className="start" href="#import">{t('开始制作','Start the guide')} <ArrowRight/></a>
            <a className="quickUpdate" href="#update">{t('更新与修复','Update & repair')}</a>
          </div>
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
          {chapters.map(({id,stage,short,heading,panels,note},i)=>
            <section id={id} key={id}>
              <div className="kicker"><span>{num(i)} / {chapters.length}</span> {t(...short)} · {t(...stages[stage])}</div>
              <h2>{t(...heading)}</h2>
              {id==='import'&&<>
                <a {...editLink} className="inline">{t('打开网页版跟着做','Follow along in the web editor')} <ArrowUpRight/></a>
                <p className="note">{t('第一次做车？先试','New here? Try ')}<a href="#paint">{t('换车漆','a new paint colour')}</a>{t('，再去',' and then ')}<a href="#build">{t('检查与交付','build your car')}</a>{t('。已在使用 1.0.3？先看','. Using 1.0.3? Start with ')}<a href="#update">{t('一键更新','the update steps')}</a>{t('。','.')}</p>
              </>}
              {id==='update'&&<a href={zip} className="inline">{t('下载 GitHub 完整包，手动更新','Get the full Windows ZIP from GitHub')} ↓</a>}
              {id==='garage'&&<a href={zip} className="inline">{t('下载 Windows x64 完整包','Download for Windows x64')} ↓</a>}
              {panels.length>1&&<div className="subnav">{panels.map(({name,sub})=>
                <a key={name} href={'#tool-'+name}>{t(...sub)}</a>)}</div>}
              {panels.map(({name,sub,steps,caption})=>{
                const url=shots['../guide/images/'+lang+'/'+name+'.jpg']
                const [width,height]=sizes[name]??[1440,900]
                return <div key={name} className="panel" id={'tool-'+name}>
                  {panels.length>1&&<h3>{t(...sub)}</h3>}
                  <ol className="instructions">{steps.map((pair,n)=><li key={n}>{t(...pair)}</li>)}</ol>
                  {url&&<figure>
                    <button onClick={()=>show({url,caption:t(...sub)})} aria-label={t('放大查看','Enlarge')+' · '+t(...sub)}>
                      <img key={lang} loading={i?'lazy':'eager'} src={url} width={width} height={height} alt={t(...sub)+' · '+t(...caption)}/>
                      <span className="expand"><ArrowUpRight/></span>
                    </button>
                    <figcaption>{t(...caption)}</figcaption>
                  </figure>}
                  {id==='garage'&&name==='setup'&&<p className="note">{t(...note)}</p>}
                  {name==='setup'&&<details>
                    <summary>{t('升级后还要复制几 GB 缓存吗？','Do I need to copy the shader cache again?')}</summary>
                    <p>{t('升级软件或补齐程序文件时不用复制缓存。已有试车环境选「保留当前试车缓存」会继续使用原目录。如果出现「切回上一次的缓存」，也可切回旧目录。','Updating OASIS or restoring missing files leaves your shader cache alone. In an existing setup, Keep current cache reuses the same folder. Restore previous cache lets you switch back when available.')}</p>
                    <p>{t('新建独立车库时，复制兼容缓存可以减少首次启动等待，但会另占空间。不想复制就取消勾选，或在「启动预热」里选「重新预热」。','For a new garage, copying compatible cache files can shorten the first launch but takes extra space. To skip the copy, clear the checkbox or select Warm up again under Shader warm-up.')}</p>
                  </details>}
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
