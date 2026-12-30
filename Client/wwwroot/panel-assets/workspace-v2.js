/* UI organisation only. No network calls and no configuration writes. */
function workspaceModuleCategory(key) {
  const groups = {
    rewards:['welcome-pack','daily-pack','battlepass','character-packs','vip-system','panel-quests'],
    travel:['fast-travel','home-system','set-home','home-teleport','sector-scan','vehicle-rental'],
    economy:['money-transfer'],
    world:['base-loot-collector','mine-protection','item-upgrade','point-item-spawn','zone-robot-schedule'],
    communication:['player-translation','private-messages','server-kill-feed','info-response','help-response','discord-log','discord-relay'],
    integrations:['wargm-shop','gamestores-shop'],
    events:['scheduled-events','bounty-hunt']
  };
  return Object.keys(groups).find(group => groups[group].includes(key)) || 'other';
}
(() => {
  'use strict';
  document.body.classList.add('workspace-v2');
  document.documentElement.classList.add('workspace-document');
  const topBar=document.querySelector('.top');
  if(topBar)new ResizeObserver(()=>{
    document.body.style.setProperty('--workspace-top-height',Math.ceil(topBar.getBoundingClientRect().height)+'px');
  }).observe(topBar);
  const get=id=>document.getElementById(id);
  const tools=document.querySelector('.module-list-tools');
  if(tools&&!get('moduleCategoryFilter')) {
    const label=document.createElement('label');label.className='workspace-category';label.textContent='Категория';
    const select=document.createElement('select');select.id='moduleCategoryFilter';
    for(const [value,text] of Object.entries({all:'Все возможности',rewards:'Награды и VIP',travel:'Перемещения',economy:'Экономика',world:'Игровой мир',communication:'Общение',integrations:'Магазины',events:'События',other:'Другие модули'})) {
      const option=document.createElement('option');option.value=value;option.textContent=text;select.append(option);
    }
    label.append(select);tools.querySelector('.module-search')?.after(label);
    select.addEventListener('change',()=>updateModuleListFilter());
  }
  const helpDock=document.createElement('div');helpDock.className='workspace-help-dock';
  document.querySelector('.top-actions')?.append(helpDock);
  const helps=new Map();
  const pagePositions=new Map();
  let activePage=document.querySelector('.page.active')?.id;
  let restoringPage=false;
  const rememberPosition=()=>{
    if(!restoringPage&&activePage===document.querySelector('.page.active')?.id)
      pagePositions.set(activePage,window.scrollY);
  };
  window.addEventListener('scroll',rememberPosition,{passive:true});
  document.addEventListener('click',rememberPosition,true);
  document.addEventListener('click',event=>{
    if(!event.target.closest?.('#moduleList [data-module], #moduleFields [role="tab"]'))return;
    const y=window.scrollY,page=activePage;
    queueMicrotask(()=>{
      if(activePage===page)window.scrollTo({top:y,behavior:'instant'});
    });
  },true);
  document.querySelectorAll('.page>.operator-section-help').forEach(help=>{
    const page=help.parentElement.id;helps.set(page,help);help.hidden=true;
    help.querySelector('summary').textContent='Помощь';helpDock.append(help);
  });
  function syncHelp() {
    const active=document.querySelector('.page.active')?.id;
    for(const [page,help] of helps){const current=page===active;help.hidden=!current;if(!current)help.open=false;}
    if(!active||active===activePage)return;
    activePage=active;
    restoringPage=true;
    window.scrollTo({top:pagePositions.get(active)||0,behavior:'instant'});
    restoringPage=false;
  }
  document.querySelectorAll('.page').forEach(page=>new MutationObserver(syncHelp).observe(page,{attributes:true,attributeFilter:['class']}));
  syncHelp();
  // Module selection and inner tabs must never scroll the document to its top.
  // Keep the module picker at the same row when its cards are re-rendered.
  const moduleList=get('moduleList');
  if(moduleList){
    let listPosition=moduleList.scrollTop;
    moduleList.addEventListener('scroll',()=>{listPosition=moduleList.scrollTop;},{passive:true});
    new MutationObserver(()=>{moduleList.scrollTop=listPosition;}).observe(moduleList,{childList:true});
  }
  const guide=document.querySelector('.operator-module-guide'),note=guide?.querySelector('.operator-help-note');
  if(note){const details=document.createElement('details');details.className='workspace-module-note';const summary=document.createElement('summary');summary.textContent='Особенности работы';details.append(summary,note);guide.append(details);}
  const moduleHead=document.querySelector('.module-editor>.panel-head'),actions=get('moduleActions');
  if(moduleHead&&actions)moduleHead.append(actions);
  if(moduleHead&&moduleList){
    const jump=document.createElement('button');jump.type='button';jump.className='btn workspace-open-module';
    jump.textContent='К настройкам выбранного модуля ↓';
    moduleList.after(jump);
    jump.addEventListener('click',()=>{
      moduleHead.tabIndex=-1;
      moduleHead.scrollIntoView({block:'start',behavior:'instant'});
      moduleHead.focus({preventScroll:true});
    });
  }
  const statsTools=document.querySelector('.statistics-toolbar'),statsHead=document.querySelector('.statistics-players-panel>.panel-head');
  if(statsTools&&statsHead)statsHead.after(statsTools);
  get('operationsStatsList')?.addEventListener('click',event=>{
    if(event.target.closest('[data-operations-profile]')&&window.matchMedia('(max-width:760px)').matches)
      requestAnimationFrame(()=>document.querySelector('.statistics-detail-panel')?.scrollIntoView({block:'start',behavior:'instant'}));
  });
  const brand=document.querySelector('.brand');
  if(brand) {
    const toggle=document.createElement('button');toggle.type='button';toggle.className='workspace-sidebar-toggle';toggle.textContent='«';toggle.setAttribute('aria-label','Свернуть боковое меню');toggle.setAttribute('aria-expanded','true');brand.append(toggle);
    document.querySelectorAll('.nav-item').forEach(button=>{button.setAttribute('title',button.textContent.trim());button.setAttribute('aria-label',button.textContent.trim());if(!button.querySelector('span')){const icon=document.createElement('span');icon.textContent='⚙';icon.setAttribute('aria-hidden','true');button.prepend(icon);}});
    toggle.addEventListener('click',()=>{const compact=document.body.classList.toggle('workspace-nav-compact');toggle.textContent=compact?'»':'«';toggle.setAttribute('aria-expanded',String(!compact));toggle.setAttribute('aria-label',compact?'Развернуть боковое меню':'Свернуть боковое меню');});
  }
})();
