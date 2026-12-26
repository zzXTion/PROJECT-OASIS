'use strict';
const {test}=require('node:test');
const a=require('node:assert/strict');
const A=require('../native3/lamp-array-fit.cjs'),B=require('../native3/lamp-allocation.cjs');
const L=require('../native3/lamp-layers.cjs'),M=require('../native3/lamp-match.cjs');
const {measure}=require('../native3/lamp-features.cjs');
const {inputTypes}=require('../native3/lamps.cjs');
const close=(x,y)=>a.ok(Math.abs(x-y)<1e-7,String(x)+' vs '+y);
const sum=(rows,k)=>rows.reduce((t,x)=>t+x[k],0);
function mesh(coords,scale=1){
  const positions=[],indices=[],stations=[];
  for(const [x,z,w,h,tilt=0,d=0] of coords){
    const n=positions.length/3;
    for(const [i,j] of [[-1,-1],[1,-1],[1,1],[-1,1]]){
      positions.push(-.6+scale*(x+i*w*.5),1.6+scale*(d+tilt*i*w),.35+scale*(z+j*h*.5));
      stations.push(stations.length>>2);
    }
    indices.push(n,n+1,n+2,n,n+2,n+3);
  }
  return {positions,indices,stations,points:[positions.slice(0,3)]};
}
function row(n){
  return Array.from({length:n},(_,i)=>[(i-(n-1)/2)*.07,0,.045,.025]);
}
function split(n){return row(n).map(([x,z,w,h],i)=>[x,i%2?.05:-.05,w,h])}
function samples(coords,scale){return A.extract(mesh(coords,scale))}
function donor(t,i=0){return {cell:{...t,donorIndex:i,index:1,n:1,selectors:{11:1}},
  car:'sample',source:'headlight_l',score:100}}
