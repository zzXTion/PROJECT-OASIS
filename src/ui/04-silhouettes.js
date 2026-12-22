// Offline index illustrations. All shapes use the same 240 × 112 artboard.
(() => {
  "use strict";
  const V=globalThis.VW ||= {}, ui=V.ui ||= {};
  const ink="#182639", dark="#0b1523", rim="#acbfce", light="#e8f5fb", red="#fc4a42", gold="#ffbf4d";
  const paint=["#3476bb","#bd3d34","#28838b","#455e7c","#ac7544","#467fa5","#a6b7c4","#b65735","#31726b","#745a80","#4b568c","#a49377"];
  const profiles={
    // Roof line, side glazing, glazing dividers, lower door edges, front/rear hubs, radius.
    "超级跑车":[
      "M11 75L15 65Q28 58 67 52L100 36Q107 33 130 34Q143 34 174 47L224 48L222 70L211 78L24 80Z",
      "M76 52L102 38Q111 36 129 37Q142 37 158 47L130 50Z",
      "M129 36L136 50","M84 52L79 60L86 74H130L151 51",51,185,17],
    "跑车":[
      "M13 75L15 62Q26 55 76 50Q102 30 119 30L140 30Q157 31 181 45L213 49L222 56L220 75L201 79L25 80Z",
      "M81 50Q104 33 119 33H138Q151 33 169 46L134 49Z",
      "M133 32L136 50","M84 50L80 62L84 75H139L146 48",51,186,17],
    "双门轿跑":[
      "M16 77L18 56L31 51L73 47L98 31Q103 28 117 28H141Q151 28 177 44L212 47L218 53V73L205 79H25Z",
      "M79 47L102 32Q115 30 140 31Q151 31 165 44L139 46Z",
      "M132 30L136 47","M82 47L78 53V71L84 75H140L146 46",53,182,16],
    "肌肉车":[
      "M12 76L13 52L21 49L84 47L107 30Q110 28 141 28L185 44L225 43L224 67L217 78H23Z",
      "M90 47L110 31H139L168 44L149 46Z",
      "M134 30L140 46","M91 47L86 55L88 75H146L152 46",49,185,17],
    "轿车":[
      "M12 73L14 56Q18 50 67 48L91 31Q98 27 111 27H142Q153 27 177 44L214 48L221 58L219 75L208 79H26Z",
      "M73 48L95 33Q102 30 112 30H142Q153 30 168 44L126 47Z",
      "M119 29L121 47M150 31L157 45","M76 48L73 53L78 75H150L162 48M121 47L119 75",49,184,16],
    "SUV":[
      "M15 73L18 47L28 42L64 40L87 23Q94 20 110 20H193L208 24L217 48L220 73L207 78H25Z",
      "M71 41L92 24Q107 22 194 24L202 40L153 43Z",
      "M116 23L117 43M155 23L158 43","M73 42L69 49L73 72H154L166 43M117 43L118 72",51,183,19],
    "皮卡":[
      "M8 70L10 48L20 41L62 39L81 22L137 22L147 39H228V69L213 75H16Z",
      "M69 39L84 25H134L141 39Z",
      "M108 24V40","M72 40L68 48L72 70H139L142 40M108 40V70M147 39V73",47,188,19],
    "越野车":[
      "M16 60L20 44L76 43L91 20H149L178 39L217 44L223 58L211 66H30Z",
      "M82 43L94 24H146L169 40Z",
      "M111 23L115 43M144 24L151 42","M83 43L86 63H139L147 42",49,188,23],
    "厢型车":[
      "M17 76L19 51L38 42L56 21Q60 15 79 15H207L215 21L220 75L210 80H27Z",
      "M43 42L61 20H93V42Z M101 20H203L207 42H101Z",
      "M152 20V42","M43 43L35 50V54M98 19V75H153V44M99 75H71",50,185,16]
  };
  const repeat=(n,fn)=>Array.from({length:n},(_,i)=>fn(i)).join("");
  const path=(d,fill,stroke,width=1)=>'<path d="'+d+'" fill="'+fill+'"'+(stroke?' stroke="'+stroke+'" stroke-width="'+width+'"':'')+'/>';
  const line=(d,color=ink,w=1)=>path(d,"none",color,w);
  const rect=(x,y,w,h,color,r=1)=>'<rect x="'+x+'" y="'+y+'" width="'+w+'" height="'+h+'" rx="'+r+'" fill="'+color+'"/>';
  const disk=(x,y,r,f,c,w=1)=>'<circle cx="'+x+'" cy="'+y+'" r="'+r+'" fill="'+f+'"'+(c?' stroke="'+c+'" stroke-width="'+w+'"':'')+'/>';
  const group=(transform,s)=>'<g transform="'+transform+'">'+s+'</g>';
  const gradient=(id,stops)=>'<linearGradient id="'+id+'" x2="0" y2="1">'+
    stops.map(([n,c])=>'<stop offset="'+n+'%" stop-color="'+c+'"/>').join("")+'</linearGradient>';
  let instance=0;

  function silhouette(item={}) {
    const id=String(item.id||""), category=item.category, year=Number(item.year)||2000;
    let seed=year;
    for(const c of id) seed=(Math.imul(seed,31)+c.charCodeAt(0))>>>0;
    // SVG fragment identifiers share the host document's namespace, including
    // when the same vehicle is shown in the results and the current selection.
    const prefix="vwSide"+(++instance), url=s=>"url(#"+prefix+s+")";
    const body=url("p"), glass=url("g"), chrome=url("m"), tire=url("t");
    const base=({emerus:"#ec7830",thrax:"#3579a7",phoenix:"#b95537"})[id] ||
      ({"工程车":"#dc9429","军用":"#687057","应急车辆":"#c64a40","作业车":"#477e6e","特殊变体":"#657383"})[category] ||
      paint[seed%paint.length];
    const spokes=year<1985?5:5+seed%4;
    const wheelArt=disk(0,0,20,tire,dark,1.2)+disk(0,0,17,"none","#475260",.7)+
      disk(0,0,14,chrome,dark)+disk(0,0,12.2,ink)+disk(0,0,9,"#435363",dark)+
      rect(-10,-4,4,8,seed%3===0?gold:red,2)+
      repeat(spokes,i=>group("rotate("+Math.round(i*360/spokes)+")",
        path(seed%2?"M-2 0L-3 -13H2L1 0Z":"M-1 0L-4 -12H-1L1 -6L3 -12H5L2 0Z",chrome)))+
      disk(0,0,4,chrome,ink,.7)+disk(0,0,2,ink);
    const defs="<defs>"+
      gradient(prefix+"p",[[0,light],[9,base],[36,rim],[41,base],[60,base],[87,ink],[97,base],[100,dark]])+
      gradient(prefix+"g",[[0,"#203648"],[42,"#43647a"],[47,"#6c97ac"],[100,"#173246"]])+
      gradient(prefix+"m",[[0,"#fff"],[45,"#98b1c3"],[70,"#61778c"],[100,"#c7d8e6"]])+
      gradient(prefix+"t",[[0,"#394350"],[45,"#1a2530"],[100,"#080f1a"]])+
      '<radialGradient id="'+prefix+'s"><stop stop-color="#314669" stop-opacity=".35"/><stop offset="1" stop-color="#314669" stop-opacity="0"/></radialGradient>'+
      '<g id="'+prefix+'w">'+wheelArt+'</g></defs>';
    const wheel=(x,y,r)=>'<use href="#'+prefix+'w" transform="translate('+x+' '+y+') scale('+(r/20)+')"/>';
    const panel=(d,c=body)=>path(d,c,ink,1.25);
    const window=d=>path(d,glass,dark,1.6);
    const vents=(x,y,n,h=9)=>repeat(n,i=>rect(x+i*4,y,2,h,ink));
    const road=(kind)=>{
      const [hull,windows,pillars,doors,front,rear,r]=profiles[kind];
      const high=kind==="越野车", truck=kind==="皮卡", suv=kind==="SUV", van=kind==="厢型车";
      const race=kind==="超级跑车", coupe=kind==="跑车", muscle=kind==="肌肉车";
      const fx=front+seed%3-1, rx=rear-((seed>>3)%4)+1;
      const y=94-r, arch=r+(high?4:2), bottom=high?64:truck?72:76;
      const lamp=high?46:truck||suv?47:race?62:muscle?54:56;
      const taillight=high?47:race?51:truck?43:muscle?46:van||suv?44:51;
      const belt=high||truck?43:suv||van?46:race?55:50;
      const handle=truck?99:kind==="轿车"||suv?106:van?86:133;
      function archAt(x){
        const a="M"+(x-arch)+" "+y+"a"+arch+" "+arch+" 0 0 1 "+(2*arch)+" 0";
        return path(a+"Z",dark)+line(a,high||suv||truck?ink:base,high?5:3)+line(a,chrome,.9)+wheel(x,y,r);
      }
      return rect(fx-10,bottom-7,rx-fx+19,11,ink,4)+panel(hull)+
        (suv?line("M97 20L101 17H184L189 20",ink,2):"")+
        (truck?line("M149 39H227M150 43H224",ink,2)+rect(155,47,9,4,chrome):"")+
        (race && (seed%2||id==="emerus")?line("M203 48L210 39M195 38H224",ink,3)+line("M196 36H224",base,2):"")+
        (muscle?path("M39 48L59 43H76L79 48Z",body,ink)+line("M146 29L183 43H223",light):"")+
        window(windows)+line(pillars,ink,suv||van?4:2.5)+
        line(doors,ink,.8)+line("M73 "+belt+"L156 "+(belt-2),light,.9)+
        path("M"+(fx+r+6)+" "+(bottom-5)+"L"+(rx-r-12)+" "+(belt+7)+"L"+(rx-r-4)+" "+(bottom-3)+"Z","#07162b40")+
        line("M"+(fx+r+4)+" "+(bottom-2)+"H"+(rx-r-4),suv||truck?chrome:light,1.2)+
        (race?path("M126 72L158 55L150 70Z",dark)+path("M172 52L208 50L202 55Z",ink):"")+
        (muscle||coupe?vents(fx+r+4,55,3,5):"")+
        rect(handle,belt+3,8,2.4,chrome,1.1)+((truck||suv||kind==="轿车")?rect(truck?129:144,belt+2,8,2.4,chrome,1.1):"")+
        group("translate("+(race?93:van?56:truck||suv?79:90)+" "+(belt-5)+")",path("M0 4L-6 1L-5 -3H3L5 0L4 4Z",body,ink,.9))+
        path("M"+(truck?11:18)+" "+lamp+"l17 -3l-6 6h-11Z",light,ink,.8)+
        rect(truck?11:17,lamp+6,8,4,ink)+rect(truck?11:17,lamp+6,3,2,gold)+
        rect(truck?220:high?206:van||suv?209:race?210:muscle?212:201,taillight,truck||van||suv?7:11,truck||suv||van?11:4,red)+
        rect(fx+r,bottom,rx-fx-r*2,3,ink)+archAt(fx)+archAt(rx);
    };
    function bike(motor) {
      const dirt=/sanchez|manchez|enduro|cliffhanger/.test(id);
      const low=/avarus|sovereign|nightblade|zombieb/.test(id);
      const r=motor?22:28, y=94-r, f=motor?59:60, b=motor?179:177;
      const cycleWheel=x=>group("translate("+x+" "+y+")",disk(0,0,r,"none",ink,4.5)+
        disk(0,0,r-3,"none","#9cb1c2")+
        line(repeat(9,i=>"M"+(Math.cos(i*.349)*25).toFixed(2)+" "+(Math.sin(i*.349)*25).toFixed(2)+"L"+(-Math.cos(i*.349)*25).toFixed(2)+" "+(-Math.sin(i*.349)*25).toFixed(2)),rim,.8)+disk(0,0,3,ink));
      const frame=motor?"M59 72L83 31L110 68L148 45L179 72L110 68":"M60 66L82 27L114 73L142 24L177 66L114 73M82 34L135 36";
      const fork=motor?"M60 72L86 21L101 19":"M60 66L85 18H71M134 36L146 15M134 16H155";
      return (motor?wheel(f,y,r)+wheel(b,y,r):cycleWheel(f)+cycleWheel(b))+
        line(frame,ink,motor?8:5.4)+line(frame,base,motor?5:3.4)+line(fork,ink,motor?6:4)+line(fork,chrome,motor?3:2)+
        (motor?
          panel(low?"M84 35Q110 21 131 43L145 47L169 33L189 41L162 48L137 55L96 50Z":
            dirt?"M71 30L117 25L136 31L199 18L164 33L132 51L97 46Z":
            "M62 35L86 20L101 36Q113 24 137 37L151 37L177 22L199 23L143 48L120 77L92 70L81 42Z")+
          path("M122 37L146 38L164 30L167 34L147 43L126 42Z",ink)+disk(119,59,13,chrome,ink,2)+
          disk(119,59,7,ink)+vents(102,48,4)+line("M104 70Q105 81 140 73L185 58",ink,8)+
          line("M104 70Q105 81 140 73L185 58",chrome,5)+line("M149 70L187 57",dark,3)+
          disk(73,36,5,light,ink,1.6)+rect(184,dirt?22:low?37:25,7,3,red)+
          line("M36 61Q45 40 74 51",base,4)
        :disk(114,73,10,"none",ink,2.5)+line("M108 65L120 81H127M114 83L177 71L177 61L114 63",ink,1.5)+
          line("M135 15H154M71 18H79",ink,5)+line("M82 33H134",light,.8));
    }
    function cargo(kind) {
      const bus=kind==="客车"||kind==="特殊变体", emergency=kind==="应急车辆", trailer=kind==="拖车";
      const truck=kind==="卡车", tanker=/fuel|tankercar/.test(id);
      if(id==="riot") return road("SUV")+rect(111,13,30,5,ink)+rect(112,12,13,5,red)+
        rect(127,12,13,5,"#3c94f2")+rect(85,54,64,9,chrome)+vents(166,29,8,11);
      const cab=panel("M12 76L15 53L22 49L32 21H79V77Z")+
        window("M23 48L34 25H67V48Z")+line("M45 25V48M71 25V72H56",ink,2)+
        rect(15,55,13,9,ink)+rect(14,65,10,5,light)+rect(60,52,8,2,chrome)+
        line("M24 35L17 33V44",ink,3);
      if(bus) return panel("M10 75V39L17 21Q19 14 35 14H216Q229 14 229 24V78H14Z")+
        window("M13 51V40L20 24H42V51Z")+
        repeat(8,i=>rect(46+22*i,23,20,27,glass,2))+
        rect(13,54,214,6,base)+rect(16,61,206,3,light)+
        rect(17,65,9,5,light)+rect(221,59,7,12,red)+vents(201,66,5,7)+
        rect(81,22,28,54,ink)+rect(83,24,11,46,glass)+rect(96,24,11,46,glass)+
        (kind==="特殊变体"?line("M14 48L25 35L23 42L36 25M151 25L161 35L151 42L162 48",rim,1.6)+
          path("M124 56L145 54L157 68L132 73Z",ink):"")+
        wheel(50,79,15)+wheel(183,79,15);
      if(trailer) return line("M11 69H219M67 68V83H61",ink,5)+
        (tanker?rect(35,20,183,47,chrome,21)+rect(47,36,158,9,base)+
          line("M66 22V65M185 22V65",ink,2):
        id.startsWith("trailerboats")||/trailercar|quadtrailer|motorbike/.test(id)?
          line("M18 68L58 57L176 56L210 42M69 55V69M163 56V69M206 43V69",base,5):
          panel("M33 18H222V66H33Z")+repeat(14,i=>rect(40+i*13,23,2,35,rim))+
          rect(36,58,184,6,base))+rect(218,65,6,6,red)+wheel(152,80,14)+wheel(187,80,14);
      const tractor=truck&&/hauler|packer|phantom/.test(id);
      const box=tractor?panel("M77 14H112V68H77Z")+vents(83,22,6,18)+
        rect(113,28,6,41,chrome)+rect(113,19,6,8,ink)+rect(129,61,81,7,ink):
        panel("M82 14H225V74H82Z",emergency?chrome:body)+
        (emergency?
          (id==="firetruk2"?repeat(4,i=>rect(87+i*34,31,30,29,ink)+rect(89+i*34,33,26,25,chrome))+
            line("M67 13H225M67 7H225",ink,2)+repeat(15,i=>rect(70+i*10,8,2,5,ink)):
            rect(144,20,10,28,base)+rect(135,29,28,10,base))+
          rect(82,60,141,7,base)+rect(39,15,23,6,red)+rect(54,15,10,6,"#3f94dd"):
          repeat(12,i=>rect(88+11*i,19,1,45,rim))+rect(87,63,133,3,light));
      return rect(23,68,200,12,ink)+cab+box+rect(217,69,6,5,red)+rect(11,72,15,7,chrome)+
        wheel(42,78,16)+wheel(189,78,16)+(emergency?"":wheel(153,78,16));
    }
    function works(kind) {
      if(kind==="军用") {
        if(id==="patriot3"||id==="ridgway") return road("越野车");
        const gun=id==="rhino"||id==="apc";
        return panel("M16 59L48 43H194L224 59L211 78H34Z")+
          (gun?line("M107 36L16 29",ink,7)+line("M107 35L16 28",base,3)+
          panel("M74 45L95 26H148L170 41L158 47Z")+rect(111,20,18,7,ink)+line("M152 36L161 9",ink,1.6):
          panel("M39 48L59 21H109L112 46Z")+window("M55 41L65 25H99V42Z")+rect(116,19,81,27,base,5))+
          vents(176,50,8,8)+line("M38 63L190 63",dark,4)+
          (id==="rhino"?rect(29,64,185,29,dark,14)+repeat(7,i=>wheel(44+i*26,78,12)):
          repeat(4,i=>wheel(46+i*49,76,18)));
      }
      if(kind==="作业车" && /caddy|golfcart/.test(id))
        return panel("M44 74L61 50H83L88 66H141V51H188L196 75Z")+
          line("M64 50L87 19H158L169 54M77 54L92 43M137 56L143 34",ink,4)+
          rect(76,15,100,6,body)+rect(122,51,37,7,ink)+wheel(71,79,15)+wheel(171,79,15);
      if(kind==="作业车" && id==="towtruck") return cargo("卡车");
      if(kind==="作业车") return panel("M31 68L35 44H105L116 17H163L181 57L185 72Z")+
        window("M115 44L122 21H157L164 45Z")+line("M141 19V51",ink,2)+
        rect(106,12,64,6,body)+rect(71,27,6,20,ink)+rect(114,8,7,5,gold)+
        vents(48,50,10,12)+rect(28,65,21,8,ink)+rect(175,64,37,7,ink)+
        wheel(63,77,17)+wheel(166,67,27);
      if(/dump|rubble|tiptruck/.test(id)) return panel("M16 72L25 35H77V69H216V78H16Z")+
        window("M27 50L31 39H69V51Z")+panel("M53 23L94 24H227L205 64H98L78 32H53Z")+
        repeat(6,i=>line("M"+(100+i*20)+" 28l7 32",ink,2.5))+
        rect(19,56,16,7,light)+wheel(53,75,19)+wheel(148,75,19)+wheel(190,75,19);
      const lift=id==="forklift", blade=id==="bulldozer";
      return rect(91,65,128,29,ink,14)+repeat(5,i=>wheel(105+i*25,79,12))+
        panel("M78 64L91 48H174L207 42L224 61L208 68H90Z")+
        panel("M124 49L128 21H158L173 49Z")+window("M129 45L132 25H155L165 45Z")+
        line("M147 24V46",ink,2)+vents(184,51,8,8)+
        (lift?line("M21 86H76V19M83 19V65",ink,5):
          blade?panel("M41 45L57 51Q42 77 69 89H24Q40 70 41 45Z")+line("M55 71H102",ink,6):
          line("M104 56L63 16L37 63",ink,13)+line("M104 56L63 16L37 63",base,10)+
          line("M96 50L77 41L50 58",chrome,4)+disk(63,16,5,ink)+
          panel("M33 59Q20 72 37 87L68 88L47 74L42 59Z"));
    }
    function boat() {
      const yacht=/torlan|seaenchantress|calder|yakuruna|shasa|marquis/.test(id);
      if(id==="kayak"||id.startsWith("inflatable")) return panel("M18 54Q95 65 217 52Q200 78 129 78H69Z")+
        line("M45 58H204",light,3)+line("M72 74L153 31",ink,3)+line("M138 39L158 29",base,9);
      if(/seashark|azure|sedna|tao/.test(id))return panel("M44 51L92 46L86 25L115 37L126 52L157 50L194 62L186 80H89Z")+
        path("M112 38L157 38L185 47L122 51Z",ink)+line("M58 55L109 64H177",light,2);
      return panel("M14 43Q86 57 222 57L207 81L182 85H75Q45 82 14 43Z")+
        line("M21 51Q98 65 215 63",light,2.5)+line("M60 76Q130 83 200 78",dark,3)+
        (yacht?panel("M58 48L112 26H177L205 56L104 53Z",chrome)+
          window("M88 41L115 30H171L178 41Z")+line("M126 30V40M152 30V40",ink,3)+
          line("M99 24H178M145 25L155 12H164",ink,3)+
          repeat(6,i=>disk(92+17*i,70,3,dark,chrome)):
          window("M78 49L117 31L135 32L150 55Z")+line("M119 31L127 52",ink,3)+
          path("M155 53L165 40H180L174 54Z",ink)+rect(216,45,13,28,ink,4))+
        line("M20 41L23 35L71 43M25 36V44M55 41V48",rim,1.6);
    }
    function air(heli) {
      if(heli) return line("M58 70L69 87M123 70L115 87M37 83L49 88H143",ink,4)+
        panel("M26 59Q27 37 65 32L118 33L144 47L207 40L217 19H227L223 49L141 62Q124 79 95 78H53Q23 73 26 59Z")+
        rect(72,25,44,10,body)+rect(87,16,7,11,ink)+line("M12 16H178",ink,3)+
        line("M210 25L226 57M201 48L235 34",ink,2.4)+disk(218,41,4,chrome,ink)+
        window("M31 56Q37 38 68 36L62 59Z M74 37H94V58H67Z M99 38H113L124 55H99Z")+
        line("M35 64L134 60L204 46",light,2)+line("M66 60V71H94V38",ink)+rect(134,43,9,4,ink);
      const fighter=id==="lazer", jet=/jet|shamal|nimbus/.test(id);
      return panel("M9 61Q16 53 36 44L63 43H175L199 17H214L207 43L228 50L177 64L59 73Q11 72 9 61Z")+
        (fighter?window("M39 47Q58 18 102 44Z"):window("M25 53L39 46H55L50 54Z")+
          repeat(jet?12:4,i=>rect(65+i*(jet?9:14),48,jet?5:10,7,ink,2)))+
        line("M23 63Q103 65 199 51",light,2)+
        panel("M78 58L111 56L172 90L158 92Z",chrome)+
        panel("M186 51L221 39L230 41L210 51Z",chrome)+
        (jet?rect(84,68,34,16,body,5)+rect(84,69,5,13,dark,2):fighter?"":
          line("M13 31V87",ink,3)+disk(13,59,5,chrome,ink)+line("M49 73L44 84M139 68L145 83",ink,2)+
          wheel(44,85,6)+wheel(145,85,6));
    }
    function train() {
      const freight=/freightcar|freightgrain|tankercar|traincar2/.test(id);
      return line("M8 95H231",rim,3)+rect(15,70,207,9,dark)+
        repeat(2,i=>rect(26+i*127,76,65,9,ink)+repeat(3,j=>wheel(35+i*127+j*22,84,10)))+
        (freight?(id==="tankercar"?rect(15,23,206,47,chrome,22)+rect(32,44,173,8,base):
          panel("M13 23H224V68H13Z")+repeat(15,i=>rect(21+i*13,27,2,37,rim))) :
          panel("M11 71L13 48L38 20H209L224 34V72Z")+
          window("M20 47L40 24H64V47Z")+repeat(7,i=>rect(73+i*21,25,18,21,glass,2))+
          line("M18 56H222",light,3)+rect(82,60,118,5,ink)+rect(17,60,10,5,light)+
          rect(65,15,113,6,chrome)+vents(181,59,9,9));
    }
    function mobility() {
      const manual=id==="wheelchair";
      return line("M165 19L149 72H81L71 81H51M108 64H150",ink,6)+
        line("M112 66L99 46H138",base,5)+rect(97,51,62,10,body,4)+
        rect(148,18,15,39,body,4)+wheel(84,84,10)+
        (manual?disk(150,66,27,"none",ink,4)+line("M123 66H177M150 39V93M131 48L169 84M131 84L169 48",rim,2)+disk(150,66,6,base):
          panel("M56 75L65 43L83 44L87 71H169L185 82H66Z")+line("M70 45L82 28H100",ink,5)+wheel(159,80,14));
    }
    const art=Object.hasOwn(profiles,category)?road(category):
      category==="摩托车"||category==="自行车"?bike(category==="摩托车"):
      category==="军用"||category==="作业车"||category==="工程车"?works(category):
      category==="船只"?boat():category==="直升机"||category==="飞机"?air(category==="直升机"):
      category==="轨道交通"?train():category==="代步工具"?mobility():
      ["拖车","客车","卡车","应急车辆","特殊变体"].includes(category)?cargo(category):road("轿车");
    return '<svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" viewBox="0 0 240 112" aria-hidden="true" focusable="false" stroke-linejoin="round" stroke-linecap="round">'+
      defs+'<ellipse cx="120" cy="94" rx="113" ry="8" fill="'+url("s")+'"/>'+art+"</svg>";
  }
  ui.silhouette=silhouette;
})();
