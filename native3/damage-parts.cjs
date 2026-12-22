'use strict';
// Generated after restoring the author's groups. No user selection, joint or
// triangle in the editable model is changed by this pass.
const assert=require('node:assert/strict');
const {model}=require('./workshop.cjs');
const {sample,coverage}=require('./panel-surface.cjs');
const partLabel=p=>(p.name+' '+(p.material||'')).toLowerCase().replace(/[ ._-]/g,'');
const support=/liner|backing|support|bracket|underside|innerpanel|reinforcement|内衬|背板|支架|支撑|加强筋/;
const direct={mirror_l:'mirror_l',mirror_r:'mirror_r',wing:'spoiler',hood:'bonnet',trunk:'boot',
  lamp_lf:'headlightcase_lf',lamp_rf:'headlightcase_rf',lamp_lr:'taillightcase_l',
  lamp_rr:'taillightcase_r',lamp_rear:'brakelight_m'};
const roles={mirror_l:'mirror',mirror_r:'mirror',spoiler:'spoiler',bonnet:'bonnet',boot:'boot',
  headlightcase_lf:'lamp',headlightcase_rf:'lamp',taillightcase_l:'lamp',taillightcase_r:'lamp',
  brakelight_m:'lamp',bumper_f:'bumper',bumper_r:'bumper',wing_lf:'fender',wing_rf:'fender',
  wing_lr:'fender',wing_rr:'fender'};
