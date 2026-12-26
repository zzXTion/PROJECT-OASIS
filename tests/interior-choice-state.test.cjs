'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm');
const V=require('../native3/workshop.cjs'),fflate=require('../vendor/fflate-0.8.2.js');
const clone=value=>JSON.parse(JSON.stringify(value));
const rows=[
  {id:'part',zone:0,stamp:'0123456789abcdef',selector:43,mode:'source'},
  {id:'part',zone:1,stamp:'b123456789abcdef',selector:40,mode:'solid',color:'#abcDEF'},
  {id:'split',zone:0,stamp:'d123456789abcdef',selector:7,mode:'stock'}
];
// Real project I/O and editor state. The harness supplies inert paint and
// axle controls, and observes invalidation without invoking a renderer.
function editor(){
  class Node {
    constructor(){this.dataset={}}
    get nextSibling(){return this}
    add(){} append(){} after(){} insertAdjacentHTML(){}
    querySelector(){return new Node()}
    querySelectorAll(k){return k==='input'?[new Node(),new Node()]:[]}
  }
  let file,busy=false,changes=0;
  const VW={model:V.model,creation:V.creation,io:V.io,i18n:{locale:'en'},ui:{
    paintFinishName:k=>k,oasisSurfaces:()=>({simple(){}}),
    download:({name,bytes})=>{file=new File([bytes],name)}
  }};
  const env=vm.createContext({VW,fflate,TextEncoder,TextDecoder,Uint8Array,File,Option:class{},document:{createElement:()=>new Node()}});
  for(const id of ['11-oasis-home','11-oasis-look'])
    vm.runInContext(fs.readFileSync(require.resolve('../src/ui/'+id+'.js'),'utf8'),env);
  const state={model:{parts:[]},paintIds:[],removed:new Set()};
  const ctx={locked:()=>busy,change:()=>changes++,get:()=>state};
  const look=VW.ui.oasisLook(ctx,{paint:new Node(),wheels:new Node(),cabin:new Node()});
  return {look,changes:()=>changes,lock:flag=>{busy=flag},check:VW.ui.oasisLook.check,
    async roundTrip(){
      const bytes=V.demo.create('addon'),source=await V.io.digest(bytes);
      VW.ui.oasisProjects.save({name:'test.glb'},bytes,{format:'vishva-settings/1',values:{},source,...look.save()});
      return VW.ui.oasisProjects.read(file,async (sourceFile,p)=>{
        assert.deepEqual(new Uint8Array(await sourceFile.arrayBuffer()),new Uint8Array(bytes));
        return p.oasisLook;
      });
    }};
}
test('cabin choices round-trip independently of source edits and reset without losing other controls',async()=>{
  const a=editor(),draft=clone(rows);
  assert.equal(a.look.save().oasisLook,undefined);
  a.lock(true);a.look.applyCabinOverrides(draft);assert.equal(a.changes(),0);
  a.lock(false);a.look.applyCabinOverrides(draft);assert.equal(a.changes(),1);
  draft[0].id='other';
  a.look.cabinOverrides()[1].color='#000000';
  a.look.save().oasisLook.cabinOverrides.pop();
  assert.deepEqual(clone(a.look.cabinOverrides()),rows);
  assert.deepEqual(clone(a.look.edits(false)),{});
  const archived=await a.roundTrip(),b=editor();
  b.check(archived);b.look.restore(archived);archived.cabinOverrides.splice(0);
  assert.deepEqual(clone(b.look.cabinOverrides()),rows);
  const legacy={color:'#336699',front:[1,2,3],rear:[0,0,0],cabinTint:'raw'};
  b.look.restore(legacy);assert.deepEqual(clone(b.look.cabinOverrides()),[]);
  b.look.applyCabinOverrides(rows);b.look.applyCabinOverrides([]);
  assert.deepEqual(clone(b.look.save().oasisLook),legacy);
  b.look.restore(undefined);assert.equal(b.look.save().oasisLook,undefined);
});
test('invalid cabin settings are rejected before changing the active project',()=>{
  const a=editor(),look=a.look;
  look.applyCabinOverrides(rows);
  const base=look.save().oasisLook;
  const invalid=[null,{},['row'],[null],[rows[0],{...rows[1],zone:0}],
    [{...rows[1],color:'blue'}],[{...rows[1],color:undefined}],
    Array.from({length:2049},(_,zone)=>({...rows[0],zone})),
    ...[{id:''},{id:'x\0y'},{id:'x'.repeat(257)},{zone:-1},{zone:1.5},{zone:65536},{stamp:'bad'},
      {selector:11},{selector:'7'},{mode:'solid'},{mode:'stock',selector:54},{mode:'auto'},
      {color:'#113355'},{opaque:true}].map(p=>[{...rows[0],...p}])];
  for(const value of invalid){
    const settings={...base,cabinOverrides:value};
    assert.throws(()=>a.check(settings),/Invalid cabin/);
    assert.throws(()=>look.restore(settings),/Invalid cabin/);
    assert.throws(()=>look.applyCabinOverrides(value),/Invalid cabin/);
    assert.equal(a.changes(),1);
    assert.deepEqual(clone(look.cabinOverrides()),rows);
  }
});
