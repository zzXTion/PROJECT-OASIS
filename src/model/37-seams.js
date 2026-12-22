// Trace sharp folds that close on themselves. A panel needs a recessed
// neighbour along the rim, not just a change of normal or a painted stripe.
(()=>{
  'use strict';
  const M=globalThis.VW.model;
  function extent(part,faces){
    const b=[Infinity,Infinity,Infinity,-Infinity,-Infinity,-Infinity];
    const pos=part.positions,tris=part.indices;
    for(const f of faces)for(let k=3*f;k<3*f+3;k++)for(let j=0;j<3;j++){
      const v=pos[tris[k]*3+j];
      b[j]=Math.min(b[j],v);b[j+3]=Math.max(b[j+3],v);
    }
    return b;
  }
  function panel(p,o,keys){
    const [x,y,z]=p.c,[w,l,h]=p.d;
    const door='door_'+(x<0?'l':'r')+(o.cabin!=='coupe'&&y<-.025?'r':'f');
    if(!keys.has(door)&&Math.abs(x)>.31&&Math.abs(y)<.18&&w<.17&&l>.13&&l<.42&&h>.23&&h<.82&&p.b[2]<0)
      return {group:door,axis:0,sign:Math.sign(x)};
    if(Math.abs(x)<.04&&Math.abs(y)>.2&&z>-.08&&z<.29&&w>.38&&w<.91&&l>.12&&l<.37&&h<.32)
      return {group:y>0?'hood':'trunk',axis:2,sign:1};
  }
  function seamPanels(parent,o,keys){
    const {part,faces}=parent;
    const result=o.index.patches(part.id);
    if(!result)return [];
    const {labels,weld}=result,tri=part.indices,groups=new Map();
    for(const f of faces){
      const k=labels[f];
      if(!groups.has(k))groups.set(k,[]);
      groups.get(k).push(f);
    }
    if(groups.size<2)return [];
    const candidates=new Map(),edges=new Map(),len=weld.length;
    for(const [id,fs] of groups){
      if(fs.length<2||fs.length>=faces.length-3)continue;
      const patch=o.item(part,parent.id+'s'+id,fs,extent(part,fs)),match=panel(patch,o,keys);
      if(!match)continue;
      const row={...match,patch,degree:new Map(),bad:false,total:0,recess:0,count:0};
      candidates.set(id,row);
      for(const f of fs)for(let j=0;j<3;j++){
        const a=weld[tri[f*3+j]],b=weld[tri[f*3+(j+1)%3]];
        if(a===b)continue;
        const k=Math.min(a,b)*len+Math.max(a,b);
        if(edges.has(k)&&edges.get(k)?.row===row)edges.delete(k);
        else if(!edges.has(k))edges.set(k,{a,b,row});
        else {row.bad=true;edges.get(k).row.bad=true}
      }
    }
    if(!candidates.size)return [];
    for(const f of faces)for(let j=0;j<3;j++){
      const a=weld[tri[f*3+j]],b=weld[tri[f*3+(j+1)%3]];
      const edge=edges.get(Math.min(a,b)*len+Math.max(a,b));
      if(!edge||candidates.get(labels[f])===edge.row)continue;
      if(edge.opposite!==undefined)edge.row.bad=true;
      edge.opposite=tri[f*3+(j+2)%3];
    }
    for(const {a,b,row,opposite} of edges.values()){
      if(opposite===undefined){row.bad=true;continue}
      const {degree,axis,sign}=row;
      degree.set(a,(degree.get(a)||0)+1);degree.set(b,(degree.get(b)||0)+1);
      const p=o.point(part,a),q=o.point(part,b),r=o.point(part,opposite);
      const length=Math.hypot(...q.map((x,k)=>(x-p[k])*o.dim[k]));
      const drop=sign*((p[axis]+q[axis])*.5-r[axis]);
      if(drop>.0006)row.recess+=length;
      row.total+=length;row.count++;
    }
    // A thin lip may have a perfect loop but almost no panel area. Look
    // for an inner skin with the same footprint instead of moving just the lip.
    function coverage(c){
      if(c.coverage!=null)return c.coverage;
      const s=(c.axis+1)%3,t=(c.axis+2)%3;
      let area=0;
      for(const f of c.patch.faces){
        const a=o.point(part,tri[3*f]),b=o.point(part,tri[3*f+1]),d=o.point(part,tri[3*f+2]);
        area+=Math.abs((b[s]-a[s])*(d[t]-a[t])-(b[t]-a[t])*(d[s]-a[s]));
      }
      return c.coverage=.5*area/(c.patch.d[s]*c.patch.d[t]);
    }
    const accepted=new Set();
    if(candidates.size>256)return [];
    for(const c of candidates.values()){
      if(c.bad||c.count<4||c.total<=0||c.recess<.76*c.total||[...c.degree.values()].some(n=>n!==2))continue;
      if(coverage(c)>=.22){accepted.add(c);continue}
      for(const q of candidates.values()){
        if(c.group!==q.group||q===c||coverage(q)<.25)continue;
        if(!q.patch.b.every((v,i)=>Math.abs(v-c.patch.b[i])<(i%3===c.axis?.075:.017)))continue;
        accepted.add(c);accepted.add(q);
      }
    }
    return Array.from(accepted,({patch,group})=>({patch,group}));
  }
  M.seamPanels=seamPanels;
})();
