/* MIDWAY operator workspace. Read-only views; gameplay actions keep the existing guards. */
(function () {
  'use strict';
  const value = (row, keys) => {
    for (const key of keys) if (row?.[key] !== undefined && row[key] !== null && String(row[key]).trim() !== '') return row[key];
    return '';
  };
  const identity = row => ({
    steam: String(value(row, ['steamId','SteamId','steam','memberSteamId'])).trim(),
    profile: String(value(row, ['profileId','userProfileId','serverUserProfileId'])).trim(),
    runtime: String(value(row, ['runtimeKey','RuntimeKey'])).trim()
  });
  function matches(row, target, prefix = '') {
    const id = identity(target);
    const steam = String(value(row, prefix ? [`${prefix}SteamId`,`${prefix}SteamID`] : ['steamId','SteamId','steam','memberSteamId'])).trim();
    const profile = String(value(row, prefix ? [`${prefix}ProfileId`,`${prefix}UserProfileId`] : ['profileId','userProfileId','serverUserProfileId'])).trim();
    if (id.steam && steam) return id.steam === steam;
    if (id.profile && profile) return id.profile === profile;
    return !prefix && !!id.runtime && id.runtime === String(row?.runtimeKey || '') && !steam && !profile;
  }
  const owns = (row, target) => matches(row, target, 'owner') ||
    (!value(row, ['ownerSteamId','ownerProfileId','ownerUserProfileId']) && matches(row, target));
  function stamp(row) {
    const raw = value(row, ['timestampUtc','utc','time','at','createdAt','startedAt']);
    if (typeof raw === 'number') return Number.isFinite(raw) ? (raw < 1e12 ? raw * 1000 : raw) : 0;
    // Ambiguous SCUM wall clocks are not silently interpreted in the browser timezone.
    if (!/(?:Z|[+-]\d\d:\d\d)$/i.test(String(raw))) return 0;
    const n = Date.parse(raw);
    return Number.isFinite(n) ? n : 0;
  }
  function eventsFor(rows, target) {
    const seen = new Set();
    return rows.filter(row => row && ['','target','killer','victim','attacker'].some(role => matches(row, target, role)))
      .sort((a,b) => stamp(b)-stamp(a)).filter(row => {
        // An operation may emit several records, even within the same second.
        if(!row.eventId)return true;
        const key = JSON.stringify([row._workspaceKind, row.eventId]);
        if (seen.has(key)) return false;
        seen.add(key); return true;
      }).slice(0,300);
  }
  function rangePoints(points, from, until) {
    return points.filter(p => Number.isFinite(p.at) && p.at >= from && p.at <= until && Number.isFinite(p.x) && Number.isFinite(p.y));
  }
  function visits(tracks, center, radius, from, until) {
    if (!center || !Number.isFinite(center.x) || !Number.isFinite(center.y)) return [];
    const cm = Math.min(2000, Math.max(10, Number(radius) || 100)) * 100;
    return [...tracks.values()].map(entry => {
      const points = rangePoints(entry.points, from, until).filter(p => Math.hypot(p.x-center.x,p.y-center.y) <= cm);
      return points.length ? {key:entry.key,name:entry.name,first:points[0].at,last:points[points.length-1].at,count:points.length} : null;
    }).filter(Boolean).sort((a,b)=>b.last-a.last);
  }
  function operationState(row) {
    const s = String(row.status || row.state || '').toLowerCase();
    if (row.ok === false || ['failed','error','rejected'].includes(s)) return 'failed';
    if (['verified','confirmed','delivered','completed'].includes(s) || row.gameplayVerified === true) return 'confirmed';
    if (['pending','queued','accepted'].includes(s)) return 'queued';
    if (['running','dispatched','sent'].includes(s)) return 'running';
    return 'unknown'; // HTTP ok is not proof of a game effect.
  }
  const lockedUnavailable = () => ({status:'unavailable',count:null,confirmedCount:null,items:[],types:[]});
  function lockedVehiclesQuery(target) {
    const id=identity(target);
    if(!/^\d{17}$/.test(id.steam) || (id.profile && !/^[1-9]\d*$/.test(id.profile)))return null;
    const query=new URLSearchParams({steamId:id.steam});
    if(id.profile)query.set('profileId',id.profile);
    return `/api/player-locked-vehicles?${query}`;
  }
  function normalizeLockedVehicles(data,target) {
    const unavailable=lockedUnavailable(), invalid=()=>({...unavailable,status:'error'}), id=identity(target);
    if(!lockedVehiclesQuery(target))return unavailable;
    if(data?.schema!=='scumned.player-locked-vehicles.v1')return unavailable;
    if(data.status==='unavailable' && data.available===false)return unavailable;
    if(!['ready','empty','partial'].includes(data.status) || data.available!==true || data.readOnly!==true || data.live!==false || data.source!=='SCUM.db' || data.ownershipBasis!=='saved-locks-and-owner')return invalid();
    const owner=data.identity;
    if(owner?.status!=='matched' || owner.steamId!==id.steam || typeof owner.profileId!=='string' || !/^[1-9]\d*$/.test(owner.profileId) || (id.profile && owner.profileId!==id.profile) || owner.requestedProfileId!==(id.profile||null))return invalid();
    if(!Array.isArray(data.items) || data.items.length>512 || data.confirmedCount!==data.items.length)return invalid();
    const complete=data.complete===true;
    if(data.complete!==true && data.complete!==false)return invalid();
    if((data.status==='partial')===complete || (complete ? data.count!==data.items.length : data.count!==null))return invalid();
    if((data.status==='empty' && data.items.length!==0) || (data.status==='ready' && data.items.length===0))return invalid();
    const seen=new Set(), items=[], types=new Map();
    for(const row of data.items){
      if(!row || typeof row.entityId!=='string' || !/^[1-9]\d*$/.test(row.entityId) || seen.has(row.entityId) || typeof row.assetId!=='string' || !row.assetId.trim() || row.lockOwnerSteamId!==id.steam || row.lockOwnerProfileId!==owner.profileId || row.ownershipBasis!=='saved-locks-and-owner' || row.lockEvidence!=='present-saved' || !Number.isSafeInteger(row.lockCount) || row.lockCount<1 || !Array.isArray(row.lockTypes) || !row.lockTypes.length || row.lockTypes.some(type=>typeof type!=='string'||!type.trim()))return invalid();
      seen.add(row.entityId);
      const coordinates=row.coordinatesAvailable===true && row.coordinateSource==='saved-world' && row.coordinateUnits==='cm' && ['x','y','z'].every(key=>typeof row[key]==='number'&&Number.isFinite(row[key])) ? {x:row.x,y:row.y,z:row.z}:null;
      items.push({entityId:row.entityId,containerEntityId:typeof row.containerEntityId==='string'&&/^[1-9]\d*$/.test(row.containerEntityId)?row.containerEntityId:null,assetId:row.assetId,name:typeof row.alias==='string'?row.alias:'',coordinates,lockCount:row.lockCount,lockTypes:[...row.lockTypes],lockOwnerSteamId:row.lockOwnerSteamId,lockOwnerProfileId:row.lockOwnerProfileId});
      types.set(row.assetId,(types.get(row.assetId)||0)+1);
    }
    return {status:data.status,count:complete?items.length:null,confirmedCount:items.length,items,types:[...types].map(([assetId,count])=>({assetId,count})),complete};
  }
  function normalizeVehicleHistory(data,target) {
    if(data?.schema!=='midway.vehicle-history.v1'||data.steamId!==identity(target).steam||typeof data.season!=='string'||!Array.isArray(data.items)||data.items.length>100||!Number.isSafeInteger(data.total))throw Error('Неверный ответ истории транспорта');
    const ids=new Set();
    for(const row of data.items){
      if(!/^[1-9]\d*$/.test(row?.entityId)||ids.has(row.entityId)||!['exists','unknown','stolen','owner_changed','destroyed','sold','deleted','recovered','reappeared'].includes(row.status))throw Error('Неверная запись истории транспорта');
      ids.add(row.entityId);
      if(row.coordinates&&!['x','y','z'].every(k=>Number.isFinite(row.coordinates[k])))row.coordinates=null;
    }
    return data;
  }
  const model = {identity,matches,owns,stamp,eventsFor,rangePoints,visits,operationState,lockedVehiclesQuery,normalizeLockedVehicles,normalizeVehicleHistory};
  if (typeof module !== 'undefined' && module.exports) { module.exports = model; return; }

  Object.assign(PANEL_TEXT_EN, {
    'Игроки и объекты на карте. Перетаскивай карту и приближай колёсиком.':'Players and objects. Drag the map and zoom with the mouse wheel.',
    'Заполнить окно':'Fill view','Весь остров':'Whole island','Отслеживание':'Tracking',
    'Ожидаем перемещение и следующий свежий снимок.':'Waiting for movement and a fresh snapshot.',
    'Включите слой «Треки перемещений».':'Enable the Movement trails layer.',
    'История этой сессии за 30 минут. Пропуски связи и резкие переносы показаны разрывом.':'Last 30 minutes in this session. Connection gaps and sudden jumps break the trail.',
    'Свежесть и полнота данных':'Data freshness and coverage','Положение':'Location',
    'Нет данных':'No data','Не получено':'Not received','Нет подтверждённых координат':'No confirmed coordinates',
    'Текущий список игроков':'Current player list','Сохранённая карточка':'Saved player card',
    'Недоступные сведения не заменяются нулями':'Unavailable values are not shown as zeros',
    'Разделы игрока':'Player sections','Персонаж и навыки':'Character and skills','Позиция':'Position',
    'Модерация':'Moderation','Действия администратора: выдача, перемещение, модерация':'Admin actions: delivery, teleport and moderation',
    'Закрыть карточку':'Close card','Координаты ⧉':'Coordinates ⧉','Открыть профиль':'Open profile',
    'Выбранный объект':'Selected object','Выбранная точка':'Selected point','Точка карты':'Map point',
    'В поля телепорта':'Use teleport fields','Сведения об игроке':'Player details'
  });

  const $ = id => document.getElementById(id);
  const text = (ru,en) => state.language === 'en' ? en : ru;
  const esc = value => escapeHtml(String(value ?? ''));
  const time = at => at ? new Date(at).toLocaleString(state.language === 'en' ? 'en-GB':'ru-RU',{day:'2-digit',month:'short',hour:'2-digit',minute:'2-digit',second:'2-digit'}) : text('Время не подтверждено','Time not confirmed');
  const empty = (ru,en) => `<p class="workspace-empty">${esc(text(ru,en))}</p>`;
  const button = (action,ru,en,attrs='') => `<button class="btn" type="button" data-workspace="${action}" ${attrs}>${esc(text(ru,en))}</button>`;
  const context = () => `${state.apiBase}|${state.apiConnectionGeneration}|${state.panelUnlocked}`;
  const keyFor = p => { const id=identity(p); return id.steam ? `steam:${id.steam}|profile:${id.profile}` : id.profile ? `profile:${id.profile}` : id.runtime ? `runtime:${id.runtime}` : ''; };
  let scope = context(), selectedKey='', player={}, tab='overview', propertyKind='all', eventKind='all';
  let cache = new Map(), readId=0, propertyRows=[], memberRows=[], markerChoices=[];
  let minutes=1440, replayAt=null, playTimer=null, queryPoint=null;
  let historyAt=0, historyBusy=false, historyKey='', historyRequest=0, visitRequest=0, visitRows=[], visitMessage='';
  let mapProfile=null;
  function checkScope() {
    if (scope === context()) return;
    scope=context();cache.clear();readId++;selectedKey='';player={};queryPoint=null;replayAt=null;
    historyAt=0;historyKey='';historyRequest++;historyBusy=false;visitRequest++;visitRows=[];
    state.mapTrails.clear();state.mapTrackPlayer='';state.mapHistoryPlayers=[];state.mapHistoryMessage='';state.mapHistoryLocal=false;
    closeMapProfile();
    stopPlayback();
  }
  const currentRead = () => cache.get(selectedKey) || {};
  function profileOpened(next) {
    checkScope();
    const selected=state.selectedPlayerTarget || next;
    const key=keyFor(selected);
    if(!key){selectedKey='unresolved';player={...next,...selected};cache.set(selectedKey,{errors:[text('Нет подтверждённого ID игрока','No confirmed player ID')]});renderProfile();return;}
    if (selectedKey!==key) { tab='overview';propertyKind='all';eventKind='all'; }
    selectedKey=key;player={...next,...selected};renderProfile();
    if(!cache.has(key))refreshProfile();
  }
  function stateLabel(row) {
    const map={failed:['Не выполнено','Failed'],confirmed:['Подтверждено','Confirmed'],queued:['В очереди','Queued'],running:['Отправлено','Dispatched'],unknown:['Требует сверки','Needs verification']};
    return text(...map[operationState(row)]);
  }
  function eventLabel(row) {
    if(row._workspaceKind==='kills')return text('Событие боя','Combat event');
    const labels={teleport:['Перемещение игрока','Player teleport'],grant_item:['Выдача предмета','Item delivery'],vehicle_rental:['Аренда транспорта','Vehicle rental']};
    if(labels[row.action])return text(...labels[row.action]);
    return translatePanelText(AUDIT_ACTION_NAMES[row.action]||text('Действие сервера','Server action'));
  }
  function renderProfile() {
    const root=$('profileWorkspace'); if (!root || !selectedKey) return;
    const focusId=root.contains(document.activeElement)?document.activeElement.id:'';
    const read=currentRead();
    const tabs=[['overview','Обзор','Overview'],['history','Хроника','Timeline'],['fleet','Транспорт','Vehicles'],['property','Имущество','Property'],['squad','Отряд','Squad']];
    root.innerHTML=`<div class="workspace-toolbar"><div class="workspace-tabs" role="tablist" aria-label="${text('Сведения об игроке','Player details')}">${tabs.map(([id,ru,en])=>`<button type="button" role="tab" id="workspace-tab-${id}" aria-controls="workspace-panel" aria-selected="${tab===id}" tabindex="${tab===id?0:-1}" data-workspace-tab="${id}">${text(ru,en)}</button>`).join('')}</div><div class="button-row">${button('inventory','Инвентарь','Inventory')}${button('statistics','Статистика','Statistics')}${button('refresh',read.loading?'Читаю…':'Обновить сведения',read.loading?'Loading…':'Refresh details',read.loading?'disabled':'')}</div></div>
      <p class="workspace-source" role="status">${read.loading?text('Чтение сведений…','Loading details…'):read.at?text('Получено: ','Received: ')+time(read.at):text('Сведения ещё не запрошены. Нажмите «Обновить сведения».','Details have not been requested. Select Refresh details.')}</p>
      ${read.errors?.length?`<p class="workspace-warning">${text('Часть сведений недоступна: ','Some data is unavailable: ')}${read.errors.map(esc).join(' · ')}</p>`:''}
      <div id="workspace-panel" role="tabpanel" aria-labelledby="workspace-tab-${tab}">${({overview:overview,history:history,fleet,property:properties,squad:squad})[tab](read)}</div>`;
    if($('workspace-event-kind'))$('workspace-event-kind').value=eventKind;
    if(focusId)$(focusId)?.focus({preventScroll:true});
  }
  function overview(read) {
    const wallet=read.wallet || {};
    const stats=[['Баланс','Balance',value(wallet,['normalBalance','moneyBalance'])],['Золото','Gold',wallet.goldBalance],['Слава','Fame',wallet.famePoints]];
    const metric=(ru,en,v)=>`<div class="workspace-metric"><span>${text(ru,en)}</span><b>${v!==undefined&&v!==null&&v!==''?esc(v):'—'}</b></div>`;
    const coord=playerPrefillCoordinates(findPlayerByIdentity(player.steamId,player.name,player.runtimeKey)||player);
    return `<div class="workspace-metrics">${stats.map(s=>metric(...s)).join('')}</div>
      <div class="workspace-summary"><section><h3>${text('Персонаж','Character')}</h3><dl>${[['Сила','Strength','strength'],['Выносливость','Constitution','constitution'],['Ловкость','Dexterity','dexterity'],['Интеллект','Intelligence','intelligence']].map(([ru,en,k])=>`<div><dt>${text(ru,en)}</dt><dd>${esc(read.attributes?.[k]??'—')}</dd></div>`).join('')}</dl>${button('character','Все навыки и атрибуты','All skills and attributes')}</section>
      <section><h3>${text('Связь и положение','Identity and location')}</h3><dl><div><dt>Steam ID</dt><dd>${esc(player.steamId||'—')}</dd></div><div><dt>${text('Координаты','Coordinates')}</dt><dd>${coord?esc(formatCoordsShort(coord)):'—'}</dd></div></dl><div class="button-row">${button('copy-id','Скопировать Steam ID','Copy Steam ID',player.steamId?'':'disabled')}${button('map-player','Показать на карте','Show on map',coord?'':'disabled')}</div></section></div>
      <p class="workspace-source">${text('«—» означает, что значение не получено. Сведения о персонаже читаются из доступного серверу сохранения.','“—” means the value was not received. Character details come from the save available to the server.')}</p><div class="workspace-vehicle-columns">${lockedVehiclesCard(read)}${vehicleHistoryCard(read)}</div>`;
  }
  function vehicleHistoryCard(read) {
    const h=read.vehicleHistory;
    const title=`<div class="locked-heading"><div><span class="locked-eyebrow">${text('История владения','Ownership history')}</span><h3>${text('Ранее во владении','Previously owned')}</h3></div><div class="locked-count"><b>${h?h.total:'—'}</b></div></div>`;
    if(!h)return `<section class="locked-vehicles vehicle-history">${title}<p role="status">${read.loading?text('Загружаем историю…','Loading history…'):text('История пока недоступна. Обновите сведения.','History is unavailable. Refresh details.')}</p></section>`;
    const labels={exists:['Существует','Exists'],destroyed:['Уничтожен','Destroyed'],stolen:['Украден','Stolen'],owner_changed:['Сменился владелец','Owner changed'],sold:['Продан','Sold'],deleted:['Удалён','Deleted'],recovered:['Восстановлен','Recovered'],reappeared:['Снова обнаружен','Seen again'],unknown:['Состояние неизвестно','State unknown']};
    const reasons={
      'inactive-timer':['Истёк срок неактивности','Inactivity timer expired'],
      'delete-command':['Команда удаления','Delete command'],
      'welcome-expired':['Истёк срок стартового транспорта','Starter vehicle expired'],
      'rental-expired':['Истёк срок аренды','Rental expired'],
      'welcome-return':['Возврат стартового транспорта','Starter vehicle returned'],
      'rental-return':['Возврат арендованного транспорта','Rental vehicle returned'],
      'forbidden-zone-timer':['Истёк таймер запретной зоны','Restricted zone timer expired']
    };
    const warning=h.journalStatus==='loading'?text('Журнал ещё загружается.','Journal is still loading.'):
      h.journalStatus==='unavailable'?text('Журнал временно недоступен.','Journal temporarily unavailable.'):
      h.sourcePartial||h.journalStatus==='partial'?text('В журнале есть пропуски. История неполная.','Some journal entries are missing. History is incomplete.'):'';
    return `<section class="locked-vehicles vehicle-history">${title}<p class="workspace-source">${text('Обновлено: ','Updated: ')}${esc(time(h.observedAt*1000))}${h.stale?' · '+text('данные устарели','data is stale'):''}</p>${warning?`<p class="locked-warning">${esc(warning)}</p>`:''}
      ${h.items.length?`<ul class="locked-list">${h.items.map((row,index)=>{
        const label=window.ScumVehicleIcons?.label(row)||friendlyAssetName(row.assetId,'vehicle'),name=window.ScumVehicleIcons?.displayName?.(row)||row.name||label,coords=row.coordinates;
        return `<li class="locked-item"><details class="locked-detail"><summary class="locked-summary"><span class="locked-vehicle-icon" aria-hidden="true">${window.ScumVehicleIcons?.html(row)||mapKindIcon('vehicle')}</span><span class="locked-item-details"><b>${esc(name)}</b><span>${esc(label)} · ID ${esc(row.entityId)}</span><small class="vh-status vh-${row.status}">${esc(text(...labels[row.status]))}${row.currentlyLockedByPlayer?' · '+text('сейчас под замком игрока','currently locked by player'):''}</small></span><span class="locked-expand">⌄</span></summary><div class="locked-detail-body">
          <p>${text('Учтён во владении: ','Recorded ownership: ')}${esc(time(row.firstOwnedAt*1000))} — ${esc(time(row.lastOwnedAt*1000))}</p>
          <p class="workspace-source">${row.ownershipBasis==='saved-lock'?text('Замок и владелец подтверждены сохранением.','Lock and owner confirmed in save.'):row.ownershipBasis==='saved-registration'?text('Регистрация на игрока подтверждена. Замок не подтверждён.','Registration confirmed. Lock not confirmed.'):text('Владелец указан в журнале. Установка замка не подтверждена.','The journal names the owner. Lock installation is unconfirmed.')}</p>
          ${['destroyed','deleted','sold'].includes(row.status)&&row.terminalAt?'<p>'+esc(text(...labels[row.status]))+' · '+esc(time(row.terminalAt*1000))+'</p>':''}
          ${row.status==='deleted'&&Object.hasOwn(reasons,row.terminalReason)?'<p>'+esc(text(...reasons[row.terminalReason]))+'</p>':''}
          <p>${coords?esc(formatCoordsShort(coords))+' '+text('см','cm'):text('Координаты неизвестны','Coordinates unknown')} · ${esc(time(row.coordinateAt*1000))}</p><p class="workspace-source">${row.coordinatesCurrent?text('Последнее наблюдение в сохранении.','Last observation in a save.'):text('Последние известные координаты; текущее положение не подтверждено.','Last known coordinates; current location is unconfirmed.')}</p>
          ${button('map-history','На карте','On map',`data-row="${index}" ${coords?'':'disabled'}`)}
          <div class="vh-comments"><h4>${text('Комментарии администраторов','Administrator comments')}</h4>${(row.comments?.items||[]).map(c=>`<article><b>${esc(c.author)}</b><time>${esc(time(c.at*1000))}</time><p>${esc(c.text)}</p></article>`).join('')||`<p>${text('Комментариев пока нет','No comments yet')}</p>`}${row.comments?.nextBefore?button('comments-more','Предыдущие комментарии','Earlier comments',`data-row="${index}"`):''}
          <label>${text('Новый комментарий','New comment')}<textarea maxlength="4000" rows="3" data-history-comment="${esc(row.entityId)}" placeholder="${esc(text('Что важно знать об этом транспорте','What should administrators know about this vehicle'))}">${esc(read.historyDrafts?.[row.entityId]?.text||'')}</textarea></label>${button('comment-save','Добавить комментарий','Add comment',`data-row="${index}"`)}<p class="vh-comment-status" role="status"></p></div>
          </div></details></li>`;
      }).join('')}</ul>`:`<p>${text('Записей об этом игроке пока нет.','No records for this player yet.')}</p>`}
      ${h.nextOffset!==null?button('history-more','Показать ещё','Show more'):''}<p class="locked-source">${text('История накапливается с ','History is accumulated since ')}${esc(time(h.trackingSince*1000))}. ${text('Доступные старые события импортируются из журнала. Полнота более ранней истории не гарантируется.','Available earlier events are imported from the journal. Older history may be incomplete.')}</p></section>`;
  }
  function lockedVehiclesCard(read) {
    const data=read.lockedVehicles || {...lockedUnavailable(),status:read.loading?'loading':'unavailable'};
    const title=`<div class="locked-heading"><div><span class="locked-eyebrow">${text('По последнему сохранению сервера','From the latest server save')}</span><h3>${text('Транспорт под замком','Locked vehicles')}</h3></div><div class="locked-count"><b>${data.count===null?'—':data.count}</b><span>${text('единиц','vehicles')}</span></div></div>`;
    const messages={loading:['Проверяем замки транспорта…','Checking vehicle locks…'],error:['Не удалось получить список. Обновите сведения игрока.','Could not retrieve the list. Refresh player details.'],unavailable:['Данные о замках недоступны. Количество транспорта неизвестно.','Lock data is unavailable. The vehicle count is unknown.'],empty:['В сохранении нет зарегистрированного на игрока транспорта с установленным замком.','The save contains no vehicles registered to this player with an installed lock.']};
    if(messages[data.status])return `<section class="locked-vehicles" data-locked-state="${data.status}" aria-busy="${data.status==='loading'}">${title}<p class="locked-message" role="status">${text(...messages[data.status])}</p></section>`;
    const label=row=>window.ScumVehicleIcons?.label(row)||friendlyAssetName(row.assetId,'vehicle');
    return `<section class="locked-vehicles" data-locked-state="${data.status}">${title}
      ${data.status==='partial'?`<p class="locked-warning" role="status">${text('Найдено ','Found ')}<b>${data.confirmedCount}</b>${text(', список неполный. Общее количество неизвестно.','; the list is incomplete. The total count is unknown.')}</p>`:''}
      <ul class="locked-types" aria-label="${text('Виды транспорта','Vehicle types')}">${data.types.map(row=>`<li><span>${esc(label(row))}</span><b>${row.count}</b></li>`).join('')}</ul>
      <ul class="locked-list">${data.items.map((row,index)=>{
        const coords=row.coordinates, name=window.ScumVehicleIcons?.displayName?.(row)||row.name||label(row);
        const field=(ru,en,content)=>`<div><dt>${text(ru,en)}</dt><dd>${content}</dd></div>`;
        return `<li class="locked-item"><details class="locked-detail"><summary class="locked-summary"><span class="locked-vehicle-icon" aria-hidden="true">${window.ScumVehicleIcons?.html(row) || mapKindIcon('vehicle')}</span><span class="locked-item-details"><b>${esc(name)}</b><span>${esc(label(row))} · ID ${esc(row.entityId)}</span><small>${text('Замок установлен','Lock installed')}</small></span><span class="locked-expand"><span class="locked-expand-open">${text('Подробнее','Details')}</span><span class="locked-expand-close">${text('Свернуть','Collapse')}</span><span aria-hidden="true">⌄</span></span></summary>
          <div class="locked-detail-body"><dl class="locked-facts">
            ${field('Тип транспорта','Vehicle type',esc(label(row)))}
            ${field('Установлено замков','Installed locks',`${row.lockCount} · ${[...new Set(row.lockTypes)].map(type=>esc(friendlyAssetName(type,'item'))).join(', ')}`)}
            ${field('ID транспорта','Vehicle ID',esc(row.entityId))}
            ${row.containerEntityId?field('ID контейнера','Container ID',esc(row.containerEntityId)):''}
            ${field('Регистрация · Steam ID','Registration · Steam ID',esc(row.lockOwnerSteamId))}
            ${field('Регистрация · ID профиля','Registration · Profile ID',esc(row.lockOwnerProfileId))}
            ${field('Положение в сохранении','Saved location',coords?`${esc(mapSectorLabel(coords,read.map||state.map))} · ${esc(formatCoordsShort(coords))} ${text('см','cm')}`:text('Координаты недоступны','Coordinates unavailable'))}
          </dl><p class="locked-detail-note">${text('По последнему сохранению сервера. Текущее положение и тот, кто поставил замок, не определяются этими данными.','From the latest server save. These data do not establish the current position or who installed the lock.')}</p><button class="btn locked-map" type="button" data-workspace="map-locked" data-row="${index}" aria-label="${esc(text('На карте: ','On map: ')+name)}" ${coords?'':'disabled'}>${text('На карте','On map')}</button></div></details></li>`;
      }).join('')}</ul><p class="locked-source">${text('Зарегистрирован на игрока, установлен замок (сохранение). Давность сохранения неизвестна; положение транспорта могло измениться.','Registered to the player, with an installed lock (saved data). Save age is unknown; vehicle locations may have changed.')}</p></section>`;
  }
  function history(read) {
    const all=eventsFor(read.events || [],player);
    const rows=all.filter(r=>eventKind==='all'||r._workspaceKind===eventKind);
    return `<div class="workspace-filters"><label>${text('События','Events')}<select id="workspace-event-kind"><option value="all">${text('Все события','All events')}</option><option value="actions">${text('Действия','Actions')}</option><option value="kills">${text('Бой','Combat')}</option></select></label><span>${text('В доступной выборке: ','In the available sample: ')}${rows.length}</span></div>
      <ol class="workspace-timeline">${rows.map(r=>`<li><time>${esc(time(stamp(r)))}</time><div><b title="${esc(r.action||r.type||'')}">${esc(eventLabel(r))}</b><p>${esc(auditRedactText(String(value(r,['message','result','description']))))}</p>${r._workspaceKind!=='kills'?`<span class="workspace-state state-${operationState(r)}">${esc(stateLabel(r))}</span>`:''}</div></li>`).join('')}</ol>
      ${rows.length?'':empty('В полученной выборке нет событий этого игрока.','No events for this player in the retrieved sample.')}
      <p class="workspace-source">${text('Последние записи доступных журналов, до 300 из каждого источника. Это не полная история сервера. Записи без точного ID игрока не объединяются по нику.','Recent available log records, up to 300 from each source. This is not the full server history. Records without a matching player ID are not joined by name.')}</p>`;
  }
  const garageFilters=[['vehicles','Транспорт игрока','Player vehicles'],['squadVehicles','Транспорт отряда','Squad vehicles'],['garage','В гараже','In garage']];
  const garageStates={stored:['В гараже','In garage'],storing:['Сохранение','Storing'],taking:['Выдача','Returning'],review:['Нужна проверка','Needs review']};
  document.addEventListener('error',e=>{
    if(e.target instanceof HTMLImageElement && e.target.classList.contains('workspace-vehicle-image'))e.target.remove();
  },true);
  function garageLock(lock) {
    if(!lock)return '';
    const names={Basic:['Обычный замок','Basic lock'],Medium:['Улучшенный замок','Medium lock'],
      Advanced:['Сложный замок','Advanced lock'],BCULock_Item:['Замок BCU','BCU lock'],DialLock_Item:['Кодовый замок','Combination lock']};
    const key=lock.replace(/^Lock_Item_/,'').replace(/_C$/,'');
    return Object.hasOwn(names,key)?text(...names[key]):lock;
  }
  async function loadGarage(read) {
    const key=selectedKey,ctx=context(),who=identity(player),url=lockedVehiclesQuery(player);
    try {
      if(!url)throw Error();
      const data=unwrapApiEnvelope(await api(url.replace('/player-locked-vehicles?', '/player-garage?'),{timeoutMs:15000}));
      if(ctx!==context()||cache.get(key)!==read)return;
      if(data?.steamId!==who.steam||data.profileId!==who.profile||!garageFilters.every(([k])=>Array.isArray(data[k])))throw Error();
      read.garageData=data;
      read.garageUntil=Date.now()+1000*Math.min(60,data.vehiclesValidFor||30);
      setTimeout(()=>{
        if(ctx===context()&&key===selectedKey&&currentRead()===read&&tab==='fleet'&&read.garageUntil<=Date.now()){
          read.garageData=null;renderProfile();
        }
      },Math.max(1,read.garageUntil-Date.now()+10));
    } catch {read.garageData=null;}
    finally {
      if(ctx===context()&&key===selectedKey&&currentRead()===read&&tab==='fleet')renderProfile();
    }
  }
  function fleet(read) {
    if(read.loading)return empty('Чтение сведений…','Loading details…');
    if(!('garageData' in read)&&cache.get(selectedKey)===read){
      read.garageData='loading';
      queueMicrotask(()=>{if(read===currentRead()&&tab==='fleet')void loadGarage(read);else delete read.garageData;});
    }
    const data=read.garageData,kind=read.garageFilter||'vehicles',stored=kind==='garage';
    if(data==='loading')return empty('Чтение сведений…','Loading details…');
    if(!data||read.garageUntil<=Date.now())return empty('Нет свежих данных. Нажмите «Обновить сведения».','No current data. Select Refresh details.');
    const unavailable=k=>k==='garage'?!data.garageAvailable:data.vehiclesStale||k==='squadVehicles'&&!data.squadAvailable;
    const controls='<div class="workspace-filters"><div class="button-row">'+garageFilters.map(([k,ru,en])=>
      button('fleet-filter',ru+' · '+(unavailable(k)?'—':data[k].length),en+' · '+(unavailable(k)?'—':data[k].length),'data-filter="'+k+'" aria-pressed="'+(k===kind)+'"')
    ).join('')+'</div></div>';
    if(unavailable(kind))return controls+empty('Нет подтверждённых данных.','No confirmed data.');
    if(!data[kind].length)return controls+empty('Транспорт не найден.','No vehicles found.');
    const source=stored?'':'<p class="workspace-source">'+text('По сохранению сервера','From server save')+' · '+esc(time(data.vehiclesUpdatedAt*1000))+'</p>';
    return controls+source+data[kind].map((row,index)=>{
      const details=stored?['№ '+row.garageNumber,text(...(garageStates[row.status]||garageStates.review)),time(row.storedAt*1000)]:
        [row.ownerName,row.sector,row.coordinates?formatCoordsShort(row.coordinates)+' '+text('см','cm'):text('Координаты недоступны','Coordinates unavailable')];
      const jump=!stored&&row.coordinates?button('map-fleet','На карте','On map','data-row="'+index+'"'):'';
      const photo=/^\/assets\/garage\/[a-z0-9-]{1,48}\.(png|webp)$/.test(row.icon||'')?
        '<img class="workspace-vehicle-image" alt="" src="'+esc(row.icon)+'" decoding="async" loading="lazy">':'';
      return '<div class="workspace-property"><div>'+photo+'<strong>'+esc(row.name)+' · #'+esc(row.entityId)+'</strong><p>'+
        [row.model!==row.name?row.model:'',garageLock(row.lock),...details].filter(Boolean).map(esc).join(' · ')+'</p></div>'+jump+'</div>';
    }).join('');
  }
  function properties(read) {
    const map=read.map || {};
    const categories=[['vehicles','Транспорт по регистрации','Registered vehicles'],['chests','Контейнеры','Containers'],['flags','Флаги','Flags']];
    propertyRows=[];
    const sections=categories.filter(([kind])=>propertyKind==='all'||kind===propertyKind).map(([kind,ru,en])=>{
      const rows=Array.isArray(map[kind])?worldDataRows(map[kind]):null;
      const own=rows?.filter(r=>owns(r,player)) || [];
      return `<section class="workspace-property-group"><h3>${text(ru,en)} <small>${rows?own.length:'—'}</small></h3>${!rows?empty('Сведения ещё не получены.','Data has not been received.'):!own.length?empty('В полученной выборке нет объектов с подтверждённым владельцем.','No objects with a matching owner in the retrieved sample.'):own.map(row=>{
        const index=propertyRows.push({...row,_kind:kind})-1;
        const coords=worldObjectCoords(row), entityId=String(row.entityId||'');
        return `<article class="workspace-property"><div><b>${esc(row.name||compactAssetLabel(row,kind))}</b><small>${entityId?`ID ${esc(entityId)} · `:''}${coords?esc(formatCoordsShort(coords)):text('Координаты недоступны','Coordinates unavailable')}</small></div><div class="button-row">${button('map-property','На карте','On map',`data-row="${index}" ${coords?'':'disabled'}`)}${kind!=='flags'&&/^\d+$/.test(entityId)?`<button class="btn" type="button" data-container-inventory="${esc(entityId)}">${text('Инвентарь','Inventory')}</button>`:''}</div></article>`;
      }).join('')}</section>`;
    }).join('');
    return `<div class="workspace-filters"><label>${text('Категория','Category')}<select id="workspace-property-kind"><option value="all">${text('Всё имущество','All property')}</option>${categories.map(([k,ru,en])=>`<option value="${k}" ${propertyKind===k?'selected':''}>${text(ru,en)}</option>`).join('')}</select></label>${button('inventory','Инвентарь персонажа','Character inventory')}</div>${['all','vehicles'].includes(propertyKind)?lockedVehiclesCard(read):''}${sections}<p class="workspace-source">${text('Учитываются точные ID владельцев. Регистрация транспорта сама по себе не подтверждает замок. Объект рядом с игроком не считается его собственностью. Выборка может быть неполной.','Only exact owner IDs are matched. Vehicle registration alone does not confirm a lock. Nearby objects are not treated as owned property. The sample may be incomplete.')}</p>`;
  }
  function squad(read) {
    const squads=read.squads || [];
    const found=squads.find(s=>s.members?.some(m=>matches(m,player))) || squads.find(s=>player.squadId!=null&&String(s.squadId||s.id)===String(player.squadId));
    memberRows=found?.members || [];
    if (!found) return empty('В доступных сведениях отряд не определён. Обновите сведения или откройте общий список отрядов.','No squad identified in the available data. Refresh details or open the squad list.')+button('squads','Все отряды','All squads');
    return `<h3>${esc(found.squadName || found.name || text('Отряд','Squad'))}</h3><div class="workspace-members">${memberRows.map((m,index)=>`<button class="workspace-member" type="button" data-workspace="member" data-row="${index}"><span>${esc(m.name||m.memberName||m.steamId||'—')}</span><small>${esc(m.rank||m.memberRank||'')} · ${esc(m.steamId||m.memberSteamId||'—')}</small><span aria-hidden="true">→</span></button>`).join('')}</div>${button('squads','Открыть список отрядов','Open squad list')}`;
  }
  async function refreshProfile() {
    checkScope(); if (!selectedKey || selectedKey==='unresolved' || currentRead().loading) return;
    const key=selectedKey, ctx=context(), request=++readId, target={...player};
    const read={loading:true,errors:[]};cache.set(key,read);renderProfile();
    while(cache.size>20){const oldest=cache.keys().next().value;if(oldest===key)break;cache.delete(oldest);}
    const q=new URLSearchParams({steamId:target.steamId||'',name:target.name||'',runtimeKey:target.runtimeKey||''});
    const jobs=[['wallet',`/api/player/wallet?${q}`],['attributes',`/api/player/attributes?${q}`],['map','/api/map'],['squads','/api/squads'],['actions','/api/action-log?limit=300'],['kills','/api/kills']];
    const lockedUrl=lockedVehiclesQuery(target);
    if(lockedUrl)jobs.push(['lockedVehicles',lockedUrl]);else read.lockedVehicles=lockedUnavailable();
    if(/^\d{17}$/.test(identity(target).steam))jobs.push(['vehicleHistory',`/api/player-vehicle-history?steamId=${identity(target).steam}`]);
    const answers=await Promise.allSettled(jobs.map(([,url])=>api(url)));
    if (ctx!==context() || cache.get(key)!==read) return;
    read.events=[];
    answers.forEach((answer,i)=>{
      const [kind]=jobs[i];
      if(kind==='vehicleHistory'){
        try{if(answer.status==='fulfilled')read.vehicleHistory=normalizeVehicleHistory(unwrapApiEnvelope(answer.value),target);}catch(_){read.errors.push('vehicle-history');}
        return;
      }
      if(kind==='lockedVehicles'){
        read.lockedVehicles=answer.status==='fulfilled'?normalizeLockedVehicles(unwrapApiEnvelope(answer.value),target):{...lockedUnavailable(),status:[404,405,501].includes(answer.reason?.httpStatus)?'unavailable':'error'};
        return;
      }
      if (answer.status!=='fulfilled') {read.errors.push(text(...({wallet:['Кошелёк','Wallet'],attributes:['Персонаж','Character'],map:['Имущество','Property'],squads:['Отряд','Squad'],actions:['Журнал действий','Action log'],kills:['Бой','Combat']})[kind]));return;}
      const data=unwrapApiEnvelope(answer.value);
      if (data?.error || data?.ok===false) {read.errors.push(kind);return;}
      if (kind==='wallet'||kind==='attributes') { const result=normalizePlayerFactRead(kind,answer.value,target.steamId);read[kind]=result.data;if(result.data?.error)read.errors.push(kind); }
      else if (kind==='actions'||kind==='kills') read.events.push(...arrayFromPayload(data,[kind,'events','rows','recent']).map(r=>({...r,_workspaceKind:kind})));
      else if (kind==='squads') {
        const rows=arrayFromPayload(data,['squads','rows','members']);
        const grouped=new Map();
        for (const row of rows) {
          if (Array.isArray(row.members)) { grouped.set(String(row.squadId||row.id),row);continue; }
          const id=String(row.squadId||row.id||'');if(!id)continue;
          if(!grouped.has(id))grouped.set(id,{...row,members:[]});
          grouped.get(id).members.push({name:row.memberName,steamId:row.memberSteamId,memberId:row.memberId,rank:row.memberRank});
        }
        read.squads=[...grouped.values()];
      } else read.map=data;
    });
    read.loading=false;read.at=Date.now();read.request=request;
    if(key===selectedKey)renderProfile();
  }
  let mapJump=0;
  async function showMapRow(row,kind='player') {
    const coords=kind==='player'?playerPrefillCoordinates(row):worldObjectCoords(row);
    if(!coords||worldCoordinateReason({...row,...coords})){toast(text('Координаты недоступны','Coordinates unavailable'));return;}
    const request=++mapJump,ctx=context();
    closeMapProfile();
    setPage('map',false);
    // A profile may have loaded a private snapshot before the map has ever been opened.
    // Wait until the map has applied its own projection and first-fit transform.
    if(!state.map?.bounds||!state.mapLastRefreshedAt||els.mapImage.getAttribute('src')!==state.map.mapImageUrl){
      try{await refreshMap();}catch(e){if(ctx===context()&&request===mapJump&&state.page==='map')toast(e.message);return;}
    }
    if(ctx!==context()||request!==mapJump||state.page!=='map')return;
    const p=state.map?.bounds&&mapDrawablePosition(coords,state.map.bounds),g=mapViewportGeometry();
    if(!p||!g||!state.map?.mapImageUrl){toast(text('Не удалось показать точку на карте','Unable to locate the point on the map'));return;}
    state.mapZoom=mapClampedZoom(Math.max(state.mapZoom,2));
    state.mapPan={x:(.5-p.px/100)*g.size*state.mapZoom,y:(.5-p.py/100)*g.size*state.mapZoom};
    applyMapZoom();
    setMapSelection({...row,...coords,kind,title:row.name||compactAssetLabel(row,kind)});
  }
  function showLockedVehicle(index) {
    checkScope();
    const row=currentRead().lockedVehicles?.items?.[index];
    if(!row?.coordinates)return;
    showMapRow({...row,...row.coordinates,name:window.ScumVehicleIcons?.displayName?.(row)||row.name||friendlyAssetName(row.assetId,'vehicle'),readOnly:true,savedLocation:true},'vehicle');
  }
  async function historyAction(name,index,action){
    const read=currentRead(),h=read.vehicleHistory,row=h?.items[index],ctx=context(),key=selectedKey;
    if(!h||action.disabled)return;
    if(name==='map-history'){if(row?.coordinates)showMapRow({...row,...row.coordinates,readOnly:true,savedLocation:true},'vehicle');return;}
    action.disabled=true;
    const message=action.closest('.vh-comments')?.querySelector('[role="status"]');
    try{
      if(name==='history-more'){
        const next=normalizeVehicleHistory(unwrapApiEnvelope(await api(`/api/player-vehicle-history?steamId=${h.steamId}&offset=${h.nextOffset}`)),player);
        if(ctx!==context()||key!==selectedKey||currentRead()!==read)return;
        if(next.season!==h.season)throw Error(text('Сезон изменился. Обновите карточку.','Season changed. Refresh the profile.'));
        const seen=new Set(h.items.map(v=>v.entityId));h.items.push(...next.items.filter(v=>!seen.has(v.entityId)));h.nextOffset=next.nextOffset;h.total=next.total;
      }else if(name==='comments-more'){
        const result=unwrapApiEnvelope(await api(`/api/vehicle-history/comments?${new URLSearchParams({entityId:row.entityId,season:h.season,before:row.comments.nextBefore})}`));
        if(ctx!==context()||key!==selectedKey||currentRead()!==read)return;
        const seen=new Set(row.comments.items.map(c=>c.id));row.comments.items.push(...result.items.filter(c=>!seen.has(c.id)));row.comments.nextBefore=result.nextBefore;
      }else if(name==='comment-save'){
        const draft=read.historyDrafts?.[row.entityId];if(!draft?.text.trim())throw Error(text('Введите комментарий.','Enter a comment.'));
        const result=unwrapApiEnvelope(await api('/api/vehicle-history/comments',{method:'POST',body:JSON.stringify({entityId:row.entityId,season:h.season,text:draft.text,commentId:draft.id})}));
        if(ctx!==context()||key!==selectedKey||currentRead()!==read)return;
        row.comments=result;delete read.historyDrafts[row.entityId];
      }
      const open=[...document.querySelectorAll('.vehicle-history details[open]')].map(e=>e.querySelector('[data-history-comment]')?.dataset.historyComment);
      renderProfile();document.querySelectorAll('.vehicle-history details').forEach(e=>{if(open.includes(e.querySelector('[data-history-comment]')?.dataset.historyComment))e.open=true;});
    }catch(error){if(message)message.textContent=error.message;else toast(error.message);}
    finally{if(action.isConnected)action.disabled=false;}
  }
  function period() {
    const now=Date.now();return {from:now-minutes*60000,until:replayAt??now};
  }
  function openMapProfile(row) {
    if(!mapProfile) {
      const anchor=document.createComment('map-profile-return');
      els.playerProfile.before(anchor);
      const overlay=document.createElement('div');overlay.className='map-profile-overlay';
      overlay.setAttribute('role','dialog');overlay.setAttribute('aria-modal','true');overlay.setAttribute('aria-labelledby','profName');
      const focus=document.activeElement;
      (document.fullscreenElement || document.body).append(overlay);overlay.append(els.playerProfile);
      mapProfile={anchor,overlay,focus};
      overlay.addEventListener('click',e=>{if(e.target===overlay)closePlayerProfile();});
      for(const event of ['pointerdown','pointermove','wheel'])overlay.addEventListener(event,e=>e.stopPropagation());
      overlay.addEventListener('keydown',e=>{
        if(e.key==='Escape'){e.preventDefault();e.stopPropagation();closePlayerProfile();return;}
        if(e.key!=='Tab')return;
        const nodes=[...overlay.querySelectorAll('button,input,select,textarea,a[href],[tabindex="0"]')].filter(n=>!n.disabled&&n.getClientRects().length);
        const first=nodes[0],last=nodes.at(-1);
        if(e.shiftKey&&document.activeElement===first){e.preventDefault();last?.focus();}
        else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first?.focus();}
      });
    }
    openPlayerProfile(row,{scroll:false,actions:false});
    els.profClose?.focus({preventScroll:true});
  }
  function restoreMapProfile() {
    if(!mapProfile)return;
    const saved=mapProfile;mapProfile=null;saved.anchor.replaceWith(els.playerProfile);saved.overlay.remove();
    if(saved.focus?.isConnected)saved.focus.focus({preventScroll:true});
  }
  function closeMapProfile(){if(mapProfile)closePlayerProfile();}
  async function refreshMapHistory(force=false) {
    checkScope();
    if(state.page!=='map'||document.hidden)return;
    const members=window.MidwayMap?.trackSteamIds()||[];
    const vehicles=window.MidwayMap?.trackVehicleIds()||[];
    const selectionKey=()=>state.mapTrackPlayer||((window.MidwayMap?.trackSteamIds()||[]).length?'squad:'+window.MidwayMap.trackSteamIds().join(',')+'|'+window.MidwayMap.trackVehicleIds().join(','):'');
    const key=selectionKey();
    if(!force&&historyBusy)return;
    if(!force&&key===historyKey&&Date.now()-historyAt<15000)return;
    historyKey=key;historyBusy=true;historyAt=Date.now();
    const request=++historyRequest,server=scope;
    if(force){replayAt=null;stopPlayback();}
    state.mapHistoryMessage=text('Читаем историю выбранного игрока…','Reading player history…');
    try {
      const steam=key.startsWith('steam:')?key.slice(6):'';
      const vehicle=key.startsWith('vehicle:')?key.slice(8):'';
      const params=new URLSearchParams({from:String(Math.floor((Date.now()-minutes*60000)/1000))});
      if(steam)params.set('steamId',steam);else if(vehicle)params.set('vehicleIds',vehicle);else {
        if(members.length)params.set('steamIds',members.join(','));
        if(vehicles.length)params.set('vehicleIds',vehicles.slice(0,128).join(','));
      }
      const data=unwrapApiEnvelope(await api('/api/map/history?'+params,{timeoutMs:10000}));
      const currentKey=selectionKey();
      if(request!==historyRequest||server!==context()||key!==currentKey)return;
      if(!data||!Array.isArray(data.players)||!Array.isArray(data.points))throw Error('history unavailable');
      state.mapHistoryLocal=false;
      state.mapHistoryPlayers=data.players;
      state.mapTrails.clear();
      const name=data.players.find(p=>p.key===key)?.name||steam;
      if(steam)state.mapTrails.set(key,{key,name,points:data.points,lastSeenAt:data.points.at(-1)?.at||0});
      else for(const track of data.tracks||[])state.mapTrails.set(track.key,{...track,lastSeenAt:track.points.at(-1)?.at||0});
      const coverage=data.from?text('Записано с ','Recorded since ')+time(data.from):text('Запись начнётся после получения координат.','Recording starts when positions become available.');
      state.mapHistoryMessage=(members.length&&!steam?text('Треки участников отряда. ','Squad member tracks. '):key?text('Выбранный период. ','Selected period. '):text('Выберите игрока или отряд. ','Choose a player or squad. '))+coverage+
        (data.truncated||data.storageError?text(' История неполная.',' History is incomplete.'):'');
      if(data.vehicleSampleSeconds)state.mapHistoryMessage+=text(' Транспорт: сохранённые позиции примерно раз в 5 минут; путь между ними неизвестен.',' Vehicles: saved positions about every 5 minutes; the path between them is unknown.');
      if(vehicles.length>128&&!vehicle&&!steam)state.mapHistoryMessage+=text(' Показаны первые 128 машин; остальные доступны по отдельности.',' Showing the first 128 vehicles; others can be selected individually.');
    } catch(error) {
      if(request!==historyRequest||server!==context())return;
      const retained=[...state.mapTrails.values()].some(t=>t.points?.length);
      if(!retained){state.mapHistoryPlayers=[];state.mapHistoryLocal=true;}
      state.mapHistoryMessage=retained?text('Архив временно недоступен. Сохранён последний полученный трек.','Archive temporarily unavailable. Keeping the last retrieved track.'):text('Архив недоступен. Показаны наблюдения этой вкладки за последние 30 минут.','Archive unavailable. Showing observations from this tab for up to 30 minutes.');
    } finally {
      if(request===historyRequest&&server===context()){historyBusy=false;renderMap();}
    }
  }
  async function queryVisits() {
    if(!queryPoint)return;
    const request=++visitRequest,server=context(),r=period(),p={...queryPoint};
    if(state.mapHistoryLocal){
      visitRows=visits(state.mapTrails,p,$('workspace-radius').value,r.from,r.until);
      visitMessage=text('По наблюдениям открытой вкладки за последние 30 минут.','Based on observations from this tab for up to 30 minutes.');
      renderVisits();return;
    }
    visitRows=[];visitMessage=text('Ищем по записанной истории…','Searching recorded history…');renderVisits();
    try {
      const params=new URLSearchParams({x:p.x,y:p.y,radius:$('workspace-radius').value,from:Math.floor(r.from/1000),until:Math.floor(r.until/1000)});
      const data=unwrapApiEnvelope(await api('/api/map/visits?'+params));
      if(request!==visitRequest||server!==context())return;
      if(!Array.isArray(data?.visits))throw Error('visits unavailable');
      visitRows=data.visits;
      visitMessage=data.truncated||data.storageError?text('История неполная.','History is incomplete.'):'';
    }catch(error){if(request!==visitRequest||server!==context())return;visitMessage=text('История недоступна. Повторите поиск после восстановления связи.','History unavailable. Try again after the connection is restored.');}
    renderVisits();
  }
  function trailPoints(entry) { const r=period();return rangePoints(entry.points,r.from,r.until); }
  function stopPlayback() {if(playTimer)clearInterval(playTimer);playTimer=null;}
  function tracksRendered() {
    checkScope();
    const slider=$('workspace-replay');if(!slider)return;
    const now=Date.now(),points=[...state.mapTrails.values()].filter(e=>!state.mapTrackPlayer||e.key===state.mapTrackPlayer).flatMap(e=>rangePoints(e.points,now-minutes*60000,now));
    const first=points.reduce((n,p)=>Math.min(n,p.at),now);
    const last=points.reduce((n,p)=>Math.max(n,p.at),first);
    slider.min=String(first);slider.max=String(Math.max(first+1,last));slider.value=String(replayAt??last);slider.disabled=points.length<2;
    $('workspace-play').disabled=points.length<2;
    $('workspace-play').textContent=playTimer?text('Пауза','Pause'):text('Воспроизвести','Play');
    $('workspace-replay-time').textContent=replayAt?text('Просмотр трека: ','Track time: ')+time(replayAt):text('Текущие данные','Current data');
    $('workspace-history-note').textContent=state.mapHistoryMessage||text('История за 24 часа. Выберите игрока.','24-hour history. Choose a player.');
    renderVisits();
  }
  function renderVisits() {
    const host=$('workspace-visits');if(!host)return;
    if(!queryPoint){host.innerHTML=empty('Нажмите «Выбрать точку на карте», затем укажите место.','Click Choose a map point, then select a location.');return;}
    const rows=visitRows;
    host.innerHTML=`<p class="workspace-source">${esc(mapSectorLabel(queryPoint))} · ${Math.round(queryPoint.x)}, ${Math.round(queryPoint.y)}</p>`+rows.map(row=>`<button class="workspace-visit" type="button" data-visit="${esc(row.key)}"><b>${esc(row.name)}</b><small>${esc(time(row.first))} — ${esc(time(row.last))}</small></button>`).join('')+(visitMessage?`<p role="status">${esc(visitMessage)}</p>`:rows.length?'':empty('В записанных точках совпадений нет. Короткие посещения между снимками могли не попасть в историю.','No matching samples. Short visits between samples may not have been recorded.'));
  }
  function selectionRendered() {
    const card=els.mapSelection;
    if (!card||card.hidden||card.querySelector('[data-workspace="visits"]'))return;
    const wrapper=document.createElement('div');wrapper.innerHTML=button('visits','Кто здесь был?','Who was here?');
    card.append(wrapper.firstElementChild);positionMapSelection();
  }
  function markerData(marker) {
    const d=marker.dataset;
    return {kind:d.kind,entityId:d.entityId,assetId:d.assetId,title:d.title,name:d.name,steamId:d.steam,runtimeKey:d.runtime,x:Number(d.x),y:Number(d.y),z:Number(d.z)};
  }
  function chooseMarker(marker) {
    const a=marker.querySelector('button').getBoundingClientRect();
    markerChoices=[...els.mapMarkers.querySelectorAll('[data-map-marker]')].filter(other=>{
      const b=other.querySelector('button').getBoundingClientRect();
      return Math.hypot((a.left+a.right-b.left-b.right)/2,(a.top+a.bottom-b.top-b.bottom)/2)<40;
    }).map(markerData);
    if(markerChoices.length<2)return false;
    state.mapSelection={...markerData(marker),kind:'cluster'};
    renderMarkerChooser();return true;
  }
  function renderMarkerChooser() {
    if(state.mapSelection?.kind!=='cluster'||!markerChoices.length)return false;
    els.mapSelection.hidden=false;
    els.mapSelection.innerHTML=`<button type="button" class="map-card-close" data-map-selection-action="close" aria-label="${text('Закрыть карточку','Close card')}">×</button><b>${text('Объекты рядом','Nearby objects')} · ${markerChoices.length}</b><small>${text('Выберите нужный объект','Choose an object')}</small><div class="workspace-marker-choices">${markerChoices.map((row,i)=>`<button type="button" class="btn map-choice ${row.kind}" data-workspace="marker-choice" data-row="${i}">${mapKindIcon(row.kind, row)}<span>${esc(row.title)}<small>${esc(mapKindLabel(row.kind))}</small></span></button>`).join('')}</div>`;
    positionMapSelection();return true;
  }
  function installMapTools() {
    const side=document.querySelector('#page-map .map-side');if(!side)return;
    side.querySelector('#mapLegend')?.remove();
    const legend=document.createElement('section');legend.id='mapLegend';legend.className='map-legend';
    legend.setAttribute('aria-label',text('Обозначения карты','Map legend'));
    const layers={player:'layerPlayers',vehicle:'layerVehicles',chest:'layerChests',flag:'layerFlags'};
    legend.innerHTML=Object.entries(layers).map(([kind,id])=>`<button type="button" class="${kind}" data-map-layer="${id}" aria-pressed="false">${mapKindIcon(kind)}<span>${esc(mapKindLabel(kind))}</span></button>`).join('');
    const sync=()=>legend.querySelectorAll('[data-map-layer]').forEach(button=>{
      const control=$(button.dataset.mapLayer);
      button.disabled=!control||control.disabled;
      button.setAttribute('aria-pressed',String(Boolean(control?.checked)));
      button.title=control?.disabled?text('Нет доступных данных этого слоя','No data available for this layer'):mapKindLabel(button.className);
    });
    legend.addEventListener('click',event=>{
      const button=event.target.closest('[data-map-layer]');if(!button||button.disabled)return;
      $(button.dataset.mapLayer).click();sync();
    });
    if(side._mapLayerSync)side.removeEventListener('change',side._mapLayerSync);
    side._mapLayerSync=sync;side.addEventListener('change',sync);
    side._mapLayerObserver?.disconnect();
    side._mapLayerObserver=new MutationObserver(sync);
    Object.values(layers).forEach(id=>{const control=$(id);if(control)side._mapLayerObserver.observe(control,{attributes:true,attributeFilter:['disabled','checked']});});
    sync();
    side.prepend(legend);
    side.querySelector('.workspace-track-tools')?.remove();
    const tools=document.createElement('section');tools.className='workspace-track-tools';
    tools.innerHTML=`<h3>${text('История перемещений','Movement history')}</h3><label>${text('Период','Period')}<select id="workspace-period"><option value="5">${text('5 минут','5 minutes')}</option><option value="15">${text('15 минут','15 minutes')}</option><option value="30" selected>${text('30 минут','30 minutes')}</option></select></label><input type="range" id="workspace-replay" aria-label="${text('Время просмотра трека','Track playback time')}" step="1000" min="0" max="1" value="1" disabled><output id="workspace-replay-time"></output><div class="button-row"><button class="btn" id="workspace-play" type="button" disabled>${text('Воспроизвести','Play')}</button>${button('live','Сейчас','Live')}</div><small id="workspace-history-note"></small><details><summary>${text('Кто был рядом','Who was nearby')}</summary><label>${text('Радиус, м','Radius, m')}<input id="workspace-radius" type="number" min="10" max="2000" value="100" step="10"></label><div id="workspace-visits"></div></details>`;
    side.insertBefore(tools,side.querySelector('.map-cursor-section'));
    $('workspace-period').innerHTML='<option value="30">'+text('30 минут','30 minutes')+'</option><option value="360">'+text('6 часов','6 hours')+'</option><option value="1440">'+text('Последние 24 часа','Last 24 hours')+'</option>';
    tools.querySelector('summary').textContent=text('Кто здесь был?','Who was here?');
    tools.querySelector('details').insertAdjacentHTML('beforeend',button('pick-visits','Выбрать точку на карте','Choose a map point'));
    $('workspace-visits').before(Object.assign(document.createElement('div'),{innerHTML:button('query-visits','Найти посещения','Find visits')}));
    if(els.mapClearTrail)els.mapClearTrail.textContent=text('Скрыть трек','Hide track');
    $('workspace-period').onchange=()=>{minutes=Number($('workspace-period').value);replayAt=null;stopPlayback();renderMap();refreshMapHistory(true);if(queryPoint)queryVisits();};
    $('workspace-replay').oninput=()=>{stopPlayback();replayAt=Number($('workspace-replay').value);renderMap();};
    $('workspace-radius').onchange=queryVisits;
    $('workspace-play').onclick=()=>{
      if(playTimer){stopPlayback();tracksRendered();return;}
      const slider=$('workspace-replay'),start=Number(slider.min),end=Number(slider.max);
      if(replayAt===null||replayAt>=end)replayAt=start;
      const step=Math.max(1000,(end-start)/60);
      playTimer=setInterval(()=>{if(state.page!=='map'||document.hidden){stopPlayback();tracksRendered();return;}replayAt=Math.min(end,replayAt+step);if(replayAt>=end)stopPlayback();renderMap();},250);
      renderMap();
    };
    $('workspace-period').value=String(minutes);
    renderVisits();
  }
  document.addEventListener('click',async event=>{
    const tabButton=event.target.closest('[data-workspace-tab]');
    if(tabButton){tab=tabButton.dataset.workspaceTab;renderProfile();$(`workspace-tab-${tab}`)?.focus();return;}
    const visit=event.target.closest('[data-visit]');
    if(visit){state.mapTrackPlayer=visit.dataset.visit;els.layerTrails.checked=true;refreshMapHistory(true);renderMap();return;}
    const action=event.target.closest('[data-workspace]');if(!action)return;
    const name=action.dataset.workspace;
    if(name==='refresh')await refreshProfile();
    else if(name==='map-player')showMapRow(findPlayerByIdentity(player.steamId,player.name,player.runtimeKey)||player);
    else if(name==='copy-id'){const copied=await window.ScumPlayerTools.copyText(player.steamId,action);toast(copied?text('Steam ID скопирован','Steam ID copied'):text('Не удалось скопировать. Выделите Steam ID в карточке.','Copy failed. Select the Steam ID in the card.'));}
    else if(name==='statistics'){try{await openPlayerStatistics(player);}catch(error){toast(error.message||String(error));}}
    else if(name==='map-property'){const row=propertyRows[Number(action.dataset.row)];if(row)showMapRow(row,({vehicles:'vehicle',chests:'chest',flags:'flag'})[row._kind]);}
    else if(name==='map-locked' && !action.disabled)showLockedVehicle(Number(action.dataset.row));
    else if(name==='fleet-filter'){
      const filter=action.dataset.filter;
      if(!garageFilters.some(([k])=>k===filter))return;
      currentRead().garageFilter=filter;renderProfile();
      $('workspace-panel').querySelector('[data-filter="'+filter+'"]')?.focus({preventScroll:true});
    }
    else if(name==='map-fleet'){
      checkScope();
      const read=currentRead(),kind=read.garageFilter||'vehicles';
      if(kind==='garage'||read.garageUntil<=Date.now()){renderProfile();return;}
      const row=read.garageData?.[kind]?.[Number(action.dataset.row)];
      if(row?.coordinates)showMapRow({...row,...row.coordinates,garageIcon:row.icon,readOnly:true,savedLocation:true},'vehicle');
    }
    else if(['map-history','history-more','comments-more','comment-save'].includes(name))await historyAction(name,Number(action.dataset.row),action);
    else if(name==='member'){const row=memberRows[Number(action.dataset.row)];if(row)openPlayerProfile({...row,steamId:row.steamId||row.memberSteamId});}
    else if(name==='marker-choice'){const row=markerChoices[Number(action.dataset.row)];if(row)setMapSelection(row);}
    else if(name==='squads')setPage('squads',false);
    else if(['inventory','character'].includes(name))openSelectedPlayerModal(name);
    else if(name==='visits'){queryPoint={...state.mapSelection};const details=$('workspace-visits').closest('details');details.open=true;queryVisits();details.scrollIntoView({block:'nearest'});}
    else if(name==='query-visits')queryVisits();
    else if(name==='pick-visits'){state.mapVisitPick=true;toast(text('Нажмите точку на карте для поиска.','Click a map point to search.'));}
    else if(name==='live'){stopPlayback();replayAt=null;renderMap();}
  });
  document.addEventListener('change',event=>{
    if(event.target.id==='workspace-property-kind'){propertyKind=event.target.value;renderProfile();}
    if(event.target.id==='workspace-event-kind'){eventKind=event.target.value;renderProfile();$('workspace-event-kind').value=eventKind;}
  });
  document.addEventListener('input',event=>{
    const entity=event.target.dataset?.historyComment;if(!entity)return;
    const read=currentRead();read.historyDrafts??={};
    const bytes=crypto.getRandomValues(new Uint8Array(16));
    read.historyDrafts[entity]={text:event.target.value,id:[...bytes].map(v=>v.toString(16).padStart(2,'0')).join('')};
  });
  document.addEventListener('keydown',event=>{
    const target=event.target.closest('[data-workspace-tab]');if(!target)return;
    const tabs=['overview','history','fleet','property','squad'];let n=tabs.indexOf(tab);
    if(event.key==='ArrowRight')n=(n+1)%tabs.length;else if(event.key==='ArrowLeft')n=(n+tabs.length-1)%tabs.length;else if(event.key==='Home')n=0;else if(event.key==='End')n=tabs.length-1;else return;
    event.preventDefault();tab=tabs[n];renderProfile();$(`workspace-tab-${tab}`).focus();
  });
  document.addEventListener('visibilitychange',()=>{if(document.hidden){stopPlayback();tracksRendered();}});
  function languageChanged(){stopPlayback();installMapTools();renderProfile();if(state.map)renderMap();}
  els.mapClearTrail?.addEventListener('click',()=>{replayAt=null;stopPlayback();renderMap();});
  window.MidwayWorkspace={...model,showMapRow,profileOpened,trailPoints,tracksRendered,selectionRendered,refreshProfile,languageChanged,chooseMarker,renderMarkerChooser,openMapProfile,restoreMapProfile,closeMapProfile,refreshMapHistory,
    visitPoint(point){state.mapVisitPick=false;queryPoint=point;$('workspace-visits').closest('details').open=true;queryVisits();}};
  setInterval(()=>refreshMapHistory(),15000);
  installMapTools();
})();
