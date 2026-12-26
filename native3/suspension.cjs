'use strict';
// Double wishbone arrangement measured on modern four-wheel passenger cars.
// No donor transforms are copied. Fit the pivots to each measured tyre and
// the available half track. Input positions are absolute, rotations local.
const assert=require('node:assert/strict');
const identify=(role,k)=>role==='wheel_drive'?'wheel_'+k+'_drive':role+'_'+k;
function appendSuspension(bone,k,{center,radius,width}){
  const {matrix,quat,mul,inverse,unit,sub,cross}=globalThis.VW.compiler.hinges.math;
  const side=k[0]==='l'?-1:1,front=k[1]==='f',worlds=new Map();
  const [x,y,z]=center,span=Math.min(1.22*radius,.56*Math.abs(x));
  const at=(inward,height=0,along=0)=>[x-side*inward*span,y+along*radius,z+height*radius];
  const I=[[1,0,0],[0,1,0],[0,0,1]];
  // Keep a positive determinant on both sides. The local X axis tracks
  // the paired target. The Y hint fixes the remaining twist about X.
  function look(a,b,sign=side){
    const X=unit(sub(b,a)),Z=unit(cross(X,[0,sign,0]));
    return [X,cross(Z,X),Z];
  }
  function add(role,position,parent,axes=I){
    const name=identify(role,k),world=matrix(axes,position);
    const rotation=quat(parent?mul(world,inverse(worlds.get(parent))):world);
    bone(name,position,parent?identify(parent,k):'chassis',{rotation,corner:k,suspensionRole:role});
    worlds.set(role,world);
  }
  const heel=at(1,-.245),knuckle=at(.27,-.23),top=at(.86,.54,front?-.04:0);
  const kingpin=at(.33,.58,front?-.04:0),foot=at(.6,-.024),tower=at(.72,1.16,front?-.09:0);
  const tie=at(.34,-.11,.28),rack=at(.8,-.09,.28),shaft=at(1.02),cv=at(.3);
  const bearing=[x-side*Math.min(.05*radius,.2*width),y,z];
  const root='sus_dw_modern_car',spacer='spacer_sus',upright=front?'wheel_turn':'link_mid_lookat';
  add(root,center);
  add('CMN_suspension_hinge_lower',heel,root);
  add('deform_skinbone_002',heel,root);
  add('deform_skinbone_003',top,root);
  if(front)add('deform_skinbone_004',[.06*x,rack[1],rack[2]],root);
  add('drive_shaft_end_cap',center,root);
  add('shock_01_male_target',tower,root,look(foot,tower,-1));
  add('shock_01_female_lookat',tower,'shock_01_male_target',look(tower,foot,1));
  add(spacer,center,root);
  add('deform_skinbone_001',shaft,spacer);
  if(front)add('deform_skinbone_005',rack,spacer);
  add('driveshaft_lookat',shaft,spacer,look(shaft,cv));
  add('link_lwr_lookat',heel,spacer,look(heel,knuckle));
  add('link_mid_lookat',knuckle,'link_lwr_lookat',look(knuckle,kingpin,-1));
  if(front){
    // Steering turns around the inclined kingpin. Cancel the inclination
    // at camber so the original wheel and brake meshes keep their bind pose.
    const Z=unit(sub(kingpin,knuckle)),X=unit(cross([0,1,0],Z));
    add('wheel_turn',kingpin,'link_mid_lookat',[X,cross(Z,X),Z]);
  }
  add('camber',center,upright);
  add('caliper',bearing,'camber');
  add('hub',bearing,'camber');
  add('brakedisc',bearing,'hub');
  add('spacer_wheel',center,'camber');
  add('wheel',center,'camber');
  add('driveshaft_target',cv,upright,look(shaft,cv));
  if(front)add('steer_male_lookat',tie,upright,look(tie,rack,-side));
  add('shock_01_female_target',foot,'link_lwr_lookat',look(tower,foot,1));
  add('shock_01_male_lookat',foot,'shock_01_female_target',look(foot,tower,-1));
  add('link_upr_lookat',top,spacer,look(top,kingpin));
  add('link_mid_target',kingpin,'link_upr_lookat',look(knuckle,kingpin,-1));
  add('spacer_driveshaft',at(0,-.25),spacer);
  if(front)add('steer_male_target',rack,spacer);
  // The target tree and the animated control arms meet at the knuckles.
  // Neither target can be a descendant of the link which tracks it.
  const tilt=front?Math.PI/36:0,c=Math.cos(tilt),s=Math.sin(tilt);
  add('wheel_drive',center,spacer,[[1,0,0],[0,c,s],[0,-s,c]]);
  add('link_lwr_target',knuckle,'wheel_drive',look(heel,knuckle));
  add('link_upr_target',kingpin,'wheel_drive',look(top,kingpin));
}

// The 48-byte damage rows distinguish body samples (1), sampled rigid
// pivots (513), and the animated rigid subtree (512). Only the first kind
// also points at group 0 in the compact map. None owns a new damage cage.
function anchorFlags(role){
  if(!role)return;
  if(['sus_dw_modern_car','CMN_suspension_hinge_lower','drive_shaft_end_cap'].includes(role))return 1;
  if(['spacer_sus','shock_01_male_target','deform_skinbone_002','deform_skinbone_003','deform_skinbone_004'].includes(role))return 513;
  return 512;
}

