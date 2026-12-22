// Fast estimates for the chooser. Discard all samples when the gallery closes.
// The scale and origin follow 10-fit landmarks, including a bounds-only fallback.
(() => {
 'use strict';
 const V=globalThis.VW,C=V.compiler,axes=[0,1,2];
 // Verified special-door flags. The reference also supplies entry animations.
 V.doorLayouts=Object.freeze(['vitello','infernus2']);
 function sample(model,p){
   const f=C.fitFrame(model,p.edits||{},{front:p.build?.front});
   const idx=f.axes.map(v=>Math.abs(v)-1),sign=f.axes.map(Math.sign);
   const b=model.bounds,lo=idx.map((a,i)=>sign[i]*(sign[i]<0?b[a+3]:b[a]));
   const size=idx.map(a=>b[a+3]-b[a]);
   const centre=axes.map(i=>Object.values(f.wheels).reduce((s,v)=>s+v[i]/4,0));
   const grid=new Float64Array(45*91).fill(-Infinity),outline=new Map();
   const xstep=44/size[0],ystep=90/size[1];
   const lamps=new Set(),tips=Object.values(p.build?.exhaust||{}),doors=[];
   // Infer once with every lamp socket available. A missing socket on the
   // currently selected car must not suppress demand on other candidates.
   const controls=V.members?.groups.lights;
   const plan=controls&&V.translation&&p.build?.front&&p.build?.lampSuggestions!==false
     ? V.translation.plan(model,{...p,id:null,donor:null,build:{...p.build,lampSuggestions:true,
         plateCleanup:false,lampPoints:false}}, {bones:Object.values(controls).map(name=>({name}))})
     : null;
   const guessedTips=[];
   let wing=false,hasDoors=false,hasLamps=false,wheel=null;
   const signed=pt=>idx.map((a,i)=>pt[a]*sign[i]);
   const ordered=pt=>pt.map((v,i)=>v+(p.build?.bodyOffset?.[i]||0));
   for(const [key,h] of Object.entries(p.build?.hinges||{}))if(key.endsWith('Door'))doors.push([signed(h.a),signed(h.b)]);
   for(const part of model.parts){
     const e=p.edits?.[part.id]||{};
     if(e.hidden)continue;
     const role=V.members?.role(part,e)||e.role||part.role,name=part.name+' '+part.material;
     const light=controls?.[(plan?.edits[part.id]||e).member];
     if(light)lamps.add(light);
     if(light||role==='车灯'&&e.member!==''&&e.attach===undefined&&p.build?.lampSuggestions!==false){
       hasLamps=true;
       if(!light&&!plan){
         if(/drl|day.?light|日行/i.test(name))lamps.add('drlight_lf');
         if(/brake|刹车/i.test(name))lamps.add('brakelight_l');
         if(/indicator|turn.?signal|转向灯/i.test(name))lamps.add('indicator_lf');
       }
     }
     if(!tips.length&&/exhaust|tail[ _-]?pipe|排气口|尾管/i.test(name)&&part.bounds){
       const c=ordered(axes.map(i=>(part.bounds[i]+part.bounds[i+3])/2+(e.offset?.[i]||0)));
       if(signed(c)[1]<lo[1]+.2*size[1]&&part.bounds[idx[0]+3]-part.bounds[idx[0]]<.25*size[0])guessedTips.push(c);
     }
     wing||=e.attach==='wing'||C.isWingPart(part,p.build?.front||'+Z',b);
     hasDoors||=role==='车门'||/Door$/.test(e.attach||'');
     if(e.member==='方向盘'||!wheel&&/steering.?wheel|方向盘/i.test(name))
       wheel=signed(ordered(axes.map(i=>(part.bounds[i]+part.bounds[i+3])/2+(e.offset?.[i]||0))));
     if(!part.positions?.length||['车轮','内饰','车标','车牌','车灯','后视镜'].includes(role))continue;
     const off=signed(ordered(e.offset||[0,0,0]));
     const pos=e.tilt?.degrees?V.members.rotate(part.positions.slice(),e.tilt):part.positions;
     const samples=new Float64Array(pos.length);
     for(let i=0;i<pos.length;i+=3){
       const x=pos[i+idx[0]]*sign[0]+off[0],y=pos[i+idx[1]]*sign[1]+off[1],z=pos[i+idx[2]]*sign[2]+off[2];
       samples[i]=(x-lo[0])*xstep;samples[i+1]=(y-lo[1])*ystep;samples[i+2]=z;
       if(role==='玻璃')continue;
       // One extreme point on each side per longitudinal and height bin.
       const k=(Math.floor(samples[i+1]/3)*64+Math.floor((z-lo[2])*12/size[2]))*2+Number(x>lo[0]+size[0]/2);
       const last=outline.get(k);
       if(!last||Math.abs(x-lo[0]-size[0]/2)>Math.abs(last[0]-lo[0]-size[0]/2))outline.set(k,[x,y,z]);
     }
     // Topmost surface at a regular grid, including large, sparse roof triangles.
     const ix=part.indices||[];
     for(let j=0;j<ix.length;j+=3){
       const a=3*ix[j],b=3*ix[j+1],c=3*ix[j+2],x=samples[a],y=samples[a+1];
       const u=samples[b]-x,v=samples[b+1]-y,s=samples[c]-x,t=samples[c+1]-y,d=u*t-v*s;
       if(Math.abs(d)<1e-9)continue;
       const left=Math.max(0,Math.ceil(x+Math.min(0,u,s))),right=Math.min(44,x+Math.max(0,u,s));
       const top=Math.max(0,Math.ceil(y+Math.min(0,v,t))),bottom=Math.min(90,y+Math.max(0,v,t));
       for(let r=top;r<=bottom;r++)for(let col=left;col<=right;col++){
         const h=((col-x)*t-(r-y)*s)/d,k=(u*(r-y)-v*(col-x))/d;
         if(h<0||k<0||h+k>1)continue;
         const i=r*45+col;
         grid[i]=Math.max(grid[i],samples[a+2]*(1-h-k)+h*samples[b+2]+k*samples[c+2]);
       }
     }
   }
   const points=[...outline.values()];
   const raisedDoor=doors.some(([a,b])=>Math.abs(a[1]-b[1])>Math.hypot(a[2]-b[2],a[0]-b[0]));
   for(let i=0;i<grid.length;i+=3)if(Number.isFinite(grid[i]))points.push([lo[0]+(i%45)/xstep,lo[1]+Math.floor(i/45)/ystep,grid[i]]);
   if(!points.length)return null;
   return (id,source,dims)=>{
     const spec=C.functionalIndex[id];
     if(!spec)return null;
     const {mid,bounds,door,outlets,pipes,cells,driver,passenger}=spec;
     const byAxle=source.method==='wheels',y=byAxle?dims[3]/source.dimensions[3]:(bounds[4]-bounds[1])/size[1];
     const x=byAxle?(dims[4]+dims[5])/(source.dimensions[4]+source.dimensions[5]):(bounds[3]-bounds[0])/size[0];
     const scale=[x,y,y],origin=scale.map((s,k)=>byAxle?mid[k]-centre[k]*s:
       k===2?bounds[2]-lo[2]*s:(bounds[k]+bounds[k+3])/2-(lo[k]+size[k]/2)*s);
     const to=v=>v.map((q,k)=>q*scale[k]+origin[k]);
     const dist=(a,b)=>Math.hypot(...a.map((v,i)=>v-b[i]));
     const room=seat=>{
       if(!seat)return null;
       const col=Math.round(((seat[0]-origin[0])/x-lo[0])*xstep),r=Math.round(((seat[1]-origin[1])/y-lo[1])*ystep);
       if(col<0||col>44||r<0||r>90)return null;
       const clearance=grid[r*45+col]*y+origin[2]-seat[2];
       return clearance>380&&clearance<2000?Math.round(clearance):null;
     };
     const roof=room(driver),other=room(passenger);
     const grip=wheel&&spec.wheel?Math.round(dist(to(wheel),spec.wheel)):null;
     const active=C.lampIndex?.cars[id]?.[3]?.map(a=>C.lampIndex.names[a[0]])||[];
     const missing=[...lamps].filter(n=>!active.includes(n));
     const rigid=[...lamps].filter(n=>active.includes(n)&&!n.startsWith('platelight')&&
       spec.flexibleLights&&!spec.flexibleLights.includes(n));
     let inside=0;
     for(const v of points){
       const a=v[0]*x+origin[0],b=v[1]*y+origin[1],c=v[2]*y+origin[2];
       for(const box of cells)if(b>=box[1]&&b<=box[4]&&a>=box[0]&&a<=box[3]&&c>=box[2]&&c<=box[5]){inside++;break}
     }
     const coverage=cells.length?Math.round(100*inside/points.length):null;
     const special=V.doorLayouts?.includes(id)||false;
     let hinge=null;
     for(const pair of doors){
       const [a,b]=pair.map(to),delta=b.map((n,i)=>n-a[i]),len=delta.reduce((s,n)=>s+n*n,0);
       if(len<1||!door.length)continue;
       const gap=Math.min(...door.map(d=>{
         const t=delta.reduce((s,n,i)=>s+n*(d[i]-a[i]),0)/len;
         return dist(d,a.map((n,i)=>n+t*delta[i]));
       }));
       hinge=Math.max(hinge||0,Math.round(gap));
     }
     // Several submeshes can belong to one pipe. Only count explicit sockets.
     const locations=tips.length?tips:guessedTips;
     const shift=locations.length&&outlets.length?Math.round(Math.max(...locations.map(t=>Math.min(...outlets.map(v=>dist(to(signed(t)),v)))))):null;
     // Penalties are estimates, never a claim that a model will work.
     const low=roof==null?120:Math.max(0,720-roof);
     const lacksWing=wing&&!spec.wing&&!p.build?.wingFixed;
     const shortfall=Math.max(0,(tips.length||Number(guessedTips.length>0))-outlets.length);
     const penalty=(driver?0:.12)+Math.min(.09,low/2100)+Math.min(.035,(grip||0)/9000)+
       (raisedDoor&&!special?.026:0)+Math.min(.018,rigid.length*.004)+
       (hasDoors&&door.length<2?.08:0)+(lacksWing?.02:0)+Math.min(.05,(hinge||0)/9000)+
       (hasLamps&&!active.length?.065:Math.min(.045,missing.length*.01))+
       (shortfall?(outlets.length?.04+.01*shortfall:.15):Math.min(.02,(shift||0)/32000))+
       (coverage==null?.06:(100-coverage)*.0012);
     return {penalty,roof,other,grip,hinge,driver:!!driver,special,doorCount:door.length,lacksWing,
       wing:spec.wing,lamps:active.length,missing,rigid,exhaust:outlets.length,shortfall,pipes,shift,coverage};
   };
 }
 C.functionalSample=sample;
})();
