// Invert the actual donor cage at the final, reduced vertex positions. The
// visible position stays untouched. A whole island either binds or stays rigid.
(() => {
 'use strict';
 const V=globalThis.VW,M=V.compiler._drawable,{check,cageError}=M;
 const quant=v=>Math.round(65535*Math.min(1,Math.max(0,v)));
 const clamp=v=>Math.min(1.2,Math.max(-.2,v));
 function invert(c,x,y,z,q){
   const [a,b,d]=c.coeff;
   let s=.5,t=.5,u=.5;
   for(let k=0;k<12;k++){
     const i=a[1]+t*a[4]+u*(a[5]+t*a[7]),j=a[2]+s*a[4]+u*(a[6]+s*a[7]),l=a[3]+s*a[5]+t*(a[6]+s*a[7]);
     const m=b[1]+t*b[4]+u*(b[5]+t*b[7]),n=b[2]+s*b[4]+u*(b[6]+s*b[7]),o=b[3]+s*b[5]+t*(b[6]+s*b[7]);
     const p=d[1]+t*d[4]+u*(d[5]+t*d[7]),r=d[2]+s*d[4]+u*(d[6]+s*d[7]),v=d[3]+s*d[5]+t*(d[6]+s*d[7]);
     const det=i*(n*v-o*r)-j*(m*v-o*p)+l*(m*r-n*p);
     if(Math.abs(det)<1e-12)return Infinity;
     const ex=x-a[0]-s*i-t*(a[2]+u*a[6])-u*a[3];
     const ey=y-b[0]-s*m-t*(b[2]+u*b[6])-u*b[3];
     const ez=z-d[0]-s*p-t*(d[2]+u*d[6])-u*d[3];
     if(ex*ex+ey*ey+ez*ez<1e-16)break;
     const ss=clamp(s+(ex*(n*v-o*r)+ey*(l*r-j*v)+ez*(j*o-l*n))/det);
     const tt=clamp(t+(ex*(o*p-m*v)+ey*(i*v-l*p)+ez*(l*m-i*o))/det);
     const uu=clamp(u+(ex*(m*r-n*p)+ey*(j*p-i*r)+ez*(i*n-j*m))/det);
     if(ss===s&&tt===t&&uu===u)break;
     s=ss;t=tt;u=uu;
   }
   q[0]=quant(s);q[1]=quant(t);q[2]=quant(u);
   return cageError(c,x,y,z,q[0],q[1],q[2]);
 }
 // The inverse above gives the correct interior coordinates. Outside a
 // tapered volume, clamping each coordinate independently can land far
 // from the panel. Minimize distance on the actual trilinear boundary.
 // With two coordinates fixed the remaining variable is exactly linear.
 function boundary(c,x,y,z,q){
   const uv=q.map(n=>n/65535),target=[x,y,z];
   for(let step=0;step<6;step++){
     let delta=0;
     for(let k=0;k<3;k++){
       const b=uv[(k+1)%3],d=uv[(k+2)%3];
       const j=k===0?4:k===1?6:5,l=k===0?5:k===1?4:6,h=k===0?6:k===1?5:4;
       let num=0,den=0;
       for(let r=0;r<3;r++){
         const a=c.coeff[r],start=a[0]+b*a[1+(k+1)%3]+d*(a[1+(k+2)%3]+b*a[h]);
         const v=a[1+k]+b*a[j]+d*(a[l]+b*a[7]);
         num+=(target[r]-start)*v;den+=v*v;
       }
       if(den<1e-14)continue;
       const t=Math.max(0,Math.min(1,num/den));
       delta=Math.max(delta,Math.abs(t-uv[k]));uv[k]=t;
     }
     if(delta<1e-6)break;
   }
   const s=quant(uv[0]),t=quant(uv[1]),u=quant(uv[2]);
   const err=cageError(c,x,y,z,s,t,u);
   if(err<cageError(c,x,y,z,q[0],q[1],q[2])){q[0]=s;q[1]=t;q[2]=u}
 }
 function project(cells,limit,x,y,z,q,w,k,clip=false){
   let best=Infinity;
   for(const cell of cells){
     const {lo,hi}=cell;
     if(x<lo[0]-limit||x>hi[0]+limit||y<lo[1]-limit||y>hi[1]+limit||z<lo[2]-limit||z>hi[2]+limit)continue;
     let e=invert(cell,x,y,z,q);
     if(clip&&Number.isFinite(e)&&e>.00008&&best>.00008){
       boundary(cell,x,y,z,q);
       e=cageError(cell,x,y,z,q[0],q[1],q[2]);
     }
     if(e>=best||!(e<=limit))continue;
     best=e;w[k]=cell.id;w[k+1]=q[0];w[k+2]=q[1];w[k+3]=q[2];
   }
   return best;
 }
 // Split normals, LOD remaps, livery cuts and 16-bit draw breaks duplicate
 // seam vertices. Join them across draws on the SAME joint, within 0.18 mm.
 const seam=.00018,steps=[];
 for(let i=-1;i<=1;i++)for(let j=-1;j<=1;j++)for(let k=-1;k<=1;k++)steps.push((i*65536+j)*65536+k);
 function islands(parts,count){
   const parent=new Int32Array(count).fill(-1);
   function root(i){
     while(parent[i]>=0){
       const p=parent[i];
       if(parent[p]>=0)parent[i]=parent[p];
       i=p;
     }
     return i;
   }
   function link(a,b){
     a=root(a);b=root(b);
     if(a===b)return;
     if(parent[a]>parent[b]){const t=b;b=a;a=t}
     parent[a]+=parent[b];parent[b]=a;
   }
   const heads=new Map(),next=new Int32Array(count),v=new Float32Array(3*count);
   let base=0;
   for(const {positions:p,ids} of parts){
     v.set(p,3*base);
     for(let j=0;j<ids.length;j+=3){link(base+ids[j],base+ids[j+1]);link(base+ids[j],base+ids[j+2])}
     for(let i=0;i<p.length;i+=3){
       const x=p[i],y=p[i+1],z=p[i+2],a=base+i/3;
       const key=(Math.floor(x/seam)*65536+Math.floor(y/seam))*65536+Math.floor(z/seam);
       let duplicate=false;
       for(const step of steps){
         for(let t=heads.get(key+step);t;t=next[t-1]){
           const b=t-1,j=b*3,dx=x-v[j],dy=y-v[j+1],dz=z-v[j+2];
           if(dx*dx+dy*dy+dz*dz>seam*seam)continue;
           link(a,b);
           if(dx===0&&dy===0&&dz===0){duplicate=true;break}
         }
         if(duplicate)break;
       }
       if(!duplicate){next[a]=heads.get(key)||0;heads.set(key,a+1)}
     }
     base+=p.length/3;
   }
   return root;
 }
 function limitFor(name,part){
   if(part.damage===false||part.cabinFinish||part.mirrorLens||
      !['车身','车门','前盖','后盖','玻璃','车灯','车标','后视镜','其他'].includes(part.role))return 0;
   // A moving window or active wing must not borrow the adjacent panel's
   // volume. Its compact table entry will normally be NONE as well.
   if(part.role==='玻璃')return /^(window_|windscreen)/i.test(name) ? .008 : 0;
   if(part.role==='车灯'&&part.lampHousing&&/^(wing_[lr][fr]|bumper_[fr])$/i.test(name))return .04;
   if(part.role==='车灯'&&part.lampHousing&&!part.member&&/^(chassis|bodyshell)$/.test(name))return .008;
   if(part.role==='车灯')return /light|indicator/i.test(name) ? .008 : 0;
   if(part.role==='后视镜')return /^mirror_[lr]$/i.test(name) ? .004 : 0;
   if(/^(?:door_[dp]side_[fr]|(?:boot|bonnet)(?:_mesh)?)$/i.test(name))return .008;
   if(/^(?:bumper_[fr]|wing_[lr][fr]|sill\w*_[lr]|splitter_[fr])$/i.test(name))return .07;
   if(/^(?:chassis|bodyshell|roof)$/i.test(name))return part.role==='其他'&&part.damage!==true?0:.036;
   return 0;
 }
 // Only the edge of an otherwise supported panel can be extended. A roof
 // door can reach further inboard than the donor side window. Never borrow
 // the chassis, the opposite door, or the cells for a light or glass pane.
 function edgeLimit(rig,part){
   const name=rig.bones[part.bone].name,limit=limitFor(name,part);
   if(!limit||!rig.bounds||!['车身','车门','前盖','后盖','其他'].includes(part.role))return limit;
   const width=rig.bounds[3]-rig.bounds[0],door=/^door_[dp]side_[fr]$/i.test(name);
   const body=/^(?:chassis|bodyshell|roof|bumper_[fr]|wing_[lr][fr]|(?:boot|bonnet)(?:_mesh)?)$/i.test(name);
   if(!(width>0)||!(door||body))return limit;
   // Bumpers can wrap up over a tall nose, doors can wrap around the
   // roof. Still require most points to be close to the stock panel.
   const bumper=/^bumper_[fr]$/i.test(name);
   const outer=bumper?Math.min(.26,width*.13):door?Math.min(.24,width*.11):Math.min(.15,width*.075);
   return Math.max(limit,outer);
 }
 function area(part,stats){
   const {positions:p,ids,bind}=part;
   for(let i=0;i<ids.length;i+=3){
     const a=3*ids[i],b=3*ids[i+1],c=3*ids[i+2];
     const x=p[b]-p[a],y=p[b+1]-p[a+1],z=p[b+2]-p[a+2];
     const u=p[c]-p[a],v=p[c+1]-p[a+1],w=p[c+2]-p[a+2];
     const m=.5*Math.hypot(y*w-z*v,z*u-x*w,x*v-y*u);
     stats.surfaceArea+=m;
     if(bind[ids[i]*4]<32768)stats.boundArea+=m;
   }
 }
 // A lamp moved down the same body panel can cross its original cell.
 // Only allow the directly adjoining cells evidenced by the actual parent
 // in the very same compact group. Two shared node IDs ensure a shared
 // edge or face. Require an essentially exact fit for any such extension.
 const neighborLimit=.00012;
 function lampNeighbors(data,bone){
   const b=data.rig.bones[bone],parent=b?.parent,group=data.byBone[bone];
   const seen=data.seen.get(bone),panel=data.seen.get(parent);
   if(!seen||!panel||!group||group!==data.byBone[parent]||
      !/^(?:brakelight|taillight|indicator|reversinglight)_/.test(b.name)||
      !/^(?:chassis|bodyshell|bumper_r)$/.test(data.rig.bones[parent]?.name))return [];
   const originals=group.cells.filter(c=>seen.has(c.id)&&panel.has(c.id)&&c.nodes);
   return group.cells.filter(c=>!seen.has(c.id)&&panel.has(c.id)&&c.nodes&&
     originals.some(a=>new Set(c.nodes.filter(k=>a.nodes.includes(k))).size>=2));
 }
 function fit(data,parts){
   const byJoint=new Map(),stats={eligible:0,total:0,assigned:0,components:0,held:0,maxMm:0,
     extended:0,heldVertices:0,surfaceArea:0,boundArea:0};
   for(const p of parts){
     const n=p.positions.length/3,bone=p.bone;
     stats.total+=n;
     check(data.rig.bones[bone],'底车缺少车损关节。');
     if(!data.seen.has(bone))continue;
     const limit=limitFor(data.rig.bones[bone].name,p);
     if(!limit)continue;
     stats.eligible+=n;
     if(!byJoint.has(bone))byJoint.set(bone,[]);
     byJoint.get(bone).push(p);
   }
   for(const [bone,items] of byJoint){
     const count=items.reduce((n,p)=>n+p.positions.length/3,0),group=data.byBone[bone];
     // The left and right lamps can both reference the main body group.
     // Restrict small fittings to the cells witnessed on that exact joint.
     const witnessed=data.seen.get(bone);
     const local=group.cells.filter(c=>witnessed.has(c.id)),neighbors=lampNeighbors(data,bone);
     const root=islands(items,count),peaks=new Float64Array(count).fill(-1);
     const q=[0,0,0],sizes=new Uint32Array(count),edge=new Uint32Array(count),far=new Uint32Array(count);
     let id=0;
     for(const part of items){
       const p=part.positions,w=part.bind=new Uint16Array(p.length/3*4);
       const limit=limitFor(data.rig.bones[bone].name,part);
       const cap=edgeLimit(data.rig,part);
       const lid=/^(?:boot|bonnet)(?:_mesh)?$/i.test(data.rig.bones[bone].name);
       const collar=lid&&cap>limit?Math.min(cap*.5,.07):limit;
       const cells=part.role==='车灯'||part.role==='玻璃'?local:group.cells;
       for(let i=0,k=0;i<p.length;i+=3,k+=4){
         const island=root(id++);
         if(peaks[island]===Infinity)continue;
         sizes[island]++;
         let d=project(cells,cap,p[i],p[i+1],p[i+2],q,w,k,cap>limit);
         if(neighbors.length&&part.lampU&&part.lampName===data.rig.bones[bone].name&&d>neighborLimit){
           const other=project(neighbors,neighborLimit,p[i],p[i+1],p[i+2],q,w,k);
           d=Math.min(d,other);
         }
         if(d>limit)edge[island]++;
         if(d>collar)far[island]++;
         peaks[island]=Math.max(peaks[island],d);
       }
     }
     id=0;
     for(let i=0;i<count;i++)if(peaks[i]>=0){
       // Reject an unsupported or detached island as a whole. Identical
       // seams and all three corners of every triangle keep the same mode.
       if(edge[i]&&(sizes[i]<12||far[i]*4>sizes[i]||edge[i]===sizes[i]))peaks[i]=Infinity;
       const peak=peaks[i];
       stats.components++;
       if(peak===Infinity)stats.held++;
       else {stats.extended+=edge[i];stats.maxMm=Math.max(stats.maxMm,1000*peak)}
     }
     for(const part of items){
       const {positions:p,bind:w}=part;
       for(let i=0,k=0;i<p.length;i+=3,k+=4){
         if(peaks[root(id++)]!==Infinity){stats.assigned++;continue}
         w[k]=0x8000|bone;
         for(let j=0;j<3;j++)w[k+1+j]=Math.round((p[i+j]/8+.5)*65535);
       }
       area(part,stats);
     }
   }
   stats.heldVertices=stats.eligible-stats.assigned;
   return stats;
 }
 Object.assign(M,{fitDamage:fit,damageLimit:limitFor,edgeLimit,lampNeighbors,neighborLimit});
})();
