'use strict';
// The native colour pass is opaque. Reconstruct the appearance of fixed,
// close-fitting layers in that pass. Never guess a black background, cut a
// BLEND material at 0.5 or convert dashboard graphics to exterior lamps.
const {coordinates}=require('./source-colours.cjs');
const assert=require('node:assert/strict');
const underlay=require('./cabin-underlay.cjs');
const relief=require('./cabin-decal-relief.cjs');
const SIZE=2048,PAD=8,REPEAT=10497,MIRROR=33648,CLAMP=33071;
const USED=1<<24,BLEND=1<<25,LIT=1<<26,FALLBACK=1<<27,CONFLICT=1<<28;
const linear=Float64Array.from({length:256},(_,i)=>{
  const x=i/255;
  return x<=.04045?x/12.92:((x+.055)/1.055)**2.4;
});
function byte(x){
  x=Math.max(0,Math.min(1,x));
  return Math.round(255*(x<=.0031308?12.92*x:1.055*x**(1/2.4)-.055));
}
function wrap(x,n,mode){
  if(x>=0&&x<n)return x;
  if(mode===CLAMP)return x<0?0:n-1;
  const span=mode===MIRROR?2*n:n;
  x-=span*Math.floor(x/span);
  return x<n?x:span-1-x;
}
function channel(images,map,n){
  const im=map&&images.get(map.imageIndex);
  if(!im||map.uv?.length!==2*n)return null;
  return {uv:map.uv,w:im.width,h:im.height,d:im.rgba,s:map.wrapS??REPEAT,t:map.wrapT??REPEAT,
    nearest:map.magFilter===9728&&[undefined,9728,9984,9986].includes(map.minFilter)};
}
// GLB maps can use different TEXCOORD streams, transforms and wrap modes.
// The importer has already applied KHR_texture_transform. Interpolate colour
// in linear light and coverage as a scalar, including across a repeat seam.
function lookup(map,a,b,c,r,s,t,out){
  const {uv,w,h,d,nearest}=map;
  const x=w*(r*uv[2*a]+s*uv[2*b]+t*uv[2*c]);
  const y=h*(r*uv[2*a+1]+s*uv[2*b+1]+t*uv[2*c+1]);
  if(nearest){
    const q=4*(wrap(Math.floor(x),w,map.s)+w*wrap(Math.floor(y),h,map.t));
    out[0]=linear[d[q]];out[1]=linear[d[q+1]];out[2]=linear[d[q+2]];out[3]=d[q+3]/255;
    return;
  }
  const i=Math.floor(x-.5),j=Math.floor(y-.5),u=x-.5-i,v=y-.5-j;
  const l=wrap(i,w,map.s),h1=wrap(j,h,map.t)*w;
  const right=wrap(i+1,w,map.s),h2=wrap(j+1,h,map.t)*w;
  const p=4*(h1+l),q=4*(h1+right),m=4*(h2+l),n=4*(h2+right);
  const A=(1-u)*(1-v),B=u*(1-v),C=(1-u)*v,D=u*v;
  for(let k=0;k<3;k++)out[k]=A*linear[d[p+k]]+B*linear[d[q+k]]+C*linear[d[m+k]]+D*linear[d[n+k]];
  out[3]=(A*d[p+3]+B*d[q+3]+C*d[m+3]+D*d[n+3])/255;
}
function material(p,images,model){
  const base=p.textures?.base??(!p.cabinGraphic&&p.imageIndex!=null?p:null);
  const light=p.textures?.emission??p.cabinGraphic;
  const n=p.positions.length/3,tex=channel(images,base,n),em=channel(images,light,n);
  const factor=p.cabinBaseFactor??[1,3,5].map(i=>linear[parseInt((p.color??'#ffffff').slice(i,i+2),16)]).concat(p.alpha??1);
  const rgb=p.cabinPbr?.emissiveFactor,strength=p.cabinPbr?.emissiveStrength??1;
  const active=!p.edit?.color&&!p.cabinEdit?.color&&rgb?.some(v=>v>0)&&strength>0;
  const missing=!!(active&&light&&!em),emit=!!active&&!missing;
  // Keep relative brightness of legends within one display when an HDR
  // material exceeds the range of this SDR atlas. Never clip each emissive
  // texel to white independently.
  const power=emit?Math.min(strength,1/Math.max(rgb[0],rgb[1],rgb[2])):0;
  const scale=emit?[rgb[0]*power,rgb[1]*power,rgb[2]*power]:null;
  // The existing emissive-only fallback already bound this map as RGB.
  // Do not add its energy again or treat its alpha as base transparency.
  const explicitBase=model?.document?.materials?.[p.materialIndex]?.pbrMetallicRoughness?.baseColorFactor;
  const graphic=!!p.cabinGraphic&&!base&&!!em&&!explicitBase&&!p.cabinVertexColor;
  return {p,tex,em,scale,factor,emit,graphic,missing,missingBase:!!base&&!tex,
    col:p.cabinVertexColor?.length===4*n?p.cabinVertexColor:null,blend:p.alphaMode==='BLEND'};
}
function sample(row,j,s,t,out,light){
  const {p,tex,factor,col,scale,em}=row,f=p.indices,a=f[j],b=f[j+1],c=f[j+2],r=1-s-t;
  if(tex)lookup(tex,a,b,c,r,s,t,out);else out.fill(1);
  for(let k=0;k<4;k++){
    out[k]*=factor[k]??1;
    if(col)out[k]*=r*col[4*a+k]+s*col[4*b+k]+t*col[4*c+k];
  }
  if(scale){
    if(em)lookup(em,a,b,c,r,s,t,light);else light.fill(1);
    for(let k=0;k<3;k++)out[k]=(row.graphic?0:out[k])+light[k]*scale[k];
  }
  if(!row.blend)out[3]=p.alphaMode==='MASK'&&out[3]<(p.alphaCutoff??.5)?0:1;
  else out[3]=Math.max(0,Math.min(1,out[3]));
}
// Sample the source footprint rather than a single nearest texel. Small
// white glyphs often rely *entirely* on alpha. Average premultiplied linear
// colour and coverage together so dark transparent texels cannot halo.
function footprint(row,j,g){
  let nx=1,ny=1;
  const f=row.p.indices,a=2*f[j],b=2*f[j+1],c=2*f[j+2];
  for(const map of [row.tex,row.emit&&row.em])if(map){
    const {w,h,uv}=map;
    const ux=w*(uv[b]-uv[a]),uy=h*(uv[b+1]-uv[a+1]),vx=w*(uv[c]-uv[a]),vy=h*(uv[c+1]-uv[a+1]);
    nx=Math.max(nx,Math.hypot(g.sx*ux+g.tx*vx,g.sx*uy+g.tx*vy));
    ny=Math.max(ny,Math.hypot(g.sy*ux+g.ty*vx,g.sy*uy+g.ty*vy));
  }
  g.nx=Math.min(4,Math.ceil(nx-1e-5));g.ny=Math.min(4,Math.ceil(ny-1e-5));
}
function foreground(row,j,s,t,g,out,aux,light){
  if(!g||g.nx*g.ny===1){sample(row,j,s,t,out,light);return}
  out.fill(0);let total=0;
  for(let y=0;y<g.ny;y++)for(let x=0;x<g.nx;x++){
    const dx=(x+.5)/g.nx-.5,dy=(y+.5)/g.ny-.5;
    const u=s+dx*g.sx+dy*g.sy,v=t+dx*g.tx+dy*g.ty;
    if(u<0||v<0||u+v>1)continue;
    sample(row,j,u,v,aux,light);
    for(let k=0;k<3;k++)out[k]+=aux[k]*aux[3];
    out[3]+=aux[3];total++;
  }
  if(!total){sample(row,j,s,t,out,light);return}
  if(out[3]>0)for(let k=0;k<3;k++)out[k]/=out[3];
  out[3]/=total;
}
// Trace only a short contact ray. Do not bake a free-standing pane, the far
// side of a panel, or a label across two independently moving components.
// Several coincident almost-transparent layers can precede an opaque one.
function composite(ctx,row,j,s,t,g,out,aux,light,at){
  if(!g)return false;
  if(!g.frame)g.frame=underlay.frame(row.p,j);
  if(!g.frame)return false;
  const closest=ctx.nearest();
  if(!closest)return false;
  let floor=1e-6,trans=1-out[3],normal=relief.begin(ctx,row,j,at,out[3]);
  for(let k=0;k<3;k++)out[k]*=out[3];
  for(let depth=0;depth<8&&trans>1e-7;depth++){
    const hit=closest(g.frame,s,t,floor,.005,row,j);
    if(!hit)return false;
    const next=hit.row;
    if(!next.factor||next.p.link!==row.p.link||next.missingBase||next.missing||hit.ambiguous||
       Math.abs(hit.dot)<.9)return false;
    if(hit.dot<0&&!next.p.doubleSided){
      const other=underlay.frame(next.p,hit.j),f=g.frame;
      if(!other||other.dx*f.dx+other.dy*f.dy+other.dz*f.dz<.9)return false;
    }
    sample(next,hit.j,hit.u,hit.w,aux,light);
    if(normal)normal=relief.add(ctx,normal,hit,trans*aux[3]);
    for(let k=0;k<3;k++)out[k]+=trans*aux[3]*aux[k];
    trans*=1-aux[3];floor=hit.distance+1e-6;
  }
  if(trans>1e-7)return false;
  g.relief=relief.encode(normal);
  return true;
}
function raster(row,tile,budget,visit,record,protect){
  const {p,uv,sheet}=row;
  const f=sheet.cabinChart?.indices??p.indices;
  if(f.length!==p.indices.length)return false;
  if(!tile.box){
    // A constant swatch cannot encode a spatially varying substrate. Static
    // emission is representable, an unparameterised BLEND surface is not.
    visit(0,0,1/3,1/3,null);
    return true;
  }
  const {width:w,height:h}=tile,grid=sheet.cabinGrid;
  for(let j=0;j<f.length;j+=3){
    const a=f[j]*2,b=f[j+1]*2,c=f[j+2]*2;
    const ax=uv[a]*SIZE-tile.x-.5,ay=uv[a+1]*SIZE-tile.y-.5;
    const bx=uv[b]*SIZE-tile.x-.5,by=uv[b+1]*SIZE-tile.y-.5;
    const cx=uv[c]*SIZE-tile.x-.5,cy=uv[c+1]*SIZE-tile.y-.5;
    const ux=bx-ax,uy=by-ay,vx=cx-ax,vy=cy-ay,d=ux*vy-uy*vx;
    const gx=grid&&(j/3%grid.w),gy=grid&&Math.floor(j/3/grid.w);
    const ix=grid?Math.ceil(gx*w/grid.w-.5):Math.max(0,Math.ceil(Math.min(ax,bx,cx)-1e-6));
    const ex=grid?Math.ceil((gx+1)*w/grid.w-.5)-1:Math.min(w-1,Math.floor(Math.max(ax,bx,cx)+1e-6));
    const iy=grid?Math.ceil(gy*h/grid.h-.5):Math.max(0,Math.ceil(Math.min(ay,by,cy)-1e-6));
    const ey=grid?Math.ceil((gy+1)*h/grid.h-.5)-1:Math.min(h-1,Math.floor(Math.max(ay,by,cy)+1e-6));
    if(ix>ex||iy>ey||Math.abs(d)<1e-10){
      if(protect){
        protect[Math.round(ax)+w*Math.round(ay)]=1;protect[Math.round(bx)+w*Math.round(by)]=1;
        protect[Math.round(cx)+w*Math.round(cy)]=1;
      }
      if(record&&Math.abs(d)<1e-10)record.degenerate++;
      continue;
    }
    budget.left-=(ex-ix+1)*(ey-iy+1);
    if(budget.left<0)return false;
    const g={sx:vy/d,tx:-uy/d,sy:-vx/d,ty:ux/d,nx:0};
    for(let y=iy;y<=ey;y++)for(let x=ix;x<=ex;x++){
      let s=(x-ax)*g.sx+(y-ay)*g.sy,t=(x-ax)*g.tx+(y-ay)*g.ty;
      if(grid){
        s=Math.max(0,Math.min(1,s));t=Math.max(0,Math.min(1,t));
        if(s+t>1){const total=s+t;s/=total;t/=total}
      }else if(s< -1e-6||t< -1e-6||s+t>1.000001)continue;
      visit(y*w+x,j,s,t,g);
    }
  }
  return true;
}
function merge(staged,k,v){
  const before=staged[k];
  if(!before){staged[k]=v;return}
  if(before&CONFLICT)return;
  // Reused UVs may depict two labels that lie over different substrates.
  // Require agreement to within one code value, never use last-writer-wins.
  if(Math.abs((before&255)-(v&255))>1||Math.abs((before>>8&255)-(v>>8&255))>1||
     Math.abs((before>>16&255)-(v>>16&255))>1)staged[k]=USED|CONFLICT;
  else staged[k]|=v&0xff000000;
}
// The game's bilinear footprint straddles an island even when the next
// texel centre is just outside its last face. Extend one texel into unused
// space only, and leave the boundary of any other covered region alone.
function skirt(staged,normals,protect,w,h){
  for(let k=0;k<staged.length;k++){
    if(staged[k]||protect[k])continue;
    const i=k%w;
    const src=i&&staged[k-1]&USED?k-1:i+1<w&&staged[k+1]&USED?k+1:
      k>=w&&staged[k-w]&USED?k-w:k+w<staged.length&&staged[k+w]&USED?k+w:-1;
    if(src<0)continue;
    const v=staged[src];
    if(!(v&(BLEND|LIT))||v&(CONFLICT|FALLBACK))continue;
    let safe=true;
    for(let y=k>=w?k-w:k;y<=k+w&&y<w*h&&safe;y+=w){
      for(let x=i?y-1:y;x<=y+Number(i+1<w);x++){
        const n=staged[x];
        if(protect[x]||n&USED&&(!(n&(BLEND|LIT))||n&(CONFLICT|FALLBACK))){safe=false;break}
      }
    }
    if(!safe)continue;
    staged[k]=v&~USED;
    if(normals)normals[k]=normals[src];
  }
}
function paintGroup(ctx,group,color,normal){
  const tile=group[0].tile,{width:w,height:h,x,y}=tile;
  const staged=new Uint32Array(w*h),seen=new Uint32Array(w*h);
  const normals=ctx.relief&&group.some(r=>r.blend)?new Uint32Array(w*h):null;
  const out=new Float64Array(4),aux=new Float64Array(4),light=new Float64Array(4);
  const budget={left:Math.min(ctx.remaining,32*1024*1024)},initial=budget.left;
  for(const row of group){
    row.uv=coordinates(row.sheet,tile);
    const ok=raster(row,tile,budget,(k,j,s,t,g)=>{
      const at=4*((y+Math.floor(k/w))*SIZE+x+k%w);
      const old=USED|color[at]|color[at+1]<<8|color[at+2]<<16;
      if(!row.report){merge(staged,k,old);return}
      if(row.missing||row.missingBase){merge(staged,k,old|FALLBACK);return}
      if(g&&!g.nx)footprint(row,j,g);
      foreground(row,j,s,t,g,out,aux,light);
      let flags=USED;
      if(row.blend&&out[3]<1-1e-7){
        if(!composite(ctx,row,j,s,t,g,out,aux,light,at)){merge(staged,k,old|FALLBACK);return}
        if(normals)merge(normals,k,g.relief==null?USED|FALLBACK:USED|g.relief);
        flags|=BLEND;
      }
      if(row.emit&&out[3]>0)flags|=LIT;
      if(flags===USED){merge(staged,k,old);return}
      // Static RGB has no HDR channel. Scale all three channels together
      // when out of gamut, to avoid clipping coloured displays to white.
      const gain=1/Math.max(1,out[0],out[1],out[2]);
      merge(staged,k,flags|byte(out[0]*gain)|byte(out[1]*gain)<<8|byte(out[2]*gain)<<16);
    },row.report,seen);
    if(!ok){
      for(const r of group)if(r.report)r.report.skipped='coverage-budget';
      ctx.remaining-=initial;return;
    }
  }
  ctx.remaining-=initial-budget.left;
  if(tile.box&&!group[0].sheet.cabinGrid)skirt(staged,normals,seen,w,h);
  seen.fill(0);
  // Count unique chart texels per part only after overlap resolution.
  for(let i=0;i<group.length;i++){
    const row=group[i],r=row.report;
    if(!r)continue;
    raster(row,tile,{left:initial},k=>{
      if(seen[k]===i+1)return;
      seen[k]=i+1;const v=staged[k],n=tile.box?1:w*h;
      r.covered+=n;
      if(v&CONFLICT)r.conflicts+=n;
      else if(v&FALLBACK)r.fallback+=n;
      else{
        if(row.blend&&v&BLEND)r.blended+=n;
        if(row.blend&&v&BLEND&&normals?.[k]&&!(normals[k]&(CONFLICT|FALLBACK)))r.normalBlended+=n;
        if(row.emit&&v&LIT)r.emitted+=n;
      }
    });
  }
  // Update only the affected texels and their existing filter margins.
  for(let j=-PAD;j<h+PAD;j++)for(let i=-PAD;i<w+PAD;i++){
    const k=tile.box?Math.min(h-1,Math.max(0,j))*w+Math.min(w-1,Math.max(0,i)):0;
    const v=staged[k];
    if(!(v&(BLEND|LIT))||v&(CONFLICT|FALLBACK))continue;
    const at=4*((y+j)*SIZE+x+i);
    color[at]=v&255;color[at+1]=v>>8&255;color[at+2]=v>>16&255;
    const q=normals?.[k];
    if(q&&!(q&(CONFLICT|FALLBACK))){
      normal[at]=q&255;normal[at+1]=q>>8&255;normal[at+2]=q>>16&255;
    }
  }
}
function apply(panels,sheets,detail,images,m,atlas,spec){
  const rows=[],groups=new Map(),parts=[],included=new Set();
  for(let i=0;i<panels.length;i++){
    const p=panels[i],tile=atlas.tiles[p.id];
    if(!tile||!p.indices?.length||!p.positions)continue;
    const row=p.cabinFinish?material(p,images,m.sourceModel):{p};
    included.add(p);rows.push(row);
    row.tile=tile;row.sheet=sheets[i];
    const key=tile.x+SIZE*tile.y;
    if(!groups.has(key))groups.set(key,[]);
    groups.get(key).push(row);
    if(row.blend||row.emit||row.missing){
      row.report={id:p.id,covered:0,blended:0,normalBlended:0,emitted:0,fallback:0,conflicts:0,degenerate:0};
      if(row.missing)row.report.missingEmission=true;
      if(row.missingBase)row.report.missingBase=true;
      parts.push(row.report);
    }
  }
  const displays=()=>require('./interior-display.cjs').bake(groups,detail,atlas,spec,
    {raster,footprint,foreground,merge,skirt,byte,SIZE,PAD,USED,LIT,CONFLICT});
  if(!parts.length){displays();return}
  const assigned=new Set(panels.map(p=>p.id));
  const reserved=new Set(Object.entries(atlas.tiles).filter(([id])=>!assigned.has(id))
    .map(([,t])=>t.x+SIZE*t.y));
  for(const p of m.parts||[])if(!included.has(p)&&p.indices?.length&&p.positions)rows.push({p});
  let nearest;
  const ctx={remaining:64*1024*1024,nearest(){
    if(nearest===undefined)nearest=underlay.index(rows);
    return nearest;
  }};
  if(atlas.report?.accepted&&rows.some(r=>r.blend)){
    ctx.normalStatus=atlas.report.decisions;
    ctx.relief=atlas.normal.slice();
  }
  for(const [key,group] of groups)if(group.some(r=>r.report)){
    if(reserved.has(key)||group.some(r=>!r.p.cabinFinish)){
      for(const r of group)if(r.report)r.report.skipped='shared-with-exterior';
      continue;
    }
    paintGroup(ctx,group,atlas.color,atlas.normal);
    for(const row of group)delete row.uv;
  }
  displays();
  require('./interior-pane.cjs').capture(rows,detail,m,spec);
  const result=detail.cabinDecals={parts,blended:0,normalBlended:0,emitted:0,fallback:0,conflicts:0};
  for(const r of parts)for(const k of ['blended','normalBlended','emitted','fallback','conflicts'])result[k]+=r[k];
  const n=parts.filter(r=>r.skipped||r.fallback||r.conflicts||r.missingEmission||r.missingBase).length;
  if(n)m.warnings?.push('有 '+n+' 件内饰的部分透明或显示区域缺少可靠底面、贴图或独立 UV，已保留原色。详见内饰贴花报告。');
  return result;
}
function validate(a){
  const report=a.cabinDecals;
  if(!report)return;
  const ids=new Set(a.cabinParts?.map(p=>p.id)),sums={blended:0,normalBlended:0,emitted:0,fallback:0,conflicts:0};
  assert(Array.isArray(report.parts)&&report.parts.length>0&&report.parts.length<=ids.size,
    'invalid cabin decal count');
  for(const r of report.parts){
    assert(ids.delete(r.id)&&Object.hasOwn(a.tiles,r.id),'unassigned or duplicate cabin decal');
    const tile=a.tiles[r.id],area=tile.width*tile.height;
    for(const k of ['covered','degenerate',...Object.keys(sums)])
      assert(Number.isSafeInteger(r[k])&&r[k]>=0,'invalid cabin decal coverage');
    if(r.skipped!==undefined)assert(['coverage-budget','shared-with-exterior'].includes(r.skipped)&&
      r.covered===0,'invalid skipped cabin decal');
    for(const key of ['missingEmission','missingBase'])if(key in r)assert(r[key]===true,'invalid cabin decal source');
    // A texel can be blended and illuminated. Neither can be counted for a
    // retained source pixel or a UV conflict.
    assert(r.covered<=area&&r.normalBlended<=r.blended&&r.fallback+r.conflicts+Math.max(r.blended,r.emitted)<=r.covered,
      'inconsistent cabin decal coverage');
    for(const key of Object.keys(sums))sums[key]+=r[key];
  }
  for(const key of Object.keys(sums))assert.equal(report[key],sums[key],'cabin decal total mismatch');
}
module.exports={apply,validate};
