// Only high-detail geometry for the 48 vehicles without a menu portrait.
// File ranges, dimensions and digests apply to the user's local 1.0.2.1 archive.
(() => {
  'use strict';
  const V=globalThis.VW;
  const ids=Object.freeze([
    'airmule','baletrailer','bus2_dmg','bus2_frag','dzy200','dzy80',
    'freight','freightcar','freightgrain','freighttrailer','graintrailer','inflatabletowring',
    'metromule','metrotrain2','muckspreader','pulsebike','quadtrailer','sprayer',
    'spreader','tankercar','traileradvert','trailerbaggage1','trailerbaggage2','trailerboats1',
    'trailerboats2','trailerboats3','trailerboats4','trailerboats5','trailerbox','trailercar',
    'trailerfood','trailerfuel','trailergenerator','trailergooseneck','trailerjetfuel','trailerlivestock',
    'trailermotorbike','trailers','trailersmall','trailersmoker','trailertip','traileruld1',
    'traileruld2','trailerwyman','train','traincar2','voyager','wheelchair'
  ]);
  // These two vehicles have no replacement templates in the compiler index.
  const extra={
    inflatabletowring:[1,[
      [71850635280,9821,36528,"7c40338fdc2633060db5753145f5991a88639ab0c37428427ec599db29905d96"],
      [71850645104,219440,458752,"2bf1fe4f772fdae74694dee2963860395eddcecb58b423d3cbfac049bef7eb7e"],
      [71850864544,42340,56032,"c8d4a4edeca6a57344ac6539c96d29af6537fc08821c3720b6680a9c57c7da34"]
    ]],
    wheelchair:[1,[
      [71794003984,15824,56512,"09a5d3fe74c461fc6126a19cf9ff90c1d8a9fe1bf84097370e98f5691647b930"],
      [71794019808,437067,983040,"bc03eca836399272f928ba21490b8c1c6f6788187502090c0e600ba6c30065ed"],
      [71794456880,9374,11136,"131015f215537267ae97d6be63a0658b124c41edcdb4bf9967520f5365309827"]
    ]]
  };
  let studio,epoch=0;
  async function ready(generation){
    if(V.ui?.foreground?.active===false)await V.ui.foreground.wait();
    if(generation!==epoch)throw new DOMException('Preview cancelled','AbortError');
  }
  async function readModel(id,file,generation){
    if(file?.size!==76155065056)throw Error('Unsupported levels.rpf');
    const [nc,blocks]=extra[id]||V.compiler.stockIndex[id][2];
    const size=rows=>rows.reduce((a,row)=>a+row[2],0);
    const cpu=size(blocks.slice(0,nc)),gpu=size(blocks.slice(nc));
    const data=new Uint8Array(16+cpu+gpu);
    const head=new DataView(data.buffer);
    [0x38435352,0x1f62,cpu|6,gpu|2].forEach((v,i)=>head.setUint32(i*4,v,true));
    let pos=16;
    for(const [start,packed,plain,checksum] of blocks){
      await ready(generation);
      const part=file.slice(start,start+packed);
      const input=part.stream?part.stream():new Blob([await part.arrayBuffer()]).stream();
      const reader=input.pipeThrough(new DecompressionStream('deflate')).getReader();
      const limit=pos+plain,from=pos;
      for(;;){
        const {done,value}=await reader.read();
        if(done)break;
        if(pos+value.length>limit){await reader.cancel();throw Error('Unexpected preview size')}
        data.set(value,pos);pos+=value.length;
      }
      if(pos!==limit||await V.io.digest(data.subarray(from,pos))!==checksum)
        throw Error('Stock geometry mismatch: '+id);
    }
    await ready(generation);
    return V.native.fragment.layout(data.buffer);
  }
  function makeStudio() {
    const T=THREE,w=512,h=256;
    const renderer=new T.WebGLRenderer({alpha:true,antialias:true,preserveDrawingBuffer:false});
    renderer.setSize(w*2,h*2);
    renderer.shadowMap.enabled=true;renderer.shadowMap.type=T.PCFSoftShadowMap;
    renderer.setClearColor(0,0);
    const image=document.createElement('canvas');image.width=w;image.height=h;
    const g=image.getContext('2d',{willReadFrequently:true});
    const scene=new T.Scene(),camera=new T.OrthographicCamera(-1,1,.5,-.5,.1,10);
    const body=new T.Group(),shadow=new T.Mesh(new T.PlaneGeometry(6,6),new T.ShadowMaterial({opacity:.42,color:0x181529}));
    shadow.receiveShadow=true;shadow.rotation.x=-Math.PI/2;
    const sky=new T.HemisphereLight(0xf4f4ff,0x5b5867,.59);
    const main=new T.DirectionalLight(0xfffbec,3.28);
    main.position.set(2,5,1.2);main.castShadow=true;
    const sc=main.shadow.camera;sc.left=-.84;sc.right=.84;sc.top=.84;sc.bottom=-.84;sc.near=.1;sc.far=10;
    main.shadow.mapSize.set(2048,2048);main.shadow.bias=-.00015;main.shadow.normalBias=.00065;
    const soft=new T.DirectionalLight(0xe2e4ff,1.2);soft.position.set(.3,2,-3);
    const fill=new T.DirectionalLight(0xc48fee,.6);fill.position.set(-3,.7,2);
    scene.add(body,shadow,sky,main,soft,fill);
    const env=document.createElement('canvas');env.width=512;env.height=256;
    const c=env.getContext('2d'),bands=c.createLinearGradient(0,0,0,256);
    for(const [p,color] of [[0,'#dad7ff'],[.32,'#dfe6ff'],[.48,'#423757'],[.55,'#191527'],[.78,'#494769'],[1,'#dadce6']])bands.addColorStop(p,color);
    c.fillStyle=bands;c.fillRect(0,0,512,256);c.fillStyle='#fffef0';c.fillRect(35,54,245,42);c.fillRect(347,70,115,22);
    const map=new T.CanvasTexture(env);map.mapping=T.EquirectangularReflectionMapping;map.colorSpace=T.SRGBColorSpace;
    scene.environment=map;
    const material=new T.MeshStandardMaterial({color:0x919198,roughness:.33,metalness:.29,side:T.DoubleSide,envMapIntensity:.57});
    function backdrop(){
      const grad=g.createLinearGradient(0,0,0,h);
      for(const [p,col] of [[0,'#d4d4e9'],[.17,'#d3d4e7'],[.27,'#b8bbd2'],[.38,'#c7c9df'],[.76,'#d3d5ed'],[1,'#bfc1d9']])grad.addColorStop(p,col);
      g.fillStyle=grad;g.fillRect(0,0,w,h);
      const left=g.createRadialGradient(-16,71,5,-16,71,292);
      left.addColorStop(0,'rgba(60,59,112,.48)');left.addColorStop(1,'rgba(99,100,151,0)');
      g.fillStyle=left;g.fillRect(0,0,w,h);
      const right=g.createRadialGradient(391,21,10,391,21,313);
      right.addColorStop(0,'rgba(255,255,255,.20)');right.addColorStop(1,'rgba(255,255,255,0)');
      g.fillStyle=right;g.fillRect(0,0,w,h);
    }
    function draw({gpu,levels}){
      // Render the decoded vertex streams directly. No GLB or game geometry is cached.
      for(const part of levels[0]){
        const faces=V.native.fragment.indices(gpu,part);
        if(!faces.length)continue;
        const {positions,normals}=V.native._preview.geometry(gpu,part.vb);
        const geom=new T.BufferGeometry();
        geom.setAttribute('position',new T.BufferAttribute(positions,3));
        geom.setIndex(new T.BufferAttribute(faces.includes(65535)?new Uint32Array(faces):faces,1));
        if(normals)geom.setAttribute('normal',new T.BufferAttribute(normals,3));
        else geom.computeVertexNormals();
        const m=new T.Mesh(geom,material);m.castShadow=true;m.receiveShadow=true;
        body.add(m);
      }
      if(!body.children.length)throw Error('Empty stock geometry');
      body.position.set(0,0,0);body.scale.setScalar(1);
      const bounds=new T.Box3().setFromObject(body),size=bounds.getSize(new T.Vector3()),scale=1/Math.max(...size.toArray());
      body.position.copy(bounds.getCenter(new T.Vector3())).multiplyScalar(-scale);
      body.scale.setScalar(scale);body.updateMatrixWorld();
      shadow.position.y=-size.y*scale/2-.0001;
      camera.position.set(2.3,(size.y/size.z>.4 ? .82 : .71),-1.88);
      camera.lookAt(0,0,0);camera.updateMatrixWorld();
      // Fit the projected silhouette of this exact mesh instead of assuming a sedan shape.
      const ext=new T.Box3(),pt=new T.Vector3();
      for(const m of body.children){
        const pos=m.geometry.attributes.position;
        for(let i=0;i<pos.count;i++)
          ext.expandByPoint(pt.fromBufferAttribute(pos,i).applyMatrix4(m.matrixWorld).applyMatrix4(camera.matrixWorldInverse));
      }
      const s=ext.getSize(new T.Vector3()),mid=ext.getCenter(new T.Vector3());
      const extent=Math.max(s.x/1.65,s.y/.70);
      camera.left=mid.x-extent;camera.right=mid.x+extent;camera.top=mid.y+extent/2;camera.bottom=mid.y-extent/2;
      camera.updateProjectionMatrix();
      backdrop();g.imageSmoothingQuality='high';
      // Keep the actual silhouette of each cast shadow, softening only the floor.
      shadow.visible=true;material.colorWrite=false;
      renderer.render(scene,camera);
      g.filter='blur(3px)';g.drawImage(renderer.domElement,0,0,w,h);g.filter='none';
      shadow.visible=false;material.colorWrite=true;renderer.render(scene,camera);
      g.drawImage(renderer.domElement,0,0,w,h);
      const bytes=g.getImageData(0,0,w,h).data;
      let dark=0;
      for(let i=0;i<bytes.length;i+=4)if(bytes[i]<105)dark++;
      if(dark<50)throw Error('Missing or empty rendered mesh');
      return new Promise((resolve,reject)=>image.toBlob(blob=>{
        if(blob?.type==='image/webp'&&blob.size>=500)resolve(blob);
        else reject(Error('WebP encoder unavailable'));
      },'image/webp',.94));
    }
    return {
      render(layout){
        try{return draw(layout)}
        finally{
          for(const m of body.children)m.geometry.dispose();
          body.clear();renderer.renderLists.dispose();
        }
      },
      dispose(){
        shadow.geometry.dispose();shadow.material.dispose();material.dispose();
        scene.environment=null;map.dispose();main.shadow.dispose();
        renderer.dispose();renderer.forceContextLoss();
      }
    };
  }
  function dispose(){
    epoch++;studio?.dispose();studio=null;
  }
  async function render(id,files){
    if(!ids.includes(id))throw Error('Unknown stock preview');
    const generation=epoch;
    const layout=await readModel(id,files?.levels,generation);
    await ready(generation);
    const target=studio??=makeStudio();
    try{
      const result=await target.render(layout);
      await ready(generation);
      return result;
    }catch(error){
      if(target===studio)dispose();
      throw error;
    }
  }
  V.stockModel=Object.freeze({ids,render,dispose});
})();
