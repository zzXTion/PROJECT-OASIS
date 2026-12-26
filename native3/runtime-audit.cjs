'use strict';
// node native3/runtime-audit.cjs --runner <runner directory> --id <vehicle id>
// Read only the four runtime logs. Return a whitelist of facts, never excerpts,
// filesystem paths, exception details, memory addresses or machine information.
const fs=require('node:fs'),path=require('node:path');
require('../src/vise/01-contract.js');
const {validId,hashId,metaKey}=globalThis.VW.vise;
const {handlingPath}=require('./registration-mounts.cjs');

const files={launcher:'logs/launcher.log',vise:'vise.log',hook:'mods/ViceHook.log',crash:'data/7952987A/crashes.log'};
function readLog(file){
  let fd;
  try{
    fd=fs.openSync(file,'r');
    const stat=fs.fstatSync(fd);
    if(!stat.isFile())return {state:'unreadable'};
    const length=Math.min(stat.size,4*1024*1024),bytes=Buffer.alloc(length);
    const n=fs.readSync(fd,bytes,0,length,stat.size-length);
    const after=fs.fstatSync(fd);
    if(n!==length||stat.size!==after.size||stat.mtimeMs!==after.mtimeMs)return {state:'changing'};
    const rows=bytes.toString('utf8').replace(/^\uFEFF/,'').split(/\r?\n/);
    if(length<stat.size)rows.shift(); // partial line at the boundary
    return {rows,mtime:stat.mtimeMs};
  }catch(e){
    return {state:e.code==='ENOENT'?'missing':'unreadable'};
  }finally{if(fd!==undefined)fs.closeSync(fd)}
}

function boot(log,now){
  if(log.state)return {state:log.state};
  const marker=/^\[stderr\]\s+(\S+)\s+INFO vodka: vodka build version=/;
  const i=log.rows.findLastIndex(s=>marker.test(s));
  if(i<0)return {state:'unknown'};
  const rows=log.rows.slice(i+1);
  if(rows.some(s=>/^\[launcher\] Play\b(?! finished\b)/.test(s)))return {state:'starting'};
  const t=Date.parse(log.rows[i].match(marker)[1]);
  if(!Number.isFinite(t)||t>now+1000||t>log.mtime+1000)return {state:'unknown'};
  return {state:'latest',t,rows};
}
const norm=s=>s.trim().replaceAll('\\','/').replace(/\/+$/,'').toLowerCase();
function localClock(t){
  const d=new Date(t);
  return ((d.getHours()*60+d.getMinutes())*60+d.getSeconds())*1000+d.getMilliseconds();
}
function event(line){
  const m=line.match(/^\[([01]\d|2[0-3]):([0-5]\d):([0-5]\d)\.(\d{3})\] (.*)$/);
  if(m)return {ms:((+m[1]*60 + +m[2])*60 + +m[3])*1000 + +m[4],text:m[5]};
}
function elapsed(ms,t){
  const dt=ms-localClock(t);
  return dt < -43200000 ? dt+86400000 : dt > 43200000 ? dt-86400000 : dt;
}
// Like GarageMenuEvidence, do not carry over rows from another boot or runner.
// VISE has no wall clock, so root and last-write time are its only time anchors.
function current(log,start,runner,hook){
  if(log.state)return {state:log.state};
  if(log.mtime<start)return {state:'stale'};
  const marker=hook?/^\[[^\]]+\] ViceHook \d/:/^\[INFO\] vise_core bootstrap started;/;
  const i=log.rows.findLastIndex(s=>marker.test(s));
  if(i<0)return {state:'unanchored'};
  const line=log.rows[i];
  const root=line.match(hook?/ in (.+)$/ : /; root=(.+)$/);
  if(!root||norm(root[1])!==norm(runner)+(hook?'/mods':''))return {state:'other-runner'};
  let t=start;
  if(hook){
    const e=event(line);
    if(!e||Math.abs(elapsed(e.ms,start))>10000)return {state:'unanchored'};
    t+=elapsed(e.ms,start);
    if(t>log.mtime+1000)return {state:'unanchored'};
  }
  return {state:'current',rows:log.rows.slice(i+1),t,mtime:log.mtime};
}

