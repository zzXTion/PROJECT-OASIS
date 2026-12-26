'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {liftgate}=require('./hatch-glass.cjs');
const M=require('./workshop.cjs').model;
function quad(l,r,b,t,y=-2){
  const positions=Float32Array.of(l,y,b,r,y,b,r,y,t,l,y,t);
  return {link:'boot',bounds:[l,y,b,r,y,t],indices:Uint32Array.of(0,1,2,0,2,3),positions};
}
const dim=[2,4.4,1.7],pane=quad(-.64,.64,.1,.6),parts=[
  quad(-.75,-.65,-.52,.69),quad(.65,.75,-.52,.69),quad(-.65,.65,-.52,.09),quad(-.65,.65,.61,.69)];
const fit=(frame,glass=pane)=>liftgate({children:[{name:'boot',position:[0,-2,0]}],parts:frame},[glass],dim);
test('a wide rear pane hinges at the crown only if both rails and an aperture actually exist',()=>{
  const pivot=fit(parts);
  assert(pivot&&pivot[0]===0&&pivot[1]===-2&&Math.abs(pivot[2]-.69)<.001);
  assert.equal(fit(parts.slice(1)),undefined);
  assert.equal(fit(parts.slice(0,3)),undefined);
  assert.equal(fit([...parts,quad(-.65,.65,.09,.61)]),undefined);
  assert.equal(fit([quad(-.75,.75,-.45,-.1)]),undefined);
  assert.equal(fit(parts,quad(-.64,.64,.1,.6,-1.73)),undefined);
  assert.equal(fit(parts,{...pane,fixedGlass:true}),undefined);
});
function island(part,b,n=80){
  return {part,n,b,faces:[0],c:b.slice(0,3).map((x,j)=>(x+b[j+3])/2),d:b.slice(0,3).map((x,j)=>b[j+3]-x)};
}
test('a mixed dashboard and rear screen lining separate without promoting an exterior rack or named wing',()=>{
  const src={id:'shell',role:'车身',paintable:false,materialIndex:5,alphaMode:'OPAQUE'};
  const g=island({id:'window'},[-.31,-.36,.15,.31,-.18,.39]);
  const dash=island(src,[-.26,.03,-.2,.26,.12,.1]);
  const lining=island(src,[-.31,-.36,.13,.31,-.18,.34]);
  const outer=island(src,[-.24,-.34,.33,.24,-.23,.39]);
  function recover(bindings){
    const details=new Map([[g,'glass'],[dash,'body'],[lining,'body'],[outer,'wing']]);
    return M.cabinStructure([...details.keys()],{point:()=>[],dim},new Map(),details,{bindings});
  }
  assert.deepEqual([...recover({})],[[lining,'interior']]);
  assert.equal(recover({shell:'chassis'}).size,0);
  src.paintable=true;
  assert.equal(recover({}).size,0);
});
test('a gasket at the lower edge of the rear screen must not become a spoiler',()=>{
  const part={name:'Panel',material:'Seal',role:'车身',id:'a'};
  const strip=island(part,[-.33,-.46,.21,.33,-.39,.24]);
  assert.equal(M.bodyGroups([strip],{dim}).get(strip),'body');
});
