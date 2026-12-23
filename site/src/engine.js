import {boards,buildWorld} from './world.js'
import {makePavement} from './optics.js'

const clamp=(a,min,max)=>Math.min(Math.max(a,min),max)
const smooth=a=>a*a*(3-2*a)
const dist=Math.hypot
const mix=(a,b,u)=>a+(b-a)*u
const signs={
  ...boards,
  people:[-7.2,1.53,-8.9],shirt:[7.2,1.53,-8.9],building:[18.45,3.68,-20.8],
  landscape:[-18.6,3.72,-21.3]
}
const placards=Object.entries(boards)
function nearestBoard(x,z,radius){
  let closest=''
  for(const [name,[px,,pz]] of placards){
    const d=dist(x-px,z-pz)
    if(d<radius){closest=name;radius=d}
  }
  return closest
}
function walkable(x,z){
  if(nearestBoard(x,z,.47))return false
  if (Math.abs(x)<2.46 && z<0 && z>-24) return true
  if (dist(x,z)<7.07) {
    return !(Math.abs(x)>5.56&&Math.abs(z)>1.72||Math.abs(x)<1.02&&z>5.8)
  }
  if(dist(x,z+32)>9.48||z<-30.75||dist(x,z+32)<4.18) return false
  return !(Math.abs(x)>4.02&&z<-29.44||Math.abs(x)>6.4&&z<-25.2)
}

