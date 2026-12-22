'use strict';
// The direct wheel mounts in the standalone rig present the right-hand
// rim backs in game. Compensate only the drawable. A half turn (not a
// reflection) preserves winding, handedness and all painted lettering.
function mountedSections(sections,wheels,mode){
  if(mode!=='game')return sections;
  return sections.map(p=>{
    if(p.link!=='wheel_rf'&&p.link!=='wheel_rr')return p;
    const [x,y]=wheels[p.link.slice(6)].center;
    const positions=p.positions.slice(),normals=p.normals.slice();
    for(let k=0;k<positions.length;k+=3){
      positions[k]=2*x-positions[k];positions[k+1]=2*y-positions[k+1];
      normals[k]=-normals[k];normals[k+1]=-normals[k+1];
    }
    return {...p,positions,normals};
  });
}
// The preview decoder has already transformed vehicle XYZ to glTF X,Z,-Y.
// Supply centres only for the two driven transforms. No side guessing from
// vertex coordinates, which can span the centre of a narrow vehicle.
function previewTurns({bones,wheels,rightMount}){
  const turns={};
  if(rightMount==='game')for(const [i,b] of bones.entries()){
    if(b.name==='wheel_rf'||b.name==='wheel_rr')turns[i]=wheels[b.name.slice(6)].center;
  }
  return turns;
}
module.exports={mountedSections,previewTurns};
