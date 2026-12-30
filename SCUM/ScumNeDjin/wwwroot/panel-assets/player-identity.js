/* Administrator metadata. No game mutations. Network history never enters localStorage. */
window.ScumNedIdentityStandalone=true;
(() => {
 'use strict';
 function start(){
  const ui=window.ScumNedUI;if(!ui)return;
  const langs=['ru','en','pt-BR','de','fr','es'];
  const words={
   open:['Открыть профиль','Open profile','Abrir perfil','Profil öffnen','Ouvrir le profil','Abrir perfil'],
   checking:['Проверка Steam…','Checking Steam…','Consultando Steam…','Steam wird geprüft…','Vérification Steam…','Consultando Steam…'],
   unavailable:['Сведения Steam сейчас недоступны','Steam information unavailable','Dados Steam indisponíveis','Steam-Daten nicht verfügbar','Données Steam indisponibles','Datos Steam no disponibles'],
   unknown:['Не предоставлено','Not provided','Não informado','Nicht angegeben','Non fourni','No proporcionado'],
   country:['Страна IP','IP country','País do IP','IP-Land','Pays de l’IP','País de IP'],
   setup:['Страна и VPN: сервис не подключён','Country and VPN: service not connected','País e VPN: serviço não conectado','Land und VPN: Dienst nicht verbunden','Pays et VPN : service non connecté','País y VPN: servicio no conectado'],
   noAddress:['IP этого входа не определён','IP for this login unavailable','IP desta entrada indisponível','IP dieses Logins nicht verfügbar','IP de cette connexion indisponible','IP de esta entrada no disponible'],
   noDetection:['VPN/прокси не обнаружен','VPN/proxy not detected','VPN/proxy não detectado','VPN/Proxy nicht erkannt','VPN/proxy non détecté','VPN/proxy no detectado'],
   detected:['Обнаружен','Detected','Detectado','Erkannt','Détecté','Detectado'],
   netUnknown:['Страна / VPN: проверка недоступна','Country / VPN check unavailable','Consulta de país / VPN indisponível','Land-/VPN-Prüfung nicht verfügbar','Vérification pays / VPN indisponible','Consulta de país / VPN no disponible'],
   shared:['Общий IP в журнале · аккаунтов','Shared IP in log · accounts','IP compartilhado no histórico · contas','Gemeinsame IP im Protokoll · Konten','IP partagée dans le journal · comptes','IP compartida en el registro · cuentas'],
   noShared:['Совпадений IP за 15 дней не найдено','No shared IP found in 15 days','Nenhum IP compartilhado em 15 dias','Keine gemeinsame IP in 15 Tagen gefunden','Aucune IP partagée trouvée sur 15 jours','Sin coincidencias de IP en 15 días'],
   partial:['Проверена доступная часть журнала','Available log portion checked','Parte disponível do histórico verificada','Verfügbarer Protokollteil geprüft','Partie disponible du journal vérifiée','Parte disponible del historial verificada'],
   ban:['Забанен на этом сервере','Banned on this server','Banido neste servidor','Auf diesem Server gesperrt','Banni sur ce serveur','Bloqueado en este servidor'],
   banUnknown:['Статус бана не получен','Ban status unavailable','Status de banimento indisponível','Sperrstatus nicht verfügbar','Statut du ban indisponible','Estado del bloqueo no disponible'],
   caution:['Общий IP не доказывает одного владельца: возможны семья, провайдер или VPN. Страна относится к выходному IP.','Shared IP does not prove one owner: family, ISP or VPN may share it. Country describes the exit IP.','IP compartilhado não prova o mesmo dono: família, provedor ou VPN. O país é do IP de saída.','Gleiche IP beweist keinen gleichen Inhaber: Familie, Provider oder VPN. Das Land betrifft die Ausgangs-IP.','Une IP commune ne prouve pas un propriétaire unique : famille, FAI ou VPN. Le pays est celui de l’IP de sortie.','Una IP compartida no prueba un mismo propietario: familia, proveedor o VPN. El país corresponde a la IP de salida.'],
   snapshot:['Снимок сведений','Metadata snapshot','Retrato dos dados','Metadatenstand','Instantané des données','Instantánea de datos'],
   checked:['Проверено','Checked','Verificado','Geprüft','Vérifié','Verificado'],
   noHistory:['Нет записи входа для проверки IP','No login record for IP check','Sem entrada para consultar IP','Kein Login für IP-Prüfung','Aucune connexion pour vérifier l’IP','Sin entrada para consultar IP']
  };
  const label=k=>(words[k]||[k])[langs.indexOf(ui.language())]||k;
  const idOK=v=>/^7656119\d{10}$/.test(v||'');
  const avatarOK=v=>/^https:\/\/avatars\.(?:(?:akamai|fastly)\.)?steamstatic\.com\/[a-f0-9]{40}(?:_full|_medium)?\.jpg$/.test(v||'');
  const element=(tag,value,cls)=>{const e=document.createElement(tag);e.textContent=value||'';if(cls)e.className=cls;return e;};
  const profiles=new Map(),connections=new Map(),seen=new Map(),requested=new Set();
  const profileCacheKey='midway.public-steam-profiles.v1',profileDay=86400;
  let saveTimer=0;
  const remoteRetry=new Map();
  let pending=false,timer=0,scope='',generation=0,nativeRetry=0,snapshot=null,snapshotAt=0;
  const scopeNow=()=>[state.apiBase,state.apiKey,state.apiConnectionGeneration].join('|');
  function sync(){const s=scopeNow();if(s===scope)return;scope=s;generation++;profiles.clear();restoreProfiles();connections.clear();seen.clear();requested.clear();snapshot=null;snapshotAt=0;nativeRetry=0;remoteRetry.clear();}
  const keyFor=el=>{const id=el.dataset.playerNetwork||el.dataset.steamMeta||el.dataset.steamAvatar;const at=el.dataset.connectionAt;return id+(at&&/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/.test(at)?'@'+at:'');};
  function clean(p,id){
   if(!p||p.steamId!==id)return null;
   return {steamId:id,avatar:avatarOK(p.avatar)?p.avatar:null,vacBanned:typeof p.vacBanned==='boolean'?p.vacBanned:null,vacBans:Number.isSafeInteger(p.vacBans)&&p.vacBans>=0?p.vacBans:null,gameBans:Number.isSafeInteger(p.gameBans)&&p.gameBans>=0?p.gameBans:null,scumHours:Number.isFinite(p.scumHours)&&p.scumHours>=0?p.scumHours:null,checkedAt:Number.isFinite(p.checkedAt)&&p.checkedAt>0&&p.checkedAt<=Date.now()/1000+60?p.checkedAt:null,pending:p.pending===true,failed:p.failed===true};
  }
  function restoreProfiles(){
   try{const raw=localStorage.getItem(profileCacheKey);if(!raw||raw.length>700000)return;const saved=JSON.parse(raw);if(saved.schema!==1||!Array.isArray(saved.profiles))return;
    for(const row of saved.profiles.slice(0,1000)){const p=clean(row,row?.steamId);if(!idOK(p?.steamId)||!p.checkedAt||Date.now()/1000-p.checkedAt>30*profileDay)continue;const old=profiles.get(p.steamId);if(!old?.checkedAt||p.checkedAt>old.checkedAt)profiles.set(p.steamId,{...p,pending:false});}
   }catch{}
  }
  function persistProfiles(){
   clearTimeout(saveTimer);saveTimer=setTimeout(()=>{try{restoreProfiles();const rows=[...profiles.values()].filter(p=>p.checkedAt&&Date.now()/1000-p.checkedAt<30*profileDay).sort((a,b)=>b.checkedAt-a.checkedAt).slice(0,1000).map(p=>({...clean(p,p.steamId),pending:false}));localStorage.setItem(profileCacheKey,JSON.stringify({schema:1,profiles:rows}));}catch{}},100);
  }
  const profileDue=id=>!profiles.get(id)?.checkedAt||Date.now()/1000-profiles.get(id).checkedAt>=profileDay;
  restoreProfiles();
  window.addEventListener('storage',event=>{if(event.key===profileCacheKey){restoreProfiles();paint();}});
  function merge(body){
   if(!body||typeof body!=='object')return;
   let changed=false;
   for(const [id,raw] of Object.entries(body.profiles||{}).slice(0,1000))if(idOK(id)){const p=clean(raw,id),old=profiles.get(id);if(p&&(!old?.checkedAt||(p.checkedAt&&p.checkedAt>=old.checkedAt))){profiles.set(id,p);changed=true;}}
   for(const [key,data] of Object.entries(body.connections||{}).slice(0,1500))if(idOK(key.slice(0,17))&&data&&typeof data==='object')connections.set(key,data);
   while(profiles.size>1000)profiles.delete(profiles.keys().next().value);
   while(connections.size>1500)connections.delete(connections.keys().next().value);
   if(changed)persistProfiles();
  }
  function summary(p,compact){
   if(!p?.checkedAt)return p?.pending?label('checking'):label('unavailable');
   const vac=p.vacBans!=null?String(p.vacBans):p.vacBanned===true?'≥1':p.vacBanned===false?'0':label('unknown');
   let value=`VAC: ${vac} · ${ui.text('gameBans')}: ${p.gameBans??label('unknown')}`;
   if(!compact)value+=' · '+(p.scumHours==null?ui.text('privateHours'):`${ui.text('hours')}: ${p.scumHours.toLocaleString(ui.language())}`);
   if(p.checkedAt<Date.now()/1000-86400)value+=` · ${label('checked')}: ${new Date(p.checkedAt*1000).toLocaleDateString(ui.language())}`;
   return value;
  }
  const openPlayer=(id,name)=>{openPlayerProfile({steamId:id,name});};
  function paintNetwork(el,data){
   const mark=JSON.stringify([data,ui.language(),snapshot?.checkedAt]);if(el.dataset.identityRendered===mark)return;el.dataset.identityRendered=mark;el.replaceChildren();
   if(!data||data.pending){el.append(element('span',snapshot?label('noHistory'):label('netUnknown')));return;}
   const n=data.network||{},line=element('div','','connection-country');
   if(/^[A-Z]{2}$/.test(n.countryCode||'')){
    const flag=new Image();flag.width=20;flag.height=14;flag.alt='';flag.loading='lazy';flag.referrerPolicy='no-referrer';flag.src=`https://flagcdn.com/w40/${n.countryCode.toLowerCase()}.png`;flag.onerror=()=>flag.remove();line.append(flag,element('span',`${label('country')}: ${n.countryCode}`));
   }
   let verdict=n.networkStatus==='not-configured'?label('setup'):n.networkStatus==='no-address'?label('noAddress'):label('netUnknown');
   const positive=['vpn','proxy','tor'].filter(k=>n[k]===true);
   if(positive.length)verdict=`${label('detected')}: ${positive.map(k=>k.toUpperCase()).join(' / ')}`;
   else if(n.vpn===false&&n.proxy===false&&n.tor===false)verdict=label('noDetection');
   const badge=element('span',verdict,positive.length?'connection-vpn-detected':'');line.append(badge);el.append(line);
   line.title=label('caution')+(n.networkCheckedAt?` · ${label('checked')}: ${new Date(n.networkCheckedAt*1000).toLocaleString(ui.language())}`:'');
   const related=Array.isArray(data.sharedAccounts)?data.sharedAccounts.filter(a=>idOK(a?.steamId)&&a.steamId!==el.dataset.playerNetwork).slice(0,20):[];
   if(related.length){
    const details=element('details','','connection-linked');const summary=element('summary',`${label('shared')}: ${Number.isSafeInteger(data.sharedTotal)?data.sharedTotal:related.length}`);details.append(summary);
    details.classList.toggle('has-server-ban',data.sharedBannedTotal>0||related.some(a=>a.serverBanned===true));details.title=label('caution');details.append(element('small',label('caution')));
    for(const a of related){const row=element('div','','connection-linked-account');const button=element('button',`${a.name||a.steamId} · ${a.steamId}`);button.type='button';button.onclick=()=>openPlayer(a.steamId,a.name||a.steamId);row.append(button);
     if(a.serverBanned===true)row.append(element('strong',label('ban'),'has-server-ban'));else if(a.serverBanned!==false)row.append(element('small',label('banUnknown')));
     if(a.lastSeen)row.append(element('time',new Date(a.lastSeen).toLocaleString(ui.language())));details.append(row);
    }el.append(details);
   }else el.append(element('small',data.observedAt?(data.historyPartial?label('partial'):label('noShared')):label('noHistory')));
   if(snapshot?.source==='verified-snapshot')el.append(element('small',`${label('snapshot')}: ${new Date(snapshot.checkedAt*1000).toLocaleString(ui.language())}`,'identity-snapshot'));
  }
  function paint(){
   for(const el of document.querySelectorAll('[data-steam-meta]')){
    const p=profiles.get(el.dataset.steamMeta);
    const text=summary(p,el.dataset.compact==='true');
    const title=ui.text('steamNote')+(p?.checkedAt?` · ${label('checked')}: ${new Date(p.checkedAt*1000).toLocaleString(ui.language())}`:'');
    if(el.textContent!==text)el.textContent=text;
    el.classList.toggle('has-steam-ban',p?.vacBanned===true||p?.vacBans>0||p?.gameBans>0);
    if(el.title!==title)el.title=title;
   }
   for(const el of document.querySelectorAll('[data-steam-avatar]')){const p=profiles.get(el.dataset.steamAvatar);if(!p?.avatar||el.querySelector('img')?.src===p.avatar)continue;const initial=el.dataset.identityInitial||el.textContent;el.dataset.identityInitial=initial;const img=new Image();img.alt='';img.width=48;img.height=48;img.loading='lazy';img.referrerPolicy='no-referrer';img.onerror=()=>{if(img.parentNode===el)el.textContent=initial;};img.src=p.avatar;el.replaceChildren(img);}
   for(const el of document.querySelectorAll('[data-player-network]'))paintNetwork(el,connections.get(keyFor(el)));
  }
  // Rows may disappear during the debounce. Rebuild the set at dispatch, never across requests.
  const networkRows=()=>new Set(Array.from(document.querySelectorAll('[data-player-network]'),keyFor));
  async function flush(){
   if(pending||document.hidden||!requested.size||!state.apiKey)return;
   sync();const keys=[...requested].slice(0,25);if(!keys.length)return;keys.forEach(k=>requested.delete(k));pending=true;const expected=generation;const current=()=>expected===generation&&scopeNow()===scope;
   const ids=[...new Set(keys.map(k=>k.slice(0,17)))].filter(id=>profileDue(id)&&Date.now()>=(remoteRetry.get(id)||0));
   const remote=async()=>{
    if(!ids.length)return;
    ids.forEach(id=>remoteRetry.set(id,Date.now()+120000));
    while(remoteRetry.size>1000)remoteRetry.delete(remoteRetry.keys().next().value);
   };
   // Cached public profiles paint immediately, independent of game-host reads.
   const publicRefresh=remote();
   try{
    const rows=networkRows();
    const networkKeys=keys.filter(key=>rows.has(key));
    if(!networkKeys.length){await publicRefresh;if(current()){keys.forEach(k=>seen.set(k,Date.now()));paint();}return;}
    let native=false;
    if(Date.now()>=nativeRetry){try{const body=await api('/api/player-enrichment?'+new URLSearchParams({keys:networkKeys.join(',')}),{timeoutMs:5000});if(!current())return;if(body?.source==='native'){merge(body);snapshot=null;native=true;}else nativeRetry=Date.now()+60000;}catch{if(!current())return;nativeRetry=Date.now()+60000;}}
    if(!native){
     if(Date.now()-snapshotAt>=60000){snapshotAt=Date.now();try{const body=await api('/api/module-state?key=player-enrichment',{timeoutMs:5000});if(!current())return;if(body?.schemaVersion===1){snapshot=body;merge(body);}}catch{if(!current())return;}}
     else if(snapshot)merge(snapshot);
    }
    paint();
    await publicRefresh;
    if(current()){keys.forEach(k=>seen.set(k,Date.now()));paint();}
   }finally{pending=false;if(requested.size)timer=setTimeout(flush,200);}
  }
  function request(keys){
   if(typeof state==='undefined'||!state.apiKey)return;
   sync();
   let rows;
   for(const key of new Set(keys))if(idOK(key.slice(0,17))&&key.length<=38&&requested.size<100){
    const id=key.slice(0,17);
    const network=Date.now()-(seen.get(key)||0)>120000&&(rows??=networkRows()).has(key);
    if(network||profileDue(id)&&Date.now()>=(remoteRetry.get(id)||0))requested.add(key);
   }
   clearTimeout(timer);timer=setTimeout(flush,80);paint();
  }
  const selector='[data-steam-meta],[data-steam-avatar],[data-player-network]';const watched=new WeakSet();
  const observer=new IntersectionObserver(entries=>request(entries.filter(e=>e.isIntersecting).map(e=>keyFor(e.target))),{rootMargin:'100px'});
  function decorate(root){for(const el of root.querySelectorAll(selector))if(!watched.has(el)){watched.add(el);observer.observe(el);}paint();}
  function release(root){for(const el of root.querySelectorAll(selector)){observer.unobserve(el);watched.delete(el);}}
  function selected(){const id=String(state.selectedPlayerTarget?.steamId||'');if(!idOK(id))return;
   const portrait=document.getElementById('profAvatar');if(portrait){portrait.dataset.steamAvatar=id;portrait.dataset.identityInitial=portrait.textContent;}
   for(const container of [document.querySelector('#playerProfile .profile-hero,#playerProfile .profile-header'),document.getElementById('playerActionTitle')?.parentElement])if(container){let info=container.querySelector('.steam-profile-info');if(!info){info=element('div','','steam-profile-info');container.append(info);}if(info.dataset.playerIdentity!==id){info.replaceChildren();info.dataset.playerIdentity=id;const link=element('a',ui.text('steamProfile')+' ↗');link.href=`https://steamcommunity.com/profiles/${id}/`;link.target='_blank';link.rel='noopener noreferrer';const meta=element('span');meta.dataset.steamMeta=id;const net=element('div');net.dataset.playerNetwork=id;info.append(link,meta,net);}}
   request([id]);
  }
  for(const name of ['openPlayerProfile','openPlayerActionModal']){const original=window[name];if(typeof original==='function')window[name]=function(...args){const result=original.apply(this,args);queueMicrotask(selected);if(result?.then)result.then(selected,selected);return result;};}
  window.ScumNedSteam={request,decorate,release,summary,label};
  const poll=()=>{if(document.hidden)return;if(document.querySelector('#playerProfile:not(.hidden)'))selected();request([...document.querySelectorAll(selector)].filter(el=>{const r=el.getBoundingClientRect(),box=el.closest('.connection-rows')?.getBoundingClientRect();return r.width&&r.height&&r.bottom>Math.max(0,box?.top||0)&&r.top<Math.min(innerHeight,box?.bottom||innerHeight);}).map(keyFor));};
  setInterval(poll,15000);document.addEventListener('visibilitychange',poll);window.addEventListener('scumned:panel-ui-language',paint);decorate(document);
 }
 if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',start,{once:true});else start();
})();
