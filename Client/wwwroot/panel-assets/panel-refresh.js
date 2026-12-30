/* Shared panel improvements. Disk/HTTP reads only; no gameplay commands. */
(() => {
  'use strict';
  if (window.ScumNedUI) return;
  const dictionaries = {
    live:['Онлайн','Live','Ao vivo','Live','En direct','En vivo'],
    connections:['Входы и выходы игроков','Player joins and leaves','Entradas e saídas','Spielerbeitritte und Austritte','Connexions et déconnexions','Entradas y salidas'],
    refresh:['Обновить','Refresh','Atualizar','Aktualisieren','Actualiser','Actualizar'],
    today:['Сегодня','Today','Hoje','Heute',"Aujourd’hui",'Hoy'],
    date:['Дата','Date','Data','Datum','Date','Fecha'],
    all:['Все','All','Todos','Alle','Tous','Todos'],
    events:['События','Events','Eventos','Ereignisse','Événements','Eventos'],
    player:['Игрок','Player','Jogador','Spieler','Joueur','Jugador'],
    searchPlayer:['Имя или Steam ID','Name or Steam ID','Nome ou Steam ID','Name oder Steam-ID','Nom ou Steam ID','Nombre o Steam ID'],
    login:['Вошёл','Joined','Entrou','Beigetreten','Connecté','Entró'],
    logout:['Вышел','Left','Saiu','Verlassen','Déconnecté','Salió'],
    loadMore:['Показать ещё','Show more','Mostrar mais','Mehr anzeigen','Afficher plus','Mostrar más'],
    loading:['Загрузка…','Loading…','Carregando…','Laden…','Chargement…','Cargando…'],
    unavailable:['Нет данных','Unavailable','Indisponível','Nicht verfügbar','Indisponible','No disponible'],
    noBans:['VAC-баны не найдены','No VAC bans found','Sem banimentos VAC','Keine VAC-Sperren','Aucun bannissement VAC','Sin bloqueos VAC'],
    gameBans:['Баны в играх','Game bans','Banimentos em jogos','Spielsperren','Bannissements en jeu','Bloqueos en juegos'],
    hours:['Часов в SCUM','SCUM hours','Horas no SCUM','SCUM-Spielstunden','Heures sur SCUM','Horas en SCUM'],
    privateHours:['Часы скрыты или недоступны','Hours private or unavailable','Horas privadas ou indisponíveis','Spielstunden privat oder nicht verfügbar','Heures privées ou indisponibles','Horas privadas o no disponibles'],
    steamProfile:['Профиль Steam','Steam profile','Perfil Steam','Steam-Profil','Profil Steam','Perfil de Steam'],
    steamNote:['Публичные данные Steam. Steam сообщает общее число игровых банов, без списка игр.','Public Steam data. Steam provides total game bans, without a list of games.','Dados públicos do Steam. Os banimentos são um total, sem lista de jogos.','Öffentliche Steam-Daten. Spielsperren werden nur als Gesamtzahl angezeigt.','Données Steam publiques. Seul le total des bannissements en jeu est disponible.','Datos públicos de Steam. Los bloqueos se muestran como total, sin lista de juegos.'],
    retention:['История за 15 дней · Обновляется автоматически при открытой вкладке','15-day history · Updates automatically while visible','Histórico de 15 dias · Atualização automática na aba ativa','15 Tage Verlauf · Automatische Aktualisierung im sichtbaren Tab','Historique de 15 jours · Actualisation automatique dans l’onglet visible','Historial de 15 días · Actualización automática en la pestaña visible'],
    empty:['Событий по этому фильтру нет.','No matching events.','Nenhum evento encontrado.','Keine passenden Ereignisse.','Aucun événement correspondant.','No hay eventos coincidentes.'],
    timeZone:['Часовой пояс','Time zone','Fuso horário','Zeitzone','Fuseau horaire','Zona horaria'],
    limited:['Показана доступная часть журнала.','Showing available history.','Mostrando o histórico disponível.','Verfügbarer Verlauf wird angezeigt.','Historique disponible affiché.','Se muestra el historial disponible.'],
    kills:['Убийства и смерти','Kills and deaths','Mortes e abates','Kills und Tode','Éliminations et morts','Bajas y muertes'],
    pvp:['Убийства игроков','Player kills','Abates de jogadores','Spieler-Kills','Éliminations de joueurs','Bajas de jugadores'],
    self:['Суицид','Suicide','Suicídio','Suizid','Suicide','Suicidio'],
    zombie:['Зомби','Zombies','Zumbis','Zombies','Zombies','Zombis'],
    npc:['NPC','NPC','NPC','NPC','PNJ','NPC'],
    environment:['Другие причины','Other causes','Outras causas','Andere Ursachen','Autres causes','Otras causas'],
    unknown:['Неполная запись журнала','Incomplete log entry','Registro incompleto','Unvollständiger Logeintrag','Entrée de journal incomplète','Registro incompleto'],
    attacker:['Кто убил / стрелял','Killer / attacker','Autor / atacante','Täter / Angreifer','Tueur / attaquant','Autor / atacante'],
    victim:['Кто погиб','Victim','Vítima','Opfer','Victime','Víctima'],
    attackerPosition:['Позиция стрелявшего','Attacker position','Posição do atacante','Position des Angreifers','Position de l’attaquant','Posición del atacante'],
    victimPosition:['Место гибели','Death position','Local da morte','Todesposition','Lieu du décès','Lugar de la muerte'],
    weapon:['Оружие','Weapon','Arma','Waffe','Arme','Arma'],
    distance:['Расстояние','Distance','Distância','Entfernung','Distance','Distancia'],
    meters:['м','m','m','m','m','m'],
    cause:['Тип урона / причина','Damage type / cause','Tipo de dano / causa','Schadensart / Ursache','Type de dégâts / cause','Tipo de daño / causa'],
    eventTime:['Время события','Event time','Hora do evento','Ereigniszeit','Heure de l’événement','Hora del evento'],
    npcIdentity:['NPC — Steam ID нет','NPC — no Steam ID','NPC — sem Steam ID','NPC — keine Steam-ID','PNJ — sans Steam ID','NPC — sin Steam ID'],
    notRecorded:['Не записано в журнале','Not recorded in log','Não registrado','Nicht protokolliert','Non consigné','No registrado'],
    copyFailed:['Не удалось скопировать: выдели текст вручную','Copy failed: select the text manually','Falha ao copiar: selecione o texto','Kopieren fehlgeschlagen: Text markieren','Échec de copie : sélectionner le texte','Error al copiar: selecciona el texto'],
    show:['Показано','Shown','Exibidos','Angezeigt','Affichés','Mostrados'],
    of:['из','of','de','von','sur','de'],
    copy:['Копировать','Copy','Copiar','Kopieren','Copier','Copiar'],
    copied:['Скопировано','Copied','Copiado','Kopiert','Copié','Copiado'],
    economy:['Экономика торговцев','Trader economy','Economia dos comerciantes','Händlerwirtschaft','Économie des marchands','Economía de comerciantes'],
    globals:['Общие настройки','Global settings','Configurações gerais','Globale Einstellungen','Paramètres généraux','Ajustes generales'],
    save:['Сохранить изменения','Save changes','Salvar alterações','Änderungen speichern','Enregistrer les modifications','Guardar cambios'],
    discard:['Отменить изменения','Discard changes','Descartar alterações','Änderungen verwerfen','Annuler les modifications','Descartar cambios'],
    unsaved:['Несохранённых полей','Unsaved fields','Campos não salvos','Ungespeicherte Felder','Champs non enregistrés','Campos sin guardar'],
    reload:['Перечитать','Reload','Recarregar','Neu laden','Recharger','Recargar'],
    back:['Назад','Previous','Anterior','Zurück','Précédent','Anterior'],
    next:['Далее','Next','Próximo','Weiter','Suivant','Siguiente'],
    item:['Предмет','Item','Item','Gegenstand','Objet','Objeto'],
    buy:['Покупка игроком','Player buys','Jogador compra','Spieler kauft','Achat du joueur','Compra del jugador'],
    sell:['Продажа игроком','Player sells','Jogador vende','Spieler verkauft','Vente du joueur','Venta del jugador'],
    yes:['Да','Yes','Sim','Ja','Oui','Sí'],
    no:['Нет','No','Não','Nein','Non','No'],
    default:['По умолчанию','Default','Padrão','Standard','Par défaut','Predeterminado'],
    extra:['Дополнительные параметры','Additional settings','Configurações adicionais','Weitere Einstellungen','Paramètres supplémentaires','Ajustes adicionales'],
    restock:['Запасы и обновление','Stock and restocking','Estoque e reposição','Bestand und Auffüllen','Stocks et réapprovisionnement','Existencias y reposición'],
    funds:['Деньги торговцев','Trader funds','Dinheiro dos comerciantes','Händlerguthaben','Fonds des marchands','Fondos de comerciantes'],
    prices:['Цены и золото','Prices and gold','Preços e ouro','Preise und Gold','Prix et or','Precios y oro'],
    rotation:['Ассортимент и слава','Rotation and fame','Rotação e fama','Sortiment und Ruhm','Rotation et renommée','Rotación y fama'],
    economyNotice:['Сохранение не перезапускает сервер. Новые значения SCUM применит при следующем запуске. −1 — значение игры по умолчанию; цены в золоте сохраняются с суффиксом g.','Saving does not restart the server. SCUM applies values on its next start. −1 uses the game default; gold prices retain the g suffix.','Salvar não reinicia o servidor. O SCUM aplica os valores na próxima inicialização. −1 usa o padrão; preços em ouro mantêm g.','Speichern startet den Server nicht neu. SCUM übernimmt Werte beim nächsten Start. −1 verwendet den Spielstandard; Goldpreise behalten g.','Enregistrer ne redémarre pas le serveur. SCUM applique les valeurs au prochain démarrage. −1 utilise la valeur par défaut ; les prix en or conservent g.','Guardar no reinicia el servidor. SCUM aplica los valores al próximo inicio. −1 usa el valor predeterminado; los precios en oro conservan g.'],
    searchSettings:['Найти настройку или предмет на странице','Find setting or item on this page','Buscar configuração ou item nesta página','Einstellung oder Gegenstand auf dieser Seite suchen','Rechercher un paramètre ou un objet sur cette page','Buscar ajuste u objeto en esta página'],
    confirmDiscard:['Отбросить несохранённые изменения?','Discard unsaved changes?','Descartar alterações não salvas?','Ungespeicherte Änderungen verwerfen ?','Annuler les modifications non enregistrées ?','¿Descartar los cambios sin guardar?'],
    saved:['Сохранено и проверено. Применится при следующем запуске SCUM.','Saved and verified. Applies on the next SCUM start.','Salvo e verificado. Aplicado na próxima inicialização do SCUM.','Gespeichert und geprüft. Gilt beim nächsten SCUM-Start.','Enregistré et vérifié. Application au prochain démarrage de SCUM.','Guardado y verificado. Se aplica al próximo inicio de SCUM.']
  };
  const locales=['ru','en','pt-BR','de','fr','es'];
  function language(){const lang=document.documentElement.lang||'ru';return locales.includes(lang)?lang:'en';}
  const text=key=>(dictionaries[key]||[key])[locales.indexOf(language())]||key;
  const escape=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  async function copy(value){
    try{if(navigator.clipboard && window.isSecureContext){await navigator.clipboard.writeText(value);return;}}catch(_){}
    const input=document.createElement('textarea');input.value=value;input.style.cssText='position:fixed;top:0;left:-10000px';document.body.append(input);
    input.select();const copied=document.execCommand('copy');input.remove();if(!copied)throw new Error('Copy unavailable');
  }
  window.ScumNedUI={text,language,escape,copy};

  // Shared by Steam metadata and kill participant parsing, in both identity modes.
  const validId=id=>/^765611\d{11}$/.test(String(id));

  // Steam is independent of the game host. Coalesce visible IDs into batches.
  if (!window.ScumNedIdentityStandalone) {
  const profiles=new Map(), requested=new Set();let pending=false, timer=0;
  const steamTexts={
    waiting:['Ожидает проверки Steam','Waiting for Steam check','Aguardando consulta ao Steam','Steam-Prüfung ausstehend','En attente de vérification Steam','Esperando consulta de Steam'],
    queued:['Проверка Steam в очереди','Steam check queued','Consulta ao Steam na fila','Steam-Prüfung vorgemerkt','Vérification Steam en attente','Consulta de Steam en cola'],
    missing:['Steam не предоставил сведения','Steam did not provide this information','O Steam não forneceu estes dados','Steam hat keine Angaben geliefert','Steam n’a pas fourni ces informations','Steam no proporcionó esta información'],
    failed:['Steam временно недоступен · повторим автоматически','Steam temporarily unavailable · automatic retry','Steam indisponível · nova tentativa automática','Steam vorübergehend nicht verfügbar · automatischer Neuversuch','Steam indisponible · nouvelle tentative automatique','Steam no disponible · reintento automático']
  };
  const steamText=key=>steamTexts[key][locales.indexOf(language())];
  const avatar=url=>/^https:\/\/avatars\.(?:(?:akamai|fastly)\.)?steamstatic\.com\/[a-f0-9]{40}(?:_full|_medium)?\.jpg$/.test(url||'');
  function summary(profile,compact=false){
    if(!profile)return steamText('waiting');
    if(profile.failed)return steamText('failed');
    if(profile.pending&&!profile.checkedAt)return steamText('queued');
    const vac=profile.vacBans!=null?`VAC: ${profile.vacBans}`:profile.vacBanned===true?'VAC: ≥1':profile.vacBanned===false?'VAC: 0':`VAC: ${steamText('missing')}`;
    const game=`${text('gameBans')}: ${profile.gameBans??steamText('missing')}`;
    const hours=profile.scumHours==null?text('privateHours'):`${text('hours')}: ${profile.scumHours.toLocaleString(language())}`;
    return compact?`${vac} · ${game}`:`${vac} · ${game} · ${hours}`;
  }
  function paint(){
    for(const el of document.querySelectorAll('[data-steam-meta]')){
      const data=profiles.get(el.dataset.steamMeta)?.data;
      el.textContent=summary(data,el.dataset.compact==='true');
      el.classList.toggle('has-steam-ban',Boolean(data&&(data.vacBanned||data.vacBans>0||data.gameBans>0)));
      el.title=text('steamNote')+(data?.checkedAt?` · ${new Date(data.checkedAt*1000).toLocaleString(language())}`:'');
    }
    for(const el of document.querySelectorAll('[data-steam-avatar]')){
      const data=profiles.get(el.dataset.steamAvatar)?.data;
      if(!data || !avatar(data.avatar) || el.querySelector('img')?.src===data.avatar)continue;
      const img=new Image();img.alt='';img.width=48;img.height=48;img.loading='lazy';img.referrerPolicy='no-referrer';
      img.addEventListener('error',()=>img.remove(),{once:true});img.src=data.avatar;el.replaceChildren(img);
    }
  }
  function request(ids){
    for(const sid of new Set(ids))if(validId(sid)&&requested.size<300){
      const entry=profiles.get(sid);
      if(!entry || Date.now()-entry.at>(entry.data.pending||!entry.data.checkedAt?30000:15*60000))requested.add(sid);
    }
    clearTimeout(timer);timer=setTimeout(flush,80);paint();
  }
  async function flush(){
    if(pending||document.hidden||!requested.size)return;
    const ids=[...requested].slice(0,25);ids.forEach(id=>requested.delete(id));pending=true;
    try{
      const url=new URL('/api/steam-profiles',location.origin);url.searchParams.set('ids',ids.join(','));
      const response=await fetch(url,{credentials:'omit',signal:AbortSignal.timeout(8000),
        mode:'same-origin',redirect:'error',referrerPolicy:'no-referrer',
        headers:location.protocol==='https:' ? {'X-API-KEY':state.apiKey} : {}});
      if(!response.ok)throw new Error('steam_unavailable');
      const body=await response.json();
      for(const id of ids){const data=body.profiles?.[id];profiles.set(id,{data:data?.steamId===id?data:{steamId:id,failed:true,checkedAt:null},at:Date.now()});}
      while(profiles.size>300)profiles.delete(profiles.keys().next().value);
      paint();
    }catch(_){for(const id of ids){const old=profiles.get(id)?.data;profiles.set(id,{at:Date.now(),data:old?.checkedAt?old:{steamId:id,failed:true,checkedAt:null}});}paint();}
    finally{pending=false;if(requested.size)timer=setTimeout(flush,300);}
  }
  // Observe the scroll viewport, so long histories cannot starve later players.
  // Only visible rows request data; duplicate avatars/metadata share one ID.
  const watched=new WeakSet();
  const observer=typeof IntersectionObserver==='function'?new IntersectionObserver(entries=>{
    request(entries.filter(e=>e.isIntersecting).map(e=>e.target.dataset.steamMeta||e.target.dataset.steamAvatar));
  },{rootMargin:'120px'}):null;
  function decorate(root){
    const nodes=[...root.querySelectorAll('[data-steam-meta],[data-steam-avatar]')];
    if(observer){for(const el of nodes)if(!watched.has(el)){watched.add(el);observer.observe(el);}}else request(nodes.map(el=>el.dataset.steamMeta||el.dataset.steamAvatar));
    paint();
  }
  function selected(){
    const id=String(state.selectedPlayerTarget?.steamId||'');if(!validId(id))return;
    const container=document.getElementById('playerProfile');
    const portrait=document.getElementById('profAvatar');if(portrait)portrait.dataset.steamAvatar=id;
    if(container){
      let meta=container.querySelector('.steam-profile-info');
      if(!meta){meta=document.createElement('div');meta.className='steam-profile-info';(container.querySelector('.profile-hero')||container.firstElementChild||container).append(meta);}
      meta.innerHTML=`<a href="https://steamcommunity.com/profiles/${id}/" target="_blank" rel="noopener noreferrer">${escape(text('steamProfile'))} ↗</a><span data-steam-meta="${id}"></span>`;
    }
    const modal=document.getElementById('playerActionTitle')?.parentElement;
    if(modal){
      let meta=modal.querySelector('.steam-profile-info');if(!meta){meta=document.createElement('div');meta.className='steam-profile-info';modal.append(meta);}
      meta.innerHTML=`<span data-steam-meta="${id}"></span>`;
    }
    request([id]);
  }
  function release(root){for(const el of root.querySelectorAll('[data-steam-meta],[data-steam-avatar]')){observer?.unobserve(el);watched.delete(el);}}
  window.ScumNedSteam={request,decorate,release,summary};
  for(const name of ['openPlayerProfile','openPlayerActionModal']){
    const original=window[name];if(typeof original!=='function')continue;
    window[name]=function(...args){const result=original.apply(this,args);queueMicrotask(selected);return result;};
  }
  setInterval(()=>{
    if(document.hidden)return;
    const ids=[...document.querySelectorAll('#playerConnections [data-steam-meta],#playerProfile:not(.hidden) [data-steam-meta],.modal:not(.hidden) [data-steam-meta]')].filter(el=>{const r=el.getBoundingClientRect(),box=el.closest('.connection-rows')?.getBoundingClientRect();return r.width&&r.bottom>Math.max(0,box?.top||0)&&r.top<Math.min(innerHeight,box?.bottom||innerHeight);}).map(el=>el.dataset.steamMeta);
    request(ids);
  },30000);
  }

  // Keep original parsing/deduplication rules, but index candidates by victim/time.
  // A short bucket lookup replaces a scan of every already parsed event.
  function candidateIndex(){
    const map=new Map(), width=5*60000;
    const keys=e=>{const identity=killParticipantIdentity(e,'victim');return [...identity.ids.map(id=>'i:'+id),...(identity.name?['n:'+identity.name]:[])];};
    function add(event,index){
      const bucket=Math.floor(eventTime(event)/width);
      for(const key of keys(event)){const slot=`${key}|${bucket}`;if(!map.has(slot))map.set(slot,new Set());map.get(slot).add(index);}
    }
    function candidates(event){
      const bucket=Math.floor(eventTime(event)/width), found=new Set();
      for(const key of keys(event))for(const offset of [0,-36,36])for(let adjacent=-2;adjacent<=2;adjacent++)for(const index of map.get(`${key}|${bucket+offset+adjacent}`)||[])found.add(index);
      return [...found].sort((a,b)=>a-b);
    }
    return {add,candidates};
  }
  // A brief server "death" line can carry the victim ID in both roles. The
  // legacy merger filled only empty IDs, even after selecting a detailed kill
  // log as its raw source. Reconcile BOTH identities from that selected record,
  // including clearing an invented Steam ID on an explicitly recorded NPC.
  const mergeBeforeIdentityRepair=mergeKillEvents;
  mergeKillEvents=function(left,right){
    const event=mergeBeforeIdentityRepair(left,right),parsed=parseScumKillLogText(event);
    if(!parsed)return event;
    const raw=String(parsed.raw||'');
    const complete=/Died:\s*[\s\S]*Killer:\s*[\s\S]*Weapon:/i.test(raw)||(/"Killer"\s*:\s*\{/.test(raw)&&/"Victim"\s*:\s*\{/.test(raw));
    for(const role of ['killer','victim']){
      if(!complete&&!validId(parsed[role+'SteamId']))continue;
      const aliases=role==='killer'
        ?['killerSteamId','attackerSteamId','killerUserId','attackerUserId','killerUserProfileId','killerProfileId','killerDbId']
        :['victimSteamId','targetSteamId','victimUserId','targetUserId','victimUserProfileId','victimProfileId','victimDbId'];
      for(const key of aliases)delete event[key];
      event[role+'SteamId']=parsed[role+'SteamId']||'';
      event[role+'Name']=parsed[role+'Name']||'';
    }
    if(!event.killerSteamId && /Killer:\s*[\s\S]*?\(NPC\)\s*Weapon:|"Killer"\s*:\s*\{[^}]*"UserId"\s*:\s*"NPC"/i.test(raw))event.killerUserId='NPC';
    const explicitMeters=raw.match(/\bDistance\s*:\s*(\d+(?:[.,]\d+)?)\s*m\b/i);
    if(explicitMeters)event.distanceMeters=Number(explicitMeters[1].replace(',','.'));
    return event;
  };
  const distanceBeforeUnitsRepair=parseKillDistance;
  parseKillDistance=function(event){
    const metres=event?.distanceMeters??event?.distanceM;
    return metres!=null&&metres!==''&&Number.isFinite(Number(metres))&&Number(metres)>=0?Number(metres):distanceBeforeUnitsRepair(event);
  };
  const normalized=new WeakSet();
  normalizeKillEvents=function(rows){
    if(normalized.has(rows))return rows;
    const knownNames=collectKillKnownNames(rows), grouped=new Map();
    for(const row of rows||[]){const event=repairKillEventParticipants(hydrateKillEvent(parseMaybeJson(row)),knownNames);if(!isDisplayableKillEvent(event))continue;const key=killEventGroupKey(event);grouped.set(key,mergeKillEvents(grouped.get(key),event));}
    const events=[],index=candidateIndex();
    for(const event of [...grouped.values()].sort((a,b)=>eventTime(b)-eventTime(a))){
      const match=index.candidates(event).find(i=>killEventsLikelyDuplicate(events[i],event));
      if(match!==undefined){events[match]=mergeKillEvents(events[match],event);index.add(events[match],match);}
      else{index.add(event,events.length);events.push(event);}
    }
    const useful=events.filter((event,i)=>!isTransientServerKillEvent(event)&&(killEventQuality(event)>=20||!index.candidates(event).some(j=>j!==i&&killEventQuality(events[j])>=20&&killEventsLikelyDuplicate(event,events[j])))).sort((a,b)=>eventTime(b)-eventTime(a));
    normalized.add(useful);return useful;
  };
  const oldCollect=collectKillEvents;
  collectKillEvents=function(fallback=false){return !fallback&&normalized.has(state.kills)?state.kills:oldCollect(fallback);};
  function classification(event){
    const killer=killParticipantIdentity(event,'killer'),victim=killParticipantIdentity(event,'victim');
    const ks=participantSteamId(event,'killer'),vs=participantSteamId(event,'victim');
    const sameId=ks&&vs&&ks===vs;
    const reason=String(pick(event,['cause','deathType','weapon','weaponRaw'],'')).toLowerCase();
    if(sameId || /suicide|suicid|самоубий|суицид/.test(reason))return 'self';
    if(ks&&vs&&ks!==vs)return 'pvp';
    const actor=`${pick(event,['killerClass','attackerClass','killerType','actorClass'],'')} ${ks?'':killer.name} ${reason}`;
    if(/puppet|zombie|зомби/i.test(actor))return 'zombie';
    const npcMarker=['killerUserId','attackerUserId','killerType','attackerType'].some(key=>/^npc$/i.test(String(event[key]||'').trim()));
    if(!ks&&(npcMarker||/sentry|mech|armed.?npc|\bnpc\b|drifter|guard|biped.?robot|razor|brenner|турел|робот/i.test(actor)))return 'npc';
    if(/animal|wolf|bear|shark|fall|drown|starv|dehydrat|explos|bleed|environment|collision|волк|медвед|падени|утоп|голод|кровотеч/i.test(actor))return 'environment';
    if(killer.name&&victim.name&&killer.name===victim.name)return 'self';
    if(/^(pvp|player.kill)$/i.test(String(event.kind||'')))return 'pvp';
    return 'unknown';
  }
  function participantSteamId(event,role){
    return killParticipantIdentity(event,role).ids.find(validId)||'';
  }
  function participantName(event,role){
    const keys=role==='killer'?['killerName','killer','attackerName','attacker']:['victimName','victim','targetName','target'];
    const raw=String(pick(event,keys,'')||killTextParticipant(event,role)||'');
    // These prefixes/instance suffixes belong to NPC classes, never player names.
    if(!participantSteamId(event,role)&&/(?:drifter|guard|biped.?robot)/i.test(raw)){
      return raw.replace(/^z+MIDWAY_/i,'').replace(/^(?:BP|BPC|NPC)_/i,'').replace(/_C(?:_\d+)?$/i,'').replace(/_/g,' ').trim();
    }
    return cleanKillParticipantName(raw)||text('notRecorded');
  }
  function locationFor(event,role){
    const result=parseKillLocation(event,role);
    if(result&&[result.x,result.y,result.z].every(Number.isFinite)&&[result.x,result.y,result.z].some(v=>v!==0))return result;
    // Legacy helper converts absent scalar fields to zero before checking raw logs.
    const label=role==='killer'?'Killer':'Victim';
    const match=killEventTextBlob(event).match(new RegExp(label+'(?:Loc|Location)\\s*:?\\s*(-?\\d+(?:\\.\\d+)?)\\s*,\\s*(-?\\d+(?:\\.\\d+)?)\\s*,\\s*(-?\\d+(?:\\.\\d+)?)','i'));
    return match?{x:Number(match[1]),y:Number(match[2]),z:Number(match[3])}:null;
  }
  function copyButton(value,label){return `<button type="button" class="btn activity-copy" data-kill-copy="${escape(value)}" aria-label="${escape(text('copy')+' '+label)}">${escape(text('copy'))}</button>`;}
  function partyDetail(event,role,kind){
    const name=participantName(event,role),sid=participantSteamId(event,role),position=locationFor(event,role);
    const positionLabel=text(role==='killer'?'attackerPosition':'victimPosition');
    const coords=position?`X=${position.x} Y=${position.y} Z=${position.z}`:'';
    const identity=sid?`<code>${escape(sid)}</code>${copyButton(sid,'Steam ID '+name)}`:`<span>${escape(role==='killer'&&['npc','zombie'].includes(kind)?text('npcIdentity'):text('notRecorded'))}</span>`;
    const rawClass=role==='killer'&&!sid?String(pick(event,['killerName','killerClass','attackerName'],'')||''):'';
    return `<section class="activity-kill-party" data-kill-party="${role}"><h3>${escape(text(role==='killer'?'attacker':'victim'))}</h3><strong>${escape(name)}</strong><div class="activity-kill-value"><span class="activity-field-label">Steam ID</span>${identity}</div><div class="activity-kill-value"><span class="activity-field-label">${escape(positionLabel)}</span><code>${escape(coords||text('notRecorded'))}</code>${coords?copyButton(coords,positionLabel):''}</div>${rawClass?`<small class="activity-actor-class" title="${escape(rawClass)}">${escape(rawClass)}</small>`:''}</section>`;
  }
  function distanceLabel(event){
    const value=parseKillDistance(event),number=Number(value);
    return value!==''&&Number.isFinite(number)&&number>=0?number.toLocaleString(language(),{maximumFractionDigits:1})+' '+text('meters'):text('notRecorded');
  }
  function causeLabel(event){
    // The server's [MIDWAY] announcement prefix is branding, not a damage type.
    const value=parseKillCause({...event,message:'',broadcastMessage:''});
    return !value||/^(?:MIDWAY|unknown|неизвестно)$/i.test(value)?text('notRecorded'):value;
  }
  function killDetail(event,kind){
    const weapon=parseKillWeapon(event),label=weapon?friendlyAssetName(weapon,'item').replace(/^Weapon[ _]+/i,''):text('notRecorded');
    return `<div class="activity-kill-detail">${partyDetail(event,'killer',kind)}${partyDetail(event,'victim',kind)}<dl class="activity-kill-facts"><div><dt>${escape(text('weapon'))}</dt><dd>${escape(label)}${weapon?`<code>${escape(weapon)}</code>`:''}</dd></div><div><dt>${escape(text('distance'))}</dt><dd data-kill-distance>${escape(distanceLabel(event))}</dd></div><div><dt>${escape(text('cause'))}</dt><dd>${escape(causeLabel(event))}</dd></div><div><dt>${escape(text('eventTime'))}</dt><dd>${escape(fmtTime(eventTime(event)))}</dd></div></dl><span class="activity-copy-status" role="status"></span></div>`;
  }
  let killLimit=100, killFilter='all', lastQuery='', killRevision=0, lastKillsBody='', killsScope=null, lastRenderedKills=null;
  refreshKills=async function(){
    const scope=currentLogContext(),request=state.killsRequest={};
    const data=await api('/api/kills?limit=500');
    if(!moduleReadContextMatches(scope)||state.killsRequest!==request)return;
    const rows=arrayFromPayload(data,['kills','events','recent','rows']);
    const signature=JSON.stringify(rows);
    if(signature!==lastKillsBody||scope!==killsScope||!normalized.has(state.kills)){lastKillsBody=signature;killsScope=scope;state.kills=normalizeKillEvents(rows);killRevision++;}
    renderKills();
  };
  // Older route allowlists may reject a new query; existing APIs accept limit.
  function stableKey(event){return [eventTime(event),pick(event,['killerSteamId','killerName','killer'],''),pick(event,['victimSteamId','victimName','victim'],''),parseKillWeapon(event)].join('|');}
  function mountKillTools(){
    const list=els.killsList;if(!list||document.getElementById('killCategory'))return;
    const bar=document.createElement('div');bar.className='activity-kill-tools';
    bar.innerHTML=`<label>${escape(text('events'))}<select id="killCategory">${['all','pvp','self','zombie','npc','environment'].map(k=>`<option value="${k}">${escape(text(k))}</option>`).join('')}</select></label><span id="killCount" class="muted-line" role="status"></span>`;
    list.before(bar);bar.querySelector('select').onchange=e=>{killFilter=e.target.value;killLimit=100;renderKills();};
    list.classList.add('activity-kills');
    list.addEventListener('click',async event=>{
      const button=event.target.closest('[data-kill-copy]');if(!button)return;
      const status=button.closest('.activity-kill-detail').querySelector('.activity-copy-status');
      try{await copy(button.dataset.killCopy);status.textContent=text('copied');}catch(_){status.textContent=text('copyFailed');}
    });
    const more=document.createElement('button');more.type='button';more.id='killMore';more.className='btn';more.textContent=text('loadMore');list.after(more);more.onclick=()=>{killLimit+=100;renderKills();};
  }
  renderKills=function(){
    if(!els.killsList)return;mountKillTools();
    const query=els.killsSearch?.value.trim()||'';if(query!==lastQuery){lastQuery=query;killLimit=100;}
    const all=collectKillEvents(false),category=document.getElementById('killCategory');
    const incomplete=all.some(event=>classification(event)==='unknown'),option=category.querySelector('[value="unknown"]');
    if(incomplete&&!option)category.add(new Option(text('unknown'),'unknown'));
    if(!incomplete&&option){option.remove();if(killFilter==='unknown'){killFilter='all';category.value='all';}}
    const list=all.filter(event=>(killFilter==='all'||classification(event)===killFilter)&&eventMatches(event,query));
    if(lastRenderedKills!==state.kills){lastRenderedKills=state.kills;killRevision++;}
    document.getElementById('killCount').textContent=`${text('show')}: ${Math.min(killLimit,list.length)} ${text('of')} ${list.length}`;
    document.getElementById('killMore').hidden=killLimit>=list.length;
    const signature=`${killRevision}|${query}|${killFilter}|${killLimit}|${state.selectedKillKey}|${language()}`;
    if(els.killsList.dataset.renderSignature===signature)return;
    const scroll=els.killsList.scrollTop;
    els.killsList.innerHTML=list.length?list.slice(0,killLimit).map(event=>{
      const kind=classification(event), key=stableKey(event), open=state.selectedKillKey===key;
      const killer=participantName(event,'killer'),victim=participantName(event,'victim');
      const weapon=parseKillWeapon(event),cause=weapon?friendlyAssetName(weapon,'item').replace(/^Weapon[ _]+/i,''):'—';
      const distance=distanceLabel(event);
      return `<article class="activity-kill-row ${kind}"><button class="activity-kill-summary" data-kill-open="${escape(key)}" aria-expanded="${open}"><time title="${escape(fmtTime(eventTime(event)))}">${escape(fmtChatTime(event))}</time><span class="activity-kind">${escape(text(kind))}</span><strong title="${escape(text('attacker')+': '+killer)}">${escape(killer)}</strong><span class="activity-cause" title="${escape(text('weapon')+': '+cause)}">${escape(cause)}</span><strong title="${escape(text('victim')+': '+victim)}">${escape(victim)}</strong><span title="${escape(text('distance')+': '+distance)}">${escape(distance===text('notRecorded')?'—':distance)} <span aria-hidden="true">${open?'▴':'▾'}</span></span></button>${open?killDetail(event,kind):''}</article>`;
    }).join(''):`<p class="empty-state">${escape(text('empty'))}</p>`;
    els.killsList.scrollTop=scroll;els.killsList.dataset.renderSignature=signature;
  };
  Object.assign(dictionaries,{
    chatDay:['Последние 24 часа','Last 24 hours','Últimas 24 horas','Letzte 24 Stunden','Dernières 24 heures','Últimas 24 horas'],
    chatCurrent:['Текущий журнал','Current log','Registro atual','Aktuelles Protokoll','Journal actuel','Registro actual'],
    chatPeriod:['Период истории','History period','Período do histórico','Zeitraum','Période','Período'],
    chatLoading:['Загрузка истории…','Loading history…','Carregando histórico…','Verlauf wird geladen…','Chargement de l’historique…','Cargando historial…'],
    chatUnavailable:['Архив сейчас недоступен','Archive currently unavailable','Arquivo indisponível','Archiv nicht verfügbar','Archive indisponible','Archivo no disponible'],
    chatLag:['Архив отстаёт, возможны пропуски','Archive delayed, messages may be missing','Arquivo atrasado, podem faltar mensagens','Archiv verzögert, Nachrichten können fehlen','Archive en retard, messages possiblement manquants','Archivo retrasado, pueden faltar mensajes']
  });
  const period=document.createElement('select');
  period.id='chatHistoryPeriod';
  period.append(new Option(text('chatDay'),'day'),new Option(text('chatCurrent'),'current'));
  els.chatChannel?.before(period);
  const more=document.createElement('button');
  more.type='button'; more.id='chatHistoryMore'; more.hidden=true;
  els.chatList?.after(more);
  const updateChatLabels=()=>{
    period.setAttribute('aria-label',text('chatPeriod'));
    period.options[0].text=text('chatDay'); period.options[1].text=text('chatCurrent');
    more.textContent=text('loadMore');
  };
  updateChatLabels();
  window.addEventListener('scumned:panel-ui-language',updateChatLabels);
  const isDay=()=>period.value==='day';
  const isTransportFrame=row=>/^MW2\|\d+\|[A-Z]\|/.test(chatText(row).trim());
  const chatRows=chatRowsForChannel, chatRenderer=renderChatMessages, originalRender=renderChat;
  let archive=[], checked=0, pending=null, archiveStatus='chatLoading', limit=150, view='', matches=0;
  const gap=new Map();
  let session=null;
  function currentChatSession(){
    if(!session || session.base!==state.apiBase || session.key!==state.apiKey || session.gen!==state.apiConnectionGeneration){
      session={base:state.apiBase,key:state.apiKey,gen:state.apiConnectionGeneration,refill:true,refillAt:0};
      archive=[];gap.clear();checked=0;pending=null;view='';matches=0;archiveStatus='chatLoading';
    }
    return session;
  }
  function rememberGap(rows){
    const since=Date.now()-86400000;
    for(const row of rows){
      if(row?.source!=='scum-chat-log'||eventTime(row)<since||isTransportFrame(row))continue;
      gap.set(chatDedupeKey(row),row);
    }
    if(gap.size>5000){
      const sorted=[...gap.entries()].sort((a,b)=>eventTime(b[1])-eventTime(a[1]));
      for(const [key] of sorted.slice(5000))gap.delete(key);
    }
  }
  function rememberLiveChat(owner){
    if(owner.live===state.chat||!Array.isArray(state.chat))return;
    owner.live=state.chat;
    const rows=state.chat.filter(row=>row?.source==='scum-chat-log'&&!isTransportFrame(row));
    if(!rows.length)return;
    const keys=new Set(rows.map(chatDedupeKey));
    // Keep the messages seen between archive polls. A full, non-overlapping
    // live window is a signal to request a catch-up on the next archive read.
    if(state.chat.length>=300&&owner.keys&&!rows.some(row=>owner.keys.has(chatDedupeKey(row))))owner.refill=true;
    owner.keys=keys;
    rememberGap(rows);
  }
  async function loadArchive(){
    const owner=currentChatSession();
    if(pending || Date.now()-checked<30000 || !isDay()) return pending;
    checked=Date.now();
    pending=(async()=>{
      try {
        const data=await api('/api/module-state?key=chat-history-24h');
        if(owner!==currentChatSession()) return;
        if(data?.schema!==1 || !Array.isArray(data.messages)) throw Error('archive unavailable');
        archive=data.messages.filter(row=>!isTransportFrame(row));
        const since=Date.now()-86400000;
        const stamp=Date.parse(data.updatedAt);
        const delayed=!Number.isFinite(stamp)||Date.now()-stamp>120000;
        archiveStatus=delayed?'chatLag':'';
        // The seeded archive also works before a newly installed server worker starts.
        if(delayed&&(owner.refill||Date.now()-owner.refillAt>=300000)){
          owner.refill=false;
          const recent=await api('/api/chat?limit=5000');
          if(owner!==currentChatSession()) return;
          owner.refillAt=Date.now();
          rememberGap(arrayFromPayload(recent,['chat','messages','events','recent']));
        }else if(!delayed)owner.refill=true;
        // A fresh heartbeat alone does not establish that the gap was imported.
        for(const row of archive)gap.delete(chatDedupeKey(row));
        for(const [key,row] of gap)if(eventTime(row)<since)gap.delete(key);
      } catch (_) {if(owner===currentChatSession()) archiveStatus='chatUnavailable';}
    })().finally(()=>{if(owner===currentChatSession()){pending=null;renderChat();}});
    return pending;
  }
  chatRowsForChannel=function(channel){
    const current=chatRows(channel).filter(row=>!isTransportFrame(row));
    if(!isDay()) return current;
    const since=Date.now()-86400000;
    return [...archive,...gap.values(),...current.filter(row=>!/^translation-(original|result):/i.test(row.source||''))]
      .filter(row=>eventTime(row)>=since);
  };
  renderChatMessages=function(list){
    matches=list.length;
    return chatRenderer(list.slice(0,isDay()?limit:300));
  };
  renderChat=function(){
    rememberLiveChat(currentChatSession());
    const key=[period.value,els.chatChannel?.value,els.chatSearch?.value].join('|');
    if(view!==key){view=key;limit=150;state.chatRenderSignature=null;state.chatRenderContext=null;}
    originalRender();
    more.hidden=!isDay() || matches<=limit;
    if(els.clearChat) els.clearChat.hidden=isDay();
    if(!isDay()) return;
    const meta=document.getElementById('chatReadMeta');
    if(meta){
      meta.textContent=[text('chatDay'),Math.min(matches,limit)+' / '+matches,archiveStatus?text(archiveStatus):''].filter(Boolean).join(' · ');
    }
    if(document.getElementById('page-chat')?.classList.contains('active')) loadArchive();
  };
  more.addEventListener('click',()=>{
    const scroll=els.chatList.scrollTop;limit+=150;state.chatRenderSignature=null;renderChat();els.chatList.scrollTop=scroll;
  });
  period.addEventListener('change',()=>renderChat());
  // app.js bound the original function directly before this extension loaded.
  els.chatSearch?.removeEventListener('input',originalRender);
  els.chatSearch?.addEventListener('input',()=>renderChat());
  const clock=fmtChatTime;
  fmtChatTime=function(event){
    const time=clock(event);
    if(!isDay() || !time || !document.getElementById('page-chat')?.classList.contains('active'))return time;
    const date=new Date(eventTime(event));
    return date.toLocaleDateString(language(),{day:'2-digit',month:'2-digit'})+' '+time;
  };
  const chatLayout=document.querySelector('#page-chat .chat-layout');if(chatLayout)chatLayout.id='compactChatLayout';
  const translate=()=>{window.dispatchEvent(new CustomEvent('scumned:panel-ui-language'));window.ScumNedSteam?.decorate(document);if(document.getElementById('killCategory')){document.querySelectorAll('#killCategory option').forEach(o=>o.textContent=text(o.value));renderKills();}};
  new MutationObserver(translate).observe(document.documentElement,{attributes:true,attributeFilter:['lang']});
  window.addEventListener('scumned:languagechange',translate);
  window.ScumNedActivity={classification,normalize:normalizeKillEvents};
})();
