'use strict';
// Shared 1.0.2.1 colour identifiers, sampled across the sRGB gamut from the
// f1379639 catalogue. The VST paint row stores the key, not a packed RGB word.
// No vehicle, preset, game file or per-model material is needed at build time.
const colours=Object.freeze([
  [0x2a13d29a,'#0d0d0d'],[0x26400a11,'#232323'],[0xb1762cae,'#474747'],
  [0x0d66e632,'#7d7670'],[0x046e6f99,'#8e9ba3'],[0xb6ceac22,'#bebebe'],
  [0xd25f5df8,'#d7d7d7'],[0x875a01c9,'#e6e6e6'],[0x25db934e,'#ffffff'],
  [0x9872324c,'#9e0000'],[0x222c7fe7,'#d40000'],[0xc4839bb0,'#e05707'],
  [0x4b836408,'#f27e11'],[0x0c191da8,'#feae1d'],[0xb8af7287,'#ffda04'],
  [0x7161974d,'#6eb800'],[0xb7d8d206,'#4bc415'],[0xb3b652ea,'#1ab14b'],
  [0x70591197,'#0d5713'],[0x5d7a1836,'#19b3b0'],[0xe453b5aa,'#0ca7c3'],
  [0x2b155f63,'#107df0'],[0x5e0a878b,'#0637c2'],[0x2ed3446a,'#112d69'],
  [0x0da12190,'#862ecc'],[0x72ebf56d,'#db2c7b'],[0x70f44e41,'#d68383'],
  [0x924fa6b3,'#784d18'],[0x7c2aaaa5,'#d6a97c'],[0xc5b2ffa7,'#decfb8']
].map(([key,rgb])=>Object.freeze({key,rgb})));

const channels=rgb=>[1,3,5].map(i=>parseInt(rgb.slice(i,i+2),16));
const samples=colours.map(({rgb})=>channels(rgb));
// Squared Euclidean distance in the original 8-bit sRGB channels. Keep the
// first entry on ties so browser and command-line exports select the same key.
function nearest(rgb){
  if(typeof rgb!=='string'||!/^#[0-9a-f]{6}$/i.test(rgb))throw new TypeError('Expected an sRGB colour in #rrggbb format');
  const [r,g,b]=channels(rgb);
  let best=0,distance=Infinity;
  for(let i=0;i<samples.length;i++){
    const [x,y,z]=samples[i],d=(r-x)**2+(g-y)**2+(b-z)**2;
    if(d<distance){distance=d;best=i}
    if(!d)break;
  }
  return colours[best];
}

module.exports={nearest,colours};