const streamStates=['bound','registered_addon','intercepted_at_mount','bind_failed'];
const tally=()=>Object.fromEntries(streamStates.map(key=>[key,0]));
function vfsSummary(rows,id,runner){
  const base=norm(runner)+'/mods/stream/vi-workshop-addons/';
  const owner=metaKey(id);
  const names=new Map([['vg'+owner+'.zmt','geometry'],['vm'+owner+'.zmt','vehicleinfo']]);
  for(const suffix of ['','_hi','_mid'])names.set(id+suffix+'.zft','model'+suffix);
  const keys=new Map(['vehicleinfostr','hullinfo','handlinginfo'].map(kind=>[metaKey(id+'/'+kind),kind]));
  const result={private:tally(),vehiclecontent:tally(),classes:tally(),vehiclehandling:tally(),
    platformScanned:false,handlingRedirects:0};
  const seen=new Set(),registered=new Set();
  for(const line of rows){
    const vfs=line.match(/^\[(?:INFO|WARN|ERROR|DEBUG)\] \[vise-vfs\] (.+)$/);
    if(!vfs)continue;
    const text=norm(vfs[1]);
    if(/^initial scan: [1-9]\d* loose override/.test(text)&&/\[[^\]]*\bplatform:\//.test(text))result.platformScanned=true;
    const redirect=text.match(/^redirect\s+(\S+)\s+->\s+\S/);
    if(redirect&&redirect[1]===handlingPath)result.handlingRedirects++;
    const stream=text.match(/^\[stream:(\w+)\]\s+(.+\.(?:zft|zmt))(?: \(|$)/);
    if(!stream||!streamStates.includes(stream[1])||!stream[2].startsWith(base))continue;
    const [,state,file]=stream,rel=file.slice(base.length);
    let group,slot=rel;
    if(rel==='vehiclecontent.zmt')group='vehiclecontent';
    else if(rel==='vehiclehandling.zmt')group='vehiclehandling';
    else if(/^vehicles_[a-z0-9_-]+\.zmt$/.test(rel))group='classes';
    else if(rel.startsWith('addon/')){
      const name=rel.slice(6);
      slot=names.get(name);
      if(/^vs[a-z0-9]{7}\.zmt$/.test(name))slot=keys.get(metaKey(name.slice(0,-4)));
      if(!slot)continue;
      group='private';
      if(state==='registered_addon')registered.add(slot);
    }else continue;
    if(!seen.has(state+':'+slot)){result[group][state]++;seen.add(state+':'+slot)}
  }
  result.missingPrivate=[...names.values(),...keys.values()].filter(slot=>!registered.has(slot));
  return result;
}

const seatState=()=>({observer:'unseen',press:false,enter:false,driver:false,settle:false,drive:false,exit:false});
const menuState=()=>({catalog:'unseen',spawn:'unseen',seat:seatState()});
function menuSummary(session,id){
  const key=hashId(id);
  let result=menuState(),token,unloaded=false,t=session.t;
  for(const line of session.rows){
    const e=event(line);
    if(!e)continue;
    const s=e.text;
    if(!/^(?:plugin ViceMenu\.asi |VIWorkshop: |ViceMenu: Lua VishvaObserve: VO1 )/.test(s))continue;
    const gap=elapsed(e.ms,t);
    if(gap<0||t+gap>session.mtime+1000)return {state:'ambiguous'};
    t+=gap;
    if(/^plugin ViceMenu\.asi (?:un)?loaded$/.test(s)){
      result=menuState();token=undefined;unloaded=s.endsWith(' unloaded');continue;
    }
    if(unloaded)continue;
    if(s.startsWith('VIWorkshop: index ')){
      result=menuState();token=undefined;continue;
    }
    const row=s.match(/^VIWorkshop: (catalog|spawn) id=([a-z0-9_]{1,48}) (.+)$/);
    if(row&&row[2]===id){
      if(row[1]==='catalog'){
        const m=row[3].match(/^valid=([01]) vehicle=([01]) key=([\da-f]{16})$/i);
        result.catalog=!m?'invalid-row':m[3].toLowerCase()!==key?'key-mismatch':
          m[1]!=='1'?'invalid':m[2]!=='1'?'not-vehicle':'vehicle';
      }else{
        const m=row[3].match(/^verified=([01]) key=([\da-f]{16})(?: reason=(ok|refused|unregistered|legacy-registration|unavailable|identity))?$/i);
        result.spawn=!m?'invalid-row':m[2].toLowerCase()!==key?'key-mismatch':
          m[1]==='1'?(!m[3]||m[3]==='ok'?'verified':'invalid-row'):(m[3]==='ok'?'invalid-row':m[3]||'unverified');
      }
      continue;
    }
    const obs=s.match(/^ViceMenu: Lua VishvaObserve: VO1 ([0-9a-f]{12}) (.+)$/);
    if(!obs)continue;
    if(obs[2]==='ready'){
      token=obs[1];result.seat=seatState();result.seat.observer='ready';continue;
    }
    if(token!==obs[1])continue;
    if(obs[2]==='stopped'){token=undefined;result.seat.observer='stopped';continue}
    // VO1 "drive" is the seat sampler after 1800 ms. It does not prove motion.
    const sample=obs[2].match(/^([\da-f]{16}) \d+ (?:P (press|enter|driver)|S (settle|drive|exit))(?: |$)/);
    if(sample&&sample[1]===key)result.seat[sample[2]||sample[3]]=true;
  }
  return result;
}

function crashSummary(log,session,id){
  const launcher=session.rows;
  const assertion=launcher.some(l=>/^\[launcher\] Game Assertion \/ Breakpoint\b/.test(l));
  const failed=launcher.some(l=>/^\[launcher\] Crash\b|^\[stderr\] larp: unhandled exception\b/.test(l));
  const status={state:log.state||'unanchored',kind:assertion?'assertion':failed?'exception':'unseen',ownerKeySeen:false};
  if(log.state)return status;
  const i=log.rows.findLastIndex(s=>s.startsWith('unix time '));
  if(i<0)return status;
  const record=log.rows[i].match(/^unix time (\d+), process \d+$/);
  if(!record)return status;
  const t=Number(record[1])*1000;
  if(t+999<session.t||log.mtime<session.t){status.state='stale';return status}
  if(t>log.mtime+1000)return status;
  const rows=log.rows.slice(i+1);
  const exception=rows.find(l=>/^larp: unhandled exception\b/.test(l));
  if(!exception)return status;
  status.state='current';
  status.kind=/exception 0x80000003\b/i.test(exception)?'assertion':
    /exception 0xc0000005\b/i.test(exception)?'access-violation':'exception';
  // A model key in this record is a correlation only, never a cause.
  const key=new RegExp('\\b0x0*'+metaKey(id)+'\\b','i');
  status.ownerKeySeen=rows.some(l=>key.test(l));
  return status;
}

function analyze({runner,id,logs,now=Date.now()}){
  if(!validId(id))throw Error('Invalid vehicle ID');
  const session=boot(logs.launcher,now);
  if(session.state!=='latest')return {session:session.state};
  const v=current(logs.vise,session.t,runner,false),h=current(logs.hook,session.t,runner,true);
  return {session:'latest',bootUtc:new Date(session.t).toISOString(),
    playFinished:session.rows.some(row=>/^\[launcher\] Play finished\b/.test(row)),
    vfs:v.rows?{state:v.state,...vfsSummary(v.rows,id,runner)}:{state:v.state},
    menu:h.rows?{state:h.state,...menuSummary(h,id)}:{state:h.state},
    crash:crashSummary(logs.crash,session,id)};
}

function audit({runner,id,snapshot}){
  runner=path.resolve(runner);
  const logs={};
  for(const [kind,file] of Object.entries(files)){
    logs[kind]=readLog(snapshot?path.join(snapshot,path.basename(file)):path.join(runner,file));
  }
  return analyze({runner,id,logs});
}

if(require.main===module){
  try{
    const args=process.argv.slice(2);
    if(args.length!==4||!['--runner','--id'].every(k=>args[0]===k||args[2]===k))throw Error();
    const id=args[args.indexOf('--id')+1],runner=args[args.indexOf('--runner')+1];
    if(!validId(id)||!runner||!fs.statSync(runner).isDirectory())throw Error();
    console.log(JSON.stringify(audit({runner,id}),null,2));
  }catch{
    console.error('Usage: node native3/runtime-audit.cjs --runner <directory> --id <vehicle-id>');
    process.exitCode=2;
  }
}
module.exports={audit,analyze};
