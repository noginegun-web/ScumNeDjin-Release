/* Read-only statistics presentation. Cumulative counters are never labelled as a date range. */
let workspaceStatisticsTab='overview';
const workspaceStatisticsTabs={overview:'Сводка',combat:'Бой',survival:'Выживание',locks:'Взлом',defusal:'Разминирование',fishing:'Рыбалка',all:'Все показатели'};
function workspaceStatisticPresent(value) {return value!==undefined&&value!==null&&value!=='';}
function workspaceStatisticsGroup(title,keys,values) {
  const available=[...new Set(keys)].filter(key=>workspaceStatisticPresent(values[key])&&typeof values[key]!=='object');
  if(!available.length)return `<section class="workspace-stat-group"><h3>${escapeHtml(title)}</h3><p class="statistics-empty-line">Сервер не передал эти показатели.</p></section>`;
  return `<section class="workspace-stat-group"><h3>${escapeHtml(title)}</h3><div class="workspace-stat-rows">${available.map(key=>`<div class="workspace-stat-row" data-stat-search="${escapeAttr((operationsHumanField(key)+' '+key).toLocaleLowerCase('ru'))}"><span>${escapeHtml(operationsHumanField(key))}</span><strong>${operationsValueHtml(key,values[key])}</strong></div>`).join('')}</div></section>`;
}
function workspaceRenderStatistics(detail,root=els.operationsStatsDetail) {
  const player=detail?.player;
  if(!player||!root)return;
  const fishing=detail.fishingStats?.available&&detail.fishingStats.stats&&typeof detail.fishingStats.stats==='object'?detail.fishingStats.stats:{};
  const merged={...player,...fishing};
  const combat=['kills','prisoner_kills','puppets_killed','animals_killed','headshots','deaths','deaths_by_prisoners','shots_fired','shots_hit','firearm_kills','archery_kills','melee_kills','bare_handed_kills','players_knocked_out','puppets_knocked_out','sentry_kills','drone_kills','melee_weapon_hits','melee_weapon_swings'];
  const hunting=Object.keys(player).filter(key=>/_killed$/.test(key)&&!['puppets_killed','animals_killed'].includes(key));
  const activity=['minutes_survived','containers_looted','items_picked_up','items_put_into_containers','doors_claimed','fame_points','highest_positive_fame_points','lowest_negative_fame_points'];
  const health=['food_eaten','liquid_drank','alcohol_drank','mushrooms_eaten','total_calories_intake','wounds_patched','starvation','overdose','heart_attacks','teeth_lost','vomits','diarrheas','total_defecations','total_urinations'];
  const crafting=Object.keys(player).filter(key=>/_crafted$/.test(key)||['animals_skinned','foliage_cut'].includes(key));
  const fishKeys=Object.keys(merged).filter(key=>/_caught$|^fish_|^lines_broken$/.test(key)&&!/^times_/.test(key));
  const metadata=new Set(['profileId','steamId','name','lastLoginTime','last_login_time','user_profile_id','online','runtimeKey','runtimeReady','x','y','z','minutesSurvived','locksPicked']);
  const allKeys=Object.keys(merged).filter(key=>!metadata.has(key)).sort();
  const value=key=>workspaceStatisticPresent(player[key])?operationsValueHtml(key,player[key]):'—';
  const metric=(key,label)=>`<article><span>${escapeHtml(label)}</span><strong>${value(key)}</strong></article>`;
  const online=operationsPlayerIsOnline(player);
  const liveKnown=typeof state!=='undefined'&&state.playersLastRefreshedAt>0&&Date.now()-state.playersLastRefreshedAt<60000;
  if(root===els.operationsStatsDetail){
    els.operationsStatsDetailTitle.textContent=player.name||'Профиль игрока';
    els.operationsStatsDetailSource.textContent=`${liveKnown?(online?'В сети':'Офлайн'):'Статус подключения не обновлён'} · Последний вход: ${formatShortDateTime(player.lastLoginTime||player.last_login_time)}`;
  }
  const accuracy=workspaceStatisticPresent(player.shots_hit)&&Number(player.shots_fired)>0?operationsDerivedPercent(player.shots_hit,player.shots_fired):'нет данных';
  root.className='workspace-statistics-detail';
  root.innerHTML=`
    <div class="workspace-stat-identity"><span>${escapeHtml(player.steamId||'SteamID не передан')}</span><button type="button" class="btn" data-copy-steamid="${escapeAttr(String(player.steamId||''))}" ${/^\d{17}$/.test(String(player.steamId||''))?'':'disabled'}>Скопировать SteamID</button></div>
    <div class="workspace-stat-tabs" role="tablist" aria-label="Статистика игрока">${Object.entries(workspaceStatisticsTabs).map(([key,label])=>`<button type="button" role="tab" class="tab" id="stat-tab-${key}" aria-controls="stat-panel-${key}" aria-selected="${key===workspaceStatisticsTab}" tabindex="${key===workspaceStatisticsTab?0:-1}" data-stat-tab="${key}">${label}</button>`).join('')}</div>
    <section id="stat-panel-overview" role="tabpanel" aria-labelledby="stat-tab-overview" ${workspaceStatisticsTab==='overview'?'':'hidden'}>
      <p class="workspace-stat-period">За всё время · накопительные счётчики SCUM</p>
      <div class="workspace-stat-kpis">${metric('prisoner_kills','Убийства игроков')}${metric('headshots','Хедшоты')}${metric('deaths','Смерти')}${metric('minutes_survived','Время в игре')}</div>
      <div class="workspace-stat-summary"><h3>Что посмотреть</h3><button type="button" data-stat-open="combat"><span>Бой и точность</span><strong>${escapeHtml(accuracy)}</strong><small>Точность: попадания / выстрелы</small></button><button type="button" data-stat-open="locks"><span>История вскрытий</span><strong>Открыть →</strong><small>Успешные и неуспешные попытки на имуществе игроков</small></button><button type="button" data-stat-open="survival"><span>Активность игрока</span><strong>Открыть →</strong><small>Лут, изготовление и выживание</small></button></div>
      <p class="hint">«—» означает, что значение не получено. Счётчики за всё время и история журналов имеют разный охват.</p>
    </section>
    <section id="stat-panel-combat" role="tabpanel" aria-labelledby="stat-tab-combat" ${workspaceStatisticsTab==='combat'?'':'hidden'}><p class="workspace-stat-period">За всё время · все цели разделены ниже</p>${workspaceStatisticsGroup('Бой и стрельба',combat,player)}<div class="workspace-stat-callout">Точность стрельбы: <strong>${escapeHtml(accuracy)}</strong><small>Рассчитывается только при наличии попаданий и положительного числа выстрелов.</small></div>${workspaceStatisticsGroup('Охота по видам',hunting,player)}</section>
    <section id="stat-panel-survival" role="tabpanel" aria-labelledby="stat-tab-survival" ${workspaceStatisticsTab==='survival'?'':'hidden'}><p class="workspace-stat-period">За всё время · данные профиля SCUM</p>${workspaceStatisticsGroup('Активность и лут',activity,player)}${workspaceStatisticsGroup('Изготовление и добыча',crafting,player)}<details class="workspace-stat-extra"><summary>Здоровье и потребление</summary>${workspaceStatisticsGroup('Выживание',health,player)}</details></section>
    <section id="stat-panel-locks" role="tabpanel" aria-labelledby="stat-tab-locks" ${workspaceStatisticsTab==='locks'?'':'hidden'}><p class="workspace-stat-period">По доступным журналам · период зависит от сохранённой истории</p>${renderOperationsLockpick(detail.lockPicking||{})}</section>
    <section id="stat-panel-defusal" role="tabpanel" aria-labelledby="stat-tab-defusal" ${workspaceStatisticsTab==='defusal'?'':'hidden'}><p class="workspace-stat-period">По доступным журналам</p><p class="hint">Разминирование мини-игры замков, включая Killbox. Наземные мины сюда не входят.</p>${renderOperationsLockpick(detail.defusing||{},'defusal')}</section>
    <section id="stat-panel-fishing" role="tabpanel" aria-labelledby="stat-tab-fishing" ${workspaceStatisticsTab==='fishing'?'':'hidden'}><p class="workspace-stat-period">За всё время · доступные счётчики рыбалки</p>${workspaceStatisticsGroup('Рыбалка',fishKeys,merged)}</section>
    <section id="stat-panel-all" role="tabpanel" aria-labelledby="stat-tab-all" ${workspaceStatisticsTab==='all'?'':'hidden'}><label class="workspace-stat-search">Найти показатель<input type="search" data-stat-search-input placeholder="Название или ключ показателя…" /></label>${workspaceStatisticsGroup('Все полученные показатели',allKeys,merged)}<p data-stat-empty hidden>Показателей с таким названием нет.</p><p class="hint">Единицы неизвестных полей не преобразуются. Значения показаны в том виде, в котором их передал сервер.</p></section>`;
  // A profile dialog and the statistics page may coexist. Keep IDs unique.
  const prefix=root.dataset.statScope||'';
  if(prefix)root.querySelectorAll('[id],[aria-controls],[aria-labelledby]').forEach(node=>{
    for(const attr of ['id','aria-controls','aria-labelledby']){const value=node.getAttribute(attr);if(value?.startsWith('stat-'))node.setAttribute(attr,prefix+'-'+value);}
  });
  workspaceSelectStatisticsTab(root.dataset.currentStatTab||'overview',false,root);
  root.querySelectorAll('.statistics-lock-breakdown,.statistics-lock-events,.statistics-lock-quality').forEach(block=>{
    const details=document.createElement('details');details.className='workspace-stat-extra';
    const summary=document.createElement('summary');summary.textContent=block.querySelector('h4')?.textContent||(block.classList.contains('statistics-lock-events')?'Последние события':'Как рассчитаны показатели');
    block.before(details);details.append(summary,block);
  });
}
function workspaceSelectStatisticsTab(key,focus=false,root=document.getElementById('operationsStatsDetail')) {
  if(!Object.hasOwn(workspaceStatisticsTabs,key))return;
  workspaceStatisticsTab=key;
  if(!root)return;root.dataset.currentStatTab=key;
  root.querySelectorAll('[data-stat-tab]').forEach(button=>{const active=button.dataset.statTab===key;button.setAttribute('aria-selected',String(active));button.tabIndex=active?0:-1;if(active&&focus)button.focus();});
  root.querySelectorAll(':scope>[role=tabpanel]').forEach(panel=>panel.hidden=!panel.id.endsWith('stat-panel-'+key));
}
document.addEventListener('click',event=>{const button=event.target.closest?.('[data-stat-tab],[data-stat-open]');if(button)workspaceSelectStatisticsTab(button.dataset.statTab||button.dataset.statOpen,false,button.closest('.workspace-statistics-detail'));});
document.addEventListener('keydown',event=>{
  if(!event.target.matches?.('[data-stat-tab]'))return;
  const root=event.target.closest('.workspace-statistics-detail');
  const keys=Object.keys(workspaceStatisticsTabs),current=keys.indexOf(root?.dataset.currentStatTab||workspaceStatisticsTab);let next;
  if(event.key==='ArrowRight')next=(current+1)%keys.length;else if(event.key==='ArrowLeft')next=(current+keys.length-1)%keys.length;else if(event.key==='Home')next=0;else if(event.key==='End')next=keys.length-1;else return;
  event.preventDefault();workspaceSelectStatisticsTab(keys[next],true,root);
});
document.addEventListener('input',event=>{
  if(!event.target.matches?.('[data-stat-search-input]'))return;
  const query=event.target.value.trim().toLocaleLowerCase('ru'),panel=event.target.closest('[role=tabpanel]');let visible=0;
  panel.querySelectorAll('[data-stat-search]').forEach(row=>{row.hidden=!row.dataset.statSearch.includes(query);if(!row.hidden)visible++;});panel.querySelector('[data-stat-empty]').hidden=visible!==0;
});
