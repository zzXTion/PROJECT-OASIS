'use strict';
// Tiny two-strip test car, generated in memory. A cover sits in front of
// the left LED. Omit the right DRL to exercise automatic separation.
require('../src/model/00-format.js');
module.exports=function lampFixture({rightDay=true,loopDay=false}={}){
  const doc={asset:{version:'2.0',generator:'OASIS lighting study'},scene:0,scenes:[{nodes:[]}],nodes:[],meshes:[],materials:[],accessors:[],buffers:[{byteLength:0}],bufferViews:[]};
  const data=[];
  function acc(a,pos){
    const i=data.length;
    const view={buffer:0,byteOffset:doc.buffers[0].byteLength,byteLength:a.byteLength};
    doc.bufferViews.push(view);data.push(new Uint8Array(a.buffer));doc.buffers[0].byteLength+=Math.ceil(a.byteLength/4)*4;
    const entry={bufferView:i,componentType:pos?5126:5123,type:pos?'VEC3':'SCALAR',count:a.length/(pos?3:1)};
    if(pos)for(const k of ['min','max'])entry[k]=[0,1,2].map(j=>Math[k](...a.filter((_,i)=>i%3===j)));
    doc.accessors.push(entry);return i;
  }
  function mesh(name,points,indices,mat=0){
    const n=doc.nodes.length;
    doc.scenes[0].nodes.push(n);doc.nodes.push({name,mesh:n});
    const position=acc(new Float32Array(points.flatMap(([x,y,z])=>[-x,z,y])),true);
    doc.meshes.push({primitives:[{attributes:{POSITION:position},indices:acc(new Uint16Array(indices)),material:mat}]});
  }
  function box(name,center,span,mat=0,taper=1){
    const pts=[],ix=[];
    for(let i=0;i<8;i++)pts.push(center.map((x,k)=>x+(i&(1<<k)?1:-1)*span[k]*(k===0&&i>=4?taper:1)));
    for(let i=0;i<3;i++){
      const k=1<<i,m=1<<((i+1)%3),n=1<<((i+2)%3);
      ix.push(0,n,m,n,m|n,m,k,k|m,k|n,k|m,k|m|n,k|n);
    }
    mesh(name,pts,ix,mat);
  }
  for(const [name,rgba] of [['Paint',[.18,.38,.58,1]],['Tyre',[.04,.04,.04,1]],['Lamp housing',[.09,.08,.075,1]],['LED',[1,.9,.81,1]],['Window glass',[.27,.55,.7,.35]],['Lens glass',[.91,.96,1,.16]],['Tail LED',[1,.15,.08,1]]]){
    const m={name,pbrMetallicRoughness:{baseColorFactor:rgba,metallicFactor:.1,roughnessFactor:.25},doubleSided:true};
    if(rgba[3]<1)m.alphaMode='BLEND';
    if(name.includes('LED'))m.emissiveFactor=rgba.slice(0,3);
    doc.materials.push(m);
  }
  box('Body',[0,0,.515],[.95,2.15,.315],0,.96);
  box('Cabin',[0,-.125,1.08],[.78,1.04,.26],4,.8);
  box('Steering wheel',[-.38,.54,.875],[.15,.025,.15],1);
  for(const s of [-1,1]){
    const side=s<0?'left':'right';
    box('Door_'+side,[s*.94,0,.72],[.022,.722,.33]);
    for(const front of [true,false]){
      const points=[],faces=[];
      for(let i=0;i<24;i++){
        const theta=i*Math.PI/12,j=2*i,next=(j+2)%48;
        for(const t of [-1,1])points.push([s*.83+t*.12,(front?1:-1)*1.34+.34*Math.sin(theta),.34*(1+Math.cos(theta))]);
        faces.push(j,next,next+1,j,next+1,j+1);
      }
      mesh('wheel_'+(front?'front':'rear')+'_'+side,points,faces,1);
    }
    box('Headlight housing '+side,[s*.62,2.16,.642],[.226,.018,.104],2);
    const panel=(name,y,z,w,h,mat)=>mesh(name+' '+side,[[s*.62-w,y,z-h],[s*.62+w,y,z-h],[s*.62+w,y,z+h],[s*.62-w,y,z+h]],y>0?[0,2,1,0,3,2]:[0,1,2,0,2,3],mat);
    panel('headlight',2.185,.62,.179,.037,3);
    if(s<0||rightDay){
      if(loopDay){
        // Two concentric elliptical rims share 40 evenly spaced spokes.
        const pts=[],tri=[];
        for(let i=0;i<40;i++){
          const theta=i*Math.PI/20,j=2*i,next=(j+2)%80;
          for(const offset of [0,.012])pts.push([s*.62+(.175+offset)*Math.cos(theta),2.186,.71+(.028+offset)*Math.sin(theta)]);
          tri.push(j,next,next+1,j,next+1,j+1);
        }
        mesh('DRL '+side,pts,tri,3);
      }else panel('DRL',2.186,.71,.19,.012,3);
    }
    panel('taillight',-2.171,.635,.201,.042,6);
    if(s<0)panel('headlight lens',2.204,.65,.226,.104,5);
  }
  const buffer=Buffer.from(globalThis.VW.model._io.write(doc,data));
  return {name:'LightFixture.glb',mimeType:'model/gltf-binary',buffer};
};
