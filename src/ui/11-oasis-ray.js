// Analytic showroom geometry. Shading runs on WebGL, including on adapters
// without RT cores. This does not trace the triangles of the displayed car.
(()=>{
 'use strict';
 const V=globalThis.VW,T=THREE;
 const varying='varying vec3 oasisPoint; varying float oasisDepth; uniform vec3 oasisRecess;\n';
 // Use the same curve on the default framebuffer and on the high-resolution
 // resolve target. Keep the under-floor mirror in linear space.
 const display=`
   if(cameraPosition.y>0.){
     gl_FragColor.rgb=ACESFilmicToneMapping(gl_FragColor.rgb);
     gl_FragColor=sRGBTransferOETF(gl_FragColor);
   }
 `;
 const light=`
 #include <tonemapping_pars_fragment>
 uniform float oasisCoat;
 uniform float oasisBounce;
 uniform vec3 oasisSky;
 uniform vec3 oasisSun;
 uniform vec3 oasisHorizon;
 uniform vec3 oasisAmbient;
 varying vec3 oasisPoint;
 varying float oasisDepth;
 float stripLight(float x,float span,float soft) {
   return 1.-smoothstep(span,span+soft,abs(x));
 }
 vec3 outsideSky(vec3 d,float blur) {
   float sunDot=max(0.,dot(d,oasisSun));
   vec3 horizon=oasisHorizon*mix(.16,1.,smoothstep(.015,.068+blur,d.y+d.x*.045));
   vec3 sky=mix(horizon,oasisSky,smoothstep(.08,.68,d.y));
   sky+=2.3*oasisHorizon*pow(sunDot,38.)+vec3(9.,14.,18.)*oasisHorizon*smoothstep(.996-blur*.12,.999,sunDot);
   return sky;
 }
 // Direction-only softboxes are also the non-raytraced compatibility path.
 vec3 softboxes(vec3 d,float blur) {
   float top=smoothstep(.1,.9,d.y);
   vec3 c=mix(vec3(.019,.014,.019),vec3(.62,.59,.62),top);
   c+=vec3(.28,.26,.25)*stripLight(d.y+.16,.045,.16);
   c+=vec3(.54,.5,.46)*stripLight(d.y-.085,.018,.06+blur);
   c+=vec3(1.7,1.68,1.74)*stripLight(d.y-.42,.054,.034+blur)*smoothstep(-.32,.32,d.z);
   c+=vec3(3.7,2.85,2.36)*stripLight(d.y-.28,.008,.017+blur)*smoothstep(-.58,.1,-d.x);
   c+=vec3(2.08,1.77,1.68)*stripLight(d.x-.16,.046,.095+blur)*smoothstep(.38,.72,d.y);
   c+=vec3(.86,.61,.52)*stripLight(d.y+.58,.04,.16+blur)*smoothstep(.1,.62,-d.x);
   return c*oasisAmbient;
 }
 // The side wall is a cylinder cut by the rear wall and the floor. The
 // model turns inside it, so intersections must start at the actual surface.
 float gallery(vec3 ro,vec3 rd,out vec3 hit,out vec3 n) {
   float t=1e4;float kind=0.;n=vec3(0.);
   if(rd.y<-.0001) {t=-max(ro.y,.001)/rd.y;kind=1.;n=vec3(0.,1.,0.);}
   if(rd.z<-.0001) {
     float wall=(-4.6-ro.z)/rd.z;
     if(wall<t) {t=wall;kind=2.;n=vec3(0.,0.,1.);}
   }
   if(oasisBounce>1.5) {
     vec2 xy=ro.xy-vec2(-.45,.52);
     float a=dot(rd.xy,rd.xy),b=dot(xy,rd.xy),c=dot(xy,xy)-25.;
     float side=(-b+sqrt(max(0.,b*b-a*c)))/max(.00001,a);
     if(side>0.&&side<t&&ro.z+side*rd.z<3.2) {
       t=side;kind=3.;n=vec3(-normalize(xy+side*rd.xy),0.);
     }
   }
   hit=ro+t*rd;
   return kind;
 }
 vec3 surfaceLight(vec3 p,vec3 d,float kind,float blur) {
   vec3 studio=softboxes(d,blur);
   if(kind<.5)return studio;
   if(kind<1.5) {
     float sun=stripLight(p.x+1.36,.045,.55+blur)*smoothstep(-1.6,-.8,p.z);
     float ring=stripLight(length(p.xz)-3.24,.014,.08+blur);
     return .68*studio+vec3(.037,.022,.018)+oasisHorizon*(.34*sun+.19*ring);
   }
   if(kind<2.5) {
     float radial=length(p.xy-vec2(-.76,.63));
     float rim=stripLight(radial-3.13,.02,.14+blur);
     float portal=1.-smoothstep(3.0-blur,3.1+blur,radial);
     return mix(.37*studio+vec3(.12,.047,.031),outsideSky(d,blur),portal)+oasisHorizon*1.1*rim;
   }
   float band=stripLight(p.z+.8,.22,.34+blur);
   float edge=stripLight(p.z+3.45,.044,.11+blur);
   return .77*studio+(.18+band+1.4*edge)*mix(vec3(.065,.048,.055),oasisHorizon*.7,smoothstep(.65,4.,p.x));
 }
 vec3 roomReflection(vec3 p,vec3 d,float blur) {
   vec3 result=vec3(0.);
   if(oasisBounce<.5){
     result=softboxes(d,blur)+smoothstep(.02,.65,-d.z)*outsideSky(d,blur)*.64;
   }else{
     vec3 h,n;
     float kind=gallery(p,d,h,n);
     result=surfaceLight(h,d,kind,blur);
     if(oasisBounce>2.5&&(kind==1.||kind==3.)) {
       vec3 d2=reflect(d,n),h2,n2;
       float kind2=gallery(h+.002*n,d2,h2,n2);
       vec3 bounce=surfaceLight(h2,d2,kind2,.11+blur);
       result+=bounce*(.14+.4*pow(1.-clamp(-dot(d,n),0.,1.),4.));
     }
   }
   return result;
 }
 `;
 const finish=`
 vec3 surfaceN=normalize((vec4(normal,0.)*viewMatrix).xyz);
 vec3 eyeRay=normalize(oasisPoint-cameraPosition);
 vec3 reflected=reflect(eyeRay,surfaceN);
 float grazing=pow(1.-clamp(dot(-eyeRay,surfaceN),0.,1.),4.);
 float spread=roughnessFactor*roughnessFactor;
 float footprint=min(.17,length(fwidth(reflected))*.23);
 vec3 oasisReflection=roomReflection(oasisPoint,reflected,.19*spread+footprint);
 vec3 metal=mix(vec3(.046),diffuseColor.rgb,metalnessFactor*.79);
 vec3 glossy=mix(metal,vec3(1.),grazing*(.3+.48*oasisCoat));
 glossy+=oasisCoat*(vec3(.072)+.11*grazing);
 float ao=1.;
 #ifdef USE_AOMAP
   ao=mix(1.,texture2D(aoMap,vAoMapUv).r,aoMapIntensity);
 #endif
 float shadow=mix(.39,1.,smoothstep(0.,.39,oasisPoint.y));
 outgoingLight=(totalDiffuse+totalSpecular*(.28+.23*oasisCoat))*shadow+totalEmissiveRadiance;
 outgoingLight+=oasisReflection*glossy*(.46+.10*oasisCoat-.41*spread)*shadow*ao;
 outgoingLight+=oasisAmbient*(.005+.125*diffuseColor.rgb)*shadow*ao;
 outgoingLight*=mix(1.,.072,smoothstep(.012,.139,oasisDepth));
 #include <opaque_fragment>
 `;
 function illuminate(mat,quality,coat,recess){
   mat.onBeforeCompile=shader=>{
     Object.assign(shader.uniforms,quality);
     shader.uniforms.toneMappingExposure={value:1};
     shader.uniforms.oasisCoat={value:coat};
     shader.uniforms.oasisRecess={value:recess};
     shader.vertexShader=varying+shader.vertexShader.replace('#include <begin_vertex>',
       '#include <begin_vertex>\n oasisPoint=(modelMatrix*vec4(transformed,1.)).xyz; oasisDepth=dot(vec3(position.xz,1.),oasisRecess);');
     shader.fragmentShader=light+shader.fragmentShader
       .replace('#include <lights_physical_fragment>',`
         vec3 dx=dFdx(normal),dy=dFdy(normal);
         float variation=.21*(dot(dx,dx)+dot(dy,dy));
         roughnessFactor=sqrt(min(1.,roughnessFactor*roughnessFactor+min(.14,variation)));
         #include <lights_physical_fragment>`)
       .replace('#include <opaque_fragment>',finish)
       .replace('#include <tonemapping_fragment>',display)
       .replace('#include <colorspace_fragment>','');
   };
 }
 // The low-lying plane samples the car from a separate mirrored camera.
 // Its shadow is anchored at the four measured tire contact patches.
 function floor(reflection,quality,radius){
   const uniforms={reflection:{value:reflection},quality,toneMappingExposure:{value:1},
     radius:{value:radius},viewportWidth:{value:1},resolution:{value:new T.Vector2()},extent:{value:new T.Vector2()},
     tires:{value:Array.from({length:4},()=>new T.Vector2())}};
   const mat=new T.ShaderMaterial({
     transparent:true,depthWrite:false,uniforms,extensions:{derivatives:true},
     vertexShader:`
       varying vec2 local;
       void main(){
         local=vec2(position.x,-position.y);
         gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
       }
     `,
     fragmentShader:`
       #include <tonemapping_pars_fragment>
       varying vec2 local;
       uniform vec2 resolution,extent,tires[4];
       uniform sampler2D reflection;
       uniform float quality,radius,viewportWidth;
       float noise(vec2 p){return fract(sin(dot(p,vec2(12.9898,78.233)))*43758.545);}
       void main(){
         vec2 u=gl_FragCoord.xy/resolution;
         // The plinth, rim and three brass index marks share car-local XZ.
         // Keep the projected orange inlay legible even on the far edge.
         float radial=length(local);
         float edge=radial-radius;
         float aa=max(.0001,.5*fwidth(radial));
         float lineWidth=max(.006,1.45*aa*resolution.x/viewportWidth);
         float disc=1.-smoothstep(-aa,aa,edge);
         float ring=1.-smoothstep(lineWidth-aa,lineWidth+aa,abs(edge+.022));
         float brass=smoothstep(.971,.988,cos(3.*atan(local.x,local.y)+.47));
         float mask=(1.-smoothstep(radius+.008,radius+.175,radial))*smoothstep(.0,.021,min(u.x,1.-u.x));
         if(mask<=0.)discard;
         vec2 a=abs(local)/extent;
         float dist=length(max(a-vec2(.65,.78),vec2(0.)));
         float shadow=.74*exp(-3.35*dist*dist)+.23*exp(-10.*dist*dist);
         for(int i=0;i<4;i++){
           vec2 v=(tires[i]-local)*vec2(4.2,3.);
           shadow=max(shadow,.99*exp(-.63*dot(v,v)));
         }
         u.y=1.-u.y;
         float rough=smoothstep(.59,.99,u.y);
         float jitter=noise(floor(gl_FragCoord.xy*vec2(.16,1.)))-.5;
         vec2 smear=vec2(.0015,.0035+.027*rough);
         u.y+=jitter*smear.y;
         vec4 r=texture2D(reflection,u);
         if(quality>.5) {
           r=.4*r+.21*(texture2D(reflection,u+smear)+texture2D(reflection,u-smear))
                  +.09*(texture2D(reflection,u+2.*smear)+texture2D(reflection,u-2.*smear));
         }
         if(quality>1.5) {
           vec2 s=vec2(-smear.x*2.,smear.y*.5);
           r=.64*r+.18*(texture2D(reflection,u+s)+texture2D(reflection,u-s));
         }
         float fade=1.-smoothstep(.685,1.,u.y);
         float weight=.23*fade*(1.-.64*shadow);
         float seam=smoothstep(-.052,-.022,edge)*(1.-smoothstep(0.,.106,edge));
         float metal=.72*disc;
         float key=exp(-40.*(u.x-.25)*(u.x-.25));
         vec3 base=vec3(.018,.015,.016)+vec3(.020,.008,.002)*key;
         base*=.95+.05*noise(floor(local*205.));
         vec3 rgb=mix(metal*base,vec3(.0011,.00083,.0011),shadow)+r.rgb*vec3(.74,.71,.68)*weight;
         float alpha=mix(metal+(1.-metal)*r.a*weight,1.,shadow);
         rgb=mix(rgb,vec3(.001),seam*.87);
         alpha=mix(alpha,1.,seam*.87);
         rgb=mix(rgb,vec3(.86,.156,.018)*(.78+brass*2.8),ring);
         alpha=mix(alpha,1.,ring);
         gl_FragColor=vec4(rgb/max(.001,alpha),mask*alpha);
         ${display}
       }
     `
   });
   const plane=new T.Mesh(new T.PlaneGeometry(12,12),mat);
   plane.rotation.x=-Math.PI*.5;plane.renderOrder=-100;
   return plane;
 }
 V.ui.oasisRay={floor,illuminate};
})();