export async function createExperience(canvas,{phone,onLocation,onLost,onEntered,mount}){
  const T=window.THREE
  const renderer=new T.WebGLRenderer({canvas,antialias:true,alpha:false,powerPreference:'high-performance'})
  const scene=new T.Scene()
  const camera=new T.PerspectiveCamera(47,16/9,.09,128)
  camera.rotation.order='YXZ'
  const source=new Image()
  source.src='./mark.svg'
  await source.decode()
  const bitmap=document.createElement('canvas')
  // Use the same stepped silhouette on the floor, jacket and workshop.
  bitmap.width=62; bitmap.height=60
  const ctx=bitmap.getContext('2d')
  ctx.drawImage(source,0,0,62,60)
  const badge=ctx.getImageData(0,0,62,60)
  for(let i=3;i<badge.data.length;i+=4)badge.data[i]=badge.data[i]>167?255:0
  ctx.putImageData(badge,0,0)
  const mark=new T.CanvasTexture(bitmap)
  mark.magFilter=T.NearestFilter
  mark.colorSpace=T.SRGBColorSpace
  const world=buildWorld(T,scene,mark)
  world.hero.group.traverse(o=>{if(o.castShadow)o.layers.enable(1)})
  const floor=makePavement(T,scene,renderer,mark,phone)
  const pos=world.hero.group.position
  const held=new Set()
  const tags=Object.entries(signs).map(([id,xyz])=>[id,mount.querySelector('[data-tag='+id+']'),new T.Vector3(...xyz)])
  const v=new T.Vector3()
  let yaw=0,pitch=.16,face=0,speed=0,t=0,carTime=0,paused=false,freezeCar=false
  let location='',focus='',travel=null,spinStart=null,touch=[0,0],width=1,height=1
  let frame=0,last=0,playing=false,scale=1,trial=0,elapsed=0
  const reduce=matchMedia('(prefers-reduced-motion: reduce)').matches
  const rotated=()=>mount.dataset.rotated==='true'
  const panel=canvas.parentElement,art=panel.parentElement
  let mode='title',startedAt=0,screen,progress=0
  // The monitor and full-screen view share one renderer. Fit its physical
  // screen area to the viewport while interpolating the camera aspect.
  function fitScreen(u){
    const sx=mix(1,screen.sx,u),sy=mix(1,screen.sy,u)
    art.style.transform='translate('+screen.x*u+'px,'+screen.y*u+'px) scale('+sx+','+sy+')'
    camera.aspect=screen.ratio*sx/sy
    camera.updateProjectionMatrix()
  }
  function resize(){
    width=Math.max(1,mount.clientWidth);height=Math.max(1,mount.clientHeight)
    const w=Math.max(1,panel.offsetWidth),h=Math.max(1,panel.offsetHeight)
    const sx=width/w,sy=height/h
    screen={sx,sy,x:-art.offsetLeft-panel.offsetLeft*sx,y:-art.offsetTop-panel.offsetTop*sy,ratio:w/h}
    fitScreen(progress)
    camera.fov=width/height<1.52?53:47
    camera.updateProjectionMatrix()
    renderer.setPixelRatio(Math.min(phone?1.65:1.55,devicePixelRatio, (phone?1512:2160)/width)*scale)
    renderer.setSize(width,height,false)
    floor.resize(scale)
  }
  function clear(){held.clear();touch=[0,0];spinStart=null}
  const down=e=>{
    if(paused||!playing||mode!=='play'||e.metaKey||e.ctrlKey||e.altKey)return
    if(['KeyW','KeyA','KeyS','KeyD','ArrowLeft','ArrowRight','ArrowUp','ArrowDown','ShiftLeft','ShiftRight'].includes(e.code)){
      e.preventDefault();held.add(e.code)
      if (travel)travel=null
    }
  }
  const up=e=>held.delete(e.code)
  const pointer=e=>{
    if(!paused&&!travel&&mode==='play'){
      spinStart={x:e.clientX,y:e.clientY,id:e.pointerId}
      canvas.setPointerCapture(e.pointerId)
    }
  }
  function move(e){
    if(!spinStart||spinStart.id!==e.pointerId||paused||travel)return
    const dx=e.clientX-spinStart.x,dy=e.clientY-spinStart.y
    yaw-=(rotated()?dy:dx)*3.65/width
    pitch=clamp(pitch+(rotated()?-dx:dy)*1.8/height,-.09,.78)
    spinStart.x=e.clientX;spinStart.y=e.clientY
  }
  const release=()=>{spinStart=null}
  const lost=e=>{e.preventDefault();playing=false;cancelAnimationFrame(frame);onLost()}
  const off=[]
  function listen(el,event,fn){
    el.addEventListener(event,fn)
    off.push(()=>el.removeEventListener(event,fn))
  }
  listen(document,'keydown',down);listen(document,'keyup',up);listen(window,'blur',clear)
  listen(canvas,'pointerdown',pointer);listen(canvas,'pointermove',move)
  for (const event of ['pointerup','pointercancel','lostpointercapture'])listen(canvas,event,release)
  listen(canvas,'webglcontextlost',lost)
  const observer=new ResizeObserver(resize)
  observer.observe(mount)
  resize()
  function steer(dx,dz,dt){
    const length=Math.min(1,dist(dx,dz))
    const boost=held.has('ShiftLeft')||held.has('ShiftRight')?1.42:1
    const ox=pos.x,oz=pos.z
    if(length>.06){
      const a=Math.atan2(dx,-dz)+yaw
      const step=4.65*boost*length*dt
      const nx=pos.x+Math.sin(a)*step,nz=pos.z-Math.cos(a)*step
      if(walkable(nx,pos.z))pos.x=nx
      if(walkable(pos.x,nz))pos.z=nz
      face=-a
    }
    return clamp(dist(ox-pos.x,oz-pos.z)/(dt*4.65+.00001),0,1)
  }
  function go(dest){
    clear()
    const hub=dest==='hub'
    const to=hub?[0,.22,0,.16]:[-3.12,-23.97,-.118,.16]
    if(dest==='about'||dest==='join'){
      to[0]=dest==='about'?-2.98:2.98
      to[1]=-1.2
    }
    travel={from:[pos.x,pos.z,yaw,pitch],to,time:0,total:reduce?.01:1.42}
    travel.from[2]=to[2]+Math.atan2(Math.sin(yaw-to[2]),Math.cos(yaw-to[2]))
    face=0
  }
  function track(dt){
    if(travel){
      const route=travel
      route.time+=dt
      const u=clamp(route.time/route.total,0,1)
      const s=smooth(u)
      const [x,z,a,p]=route.to.map((b,i)=>mix(route.from[i],b,s))
      pos.set(x,0,z);yaw=a;pitch=p
      if(u>=1)travel=null
      return .8
    }
    if(paused)return 0
    const key=(a,b)=>Number(held.has(a)||held.has(b))
    return steer(key('KeyD','ArrowRight')-key('KeyA','ArrowLeft')+touch[0],key('KeyS','ArrowDown')-key('KeyW','ArrowUp')+touch[1],dt)
  }
  function updateTags(){
    const taken=[]
    for(const [name,element,anchor] of tags){
      if(!element)continue
      const board=Object.hasOwn(boards,name)
      const visible=pos.z>-5.5&&!travel
      if(visible){
        v.copy(anchor).project(camera)
        let x=width*(.5+v.x*.5)
        let y=height*(.5-v.y*.5)
        if(v.z>=0 && v.z<1 && Math.abs(v.x)<(board?.92:1.07)&&Math.abs(v.y)<.80){
          // Hidden labels measure zero. Measure after revealing so wider
          // translations stay on screen without flickering at the edges.
          if(element.hidden)element.hidden=false
          const w=element.offsetWidth/2+4, h=element.offsetHeight/2+4
          const factor=board?clamp(10.5/camera.position.distanceTo(anchor),.85,1.12):1
          const margin=w*factor+Math.max(3,width*.014)
          x=clamp(x,margin,width-margin)
          if(!board||name==='guide'){
            for(const prev of taken){
              if(Math.abs(x-prev.x)<prev.w+w&&Math.abs(y-prev.y)<prev.h+h)y=prev.y-prev.h-h
            }
          }
          if(y<h+height*.095){element.hidden=true;continue}
          taken.push({x,y,w,h})
          element.style.transform='translate3d('+x.toFixed(1)+'px,'+y.toFixed(1)+'px,0) translate(-50%,-50%) scale('+factor+')'
          element.hidden=false
          continue
        }
      }
      element.hidden=true
    }
  }
  function render(now){
    if(!playing)return
    frame=requestAnimationFrame(render)
    if(document.hidden){last=0;return}
    if(mode==='title'&&last&&now-last<(reduce?250:32))return
    if(mode==='zoom'){
      progress=reduce?1:smooth(clamp((now-startedAt)/1120,0,1))
      fitScreen(progress)
      if(progress===1){mode='play';onEntered()}
    }
    const delta=last?(now-last)*.001:.016
    last=now
    const dt=Math.min(.085,Math.max(0,delta))
    if(mode==='play' && t>1.9 && trial<40 && delta<.26 && !paused){
      elapsed+=delta;trial++
      if(trial===40 && elapsed>1.5){scale=elapsed>2.8?.63:.8;resize()}
    }
    t+=dt
    if(!freezeCar)carTime+=dt
    speed=mix(speed,track(dt),1-Math.exp(-dt*17))
    const greeting=1-smooth(clamp(progress*1.34,0,1))
    let angle=face-world.hero.group.rotation.y
    world.hero.group.rotation.y+=Math.atan2(Math.sin(angle),Math.cos(angle))*(1-Math.exp(-dt*18))
    if(mode!=='play')world.hero.group.rotation.y=-1.72*greeting
    const z=pos.z
    const near=smooth(clamp((-z-18)/6.4,0,1))
    const area=z<=-23.4?'shop':z< -5.6?'road':'hub'
    const selected=nearestBoard(pos.x,z,2.1)
    if(location!==area||focus!==selected){
      location=area;focus=selected
      onLocation(area,selected)
    }
    const idle=1-progress
    const drift=reduce?0:Math.sin(t*.35)
    const float=reduce?0:Math.sin(t*.61)
    const transit=travel?Math.sin(Math.PI*travel.time/travel.total):0
    // Ease the camera over the shoulder on the final approach. The path
    // and the controls keep their heading, so W still reaches the turntable.
    const close=smooth(clamp((-z-22)/6.1,0,1))
    const offset=near*(.47+.395*close)*smooth(clamp((pos.x+3.12)/2.95,0,1))
        *smooth(clamp((Math.cos(yaw)-.42)/.53,0,1))
    const viewYaw=yaw-offset-idle*(.781+.035*drift)
    const viewPitch=pitch-near*.215+close*.07-idle*(.104+float*.009)
    const targetFov=mix(48,width/height<1.52?53:47,progress)+near*5.5
    if(camera.fov!==targetFov){camera.fov=targetFov;camera.updateProjectionMatrix()}
    const back=(6.68-near*1.44)*Math.cos(viewPitch)+idle*.46
    const shift=near*(width/height<1.45?.98:1.51)+idle*(3.05+.14*drift)
    const dy=(2.18-.38*near+close*.27)+(6.6-2.1*near)*Math.sin(viewPitch)+idle*(.38+float*.073)+transit*.76
    camera.position.set(pos.x-Math.sin(viewYaw)*back+Math.cos(viewYaw)*shift,Math.max(1.12,dy),z+Math.cos(viewYaw)*back+Math.sin(viewYaw)*shift)
    // Keep the camera on the player's side of the workshop shell.
    if(camera.position.z< -29.98){
      const k=clamp((-29.98-z)/(camera.position.z-z),.45,1)
      camera.position.x=mix(pos.x,camera.position.x,k)
      camera.position.z=mix(z,camera.position.z,k)
    }
    camera.rotation.set(-viewPitch-transit*.055,-viewYaw,0,'YXZ')
    camera.updateMatrixWorld()
    if(mode==='play')updateTags()
    world.update(camera,t,carTime,speed,area==='shop',canvas.height,reduce,greeting)
    floor.draw(camera,pos,t)
  }
  return {
    go,clear,setLanguage:world.setLanguage,
    start(){pos.set(0,0,.22);playing=true;render(performance.now())},
    enter(){
      if(mode!=='title')return
      clear()
      mode='zoom'
      startedAt=performance.now()
    },
    reset(){
      clear();mode='title';progress=0;travel=null
      pos.set(0,0,.22);yaw=face=speed=0;pitch=.16
      world.hero.group.rotation.y=0
      paused=false;freezeCar=false
      fitScreen(0)
      requestAnimationFrame(()=>{if(playing&&mode==='title')resize()})
      last=0
    },
    pause(value){paused=value;clear()},
    stick(x,z){touch=[x,z]},
    holdCar(value){freezeCar=value},
    stop(){
      playing=false;cancelAnimationFrame(frame)
      observer.disconnect()
      off.forEach(fn=>fn())
      scene.traverse(o=>{o.geometry?.dispose();o.material?.map?.dispose();o.material?.dispose()})
      floor.dispose();renderer.dispose()
    }
  }
}
