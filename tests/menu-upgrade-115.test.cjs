'use strict';
// Run with node --test tests/menu-upgrade-115.test.cjs. No game or launcher needed.
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {execFileSync}=require('node:child_process');
const root=path.resolve(__dirname,'..');

test('standard F4 installation checks the roster before publication and syncs it afterwards',()=>{
  // Also cover source trees without the optional archived plugin fixtures.
  const setup=fs.readFileSync(path.join(root,'desktop/ProfileSetup.cs'),'utf8');
  const start=setup.indexOf('static object Install(');
  const preflight=setup.indexOf('Independent.EnsureSessionMenus(',start);
  const publish=setup.indexOf('Vice.Publish(',start),upgrade=setup.indexOf('File.Replace(',start);
  const sync=setup.indexOf('SessionMenu(home,d.pair.runner)',start);
  assert(start>=0&&preflight>start&&preflight<publish&&preflight<upgrade);
  assert(sync>publish&&sync>upgrade);
});

test('standard session preserves and repairs registered F4 and VehicleForge indexes',{skip:process.platform!=='win32'},t=>{
  const compiler=path.join(process.env.WINDIR,'Microsoft.NET/Framework64/v4.0.30319/csc.exe');
  const sdk='desktop/vendor/sdk/lib/net462/Microsoft.Web.WebView2.';
  const refs=['System','System.Core','System.Xml','System.Web.Extensions','System.Windows.Forms',
    'System.Drawing','System.IO.Compression','System.IO.Compression.FileSystem','Microsoft.CSharp',sdk+'Core',sdk+'WinForms'];
  // A sandboxed Windows temp directory can exceed the legacy .NET path
  // budget for nested selected/payload and per-car model files.
  const temp=fs.realpathSync(os.tmpdir()),base=temp.length>94?fs.realpathSync(__dirname):temp;
  const dir=fs.mkdtempSync(path.join(base,'om15-'));
  const exe=path.join(dir,'MenuUpgrade115.exe');
  try{
    const kit=process.env.VW_VISE_ZIP,prior=process.env.VW_PRIOR_MENU;
    if(kit&&prior&&fs.existsSync(kit)&&fs.existsSync(prior)){
      fs.copyFileSync(kit,path.join(dir,'vise.zip'));
      fs.copyFileSync(prior,path.join(dir,'prior.asi'));
      execFileSync(compiler,['/nologo','/platform:x64','/target:exe','/define:MENU_LAUNCHER',
        '/out:'+path.join(dir,'stub.exe'),path.join('tests','MenuUpgrade115.cs')],{cwd:root,windowsHide:true,stdio:'inherit'});
      fs.mkdirSync(path.join(dir,'game'));
      for(const name of ['levels','packs','data']){
        const file=path.join(dir,'game',name+'.rpf');
        fs.writeFileSync(file,'',{flag:'wx'});
        execFileSync(path.join(process.env.WINDIR,'System32/fsutil.exe'),['sparse','setflag',file],{cwd:dir,windowsHide:true});
      }
    }else{
      assert(!process.env.VW_VISE_ZIP&&!process.env.VW_PRIOR_MENU,'Check VW_VISE_ZIP and VW_PRIOR_MENU');
      t.diagnostic('Archived VISE zip or prior plugin unavailable. Testing SessionMenu without Setup.Install.');
    }
    execFileSync(compiler,['/nologo','/platform:x64','/target:exe','/codepage:65001','/optimize+','/out:'+exe,
      '/win32manifest:'+path.join('desktop','app.manifest'),
      '/resource:desktop/vendor/ViceHook.dll,VI.Hook.dll','/resource:desktop/vendor/ViceMenu.asi,VI.Menu.asi',
      '/main:Workshop.Profile',...refs.map(r=>'/reference:'+r+'.dll'),path.join('desktop','*.cs'),path.join('tests','MenuUpgrade115.cs')],
      {cwd:root,windowsHide:true,stdio:'inherit'});
    execFileSync(exe,[],{cwd:dir,windowsHide:true,stdio:'inherit'});
  }finally{
    assert.equal(path.dirname(fs.realpathSync(dir)),base);
    assert.equal(fs.realpathSync(dir),dir);
    assert.match(path.basename(dir),/^om15-[a-zA-Z0-9]{6}$/);
    fs.rmSync(dir,{recursive:true,maxRetries:3});
  }
});
