'use strict';
// Grouping assigns mechanical ownership. Derive an optical role separately
// for each restored piece, in vehicle coordinates, without editing the GLB.
const artwork=/screen|display|dashboard|instrument|interior|cockpit|cluster|gauge|console|button|decal|badge|emblem|logo|sticker|letter|plate|reflector|仪表|内饰|显示|车标|屏幕|贴花|车牌|反光板/i;
const mount=/housing|bracket|frame|rubber|gasket|seal|trim|mount|bezel|backface|碳纤|橡胶|支架|窗框|灯壳|镜壳|底座/i;
const mirror=/mirror|镜片|镜面|后视镜/i;
const pane=/glass|glazing|window|windscreen|windshield|玻璃|车窗|挡风/i;
const lamp=/lamp|light|lens|indicator|blinker|turn.?signal|灯|透镜/i;
const signal=/amber|orange|橙|琥珀/i;
const editable=['role','glassBinding','windowMode','attach','member','mirrorLens','cabinFinish','paintable','color'];

function prepare(model,spec,axes,scale){
  const group=new Map();
  for(const {key,ids} of spec.grouping?.groups??[])for(const id of ids)group.set(id,key);
  const b=model.bounds;
  const [W,L,H]=axes.map(a=>scale*(b[Math.abs(a)+2]-b[Math.abs(a)-1]));
  return (p,e,box)=>{
    const key=group.get(p.id),bound=spec.bindings?.[p.id];
    if(!key||editable.some(k=>e[k]!=null)||spec.lampCovers?.parts?.[p.id]||
       p.reason==='来自先前保存的分件标注'||!(W>0&&L>0&&H>0))return;
    const door=/^door_[lr][fr]$/.test(key);
    if(bound!=null&&bound!=='chassis'&&!(door&&/^door_[dp]side_[fr]$/.test(bound)))return;
    const fallback=p.role==='其他'||p.role==='车身';
    if(!fallback&&p.role!=='车灯'&&!(door&&p.role==='车门'))return;
    const label=p.name+' '+p.material;
    const x=(box[0]+box[3])/(2*W),y=(box[1]+box[4])/(2*L),z=(box[2]+box[5])/(2*H);
    const w=(box[3]-box[0])/W,l=(box[4]-box[1])/L,h=(box[5]-box[2])/H;
    const ax=Math.abs(x),ay=Math.abs(y);
    const mat=model.document?.materials?.[p.materialIndex];
    const [r=0,g=0,b=0]=mat?.emissiveFactor??[];
    const energy=Math.max(r,g,b)*(mat?.extensions?.KHR_materials_emissive_strength?.emissiveStrength??1);
    const clear=p.alphaMode==='BLEND'&&p.alpha>.015&&p.alpha<.95;
    if(key==='glass'||door){
      if(!clear||energy>0||p.textures?.emission||!(fallback||p.role==='车门')||
         mount.test(label)||mirror.test(label)||lamp.test(label)||
         artwork.test(label.replace(/windscreen/ig,'')))return;
      const side=box[0]*box[3]>0&&ax>.22&&w<.23&&l>.047&&l<.46;
      const across=!door&&ax<.13&&w>.28&&l<.83;
      // The glass pane resolver deliberately keeps shallow roof panels
      // static. They still need the glass material instead of a dark paint.
      if(across&&z>.3&&h<.06&&l>.09&&pane.test(label))return {role:'玻璃'};
      const rear=across&&y<-.38&&w>.4&&h>.1&&pane.test(label);
      if((side||across)&&z>.025&&(ay<.39||rear)&&h>.06&&h<.64&&
         (pane.test(label)||key==='glass'&&p.imageIndex==null&&p.alpha<.75&&h>.11))
        return {role:'玻璃'};
      return;
    }
    if(artwork.test(label)||mount.test(label))return;
    if(/^mirror_[lr]$/.test(key)){
      if(fallback&&mirror.test(label)&&!/(paint|case|carbon|plastic|cover|镜座)/i.test(label)&&
        !energy&&p.alphaMode==='OPAQUE'&&p.metalness>.7&&p.roughness<.22&&
        ax>.285&&ay<.32&&z>-.06&&w>.018&&w<.17&&l<.04&&h>.02&&h<.19&&
        box[4]-box[1]<.55*(box[3]-box[0]))return {role:'后视镜'};
      return;
    }
    if(!/^lamp_(?:[lr][fr]|front|rear)$/.test(key)||mirror.test(label)||
       !(fallback||p.role==='车灯')||h>.38||Math.abs(z)>.4)return;
    const face=ay>.28&&l<.22&&Math.min(Math.abs(box[1]),Math.abs(box[4]))>.16*L&&
      (ax>.105||w>.36)&&box[1]*box[4]>0;
    if(clear){
      if(face&&fallback&&!energy&&lamp.test(label)&&spec.lampCovers?.mode!=='off'&&
        /glass|lens|透镜|灯罩/i.test(label))return {role:'车灯'};
      return;
    }
    if(!Number.isFinite(energy)||energy<=.001||p.alphaMode!=='OPAQUE')return;
    // Independent amber sources in a corner assembly. Never redirect
    // a named fog, side or dedicated beam solely because of its colour.
    if(signal.test(label)&&!/(?:fog|side|marker|beam|brake|stop|reverse|雾灯|侧标|刹车|倒车)/i.test(label)&&
       r>0&&g>.08*r&&g<.7*r&&b<.15*g&&ax>.16&&
       (y>0?box[4]:-box[1])>.32*L&&l<.42)return {role:'车灯',amberSignal:true};
    if(!face)return;
    // A broad, low, red strip can be mounted on the centre damage joint
    // yet span both tail lamps. Exclude narrow/high third-stop strips.
    if(key==='lamp_rear'&&y<-.3&&z<.23&&box[0]<-.21*W&&box[3]>.21*W&&
       r>3*Math.max(g,b)&&!/chmsl|stop|brake|fog|刹车|制动|雾灯/i.test(label))
      return {role:'车灯',wideTail:true};
    if(fallback)return {role:'车灯'};
  };
}
module.exports={prepare};
