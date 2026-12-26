'use strict';
// Run a read-only batch preview on exported ZIPs. Only a JSON report is saved.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {parseArgs}=require('node:util');
const {loadBundle}=require('./independent.cjs');
const {previewFleet,maxJobs}=require('./fleet.cjs');
async function check(args){
  const {values:{game,out},positionals}=parseArgs({args,allowPositionals:true,options:{game:{type:'string'},out:{type:'string'}}});
  assert(game&&out&&/\.json$/i.test(out)&&positionals.length>=1&&positionals.length<=maxJobs,
    'Usage: node native3/fleet-check.cjs --game dir --out report.json first.zip second.zip');
  const parent=fs.realpathSync(path.dirname(path.resolve(out)));
  const rel=path.relative(fs.realpathSync(game),parent);
  assert(rel==='..'||rel.startsWith('..'+path.sep)||path.isAbsolute(rel),'Choose an output outside the game folder');
  assert(!fs.existsSync(out),'Output already exists');
  const jobs=positionals.map(file=>loadBundle(file));
  const {report}=await previewFleet({game,jobs});
  fs.writeFileSync(out,JSON.stringify(report,null,2),{flag:'wx'});
  return {ids:report.ids,resources:report.resources,handling:report.handling,installable:false,inGameVerified:false};
}
if(require.main===module)check(process.argv.slice(2)).then(console.log).catch(e=>{console.error(e.message);process.exitCode=1});
module.exports={check};
