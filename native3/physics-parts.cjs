'use strict';
// Shape identity is separate from the visible joint hash. Only joints the
// compiler explicitly marked as damage parts use these attachment profiles.
// Older projects may have hand-authored joints with exactly the same names.
const assert=require('node:assert/strict');
const keys={
  bumper:{bumper_f:0x716951a5,bumper_r:0xfb66845d},
  fender:{wing_lf:0x0d74fdaa,wing_rf:0x5f1971b7,wing_lr:0xca191f8f,wing_rr:0xd29c2357},
  bonnet:{bonnet:0x79ae4aad},boot:{boot:0xd677b90a},
  mirror:{mirror_l:0x6a1e57bf,mirror_r:0x95bed8d2},
  lamp:{headlightcase_lf:0xa2e35c5b,headlightcase_rf:0x19b57d3b,
    taillightcase_l:0x638dc213,taillightcase_r:0xa66e3084,brakelight_m:0xaeaaa9e7},
  spoiler:{spoiler:0xda992678}
};
// flags are measured combinations from the base ZFT. Bit 4 in a zone is
// added separately, and only after the associated solver has been emitted.
function attachment(o){
  const role=o.damageRole;
  if(role==null)return null;
  assert(Object.hasOwn(keys,role)&&Object.hasOwn(keys[role],o.name),'unrecognized damage part role');
  const key=keys[role][o.name],parent=o.ownerParent?.name;
  assert(o.ownerParent&&o.ownerParent.bone===o.parent,'damage part requires a physical parent');
  if(role==='mirror'){
    if(/^door_[dp]side_f$/.test(parent))
      return {key,anchor:0x403,kind:3,primary:0x88,linked:0x91,dims:[1,1,1],solver:true};
    assert.equal(parent,'chassis','invalid mirror parent');
    return {key,anchor:0x201,rigid:true};
  }
  if(role==='lamp'){
    assert(/^(chassis|bumper_[fr]|wing_[lr][fr]|bonnet|boot)$/.test(parent),'invalid lamp parent');
    return {key,anchor:parent==='bonnet'||parent==='boot'?0x203:0x201,rigid:true};
  }
  if(role==='spoiler'&&parent==='boot')
    return {key,anchor:0x403,kind:2,primary:8,linked:17,dims:[1,1,1]};
  assert.equal(parent,'chassis','invalid panel parent');
  switch(role){
    case 'bonnet':return {key,anchor:0x407,kind:2,primary:40,linked:49,dims:[4,4,1],solver:true};
    case 'boot':return {key,anchor:0x407,kind:2,primary:40,linked:49,dims:[3,3,1]};
    case 'bumper':return {key,anchor:1,kind:2,primary:1,dims:[3,1,1],solver:true};
    case 'fender':return {key,anchor:1,kind:2,primary:1,dims:[1,2,2],solver:true};
    case 'spoiler':return {key,anchor:1,kind:2,primary:1,dims:[1,2,1]};
  }
}
module.exports={attachment};
