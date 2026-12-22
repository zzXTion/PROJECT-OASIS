// Render the world from below the walkable plane. All three decks sample the
// same mirror, with a slight per-tile distortion and a falloff towards the eye.
export function makePavement(T,scene,renderer,mark,phone) {
  const mirror=new T.WebGLRenderTarget(512,288,{depthBuffer:true})
  const eye=new T.PerspectiveCamera()
  // A second, orthographic pass projects the robot's moving silhouette, lamps
  // and trees onto the floor. One monochrome mask serves all three decks.
  const shadowEye=new T.OrthographicCamera(-10,10,10,-10,.1,43)
  shadowEye.layers.set(1)
  const silhouette=new T.MeshBasicMaterial({color:0xffffff,side:T.DoubleSide})
  const side=phone?384:768
  const mask=new T.WebGLRenderTarget(side,side,{depthBuffer:false})
  const group=new T.Group()
  scene.add(group)
  const params={
    reflection:{value:mirror.texture},stamp:{value:mark},
    maskMap:{value:mask.texture},shadowMatrix:{value:new T.Matrix4()},
    res:{value:new T.Vector2()},hero:{value:new T.Vector2()},beat:{value:0}
  }
  const mat=new T.ShaderMaterial({uniforms:params,
    vertexShader:`
      varying vec3 vP;
      void main(){
        vec4 p=modelMatrix*vec4(position,1.);
        vP=p.xyz;
        gl_Position=projectionMatrix*viewMatrix*p;
      }
    `,
    fragmentShader:`
      uniform sampler2D reflection,stamp,maskMap;
      uniform mat4 shadowMatrix;
      uniform vec2 res,hero;
      uniform float beat;
      varying vec3 vP;
      float noise2d(vec2 n){return fract(sin(dot(n,vec2(127.1,311.7)))*43758.5453);}
      float shadow(){
        vec2 st=(shadowMatrix*vec4(vP,1.)).xy*.5+.5;
        float fade=1.-smoothstep(.38,.497,max(abs(st.x-.5),abs(st.y-.5)));
        if(fade==0.) return 0.;
        vec2 d=vec2(.0019,.0008);
        float occlusion=texture2D(maskMap,st).r*.28;
        occlusion+=.18*(texture2D(maskMap,st+d).r+texture2D(maskMap,st-d).r);
        occlusion+=.18*(texture2D(maskMap,st+vec2(-d.y,d.x)).r+texture2D(maskMap,st+vec2(d.y,-d.x)).r);
        return fade*occlusion;
      }
      void main(){
        vec2 p=vP.xz, q=p/0.86;
        vec2 f=abs(fract(q)-.5);
        float joint=smoothstep(.48,.5,max(f.x,f.y));
        float r=noise2d(floor(q)), rough=noise2d(floor(p*vec2(130.,230.)));
        vec3 base=mix(vec3(.013,.013,.082),vec3(.045,.042,.156),r*.75+rough*.18);
        vec2 plaza=p+vec2(0.,1.43);
        float lobby=length(plaza), room=length(p-vec2(0.,-32.));
        float x=abs(p.x);
        vec3 orange=vec3(1.,.18,.012);
        float onRoad=smoothstep(4.6,6.2,-p.y)*(1.-smoothstep(21.,23.,-p.y));
        float rail=abs(x-2.49);
        float nearest=length(vec2(x-2.86,mod(p.y+1.5,3.)-1.5));
        float spill=(.25*exp(-rail*2.)+.82*exp(-nearest*2.3))*onRoad;
        spill+=.16*exp(-abs(lobby-3.02)*2.5)+.34*exp(-abs(room-3.3)*2.);
        spill+=.58*exp(-length(vec2(x-4.5,p.y+30.5))*.96);
        // Warm pools around the pairs of arcade lamps. A cooler edge
        // light separates the parapet from the polished paving.
        spill+=.68*exp(-length(vec2(x-5.25,p.y+3.5))*2.55)
             +.45*exp(-length(vec2(x-5.75,p.y+1.15))*2.3)
             +.75*exp(-length(vec2(x-3.35,min(abs(p.y+5.7),abs(p.y+24.7))))*2.4);
        base+=vec3(.08,.08,.31)*exp(-abs(length(p)-7.48)*1.2)+orange*spill;
        float em=texture2D(stamp,vec2(.5)+plaza*vec2(.246,-.246)).a;
        base=mix(base,vec3(.96,.24,.018),(.73+.19*r+.07*rough)*em*(1.-smoothstep(2.58,2.81,lobby)));
        base+=vec3(.68,.46,1.)*.51*(1.-smoothstep(.072,.108,abs(lobby-2.91)));
        base+=orange*1.35*(1.-smoothstep(.033,.056,abs(lobby-3.02)));
        base+=orange*.34*step(.76,cos(atan(plaza.y,plaza.x)*24.))*(1.-smoothstep(.04,.06,abs(lobby-3.22)));
        base+=orange*vec3(1.8,1.4,1.)*(1.-smoothstep(.037,.069,rail))*onRoad;
        float dash=abs(fract((p.y-x*.64)/3.)-.5);
        base+=orange*(.93+.38*sin(beat*3.+p.y*1.6))*(1.-smoothstep(.055,.095,dash))*(1.-smoothstep(.52,.55,x))*onRoad;
        // Two inlaid curves guide the eye from the bridge to the turntable.
        float approach=smoothstep(21.,22.8,-p.y)*(1.-smoothstep(27.7,29.,-p.y));
        float trail=abs(x-(2.49-1.48*smoothstep(22.,27.8,-p.y)));
        base+=orange*approach*(.78*(1.-smoothstep(.06,.094,trail))+.18*exp(-trail*4.));
        vec2 uv=gl_FragCoord.xy/res;
        uv.y=1.-uv.y;
        uv+=vec2((r-.5)*.0015,(rough-.5)*.0045+(r-.5)*.004);
        vec3 reflected=texture2D(reflection,uv).rgb*.4;
        reflected+=texture2D(reflection,uv+vec2(.0008,.006)).rgb*.3;
        reflected+=texture2D(reflection,uv-vec2(.0008,.006)).rgb*.3;
        float grazing=pow(1.-abs(normalize(cameraPosition-vP).y),2.);
        vec3 c=base+reflected*(.08+grazing*.33)*(.82+rough*.16);
        c*=1.-joint*.44;
        vec2 a=hero-p;
        c*=1.-.67*exp(-dot(a,a)*6.);
        c*=1.-vec3(.70,.64,.40)*shadow();
        gl_FragColor=vec4(c,1.);
        #include <colorspace_fragment>
      }
    `})
  function slab(geo,z){
    const mesh=new T.Mesh(geo,mat)
    mesh.rotation.x=-Math.PI/2
    mesh.position.z=z
    group.add(mesh)
  }
  slab(new T.CircleGeometry(8,96),0)
  slab(new T.CircleGeometry(10.5,96),-32)
  slab(new T.PlaneGeometry(6,17),-15)
  let frame=0,interval=1
  return {
    resize(scale=1){
      renderer.getDrawingBufferSize(params.res.value)
      const {x,y}=params.res.value
      const width=Math.min(x,Math.round((phone?448:800)*scale))
      mirror.setSize(width,Math.max(1,Math.round(width*y/x)))
      interval=scale<.85?3:phone?2:1
      frame=0
    },
    draw(camera,pos,t){
      // Keep the shadow light anchored on a texel grid to avoid shimmer.
      const x=Math.round(pos.x*side/20)*20/side,z=Math.round((pos.z-1.7)*side/20)*20/side
      shadowEye.position.set(x-8,12,z-5)
      shadowEye.lookAt(x,0,z)
      shadowEye.updateMatrixWorld()
      params.shadowMatrix.value.multiplyMatrices(shadowEye.projectionMatrix,shadowEye.matrixWorldInverse)
      scene.overrideMaterial=silhouette
      renderer.setRenderTarget(mask)
      renderer.render(scene,shadowEye)
      renderer.setRenderTarget(null)
      scene.overrideMaterial=null
      params.hero.value.set(pos.x,pos.z)
      params.beat.value=t
      if (frame++%interval===0) {
        eye.copy(camera)
        eye.position.y*=-1
        eye.rotation.x=-camera.rotation.x
        group.visible=false
        renderer.setRenderTarget(mirror)
        renderer.render(scene,eye)
        renderer.setRenderTarget(null)
        group.visible=true
      }
      renderer.render(scene,camera)
    },
    dispose(){ mirror.dispose(); mask.dispose(); silhouette.dispose() }
  }
}

