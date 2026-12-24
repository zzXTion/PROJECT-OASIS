// Estimates for the workbench, using either manual inputs or stock samples.
(()=>{
  'use strict';
  const V=globalThis.VW,clamp=(x,low,high)=>Math.max(low,Math.min(x,high));
  // Workshop defaults are the original cubic profile. The bench samples it linearly.
  const standard={gearRatios:[3.69,2.19,1.58,1.24,1.01,.8,.67],maxRpm:6400,finalDrive:-1,
    torqueCurve:[[0,0],[825,.6825],[1150,.807],[1675,.95],[2000,.992],[2252.5,1],[4122.5,.99],[4375,.98],[4750,.98],[5500,.937],[6000,.865],[6400,.71]]};
  function settings(s,mass,inertia,brake){
    const p=s.powertrain||standard,ev=s.engineType==='ev',limit=p.maxRpm,ratios=p.gearRatios;
    const factor=s.torqueMultiplier??(s.powertrain?V.native3engine.powertrain.multiplier(p):475);
    const maxSpeed=s.gearboxMaxSpeed??71.61,radius=.34;
    const final=p.finalDrive>0?p.finalDrive:limit*Math.PI*radius/(30*ratios.at(-1)*maxSpeed);
    const rpmPerMS=ratios.map(g=>g*final*30/(Math.PI*radius));
    const idle=ev?0:Math.min(p.torqueCurve[1][0]||825,limit*.33,1100);
    return {ev,limit,ratios,radius,final,idle,rpmPerMS,factor,curve:p.torqueCurve,mass,inertia,brake,maxSpeed,
      up:(s.upShiftRatio??.9065)*limit,down:(s.shiftPreview?.down??.32)*limit,
      upDelay:s.upShiftDelay??.275,downDelay:s.downShiftDelay??.05};
  }
  function torque(points,rpm){
    for(let i=1;i<points.length;i++){
      const [r1,t1]=points[i-1],[r2,t2]=points[i];
      // Several electric carts have two different samples at standstill.
      // Start the preview on the outgoing segment. Keep the native curve intact.
      if(r1===r2)continue;
      if(rpm<=r2)return t1+(t2-t1)*clamp((rpm-r1)/(r2-r1),0,1);
    }
    return points.at(-1)[1];
  }
  function initial(p){return {v:0,rpm:p.idle,gear:0,wait:0,clock:0,load:0,force:0}}
  function step(p,s,gas,brake,dt){
    const {limit,idle,ratios,rpmPerMS}=p;
    s.clock+=dt;s.wait=Math.max(0,s.wait-dt);
    s.load+=(gas*(1-brake)-s.load)*(1-Math.exp(-dt/(.04+p.inertia*.37)));
    s.gear=clamp(s.gear,0,ratios.length-1);
    if(ratios.length>1&&!s.wait){
      if(s.gear<ratios.length-1&&s.rpm>=p.up&&gas>.02){
        s.gear++;s.wait=Math.max(.04,p.upDelay);
      }else if(s.gear>0&&s.rpm<=p.down&&s.v*rpmPerMS[s.gear-1]<p.up*.97){
        s.gear--;s.wait=Math.max(.04,p.downDelay);
      }
    }
    const shaft=ratios[s.gear]*p.final/p.radius;
    const free=p.ev?0:idle+s.load*Math.min(1050,limit*.18);
    const rpm=Math.max(s.v*rpmPerMS[s.gear],free);
    const drive=s.wait>0||rpm>=limit?0:s.load*torque(p.curve,Math.max(rpm,p.ev?p.curve[1][0]:0))*p.factor*shaft*.9;
    const drag=.41*s.v*s.v+p.mass*(.13+.28*(1-s.load));
    const effective=p.mass+p.inertia*shaft*shaft;
    s.force=clamp(drive/effective,0,11.5)-drag/p.mass-brake*clamp(16*p.brake,1.5,14);
    s.v=clamp(s.v+s.force*dt,0,200);
    s.rpm=clamp(s.rpm+(rpm-s.rpm)*(1-Math.exp(-dt/(.035+p.inertia*.18))),idle,limit);
    return s;
  }
  V.driveModel={settings,initial,step,torque};
})();
