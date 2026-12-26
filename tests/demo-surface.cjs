// Test geometry only. Loaded by Node and isolated browser fixture suites.
// Merges disconnected faces of one part into a single editable primitive.
(() => {
  "use strict";
  const app = globalThis.VW ||= {};
  const demo = app.demo ||= {};
  const sub = (a,b) => a.map((x,i)=>x-b[i]);
  const cross = (a,b) => [a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
  const dot = (a,b) => a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
  const unit = v => { const length=Math.hypot(...v)||1; return v.map(x=>x/length); };
  const mix = (a,b,t) => a+(b-a)*t;
  const between = (a,b,t) => a.map((x,i)=>mix(x,b[i],t));
  const tau = Math.PI*2;

  // Lathe caps and ellipsoid poles collapse a row of positions. Retain only
  // the nonzero fan triangles, and remove the now-unused pole vertices.
  function compact(g) {
    const p = new Float32Array(g.positions), indices = g.indices;
    const remap = new Int32Array(p.length / 3).fill(-1);
    const positions=[],uv=[],faces=[];
    for (let j=0; j<indices.length; j+=3) {
      const a=indices[j]*3,b=indices[j+1]*3,c=indices[j+2]*3;
      const bx=p[b]-p[a],by=p[b+1]-p[a+1],bz=p[b+2]-p[a+2];
      const cx=p[c]-p[a],cy=p[c+1]-p[a+1],cz=p[c+2]-p[a+2];
      if ((by*cz-bz*cy)**2+(bz*cx-bx*cz)**2+(bx*cy-by*cx)**2 < 1e-24) continue;
      for (let t=j;t<j+3;t++) {
        const id=indices[t];
        if (remap[id]===-1) {
          remap[id]=positions.length/3;
          positions.push(p[id*3],p[id*3+1],p[id*3+2]);
          uv.push(g.uv[id*2],g.uv[id*2+1]);
        }
        faces.push(remap[id]);
      }
    }
    return {p:new Float32Array(positions),uv:new Float32Array(uv),i:new Uint32Array(faces)};
  }

  class Builder {
    constructor(name, paints) {
      this.name = name;
      this.paints = paints;
      this.groups = new Map();
    }
    grid(key, nx, ny, point, normal) {
      const [name,paint,role] = key;
      const id = name + "/" + paint;
      if (!this.groups.has(id)) this.groups.set(id,{name,paint,role,positions:[],uv:[],indices:[]});
      const {positions,uv,indices} = this.groups.get(id);
      const start = positions.length/3;
      const tangent = sub(point(.51,.5),point(.49,.5));
      const bitangent = sub(point(.5,.51),point(.5,.49));
      const flip = normal === true || (Array.isArray(normal) && dot(cross(tangent,bitangent),normal)<0);
      for (let j=0;j<=ny;j++) for(let i=0;i<=nx;i++) {
        positions.push(...point(i/nx,j/ny));
        uv.push(i/nx,1-j/ny);
        if(i<nx && j<ny) {
          const a = start+j*(nx+1)+i, b=a+1, c=a+nx+1, d=c+1;
          if (flip) indices.push(a,c,b,b,c,d);
          else indices.push(a,b,c,b,d,c);
        }
      }
    }
    tube(key, count, path, radius, up = [0,1,0], segments=6) {
      this.grid(key,segments,count,(s,t)=>{
        const p = path(t);
        const axis = unit(sub(path(Math.min(1,t+.00001)),path(Math.max(0,t-.00001))));
        const a = unit(cross(axis,Math.abs(dot(axis,up))>.999 ? [1,0,0] : up));
        const b = cross(axis,a), angle = s*tau;
        return p.map((x,i)=>x+radius*(Math.cos(angle)*a[i]+Math.sin(angle)*b[i]));
      });
    }
    beam(key, a, b, radius) {
      const up = Math.abs(b[1]-a[1]) > Math.hypot(b[0]-a[0],b[2]-a[2]) ? [0,0,1] : [0,1,0];
      this.tube(key,1,t=>between(a,b,t),radius,up,8);
    }
    oval(key, center, radii, segments=16) {
      this.grid(key,segments,10,(u,v)=>{
        const t=tau*u, y=(v-.5)*Math.PI;
        return [center[0]+radii[0]*Math.cos(t)*Math.cos(y),center[1]+radii[1]*Math.sin(y),
          center[2]+radii[2]*Math.sin(t)*Math.cos(y)];
      },true);
    }
    // Four corner points in order. Reversing an axis also flips its winding.
    quad(key,a,b,c,d,normal) {
      this.grid(key,1,1,(u,v)=>between(between(a,b,u),between(d,c,u),v),normal);
    }
    finish() {
      const doc = {asset:{version:"2.0",generator:"PROJECT OASIS · Procedural samples"},
        scene:0,scenes:[{name:this.name,nodes:[0]}],nodes:[{name:this.name,children:[]}],
        meshes:[],materials:[],accessors:[],bufferViews:[],buffers:[{byteLength:0}]};
      const materialIndex = new Map();
      const blocks=[];
      for (const [name,[hex,metallicFactor,roughnessFactor,emission,alpha=1]] of Object.entries(this.paints)) {
        const rgb = app.model._materials.linearColor(hex);
        materialIndex.set(name,doc.materials.length);
        const mat = {name,doubleSided:true,pbrMetallicRoughness:{baseColorFactor:[...rgb,alpha],metallicFactor,roughnessFactor}};
        if (alpha<1) mat.alphaMode="BLEND";
        if (emission) mat.emissiveFactor = rgb.map(v=>v*emission);
        doc.materials.push(mat);
      }
      function add(data,type,count,bounds) {
        const bufferView = doc.bufferViews.length;
        const index = type==="SCALAR";
        doc.bufferViews.push({buffer:0,byteOffset:doc.buffers[0].byteLength,byteLength:data.byteLength,target:index?34963:34962});
        blocks.push(new Uint8Array(data.buffer));
        doc.buffers[0].byteLength+=data.byteLength;
        const acc={bufferView,componentType:index?5125:5126,count,type};
        if (bounds) {acc.min=bounds.slice(0,3);acc.max=bounds.slice(3);}
        doc.accessors.push(acc);
        return doc.accessors.length-1;
      }
      for (const g of this.groups.values()) {
        const {p,uv,i}=compact(g), n=p.length/3;
        const b=app.model._space.transformPositions(p);
        const normals=app.model._space.normals(null,p,i);
        const primitive={
          attributes:{POSITION:add(p,"VEC3",n,b),NORMAL:add(normals,"VEC3",n),TEXCOORD_0:add(uv,"VEC2",n)},
          indices:add(i,"SCALAR",i.length),material:materialIndex.get(g.paint),extras:{vwRole:g.role}
        };
        doc.nodes[0].children.push(doc.nodes.length);
        doc.nodes.push({name:g.name,mesh:doc.meshes.length});
        doc.meshes.push({name:g.name,primitives:[primitive]});
      }
      return app.model._io.write(doc,blocks);
    }
  }
  Object.assign(demo,{Builder,between,mix,tau});
})();