const axes=[0,1,2],center=b=>axes.map(i=>(b[i]+b[i+3])/2);
function extent(list){
  const b=[Infinity,Infinity,Infinity,-Infinity,-Infinity,-Infinity];
  for(const p of list)for(const i of axes){
    b[i]=Math.min(b[i],p.bounds[i]);b[i+3]=Math.max(b[i+3],p.bounds[i+3]);
  }
  return b;
}
function classify(p,group,dim,wheels){
  const {bounds:b}=p,[W,L,H]=dim,[x,y,z]=center(b);
  const [w,l,h]=axes.map(i=>(b[i+3]-b[i])/dim[i]);
  const side=x<0?'l':'r',end=y>0?'f':'r',ax=Math.abs(x)/W,ay=Math.abs(y)/L;
  const label=partLabel(p);
  const oneSide=b[0]*b[3]>0;
  if(w>.97&&l>.4||l>.5||h>.83||Math.max(w,l,h)<.009)return;
  if(group&&Object.hasOwn(direct,group)){
    const name=direct[group];
    if(roles[name]==='mirror'&&(!oneSide||ax<.23||w>.25||l>.21))return;
    if(roles[name]==='lamp'&&(ay<.13||l>.28))return;
    if(name==='spoiler'&&y>-.12*L||name==='bonnet'&&y<=0||name==='boot'&&y>=0)return;
    return name;
  }
  if(group&&group!=='body'&&group!=='lamp_front')return;
  // A named bumper bracket is not in itself evidence that a bumper exists.
  if(support.test(label))return;
  if(/mirror|后视镜|倒车镜/.test(label)&&oneSide&&ax>.23&&w<.25&&l<.21&&ay<.3)return 'mirror_'+side;
  if((p.role==='车灯'||/headlight|headlamp|taillight|taillamp|brakelight|车灯|大灯|尾灯/.test(label))&&ay>.19&&l<.23){
    if(!oneSide)return y<0&&w<.4?'brakelight_m':undefined;
    return y>0?'headlightcase_'+side+'f':'taillightcase_'+side;
  }
  if(/spoiler|rearwing|尾翼|扰流板/.test(label)&&y<-.15*L&&l<.3)return 'spoiler';
  if(/bonnet|hood|frunk|引擎盖|前盖|前备箱/.test(label)&&y>.07*L)return 'bonnet';
  if(/trunk|bootlid|tailgate|decklid|后盖|尾盖|后备箱/.test(label)&&y<-.07*L)return 'boot';
  if(/bumper|保险杠|前杠|后杠/.test(label)&&ay>.23&&l<.3)return 'bumper_'+end;
  if(/fender|wheelarch|quarterpanel|翼子板|轮眉/.test(label)&&oneSide&&ax>.17&&ay>.1)return 'wing_'+side+end;
  // For unnamed material batches require a complete connected shell. Never
  // slice a continuous body along a plane to reach a part count.
  if(!['车身','前盖','后盖'].includes(p.role)||p.indices.length<36||
    /grille|meshgrill|chassis|undertray|floor|interior|radiator|底盘|格栅|内饰/.test(label))return;
  const wheel=wheels[side+end],r=wheel.radius,axle=wheel.center[1],height=wheel.center[2];
  if(!oneSide&&w>.56&&l<.2&&h>.04&&h<.57&&ay>.35&&Math.abs(x)<.08*W&&z<height+r*.72&&
    (end==='f'?b[4]:-b[1])>.43*L)return 'bumper_'+end;
  if(oneSide&&ax>.205&&w>.03&&w<.48&&l>.14&&l<.4&&h>.1&&
    Math.max(Math.abs(b[0]),Math.abs(b[3]))>.4*W&&b[1]<axle-.2*r&&b[4]>axle+.2*r&&
    b[5]>height+.86*r&&b[2]>height-.6*r)return 'wing_'+side+end;
  if(!oneSide&&Math.abs(x)<.065*W&&w>.32&&w<.89&&l>.12&&l<.37&&h<.34&&
    y>.19*L&&b[1]>.055*L&&b[5]>height+.6*r&&b[2]>=height-.1*r)return 'bonnet';
}
function divide(p,key,classifyPiece,suffix=''){
  // For secondary assignments never let one large liner pull a tiny,
  // disconnected detail along with it just because their material matches.
  if(!suffix){
    const complete=classifyPiece(p);
    if(complete!=='chassis')return [[complete,p]];
    if(key&&key!=='body'||p.indices.length<6)return [['chassis',p]];
  }
  const pieces=model.pieces({...p,vertices:p.positions.length/3});
  if(!pieces?.length)return [[suffix&&pieces?classifyPiece(p):'chassis',p]];
  const labels=pieces.map(classifyPiece),names=Array.from(new Set(labels));
  if(names.length===1)return [[names[0],p]];
  // Reassemble islands by physical destination so material seams don't
  // become extra bodies. The remaining original section keeps its editor ID.
  if(names.includes('chassis'))names.unshift(...names.splice(names.indexOf('chassis'),1));
  const owners=new Uint8Array(p.positions.length/3);
  for(const [i,q] of pieces.entries()){
    const index=names.indexOf(labels[i]);
    for(const v of q._sourceVertices)owners[v]=index;
  }
  const faces=new Uint8Array(p.indices.length/3);
  for(let i=0;i<faces.length;i++)faces[i]=owners[p.indices[3*i]];
  return model.partitionFaces(p,faces,names.length).map((q,i)=>{
    const name=names[i];
    q.id=i?p.id+'@'+suffix+name:p.id;
    q.sourceId=p.sourceLink?p.sourceId:p.id;q.sourceLink=p.link;
    return [name,q];
  });
}
// A material batch can include the inner half of a detachable panel, a
// structural frame and unrelated trim. Move whole, unambiguously matched
// islands only, never cut a connected chassis shell to manufacture a liner.
function supports(out,groups,eligible){
  const targets=[];
  for(const [name,items] of groups){
    if(roles[name]==='lamp')continue;
    const area=items.reduce((s,p)=>s+sample(p,0).area,0);
    targets.push({name,items:items.slice(),box:extent(items),area});
  }
  const result=[],matches=new Map();
  for(const p of out){
    const text=partLabel(p),named=support.test(text);
    if(!eligible.has(p)||p.pane||p.paintable||['玻璃','车灯','车轮','内饰','底盘'].includes(p.role)||
      (!named&&!['车身','前盖','后盖'].includes(p.role))||
      /chassis|frame|floor|undertray|grille|glass|lamp|engine|exhaust|interior|suspension|底盘|车架|内饰|轮胎|玻璃|车灯/.test(text)){
      result.push(p);continue;
    }
    const identify=q=>{
      const candidates=targets.filter(({box})=>axes.every(k=>q.bounds[k]>=box[k]-.045&&q.bounds[k+3]<=box[k+3]+.045));
      if(!candidates.length)return 'chassis';
      const s=sample(q,32);
      let owner;
      for(const {name,items,area} of candidates){
        if(s.area<Math.max(.0003,area*(named ? .001 : .09))||s.area>1.2*area)continue;
        if(coverage(s,items,named ? .045 : .025)<(named ? .5 : .84))continue;
        // Generic batches must also cover a significant part of the
        // candidate's back, rather than just fitting inside a closed hood.
        if(!named&&!items.some(t=>coverage(sample(t,32),[q],.025)>=.10))continue;
        if(owner)return 'chassis';
        owner=name;
      }
      return owner||'chassis';
    };
    for(const [name,q] of divide(p,'body',identify,'liner_')){
      result.push(q);
      if(name!=='chassis')matches.set(q,name);
    }
  }
  for(const [q,name] of matches){q.panelSupport=true;groups.get(name).push(q)}
  return result;
}
// Attach mirrors only when the same side door has a real nearby vertex.
function mirrorMount(pieces,doors){
  const b=extent(pieces),cell=.015,points=new Map(),coord=v=>Math.floor(v/cell);
  const key=(x,y,z)=>(x*1024+y)*1024+z;
  for(const {positions:v} of doors)for(let i=0;i<v.length;i+=3){
    if(axes.some(k=>v[i+k]<b[k]-.04||v[i+k]>b[k+3]+.04))continue;
    const x=v[i],y=v[i+1],z=v[i+2];
    points.set(key(coord(x),coord(y),coord(z)),[x,y,z]);
  }
  if(!points.size)return;
  let best=.03**2,match;
  for(const {positions:v} of pieces)for(let i=0;i<v.length;i+=3){
    const x=coord(v[i]),y=coord(v[i+1]),z=coord(v[i+2]);
    for(let a=x-2;a<=x+2;a++)for(let c=y-2;c<=y+2;c++)for(let d=z-2;d<=z+2;d++){
      const q=points.get(key(a,c,d));if(!q)continue;
      const cost=(v[i]-q[0])**2+(v[i+1]-q[1])**2+(v[i+2]-q[2])**2;
      if(cost<best){best=cost;match=q}
      if(!best)return match;
    }
  }
  return match;
}
function split(parts,spec,dim,wheels){
  const reserved=new Set(Object.keys(spec.extraJoints||{})),keys=new Map(),groups=new Map(),out=[],eligible=new Set();
  for(const g of spec.grouping?.groups||[])for(const id of g.ids)keys.set(id,g.key);
  for(const p of parts){
    const key=keys.get(p.id);
    if(p.link!=='chassis'||p.pane||p.originId||(!key&&Object.hasOwn(spec.bindings||{},p.id))||
      (key&&key!=='body'&&key!=='lamp_front'&&!Object.hasOwn(direct,key))){
      out.push(p);continue;
    }
    for(const [name,q] of divide(p,key,piece=>{
      const name=classify(piece,key,dim,wheels);
      return name&&!reserved.has(name)?name:'chassis';
    })){
      out.push(q);
      if(name==='chassis'){
        if(!key||key==='body')eligible.add(q);
        continue;
      }
      if(!groups.has(name))groups.set(name,[]);
      groups.get(name).push(q);
    }
  }
  const resolved=groups.size?supports(out,groups,eligible):out;
  const candidates=new Set(Array.from(groups.values()).flat());
  const fixed=resolved.filter(p=>p.link==='chassis'&&!candidates.has(p)),b=extent(fixed);
  if(!groups.size||!fixed.length||b[4]-b[1]<dim[1]*.46||b[3]-b[0]<dim[0]*.28)return {parts,children:[]};
  const children=[];
  for(const [name,items] of groups){
    const role=roles[name],box=extent(items),position=center(box);
    let parent='chassis';
    if(role==='mirror'){
      const driver=(position[0]<0)!==!!spec.rightHandDrive;
      const door='door_'+(driver?'dside':'pside')+'_f';
      const anchor=mirrorMount(items,parts.filter(p=>p.link===door&&p.role!=='玻璃'));
      if(anchor){parent=door;position.splice(0,3,...anchor)}
    }
    if(role==='bonnet'||role==='boot')position[1]=role==='bonnet'?box[1]:box[4];
    for(const p of items){
      p.sourceLink='chassis';p.sourceId??=p.id;p.link=name;p.keep=true;
    }
    const supportIds=items.filter(p=>p.panelSupport).map(p=>p.id);
    children.push({name,role,parent,position,ids:items.map(p=>p.id),...(supportIds.length?{supportIds}:{}),
      triangles:items.reduce((n,p)=>n+p.indices.length/3,0)});
  }
  assert.equal(new Set(resolved.map(p=>p.id)).size,resolved.length,'duplicate derived mesh ID');
  assert.equal(resolved.reduce((n,p)=>n+p.indices.length,0),parts.reduce((n,p)=>n+p.indices.length,0),'damage split lost triangles');
  return {parts:resolved,children};
}
module.exports={split};