export function firmament(T,scene,rand) {
  const sky=new T.Mesh(new T.SphereGeometry(105,32,18),new T.ShaderMaterial({
    depthWrite:false,side:T.BackSide,
    vertexShader:`varying vec3 ray;
    void main(){ray=position;gl_Position=projectionMatrix*viewMatrix*modelMatrix*vec4(position,1.);}`,
    fragmentShader:`varying vec3 ray;
    void main(){
      vec3 d=normalize(ray);
      float h=exp(-abs(d.y+.14)*4.);
      vec3 c=mix(vec3(.002,.002,.03),vec3(.013,.014,.163),h);
      c+=vec3(.021,.007,.136)*pow(max(0.,-d.z),16.)*exp(-abs(d.y-.03)*7.);
      gl_FragColor=vec4(c,1.);
      #include <colorspace_fragment>
    }`}))
  sky.renderOrder=-2
  scene.add(sky)
  const coords=[],colors=[],sizes=[]
  for(let i=0;i<1150;i++){
    const a=rand()*Math.PI*2,y=rand()*1.65-.82
    const r=62*Math.sqrt(1-y*y)
    coords.push(Math.cos(a)*r,y*62,Math.sin(a)*r)
    colors.push(...new T.Color([0x7b8eff,0xc7daff,0xff6af8,0x6363f7][i%4]).toArray())
    sizes.push(i%15===0?12+rand()*10:1+rand()*3.1)
  }
  const geo=new T.BufferGeometry()
  geo.setAttribute('position',new T.Float32BufferAttribute(coords,3))
  geo.setAttribute('tint',new T.Float32BufferAttribute(colors,3))
  geo.setAttribute('diam',new T.Float32BufferAttribute(sizes,1))
  const stars=new T.Points(geo,new T.ShaderMaterial({
    uniforms:{time:{value:0}},transparent:true,blending:T.AdditiveBlending,depthWrite:false,
    vertexShader:`uniform float time; attribute float diam;attribute vec3 tint;varying vec3 c;varying float size;
    void main(){size=diam;c=tint*(.74+.26*sin(time*1.7+position.z));gl_PointSize=diam;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
    fragmentShader:`varying vec3 c;varying float size;
    void main(){vec2 p=abs(gl_PointCoord.xy-.5);float a=size<6.?.84:max(.75-length(p)*1.5,1.-step(.075,min(p.x,p.y)));gl_FragColor=vec4(c,a);
      #include <colorspace_fragment>
    }`
  }))
  scene.add(stars)
  return (camera,t)=>{
    stars.material.uniforms.time.value=t
    sky.position.copy(camera.position)
    stars.position.copy(camera.position)
  }
}
