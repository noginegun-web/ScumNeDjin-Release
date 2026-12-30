/* EconomyOverride drafts. Preserve untouched JSON bytes, including unknown keys. */
(function(root){
 'use strict';
 const defaults={'base-purchase-price':'-1','base-sell-price':'-1','delta-price':'-1.0','can-be-purchased':'default','required-famepoints':'-1'};
 const clone=x=>JSON.parse(JSON.stringify(x));
 function parse(raw){
  const doc=JSON.parse(raw.replace(/^\uFEFF/,'')),econ=doc['economy-override'];
  if(!econ||typeof econ!=='object'||!econ.traders||Array.isArray(econ.traders))throw Error('Invalid economy-override / traders');
  for(const rows of Object.values(econ.traders)){
   if(!Array.isArray(rows)||rows.some(r=>!r||typeof r!=='object'||Array.isArray(r)||typeof r['tradeable-code']!=='string'))throw Error('Invalid trader items');
   const codes=rows.map(r=>r['tradeable-code'].toLowerCase());if(new Set(codes).size!==codes.length)throw Error('Duplicate tradeable-code');
  }
  return doc;
 }
 // Find a JSON node without reserialising its neighbours. JSON.parse validates
 // syntax first; duplicate object keys are rejected rather than overwritten.
 function node(raw,path){
  let i=raw.charCodeAt(0)===0xfeff?1:0,found;
  const ws=()=>{while(/\s/.test(raw[i]||'')&&i<raw.length)i++;};
  function string(){const start=i++;while(i<raw.length){if(raw[i++]==='"')return JSON.parse(raw.slice(start,i));if(raw[i-1]==='\\')i++;}throw Error('Invalid string');}
  function value(keys){
   ws();const start=i;
   if(raw[i]==='{'){
    i++;ws();const seen=new Set();
    while(raw[i]!=='}'){
     ws();const key=string();if(seen.has(key))throw Error('Duplicate JSON key');seen.add(key);ws();i++;value([...keys,key]);ws();if(raw[i]!==',')break;i++;
    }i++;
   }else if(raw[i]==='['){i++;ws();let n=0;while(raw[i]!==']'){value([...keys,n++]);ws();if(raw[i]!==',')break;i++;}i++;}
   else if(raw[i]==='"')string();else while(i<raw.length&&!/[\s,}\]]/.test(raw[i]))i++;
   if(keys.length===path.length&&keys.every((x,n)=>x===path[n]))found={start,end:i};
  }
  JSON.parse(raw.replace(/^\uFEFF/,''));value([]);if(!found)throw Error('JSON path not found');return found;
 }
 function patch(raw,path,value){const at=node(raw,path);return raw.slice(0,at.start)+JSON.stringify(value,null,2)+raw.slice(at.end);}
 function validate(field,value){
  if(field==='tradeable-code')return typeof value==='string'&&/^[A-Za-z0-9_][A-Za-z0-9_.-]{0,199}$/.test(value);
  if(field==='can-be-purchased')return ['default','true','false'].includes(String(value));
  if(['base-purchase-price','base-sell-price'].includes(field))return /^(?:-1|\d+(?:\.\d+)?g?)$/.test(String(value));
  if(['delta-price','required-famepoints'].includes(field))return /^(?:-1(?:\.0+)?|\d+(?:\.\d+)?)$/.test(String(value));
  return value===null||['string','number','boolean'].includes(typeof value);
 }
 class Draft{
  constructor(raw){this.raw=raw;this.original=parse(raw);node(raw,[]);this.doc=clone(this.original);this.changed=new Map();}
  get economy(){return this.doc['economy-override'];}
  mark(path){const k=JSON.stringify(path);const get=d=>path.reduce((v,p)=>v[p],d);if(JSON.stringify(get(this.doc))===JSON.stringify(get(this.original)))this.changed.delete(k);else this.changed.set(k,path);}
  set(trader,index,field,value){
   if(!validate(field,value))throw Error('Invalid value: '+field);
   if(trader==='@global'){
    if(field==='traders'||!Object.hasOwn(this.economy,field))throw Error('Unknown setting');
    this.economy[field]=value;this.mark(['economy-override',field]);
   }else{
    const rows=this.economy.traders[trader];if(!rows?.[index]||field==='tradeable-code')throw Error('Unknown item');
    Object.defineProperty(rows[index],field,{value,writable:true,enumerable:true,configurable:true});this.mark(['economy-override','traders',trader]);
   }
  }
  add(trader,code){
   if(!validate('tradeable-code',code))throw Error('Invalid tradeable-code');const rows=this.economy.traders[trader];if(!rows)throw Error('Unknown trader');
   const existing=rows.findIndex(r=>r['tradeable-code'].toLowerCase()===code.toLowerCase());if(existing>=0)return existing;
   rows.push({'tradeable-code':code,...defaults});this.mark(['economy-override','traders',trader]);return rows.length-1;
  }
  remove(trader,index){const rows=this.economy.traders[trader];if(!rows||index<0||index>=rows.length)throw Error('Unknown item');rows.splice(index,1);this.mark(['economy-override','traders',trader]);}
  reset(trader,index){const row=this.economy.traders[trader][index];for(const [k,v] of Object.entries(defaults))if(Object.hasOwn(row,k))row[k]=typeof row[k]==='number'?Number(v):v;this.mark(['economy-override','traders',trader]);}
  multiply(trader,factor){
   if(!Number.isFinite(factor)||factor<=0||factor>100)throw Error('Invalid multiplier');let changed=0,skipped=0;
   for(const row of this.economy.traders[trader])for(const field of ['base-purchase-price','base-sell-price']){
    const old=row[field];if(!/^(?:0|[1-9]\d*)(?:\.\d+)?$/.test(String(old))){skipped++;continue;}
    const value=Math.round(Number(old)*factor*100)/100;row[field]=typeof old==='number'?value:String(value);changed++;
   }
   this.mark(['economy-override','traders',trader]);return {changed,skipped};
  }
  output(){let raw=this.raw;const edits=[...this.changed.values()].map(path=>({path,...node(this.raw,path)})).sort((a,b)=>b.start-a.start);for(const e of edits){const v=e.path.reduce((v,k)=>v[k],this.doc);raw=raw.slice(0,e.start)+JSON.stringify(v,null,2)+raw.slice(e.end);}parse(raw);return raw;}
 }
 const api={Draft,parse,patch,validate,defaults};if(typeof module==='object'&&module.exports)module.exports=api;else root.ScumNedEconomyModel=api;
})(typeof window!=='undefined'?window:globalThis);
