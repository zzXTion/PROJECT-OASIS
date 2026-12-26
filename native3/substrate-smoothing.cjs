'use strict';
// Infer only a backing material. The caller keeps the original face indices,
// UVs, artwork, alpha and detail labels, even on an opaque printed patch.
const soft=new Set(['fabric','leather','suede','rubber']);
const locked=new Set(['manual','blend','mask','capacity','missing-texture','missing-alpha',
  'zero-area','artwork','transmission','unavailable','trim','shared-lamp-slot']);
function mode(z){
  const b=z.base,e=z.evidence;
  if(!b||z.alpha!=='opaque'||z.selector===57||z.prior===57||b.selector===57||
    locked.has(z.skip)||b.source==='manual'||e?.kind==='display'||
    z.protected&&!['contrast','vertex-color'].includes(z.skip))return 0;
  // Never let a guessed selector validate another guess. Conflicting hard
  // surfaces veto an adjoining patch even when its albedo is identical.
  if(b.kind!=='unknown'){
    return soft.has(b.kind)&&b.confidence>=.7&&b.source!=='prior'&&b.source!=='continuity'?2:-1;
  }
  if(e?.evidence?.risk==='unverified-metal'||e?.metallicKnown&&e.metallic>=.5||
    e?.confidence>=.7&&!['unknown','graphic'].includes(e.kind))return -1;
  return 1;
}
function compatible(a,b){
  const x=a.evidence,y=b.evidence;
  if(!x||!y)return true;
  // Allow colour steps, not an independent change in the PBR substrate.
  return !(x.metallicKnown&&y.metallicKnown&&Math.abs(x.metallic-y.metallic)>.25||
    x.roughnessKnown&&y.roughnessKnown&&Math.abs(x.roughness-y.roughness)>.25);
}
function find(parent,i){
  while(parent[i]>=0){
    if(parent[parent[i]]>=0)parent[i]=parent[parent[i]];
    i=parent[i];
  }
  return i;
}
function join(parent,a,b){
  let i=find(parent,a),j=find(parent,b);
  if(i===j)return;
  if(parent[i]>parent[j])[i,j]=[j,i];
  parent[i]+=parent[j];parent[j]=i;
}
// With shared source indices the UV endpoints are necessarily identical.
// A folded chart can still map both triangles to the same side of the edge.
// Check every contributing UV set. A constant swatch is valid on both sides.
function chart(uv,a,b,c){
  const x=uv[b*2]-uv[a*2],y=uv[b*2+1]-uv[a*2+1];
  const u=uv[c*2]-uv[a*2],v=uv[c*2+1]-uv[a*2+1];
  if(x===0&&y===0&&u===0&&v===0)return 0;
  return Math.sign(x*v-y*u)||NaN;
}
const next=i=>i%3===2?i-2:i+1;
function adjacent(p,n,visit){
  const ix=p.indices;
  // Buckets hold source edge offsets. Count all incidences before accepting
  // either side. Do not bridge a third sheet or a reused same-winding edge.
  const heads=new Uint32Array(2**Math.ceil(Math.log2(Math.min(2097152,2*n+2))));
  const links=new Uint32Array(ix.length),mask=heads.length-1;
  for(let i=0;i<ix.length;i++){
    const a=ix[i],b=ix[next(i)];
    if(a===b)continue;
    const hash=Math.imul(Math.min(a,b),0x9e3779b1)^Math.imul(Math.max(a,b),0x85ebca77);
    const h=(hash^(hash>>>16))&mask;
    links[i]=heads[h];heads[h]=i+1;
  }
  for(const head of heads){
    if(!head||!links[head-1])continue;
    let count=0;
    for(let i=head-1;i>=0&&count<=64;i=links[i]-1)count++;
    if(count>64)continue;
    for(let i=head-1;i>=0;i=links[i]-1){
      const a=ix[i],b=ix[next(i)];
      if(a>b)continue;
      let other=-1;
      for(let j=head-1;j>=0;j=links[j]-1){
        if(i===j)continue;
        const c=ix[j],d=ix[next(j)];
        if(c===a&&d===b||c===b&&d===a&&other>=0){other=-1;break}
        if(c===b&&d===a)other=j;
      }
      if(other>=0)visit(i,other);
    }
  }
}
function smooth(p,faceGroups,zones){
  const out=zones.map(z=>z.base),modes=zones.map(mode);
  if(!modes.includes(1)||!modes.includes(2)||p.cabinGraphic||p.emblem||p.cabinEdit?.color||
    p.cabinEdit?.cabinFinish&&p.cabinEdit.cabinFinish!=='auto')return out;
  const ix=p.indices,q=p.positions,n=faceGroups.length;
  if(!n||ix?.length!==3*n||!q||q.length%3||zones.length>64)return out;
  const maps=[...new Set([p.uv,...Object.values(p.textures??{}).map(t=>t?.uv)].filter(Boolean))];
  if(maps.some(u=>u.length!==q.length/3*2))return out;
  const normal=new Float32Array(n*3),mass=new Float64Array(n);
  for(let i=0;i<n;i++){
    const j=3*i,a=3*ix[j],b=3*ix[j+1],c=3*ix[j+2];
    const x=q[b]-q[a],y=q[b+1]-q[a+1],z=q[b+2]-q[a+2];
    const u=q[c]-q[a],v=q[c+1]-q[a+1],w=q[c+2]-q[a+2];
    const X=y*w-z*v,Y=z*u-x*w,Z=x*v-y*u,r=Math.hypot(X,Y,Z);
    if(!Number.isFinite(r)||modes[faceGroups[i]]===undefined)return out;
    if(!r)continue;
    mass[i]=r;normal[j]=X/r;normal[j+1]=Y/r;normal[j+2]=Z/r;
  }
  const sheet=new Int32Array(n).fill(-1),patch=new Int32Array(n).fill(-1);
  const touched=new Uint8Array(n),valid=modes.map(m=>m===1);
  const claims=zones.map(()=>({edges:0,patches:0,donors:new Set(),support:1}));
  const threshold=Math.cos(25*Math.PI/180);
  adjacent(p,n,(e,f)=>{
    const i=Math.floor(e/3),j=Math.floor(f/3),a=faceGroups[i],b=faceGroups[j];
    if(!modes[a]||!modes[b]||modes[a]<0&&modes[b]<0)return;
    const x=3*i,y=3*j;
    if(normal[x]*normal[y]+normal[x+1]*normal[y+1]+normal[x+2]*normal[y+2]<threshold)return;
    for(const uv of maps){
      if(chart(uv,ix[e],ix[next(e)],ix[next(next(e))])!==
         chart(uv,ix[f],ix[next(f)],ix[next(next(f))]))return;
    }
    if(modes[a]<0||modes[b]<0||a!==b&&!compatible(zones[a],zones[b])){
      if(modes[a]===1)valid[a]=false;
      if(modes[b]===1)valid[b]=false;
      return;
    }
    join(sheet,i,j);
    if(a===b){join(patch,i,j);return}
    if(modes[a]===modes[b])return;
    const target=modes[a]===1?i:j,donor=target===i?b:a;
    touched[target]=1;
    const claim=claims[faceGroups[target]];
    claim.edges++;claim.donors.add(donor);
  });
  // Vote by real area, never by triangle density. Each disconnected patch
  // needs its own direct shared edge to a trusted donor. A zone can group
  // many independent UV islands: one unsupported island vetoes the change.
  const total=new Float64Array(n),known=new Float64Array(n),owner=new Int8Array(n).fill(-1);
  for(let i=0;i<n;i++){
    const z=faceGroups[i],s=find(sheet,i);
    total[s]+=mass[i];
    if(touched[i])touched[find(patch,i)]=1;
    if(modes[z]!==2)continue;
    known[s]+=mass[i];
    const prev=owner[s];
    if(prev===-1)owner[s]=z;
    else if(prev>=0&&(out[prev].kind!==out[z].kind||out[prev].selector!==out[z].selector))owner[s]=-2;
  }
  for(let i=0;i<n;i++){
    const z=faceGroups[i];
    if(!valid[z]||patch[i]>=0)continue;
    const s=find(sheet,i);
    if(!touched[i]||owner[s]<0||!(known[s]>total[s]*.5)){valid[z]=false;continue}
    claims[z].patches++;
    claims[z].support=Math.min(claims[z].support,known[s]/total[s]);
  }
  for(let j=0;j<zones.length;j++)if(valid[j]&&claims[j].patches){
    const {donors,patches,edges,support}=claims[j],ids=[...donors].sort((a,b)=>a-b);
    const first=out[ids[0]];
    if(!first||ids.some(i=>out[i].kind!==first.kind||out[i].selector!==first.selector))continue;
    out[j]={...out[j],kind:first.kind,selector:first.selector,supported:true,
      confidence:Math.min(.85,...ids.map(i=>out[i].confidence)),source:'continuity',reason:'continuous-substrate',
      continuity:{original:out[j],donorZones:ids,patches,sharedEdges:edges,minSupport:support}};
  }
  return out;
}
module.exports={smooth};