// Read from the packed skeleton and both damage tables. Reports from older
// compilers and hand-authored skeletons can still have chassis-mounted tyres.
function verifySuspension(buffer,bones,expected){
  if(!expected?.some(b=>b.suspensionRole)&&!bones.some(b=>b.name==='sus_dw_modern_car_lf'&&
    bones.slice(b.index,b.end).some(child=>child.name==='wheel_lf')))return;
  const H=globalThis.VW.compiler.hinges,{near,row,unit,dot,sub,transform}=H.math;
  const r=H.reader(buffer,bones.length),{ref,w,u,vec}=r,none=65535;
  const joints=new Map(bones.map(b=>[b.name,b]));
  const grid=u(160)?H.damageHierarchy(r):null;
  const full=grid?ref(ref(160,336)+32,48*bones.length):0;
  const compact=grid?ref(ref(232,208)+32,8*bones.length):0;
  let anchors=0,count=0;
  for(const k of ['lf','rf','lr','rr']){
    const front=k[1]==='f',root='sus_dw_modern_car',spacer='spacer_sus';
    const pivot=front?'wheel_turn':'link_mid_lookat',get=role=>joints.get(identify(role,k));
    const pos=role=>row(get(role).world,3);
    function branch(parent,...roles){
      for(const role of roles){
        const name=identify(role,k),b=get(role);
        assert(b&&bones[b.parent]?.name===(parent?identify(parent,k):'chassis'),'悬挂父级错误 '+name);
        if(expected)assert(expected[b.index]?.suspensionRole===role&&expected[b.index]?.corner===k,'悬挂分件错误 '+name);
        const motion=role.endsWith('_lookat')||role.endsWith('_target')||
          ['wheel','wheel_turn','wheel_drive','spacer_wheel'].includes(role);
        const translate=role.startsWith('spacer_')||role==='wheel'||role==='wheel_drive';
        const flags=u(r.bones+80*b.index+64);
        assert.equal(flags&0x40070,(motion?0x40000:0)|(translate?0x70:0),'悬挂运动标志错误 '+name);
        count++;
        if(!grid)continue;
        const a=full+48*b.index,c=compact+8*b.index,kind=anchorFlags(role);
        assert(w(a)===kind&&w(a+2)===b.parent&&w(a+6)===none&&w(c+4)===none&&w(c+6)===b.parent,
          '悬挂车损关系错误 '+name);
        assert(w(c)===(kind===1?0:none)&&w(c+2)===w(c),'悬挂紧凑表错误 '+name);
        assert(near(transform(vec(a+32,4),vec(a+16)),b.world,.00004),'悬挂车损姿态错误 '+name);
        if(kind&1){
          assert(w(a+4)===0&&near(grid.resolve(grid.list[0],a+8),pos(role),.00012),'悬挂锚点未绑定到车身 '+name);
          anchors++;
        }else assert(w(a+4)===none&&w(a+8)===none,'活动轮组不能直接采样车身 '+name);
      }
    }
    branch(null,root);
    branch(root,'CMN_suspension_hinge_lower','deform_skinbone_002','deform_skinbone_003',
      'drive_shaft_end_cap','shock_01_male_target',spacer);
    branch('shock_01_male_target','shock_01_female_lookat');
    branch(spacer,'driveshaft_lookat','link_lwr_lookat','link_upr_lookat',
      'spacer_driveshaft','wheel_drive');
    branch('link_lwr_lookat','link_mid_lookat','shock_01_female_target');
    branch('shock_01_female_target','shock_01_male_lookat');
    branch('link_upr_lookat','link_mid_target');
    branch('wheel_drive','link_lwr_target','link_upr_target');
    if(front){
      branch(root,'deform_skinbone_004');
      branch(spacer,'deform_skinbone_005','steer_male_target');
      branch('link_mid_lookat','wheel_turn');
      branch('wheel_turn','steer_male_lookat');
    }
    branch(pivot,'driveshaft_target');
    // A replacement can keep the arm motion and put its camber control in
    // the vehicle's native local frame. Standalone cars keep the old branch.
    if(!front&&bones[get('camber')?.parent]?.name===identify('mount',k)){
      branch(pivot,'mount');
      branch('mount','camber');
      assert(near(pos('mount'),pos('wheel')),'后轮外倾支座偏离轮心 '+k);
      const axle=row(get('camber').local,0);
      assert(near(axle,[1,0,0])||near(axle,[0,1,0]),'后轮外倾基准错误 '+k);
      assert(near(row(get('wheel').world,0),[1,0,0]),'后轮转轴错误 '+k);
    }else{
      branch(spacer,'deform_skinbone_001');
      branch(pivot,'camber');
    }
    branch('camber','hub','caliper','wheel','spacer_wheel');
    branch('hub','brakedisc');
    for(const role of [root,spacer,'camber','spacer_wheel','wheel_drive'])
      assert(near(pos(role),pos('wheel')),'轮心偏离悬挂轴 '+k);
    for(const stem of ['link_lwr','link_upr','link_mid','driveshaft','shock_01_female','shock_01_male',...(front?['steer_male']:[])]){
      const name=stem+'_lookat',axis=row(get(name).world,0);
      assert(dot(axis,unit(sub(pos(stem+'_target'),pos(name))))>.99999,'悬挂连杆未对准目标 '+name+'_'+k);
    }
  }
  return {corners:4,joints:count,anchors};
}
module.exports={appendSuspension,anchorFlags,verifySuspension};
