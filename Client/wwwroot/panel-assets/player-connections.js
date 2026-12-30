/* Bounded live connection journal. Does not query player actors or run commands. */
(() => {
  'use strict';
  if(window.ScumNedConnections)return;
  const ui=window.ScumNedUI;if(!ui)return;const t=ui.text;
  const day=date=>`${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,'0')}-${String(date.getDate()).padStart(2,'0')}`;
  function bounds(){const end=new Date(),start=new Date(end);start.setDate(start.getDate()-14);return {min:day(start),max:day(end)};}
  function range(value){
    const {min,max}=bounds();
    if(!/^\d{4}-\d{2}-\d{2}$/.test(value)||value<min||value>max)throw new Error(t('retention'));
    const start=new Date(`${value}T00:00:00`),end=new Date(start);
    if(!Number.isFinite(start.getTime())||day(start)!==value)throw new Error(t('date'));
    end.setDate(end.getDate()+1);
    return {from:start.toISOString().replace('.000Z','Z'),until:end.toISOString().replace('.000Z','Z')};
  }
  let root,rows=[],response=null,pending=null,lastKey='',lastRead=0,owner=null,signature='',visibleLimit=100,requestLimit=500,followToday=true;
  const context=()=>({base:state.apiBase,key:state.apiKey,generation:state.apiConnectionGeneration});
  const current=c=>c&&c.base===state.apiBase&&c.key===state.apiKey&&c.generation===state.apiConnectionGeneration;
  const field=name=>root.querySelector(`[data-connections="${name}"]`);
  let filteredCount=0;
  const visible=()=>root&&!document.hidden&&document.getElementById('page-servers')?.classList.contains('active')&&typeof state!=='undefined'&&!!state.apiKey;
  const text=(tag,value,className='')=>{const el=document.createElement(tag);el.textContent=value;el.className=className;return el;};
  function render(){
    const list=field('rows'),query=field('search').value.trim().toLocaleLowerCase(),kind=field('type').value;
    const filtered=rows.filter(e=>(kind==='all'||e.type===kind)&&`${e.name} ${e.steamId}`.toLocaleLowerCase().includes(query));
    field('counts').textContent=response?`${t('player')}: ${response.players} · ${t('login')}: ${response.logins} · ${t('logout')}: ${response.logouts} · ${t('show')}: ${Math.min(visibleLimit,filtered.length)} ${t('of')} ${response.total??rows.length}`:'';
    filteredCount=filtered.length;
    field('more').hidden=visibleLimit>=filteredCount&&(!response?.truncated||requestLimit>=5000);
    const next=JSON.stringify([filtered.slice(0,visibleLimit),kind,query,visibleLimit,ui.language()]);
    if(signature===next)return;signature=next;
    const oldTop=list.scrollTop,oldHeight=list.scrollHeight,readingHistory=oldTop>20;
    const fragment=document.createDocumentFragment();
    for(const e of filtered.slice(0,visibleLimit)){
      const row=text('div','',`connection-row ${e.type}`);
      const time=text('time',new Date(e.at).toLocaleTimeString(ui.language(),{hour:'2-digit',minute:'2-digit',second:'2-digit'}));time.dateTime=e.at;time.title=new Date(e.at).toLocaleString(ui.language());
      const open=()=>{openPlayerProfile({steamId:e.steamId,name:e.name});};
      const portrait=text('button',String(e.name||'SC').slice(0,2),'connection-avatar');portrait.type='button';portrait.dataset.steamAvatar=e.steamId;portrait.setAttribute('aria-label',`${t('player')}: ${e.name}`);portrait.onclick=open;
      const who=text('div','','connection-player');
      const name=text('button',e.name,'connection-name');name.type='button';name.onclick=open;
      name.title=window.ScumNedSteam?.label?.('open')||t('player');
      const id=text('button',e.steamId,'connection-id');id.type='button';id.title=`${t('copy')} Steam ID`;id.onclick=()=>ui.copy(e.steamId).then(()=>toast(t('copied'))).catch(toast);
      who.append(name,id);
      const bans=text('small','','connection-steam');bans.dataset.steamMeta=e.steamId;bans.dataset.compact='true';
      bans.dataset.connectionAt=e.at;
      const network=text('div','','connection-network');network.dataset.playerNetwork=e.steamId;network.dataset.connectionAt=e.at;
      const details=text('div','','connection-details');details.append(bans,network);
      const profile=text('button','↗','connection-open');profile.type='button';profile.title=name.title;profile.setAttribute('aria-label',`${name.title}: ${e.name}`);profile.onclick=open;who.append(profile);
      row.onclick=event=>{if(!event.target.closest('button,a,input,select,details'))open();};
      const event=text('span',t(e.type),`connection-event ${e.type}`);
      row.append(time,portrait,who,details,event);fragment.append(row);
    }
    if(!filtered.length)fragment.append(text('p',t('empty'),'empty-state'));
    window.ScumNedSteam?.release?.(list);list.replaceChildren(fragment);
    if(readingHistory)list.scrollTop=oldTop+Math.max(0,list.scrollHeight-oldHeight);
    window.ScumNedSteam?.decorate(list);
  }
  function resetScope(){owner=context();pending=null;rows=[];response=null;lastKey='';lastRead=0;signature='';requestLimit=500;visibleLimit=100;render();}
  function updateBounds(){const {min,max}=bounds();field('date').min=min;field('date').max=max;if(followToday||field('date').value<min)field('date').value=max;}
  async function refresh(force=false){
    if(!root||typeof state==='undefined'||!state.panelUnlocked)return;
    if(!current(owner))resetScope();updateBounds();
    if(!visible())return;
    const date=field('date').value,key=`${state.apiBase}|${state.apiConnectionGeneration}|${date}|${requestLimit}`;
    if(pending?.key===key)return;
    if(!force&&key===lastKey&&((response&&date!==day(new Date()))||Date.now()-lastRead<15000))return;
    const expected=owner,request={key};pending=request;field('refresh').disabled=field('more').disabled=true;
    if(lastKey.split('|').slice(0,3).join('|')!==key.split('|').slice(0,3).join('|')){lastKey='';rows=[];response=null;signature='';render();}
    field('status').textContent=t('loading');
    try{
      const dates=range(date);
      const result=await api(`/api/player-connections?${new URLSearchParams({...dates,limit:String(requestLimit)})}`,{timeoutMs:20000});
      if(pending!==request||!current(expected)||field('date').value!==date)return;
      if(!result||!Array.isArray(result.events))throw new Error(t('unavailable'));
      rows=result.events.filter(e=>e&&/^765611\d{11}$/.test(String(e.steamId))&&['login','logout'].includes(e.type)&&Number.isFinite(Date.parse(e.at)));
      response=result;lastKey=key;lastRead=Date.now();render();
      field('status').textContent=`${result.partial||result.truncated?t('limited')+' · ':''}${new Date().toLocaleTimeString(ui.language())} · ${t('timeZone')}: ${Intl.DateTimeFormat().resolvedOptions().timeZone}`;
    }catch(error){if(pending===request&&current(expected)&&field('date').value===date){field('status').textContent=error.message;lastKey=key;lastRead=Date.now();}}
    finally{if(pending===request){pending=null;field('refresh').disabled=field('more').disabled=false;}}
  }
  function mount(){
    const page=document.querySelector('#page-servers .dashboard-frame')||document.getElementById('page-servers');if(!page)return;
    root=document.createElement('section');root.className='panel player-connections';root.id='playerConnections';
    root.innerHTML='<div class="panel-head"><h2 data-ui="connections"></h2><span class="connection-live" data-ui="live"></span><button type="button" class="btn" data-connections="refresh" data-ui="refresh"></button></div><p class="muted-line" data-ui="retention"></p><div class="connection-toolbar"><label><span data-ui="date"></span><input type="date" data-connections="date"></label><button type="button" class="btn" data-connections="today" data-ui="today"></button><label><span data-ui="events"></span><select data-connections="type"><option value="all" data-ui="all"></option><option value="login" data-ui="login"></option><option value="logout" data-ui="logout"></option></select></label><label class="connection-search"><span data-ui="player"></span><input type="search" data-connections="search"></label></div><p class="muted-line" data-connections="counts"></p><div class="connection-rows" data-connections="rows"></div><button type="button" class="btn" data-connections="more" data-ui="loadMore" hidden></button><p class="muted-line" data-connections="status" role="status" aria-live="polite"></p>';
    page.append(root);updateBounds();
    function localize(){root.querySelectorAll('[data-ui]').forEach(e=>e.textContent=t(e.dataset.ui));field('search').placeholder=t('searchPlayer');signature='';render();}
    localize();
    field('refresh').onclick=()=>refresh(true);
    field('today').onclick=()=>{followToday=true;updateBounds();visibleLimit=100;requestLimit=500;refresh(true);};
    field('date').onchange=()=>{followToday=field('date').value===day(new Date());visibleLimit=100;requestLimit=500;refresh(true);};
    field('type').onchange=()=>{visibleLimit=100;render();};field('search').oninput=()=>{visibleLimit=100;render();};
    field('more').onclick=()=>{
      const needPage=visibleLimit>=filteredCount&&response?.truncated&&requestLimit<5000;
      visibleLimit+=100;
      if(needPage){requestLimit=Math.min(5000,requestLimit+500);refresh(true);}else render();
    };
    document.addEventListener('visibilitychange',()=>refresh());
    window.addEventListener('scumned:panel-ui-language',localize);
    new MutationObserver(()=>refresh()).observe(document.getElementById('page-servers'),{attributes:true,attributeFilter:['class','hidden']});
    setInterval(()=>refresh(),5000);refresh();
  }
  window.ScumNedConnections={range,refresh};
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',mount,{once:true});else mount();
})();
