import '../garage.js'
import '../car.js'
import '../robot.js'
import {firmament} from './optics.js'

// Deterministic construction. All static blocks share two instanced draws.
export function buildWorld(T,scene,mark){
  let seed=1689
  function rand(){seed=(Math.imul(1664525,seed)+1013904223)>>>0;return seed/4294967296}
  const pick=arr=>arr[Math.floor(rand()*arr.length)]
  const sky=firmament(T,scene,rand)
  const TAU=Math.PI*2, mid=0x3a3873, night=0x151336, light=0xf9fbff, ember=0xff7b10
  const brick=[0x9c95ef,0x746ed2,0xabaaff,0x6961aa,0xb5b4f2]
  const foliage=[0x358cff,0x53ccff,0x4058ea,0x84e4ff,0x4b87ff]
  const blocks=[[],[]],flares=[]
  const arrival={value:1}
  function box(x,y,z,w,h,d,color,lit=false,angle=0){
    blocks[+lit].push({x,y,z,w,h,d,color,angle})
  }
  function ring(x,y,z,r,tint,thickness=.025,owner=scene){
    const mesh=new T.Mesh(new T.TorusGeometry(r,thickness,5,80),new T.MeshBasicMaterial({color:tint}))
    mesh.rotation.x=Math.PI/2
    mesh.position.set(x,y,z)
    owner.add(mesh)
  }
  function lightAt(x,y,z,size,color){
    flares.push([x,y,z,size,color])
  }
  function lamp(x,z){
    box(x,.27,z,.38,.54,.38,mid)
    box(x,.16,z,.43,.32,.43,night)
    box(x,.63,z,.35,.24,.35,0xffab41,true)
    box(x,.64,z,.36,.11,.36,0xfff9b0,true)
    box(x,.8,z,.38,.1,.38,0xacbae9)
    lightAt(x,.64,z,2.5,0xff761f)
  }
  function tree(x,y,z,s=1){
    box(x,y+.8*s,z,.26*s,1.6*s,.26*s,mid)
    for(const i of [-1,1]){
      box(x+i*.32*s,y+1.11*s,z,.55*s,.17*s,.19*s,0x353067)
      box(x+i*.56*s,y+1.3*s,z,.13*s,.44*s,.16*s,0x3c316e)
    }
    for(let i=-3;i<=3;i++)for(let j=-2;j<=2;j++){
      const m=1-i*i/14-j*j/8+rand()*.36
      if(m<.12) continue
      const h=.32*(1+Math.round(m*2.6))
      for(let b=0;b<Math.round(h/.32);b++){
        const c=b===0?pick([0x192565,0x1648bf,0x234aa6]):b+1>=Math.round(h/.32)?pick([0x7af8ff,0x7de3ff,0x419fff]):pick(foliage)
        box(x+i*.32*s,y+(1.36+b*.32)*s,z+j*.32*s,.319*s,.319*s,.319*s,c)
      }
    }
    for(let i=0;i<10;i++)box(x+(rand()-.5)*1.75*s,y+.15*s,z+(rand()-.5)*1.2*s,.36*s,(.18+rand()*.63)*s,.38*s,pick(foliage))
    lightAt(x,y+1.9*s,z,3.6*s,0x2562ff)
  }
  function foundation(z,r,start,end){
    const count=Math.ceil(TAU*r/.55)
    for(let i=0;i<count;i++){
      const a=i*TAU/count,x=Math.sin(a)*r,d=Math.cos(a)*r
      if(Math.abs(x)<3.1 && ((d>0&&start)||(d<0&&end))) continue
      const h=.25+Math.round(rand()*2)*.1
      box(x,h/2-.37,z+d,.56,h+.74,.34,pick(brick),false,a)
      if(i%6===0)lamp(x*.96,z+d*.96)
      if(i%8===1) box(x,h-.22,z+d,.48,.075,.38,ember,true,a)
    }
  }
  foundation(0,7.85,false,true)
  foundation(-32,10.38,true,false)
  for(const s of [-1,1]){
    for(let j=0;j<32;j++){
      const z=-7.25-j*.5
      box(s*2.87,-.12,z,.39,.55,.495,pick(brick))
      if(j%6===3)lamp(s*2.8,z)
    }
    for(const [x,z,y] of [[6.96,-1.56,.77],[6.62,2.4,.68],[4.8,5.41,.42],[8.3,-32,1.28],[7.72,-26.5,.92],[6.22,-24.65,.56]])tree(s*x,0,z,y)
    for(const z of [-5.7,-24.7])lamp(s*3.35,z)
  }

  function island(x,y,z,s,mode){
    for(let i=-3;i<=3;i++)for(let j=-3;j<=3;j++){
      const d=Math.hypot(i,j)
      if(d>3.3) continue
      const h=(3.6-d+rand()*1.4)*s*.15
      box(x+i*s*.29,y-h/2,z+j*s*.29,s*.289,h,s*.289,pick([0x736fc6,mid,0x4243a4,0x5758c3]))
      box(x+i*s*.29,y,z+j*s*.29,s*.29,.11*s,s*.29,pick(brick))
      if(rand()<.15)box(x+i*s*.29,y-.16*s,z+j*s*.29,s*.295,.08*s,s*.295,pick([0x9e83ff,0x3925a7,0xffb876]),true)
    }
    if(mode==='tree')tree(x,y,z,s*.42)
    if(mode==='town'){
      for(let i=-2;i<=2;i++){
        const h=s*(1.65-Math.abs(i)*.5)*(.55+.5*rand())
        const dx=x+i*s*.24
        box(dx,y+h*.5,z,.225*s,h,.38*s,pick(brick))
        box(dx,y+.48*h,z+.2*s,.03*s,.75*h,.04*s,pick([0xffb368,0x9dcfff,0xff77ed]),true)
        box(dx,y+h,z,.07*s,.17*s,.1*s,0xe4d7ff,true)
      }
    }
    if(mode!=='locked'&&rand()>.38)ring(x,y+.57*s,z,.73*s,0xff9440,.012*s)
    lightAt(x,y+.38*s,z,s*3.2,0x5234ec)
  }
  // Holographic islands do not share any collision surfaces with the real road.
  const iconPatterns={
    people:['0001111000','0011111100','0111111110','0110100110','0100000010','0100000010','0010000100','0001111000','0110110110','1100000011'],
    shirt:['0001001000','0110110110','1110000111','1100000011','1010000101','0010000100','0010000100','0010000100','0011111100'],
    building:['0011111000','0010101000','0011111000','0010101111','0011111101','0010101111','0011111101','0010101111','1111111111']
  }
  function hologram(x,y,z,type){
    const rows=iconPatterns[type]
    for (const [r,row] of rows.entries()){
      for(let c=0;c<row.length;c++)if(row[c]==='1'){
        box(x+(c-4.5)*.287,y+(rows.length-r)*.287,z,.281,.281,.32,pick([0x5383fc,0x89c3ff,0xc9dbff]),true)
      }
    }
    ring(x,y+.26,z,2,0xff973f,.031)
    lightAt(x,y+1.48,z+.17,5.44,0x1529a7)
  }
  function phantom(x,y,z,which){
    const s=Math.sign(x)
    island(x,y,z,2.46,which==='tree'?'tree':'locked')
    if (which!=='tree')hologram(x,y,z,which)
    const path=new T.CatmullRomCurve3([
      new T.Vector3(s*4.4,.04,-6.57),
      new T.Vector3(s*7,.11,-8),
      new T.Vector3(x*.77,y*.15,-10),
      new T.Vector3(x*1.22,y*.49,z+4),
      new T.Vector3(x,y,z+1.96)
    ])
    // Solid little dashes stay luminous even when the device renders at
    // reduced resolution. The silhouette is deliberately broken at the docks.
    const n=Math.round(path.getLength()/.79)
    const pt=path.getSpacedPoints(n)
    for(let i=0;i<n;i++){
      const v=pt[i].clone().lerp(pt[i+1],.45)
      const dir=pt[i+1].clone().sub(pt[i])
      const a=Math.atan2(dir.x,dir.z)
      for (const w of [-.35,.35]){
        box(v.x+w*Math.cos(a),v.y,v.z-w*Math.sin(a),.055,.06,dir.length()*.59,0x70afff,true,a)
      }
    }
  }
  phantom(-12.36,1.99,-15.8,'people')
  phantom(12.36,1.99,-15.7,'shirt')
  phantom(16.25,6.37,-28,'building')
  phantom(-16.65,6.36,-29,'tree')
  for(const args of [[-9.26,8.87,-42,1.56],[10,8.6,-36,1.75],[-33,1,-34,2],[47,12,-54,3],[20,8,-9,2.3],[-29,5,-4,2.8]])island(...args,'town')
  for(let i=0;i<17;i++){
    const a=(i+.5)*TAU/17
    if(Math.cos(a)<-.84)continue
    island(35*Math.sin(a),rand()*13-3,36*Math.cos(a)-12,1.5+rand()*2.2,i%4?'town':'tree')
  }
  for(let k=0;k<24;k++){
    const a=rand()*TAU
    const x=39*Math.sin(a),z=44*Math.cos(a)-9,y=(rand()-.45)*38
    for(let i=0;i<7;i++) box(x+i*.54,y+Math.round(Math.sin(i*.75))*.51,z,.53,.74+.4*rand(),.55,pick(brick))
  }
  for (const s of [-1,1]){
    lamp(s*5.25,-3.5)
    lamp(s*5.75,-1.15)
    for(let i=0;i<6;i++){
      box(s*(5.45+i*.26),.16,-3.05,.245,.28+.49*rand(),.32,pick(foliage))
    }
  }
  // Atmospheric falloff keeps the remote towers behind the holograms.
  scene.fog=new T.Fog(0x181866,36,69)
  const garage=window.createOasisGarage(T,mark)
  garage.position.z=-32
  scene.add(garage)
  const car=window.createOasisCar(T)
  const disc=new T.Group()
  disc.position.z=-32
  function cylinder(radius,h,y,color){
    const mesh=new T.Mesh(new T.CylinderGeometry(radius,radius,h,80),new T.MeshStandardMaterial({color,metalness:.23,roughness:.46}))
    mesh.position.y=y
    disc.add(mesh)
  }
  cylinder(3.24,.22,.11,0x28243f)
  cylinder(2.98,.02,.22,0x353250)
  ring(0,.152,0,3.24,0xff6400,.052,disc)
  ring(0,.228,0,3.06,0xffbc55,.024,disc)
  for(let i=0;i<12;i++){
    const mesh=new T.Mesh(new T.BoxGeometry(.3,.018,.075),new T.MeshBasicMaterial({color:0xffb14b}))
    const a=i*TAU/12
    mesh.position.set(2.85*Math.sin(a),.229,2.85*Math.cos(a))
    mesh.rotation.y=a
    disc.add(mesh)
  }
  car.position.y=.232
  disc.add(car)
  scene.add(disc)
  for(const sign of [-1,1]){
    // Posts for the two interactive placards near the central hub.
    box(sign*3.64,.43,-2.86,.106,.86,.106,mid)
    box(sign*3.64,.81,-2.86,.135,.17,.135,0xffb443,true)
    box(sign*3.64,.07,-2.86,.53,.14,.53,mid)
    lightAt(sign*3.64,.8,-2.86,1.05,0xff7628)
  }
  for (const [i,list] of blocks.entries()){
    const mat=i?new T.MeshBasicMaterial():new T.MeshLambertMaterial()
    // The island rises in a wave as the camera enters the monitor.
    // Cull blocks between the orbit camera and player at the edge of a deck.
    mat.onBeforeCompile=shader=>{
      shader.uniforms.arrival=arrival
      shader.vertexShader='uniform float arrival;\n'+shader.vertexShader.replace('#include <begin_vertex>',`
        #include <begin_vertex>
        vec3 center=instanceMatrix[3].xyz;
        float delay=min(length(center.xz)*.009,.42);
        float rise=smoothstep(delay,delay+.55,arrival);
        transformed.y-=(1.-rise)*(2.5+abs(center.y)*.86)/instanceMatrix[1].y;
        vec3 delta=cameraPosition-center;
        if(cameraPosition.y>0.&&length(delta.xz)<2.12&&center.y>.3)transformed=vec3(0.);
      `)
    }
    const instances=new T.InstancedMesh(new T.BoxGeometry(),mat,list.length)
    const temp=new T.Object3D(),c=new T.Color()
    list.forEach(({x,y,z,w,h,d,color,angle},index)=>{
      temp.position.set(x,y,z)
      temp.rotation.y=angle
      temp.scale.set(w,h,d)
      temp.updateMatrix()
      instances.setMatrixAt(index,temp.matrix)
      instances.setColorAt(index,c.setHex(color))
    })
    if(!i)instances.layers.enable(1)
    scene.add(instances)
  }
  scene.add(new T.HemisphereLight(0xe1e3ff,0x7b5cc6,1.58))
  const sun=new T.DirectionalLight(0xffe4cf,2.47)
  sun.position.set(-8,12,-5)
  scene.add(sun)
  const rim=new T.DirectionalLight(0x95aaff,1.71)
  rim.position.set(7,6,8)
  scene.add(rim)
  function point(x,y,z,hex,power,range){
    const p=new T.PointLight(hex,power,range)
    p.position.set(x,y,z)
    scene.add(p)
    lightAt(x,y,z,2.6,hex)
  }
  point(-3.82,2,-29.7,0xff7120,18,6)
  point(3.5,2.7,-32,0x779cff,26,6)
  point(0,3.9,-32,0xfff4dd,12,5.4)
  lightAt(0,9.22,-31.65,3.5,0xff7400)
  // A soft studio light for the helmet during its greeting.
  const fill=new T.PointLight(0xffe0c6,0,5.1)
  fill.position.set(2.1,2.38,1.48)
  scene.add(fill)
  // Only the nearest pool of lamplight needs a real moving light.
  const bounce=new T.PointLight(0xff7220,0,4.7)
  const lamps=flares.filter(([,y,,,c])=>y===.64&&c===0xff761f)
  scene.add(bounce)
  const pos=[],col=[],size=[]
  for(const [x,y,z,r,c] of flares){
    pos.push(x,y,z); col.push(...new T.Color(c).toArray());size.push(r)
  }
  const halos=new T.BufferGeometry()
  halos.setAttribute('position',new T.Float32BufferAttribute(pos,3))
  halos.setAttribute('tint',new T.Float32BufferAttribute(col,3))
  halos.setAttribute('radius',new T.Float32BufferAttribute(size,1))
  const glow=new T.ShaderMaterial({blending:T.AdditiveBlending,transparent:true,depthWrite:false,
    uniforms:{scale:{value:750}},
    vertexShader:`attribute vec3 tint;attribute float radius;varying vec3 c;uniform float scale;
      void main(){vec4 p=modelViewMatrix*vec4(position,1.); c=tint;gl_Position=projectionMatrix*p;
        gl_PointSize=clamp(scale*radius/max(.5,-p.z),.0,256.);}`,
    fragmentShader:`varying vec3 c;void main(){float r=length(gl_PointCoord.xy-.5);
      gl_FragColor=vec4(c,1.06*pow(max(0.,1.-2.*r),2.45));
      #include <colorspace_fragment>
    }`})
  scene.add(new T.Points(halos,glow))
  const diamond=new T.Group()
  const gem=new T.Mesh(new T.OctahedronGeometry(.42),new T.MeshBasicMaterial({color:0xff9621,wireframe:true}))
  diamond.add(gem)
  diamond.add(new T.Mesh(new T.OctahedronGeometry(.18),new T.MeshBasicMaterial({color:0xffd386})))
  scene.add(diamond)
  const hero=window.createOasisRobot(T,mark)
  scene.add(hero.group)
  const shadows=new T.Group()
  const shadowMaterial=new T.MeshBasicMaterial({color:0x090a24,transparent:true,opacity:.62,depthWrite:false})
  for(const [x,z] of [[-1.53,-1],[1.53,-1],[-1.53,1],[1.53,1],[0,0]]){
    const shadow=new T.Mesh(new T.CircleGeometry(1,28),shadowMaterial)
    shadow.rotation.x=-Math.PI/2
    shadow.scale.set(x?.64:2.29,x?.32:1.05,1)
    shadow.position.set(x,.235,z)
    shadows.add(shadow)
  }
  disc.add(shadows)
  return {hero,disc,setLanguage:garage.userData.setLanguage,update(camera,time,carTime,speed,near,height,reduce,greeting=0){
    arrival.value=reduce?1:Math.min(1,time*.79)
    const p=hero.group.position
    let energy=0,x=0,z=0
    for(const [lx,,lz] of lamps){
      const weight=Math.exp(-.92*((lx-p.x)**2+(lz-p.z)**2))
      energy+=weight
      x+=weight*lx
      z+=weight*lz
    }
    if(energy>.0001)bounce.position.set(x/energy,1.21,z/energy)
    bounce.intensity=Math.min(3.1,Math.sqrt(energy)*5.15)
    sky(camera,time)
    glow.uniforms.scale.value=height
    fill.intensity=greeting*5.6
    hero.update(time,speed,greeting)
    diamond.position.set(0,(near?2.64:9.28)+.13*Math.sin(time*2),-32)
    diamond.rotation.y=time*1.05
    disc.rotation.y=.85+carTime*.43
  }}
}
