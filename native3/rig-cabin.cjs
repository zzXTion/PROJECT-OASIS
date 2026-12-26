'use strict';
// Experimental private two-seat layout. The four shared animation records
// and associated entry/seat descriptors remain in the game's own dictionaries.
// No original vehicle definition, layout row, or source archive is an input.
const assert=require('node:assert/strict');
const {registerSchema,Dictionary,inspect,u,f,words,array,hex}=require('./definitions-prd.cjs');
const {loadTables,checkLayout}=require('./rig-layout.cjs');
const {meta}=require('./rig.cjs');
registerSchema(require('./rig-schema.cjs'));
const TAG={layout:'c28dcb23',seats:'c102030e',doors:'39ff8f5e',connections:'102db114',moves:'b57dabb2',masks:'00000100'};
// Layout metadata references global action keys, not resource addresses.
const front=[
  {side:'dside',seat:0xa6ac8804,pose:0x54cb3e1e,door:0x17539a16,enter:0x0b8f325d,change:0x771e74bb,access:0x079f05b9,flag:2},
  {side:'pside',seat:0x38e8aa19,pose:0x67896717,door:0x7d48ed2e,enter:0xbe03ee75,change:0xcb30d14c,access:0x3cee7c1d,flag:16}
];
function privateKey(id){
  assert(typeof id==='string'&&/^[a-z0-9_]{1,48}$/.test(id));
  const key=meta('vishva_n3_'+id+'_layout');
  assert(key&&key!==0xffffffff);return key;
}
function serialize(key){
  const dict=new Dictionary('layout'),record=dict.row(TAG.layout);
  const seats=dict.add(TAG.seats,64),entries=dict.add(TAG.doors,48);
  const moves=dict.add(TAG.moves,24),links=dict.add(TAG.connections,16),masks=dict.add(TAG.masks,16);
  u(record,8,key);array(record,16,2,seats.slot,true);array(record,32,2,entries.slot,true);
  u(record,48,1);u(record,80,0x68f00659);u(record,88,0x710b40d8);f(record,100,1);
  // The two keys below occur in all 24 layout families used by the 98 cars.
  u(record,128,1);array(record,136,2,masks.slot,true);words(masks.b,0,[0x0d667364,3,0xe17fa334,3]);
  front.forEach((v,i)=>{
    words(seats.b,i*32,[v.seat,v.pose]);words(entries.b,i*24,[v.door,v.enter]);
    array(seats.b,32*i+8,1,moves.slot+12*i*0x100000,true);
    array(entries.b,24*i+8,1,links.slot+8*i*0x100000,true);
    words(moves.b,12*i,[v.change,front[1-i].seat,v.flag]);
    words(links.b,8*i,[v.access,v.seat]);
  });
  return dict.finish();
}
function verifyLayout(data,{id,bones,game}){
  const result=inspect('layout',data),key=privateKey(id),tables=game&&loadTables(game);
  const {rows,list}=result;assert.equal(rows.length,1);assert.equal(rows[0].tag,TAG.layout);
  const record=rows[0].b;
  assert.equal(record.readUInt32LE(8),key,'布局身份不匹配');
  if(tables)assert(!tables.Layouts.rows.has(key),'布局已存在于全局字典');
  const seats=list(record,16,true,TAG.seats),doors=list(record,32,true,TAG.doors);
  const masks=list(record,136,true,TAG.masks);
  assert.equal(seats.length,64);assert.equal(doors.length,48);
  assert.equal(masks.length,16);
  const layout={id:key,seats:[],entries:[]};
  front.forEach((v,i)=>{
    const seat=seats.readUInt32LE(i*32),pose=seats.readUInt32LE(i*32+4);
    const entry=doors.readUInt32LE(i*24),animation=doors.readUInt32LE(i*24+4);
    assert.deepEqual([seat,pose,entry,animation],[v.seat,v.pose,v.door,v.enter],'座位或入口引用与前排配置不符');
    const move=list(seats,i*32+8,true,TAG.moves),connection=list(doors,i*24+8,true,TAG.connections);
    assert.equal(move.length,12);assert.equal(connection.length,8);
    assert.equal(move.readUInt32LE(4),front[1-i].seat,'座位切换方向错误');
    assert.equal(connection.readUInt32LE(4),seat,'车门与座位关联不一致');
    const keyFor=kind=>meta(kind+'_'+v.side+'_f');
    const seatRef={infoKey:seat,animation:pose,boneKey:keyFor('seat'),linkedKey:keyFor('door')};
    const entryRef={infoKey:entry,animation,boneKey:keyFor('door'),linkedKey:keyFor('handle'),seats:[seat]};
    if(tables){
      for(const [item,info,animations] of [[seatRef,tables.SeatInfo,tables.SeatAnimations],[entryRef,tables.DoorInfo,tables.DoorAnimations]]){
        const detail=info.rows.get(item.infoKey);
        assert(detail&&animations.rows.has(item.animation),'缺少原生动画或入口记录');
        assert.equal(detail.readUInt32LE(16),item.boneKey);
        assert.equal(detail.readUInt32LE(24),item.linkedKey);
      }
    }
    layout.seats.push(seatRef);layout.entries.push(entryRef);
  });
  const access=checkLayout(layout,bones);
  assert(access.bindingsOk,access.issues.join(' / '));
  assert(Buffer.from(data).equals(serialize(key)),'私有布局包含未授权的额外字段');
  return {...access,layoutKey:hex(key),globalTablesChecked:!!tables,
    registrationVerified:false,sharedAnimations:4};
}
function buildLayout(spec){
  const layoutKey=privateKey(spec.id),data=serialize(layoutKey),report=verifyLayout(data,spec);
  return {layoutKey,data,report};
}
module.exports={buildLayout,verifyLayout,privateKey};
