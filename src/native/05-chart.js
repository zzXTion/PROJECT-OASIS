// UV coordinates use the image's top-left origin. Never wrap an out-of-tile
// vertex back onto the reference image. Only the canvas is changed.
(() => {
  'use strict';
  const native = globalThis.VW.native;
  const {check} = native.fragment;
  const X = 38, Y = 38, size = 456;

  function grid(ctx, image) {
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0,0,512,512);
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(X,Y,size,size);
    if (image) {
      ctx.globalAlpha = .70;
      ctx.drawImage(image,X,Y,size,size);
      ctx.globalAlpha = 1;
    } else {
      ctx.fillStyle = '#edf0f4';
      const step = size/8;
      for (let i=0; i<8; i++) {
        for (let j=i%2; j<8; j+=2) ctx.fillRect(X+i*step,Y+j*step,step,step);
      }
    }
    ctx.beginPath();
    ctx.strokeStyle = 'rgba(37,59,78,.16)';
    ctx.lineWidth = 1;
    for (let i=1; i<8; i++) {
      const d = i*size/8;
      ctx.moveTo(X+d,Y); ctx.lineTo(X+d,Y+size);
      ctx.moveTo(X,Y+d); ctx.lineTo(X+size,Y+d);
    }
    ctx.stroke();
    ctx.beginPath();
    ctx.strokeStyle = 'rgba(37,59,78,.43)';
    ctx.setLineDash([8,7]);
    ctx.lineWidth = 1.5;
    ctx.moveTo(X+size/2,Y); ctx.lineTo(X+size/2,Y+size);
    ctx.moveTo(X,Y+size/2); ctx.lineTo(X+size,Y+size/2);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.strokeStyle = '#adb9c4';
    ctx.strokeRect(X,Y,size,size);
    ctx.font = '500 23px "Segoe UI", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#536172';
    ctx.fillText('0',X,18);
    ctx.fillText('U →',X+size/2,18);
    ctx.fillText('1',X+size,18);
    ctx.fillText('V',17,Y+size/2-12);
    ctx.fillText('↓',17,Y+size/2+12);
    ctx.fillText('1',17,Y+size);
  }

  function mesh(ctx,uv,indices,du,dv) {
    const visited = new Uint8Array(uv.length/2);
    const points = new Float64Array(uv.length);
    let vertices=0, outside=0, collapsed=0;
    let minU=Infinity, minV=Infinity, maxU=-Infinity, maxV=-Infinity;
    for (const id of indices) {
      if (visited[id]) continue;
      visited[id] = 1;
      vertices++;
      const u=uv[2*id]+du, v=uv[2*id+1]+dv;
      minU=Math.min(minU,u); minV=Math.min(minV,v);
      maxU=Math.max(maxU,u); maxV=Math.max(maxV,v);
      if (u<0 || v<0 || u>1 || v>1) outside++;
      points[2*id]=X+size*u;
      points[2*id+1]=Y+size*v;
    }
    ctx.save();
    ctx.beginPath(); ctx.rect(X,Y,size,size); ctx.clip();
    ctx.beginPath();
    ctx.lineWidth=1.35;
    ctx.strokeStyle='rgba(16,91,148,.84)';
    const edges = new Set(), dots = new Set();
    function edge(i,j) {
      const a=2*i,b=2*j;
      const x=points[a],y=points[a+1],u=points[b],v=points[b+1];
      if ((x<X && u<X) || (y<Y && v<Y) || (x>X+size && u>X+size) || (y>Y+size && v>Y+size)) return;
      // Shared and coincident edges are common. Keep single-pixel islands
      // visible even if an entire group is sampling one flat color swatch.
      if (Math.abs(x-u)+Math.abs(y-v) < .5) {
        if (x>=X && x<=X+size && y>=Y && y<=Y+size) dots.add(Math.round(y)*512+Math.round(x));
        return;
      }
      const key = i<j ? i*65536+j : j*65536+i;
      if (edges.has(key)) return;
      edges.add(key);
      ctx.moveTo(x,y); ctx.lineTo(u,v);
      if (edges.size%2048===0) { ctx.stroke(); ctx.beginPath(); }
    }
    for (let i=0; i<indices.length; i+=3) {
      const a=indices[i], b=indices[i+1], c=indices[i+2];
      const ax=points[a*2], ay=points[a*2+1];
      const area=(points[2*b]-ax)*(points[2*c+1]-ay)-(points[2*b+1]-ay)*(points[2*c]-ax);
      if (Math.abs(area)<1e-8) collapsed++;
      edge(a,b); edge(b,c); edge(c,a);
    }
    ctx.stroke();
    ctx.fillStyle='#155988';
    const r = dots.size <= 12 ? 4 : 1;
    for (const dot of dots) ctx.fillRect(dot%512-r,Math.floor(dot/512)-r,2*r,2*r);
    ctx.restore();

    // Highlight only the affected sides; intentional wrapping is legal.
    ctx.fillStyle='#cd431f';
    if (minU<0) ctx.fillRect(X-5,Y,5,size);
    if (minV<0) ctx.fillRect(X,Y-5,size,5);
    if (maxU>1) ctx.fillRect(X+size,Y,5,size);
    if (maxV>1) ctx.fillRect(X,Y+size,size,5);
    return {vertices,triangles:indices.length/3,outside,collapsed,bounds:[minU,minV,maxU,maxV]};
  }

  native.paintChart = function paintChart(canvas,buffer,{draw,channel,du=0,dv=0,background=null}) {
    check(Number.isFinite(du) && Number.isFinite(dv) && Math.abs(du)<=1 && Math.abs(dv)<=1,
          '预览偏移应在 -1 到 1 之间。');
    if (background) check(background.complete && background.naturalWidth && background.naturalHeight,
                          '请等待参考图片加载完成。');
    const ctx=canvas.getContext('2d');
    check(ctx && canvas.width && canvas.height, '无法创建纹理预览。');
    const {uv,indices} = native.uv(buffer,{draw,channel});
    ctx.save();
    try {
      ctx.setTransform(canvas.width/512,0,0,canvas.height/512,0,0);
      grid(ctx,background);
      const summary=mesh(ctx,uv,indices,du,dv);
      canvas.setAttribute('aria-label','绘制组 '+draw+'，UV '+channel+'，已引用 '+summary.vertices+
        ' 个顶点，其中 '+summary.outside+' 个超出参考图。');
      return {...summary,hasImage:!!background};
    } finally {
      ctx.restore();
    }
  };
})();
