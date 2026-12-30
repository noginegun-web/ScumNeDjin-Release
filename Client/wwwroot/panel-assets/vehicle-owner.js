/* Saved owner, resolved only by the selected vehicle's exact entity ID. */
(() => {
  'use strict';
  if(window.ScumVehicleOwner || typeof renderMapSelection!=='function')return;
  const languages=['ru','en','pt-BR','de','fr','es'];
  const words={
    owner:['Владелец (по сохранению)','Owner (saved data)','Proprietário (salvo)','Besitzer (Spielstand)','Propriétaire (sauvegarde)','Propietario (guardado)'],
    none:['Без владельца','No owner','Sem proprietário','Ohne Besitzer','Sans propriétaire','Sin propietario'],
    unknown:['Владелец не определён','Owner unknown','Proprietário desconhecido','Besitzer unbekannt','Propriétaire inconnu','Propietario desconocido']
  };
  const t=key=>words[key][Math.max(0,languages.indexOf(document.documentElement.lang))];
  function ownerFor(selected,map){
    if(selected?.kind!=='vehicle' || !/^[1-9]\d{0,18}$/.test(String(selected.entityId||'')))return null;
    const rows=Array.isArray(map?.vehicles)?map.vehicles:[];
    const row=rows.find(r=>String(r.entityId)===String(selected.entityId));
    if(!row)return {name:t('unknown'),steamId:''};
    if(row.ownerResolution==='no-owner')return {name:t('none'),steamId:''};
    const id=String(row.ownerSteamId||'');
    if(row.ownerResolution!=='resolved' || !/^\d{17}$/.test(id))return {name:t('unknown'),steamId:''};
    return {name:String(row.ownerName||id),steamId:id};
  }
  function paint(){
    const card=els.mapSelection;
    if(!card||card.hidden)return;
    card.querySelectorAll('[data-vehicle-owner]').forEach(n=>n.remove());
    const owner=ownerFor(state.mapSelection,state.map);if(!owner)return;
    const field=document.createElement('div');field.className='map-card-field';field.dataset.vehicleOwner='1';
    const label=document.createElement('span');label.textContent=t('owner');
    const name=document.createElement('b');name.textContent=owner.name;
    name.style.overflowWrap='anywhere';field.append(label,name);
    if(owner.steamId){const id=document.createElement('small');id.textContent=owner.steamId;field.append(id);}
    const buttons=card.querySelector('.button-row');card.insertBefore(field,buttons||null);
    positionMapSelection();
  }
  const original=renderMapSelection;
  renderMapSelection=function(...args){const result=original.apply(this,args);paint();return result;};
  window.addEventListener('scumned:panel-ui-language',paint);
  window.ScumVehicleOwner={ownerFor};
  paint();
})();
