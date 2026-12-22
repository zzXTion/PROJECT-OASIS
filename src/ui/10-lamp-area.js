// Draw on the same CSS pixel grid used by the visible-face cutter.
(()=>{
  'use strict';
  const V=globalThis.VW;
  V.ui.drawLampArea=({surface,canvas,commit,cancel,toolbar})=>{
    const layer=document.createElement('canvas'),w=canvas.clientWidth,h=canvas.clientHeight;
    layer.className='nv-lamp-draw';
    layer.width=w;layer.height=h;
    const ctx=layer.getContext('2d'),raster=surface.project(),view=surface.direction();
    const points=[];
    let down,drag;
    function draw(cursor){
      ctx.clearRect(0,0,w,h);
      const path=drag||points;
      toolbar(points.length);
      if(!path.length)return;
      ctx.lineWidth=2;ctx.strokeStyle='#ffb84a';ctx.fillStyle='rgba(255,164,47,.32)';
      ctx.beginPath();
      for(const p of path)ctx.lineTo(...p);
      if(cursor&&!drag)ctx.lineTo(...cursor);
      ctx.closePath();ctx.fill();ctx.stroke();
      ctx.fillStyle='#fff';
      for(const p of path){ctx.beginPath();ctx.arc(...p,3.5,0,2*Math.PI);ctx.fill();ctx.stroke()}
    }
    function apply(){
      if(points.length<3)return;
      try{
        if(w!==canvas.clientWidth||h!==canvas.clientHeight||surface.project()!==raster){cancel();return}
        commit(raster.cut(points),view);
      }catch(e){V.ui.toast(V.i18n?.text?.(e.message)??e.message,true)}
    }
    const undo=()=>{points.pop();draw()};
    function keys(e){
      if(e.key==='Escape')cancel();
      else if(e.key==='Enter')apply();
      else if(e.key==='Backspace'||(e.ctrlKey&&e.key.toLowerCase()==='z'))undo();
      else return;
      e.preventDefault();e.stopPropagation();
    }
    function xy(e){
      const rect=layer.getBoundingClientRect();
      return [Math.max(0,Math.min(w,(e.clientX-rect.left)*w/rect.width)),
        Math.max(0,Math.min(h,(e.clientY-rect.top)*h/rect.height))];
    }
    function move(e){
      const p=xy(e);
      if(!points.length&&down){
        const [x,y]=down;
        drag=Math.abs(x-p[0])>3&&Math.abs(y-p[1])>3?[down,[p[0],y],p,[x,p[1]]]:null;
      }
      draw(p);
    }
    layer.onpointerdown=e=>{
      if(!e.isPrimary||e.button!==0)return;
      e.preventDefault();layer.setPointerCapture(e.pointerId);down=xy(e);
    };
    layer.onpointermove=e=>{if(e.isPrimary)move(e)};
    layer.onpointercancel=()=>{down=drag=null;draw()};
    layer.onpointerup=e=>{
      if(!down||!e.isPrimary||e.button!==0)return;
      const p=xy(e),near=q=>q&&Math.hypot(p[0]-q[0],p[1]-q[1])<4;
      move(e);down=null;
      if(drag){points.push(...drag);drag=null;draw();apply();return}
      if(points.length>=3&&near(points[0])){apply();return}
      if(points.length<32&&!near(points.at(-1)))points.push(p);
      draw();
    };
    layer.ondblclick=apply;
    layer.oncontextmenu=e=>{e.preventDefault();undo()};
    layer.onwheel=e=>e.preventDefault();
    canvas.parentElement.append(layer);draw();
    document.addEventListener('keydown',keys,true);
    return {undo,apply,dispose(){layer.remove();document.removeEventListener('keydown',keys,true)}};
  };
})();
