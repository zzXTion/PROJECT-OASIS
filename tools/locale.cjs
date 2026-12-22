'use strict';
const fs=require('node:fs'),path=require('node:path');
const read=name=>fs.readFileSync(path.join(__dirname,'..',name),'utf8');
// Specific UI wording takes precedence over shared compiler terms.
module.exports=function loadDictionary(){
  const dictionary=Object.create(null);
  const keys=['build','host','base','screen','desk','guide','desktop','polish'];
  keys.push(...fs.readdirSync(path.join(__dirname,'../src/locale'))
    .filter(n=>/^[a-z-]+\d{2}\.tsv$/.test(n)).sort().map(n=>n.slice(0,-4)));
  for(const name of keys) {
    const file='src/locale/'+name+'.tsv';
    const seen=new Set();
    for(const line of read(file).replace(/^\uFEFF/,'').split(/\r?\n/)){
      if(!line)continue;
      const [zh,en,extra]=line.split('\t');
      if(!zh?.trim()||!en?.trim()||extra!==undefined||seen.has(zh)||/\p{Script=Han}/u.test(en))
        throw Error('Invalid or duplicate translation in '+file+' '+line);
      seen.add(zh);
      dictionary[zh]=en;
    }
  }
  return dictionary;
};
