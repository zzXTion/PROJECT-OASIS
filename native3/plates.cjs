'use strict';
// A numbered plate is supplied by the game at a leaf socket. Only the
// socket, small local collision slab, lamp and metadata belong to the car.
const assert=require('node:assert/strict');
const V=require('./workshop.cjs'),C=V.compiler,H=C.hinges.math;
const axes=[0,1,2],sides=['front','rear'],rad=Math.PI/180;
const configs={
  front:{name:'plate_f',label:'前牌',sign:1,parents:['chassis','bumper_f','bonnet'],key:0x1bce76de},
  rear:{name:'plate_r',label:'后牌',sign:-1,parents:['chassis','bumper_r','boot'],key:0xeeb7f91f}
};
const center=b=>axes.map(i=>(b[i]+b[i+3])/2);
const ext=[.15,.002,.075].map(Math.fround);
function frame(side,{position,tilt=0,yaw=0}){
  const {sign}=configs[side],t=tilt*rad,y=yaw*rad;
  const a=Math.sin(y),b=Math.cos(y)*sign,c=Math.cos(t),d=Math.sin(t);
  return H.matrix([[b,-a,0],[a*c,b*c,d],[-a*d,-b*d,c]],position);
}
// The rear plate faces -Y. Its light uses the opposite local X/Y basis:
// the shared action points along -Z, with -X as the lamp's up axis.
function lightFrame(slot){
  const m=frame('rear',slot);
  return H.matrix([H.row(m,0).map(x=>-x),H.row(m,1).map(x=>-x),H.row(m,2)],H.apply([0,.002,.083],m));
}
function plateType(plates){
  // 1.0.2.1 VPT_FRONT_AND_BACK_PLATES / FRONT / BACK / NONE.
  const f=plates?.front?.mode==='game',r=plates?.rear?.mode==='game';
  return f?(r?0:1):(r?2:3);
}
function candidates(parts,box){
  const rows={front:[],rear:[]},trim={front:[],rear:[]},width=box[3]-box[0],length=box[4]-box[1];
  for(const p of parts){
    // Never infer removability from a material attached to a whole bumper.
    if(p.link&&p.link!=='chassis'||p.pane||p.panelSupport)continue;
    const text=(p.name+' '+p.material).replace(/[._ -]/g,'').toLowerCase();
    if(/bracket|lamp|light|frame|mount|holder|底座|支架|灯|牌框/.test(text))continue;
    if(p.role!=='车牌'&&!['前牌','后牌'].includes(p.member)&&
      !/licen[cs]eplate|numberplate|plate[fr]$|plateus|plateeu|车牌|牌照/.test(text))continue;
    const v=p.positions,ix=p.indices;
    if(!v||!ix?.length)continue;
    // Both panels may be packed into a single GLB material. Keep each
    // original triangle intact and reject connected centre-spanning parts.
    const split={front:[],rear:[]};
    let unsafe=false;
    for(let i=0;i<ix.length;i+=3){
      const s=v[3*ix[i]+1]>0?1:-1;
      if(axes.some(k=>v[3*ix[i+k]+1]*s<.19*length)){unsafe=true;break}
      split[s>0?'front':'rear'].push(i);
    }
    if(unsafe)continue;
    for(const side of sides){
      const triangles=split[side];if(!triangles.length)continue;
      const lo=[Infinity,Infinity,Infinity],hi=lo.map(x=>-x),s=configs[side].sign;
      let normal=null,area=0;
      for(const i of triangles){
        const [a,b,c]=axes.map(k=>{
          const point=axes.map(j=>v[3*ix[i+k]+j]);
          for(const j of axes){lo[j]=Math.min(lo[j],point[j]);hi[j]=Math.max(hi[j],point[j])}
          return point;
        });
        const n=H.cross(H.sub(b,a),H.sub(c,a)),w=Math.hypot(...n);
        if(w>area&&Math.abs(n[1])>.45*w){normal=n.map(x=>x*Math.sign(s*n[1])/w);area=w}
      }
      const [w,d,h]=H.sub(hi,lo);
      if(w>Math.min(.8,.42*width)||d>.24||h>.34)continue;
      const point=center([...lo,...hi]);
      const fit=normal&&w>.135&&h>.05&&w>h*1.12&&w>1.4*d;
      if(!fit&&!/number|letter|text|digit|号码|字符/.test(text)){
        if(d<.035&&h<.035)trim[side].push({p,triangles,point,lo,hi,score:0});
        continue;
      }
      const tilt=fit?Math.asin(normal[2])/rad:0,yaw=fit?Math.atan2(normal[0],s*normal[1])/rad:0;
      rows[side].push({p,triangles,point,tilt,yaw,lo,hi,score:fit?(w*h+(p.member===configs[side].label?1:0)):0});
    }
  }
  // A multi-material plate can have a separate primitive for the visible
  // screw heads. Only remove those on the matched plate node and within
  // the plate envelope, keeping distinct brackets and body hardware.
  for(const side of sides){
    rows[side].sort((a,b)=>b.score-a.score);
    for(const item of trim[side])if(rows[side].some(q=>q.score&&q.p.name&&q.p.name===item.p.name&&
      axes.every(k=>item.lo[k]>=q.lo[k]-.012&&item.hi[k]<=q.hi[k]+.012)))rows[side].push(item);
  }
  return rows;
}
function remove(parts,rows,settings){
  const masks=new Map();
  for(const side of sides){
    if(settings[side].mode==='source')continue;
    for(const {p,triangles} of rows[side]){
      if(!masks.has(p))masks.set(p,new Uint8Array(p.indices.length/3));
      for(const i of triangles)masks.get(p)[i/3]=1;
    }
  }
  if(!masks.size)return parts;
  const result=[];
  for(const p of parts){
    const labels=masks.get(p);
    if(!labels)result.push(p);
    else if(labels.includes(0))result.push(V.model.partitionFaces(p,labels,2)[0]);
  }
  assert(result.some(p=>!p.link||p.link==='chassis'),'车牌设置将移除整个主车身，请检查源模型分件。');
  return result;
}
function clip(points,k,sign,limit){
  const next=[];let a=points.at(-1),u=sign*a[k]-limit;
  for(const b of points){
    const v=sign*b[k]-limit;
    if((u<=0)!==(v<=0))next.push(axes.map(i=>a[i]+(b[i]-a[i])*u/(u-v)));
    if(v<=0)next.push(b);
    a=b;u=v;
  }
  return next;
}
// Use a projected rectangle to keep the frame outside sloped bumpers and
// mouldings. A single ray through the number plate misses its corners.
function surface(parts,side,slot,box){
  const inv=H.inverse(frame(side,slot)),{sign}=configs[side];
  let depth=-Infinity,owner;
  for(const {positions:v,indices:ix,link,bounds:b} of parts){
    if(!v||!ix?.length||/^wheel_|^window_|^windscreen/.test(link))continue;
    if(b&&sign*b[sign>0?4:1]<.12*(box[4]-box[1]))continue;
    const r=new Float64Array(v.length);
    let top=-Infinity,left=Infinity,right=-Infinity,low=Infinity,high=-Infinity;
    for(let i=0;i<v.length;i+=3){
      for(const k of axes)r[i+k]=v[i]*inv[k]+v[i+1]*inv[k+4]+v[i+2]*inv[k+8]+inv[k+12];
      top=Math.max(top,r[i+1]);left=Math.min(left,r[i]);right=Math.max(right,r[i]);
      low=Math.min(low,r[i+2]);high=Math.max(high,r[i+2]);
    }
    if(left>.16||right<-.16||low>.08||high<-.08||top<=depth)continue;
    for(let i=0;i<ix.length;i+=3){
      const a=3*ix[i],b=3*ix[i+1],c=3*ix[i+2];
      if(Math.max(r[a+1],r[b+1],r[c+1])<=depth||
        Math.min(r[a],r[b],r[c])>.16||Math.max(r[a],r[b],r[c])<-.16||
        Math.min(r[a+2],r[b+2],r[c+2])>.08||Math.max(r[a+2],r[b+2],r[c+2])<-.08)continue;
      let poly=[a,b,c].map(j=>[r[j],r[j+1],r[j+2]]);
      for(const k of [0,2])for(const s of [-1,1])if(poly.length)poly=clip(poly,k,s,k?.08:.16);
      for(const p of poly)if(p[1]>depth){depth=p[1];owner=link}
    }
  }
  return {depth,owner};
}
// Separate the physical plate from rear outlets and their first half metre
// of travel. A plate slightly inboard can still cover a wide exhaust lip.
function obstructs(slot,outlets){
  const inv=H.inverse(frame('rear',slot));
  for(const {position,direction=[0,-1,0],radius} of outlets){
    const extra=Math.min(.16,Math.max(.045,radius||.07))+.012;
    const p=H.apply(position,inv),d=axes.map(k=>direction[0]*inv[k]+direction[1]*inv[k+4]+direction[2]*inv[k+8]);
    let a=0,b=.5;
    for(const k of axes){
      const r=ext[k]+extra;
      if(Math.abs(d[k])<1e-8){
        if(Math.abs(p[k])>r){a=1;break}
        continue;
      }
      const lo=(-r-p[k])/d[k],hi=(r-p[k])/d[k];
      a=Math.max(a,Math.min(lo,hi));b=Math.min(b,Math.max(lo,hi));
    }
    if(a<=b)return true;
  }
  return false;
}
function clearRear(slot,parts,box,outlets){
  if(!outlets.length||!obstructs(slot,outlets))return;
  const lamps=parts.filter(p=>p.bounds&&/^(?:brakelight_m|taillightcase_[lr])$/.test(p.link));
  const proposals=[],height=box[5]-box[2];
  for(const dx of [0,.20,-.20,.35,-.35,.5,-.5])
    for(const dz of [0,-.06,-.12,.06,.12,-.18,.18,-.24,.24,.30]){
      const x=slot.position[0]+dx,z=slot.position[2]+dz;
      if((!dx&&!dz)||x<box[0]+.2||x>box[3]-.2||
        z<box[2]+Math.max(.16,.17*height)||z>box[2]+.67*height)continue;
      if(lamps.some(({bounds:b})=>x+.16>=b[0]&&x-.16<=b[3]&&z+.09>=b[2]&&z-.09<=b[5]))continue;
      const test={...slot,position:[x,slot.position[1],z]};
      if(!obstructs(test,outlets))proposals.push({test,cost:Math.hypot(dx,dz)});
    }
  proposals.sort((a,b)=>a.cost-b.cost);
  for(const {test} of proposals.slice(0,8)){
    const {depth,owner}=surface(parts,'rear',test,box);
    if(!Number.isFinite(depth)||owner==='spoiler'||Math.abs(depth)>.12*(box[4]-box[1]))continue;
    test.position=H.apply([0,depth+.008,0],frame('rear',test));
    if(!obstructs(test,outlets)&&test.position.every(x=>Math.abs(x)<=4))return {position:test.position,owner};
  }
}
function prepare(damage,box,input,warnings=[],outlets=[]){
  if(input!==undefined)assert(input&&typeof input==='object'&&!Array.isArray(input)&&
    Object.keys(input).every(k=>sides.includes(k)),'无效的前后车牌设置。');
  const rows=candidates(damage.parts,box),plates={},modes=['source','off','game'];
  const parents=new Set(['chassis',...(damage.children||[]).map(child=>child.name)]);
  for(const side of sides){
    const edit=input?.[side],mode=edit?.mode??'source';
    assert((edit===undefined||edit&&typeof edit==='object'&&!Array.isArray(edit))&&modes.includes(mode),'无效的车牌模式。');
    plates[side]={mode};
  }
  // Omit source faces on a private list. Do not change the input GLB,
  // manually bound pieces, damage islands, or the opposite side of the car.
  const filtered=remove(damage.parts,rows,plates);
  const unchanged=plates.front.mode==='source'&&plates.rear.mode==='source';
  for(const side of sides){
    const {sign,label,parents:legal}=configs[side];
    const src=rows[side][0]?.score?rows[side][0]:null;
    // Inactive settings may remember an old manual position or attachment
    // so toggling a plate off never requires repairing an unused parent.
    const mode=plates[side].mode,edit=mode==='game'?input[side]:{},manual=edit.position!==undefined;
    const tilt=edit.tilt??src?.tilt??0,yaw=edit.yaw??src?.yaw??0;
    assert([tilt,yaw].every(x=>Number.isFinite(x)&&Math.abs(x)<=75),label+'倾角或偏航角超出 ±75°。');
    const pos=manual?edit.position:src?.point??[(box[0]+box[3])/2,box[sign>0?4:1],box[2]+(box[5]-box[2])*(sign>0?.35:.42)];
    assert(Array.isArray(pos)&&pos.length===3&&axes.every(i=>Number.isFinite(pos[i])&&
      pos[i]>=box[i]-.35&&pos[i]<=box[i+3]+.35)&&sign*pos[1]>0,label+'位置位于车身错误一端或超出范围。');
    const slot={mode,position:pos.slice(),tilt,yaw,parent:'chassis',method:manual?'manual':src?'source':'surface',
      sourceIds:rows[side].map(row=>row.p.id)};
    const body=unchanged||mode==='source'?filtered.filter(p=>!rows[side].some(row=>row.p===p)):filtered;
    let {depth,owner}=surface(body,side,slot,box);
    let far=!Number.isFinite(depth)||Math.abs(depth)>.24*(box[4]-box[1]);
    if(!manual){
      const travel=far?(src?0:.008):src?Math.max(0,depth+.008):depth+.008;
      slot.position=H.apply([0,travel,0],frame(side,slot));
      if(far&&!src)slot.method='bounds';
      if(side==='rear'&&!src){
        const clear=clearRear(slot,body,box,outlets);
        if(clear){
          slot.position=clear.position;slot.method='surface';slot.avoidedExhaust=true;
          owner=clear.owner;far=false;
        }
      }
    }
    if(edit.parent&&edit.parent!=='auto'){
      assert(legal.includes(edit.parent)&&parents.has(edit.parent),label+'跟随部件未生成，请改用自动或车身。');
      slot.parent=edit.parent;
    }else if(!far&&legal.includes(owner)&&parents.has(owner))slot.parent=owner;
    if(mode==='game'){
      if(side==='rear')slot.alignedLight=true;
      assert(slot.position.every(x=>Math.abs(x)<=4)&&sign*slot.position[1]>0,label+'安装点超出 ±4 米范围。');
      if(side==='rear'&&obstructs(slot,outlets))warnings.push('后牌可能遮挡排气口，请调整后牌位置或排气点。');
      if(far||manual&&depth<-.045)warnings.push(label+'附近未找到紧贴的安装面，请复核悬空距离。');
      else if(manual&&depth>-.003)warnings.push(label+'按手动位置安装，牌面可能被遮挡。');
    }
    plates[side]=slot;
  }
  damage.parts=filtered;
  return plates;
}
function append(plates,parent,bone){
  for(const side of sides){
    const slot=plates?.[side];
    if(slot?.mode!=='game'||parent!==slot.parent)continue;
    // Damage panel parents are authored in the chassis rest basis.
    const world=frame(side,slot);
    bone(configs[side].name,slot.position.slice(),parent,{rotation:H.quat(world),plateRole:side});
    if(side==='rear'){
      const pos=H.apply([0,.002,.083],world);
      bone('platelight',pos,parent,{plateRole:'light',...(slot.alignedLight?{rotation:H.quat(lightFrame(slot))}:{})});
      bone('platelight_glass',pos.slice(),'platelight',{plateRole:'glass'});
    }
  }
}
function collision(owner,rotation,slot){
  const pos=owner.position,world=H.transform(rotation,pos),e=ext.slice();
  const reach=axes.map(k=>e.reduce((r,v,j)=>r+v*Math.abs(Math.fround(world[j*4+k])),0));
  const box=[-1,1].map(sign=>pos.map((x,i)=>x+sign*reach[i]));
  const volume=8*e[0]*e[1]*e[2],inertia=axes.map(k=>(e[(k+1)%3]**2+e[(k+2)%3]**2)/3);
  return {owner,slot,pos,ext:e,world,box,volume,inertia,weight:volume,type:0x4304};
}
function verifySettings(plates,{plates:input={}}){
  assert(input&&typeof input==='object'&&!Array.isArray(input)&&Object.keys(input).every(k=>sides.includes(k)),
    'invalid plate options');
  for(const side of sides){
    const slot=plates[side],edit=input[side];
    assert.equal(slot?.mode,edit?.mode??'source','plate mode changed');
    if(slot.mode!=='game')continue;
    if(edit.position!==undefined)assert.deepEqual(slot.position,edit.position,'plate position changed');
    if(edit.parent&&edit.parent!=='auto')assert.equal(slot.parent,edit.parent,'plate parent changed');
    for(const k of ['tilt','yaw'])if(edit[k]!==undefined)assert.equal(slot[k],edit[k],'plate angle changed');
  }
}
function verify(buffer,plates,definitions){
  if(!plates)return;
  if(definitions)assert.equal(definitions.plateType??2,plateType(plates),'车牌类型与车型定义不一致。');
  const rig=C.readRig(buffer),map=new Map(rig.bones.map(b=>[b.name,b]));
  const r=C.hinges.reader(buffer,rig.count),{w,u,ref,vec,mat}=r;
  const root=u(160)?ref(160,336):null,full=root?ref(root+32,48*rig.count):null;
  for(const side of sides){
    const {name,label,key,parents}=configs[side],slot=plates[side],b=map.get(name);
    assert(slot&&['source','game','off'].includes(slot.mode),'车牌模式记录无效。');
    if(slot.mode!=='game'){
      assert(!b,label+'已停用但仍存在游戏牌位。');
      continue;
    }
    assert(Array.isArray(slot.position)&&slot.position.length===3&&
      slot.position.every(x=>Number.isFinite(x)&&Math.abs(x)<=4)&&configs[side].sign*slot.position[1]>0&&
      [slot.yaw,slot.tilt].every(x=>Number.isFinite(x)&&Math.abs(x)<=75),label+'安装数据无效。');
    assert(b&&b.end===b.index+1&&parents.includes(slot.parent)&&rig.bones[b.parent]?.name===slot.parent&&
      H.near(b.world,frame(side,slot)),label+'未跟随指定部件或位置角度不一致。');
    const parts=ref(32,8+112*w(52))+8,links=ref(40,80*w(54));
    let found=0;
    for(let i=0;i<w(52);i++){
      const at=parts+112*i;
      if(w(at+8)!==b.index)continue;
      const parent=w(at+14);
      assert(parent<i&&w(parts+112*parent+8)===b.parent,label+'碰撞父级错误。');
      const j=w(at+18),link=links+80*j,h=ref(link+48,112);
      const xf=ref(ref(ref(16,208)+32,176)+120,64*w(54))+64*j;
      assert(w(at+20)===j+1&&w(h+16)===0x4304&&u(h+24)===key&&H.near(vec(h+32),ext)&&
        H.near(mat(xf),b.world)&&H.near(vec(link+16),[0,0,0])&&H.near(vec(link,4),[0,0,0,1]),label+'碰撞体错位。');
      found++;
    }
    assert.equal(found,1,label+'缺少独立碰撞体。');
    if(full){
      const anchor=full+b.index*48;
      assert((w(anchor)&~1)===(/^(boot|bonnet)$/.test(slot.parent)?514:512)&&
        w(anchor+2)===b.parent&&w(anchor+6)===65535,'车牌碰撞绑定错误。');
    }
    if(side==='rear'){
      const light=map.get('platelight'),glass=map.get('platelight_glass');
      assert(light&&glass&&light.parent===b.parent&&glass.parent===light.index&&
        H.near(H.row(light.world,3),H.apply([0,.002,.083],b.world))&&H.near(glass.world,light.world),'牌照灯位置不一致。');
      if(slot.alignedLight)assert(H.near(light.world,lightFrame(slot)),'牌照灯方向与牌面不一致。');
    }
  }
}
module.exports={prepare,append,frame,lightFrame,collision,verify,verifySettings,plateType,halfExtents:Object.freeze(ext.slice())};
