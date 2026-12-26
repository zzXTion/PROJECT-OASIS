'use strict';

const sub=(a,b)=>[a[0]-b[0],a[1]-b[1],a[2]-b[2]];
const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
const norm2=v=>dot(v,v);
const cross=(u,v)=>[u[1]*v[2]-u[2]*v[1],u[2]*v[0]-u[0]*v[2],u[0]*v[1]-u[1]*v[0]];
const nondegenerate=([a,b,c])=>norm2(cross(sub(b,a),sub(c,a)))>0;
const mm=v=>Math.round(1e6*v)/1e3;

function segmentDistance2(p,a,b){
  const ab=sub(b,a),ap=sub(p,a);
  const t=Math.max(0,Math.min(1,dot(ap,ab)/norm2(ab)));
  return norm2(ap.map((v,i)=>v-t*ab[i]));
}

function triangleDistance2(p,[a,b,c]){
  const n=cross(sub(b,a),sub(c,a));
  // The side tests also hold off-plane: cross(edge, p-a) projected onto n
  // removes the perpendicular component of p.
  if(dot(cross(sub(b,a),sub(p,a)),n)>=0&&dot(cross(sub(c,b),sub(p,b)),n)>=0&&
      dot(cross(sub(a,c),sub(p,c)),n)>=0)return dot(n,sub(p,a))**2/norm2(n);
  return Math.min(segmentDistance2(p,a,b),segmentDistance2(p,b,c),segmentDistance2(p,c,a));
}

function makeTree(mesh){
  const {faces}=mesh,count=faces.length,bounds=new Float64Array(count*6);
  const order=Uint32Array.from(faces,(_,i)=>i);
  for(let i=0;i<count;i++){
    const [a,b,c]=mesh.corners(faces[i]);
    for(let k=0;k<3;k++){
      bounds[6*i+k]=Math.min(a[k],b[k],c[k]);
      bounds[6*i+k+3]=Math.max(a[k],b[k],c[k]);
    }
  }
  function build(start,end,depth){
    const box=[Infinity,Infinity,Infinity,-Infinity,-Infinity,-Infinity];
    for(let j=start;j<end;j++){
      const i=order[j]*6;
      for(let k=0;k<3;k++){
        box[k]=Math.min(box[k],bounds[i+k]);
        box[k+3]=Math.max(box[k+3],bounds[i+k+3]);
      }
    }
    if(end-start<=12||depth>=24)return {box,start,end};
    const span=box.slice(3).map((x,i)=>x-box[i]);
    const axis=span.indexOf(Math.max(...span)),mid=box[axis]+box[axis+3];
    let split=start;
    for(let j=start;j<end;j++){
      const i=6*order[j]+axis;
      if(bounds[i]+bounds[i+3]>=mid)continue;
      const next=order[split];
      order[split++]=order[j];
      order[j]=next;
    }
    // A strip of coincident centroids can still be bounded in two batches.
    if(split===start||split===end)split=(start+end)>>>1;
    return {box,left:build(start,split,depth+1),right:build(split,end,depth+1)};
  }
  return {mesh,order,root:build(0,count,0)};
}

function boxDistance2(p,b){
  let d=0;
  for(let i=0;i<3;i++)d+=Math.max(0,b[i]-p[i],p[i]-b[i+3])**2;
  return d;
}

// Never turn an interrupted nearest search into a distance or a witness.
function nearest(tree,p,budget){
  let best=Infinity,face=null;
  function visit(node,minimum){
    if(minimum>=best)return true;
    if(!budget.nodes)return false;
    budget.nodes--;
    if(node.left){
      const left=boxDistance2(p,node.left.box),right=boxDistance2(p,node.right.box);
      return left<=right
        ? visit(node.left,left)&&visit(node.right,right)
        : visit(node.right,right)&&visit(node.left,left);
    }
    for(let i=node.start;i<node.end;i++){
      if(!budget.triangles)return false;
      budget.triangles--;
      const id=tree.mesh.faces[tree.order[i]],d=triangleDistance2(p,tree.mesh.corners(id));
      if(d<best){best=d;face=id;}
      if(best===0)break;
    }
    return true;
  }
  return visit(tree.root,0)?{sq:best,face}:null;
}

function measure(from,target,sampleLimit,budget){
  const faceCount=Math.min(from.faces.length,Math.floor(sampleLimit/4)),errors=[];
  let witness=null,sum=0,max=-1;
  for(let i=0;i<faceCount;i++){
    const face=from.faces[Math.floor((i+.5)*from.faces.length/faceCount)];
    const [a,b,c]=from.corners(face);
    for(const p of [a,b,c,a.map((v,k)=>(v+b[k]+c[k])/3)]){
      const hit=nearest(target,p,budget);
      if(!hit)return {status:'budget-exhausted',plannedSamples:4*faceCount,measuredSamples:errors.length};
      errors.push(hit.sq);
      sum+=hit.sq;
      if(hit.sq>max){
        max=hit.sq;
        witness={pointMm:p.map(mm),from:from.address(face),to:target.mesh.address(hit.face)};
      }
    }
  }
  errors.sort((a,b)=>a-b);
  const samples=errors.length;
  return {status:'measured',sampledFaces:faceCount,samples,maxMm:mm(Math.sqrt(max)),
    p95Mm:mm(Math.sqrt(errors[Math.ceil(.95*samples)-1])),rmsMm:mm(Math.sqrt(sum/samples)),witness};
}

module.exports={nondegenerate,makeTree,measure};
