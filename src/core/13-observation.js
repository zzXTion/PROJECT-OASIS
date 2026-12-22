// Fit measured door markers to the actual exported rotation line. Fractions
// from the game's door API are reported separately and never treated as angles.
(()=>{
 'use strict';
 const V=globalThis.VW;
 const sub=(a,b)=>a.map((v,i)=>v-b[i]),dot=(a,b)=>a.reduce((s,v,i)=>s+v*b[i],0);
 const cross=([x,y,z],[a,b,c])=>[y*c-z*b,z*a-x*c,x*b-y*a];
 const dist=(a,b)=>Math.hypot(...sub(a,b));
 const vector=s=>/^-?\d{1,5},-?\d{1,5},-?\d{1,5}$/.test(s)?s.split(',').map(Number):null;
 const median=xs=>{const valid=xs.filter(Number.isFinite).sort((a,b)=>a-b);return valid[Math.floor(valid.length/2)]??null};
 function fit(bones,side,pts){
   const i=side==='L'?9:14,hinge=bones?.[i];
   if(!hinge||!pts[1])return null;
   const o=hinge.slice(1,4),d=hinge.slice(4),len=Math.hypot(...d);
   if(len<9000)return null;
   const k=d.map(x=>x/len),pairs=[];
   for(let j=1;j<=3;j++)if(pts[j+1]&&bones[i+j])pairs.push([sub(bones[i+j].slice(1,4),o),sub(pts[j+1],o)]);
   if(pairs.length<2)return null;
   let x=0,y=0;
   for(const [a,b] of pairs){x+=dot(a,b)-dot(a,k)*dot(b,k);y+=dot(cross(k,a),b)}
   if(Math.hypot(x,y)<100)return null;
   const t=Math.atan2(y,x),c=Math.cos(t),s=Math.sin(t);
   const err=pairs.reduce((sum,[a,b])=>{
     const v=cross(k,a);
     return sum+dist(a.map((n,j)=>c*n+s*v[j]+k[j]*dot(a,k)*(1-c)),b)**2;
   },0);
   return {degrees:Math.round(t*180/Math.PI),error:Math.round(Math.sqrt(err/pairs.length)),
     drift:Math.round(dist(o,pts[1])),travel:Math.round(Math.max(...pairs.map(([a,b])=>dist(a,b))))};
 }
 // VO1 coordinates are in vehicle space. Compare each joint with its support
 // in the same sample so normal slide travel and shared body motion cancel.
 // Two steady samples on each side reject isolated spikes and gradual drift.
 // The log contains no impact sensor. These are observed shifts, not crash IDs.
 const thresholdMm=20,steadyMm=8,maxGapMs=2500;
 // The physical seat and the occupant locator can share an edit. Their
 // combined offset is measured directly, even if the base marker is missing.
 function seatRail(bones){
   const point=b=>Array.isArray(b)&&b.length>=4&&b.slice(1,4).every(Number.isFinite)?b.slice(1,4):null;
   const rail=point(bones?.[0]),seat=point(bones?.[2]);
   return {expected:seat&&rail?sub(seat,rail):null,samples:0,checks:0,latest:null,peak:null,sustainedPeak:null};
 }
 function measureSeat(sequence,result,seat,rail){
   if(!seat||!rail)return;
   const frame=sequence.at(-1),previous=sequence.at(-2)?.seatRail;
   const offset=sub(seat,rail),reading={tick:frame.tick,offset};
   result.samples++;
   result.latest=frame.seatRail=reading;
   if(!result.expected)return;
   reading.delta=sub(offset,result.expected);
   reading.distance=Math.round(Math.hypot(...reading.delta));
   if(!result.peak||reading.distance>result.peak.distance)result.peak=reading;
   if(!previous)return;
   result.checks++;
   // Compare to the installed rest pose, not the preceding sample. This also
   // catches slow drift and a reset already present when the log tail starts.
   const a=previous.delta,b=reading.delta;
   if(Math.hypot(...a)<thresholdMm||Math.hypot(...b)<thresholdMm||dot(a,b)<=0)return;
   const peak=previous.distance>reading.distance?previous:reading;
   if(!result.sustainedPeak||peak.distance>result.sustainedPeak.distance)
     result.sustainedPeak={...peak,fromTick:previous.tick,confirmedTick:frame.tick};
 }
 function compare(sequence,result,part,a,b){
   const last=sequence.at(-1);
   if(!a||!b||last[part])return;
   last[part]=sub(a,b);
   if(sequence.length<4||sequence.some(f=>!f[part]))return;
   const [start,before,after,end]=sequence,from=before[part],to=after[part];
   if(dist(start[part],from)>steadyMm||dist(to,end[part])>steadyMm)return;
   result.checks[part]++;
   if(dist(from,to)<thresholdMm||dist(start[part],end[part])<thresholdMm)return;
   const event={part,beforeTick:before.tick,tick:after.tick,confirmedTick:end.tick,
     from,to,delta:sub(to,from),distance:Math.round(dist(from,to))};
   if(part==='base'&&before.passenger&&after.passenger)
     event.passengerDelta=sub(after.passenger,before.passenger);
   result.events.push(event);
 }
 // H reports a pair of named bones, never the crown of the head. Keep
 // measurements in the same vehicle frame as S/F/L/R from that exact tick.
 const marker=p=>p&&p.some(x=>x!==0)&&p.every(x=>Math.abs(x)<=12000)?p:null;
 function measureDriver(sequence,result,values){
   const frame=sequence.at(-1);
   if(frame.driver)return;
   const [id,h,b]=values,model=/^[0-9a-f]{16}$/.test(id)&&!/^0+$/.test(id)?id:null;
   const head=marker(vector(h)),pelvis=marker(vector(b)),seat=marker(frame.seat);
   const reading={tick:frame.tick,model,head:null,pelvis:null,wheel:frame.wheel||null,relative:{}};
   result.attempts++;
   result.latest=reading;
   result.first=null;
   frame.driver={model,origins:{}};
   if(values.length!==3||!head||!pelvis||head[2]-pelvis[2]<100||
      dist(head,pelvis)<250||dist(head,pelvis)>1200||seat&&dist(pelvis,seat)>1000)return;
   reading.head=head;reading.pelvis=pelvis;
   if(reading.wheel&&dist(reading.wheel,pelvis)>2000)reading.wheel=null;
   result.samples++;
   const prior=sequence.at(-2)?.driver;
   // The log can start mid-drive. Retain the earliest comparable reading
   // in this continuous segment without mistaking it for an entry event.
   const priorStart=model&&prior?.model===model?prior.first:null;
   result.first=frame.driver.first=priorStart||{tick:frame.tick,model,headZ:head[2],pelvisZ:pelvis[2],
     baseZ:marker(frame.basePoint)?.[2]??null,backZ:marker(frame.backPoint)?.[2]??null};
   // Each reference restarts independently after missing data, opening a
   // door, changing the driver model, or any existing drive boundary.
   for(const [key,ref] of Object.entries({seat,left:frame.leftAxis,right:frame.rightAxis,wheel:reading.wheel})){
     if(!ref)continue;
     const offset=reading.relative[key]=sub(head,ref);
     const origin=prior?.model===model?prior.origins[key]:null;
     frame.driver.origins[key]=origin||{tick:frame.tick,z:offset[2]};
     if(!origin)continue;
     const delta=offset[2]-origin.z,peak=result.peakZ[key];
     if(!peak||Math.abs(delta)>Math.abs(peak.delta))
       result.peakZ[key]={fromTick:origin.tick,tick:frame.tick,delta,model};
   }
 }
 function summarize(data){
   const rows=new Map();
   // The observer emits S, F, L, R and optionally H at one game tick. Never
   // bridge controls, driver changes, truncated records or long sampling gaps.
   const sequence=[];
   for(const line of data?.lines||[]){
     const [key,time,group,...values]=line.split(' '),car=data.targets?.[key];
     const tick=Number(time),prev=sequence.at(-1);
     if(!car||!/^\d+$/.test(time)||!Number.isSafeInteger(tick)||group==='P'){sequence.length=0;continue}
     const row=rows.get(key)||{key,car,left:null,right:null,n:0,seat:[],root:[],base:[],cam:[],
       shifts:{thresholdMm,checks:{base:0,locator:0,left:0,right:0},events:[],seatRail:seatRail(car.bones),
         posture:{attempts:0,samples:0,first:null,latest:null,peakZ:{}}}};
     if(prev&&(prev.key!==key||tick<prev.tick||tick-prev.tick>maxGapMs))sequence.length=0;
     if(group==='S'&&(values.length!==10||values[0]!=='drive'||tick===prev?.tick||prev?.layout!==values[3]))
       sequence.length=0;
     if(group==='S'&&values.length===10){
       const [phase,left,right,layout,root,cam,rail,base,seat]=values;
       row.layout=layout;row.phase=phase;row.n++;
       if(phase==='drive'){
         const railPoint=vector(rail),basePoint=vector(base),seatPoint=vector(seat);
         sequence.push({tick,key,layout,opening:{left,right},seat:seatPoint,basePoint,backPoint:vector(values[9])});
         if(sequence.length>4)sequence.shift();
         measureSeat(sequence,row.shifts.seatRail,seatPoint,railPoint);
         compare(sequence,row.shifts,'base',basePoint,railPoint);
         compare(sequence,row.shifts,'locator',seatPoint,basePoint);
         for(const [k,value] of Object.entries({root,cam,base,seat})){
           const point=vector(value);
           if(!point)continue;
           // Some seated characters report the vehicle origin as their root.
           // A valid lateral coordinate with Z=0 still measures zero height.
           if(k==='root'&&point.every(x=>x===0)){row.rootZero=true;continue}
           row[k].push(point[2]);
         }
       }
     }else if(group==='F'&&values.length===4){
       if(sequence.length&&prev.tick===tick){
         prev.wheel=marker(vector(values[0]));
         prev.passenger=vector(values[1]);
       }
       row.light=values.slice(2).map((v,i)=>{
         const p=vector(v),b=car.bones?.[6+i];
         return p&&b?Math.round(dist(p,b.slice(1,4))):null;
       });
     }else if((group==='L'||group==='R')&&values.length===5){
       const points=values.map(vector),f=fit(car.bones,group,points),name=group==='L'?'left':'right';
       if(sequence.length&&prev.tick===tick&&/^0(?:\.0+)?$/.test(prev.opening[name])){
         prev[name+'Axis']=marker(points[1]);
         compare(sequence,row.shifts,name,points[1],points[0]);
       }
       if(f&&f.travel>30&&(!row[name]||row[name].travel<f.travel))row[name]=f;
     }else if(group==='H'&&sequence.length&&prev.tick===tick){
       measureDriver(sequence,row.shifts.posture,values);
     }
     rows.set(key,row);
   }
   const records=[...rows.values()].filter(row=>row.n).map(row=>({...row,
     seat:median(row.seat),base:median(row.base),root:median(row.root),cam:median(row.cam)}));
   for(const row of records){
     const expected=row.car.bones?.[2]?.[3];
     if(row.seat!=null&&Number.isFinite(expected))row.seatDelta=row.seat-expected;
     const donor=records.find(r=>r.car.stock&&r.car.model===row.car.donor);
     if(donor&&row.root!=null&&donor.root!=null)row.rootDelta=row.root-donor.root;
   }
   return records.sort((a,b)=>Number(!!a.car.stock)-Number(!!b.car.stock));
 }
 V.observation={summarize,fit};
})();
