'use strict';
// A patch stores source triangle numbers and clipped barycentric corners.
// Nothing depends on the vehicle ID, material label or GLB units.
const assert=require('node:assert/strict'),V=require('./workshop.cjs'),strips=require('./lamp-strips.cjs');
const unit=V.model.cuts.unit;
const object=v=>v&&typeof v==='object'&&!Array.isArray(v);
const vector=a=>Array.isArray(a)&&a.length===3&&a.every(Number.isFinite);
const sub=(a,b)=>a.map((x,i)=>x-b[i]),mix=(a,b)=>a.map((x,i)=>(x+b[i])/2);
const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const limit=6000;
const bad='灯光选区无效，请在当前模型上重新圈选。';
const dense='灯区过于复杂，请缩小选区或增加灯点间距。';
function capture(model,{selection,edges},view){
  const parts=[];
  for(const p of model.parts){
    const faces=selection[p.id]||[],cuts=edges[p.id]||[];
    if(faces.length||cuts.length)parts.push({id:p.id,count:p.indices.length/3,faces,
      edges:cuts.map(([i,inside])=>[i,inside])});
  }
  assert(parts.length,'没有选中可见表面，请放大后重新圈选。');
  return {view,parts};
}
function compile(model,coords,area,style='surface',queue,surfacePitch=.024,merged=false,refine=style==='surface'){
  const byId=new Map(model.parts.map(p=>[p.id,p]));
  assert(object(area)&&Number.isInteger(area.spacing)&&area.spacing>=8&&area.spacing<=80&&
    Array.isArray(area.patches)&&area.patches.length>=1&&area.patches.length<=(merged?24:12),bad);
  // Dot spacing stays in the saved selection for switching back. Do not
  // change continuous tessellation when editing a hidden dot-mode value.
  const pitch=style==='dots'?area.spacing/1000:surfacePitch;
  const triangles=[],original=[],seen=new Set(),owners=new Map(),covered=new Map();
  let surface=0,sourceCount=0,comparisons=0,front,aligned=true;
  for(const patch of area.patches){
    assert(object(patch)&&vector(patch.view)&&Math.abs(Math.hypot(...patch.view)-1)<.001&&
      Array.isArray(patch.parts)&&patch.parts.length>0&&patch.parts.length<=512,bad);
    const d=sub(coords.convert(patch.view),coords.convert([0,0,0])),length=Math.hypot(...d),view=d.map(x=>x/length);
    front??=view;
    if(dot(front,view)<.999)aligned=false;
    const ids=new Set();
    for(const row of patch.parts){
      const p=byId.get(row?.id);
      assert(p&&row.count===p.indices.length/3&&!ids.has(p.id)&&
        Array.isArray(row.faces)&&Array.isArray(row.edges)&&row.faces.length+row.edges.length>0,bad);
      ids.add(p.id);
      const used=new Set();
      const face=i=>{
        assert(Number.isInteger(i)&&i>=0&&i<row.count&&!used.has(i),bad);used.add(i);
        const positions=[0,1,2].map(j=>{
          const k=3*p.indices[3*i+j];
          return coords.convert([p.positions[k],p.positions[k+1],p.positions[k+2]]);
        });
        assert(positions.every(q=>vector(q)&&q.every(x=>Math.abs(x)<=4)),bad);
        return positions;
      };
      function add(a,b,c,view){
        assert(++sourceCount<=limit*2,dense);
        const key=[a,b,c].map(p=>p.map(x=>Math.round(x*1e6)).join(',')).sort().join('|');
        if(seen.has(key))return;
        seen.add(key);
        const n=cross(sub(b,a),sub(c,a)),size=Math.hypot(...n);
        if(size<1e-10)return;
        surface+=size/2;owners.set(p.id,(owners.get(p.id)||0)+size);
        const sign=dot(n,view)<0?-1:1,normal=n.map(x=>x*sign/size);
        if(sign<0)[b,c]=[c,b];
        // Use one translation per patch so adjacent source faces stay joined.
        const offset=v=>v.map((x,i)=>x+.0025*view[i]);
        function divide(a,b,c,depth){
          const verts=[a,b,c],sides=verts.map((q,i)=>Math.hypot(...sub(q,verts[(i+1)%3])));
          const longest=Math.max(...sides);
          if(longest>pitch*1.6&&depth<16){
            const i=sides.indexOf(longest),u=verts[i],v=verts[(i+1)%3],w=verts[(i+2)%3],mid=mix(u,v);
            divide(u,mid,w,depth+1);divide(mid,v,w,depth+1);
          }else{
            assert(triangles.length<limit,dense);
            triangles.push({verts:[a,b,c],normal});
          }
        }
        const tri=[offset(a),offset(b),offset(c)];
        original.push(tri);
        divide(...tri,0);
      }
      function include(i,list){
        const [a,b,c]=face(i);
        assert(Array.isArray(list)&&list.length>0&&list.length%6===0&&list.length<=6*limit,bad);
        for(let j=0;j<list.length;j+=2){
          const x=list[j],y=list[j+1];
          assert(Number.isInteger(x)&&Number.isInteger(y)&&x>=0&&y>=0&&x+y<=unit,bad);
        }
        const key=p.id+'/'+i,prior=covered.get(key)??{view,lists:[],size:0};
        comparisons+=prior.size*list.length/36;
        assert(comparisons<=500000,dense);
        const at=(v,j)=>{
          const x=v[j],y=v[j+1];
          return a.map((v,k)=>v+((b[k]-v)*x+(c[k]-v)*y)/unit);
        };
        for(let j=0;j<list.length;j+=6){
          const tri=list.slice(j,j+6);
          const pieces=prior.size?V.model.contour.uncovered(tri,prior.lists):tri;
          for(let k=0;k<pieces.length;k+=6)add(at(pieces,k),at(pieces,k+2),at(pieces,k+4),prior.view);
        }
        prior.lists.push(list);prior.size+=list.length;covered.set(key,prior);
      }
      for(const i of row.faces)include(i,[0,0,unit,0,0,unit]);
      for(const edge of row.edges){
        assert(Array.isArray(edge)&&edge.length===2,bad);
        include(...edge);
      }
    }
  }
  assert(triangles.length&&surface>=.000001,'灯区太小，请重新选择可见表面。');
  const dominant=[...owners].sort((a,b)=>b[1]-a[1])[0][0];
  function finish(fill){
    if(aligned)fill.coverDirection=front;
    fill.dominant=dominant;fill.areaMm2=Math.round(surface*1e6);
    const item={fill,view:front};
    if(queue)queue.push(item);
    else strips.expose([item],model.parts,coords);
    return fill;
  }
  // Give wide selections their own on-surface grid. Retry at a larger
  // pitch on budget overflow, retaining the old final fallback for large
  // saved projects. Dot mode always follows the user's spacing.
  const panelPitch=style==='surface'&&pitch<.08?pitch/(refine?5:3):0;
  const line=aligned&&strips.centerline(original,front,style==='dots'?pitch:.010,refine,panelPitch);
  // Dense strips share the whole vehicle budget. On overflow build() falls
  // back to the original per-patch budget before coarsening other panels.
  if(line&&(refine||line.panel||line.faces<=triangles.length))return finish(line);
  // Each address is a real corner of an emitted triangle. All triangles
  // remain lit, including the spaces between neighbouring control stations.
  const cells=new Map(),points=[],positions=[],normals=[],indices=[],stations=[],uv=[];
  for(const {verts,normal} of triangles){
    const center=verts[0].map((a,i)=>(a+verts[1][i]+verts[2][i])/3);
    const key=center.map(x=>Math.floor(x/pitch)).join('/');
    if(!cells.has(key)){
      const q=verts.reduce((a,b)=>Math.hypot(...sub(a,center))<Math.hypot(...sub(b,center))?a:b);
      const near=points.findIndex(p=>Math.abs(p[0]-q[0])<pitch&&Math.hypot(...sub(p,q))<pitch*.55);
      if(near<0)assert(points.length<2048,dense);
      cells.set(key,near<0?points.push(q)-1:near);
    }
    for(const q of verts){
      indices.push(indices.length);positions.push(...q);normals.push(...normal);
      stations.push(cells.get(key));uv.push(.5+q[0]/9,.5-q[2]/9);
    }
  }
  return finish({points,faces:triangles.length,
    positions:new Float32Array(positions),normals:new Float32Array(normals),
    indices:new Uint32Array(indices),stations,lampUV:new Float32Array(uv)});
}
function build(model,coords,areas,types,style='surface',shared=false){
  if(areas===undefined)return {};
  assert(object(areas)&&Object.keys(areas).every(k=>types.includes(k)),bad);
  // A large older selection may only fit at a coarser tessellation.
  // Retain its outline without requiring a hidden dot spacing adjustment.
  if(style==='surface'){
    for(const [pitch,refine] of [[.024,true],[.024,false],[.048,false]]){
      try{return batch(model,coords,areas,style,pitch,shared,refine)}
      catch(error){if(error.message!==dense)throw error}
    }
  }
  return batch(model,coords,areas,style,.080,shared,false);
}
function batch(model,coords,areas,style,pitch,shared,refine){
  const fills={},queue=[];
  let faces=0;
  for(const [name,area] of Object.entries(areas)){
    const data=compile(model,coords,area,style,queue,pitch,shared&&name.startsWith('taillight_'),
      refine&&strips.continuousName(name));
    queue.at(-1).secondary=style==='surface'&&strips.secondary.test(name);
    if(style==='surface')strips.orientTurn(queue.at(-1),name);
    faces+=data.faces;
    assert(faces<=limit,dense);
    fills[name]=data;
  }
  strips.expose(queue,model.parts,coords);
  return fills;
}
function attach(lamps,model,coords,parts,settings,types,shared=false){
  if(!settings.lampAreas)return;
  const fills=build(model,coords,settings.lampAreas,types,settings.lampStyle,shared),report={};
  for(const [name,fill] of Object.entries(fills)){
    assert(!Object.hasOwn(settings.lamps??{},name)&&!Object.hasOwn(settings.extraJoints??{},name),bad);
    const owner=parts.find(p=>p.id===fill.dominant||p.originId===fill.dominant);
    lamps.points[name]=fill.points;lamps.sources[name]='area';
    lamps.parents[name]=owner&&/^(headlightcase_[lr]f|taillightcase_[lr]|brakelight_m)$/.test(owner.link)?owner.link:'chassis';
    delete lamps.surfaces[name];
    report[name]={selection:settings.lampAreas[name],faces:fill.faces,areaMm2:fill.areaMm2,stations:fill.points.length};
  }
  if(!Object.keys(report).length)return;
  lamps.areas=report;lamps.layered=true;
  Object.defineProperty(lamps,'fills',{value:fills});
}
function section(name,fill,bone,address){
  const {positions,normals,indices,lampUV,points,stations}=fill;
  return {id:'@light/'+name,name,link:name,bone,role:'车灯',paintable:false,lampName:name,
    positions,normals,indices,lampUV,lampU:Int16Array.from(stations,i=>address(i,points.length))};
}
module.exports={build,capture,compile,attach,section};
