// Test-only front-engine GT and mid-engine track coupe. Coordinates are metres,
// +Y up and +Z forward. Both use exactly the normal import/edit/export path.
(() => {
  "use strict";
  const demo = globalThis.VW.demo;
  const {sin,cos,abs,max,min,sqrt,pow,exp} = Math;
  const {mix,between,tau} = demo;
  const clamp = v=>max(0,min(1,v));
  const smooth = v=>clamp(v)**2*(3-2*clamp(v));
  const bell = v=>exp(-v*v);
  const sides = [-1,1];
  const sideName = s=>s>0?"左":"右";
  const wheelZ = 1.354, tire=.344, radius=.385, front=2.275, rear=-2.244;
  function palette(gt) {
    return {
      "车漆": [gt?"#1357b9":"#ff5019",.4,.23],
      "磨砂碳纤": ["#171c23",.28,.43], "亮黑饰板":["#12171e",.44,.20],
      "格栅深处":["#080a0e",.05,.83], "隔热玻璃":["#172634",.25,.12,0,.76],
      "灯组外壳":["#0c1727",.27,.18], "日间行车灯":["#c2eeff",.13,.17,.8],
      "尾灯":["#ea122d",.27,.18,.54], "轮胎":["#1d2025",.01,.8],
      "锻造轮辋":[gt?"#b9c8d2":"#727982",.75,.27], "高光切边":["#d5dde2",.72,.2],
      "金属刹车盘":["#525966",.72,.39], "刹车卡钳":[gt?"#ffb721":"#ee3822",.32,.29],
      "珐琅":["#ffc557",.54,.24], "座椅":["#484e56",.03,.72]
    };
  }
  function wheels(b,gt) {
    for (const s of sides) for (const f of sides) {
      const name=sideName(s)+(f>0?"前":"后");
      const rubber=[name+"轮胎","轮胎","车轮"], alloy=[name+"轮辋","锻造轮辋","车轮"];
      const face=[name+"切削面","高光切边","车轮"], dark=[name+"内筒","磨砂碳纤","车轮"];
      const disc=[name+"制动盘","金属刹车盘","车轮"], holes=[name+"散热孔","格栅深处","车轮"];
      const p=(depth,r,t)=>[s*(.834+depth),tire+r*sin(t),f*wheelZ+r*cos(t)];
      function ring(mat,path,segments=56) {
        for(let n=1;n<path.length;n++) {
          const [d0,r0]=path[n-1],[d1,r1]=path[n];
          // The profile runs from the inboard bead over the tread to
          // the outside face. Mirroring X reverses the winding.
          b.grid(mat,segments,1,(u,v)=>p(mix(d0,d1,v),mix(r0,r1,v),u*tau),s>0);
        }
      }
      ring(rubber, [[-.129,.265],[-.137,.313],[-.119,.34],[-.094,tire],[.089,tire],[.108,.341],
        [.124,.33],[.133,.31],[.136,.287],[.131,.258]]);
      ring(rubber,[[.134,.295],[.137,.291],[.134,.287]]);
      ring(dark,[[-.105,.258],[.13,.258],[.13,.241],[-.088,.241],[-.088,0]]);
      ring(alloy,[[.13,.275],[.139,.26],[.139,.251],[.111,.241]]);
      ring(face,[[.139,.259],[.141,.255]]);
      ring(disc,[[.079,.21],[.08,.201],[.08,.088],[.093,.066],[.093,0]]);
      ring(dark,[[.12,.06],[.128,.052],[.128,0]]);
      ring(alloy,[[.129,.053],[.136,.04],[.136,.024]]);
      ring(face,[[.138,.022],[.139,.017]]);
      const count=gt?7:5;
      for(let k=0;k<count;k++) {
        const angle=k*tau/count;
        for (const branch of sides) {
          function spoke(t,u,d) {
            const r=mix(.044,.255,t), w=mix(.015,.012,t);
            const rotation=angle + branch*(.027+.18*t*t) + (gt?.035:.117)*sin(t*Math.PI);
            return p(d-.023*sin(t*Math.PI),r,rotation+u*w/r);
          }
          b.grid(alloy,9,2,(t,u)=>spoke(t,2*u-1,.136),[s,0,0]);
          b.grid(face,9,1,(t,u)=>spoke(t,-1+u*.26,.137),[s,0,0]);
          for(const edge of sides) b.grid(dark,9,1,(t,u)=>spoke(t,edge,.136-.027*u));
        }
        b.oval(dark,p(.136,.036,angle),[.005,.008,.008],6);
      }
      for (let k=0;k<36;k++) {
        const a=tau*k/36;
        b.grid(holes,5,1,(u,v)=>p(.081,.183+.005*v*cos(tau*u),a+.029*v*sin(tau*u)),[s,0,0]);
      }
      b.oval([name+"卡钳","刹车卡钳","车轮"],p(.086,.181,3.13),[.024,.098,.042]);
    }
  }
  // Smooth cross sections interpolate a beltline, a centre spine and two
  // shoulder ridges. Actual openings in the flank trace both wheel arches.
  function shell(b,gt) {
    const w = z=>.938+.07*bell((z-1.32)/.58)+.091*bell((z+1.32)/.62)
      -.057*smooth((z-1.72)/.55)-.058*smooth((-z-1.86)/.4);
    const center = z=>.727+(gt?.042:0)+.085*smooth(-z+.45)-.205*smooth((z-.89)/1.47)
      -.063*smooth((-z-1.75)/.59);
    const crown=z=>.775+(gt?.022:0)+.071*bell((z+1.29)/.62)+.048*bell((z-1.39)/.54)
      -.225*smooth((z-1.62)/.72)-.057*smooth((-z-1.85)/.61);
    const endZ=(u,z)=>z-.244*pow(abs(u),3)*smooth((z-1.74)/.535)+.138*pow(abs(u),3)*smooth((-z-1.82)/.424);
    const top=(u,z)=>{
      const a=abs(u), y=mix(center(z),crown(z),smooth((a-.2)/.69));
      const ridge=bell((a-.705)/.069)*smooth((z-.36)/.58)*.024;
      return [u*w(z),y+.009*(1-u*u)+ridge-.045*smooth((a-.902)/.098),endZ(u,z)];
    };
    const arch=z=>{
      const d=abs(abs(z)-wheelZ);
      return d<radius?tire+sqrt(max(0,radius*radius-d*d)):mix(tire,.14,smooth((d-radius)/.043));
    };
    function side(s,z,t) {
      const edge=top(s,z), mid=bell((abs(z)-wheelZ)/.58);
      const flare=.023*sin(Math.PI*2*t)-.06*(1-mid)*t-.033*pow(t,3);
      const sculpt=bell((t-.52)/.215)*bell((z+.22)/.91)*(gt?.039:.075);
      return [edge[0]+s*(flare-sculpt),mix(edge[1],arch(z),t),edge[2]];
    }
    function bottom(s,z) {return side(s,z,1);}
    function lifted(p,d=.003) {return [p[0],p[1]+d,p[2]];}
    for (const [name,role,a,c] of [
      ["尾部盖板","后盖",rear,-1.51],["车身上围","车身",-1.51,-1.12],
      ["车身上围","车身",.683,.852],["前舱盖","前盖",.852,front]
    ]) b.grid([name,"车漆",role],56,30,(u,v)=>top(u*2-1,mix(a,c,v)),[0,1,0]);
    for(const s of sides) {
      const n=sideName(s);
      b.grid(["车身上围","车漆","车身"],13,31,(u,v)=>top(s*mix(.72,1,u),mix(-1.12,.683,v)),[0,1,0]);
      const trim=[n+"门缝","格栅深处","车门"];
      const doorMin=-.704,doorMax=.803;
      for(const [name,role,a,c] of [
        ["后翼子板","车身",rear,doorMin],["车门","车门",doorMin,doorMax],["前翼子板","车身",doorMax,front]
      ]) b.grid([n+name,"车漆",role],name==="车门"?35:104,11,(u,v)=>side(s,mix(a,c,u),v),[s,0,0]);
      for (const f of sides) {
        const lip=[n+(f>0?"前":"后")+"轮眉","车漆","车身"];
        const cavity=[n+(f>0?"前":"后")+"轮拱","格栅深处","底盘"];
        const arc = t=>bottom(s,f*wheelZ+radius*cos(t*Math.PI));
        b.grid(cavity,48,1,(u,v)=>{
          const [x,y,z]=arc(u);
          return [x-s*v*.32,y,z];
        },[0,-1,0]);
        b.tube(lip,54,arc,.011,[1,0,0]);
        const cut=t=>{
          const p=side(s,f>0?doorMax:doorMin,t); p[0]+=s*.003; return p;
        };
        b.tube(trim,20,cut,.004,[0,0,1]);
      }
      b.tube(trim,17,t=>lifted(top(s*mix(.56,.92,t),.852),.002),.004);
      b.tube(trim,36,t=>lifted(top(s*mix(.39,.59,t),mix(2.122,.852,t)),.002),.003);
      b.tube(trim,30,t=>lifted(top(s*mix(0,.39,t),2.122),.002),.003);
      b.tube([n+"侧裙","磨砂碳纤","车身"],24,t=>{
        const p=bottom(s,mix(-.947,.947,t));p[0]+=s*.02;return p;
      },.036);
      const handle=side(s,-.51,.185);
      b.oval([n+"门把手","亮黑饰板","车门"],[handle[0],handle[1],handle[2]],[.01,.014,.092]);
      const vent=[n+"侧进气口","格栅深处","车身"];
      b.grid(vent,21,6,(u,v)=>{
        const t=mix(.18,.8,u), z=gt?mix(.89,.65,u)+v*.095:mix(-.82,-.54,u)+v*(.22-.13*u);
        const p=side(s,z,t);
        p[0]+=s*.006;return p;
      },[s,0,0]);
      if(!gt) for(let k=0;k<4;k++) {
        b.tube([n+"前盖导风槽","磨砂碳纤","前盖"],7,t=>lifted(top(s*(.386+.143*t),1.12+.063*k+.04*t)),.014);
      }
    }
    b.quad(["平整底板","磨砂碳纤","底盘"],[-.78,.137,-2],[.78,.137,-2],[.78,.137,2],[-.78,.137,2],[0,-1,0]);
    for(const dir of sides) {
      const z=dir>0?front:rear;
      b.grid([dir>0?"前保险杠":"后保险杠","车漆","车身"],60,12,(u,v)=>{
        const x=u*2-1, p=top(x,z), edge=side(1,z,v);
        return [x*edge[0],mix(p[1],.14,v),p[2]];
      },[0,0,dir]);
    }
    return {top,endZ,w,lifted,side};
  }
  function cabin(b,gt,{top,lifted}) {
    const y=gt?1.266:1.183;
    const z0=gt?-.762:-.662, z1=gt?.176:.246;
    const nose=gt?.93:1.047, tail=gt?-1.84:-1.564;
    const half=gt?.618:.588;
    const roof=(u,v)=>[u*(half+.025*sin(v*Math.PI)),
      y+.028*sin(v*Math.PI)-.044*u*u,mix(z0,z1,v)+.083*u*u*(1-2*v)];
    b.grid(["车顶","车漆","车身"],36,20,(u,v)=>roof(2*u-1,v),[0,1,0]);
    function glass(u,v,front) {
      const base=lifted(top(u*.805,front?nose-.196*u*u:tail+.29*u*u),.011);
      const p=between(base,roof(u,front?1:0),v);
      p[1]+=(front?.047:.029)*sin(Math.PI*v);
      return p;
    }
    for(const front of [true,false]) {
      const g=(u,v)=>glass(2*u-1,v,front), n=front?"前":"后";
      b.grid([n+"挡风玻璃","隔热玻璃","玻璃"],32,18,g,[0,1,0]);
      b.tube([n+"挡风玻璃密封条","亮黑饰板","玻璃"],36,t=>g(t,0),.014);
    }
    for(const s of sides) {
      const n=sideName(s), seal=[n+"车窗框","亮黑饰板","玻璃"];
      const side=(u,v)=>{
        const a=glass(s,v,false), c=glass(s,v,true);
        const p=between(a,c,u), z=mix(tail+.29,nose-.196,u);
        const lower=lifted(top(s*.805,z),.011), upper=roof(s,u);
        p[1]+=mix(lower[1]-mix(glass(s,0,false)[1],glass(s,0,true)[1],u),upper[1]-(y-.044),v);
        p[0]=mix(lower[0],upper[0],v)+s*.043*sin(Math.PI*v)*sin(Math.PI*u);
        return p;
      };
      const cut=v=>mix(gt?.22:.192,.04,v);
      b.grid([n+"侧窗","隔热玻璃","玻璃"],29,14,(u,v)=>side(mix(cut(v),1,u),v),[s,0,0]);
      b.grid([n+"后立柱","车漆","车身"],11,12,(u,v)=>side(u*cut(v),v),[s,0,0]);
      b.tube([n+"前立柱","车漆","车身"],20,t=>glass(s,t,true),.03,[1,0,0]);
      b.tube([n+"车顶边梁","车漆","车身"],20,t=>roof(s,t),.023);
      b.tube(seal,24,t=>side(mix(cut(0),1,t),0),.014);
      b.tube(seal,14,t=>side(cut(t),t),.012,[1,0,0]);
      b.tube(seal,14,t=>side(mix(.39,.24,t),t),.017,[1,0,0]);
      b.tube([n+"后立柱外沿","车漆","车身"],18,t=>glass(s,t,false),.028,[1,0,0]);
      b.beam([n+"镜座","亮黑饰板","后视镜"],[s*.82,.777,.617],[s*1.032,.846,.561],.021);
      b.oval([n+"后视镜壳","车漆","后视镜"],[s*1.061,.867,.564],[.134,.056,.069]);
      b.oval([n+"镜片","高光切边","后视镜"],[s*1.061,.867,.523],[.105,.044,.039]);
    }
  }
  function cockpit(b) {
    const inner=["座舱内壁","磨砂碳纤","内饰"];
    for(const s of sides) {
      const n=sideName(s), seat=[n+"运动座椅","座椅","内饰"];
      const x=.368*s;
      b.oval(seat,[x,.359,-.193],[.24,.067,.274]);
      b.oval(seat,[x,.614,-.437],[.228,.316,.093]);
      b.oval([n+"座椅头枕","座椅","内饰"],[x,.938,-.472],[.134,.12,.087]);
      for(const t of sides) b.oval(seat,[x+.179*t,.624,-.347],[.059,.245,.082]);
      b.quad(inner,[s*.727,.16,-1.13],[s*.727,.16,.69],[s*.69,.74,.69],[s*.69,.74,-1.13],[-s,0,0]);
      b.quad(inner,[-.709,.16,.69*s],[.709,.16,.69*s],[.709,.76,.69*s],[-.709,.76,.69*s],[0,0,-s]);
    }
    b.oval(["仪表台","磨砂碳纤","内饰"],[0,.684,.542],[.708,.095,.226],22);
    b.oval(["中控台","亮黑饰板","内饰"],[0,.406,.03],[.137,.114,.525]);
    const wheel=["方向盘","亮黑饰板","内饰"], logo=["方向盘标","珐琅","车标"];
    const edge=t=>[.367+.17*cos(tau*t),.706+.16*sin(tau*t),.235+.048*sin(tau*t)];
    b.tube(wheel,36,edge,.017,[0,0,1]);
    for(const t of [0,.5,.75]) b.beam(wheel,[.367,.706,.235],edge(t),.022);
    b.oval(wheel,[.367,.706,.235],[.065,.055,.031]);
    b.oval(logo,[.367,.706,.203],[.017,.017,.004]);
  }
  function fascia(b,gt,{top,endZ,w,lifted,side}) {
    const panel=(x,y,d=0,dir=1)=>{
      const z=dir>0?front:rear;
      return [x,y,endZ(x/w(z),z)+d*dir];
    };
    const black=["前部格栅","格栅深处","车身"], blades=["格栅鳍片","磨砂碳纤","车身"];
    const lower=(x,v)=>panel(x*(gt?.567:.475)*(gt?1-.17*v:1+.194*v),mix(.202,gt?.432:.387,v)-.024*x*x,.012);
    b.grid(black,36,3,(u,v)=>lower(2*u-1,v),[0,0,1]);
    for(let i=0;i<17;i++) b.tube(blades,3,v=>lower((i-8)/8,v),.006);
    if(gt) for(const v of [0,1]) b.tube(["进气口镀铬边","高光切边","车身"],30,u=>lower(2*u-1,v),.01);
    for(const s of sides) {
      const n=sideName(s);
      const intake=(u,v)=>panel(s*mix(.6+.052*v,.826-.01*v,u),.196+v*(.168+.058*u),.018);
      b.grid(black,12,2,intake,[0,0,1]);
      for(let k=0;k<3;k++) b.tube(blades,6,t=>intake(t,.19+.29*k),.012);
      const lamp=(u,v,extra=.008)=>{
        const x=mix(gt?.435:.393,.946,u);
        const z=front-.046-.269*pow(u,1.82)-v*(.076+.101*u);
        return lifted(top(x*s,z),extra);
      };
      b.grid([n+"大灯总成","灯组外壳","车灯"],26,7,lamp,[0,1,0]);
      const led=[n+"日行灯","日间行车灯","车灯"];
      b.tube(led,25,t=>lamp(.045+.883*t,.16,.016),.011);
      if(!gt) b.tube(led,7,t=>lamp(.93,.14+.68*t,.016),.011,[1,0,0]);
      for(const u of [.27,.47,.67]) {
        b.oval([n+"投射透镜","高光切边","车灯"],lamp(u,.61,.019),[.04,.014,.027],10);
      }
      b.tube(led,23,t=>panel(s*(.43+.361*t),.488+.036*t,.012),.011);
      const back=(t,v)=>panel(s*(.066+.789*t),.606+.037*t+.099*v,.015,-1);
      b.grid([n+"尾灯框","灯组外壳","车灯"],21,3,back,[0,0,-1]);
      for(const v of [.25,.68]) b.tube([n+"尾灯","尾灯","车灯"],24,t=>back(.035+.941*t,v),.012);
      const pipe=[n+"尾嘴","高光切边","车身"];
      b.grid(pipe,24,1,(u,v)=>panel(s*.626+.105*cos(tau*u),.251+.052*sin(tau*u),.055*v,-1));
      b.grid(["排气内壁","格栅深处","车身"],24,1,(u,v)=>panel(s*.626+.102*v*cos(tau*u),.251+.05*v*sin(tau*u),.05,-1),[0,0,-1]);
    }
    for (const f of sides) {
      const lip=[f>0?"前唇":"后扩散器","磨砂碳纤","车身"];
      const shape=(x,v)=>f>0?panel(x*.919,.122+.053*v,.067-.048*v):panel(x*.91,.128+.179*v,.023,-1);
      b.grid(lip,44,3,(u,v)=>shape(u*2-1,v),[0,0,f]);
      for(const s of sides) {
        const tip=(t,v)=>[s*(.956-.036*v),.119+.047*v,f*1.82];
        const anchor=(t,v)=>[s*(.917-.025*v),.126+.051*v,f*1.82];
        b.grid(lip,16,3,(u,v)=>between(shape(s,v),tip(u,v),u),[s,0,0]);
        b.grid(lip,16,2,(u,v)=>between(between(shape(s,1),tip(u,1),u),
          between(side(s,f>0?front:rear,.85),anchor(u,1),u),v),[0,1,0]);
      }
    }
    for(let i=-3;i<=3;i++) b.beam(["尾部导流板","亮黑饰板","车身"],panel(.151*i,.14,.024,-1),panel(.151*i,.25,.024,-1),.014);
    b.grid(["前标","珐琅","车标"],12,3,(u,v)=>lifted(top((2*u-1)*(.012+.035*v),2.153-.09*v),.008),[0,1,0]);
    for(const s of sides) b.beam(["前标饰线","亮黑饰板","车标"],lifted(top(0,2.13),.012),lifted(top(.028*s,2.085),.012),.005);
    b.grid(["尾部车牌","高光切边","车牌"],6,1,(u,v)=>panel(.44*u-.22,.354+.112*v,.024,-1),[0,0,-1]);
    if(!gt) {
      const blade=["尾翼","磨砂碳纤","车身"];
      for (const s of sides) {
        b.beam(["尾翼立柱","磨砂碳纤","车身"],[s*.534,.746,-1.873],[s*.534,1.01,-2.001],.027);
        const x=s*.968;
        b.quad(["尾翼端板","车漆","车身"],[x,.942,-1.845],[x,.968,-2.139],[x,1.109,-2.17],[x,1.05,-1.856],[s,0,0]);
      }
      b.grid(blade,32,7,(u,v)=>[(u*2-1)*.973,1.002+.069*v-.026*sin(v*Math.PI)+.023*(u*2-1)**2,-1.86-.275*v],[0,1,0]);
      b.tube(blade,24,t=>[(2*t-1)*.973,1.002+.023*(2*t-1)**2,-1.86],.015);
      for(let i=0;i<4;i++) b.tube(["发动机盖百叶","亮黑饰板","后盖"],19,t=>lifted(top(.98*t-.49,-1.59-i*.068),.013),.011);
    }
  }
  demo.create = function create(variant="replace",finish) {
    const gt = variant==="addon";
    const paints=palette(gt);
    if(/^#[0-9a-f]{6}$/i.test(finish))paints["车漆"][0]=finish;
    const b=new demo.Builder(gt?"Fixture B":"Fixture A",paints);
    const surfaces=shell(b,gt);
    cabin(b,gt,surfaces);
    cockpit(b);
    fascia(b,gt,surfaces);
    wheels(b,gt);
    return b.finish();
  };
})();
