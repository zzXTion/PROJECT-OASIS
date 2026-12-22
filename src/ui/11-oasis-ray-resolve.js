// Resolve the idle frame in the renderer, independently of browser CSS
// scaling. Geometry coverage is multisampled when the GPU supports it.
// Supersampling also filters shading inside triangles (paint and carbon).
(()=>{
 'use strict';
 const V=globalThis.VW,T=THREE;
 V.ui.oasisResolve=renderer=>{
   const gl=renderer.getContext(),caps=renderer.capabilities;
   const maxSamples=caps.isWebGL2?gl.getParameter(gl.MAX_SAMPLES):0;
   const camera=new T.Camera(),quad=new T.Scene(),target=new T.WebGLRenderTarget(1,1);
   const material=new T.ShaderMaterial({
     uniforms:{source:{value:target.texture},pixel:{value:new T.Vector2()}},
     blending:T.NoBlending,depthTest:false,depthWrite:false,toneMapped:false,
     vertexShader:`
       varying vec2 v;
       void main(){v=uv;gl_Position=vec4(position.xy,0.,1.);}
     `,
     fragmentShader:`
       varying vec2 v;
       uniform sampler2D source;
       uniform vec2 pixel;
       void main(){
         // Symmetric, separable tent. The input is premultiplied sRGB so
         // transparent hairlines cannot bleed black into the background.
         vec4 sum=vec4(0.);
         for(int i=0;i<4;i++){
           float x=float(i)-1.5;
           for(int j=0;j<4;j++){
             float y=float(j)-1.5;
             sum+=texture2D(source,v+vec2(x,y)*pixel*.345)*(2.5-abs(x))*(2.5-abs(y));
           }
         }
         gl_FragColor=sum/36.;
       }
     `
   });
   const mesh=new T.Mesh(new T.PlaneGeometry(2,2),material);mesh.frustumCulled=false;quad.add(mesh);
   function render(scene,view,size,level){
     const {width:w,height:h}=renderer.domElement;
     const maxPixels=[1.9e6,3.6e6,5.3e6,7.6e6][level];
     const scale=Math.min([1.35,2,2.45,3][level],Math.sqrt(maxPixels/(w*h)),caps.maxTextureSize/Math.max(w,h));
     if(scale<=1.08||!caps.isWebGL2){renderer.render(scene,view);return}
     const x=Math.round(w*scale),y=Math.round(h*scale);
     const samples=x*y<=3.6e6?Math.min(4,maxSamples):0;
     if(target.samples!==samples){target.dispose();target.samples=samples}
     target.setSize(x,y);
     renderer.setRenderTarget(target);
     size.set(x,y);
     try{renderer.render(scene,view)}
     finally{renderer.setRenderTarget(null);size.set(w,h)}
     material.uniforms.pixel.value.set(1/w,1/h);
     renderer.render(quad,camera);
   }
   return {render,dispose(){target.dispose();mesh.geometry.dispose();material.dispose()}};
 };
})();
