/* Customer directory and saved container inspection. Never changes SCUM.db. */
(() => {
  const style=document.createElement('style');
  style.textContent=`.customer-inventory-dialog{width:min(1200px,94vw);max-height:90vh;overflow:auto;background:var(--panel,#111b26);color:var(--text,#e2e8f0);border:1px solid var(--border,#456);border-radius:12px;padding:24px}.customer-inventory-dialog::backdrop{background:#000a}.customer-inventory-dialog .button-row{justify-content:space-between}.ci-layout{display:grid;grid-template-columns:minmax(0,1fr) 230px;gap:20px}.ci-toolbar{display:flex;gap:10px;align-items:center;flex-wrap:wrap;margin:12px 0}.ci-toolbar input{min-width:180px;flex:1}.ci-breadcrumbs{display:flex;gap:8px;flex-wrap:wrap}.ci-scroll{overflow:auto;padding:2px 2px 14px}.ci-grid{position:relative;background-color:var(--brand-input,#0a121b);background-image:linear-gradient(#ffffff0c 1px,transparent 1px),linear-gradient(90deg,#ffffff0c 1px,transparent 1px);background-size:var(--cell) var(--cell);border:1px solid var(--border,#526273)}.ci-item{position:absolute;display:flex;align-items:center;justify-content:center;padding:3px;border:1px solid var(--border,#506370);border-radius:4px;background:var(--panel-2,#21323c);color:var(--text,#f1f5f9);cursor:pointer;overflow:hidden}.ci-item:hover,.ci-item:focus-visible,.ci-card:hover{background:var(--panel-hover,#354b53);border-color:var(--accent,#e5ae68);outline:2px solid var(--accent,#e5ae68);z-index:2}.ci-item img{max-width:100%;max-height:100%;object-fit:contain;pointer-events:none}.ci-item .ci-short{font-size:9px;line-height:1.1;overflow:hidden}.ci-badge{position:absolute;right:2px;bottom:2px;background:var(--brand-input,#09131e);padding:1px 4px;font-size:10px;border-radius:3px}.ci-details{padding:16px;border:1px solid var(--border,#354856);border-radius:8px;align-self:start;background:var(--brand-input,#0d1720);overflow-wrap:anywhere}.ci-details img{width:100%;height:130px;object-fit:contain;margin-bottom:14px}.ci-details h3{margin:0 0 12px}.ci-details dl{display:grid;grid-template-columns:1fr 1fr;gap:8px;font-size:13px}.ci-details dd{margin:0;text-align:right}.ci-cards{display:grid;grid-template-columns:repeat(auto-fill,minmax(140px,1fr));gap:10px}.ci-card{display:flex;flex-direction:column;align-items:center;gap:8px;padding:10px;min-height:140px;border:1px solid var(--border,#405565);border-radius:8px;background:var(--panel-2,#192a36);color:inherit;cursor:pointer}.ci-card img{height:76px;max-width:100%;object-fit:contain}.ci-muted{color:var(--muted,#a5b5c4);font-size:13px;line-height:1.5}.ci-legend{margin:12px 0;color:var(--muted,#9bafbf);font-size:13px}.ci-details details{font-size:12px;margin-top:20px}.ci-empty{padding:30px;text-align:center;color:var(--muted,#a5b5c4)}@media(max-width:750px){.customer-inventory-dialog{padding:14px}.ci-layout{grid-template-columns:1fr}.ci-details{order:2}.ci-grid{--cell:14px}}`;
  style.textContent+='.ci-scroll{max-height:60vh}.ci-grid{flex:none}.ci-details{position:sticky;top:0}';
  style.textContent += `
    @layer midway-hidden {
    #page-players.page.active:has(.directory-controls):not(.profile-open) {
      grid-template-rows:auto auto auto minmax(0,1fr)!important;
    }
    #page-players #playersList.players[hidden], #page-players .directory-rows[hidden],
    #page-players.profile-open :is(.directory-controls,.directory-rows) {display:none!important}
    #page-players .directory-rows {
      grid-template-columns:minmax(0,1fr)!important;gap:8px;align-content:start;min-height:0;overflow:auto;
    }
    #page-players .directory-rows .player.player-row {
      grid-template-columns:minmax(0,1fr) auto minmax(13rem,0.65fr)!important;
    }
    #page-players .directory-rows .player.player-row .player-main {
      display:flex!important;align-items:center;gap:12px;flex-wrap:wrap;min-width:0;overflow-wrap:anywhere;
    }
    #page-players .directory-rows .player-main .pill {width:auto!important;flex:none}
    @media(max-width:980px) {
      #page-players .directory-rows .player.player-row {grid-template-columns:1fr!important}
      #page-players .directory-rows .player.player-row > * {grid-column:1!important;justify-self:start}
    }
    }
  `;
  document.head.append(style);
  let allPlayers = [], next = '', loading = false, loaded = false;
  const toolbar = document.querySelector('#page-players .players-toolbar');
  const controls = document.createElement('div');
  controls.className = 'button-row compact';
  controls.classList.add('directory-controls');
  controls.innerHTML = '<button class="btn primary" data-directory-scope="online">Онлайн</button><button class="btn" data-directory-scope="all">Архив игроков</button><button class="btn" data-directory-more hidden>Загрузить ещё</button><span data-directory-status role="status"></span>';
  if (toolbar) toolbar.before(controls);
  const savedList = document.createElement('div');
  savedList.className = 'players'; savedList.hidden = true;
  savedList.classList.add('directory-rows');
  if (els.playersList) els.playersList.after(savedList);
  let scope = 'online';
  const status = controls.querySelector('[data-directory-status]');
  const more = controls.querySelector('[data-directory-more]');
  const identity = row => String(row.steamId || '');
  status.hidden=true;
  let directoryOwner=moduleReadContext(), observedSnapshot='', observedRows=null;
  const discardedRosters=new WeakSet();
  const currentDirectory=()=>{
    if(moduleReadContextMatches(directoryOwner))return true;
    directoryOwner=moduleReadContext();
    if(Array.isArray(state.players))discardedRosters.add(state.players);
    observedRows=null;observedSnapshot='';
    allPlayers=[];next='';loaded=false;loading=false;
    savedList.replaceChildren();more.disabled=false;more.hidden=true;
    status.textContent='Сервер изменился. Обновите архив игроков.';
    return false;
  };
  function liveRoster(){
    const stamp=Number(state.playersLastRefreshedAt), age=Date.now()-stamp;
    if(!stamp || !Number.isFinite(age) || age<0 || age>RUNTIME_KEY_MAX_AGE_MS ||
       !['ue4ss-live','ue4ss'].includes(String(state.playersSource).toLowerCase()) ||
       state.playersWarning || !Array.isArray(state.players) || discardedRosters.has(state.players))return null;
    const roster=new Map();
    for(const player of state.players){
      if(!player)return null;
      const id=identity(player);
      if(!/^765611\d{11}$/.test(id) || !playerRuntimeKey(player) || roster.has(id) ||
         player.runtimeReady===false || player.runtimeConfirmed===false ||
         /log/i.test(String(player.source||'')))return null;
      roster.set(id,player);
    }
    return roster;
  }
  function refreshPresence(){
    if(!currentDirectory() || scope!=='all' || !loaded || document.hidden)return;
    const age=Date.now()-Number(state.playersLastRefreshedAt);
    const snapshot=[state.playersLastRefreshedAt,state.playersSource,state.playersWarning,
      age>=0 && age<=RUNTIME_KEY_MAX_AGE_MS,state.hiddenRuntimePlayers,state.runtimeOnlyPlayers].join('|');
    if(snapshot!==observedSnapshot || observedRows!==state.players){
      observedSnapshot=snapshot;observedRows=state.players;render();
    }
  }
  setInterval(refreshPresence,1000);
  document.addEventListener('visibilitychange',refreshPresence);
  function render() {
    const q = String(els.playerSearch.value || '').toLowerCase();
    if(!currentDirectory())return;
    const live=liveRoster();
    let rows=allPlayers.map(p=>{
      const active=live?.get(identity(p));
      const online=active?true:(!live||state.hiddenRuntimePlayers||state.runtimeOnlyPlayers?null:false);
      return {...p,...(active||{}),online};
    });
    rows = rows.filter(p => [p.name,p.steamId,p.profileId].join(' ').toLowerCase().includes(q));
    const sort = els.playersSort && els.playersSort.value;
    rows.sort((a,b) => sort==='money' ? Number(b.walletBalance||0)-Number(a.walletBalance||0) : sort==='fame' ? Number(b.famePoints||0)-Number(a.famePoints||0) : sort==='login' ? String(b.lastLoginUtc||'').localeCompare(String(a.lastLoginUtc||'')) : String(a.name||'').localeCompare(String(b.name||'')));
    savedList.innerHTML = rows.map(p => '<button class="player player-row" data-customer-profile="'+escapeAttr(p.steamId)+'"><span class="player-main"><b>'+escapeHtml(p.name||p.steamId)+'</b><span class="pill '+(p.online?'good':'')+'">'+(p.online===null?'статус неизвестен':p.online?'онлайн':'офлайн')+'</span></span><span>'+escapeHtml(p.steamId)+'</span><small>Последний выход: '+escapeHtml(p.lastLogoutUtc||'нет записи')+'</small></button>').join('') || '<div class="panel">По этому фильтру игроков нет.</div>';
    more.hidden = scope!=='all' || !next; more.disabled = loading;
  }
  async function load(reset=false) {
    currentDirectory();
    if(loading)return;
    const owner=directoryOwner;
    loading=true;more.disabled=true;status.textContent='Читаю архив игроков…';
    try {
      const data = await api('/api/players?scope=all&pageSize=500&afterProfileId='+encodeURIComponent(reset?'0':next||'0'));
      if(!moduleReadContextMatches(owner))return;
      if(!data || !Array.isArray(data.players))throw new Error('Сервер ещё не предоставляет архив игроков. Требуется обновление серверного модуля.');
      const merged = new Map((reset?[]:allPlayers).map(p=>[identity(p),p]));
      data.players.forEach(p=>merged.set(identity(p),p)); allPlayers=[...merged.values()];
      next=data.hasMore?String(data.nextAfterProfileId||''):''; loaded=true;
      const journal=data.source==='server-log';
      const count=Number.isSafeInteger(data.total)?allPlayers.length+' из '+data.total:allPlayers.length;
      const parts=[journal?'По журналам входов и выходов SCUM':'Архив игроков','Загружено '+count];
      if(next)parts.push('Есть ещё');
      if(data.partial||data.truncated)parts.push('Данные неполные');
      if(journal)parts.push('До 32 файлов и 2 МиБ за чтение');
      status.textContent=parts.join(' · ');
      render();
    }catch(error){if(moduleReadContextMatches(owner))status.textContent=error.message||String(error);}
    finally{if(moduleReadContextMatches(owner)){loading=false;more.disabled=false;}}
  }
  controls.addEventListener('click',event=>{
    const button=event.target.closest('[data-directory-scope]');
    if(button){
      scope=button.dataset.directoryScope;
      currentDirectory();status.hidden=scope!=='all';
      controls.querySelectorAll('[data-directory-scope]').forEach(b=>b.classList.toggle('primary',b.dataset.directoryScope===scope));
      els.playersList.hidden=scope==='all';savedList.hidden=scope!=='all';
      more.hidden=scope!=='all'||!next;
      if(scope==='all'){if(!loaded)load(true);else render();}
    }else if(event.target.closest('[data-directory-more]'))load();
  });
  els.playerSearch.addEventListener('input',render);
  if(els.playersSort)els.playersSort.addEventListener('change',render);
  els.refreshPlayers.addEventListener('click',()=>{if(scope==='all')load(true);});
  savedList.addEventListener('click',event=>{
    if(!currentDirectory())return;
    const button=event.target.closest('[data-customer-profile]');
    const row=button&&allPlayers.find(p=>p.steamId===button.dataset.customerProfile);
    if(!row)return;
    const active=liveRoster()?.get(identity(row));
    openPlayerProfile(active||row);
    if(!active && els.profLocation){
      const observed=row.lastObservedPosition;
      const coords=playerPrefillCoordinates(observed||row);
      els.profLocation.textContent=coords?(observed?'Последнее наблюдение ('+new Date(observed.observedEpoch*1000).toLocaleString()+'): ':'Последнее сохранение: ')+[coords.x,coords.y,coords.z].map(Math.round).join(', '):'Координаты не сохранены';
    }
  });
  const dialog=document.createElement('dialog');
  dialog.className='customer-inventory-dialog';
  dialog.setAttribute('aria-label','Инвентарь контейнера');
  dialog.innerHTML='<div class="button-row"><h2>Инвентарь контейнера</h2><button class="btn" data-container-close>Закрыть</button></div><p class="ci-muted">Последнее сохранение сервера. Нажмите на рюкзак или сундук, чтобы открыть его содержимое.</p><div data-container-result aria-live="polite"></div>';
  document.body.append(dialog);
  dialog.querySelector('[data-container-close]').onclick=()=>dialog.close();
  let request=0;
  let inventoryRows=[], gridMetadata={}, rootId='', navigation=[], selected='', search='';
  const itemKey=row=>cleanAssetId(row.itemId||row.itemClass||'').replace(/_ES(?:_C)?$/i,'');
  const itemLabel=row=>friendlyAssetName(itemKey(row),'item');
  const icon=row=>getItemIconUrl(metadata(row)?.icon)||getItemIconUrl(itemKey(row))||getCatalogIconUrl({itemId:itemKey(row)},'item');
  const metadata=row=>gridMetadata[itemKey(row).toLowerCase()];
  const directChildren=id=>inventoryRows.filter(r=>String(r.containerEntityId)===id);
  const isContainer=row=>Number(row.hasInventory)===1||directChildren(String(row.entityId)).length>0;
  function geometry(row){
    const n=Number(row.slot),m=metadata(row);
    if(!Number.isSafeInteger(n)||n<0||n>131071||!m)return null;
    const rotated=(n&1)===1;
    const g={x:(n>>>1)&255,y:(n>>>9)&255,w:rotated?m.height:m.width,h:rotated?m.width:m.height,rotated};
    return [g.x,g.y,g.w,g.h].every(Number.isInteger)&&g.w>0&&g.h>0&&g.w<=128&&g.h<=128?g:null;
  }
  function details(row){
    if(!row)return '<p class="ci-muted">Выберите предмет, чтобы увидеть состояние и подробности.</p>';
    const url=icon(row),health=Number(row.health),max=Number(row.maxHealth),g=geometry(row);
    return (url?'<img src="'+escapeAttr(url)+'" alt="'+escapeAttr(itemLabel(row))+'">':'')+'<h3>'+escapeHtml(itemLabel(row))+'</h3><dl>'+
      (row.health!=null&&Number.isFinite(health)?'<dt>'+(max>0?'Состояние':'Прочность')+'</dt><dd>'+(max>0?Math.round(100*health/max)+'%':health.toLocaleString('ru-RU',{maximumFractionDigits:1}))+'</dd>':'')+
      (row.weight!=null?'<dt>Вес</dt><dd>'+escapeHtml(Number(row.weight).toLocaleString('ru-RU'))+' г</dd>':'')+
      (g?'<dt>Размер</dt><dd>'+g.w+' × '+g.h+'</dd><dt>Поворот</dt><dd>'+(g.rotated?'90°':'0°')+'</dd>':'')+
      (isContainer(row)?'<dt>Внутри</dt><dd>'+directChildren(String(row.entityId)).length+'</dd>':'')+'</dl><details><summary>Технические данные</summary><p>'+escapeHtml(itemKey(row))+'<br>ID '+escapeHtml(row.entityId)+'</p></details>';
  }
  function renderInventory(){
    const current=navigation.at(-1),id=current?String(current.entityId):rootId,all=directChildren(id);
    const matches=row=>!search||itemLabel(row).toLocaleLowerCase().includes(search)||itemKey(row).toLowerCase().includes(search);
    const rows=all.filter(matches),dimensions=current&&metadata(current);
    let width=Number(dimensions?.columns)||0,height=Number(dimensions?.rows)||0;
    const placed=[],unknown=[];
    for(const row of all){const g=geometry(row);if(!g){unknown.push(row);continue;}placed.push({row,g});width=Math.max(width,g.x+g.w);height=Math.max(height,g.y+g.h);}
    const cell=Math.max(16,Math.min(28,Math.floor((dialog.clientWidth-(dialog.clientWidth>750?300:40))/Math.max(width,1))));
    const overlaps=placed.some((a,i)=>placed.slice(i+1).some(b=>a.g.x<b.g.x+b.g.w&&a.g.x+a.g.w>b.g.x&&a.g.y<b.g.y+b.g.h&&a.g.y+a.g.h>b.g.y));
    const valid=placed.length>0&&!overlaps&&width<=128&&height<=128;
    const tile=(row,grid=false,g=null)=>{
      const url=icon(row),label=itemLabel(row),count=directChildren(String(row.entityId)).length;
      const attrs=grid?'class="ci-item" style="left:'+g.x*cell+'px;top:'+g.y*cell+'px;width:'+g.w*cell+'px;height:'+g.h*cell+'px"':'class="ci-card"';
      const rotation=grid&&g.rotated?' style="transform:rotate(90deg);width:'+Math.max(1,g.h*cell-6)+'px;height:'+Math.max(1,g.w*cell-6)+'px;max-width:none;max-height:none;flex:none"':'';
      return '<button type="button" '+attrs+' data-ci-item="'+escapeAttr(row.entityId)+'" title="'+escapeAttr(label+(isContainer(row)?' · открыть, предметов: '+count:''))+'" aria-label="'+escapeAttr(label+(isContainer(row)?', открыть контейнер':''))+'">'+(url?'<img src="'+escapeAttr(url)+'" alt="" loading="lazy"'+rotation+'>':'<span class="ci-short">'+escapeHtml(label)+'</span>')+(!grid&&url?'<span>'+escapeHtml(label)+'</span>':'')+(isContainer(row)?'<span class="ci-badge">'+count+' ▸</span>':'')+'</button>';
    };
    let content='';
    if(!all.length)content='<div class="ci-empty">Контейнер пуст.</div>';
    else if(!rows.length)content='<div class="ci-empty">Предметы не найдены.</div>';
    else if(valid){
      content='<div class="ci-scroll"><div class="ci-grid" style="--cell:'+cell+'px;width:'+width*cell+'px;height:'+height*cell+'px">'+placed.filter(p=>matches(p.row)).map(p=>tile(p.row,true,p.g)).join('')+'</div></div><p class="ci-legend">Расположение из сохранения · '+all.length+' предметов'+(!dimensions?.columns?' · показана занятая область':'')+'</p>';
      if(unknown.some(matches))content+='<p class="ci-muted">Размеры этих предметов пока не определены:</p><div class="ci-cards">'+unknown.filter(matches).map(r=>tile(r)).join('')+'</div>';
    }else content='<p class="ci-muted">Расположение по ячейкам не подтверждено. Предметы показаны карточками в порядке сохранения.</p><div class="ci-cards">'+rows.map(r=>tile(r)).join('')+'</div>';
    const result=dialog.querySelector('[data-container-result]');
    result.innerHTML='<nav class="ci-breadcrumbs" aria-label="Путь контейнера"><button class="btn" data-ci-depth="-1">Содержимое</button>'+navigation.map((r,i)=>'<button class="btn" data-ci-depth="'+i+'">› '+escapeHtml(itemLabel(r))+'</button>').join('')+'</nav><div class="ci-toolbar"><b>'+escapeHtml(current?itemLabel(current):'Содержимое контейнера')+'</b><input data-ci-search aria-label="Поиск предмета" placeholder="Найти предмет…" value="'+escapeAttr(search)+'"><span class="ci-muted">'+rows.length+' из '+all.length+'</span></div><div class="ci-layout"><div>'+content+'</div><aside class="ci-details">'+details(inventoryRows.find(r=>String(r.entityId)===selected)||current)+'</aside></div>';
  }
  dialog.addEventListener('click',event=>{
    const depth=event.target.closest('[data-ci-depth]');
    if(depth){navigation=navigation.slice(0,Number(depth.dataset.ciDepth)+1);search='';selected='';renderInventory();return;}
    const item=event.target.closest('[data-ci-item]');if(!item)return;
    const row=inventoryRows.find(r=>String(r.entityId)===item.dataset.ciItem);if(!row)return;
    selected=String(row.entityId);
    if(isContainer(row)&&!navigation.some(r=>String(r.entityId)===selected)&&navigation.length<16){navigation.push(row);search='';renderInventory();}
    else dialog.querySelector('.ci-details').innerHTML=details(row);
  });
  dialog.addEventListener('input',event=>{
    if(!event.target.matches('[data-ci-search]'))return;
    const at=event.target.selectionStart;search=event.target.value.toLocaleLowerCase();renderInventory();
    const input=dialog.querySelector('[data-ci-search]');input.focus();input.setSelectionRange(at,at);
  });
  dialog.addEventListener('error',event=>{
    const img=event.target;if(img.tagName!=='IMG')return;
    const button=img.closest('[data-ci-item]');if(!button)return;
    img.remove();const label=document.createElement('span');label.className='ci-short';label.textContent=button.title;button.append(label);
  },true);
  document.addEventListener('click',async event=>{
    const button=event.target.closest('[data-container-inventory]');if(!button)return;
    event.preventDefault();
    const id=String(button.dataset.containerInventory||'');if(!/^[0-9]+$/.test(id))return;
    const serial=++request;const result=dialog.querySelector('[data-container-result]');
    dialog.querySelector('h2').textContent='Инвентарь';
    result.textContent='Загружаю…';if(!dialog.open)dialog.showModal();
    try{
      const rows=[];let offset=0,revision='',limited=false;
      const assets=Promise.all([loadItemIconAssets(),fetchCachedJsonAsset('/panel-assets/item-grid-metadata.json')]);
      do {
        const data=await api('/api/container-inventory?entityId='+encodeURIComponent(id)+'&offset='+offset+'&revision='+encodeURIComponent(revision));
        if(serial!==request||!dialog.open)return;
        if(!data||!Array.isArray(data.rows))throw new Error('Сервер не подтвердил снимок инвентаря.');
        if(revision&&data.revision!==revision)throw new Error('Сохранение изменилось во время чтения. Откройте контейнер заново.');
        revision=data.revision;rows.push(...data.rows);limited=limited||data.truncated;
        if(!data.hasMore)break;
        if(!Number.isInteger(data.nextOffset)||data.nextOffset<=offset||data.nextOffset>2500)throw new Error('Некорректная страница инвентаря.');
        offset=data.nextOffset;result.textContent='Прочитано предметов: '+rows.length+'…';
      } while(rows.length<=2500);
      const [,catalog]=await assets;
      if(serial!==request||!dialog.open)return;
      gridMetadata=Object.fromEntries(Object.entries(catalog?.items||{}).map(([k,v])=>[k.toLowerCase(),v]));
      inventoryRows=rows;rootId=String(rows.find(r=>Number(r.depth)===0)?.containerEntityId||id);navigation=[];selected='';search='';renderInventory();
      if(limited)result.insertAdjacentHTML('afterbegin','<p class="ci-muted">Инвентарь показан частично: достигнут лимит 2500 предметов / 16 уровней.</p>');
    }catch(error){if(serial===request)result.textContent=error.message||String(error);}
  });
})();
