// A small original arcade coupe. Dimensions are in world units, nose along -X.
// Bake all the painted facets into one mesh and the unlit lens pixels into another.
window.createOasisCar = function createOasisCar(THREE) {
  'use strict';
  const car = new THREE.Group();
  car.name = 'OASIS / Comet';
  const paint = {position: [], color: [], index: []};
  const light = {position: [], color: [], index: []};
  const ivory = 0xfffaff, pearl = 0xdce5ff, ice = 0xabbeee, shadow = 0x6879b6;
  const ink = 0x12122b, rubber = 0x100f20, carbon = 0x252344, edge = 0x413e66;
  const orange = 0xff6714, amber = 0xffac39, red = 0xf33412;
  const glass = 0x16215a, cobalt = 0x354ba0, glow = 0x74edff;
  const sides = [-1, 1];
  const color = new THREE.Color();
  const mix = (a, b, t) => a.map((p, i) => p + (b[i] - p) * t);
  function panel(c, a, b, d, e, lit = false) {
    const mesh = lit ? light : paint;
    const k = mesh.position.length / 3;
    color.setHex(c);
    for (const p of [a, b, d, e]) {
      mesh.position.push(...p);
      mesh.color.push(color.r, color.g, color.b);
    }
    mesh.index.push(k, k + 1, k + 2, k, k + 2, k + 3);
  }
  function block(c, x, y, z, length, height, width, lit = false) {
    const ring = [-1,1].map(s => [
      [x-length/2, y+s*height/2, z-width/2], [x+length/2, y+s*height/2, z-width/2],
      [x+length/2, y+s*height/2, z+width/2], [x-length/2, y+s*height/2, z+width/2]
    ]);
    panel(c, ...ring[0], lit);
    panel(c, ...ring[1], lit);
    for (let i=0; i<4; i++) {
      const j = (i+1)%4;
      panel(c, ring[0][i], ring[0][j], ring[1][j], ring[1][i], lit);
    }
  }
  function strip(row, next, colors) {
    for (let j=0; j<row.length-1; j++) {
      panel(colors[j], row[j], row[j+1], next[j+1], next[j]);
    }
  }

  // Longitudinal stations. The individual steps at each wheel well preserve
  // the silhouette of the arches even when viewed against the glowing ring.
  //   X   half beam   deck Y    fender Y   bottom cut Y
  const body = [
    [-2.48, .84, .635, .641, .235], [-2.36, 1.027, .684, .732, .215],
    [-2.19, 1.113, .721, .852, .200], [-2.075, 1.135, .750, .918, .20],
    [-2.030, 1.148, .761, .938, .518], [-1.964, 1.165, .787, .976, .701],
    [-1.820, 1.183, .818, 1.021, .876], [-1.68, 1.19, .839, 1.049, .946],
    [-1.37, 1.19, .858, 1.048, .946], [-1.196, 1.17, .865, 1.029, .869],
    [-1.060, 1.15, .867, 1.002, .701], [-.998, 1.13, .867, .981, .518],
    [-.957, 1.11, .865, .96, .20], [-.72, 1.058, .866, .94, .189],
    [-.38, 1.035, .872, .952, .182], [.268, 1.040, .890, .978, .182],
    [.640, 1.083, .904, 1.016, .186], [.925, 1.177, .922, 1.063, .201],
    [.973, 1.198, .931, 1.073, .515], [1.032, 1.208, .940, 1.082, .719],
    [1.182, 1.214, .953, 1.096, .888], [1.345, 1.22, .966, 1.103, .984],
    [1.683, 1.22, .990, 1.104, .984], [1.852, 1.213, .994, 1.098, .898],
    [2.014, 1.194, .989, 1.076, .716], [2.078, 1.189, .981, 1.055, .517],
    [2.135, 1.170, .976, 1.045, .229], [2.351, 1.103, .968, 1.011, .290],
    [2.450, .990, .938, .951, .336]
  ];
  block(ink, 0, .405, 0, 4.74, .434, 1.652);
  for (const s of sides) {
    const sections = body.map(([x, w, h, f, low]) => {
      const side = Math.min(.115,(f-low)*.65);
      return [[x,h,0], [x,h,s*.125], [x,h,s*.165], [x,h-.008,s*.52],
              [x,f-.042,s*w*.72], [x,f,s*w*.9], [x,f-side,s*w],
              [x,low,s*(w-(low<.4 ? .039 : 0))], [x,low-.004,s*.80], [x,h-.108,s*.80]];
    });
    for (let i=0; i<sections.length-1; i++) {
      const a=sections[i], b=sections[i+1];
      const mid = (body[i][0]+body[i+1][0])/2;
      const door = mid>-.957 && mid<.925;
      const arch = !door && Math.abs(mid)<2.11;
      const rim = row => [...row.slice(0,7), mix(row[6],row[7],arch ? .68 : .96), ...row.slice(7)];
      strip(rim(a),rim(b),[orange,carbon,pearl,ice,ivory,pearl,door ? pearl : ice,arch ? shadow : ice,ink,ink]);
      if (door) {
        // Recessed, stepped side scoop and a folded lower blade.
        const onSide = (row, t, relief) => {
          const [x,y,z]=mix(row[7], row[6], t);
          return [x,y,z+relief*s];
        };
        const upper = [0.23,.23,.27,.54,.81,.84];
        const j=i-12;
        const u=onSide(a,upper[j],.006), v=onSide(b,upper[j+1],.006);
        panel(ink, u,v, onSide(b,.06,.01), onSide(a,.06,.01));
        panel(carbon,onSide(a,.06,.014),onSide(b,.06,.014),onSide(b,0,.02),onSide(a,0,.02));
        panel(orange, u,v,onSide(b,upper[j+1]+.055,.008),onSide(a,upper[j]+.055,.008));
        panel(ice,onSide(a,.865,.006),onSide(b,.865,.006),onSide(b,.95,.006),onSide(a,.95,.006));
      }
    }
    for (const i of [0, sections.length-1]) {
      const row=sections[i], x=body[i][0], bottom=[x,body[i][4],0];
      for(let j=0; j<7; j++){
        panel(j===0?orange:j<5?pearl:ice, row[j],row[j+1],mix(bottom,row[7],(j+1)/7),mix(bottom,row[7],j/7));
      }
    }
    // Door sill and the vertical, vented leading edge of the rear haunch.
    block(ink, -.01,.171, s*1.039, 1.933,.094,.252);
    block(orange, -.095,.182,s*1.168, 1.52,.031,.016);
    block(ice, -.033,.236,s*1.102, 1.67,.047,.077);
    for(let j=0; j<3; j++) {
      block(edge, .607+j*.096, .377+j*.029, s*(1.116+j*.023), .046,.26+j*.061,.038);
    }
    block(carbon,.313,.771,s*1.062,.195,.032,.022);
    block(ice,.302,.772,s*1.080,.129,.017,.018);
  }

  // Wedge canopy and split, faceted roof. Bands run over the windscreen,
  // airfoil roof and the sloping engine cover.
  // x, crown, glass half width, beltline, side-glass reach
  const cabin = [
    [-1.157,.883,.728,.876,.783],[-1.045,.973,.718,.930,.851],
    [-.294,1.388,.639,.972,.890],[-.18,1.439,.626,.985,.890],
    [.204,1.459,.630,1,.884],[.496,1.432,.646,1.013,.877],
    [.671,1.361,.659,1.023,.866],[1.107,1.134,.667,1.044,.849],
    [1.472,.991,.656,.995,.777]
  ];
  for (const s of sides) {
    const shell = cabin.map(([x,y,w,base,reach]) => [
      [x,y,0],[x,y,s*.125],[x,y-.001,s*.165],[x,y-.025,s*(w-.08)],
      [x,y-.042,s*w],[x,y-.09,s*(w+.062)], [x,base,s*reach], [x,base-.103,s*reach]
    ]);
    for (let i=0; i<shell.length-1; i++) {
      const roof=i>=2 && i<=4, pillar=i===2 || i>=5;
      const tint=i===1?glass:i===0?ink:carbon;
      strip(shell[i],shell[i+1],[
        roof?orange:tint,roof?carbon:tint,roof?ivory:tint,roof?pearl:cobalt,
        i===1||roof?ivory:pearl,pillar?(i===2?ink:pearl):glass,i<7?ink:ice
      ]);
    }
    if(s===1){
      // A reflection of two bright overhead light strips in the front glass.
      const windshield = (t,z) => {
        const [x,y] = mix(shell[1][0],shell[2][0],t);
        return [x-.006,y+.006-.062*Math.max(0,Math.abs(z)-.165),z];
      };
      panel(cobalt,windshield(.07,.24),windshield(.07,.42),windshield(.95,.04),windshield(.95,-.14));
      panel(0x688de4,windshield(.07,.48),windshield(.07,.527),windshield(.95,.147),windshield(.95,.10));
    }
    // Small glints cut across the tinted, pixel-blue side glass.
    const a = shell[3], b = shell[5];
    const glint = (t,h) => {
      const p=mix(mix(a[5],a[6],h),mix(b[5],b[6],h),t);
      p[2]+=s*.012;
      return p;
    };
    panel(cobalt,glint(.35,.05),glint(.55,.05),glint(.20,.9),glint(.04,.9));
    panel(0x526acc,glint(.64,.05),glint(.7,.05),glint(.38,.9),glint(.32,.9));
    // Wing mirrors and hood ejectors.
    block(ink,-.624,1.007,s*.963,.087,.059,.281);
    block(orange,-.672,1.075,s*1.125,.178,.106,.221);
    block(ink,-.575,1.071,s*1.128,.026,.094,.214);
    block(cobalt,-.559,1.074,s*1.131,.012,.060,.168);
    for(let j=0; j<4; j++) {
      block(ink,-1.67+.107*j,.841+.007*j,s*.389,.061,.037,.217);
      block(carbon,1.424+.115*j,1.076,s*.964,.067,.05,.178);
    }
  }
  for(let j=0; j<5; j++){
    block(carbon,.788+j*.139,1.31-j*.071,0,.075,.045,1.255);
  }

  // Nose. Three white stepped emitters on each corner, with an amber blade
  // pointing down towards each splitter wing.
  block(ink,-2.48,.31,0,.091,.236,1.733);
  block(carbon,-2.398,.168,0,.303,.087,1.971);
  block(orange,-2.545,.18,0,.019,.028,1.057);
  block(ice,-2.482,.457,0,.047,.076,.854);
  for (const s of sides) {
    block(carbon,-2.388,.507,s*.891,.107,.278,.187);
    block(ink,-2.481,.552,s*.588,.084,.135,.548);
    for(let i=0; i<3; i++){
      block(i===2?glow:0xf2ffff,-2.528,.545+i*.019,s*(.419+i*.158),.018,.058,.141,true);
      block(edge,-2.53,.287,s*(.184+i*.13),.022,.159,.026);
    }
    block(orange,-2.528,.42,s*.826,.017,.225,.046,true);
    block(ice,-2.432,.29,s*.908,.144,.193,.100);
    block(ink,-2.231,.207,s*1.001,.299,.118,.184);
    block(orange,-2.205,.229,s*1.096,.249,.042,.017);
  }

  // Slotted diffuser, twin rear jet lenses and a raised split stabilizer.
  block(ink,2.448,.663,0,.076,.346,1.988);
  block(carbon,2.435,.393,0,.132,.232,1.942);
  block(ink,2.469,.271,0,.110,.088,1.872);
  block(red,2.492,.771,0,.024,.029,1.761,true);
  for (const s of sides) {
    for(let i=0; i<3; i++) {
      block(red,2.49,.687,s*(.568+i*.155),.024,.074,.124,true);
      block(amber,2.505,.707,s*(.56+i*.155),.010,.027,.103,true);
      block(ink,2.460,.272,s*(.108+i*.185),.181,.196,.041);
    }
    block(shadow,2.489,.421,s*.749,.091,.152,.312);
    block(ink,2.531,.427,s*.749,.033,.108,.264);
    block(orange,2.546,.478,s*.745,.008,.020,.214,true);
    block(carbon,2.083,1.118,s*.632,.109,.306,.092);
    block(ink,2.244,1.261,s*.606,.345,.067,1.05);
    block(pearl,2.236,1.293,s*.606,.286,.052,1.044);
    block(orange,2.410,1.273,s*.626,.033,.047,.938);
    block(ice,2.246,1.271,s*1.11,.406,.174,.048);
    block(orange,2.249,1.268,s*1.138,.251,.054,.015);
  }

  // Turbine rims: a faceted radial profile around the axle and five swept
  // spokes in relief. Everything, including the brake caliper, is 3D.
  function wheel(x, r, offset, s) {
    const point=(a,k,z)=>[x+Math.cos(a)*r*k, r+Math.sin(a)*r*k, s*(offset+z)];
    const rim = [[.88,-.326],[1,-.277],[1,-.048],[.917,-.007],[.744,0],[.718,.016],
                 [.661,.016],[.633,-.021],[.616,-.043],[.22,-.043],[.20,.018],[.138,.021],[.112,.031],[0,.031]];
    const bands = [ink, rubber, carbon, rubber, edge, ice, pearl, ink, carbon, shadow, orange, ink, amber];
    const unit=Math.PI/10;
    for(let n=0; n<20; n++){
      const a=n*unit, b=a+unit;
      for(let i=0; i<rim.length-1; i++){
        const u=rim[i], v=rim[i+1];
        const c=i===5 && n%4===0?amber:bands[i];
        panel(c,point(a,...u),point(b,...u),point(b,...v),point(a,...v));
      }
      if(n%4===0){
        panel(ice,point(a,.2,0),point(b,.2,0),point(b+.35*s,.674,.006),point(a+.46*s,.674,.006));
        panel(edge,point(a,.2,0),point(a+.46*s,.674,.006),point(a+.40*s,.66,-.029),point(a,.2,-.027));
      }
    }
    block(orange,x+.21,r,s*(offset-.040),.094,.233,.025);
  }
  for(const s of sides) {
    wheel(-1.523,.452,1.166,s);
    wheel(1.519,.471,1.191,s);
  }

  for(const data of [paint,light]){
    const geometry = new THREE.BufferGeometry();
    for (const name of ['position','color']) {
      geometry.setAttribute(name,new THREE.Float32BufferAttribute(data[name],3));
    }
    geometry.setIndex(data.index);
    geometry.computeVertexNormals();
    geometry.computeBoundingSphere();
    const opts = {vertexColors:true, side:THREE.DoubleSide};
    const material = data===paint ?
      new THREE.MeshStandardMaterial({...opts,roughness:.43,metalness:.14}) :
      new THREE.MeshBasicMaterial({...opts,toneMapped:false});
    const mesh = new THREE.Mesh(geometry,material);
    mesh.name = data===paint?'Comet body':'Comet LEDs';
    mesh.castShadow = data===paint;
    car.add(mesh);
  }
  return car;
};
