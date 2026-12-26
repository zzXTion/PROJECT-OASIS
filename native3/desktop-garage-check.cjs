'use strict';
// Windows offline garage check. Set VW_GAME to a read-only source of levels,
// packs and data, then run node native3/desktop-garage-check.cjs from the root.
// VW_AUTO_CHECK optionally selects an existing isolated fixture host.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {execFileSync}=require('node:child_process');
const V=require('./workshop.cjs'),{build}=require('./assemble.cjs');
V.native3engine=require('./garage-web.cjs');
require('../src/desktop/00-bridge.js');
require('../src/desktop/03-independent.js');
// Use the real upload, staging, publication and preview readers without opening
// a WebView, discovering profiles, or binding a runner. The host can only work
// under its own newly created fixture directory.
function compileFixture(folder){
  assert.equal(process.platform,'win32');
  const source=path.join(folder,'GarageCheck.cs'),exe=path.join(folder,'GarageCheck.exe');
  fs.writeFileSync(source,String.raw`
using System;
using System.IO;
using System.Linq;
using System.Web.Script.Serialization;

namespace Workshop {
    internal static partial class Profile {
        internal static partial class Independent {
            static void CheckMenuCopies(string root,string rows){
                var expected=GarageFile.Utf8.GetBytes(rows);
                foreach(var name in new[]{Menu,Session})
                    Require(File.ReadAllBytes(Place(root,name)).SequenceEqual(expected),"Incorrect menu bytes: "+name);
            }
            static void CheckBaseMenus(string root,string basis){
                CheckMenuCopies(root,basis);
                Require(!EnsureSessionMenus(root,basis),"An empty or paused group claimed the regular menus");
                CheckMenuCopies(root,basis);
            }
            static void ExpectMenuRefusal(string root,string basis,string reason){
                var prior=new[]{Menu,Session}.ToDictionary(name=>name,name=>File.ReadAllBytes(Place(root,name)));
                bool refused=false;
                try{EnsureSessionMenus(root,basis);}catch(InvalidOperationException){refused=true;}
                Require(refused,"Expected refusal: "+reason);
                foreach(var item in prior)
                    Require(File.ReadAllBytes(Place(root,item.Key)).SequenceEqual(item.Value),"Partial menu write: "+reason);
            }
            static void VerifySessionMenus(InstallPlan p,Group g){
                string root=p.Root,basis=p.MenuText,local=Place(root,Menu),session=Place(root,Session);
                if(g.Selected.Length==0){CheckBaseMenus(root,basis);return;}
                // Build the expected rows independently of both the library and the staged files.
                var expected=basis+String.Concat(g.Cars.Where(c=>!c.Disabled)
                    .Select(c=>c.Id+"\t"+c.Key+"\t"+c.DisplayName+"\n"));
                CheckMenuCopies(root,expected);
                // Existing, correct copies should only be read, even during an upgrade.
                using(File.OpenRead(local))using(File.OpenRead(session))
                    Require(EnsureSessionMenus(root,basis),"Active menu was not preserved");
                if(p.Updated&&p.Action!="disable")return;
                // An old menu upgrade wrote just the regular rows, often zero bytes.
                GarageFile.Save(local,basis);GarageFile.Save(session,basis);
                Require(EnsureSessionMenus(root,basis),"Both menus were left at the base roster");
                CheckMenuCopies(root,expected);
                foreach(string stale in new[]{local,session}){
                    GarageFile.Save(stale,basis);
                    using(File.OpenRead(stale==local?session:local))
                        Require(EnsureSessionMenus(root,basis),"Interrupted update did not recover");
                    CheckMenuCopies(root,expected);
                }
                // A stale first copy must not be repaired before validating the second.
                string foreign="external_car\t"+GarageNames.Model("external_car").ToString("x16")+"\tOutside vehicle\n";
                GarageFile.Save(local,basis);GarageFile.Save(session,expected+foreign);
                ExpectMenuRefusal(root,basis,"foreign session row");
                GarageFile.Save(session,basis);
                ExpectMenuRefusal(root,basis+foreign,"changed base roster");
                var resource=g.Files.First(f=>f.Path.StartsWith(Stream+"addon/",StringComparison.Ordinal)
                    && f.Path.EndsWith(".zmt",StringComparison.Ordinal));
                var file=Place(root,resource.Path);
                var original=File.ReadAllBytes(file);
                var corrupt=(byte[])original.Clone();corrupt[0]^=1;
                try{
                    File.WriteAllBytes(file,corrupt);
                    ExpectMenuRefusal(root,basis,"changed active vehicle resource");
                    Require(File.ReadAllBytes(file).SequenceEqual(corrupt),"Menu repair replaced a vehicle resource");
                }finally{File.WriteAllBytes(file,original);}
                Require(EnsureSessionMenus(root,basis),"Recovery after resource restoration failed");
                CheckMenuCopies(root,expected);
                CheckInventory(root,g,true);
            }
            static void VerifySwitch(InstallPlan p,string archive,string sha){
                string root=p.Root,nonce=Guid.NewGuid().ToString("N"),dir=NextDir(root,nonce);
                if(p.Old==null)CheckBaseMenus(root,p.MenuText);
                var digest=Stage(p,ReadUpload(p,archive,sha),dir);
                var g=Read(dir,digest);
                if(p.Receipt!=null && digest!=p.Receipt){
                    // Simulate an interruption after both renames and before publication.
                    var tx=new SwitchRecord{Next=digest,Previous=p.Receipt,WasActive=p.Active,Nonce=nonce};
                    GarageFile.Save(Place(root,SwitchJournal),GarageFile.Json.Serialize(tx));
                    if(p.Active)Set(root,p.Old,false);
                    MoveGroup(root,Store(root),BackupDir(root,nonce),p.Receipt);
                    MoveGroup(root,dir,Store(root),digest);
                    RecoverSwitch(root);
                    Require(Enabled(root)==p.Active && Token(Store(root))==p.Receipt,Changed);
                    CheckInventory(root,p.Old,p.Active);
                }
                Switch(p,nonce,digest);
                Require(Enabled(root)&&Token(Store(root))==digest&&!File.Exists(Place(root,SwitchJournal)),Changed);
                CheckInventory(root,g,true);
                VerifySessionMenus(p,g);
                var files=g.All.ToDictionary(f=>f.Path);
                foreach(var c in g.Cars){
                    var mid=PreviewEntry(g,c.Id).After;
                    var hi=PreviewEntry(g,c.Id,true).After;
                    Require(PreviewBytes(root,c.Id,mid).Length>0&&PreviewBytes(root,c.Id,mid,hi).Length>0,Changed);
                    Require(PreviewMaterial(root,c.Id,mid,true).Length>0,Changed);
                    Require((PreviewMaterial(root,c.Id,mid,false)!=null)==files.ContainsKey(Textures+c.Id+".vibadge"),Changed);
                    foreach(var f in AssetsFor(Store(root),files,c))
                        Require(File.Exists(Place(root,f.Path))!=c.Disabled,Changed);
                }
                string menu=Place(root,Menu);
                var content=File.ReadAllBytes(menu);
                Require(content.SequenceEqual(File.ReadAllBytes(Place(root,Session))),Changed);
                if(g.Files.Length>0){
                    File.AppendAllText(menu,"external");
                    bool rejected=false;
                    try{Set(root,g,false);}catch(InvalidOperationException){rejected=true;}
                    Require(rejected&&File.ReadAllText(menu).EndsWith("external"),Changed);
                    File.WriteAllBytes(menu,content);
                }
                Set(root,g,false);
                CheckInventory(root,g,false);
                CheckBaseMenus(root,p.MenuText);
                Set(root,g,true);
                CheckInventory(root,g,true);
                Console.WriteLine(GarageFile.Json.Serialize(new{id=p.Id,action=p.Action,count=g.Cars.Length,
                    activeCount=g.Selected.Length,updated=p.Updated,enabled=Enabled(root),files=g.Files.Length}));
            }
            internal static void Fixture(string[] args){
                var folder=Path.GetFullPath(args[1]);
                Require(Path.GetDirectoryName(folder)==Path.GetFullPath(@"local\native3")&&
                    Path.GetDirectoryName(typeof(Profile).Assembly.Location)==folder&&
                    Path.GetFileName(folder).StartsWith("auto-check-")&&GarageFile.Read(Place(folder,"fixture"),4)=="test","Wrong fixture");
                var root=Place(folder,"files");
                var p=Gather(root,Path.GetFullPath(args[2]),args[3],args[4],File.ReadAllText(Place(folder,"menu.txt")));
                if(args[0]=="pause"){Set(root,p.Old,false);return;}
                if(args.Length>=9)p.Manage(args[5],args[6],args[7],Boolean.Parse(args[8]));
                if(args[0]=="plan"){
                    var snap=new{plan=p.Describe(),data=p.Tables.ToDictionary(t=>t.Key,t=>Convert.ToBase64String(t.Value))};
                    var json=new JavaScriptSerializer{MaxJsonLength=48*1024*1024};
                    File.WriteAllText(Place(folder,"plan.json"),json.Serialize(snap));
                }else{
                    Require(args[0]=="commit","Wrong method");
                    VerifySwitch(p,Place(folder,"transfer.zip"),args.Last());
                }
            }
        }
        public static int Main(string[] args){
            try{Independent.Bind();Independent.Fixture(args);return 0;}
            catch(Exception e){Console.Error.WriteLine(e);return 1;}
        }
    }
}
`,{flag:'wx'});
  const sdk='desktop/vendor/sdk/lib/net462/Microsoft.Web.WebView2.';
  const refs=['System','System.Core','System.Xml','System.Web.Extensions','System.Windows.Forms',
    'System.Drawing','System.IO.Compression','System.IO.Compression.FileSystem','Microsoft.CSharp',sdk+'Core',sdk+'WinForms'];
  const compiler=path.join(process.env.WINDIR,'Microsoft.NET/Framework64/v4.0.30319/csc.exe');
  execFileSync(compiler,['/nologo','/platform:x64','/target:exe','/codepage:65001','/optimize+','/out:'+exe,
    '/main:Workshop.Profile','/resource:desktop/vendor/workshop-badges.asi,VI.Badges.asi',
    ...refs.map(name=>'/reference:'+name+'.dll'),path.join('desktop','*.cs'),source],
    {windowsHide:true,stdio:'inherit'});
  return exe;
}
assert(process.env.VW_GAME,'Set VW_GAME to a read-only directory containing levels.rpf, packs.rpf and data.rpf');
const game=path.resolve(process.env.VW_GAME);
const direct=process.env.VW_AUTO_VISE==='1';
if(direct)assert(process.env.VW_AUTO_CHECK,'Direct VISE checks require an isolated fixture host');
fs.mkdirSync('local/native3',{recursive:true});
const work=direct?path.dirname(path.resolve(process.env.VW_AUTO_CHECK)):fs.mkdtempSync(path.resolve('local/native3/auto-check-'));
const autoCheck=process.env.VW_AUTO_CHECK?path.resolve(process.env.VW_AUTO_CHECK):compileFixture(work);
assert(fs.statSync(autoCheck).isFile(),'Missing compiled garage fixture');
if(direct){
  assert.equal(path.dirname(work),path.resolve('local/native3'));
  assert.match(path.basename(work),/^auto-check-[a-f0-9]{12}$/);
  assert.equal(fs.readFileSync(path.join(work,'fixture'),'utf8'),'test');
  assert(!process.env.VW_AUTO_BASE&&!process.env.VW_AUTO_GLB);
}
const root=path.join(work,'files');
const put=(p,b)=>{fs.mkdirSync(path.dirname(p),{recursive:true});fs.writeFileSync(p,b)};
const base=process.env.VW_AUTO_BASE;
console.log(work);
if(!direct)fs.writeFileSync(path.join(work,'fixture'),'test');
const menu=base?fs.readFileSync(path.join(base,'mods/VIWorkshop/addons.tsv')):'';
put(path.join(work,'menu.txt'),menu);
if(!direct){
  for(const p of ['mods/VIWorkshop/addons.tsv','WorkshopSession/VehicleForge/addons.tsv'])put(path.join(root,p),menu);
  for(const p of ['mods/stream','mods/textures/VI-Workshop'])fs.mkdirSync(path.join(root,p),{recursive:true});
}
if(base){
  for(const p of ['mods/stream/vehiclecontent.zmt','mods/stream/vehicles_cars_sport.zmt'])
    put(path.join(root,p),fs.readFileSync(path.join(base,p)));
  if(process.env.VW_AUTO_OLD){
    const dir='WorkshopVehicles/independent-v1',src=path.join(base,dir);
    assert(!fs.existsSync(path.join(src,'enabled'))&&!fs.existsSync(path.join(src,'pending')));
    fs.cpSync(src,path.join(root,dir),{recursive:true});
  }
}
async function check(){
  const D=V.desktop;
  D.available=true;
  D.refresh=async()=>{
    for(const k of ['levels','packs','data']){
      const p=path.join(game,k+'.rpf');
      D.resources[k]={size:fs.statSync(p).size,slice(from,to){return {async arrayBuffer(){
        const fd=fs.openSync(p,'r'),bytes=new Uint8Array(to-from);
        try{assert.equal(fs.readSync(fd,bytes,0,bytes.length,from),bytes.length);return bytes.buffer}
        finally{fs.closeSync(fd)}
      }}}};
    }
  };
  const file=p=>path.join(work,p);
  let snap,args,data,sha,at;
  function run(method,...rest){
    return execFileSync(autoCheck,[method,work,game,...args,...rest],{encoding:'utf8',windowsHide:true,stdio:'pipe'});
  }
  D.call=async(method,a)=>{
    if(method==='garage.independentPlan'){
      args=[a.id,a.displayName||'',...(a.action?[a.action,a.receipt,a.scope,String(a.enabled)]:[])];run('plan');
      snap=JSON.parse(fs.readFileSync(file('plan.json'),'utf8'));return snap.plan;
    }
    assert.equal(a.token,snap.plan.token);
    switch(method){
      case 'garage.independentRead':return Buffer.from(snap.data[a.key],'base64').subarray(a.offset,a.offset+a.size).toString('base64');
      case 'garage.independentBegin':data=Buffer.alloc(a.size);sha=a.sha256;at=0;return;
      case 'garage.independentWrite':assert.equal(at,a.offset);at+=Buffer.from(a.bytes,'base64').copy(data,at);return;
      case 'garage.independentCommit':
        assert.equal(at,data.length);assert.equal(sha,await V.io.digest(data));
        put(file('transfer.zip'),data);data=null;
        return JSON.parse(run('commit',sha));
      case 'garage.independentCancel':return;
      default:throw Error(method);
    }
  };
  if(process.env.VW_AUTO_GLB){
    const job=require('./independent.cjs').loadBundle(process.env.VW_AUTO_SPEC);
    const cfg=JSON.parse(Buffer.from(job.files['settings.json']));
    const result=await build({bytes:fs.readFileSync(process.env.VW_AUTO_GLB),splits:cfg.splits},cfg);
    console.log('source',await D.installIndependent(result,'Fixture GLB'));
  }
  const sample=await build({bytes:V.demo.create('addon'),front:'+Z'},{id:'independent_demo'});
  if(direct){
    const {oasisReplace}=require('./oasis-replace.cjs');
    const replacement=await oasisReplace({...sample,target:'emerus'});
    put(file('replace.zip'),replacement.bytes);
    args=[];console.log(run('check').trim());
    // Optional end-to-end first install with an actual textured car bundle.
    if(process.argv[2]==='--vehicle'){
      const vehicle=require('./independent.cjs').loadBundle(process.argv[3]);
      const id=vehicle.summary.id,rel='data/ttdb/vehicles/ttdb_vehicles.ttpf';
      const hostPool=path.join(root,rel),gamePool=path.join(game,rel);
      const {checkTextureIndex}=require('./garage-group.cjs');
      assert(!fs.existsSync(hostPool));
      const result=await D.installIndependent(vehicle,'Fixture vehicle');
      assert(result.enabled&&result.count===1&&result.id===id);
      assert.equal(fs.readFileSync(path.join(root,'mods/VIWorkshop/addons.tsv'),'utf8').split('\t')[0],id);
      assert.equal(fs.statSync(hostPool).nlink,1);
      assert.equal(fs.statSync(hostPool).size,fs.statSync(gamePool).size);
      checkTextureIndex(root);checkTextureIndex(game);
      const folder=path.join(root,'mods/textures/VI-Workshop');
      const maps=fs.readdirSync(folder).filter(f=>f.endsWith('.dgtex'));
      assert.equal(maps.length,2);
      for(const kind of ['color','normal']){
        const bytes=Buffer.from(vehicle.files['badges/'+id+'.'+kind+'.dgtex']);
        assert(maps.some(f=>fs.readFileSync(path.join(folder,f)).equals(bytes)),kind+' atlas');
      }
      console.log('First vehicle install, menu, independent pool and both atlases verified:',id);
      return;
    }
  }
  const a=await D.installIndependent(sample,'Independent demo');console.log('append',a);
  if(direct)console.log(run('coexist').trim());
  const b=await D.installIndependent(sample,'Updated demo');console.log('update',b);
  assert(!a.updated&&b.updated&&b.count===a.count);
  assert.deepEqual(await D.installIndependent(sample,'Updated demo'),b);
  if(!base&&!process.env.VW_AUTO_GLB){
    const key='independent_demo',second='second_demo';
    const own=path.join(root,'WorkshopVehicles/independent-v1');
    const receipt=()=>fs.readFileSync(path.join(own,'receipt'),'utf8');
    function inventory(){
      const group=JSON.parse(fs.readFileSync(path.join(own,'group.json'),'utf8'));
      const enabled=fs.existsSync(path.join(own,'enabled'));
      const scope=require('node:crypto').createHash('sha256').update(root.toUpperCase()).digest('hex');
      return {enabled,canChange:true,scope,receipt:receipt(),cars:group.Cars.map(c=>({id:c.Id,disabled:c.Disabled||!enabled,
        previewKey:(group.Library||group.Files).find(f=>f.Path.endsWith('/addon/'+c.Id+'_mid.zft')).After}))};
    }
    const live=()=>fs.readFileSync(path.join(root,'mods/VIWorkshop/addons.tsv'),'utf8').split('\n').filter(Boolean).map(row=>row.split('\t')[0]);
    const manage=async(action,id,g=inventory())=>D.manageIndependent(action,g.cars.find(c=>c.id===id),g);
    const other=await build({bytes:V.demo.create('addon'),front:'+Z'},{id:second,appearance:'source',vehicleClass:0});
    const stale=inventory();
    await D.installIndependent(other,'Second demo');
    assert.deepEqual(live(),[key,second]);
    await assert.rejects(manage('delete',key,stale));
    assert.deepEqual(live(),[key,second]);
    await manage('disable',second);assert.deepEqual(live(),[key]);
    assert(inventory().cars[1].disabled);
    await D.installIndependent(sample,'Updated demo');assert.deepEqual(live(),[key]);
    await manage('disable',key);assert.deepEqual(live(),[]);
    await manage('enable',second);assert.deepEqual(live(),[second]);
    await manage('enable',key);assert.deepEqual(live(),[key,second]);
    args=[key,'Updated demo'];run('pause');assert.deepEqual(live(),[]);
    await manage('enable',key);assert.deepEqual(live(),[key]);
    await manage('delete',second);assert.deepEqual(live(),[key]);assert.equal(inventory().cars.length,1);
    await manage('delete',key);assert.deepEqual(live(),[]);assert.deepEqual(inventory().cars,[]);
    await D.installIndependent(sample,'Fresh install');assert.deepEqual(live(),[key]);
    console.log('Per-car pause, resume, stale request rejection, last deletion, retained assets and reinstall verified');
  }
  const dirs=fs.readdirSync(path.join(root,'WorkshopVehicles'));
  assert.equal(dirs.filter(n=>n.includes('-previous-')).length,1);
  assert.equal(dirs.filter(n=>n.includes('-next-')).length,0);
  console.log('Idempotent install, one backup and file recovery verified');
}
check().catch(e=>{console.error(e);process.exitCode=1});
