// One continuous chart in the fitted car's rest space. The same point must
// map identically on two disconnected panels, even in different detail tiers.
(() => {
  'use strict';
  const V=globalThis.VW ||= {},C=V.compiler ||= {};
  const trim=.002,margin=.03,use=1-2*margin,steps=48;
  const clamp=x=>Math.max(0,Math.min(1,x));
  function ease(x,lo,hi){
    const t=clamp((x-lo)/(hi-lo));
    return t*t*(3-2*t);
  }
  function shell(part){
    if(part.role&&!['车身','车门','前盖','后盖'].includes(part.role))return false;
    return !/mirror|spoiler|^wing(?:let|[._ -]?\d+)?$|rear[ _-]?wing|后视镜|尾翼/i.test(part.name||'');
  }
  // Area weighting avoids bias from dense stitching, lettering and vents.
  // Use all exterior panels, independent of the user's current paint mask.
  function cloud(parts){
    const count=parts.reduce((sum,p)=>sum+p.positions.length/3,0);
    const x=new Float64Array(count),y=new Float64Array(count),z=new Float64Array(count);
    const weight=new Float64Array(count);
    let n=0,total=0;
    for(const {positions:p,indices,ids} of parts){
      const I=indices||ids,w=new Float64Array(p.length/3);
      if(!I?.length)w.fill(1);
      else for(let j=0;j+2<I.length;j+=3){
        const a=3*I[j],b=3*I[j+1],c=3*I[j+2];
        const u=p[b]-p[a],v=p[b+1]-p[a+1],r=p[b+2]-p[a+2];
        const l=p[c]-p[a],m=p[c+1]-p[a+1],s=p[c+2]-p[a+2];
        const area=Math.sqrt((v*s-r*m)**2+(r*l-u*s)**2+(u*m-v*l)**2);
        if(!(area>0&&Number.isFinite(area)))continue;
        w[I[j]]+=area;w[I[j+1]]+=area;w[I[j+2]]+=area;
      }
      for(let i=0;i<w.length;i++){
        const j=3*i;
        if(w[i]&&Number.isFinite(p[j]+p[j+1]+p[j+2])){
          x[n]=p[j];y[n]=p[j+1];z[n]=p[j+2];
          total+=weight[n++]=w[i];
        }
      }
    }
    return {x,y,z,weight,n,total};
  }
  // Locate a weighted quantile in a few linear passes. Refining just the
  // occupied bin avoids sorting a large vertex buffer for every direction.
  function quantile(values,weights,n,rank){
    let lo=Infinity,hi=-Infinity;
    for(let i=0;i<n;i++){
      lo=Math.min(lo,values[i]);hi=Math.max(hi,values[i]);
    }
    const bins=512,mass=new Float64Array(bins);
    for(let pass=0;pass<6&&hi-lo>1e-7;pass++){
      mass.fill(0);
      const scale=bins/(hi-lo);
      for(let i=0;i<n;i++){
        const v=values[i];
        if(v>=lo&&v<=hi)mass[Math.min(bins-1,Math.floor((v-lo)*scale))]+=weights[i];
      }
      let j=0;
      for(;j<bins-1&&rank>mass[j];j++)rank-=mass[j];
      hi=lo+(j+1)/scale;lo+=j/scale;
    }
    return (lo+hi)*.5;
  }
  // Clip a monotone upper profile by measured supporting lines. Each
  // direction discards the outermost 0.2% of surface area independently.
  function profile(d,h,w,n,total,rise,run){
    const bins=128,mass=new Float64Array(bins*bins);
    for(let i=0;i<n;i++){
      const x=Math.round(clamp(d[i]/run)*(bins-1)),z=Math.round(clamp(h[i]/rise)*(bins-1));
      mass[z*bins+x]+=w[i];
    }
    const X=[],Z=[],W=[];
    for(let i=0;i<mass.length;i++)if(mass[i]){
      X.push((i%bins)*run/(bins-1));Z.push(Math.floor(i/bins)*rise/(bins-1));W.push(mass[i]);
    }
    const samples=new Float64Array(W.length);
    let points=[[0,rise],[run,rise],[run,0]];
    for(let k=1;k<16;k++){
      const a=Math.sin(k*Math.PI/32),b=Math.cos(k*Math.PI/32);
      for(let i=0;i<W.length;i++)samples[i]=a*X[i]+b*Z[i];
      const limit=Math.max(run*a,rise*b,quantile(samples,W,W.length,total*(1-trim)));
      const next=[points[0]];
      for(let i=1;i<points.length;i++){
        const [x,z]=points[i-1],[u,v]=points[i];
        const p=a*x+b*z-limit,q=a*u+b*v-limit;
        if((p>0)!==(q>0)){
          const t=p/(p-q);
          next.push([x+(u-x)*t,z+(v-z)*t]);
        }
        if(q<=0)next.push(points[i]);
      }
      points=next;
    }
    // Integrate the two components of the unit tangent independently.
    // On the measured contour their sum advances by exactly the arc length.
    // This extends the chart to recessed panels without casting view rays.
    const across=Array(steps+1).fill(0),down=across.slice();
    let shoulder=run;
    for(let i=1;i<points.length;i++){
      const [x,z]=points[i-1],[u,v]=points[i],dx=u-x,dz=z-v,len=Math.hypot(dx,dz);
      if(len<1e-9)continue;
      if(dz>=dx)shoulder=Math.min(shoulder,x);
      for(let j=1;j<=steps;j++){
        across[j]+=Math.max(0,Math.min(dx,run*j/steps-x))*dx/len;
        down[j]+=Math.max(0,Math.min(dz,rise*j/steps-rise+z))*dz/len;
      }
    }
    return {across,down,run,arc:across[steps]+down[steps],edge:Math.max(.74,shoulder/run)};
  }
  function fit(parts){
    const valid=parts.filter(p=>p?.positions?.length>=3);
    let body=valid.filter(shell);
    if(!body.length)body=valid.filter(p=>p.paintable===true||p.role==='后视镜');
    const {x,y,z,weight,n,total}=cloud(body);
    if(!n)return null;
    const bounds=data=>[quantile(data,weight,n,total*trim),quantile(data,weight,n,total*(1-trim))];
    const [x0,x1]=bounds(x),[y0,y1]=bounds(y),[z0,z1]=bounds(z);
    const cx=(x0+x1)/2,cy=(y0+y1)/2,rx=(x1-x0)/2,ry=(y1-y0)/2,rise=z1-z0;
    const eps=Math.max(rx,ry,rise)*1e-5+1e-7;
    if(rx<eps||ry<eps||rise<eps){
      // A single isolated flat door, bumper or bonnet still has two axes.
      const side=rx<eps,end=ry<eps;
      const width=(side?rise:2*rx)/use,length=(end?rise:2*ry)/use;
      if(width<eps||length<eps||side&&end)return null;
      return {flat:true,side,end,cx,cy,cz:(z0+z1)/2,width,length,centerV:.5};
    }
    for(let i=0;i<n;i++){x[i]=Math.abs(x[i]-cx);y[i]-=cy;z[i]-=z0}
    const side=profile(x,z,weight,n,total,rise,rx);
    const front=profile(y,z,weight,n,total,rise,ry);
    for(let i=0;i<n;i++)y[i]*=-1;
    const rear=profile(y,z,weight,n,total,rise,ry);
    const width=2*side.arc/use,length=(front.arc+rear.arc)/use;
    return {cx,cy,z1,rise,side,front,rear,width,length,centerV:margin+front.arc/length};
  }
  function sample(table,t){
    const f=clamp(t)*steps,j=Math.min(steps-1,Math.floor(f));
    return table[j]+(table[j+1]-table[j])*(f-j);
  }
  function travel(profile,d,drop,h,wrap){
    const t=d/profile.run;
    const a=sample(profile.across,t)+Math.max(0,d-profile.run)*.2;
    const b=sample(profile.down,drop/h)+Math.max(0,drop-h);
    return a+wrap*b;
  }
  function guard(t){
    // Soft gutter for small appendages outside the trimmed body.
    if(t<margin)return .004+.026*Math.exp((t-margin)/.026);
    if(t>1-margin)return .996-.026*Math.exp((1-margin-t)/.026);
    return t;
  }
  function uv(map,positions){
    if(!map)throw Error('没有可展开涂装的车身表面。');
    const out=new Float32Array(positions.length/3*2);
    const {cx,cy,width,length,centerV,side,rise}=map;
    for(let i=0,j=0;i<positions.length;i+=3,j+=2){
      const x=positions[i]-cx,y=positions[i+1]-cy,z=positions[i+2];
      if(!Number.isFinite(x+y+z))throw Error('涂装表面坐标无效。');
      if(map.flat){
        out[j]=guard(.5+(side?map.cz-z:x)/width);
        out[j+1]=guard(.5-(map.end?z-map.cz:y)/length);
        continue;
      }
      const end=y>=0?map.front:map.rear,dx=Math.abs(x),dy=Math.abs(y),drop=map.z1-z;
      const a=dx/side.run,b=dy/end.run;
      // Keep the roof centre and middle door stations straight. Only the
      // measured shoulders turn down onto the flanks and bumper returns.
      const flank=ease(a,.26,.72+.18*side.edge);
      const tip=ease(b,end.edge*.6,end.edge);
      // Split the corner between both turns. A coarse boxy car can have a
      // whole side defined by just four vertices at the bumper corners.
      const u=travel(side,dx,drop,rise,flank/(1+tip));
      const v=travel(end,dy,drop,rise,tip/(1+flank));
      out[j]=guard(.5+Math.sign(x)*u/width);
      out[j+1]=guard(centerV-Math.sign(y)*v/length);
    }
    return out;
  }
  C.surfaceMap={fit,uv};
})();