test('minimum-cost assignment is global, deterministic and can decline impossible assignments',()=>{
  a.deepEqual(A.assignment([[1,2,4],[2,8,8],[6,3,1]]),[1,0,2]);
  a.equal(A.assignment([[Infinity,4],[Infinity,5]]),undefined);
  a.equal(A.assignment([[2],[4]]),undefined);
});
test('variable emitter counts and irregular spacing survive tessellation order, scale and depth',()=>{
  for(let n=2;n<=15;n++){
    const f=split(n).map(([x,z,w,h],i)=>[x,z+.016*Math.sin(i),w*(1+.2*Math.sin(i)),h,.08,.012*i]);
    const t=samples(f),r=samples(f,1.15).reverse(),found=A.arrangement(t,r);
    a.equal(t.length,n);a.ok(found);a.equal(new Set(found.pick).size,n);
    a.deepEqual(found.pick,Array.from(r.keys()).reverse());
    a.equal(A.arrangement(t,r.slice(1)),undefined);
    a.equal(A.arrangement(t,samples(row(n))),undefined);
  }
});
test('different silhouettes and aspect ratios do not become interchangeable by resizing',()=>{
  const f=mesh(row(1)),[rect]=samples(row(1));
  const half=measure(f.positions,f.indices.slice(0,3));
  a.ok(A.similarity(rect,half)<75);
  const [vertical]=samples([[0,0,.025,.045]]);
  a.equal(A.singles(rect,[{cells:[vertical]}]).length,0);
  a.ok(A.singles(rect,[{cells:samples(row(1),1.8)}]).length);
  a.equal(A.singles(rect,[{cells:samples(row(1),.07)}]).length,0);
});
test('surface allocation by itself leaves the address table unchanged',()=>{
  for(const n of [1,2,3,4,6,8,11]){
    const f=mesh(row(n)),t=A.extract(f),m=donor(t[0]);
    const r=B.allocate(t,t.map(()=>m)),mappings=B.mapping(f,t,r);
    close(sum(r,'share'),1);close(sum(r,'halo'),1);
    for(const x of r){close(x.share,1/n);close(x.gain,1)}
    a.equal(mappings.cellIds.length,2*n);
    for(let i=0;i<f.indices.length;i++)a.equal(mappings.cellPower[f.indices[i]].cell,mappings.cellIds[Math.floor(i/3)]);
    a.equal(f.points.length,1);
  }
});
test('a matched array retains its own area ratios, missing cells keep their original share',()=>{
  const t=samples([[.1,0,.06,.02],[.2,0,.04,.02],[.3,0,.02,.02]]);
  const m=t.map(donor),r=B.allocate(t,m,true);
  close(r[0].share,.5);close(r[1].share,1/3);close(r[2].share,1/6);
  const s=B.allocate(t,[m[1],m[0],undefined],true);
  close(s[2].gain,1);close(s[2].share,1/6);close(sum(s,'share'),1);
  a.equal(s[2].car,null);
  const o=B.allocate(t,[m[0],m[0],m[0]],false);
  close(sum(o,'share'),1);close(o[0].share,.5);
});
test('halo overlap is attenuated independently of the flux budget',()=>{
  const [c]=samples(row(1)),t=[c,{...c,center:[...c.center]}],m=donor(c);
  const r=B.allocate(t,[m,m]);close(sum(r,'share'),1);close(sum(r,'halo'),.5);
  a.ok(r.every(x=>x.gain===1&&x.halo===.25));
});
test('clipped pieces follow the optical fitter, invalid or mixed partitions never write vertex data',()=>{
  const f=mesh(row(6));f.cellStations=f.stations.map(i=>Math.floor(i/2));
  const t=A.extract(f,{cells:3});
  a.equal(t.length,3);a.ok(t.every(c=>c.faces.length===4));
  a.deepEqual(A.extract(f,{cells:4}),[]);
  f.cellStations[1]=2;a.deepEqual(A.extract(f,{cells:3}),[]);
  const overlap=[{faces:[0,1]},{faces:[1,2]}];
  a.equal(B.mapping(f,overlap,[{},{}]),undefined);
});
function mock(){
  const k='headlight_l',f=mesh(row(3));
  return {style:'surface',fills:{[k]:f},match:{groups:{[k]:{state:'review'}}},
    sources:{[k]:'model'},points:{[k]:f.points},parents:{[k]:'chassis'}};
}
test('no filenames, target car metadata, model part numbers or predetermined chamber signatures are needed',()=>{
  for(const count of [1,2,3,5,7]){
    const p=mock(),f=mesh(row(count));
    p.fills.headlight_l=f;p.points.headlight_l=f.points;
    L.apply(p,{},[]);L.verify(p,{});
    const layers=p.match.groups.headlight_l.layers;
    a.equal(layers?.cells.length,count);close(sum(layers.cells,'share'),1);
    a.ok(layers.cells.every(c=>c.source==='headlight_l'&&c.car));
    layers.cells[0].share*=.8;a.throws(()=>L.verify(p,{}));
  }
});
test('manual edits, no surface, disabled groups and old modes stay on their existing path',()=>{
  const k='headlight_l';
  for(const spec of [{lampMatch:{mode:'off'}},{lampMatch:{layers:'off'}},{lampStyle:'dots'},
    {lampOutput:{control:'single'}},{lampSources:{[k]:[]}}, {lampMatch:{choices:{[k]:'off'}}},
    {lampMatch:{choices:{[k]:'stale'}}},{lampAreas:{[k]:{}}},{beamCenters:{l:[0,0,0]}}]){
    const p=mock(),before=structuredClone(p);L.apply(p,spec,[]);a.deepEqual(p,before);
  }
  const v=mock();v.fills={};L.apply(v,{},[]);a.ok(!v.match.groups[k].layers);
  const bulb=mock();bulb.bulbs={[k]:{}};L.apply(bulb,{},[]);a.ok(!bulb.match.groups[k].layers);
  for(const name of inputTypes)for(const {car,cells} of L.candidates(name))for(const c of cells){
    a.ok(c.center[0]*(/_l[rf]?$/.test(name)?-1:1)>0);
    a.equal(require('../native3/lamp-radiance.json').cars[car][name][c.donorIndex][0],c.index);
  }
  a.throws(()=>M.validate({layers:'unsafe'},inputTypes));
});
test('partial references cannot pose as complete arrays, even after filtering',()=>{
  const cells=samples(split(5)),refs=[{car:'unknown',source:'headlight_l',cells,complete:false}];
  a.deepEqual(A.layouts(cells,refs),[]);
  a.ok(A.singles(cells[0],refs).length);
  const opposite=cells.map(t=>({...t,center:[-t.center[0],...t.center.slice(1)]})).reverse();
  a.deepEqual(L.mirror(cells,opposite),[4,3,2,1,0]);
  opposite[0].center[1]+=.25;
  a.equal(L.mirror(cells,opposite),undefined);
});
test('irregular polygons on a curved support keep their own shape, orientation and count',()=>{
  for(const n of [3,5,7,10]){
    const positions=[],indices=[];
    for(let i=0;i<n;i++){
      const base=positions.length/3,sides=3+i%6,angle=(i+1)*.3;
      const x=-.9+i*.078,z=.02*Math.sin(i),y=1.75-.03*Math.cos(i);
      positions.push(x,y,z);
      for(let j=0;j<sides;j++){
        const t=2*Math.PI*j/sides+angle;
        positions.push(x+.023*Math.cos(t),y+.012*Math.cos(t),z+.014*Math.sin(t));
        indices.push(base,base+1+j,base+1+(j+1)%sides);
      }
    }
    const one=A.extract({positions,indices});
    const changed=A.extract({positions:positions.map((x,i)=>1.25*x+(i%3===2?.12:0)),indices:indices.slice().reverse()});
    a.equal(one.length,n);a.equal(changed.length,n);
    a.deepEqual(A.arrangement(changed,one).pick,Array.from(one.keys()));
  }
});
test('all usable catalogue arrays accept a shuffled self and search excludes that vehicle when held out',tcase=>{
  let count=0,held=0,all=0,some=0,none=0;
  for(const key of inputTypes){
    const refs=L.candidates(key);
    for(const donor of refs){
      if(!donor.complete||donor.cells.length<2)continue;
      const t=donor.cells.slice().reverse();
      const self=A.arrangement(t,donor.cells);
      a.equal(self?.score,100);
      const others=refs.filter(g=>g.car!==donor.car),best=A.layouts(t,others)[0];
      if(best){a.notEqual(best.car,donor.car);a.equal(new Set(best.pick).size,t.length);held++}
      else {
        const picks=t.map(c=>A.singles(c,others)[0]);
        for(const pick of picks)if(pick)a.notEqual(pick.car,donor.car);
        if(picks.every(Boolean))all++;else if(picks.some(Boolean))some++;else none++;
      }
      count++;
    }
  }
  a.ok(count>100&&held>0);
  a.equal(held+all+some+none,count);
  tcase.diagnostic(JSON.stringify({arrays:count,layout:held,allCells:all,someCells:some,none}));
});
