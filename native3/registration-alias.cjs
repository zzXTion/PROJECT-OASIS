'use strict';
// Reuse the desktop application's own startup resource naming contract.
// The command is fixed. Only the validated model identifier is read via stdin.
// Add-Type compiles the two project classes in memory, no garage or file IO API.
const assert=require('node:assert/strict'),path=require('node:path');
const {spawnSync}=require('node:child_process');
const {vise:V}=require('./workshop.cjs');
const aliasScript=[
  "$ErrorActionPreference='Stop'",
  "$names=Get-Content -LiteralPath 'GarageResources.cs' -Raw -Encoding utf8",
  "$startup=Get-Content -LiteralPath 'GarageStartupNames.cs' -Raw -Encoding utf8",
  "$src=$names.Substring(0,$names.IndexOf('// In addition to the browser-side reader'))+'}'+$startup.Substring($startup.IndexOf('namespace Workshop'))",
  "$src+='public static class PrivateNames {public static string[] Resolve(string id){Workshop.GarageNames.CheckTarget(id,true);return new[]{ Workshop.GarageStartupNames.Resolve(id+\"/vehicleinfostr\"), Workshop.GarageStartupNames.Resolve(id+\"/hullinfo\"), Workshop.GarageStartupNames.Resolve(id+\"/handlinginfo\") };}}'",
  'Add-Type -TypeDefinition $src',
  '[PrivateNames]::Resolve([Console]::In.ReadLine())'
].join('\n');
function aliases(id){
  assert(V.validId(id)&&!V.reservedId(id));
  const shell=process.platform==='win32'?path.join(process.env.SystemRoot,'System32','WindowsPowerShell','v1.0','powershell.exe'):'pwsh';
  const result=spawnSync(shell,['-NoProfile','-NonInteractive','-Command',aliasScript],{
    input:id+'\n',encoding:'utf8',cwd:path.resolve(__dirname,'../desktop'),windowsHide:true,timeout:30000
  });
  if(result.error)throw result.error;
  assert.equal(result.status,0,result.stderr);
  const trio=result.stdout.trim().split(/\s+/);
  assert.equal(trio.length,3);
  const output={vehicleinfostr:trio[0],hullinfo:trio[1],handlinginfo:trio[2]};
  for(const [kind,name] of Object.entries(output)){
    assert(/^vs[a-z0-9]{7}$/.test(name));assert.equal(V.metaKey(name),V.metaKey(id+'/'+kind));
  }
  output.vehicleinfo='vm'+V.metaKey(id);
  return output;
}
module.exports={aliases};
