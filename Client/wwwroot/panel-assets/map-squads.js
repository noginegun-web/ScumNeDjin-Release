/* Administrative map presentation; never sends gameplay commands. */
(function(global){
  'use strict';
  function indexSquads(rows){
    const squads=new Map(),steams=new Map(),profiles=new Map();
    for(const row of rows||[]){
      const id=String(row.squadId||row.id||'');if(!/^[1-9]\d*$/.test(id))continue;
      if(!squads.has(id))squads.set(id,{id,name:String(row.squadName||row.name||id),members:new Set()});
      for(const member of (Array.isArray(row.members)?row.members:[row])){
        const steam=String(member.memberSteamId||member.steamId||''),profile=String(member.memberProfileId||member.profileId||'');
        if(/^\d{17}$/.test(steam)){squads.get(id).members.add(steam);steams.set(steam,steams.has(steam)&&steams.get(steam)!==id?null:id);}
        if(/^[1-9]\d*$/.test(profile))profiles.set(profile,profiles.has(profile)&&profiles.get(profile)!==id?null:id);
      }
    }
    return {squads,steams,profiles};
  }
  function ownerSquad(row,kind,index){
    const direct=String(row.squadId||'');if(index.squads.has(direct))return direct;
    const id=String(kind==='player'?(row.steamId||row.SteamId||row.steam||''):(row.ownerSteamId||row.lockOwnerSteamId||''));
    if(index.steams.has(id))return index.steams.get(id)||'';
    return index.profiles.get(String(kind==='player'?(row.profileId||row.userProfileId||''):(row.ownerProfileId||row.lockOwnerProfileId||'')))||'';
  }
  function cluster(points,distance=40){
    const groups=[];
    for(const p of points){const match=groups.find(g=>Math.hypot(g[0].x-p.x,g[0].y-p.y)<distance);if(match)match.push(p);else groups.push([p]);}
    return groups;
  }
  const overlaps=(a,b)=>a.x<b.x+b.w+3&&a.x+a.w+3>b.x&&a.y<b.y+b.h+3&&a.y+a.h+3>b.y;
  function placeLabels(points,width,height){
    const occupied=points.map(p=>({x:p.x-17,y:p.y-17,w:34,h:34})),labels=[];
    for(const p of points){
      const w=Math.max(48,Math.min(160,String(p.name).length*7+14)),h=21;
      const candidates=[{x:p.x+22,y:p.y-h/2,w,h},{x:p.x-w/2,y:p.y-40,w,h},{x:p.x-w-22,y:p.y-h/2,w,h},{x:p.x-w/2,y:p.y+22,w,h}];
      const r=candidates.find(r=>r.x>=4&&r.y>=4&&r.x+r.w<=width-4&&r.y+r.h<=height-4&&!occupied.some(o=>overlaps(r,o)));
      if(r){occupied.push(r);labels.push({...r,id:p.id});}
    }
    return labels;
  }
  if(typeof module!=='undefined'&&module.exports){module.exports={indexSquads,ownerSquad,cluster,placeLabels,overlaps};return;}
  let index=indexSquads([]),scope='',selected='',checked=0,pending=false,sequence=0,frame=0,failed=false;
  const scopeNow=()=>`${state.apiBase}|${state.apiConnectionGeneration}`;
  function sync(){if(scope===scopeNow())return;scope=scopeNow();index=indexSquads([]);selected='';checked=0;pending=false;sequence++;}
  function install(){
    const side=document.querySelector('#page-map .map-side');if(!side||side.querySelector('#mapSquadFilter'))return;
    const section=document.createElement('section');section.className='map-side-section map-squad-section';
    section.innerHTML='<label for="mapSquadFilter">Отряд на карте</label><select id="mapSquadFilter" aria-label="Фильтр карты по отряду"><option value="">Все отряды и одиночки</option></select><small id="mapSquadStatus" role="status">Получаем состав отрядов…</small><label class="map-player-label-toggle"><input id="mapPlayerNames" type="checkbox" checked><span>Ники игроков</span></label><p class="map-avatar-help">Близкие игроки объединены числом. Нажмите группу или приблизьте карту.</p>';
    side.prepend(section);
    section.querySelector('select').addEventListener('change',e=>{selected=e.target.value;state.mapTrackPlayer='';state.mapTrails.clear();renderMap();global.MidwayWorkspace?.refreshMapHistory(true);});
    section.querySelector('#mapPlayerNames').addEventListener('change',scheduleLayout);
  }
  function paintFilter(){
    install();const select=document.getElementById('mapSquadFilter');if(!select)return;
    const values=[...index.squads.values()].sort((a,b)=>a.name.localeCompare(b.name));
    select.innerHTML='<option value="">Все отряды и одиночки</option>'+values.map(v=>`<option value="${v.id}">${escapeHtml(v.name)} · ${v.members.size}</option>`).join('');
    if(selected&&!index.squads.has(selected))selected='';select.value=selected;
    document.getElementById('mapSquadStatus').textContent=failed?'Состав отрядов временно недоступен':selected?'Показаны игроки, транспорт, флаги и треки выбранного отряда':`${values.length} отрядов · принадлежность по ID участников`;
    document.getElementById('mapSquadStatus').classList.toggle('map-team-error',failed);
  }
  async function ensure(){
    sync();install();if(state.page!=='map'||document.hidden||pending||Date.now()-checked<60000)return;
    pending=true;checked=Date.now();const run=++sequence,ctx=scope;
    try{const data=unwrapApiEnvelope(await api('/api/squads',{timeoutMs:10000}));if(ctx!==scopeNow()||run!==sequence)return;
      const rows=Array.isArray(data)?data:data?.squads;if(!Array.isArray(rows))throw Error('squads unavailable');index=indexSquads(rows);failed=false;
    }catch(_){if(ctx!==scopeNow()||run!==sequence)return;failed=true;}
    finally{if(ctx===scopeNow()&&run===sequence){pending=false;paintFilter();renderMap();}}
  }
  function filter(rows,kind){sync();return selected?rows.filter(row=>ownerSquad(row,kind,index)===selected):rows;}
  function flagTitle(row,title){const squad=index.squads.get(ownerSquad(row,'flag',index));return `${title||row.ownerName||'Флаг'} · Отряд: ${squad?.name||'не определён'}`;}
  function trackSteamIds(){sync();return selected?[...(index.squads.get(selected)?.members||[])].filter(s=>index.steams.get(s)===selected).sort():[];}
  function trackVehicles(){return filter(Array.isArray(state.map?.vehicles)?state.map.vehicles:[],'vehicle').filter(r=>/^[1-9]\d*$/.test(String(r.entityId)));}
  function trackVehicleIds(){return selected?trackVehicles().map(r=>String(r.entityId)).sort():[];}
  function belongsTrack(key){return !selected||(key.startsWith('vehicle:')?trackVehicleIds().includes(key.slice(8)):trackSteamIds().includes(key.replace(/^steam:/,'')));}
  function allowsTrack(key){return belongsTrack(key)&&(state.mapTrackPlayer?state.mapTrackPlayer===key:!!selected);}
  function layout(){
    frame=0;if(state.page!=='map'||!els.mapMarkers)return;
    const geometry=mapViewportGeometry();if(!geometry)return;
    const zoom=mapClampedZoom(state.mapZoom),pan=state.mapPan||{x:0,y:0};
    const nodes=[...els.mapMarkers.querySelectorAll('.map-marker-wrap.player')];
    const points=[];
    for(const node of nodes){
      node.style.visibility='';node.querySelector('.map-player-count')?.remove();node.querySelector('.map-marker-label')?.classList.remove('map-label-visible');
      const x=geometry.width/2+pan.x+(parseFloat(node.style.left)/100-.5)*geometry.size*zoom,y=geometry.height/2+pan.y+(parseFloat(node.style.top)/100-.5)*geometry.size*zoom;
      if(x<-30||y<-30||x>geometry.width+30||y>geometry.height+30){node.style.visibility='hidden';continue;}
      points.push({id:node.dataset.steam||node.dataset.runtime,x,y,name:node.dataset.name,node});
    }
    const target=String(state.mapSelection?.steamId||'');points.sort((a,b)=>(b.id===target)-(a.id===target)||a.id.localeCompare(b.id));
    const groups=cluster(points),visible=[];
    for(const group of groups){const lead=group[0];visible.push(lead);for(const item of group.slice(1))item.node.style.visibility='hidden';
      if(group.length>1){const badge=document.createElement('span');badge.className='map-player-count';badge.textContent=String(group.length);badge.setAttribute('aria-label',`Игроков рядом: ${group.length}`);lead.node.querySelector('button')?.append(badge);}
    }
    if(document.getElementById('mapPlayerNames')?.checked!==false)for(const r of placeLabels(visible,geometry.width,geometry.height)){
      const p=visible.find(p=>p.id===r.id),label=p.node.querySelector('.map-marker-label');if(!label)continue;
      Object.assign(label.style,{left:`${r.x-p.x+14}px`,top:`${r.y-p.y+14}px`,width:`${r.w}px`,bottom:'auto'});label.classList.add('map-label-visible');
      label.style.setProperty('--player-label-x',`${r.x-p.x+14}px`);label.style.setProperty('--player-label-y',`${r.y-p.y+14}px`);
    }
  }
  function scheduleLayout(){if(!frame)frame=requestAnimationFrame(layout);}
  global.MidwayMap={ensure,filter,flagTitle,trackSteamIds,trackVehicles,trackVehicleIds,belongsTrack,allowsTrack,scheduleLayout,
    afterRender(){ensure();global.ScumNedSteam?.decorate(els.mapMarkers);scheduleLayout();},
    beforeRender(){global.ScumNedSteam?.release(els.mapMarkers);}};
  if(global.ResizeObserver&&els.mapFrame)new ResizeObserver(scheduleLayout).observe(els.mapFrame);
  install();
})(globalThis);
