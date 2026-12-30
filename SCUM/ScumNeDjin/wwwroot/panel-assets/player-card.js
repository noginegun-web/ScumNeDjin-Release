/* Shared compact player dialog. Reuses the guarded action forms and profile reader. */
(() => {
  'use strict';
  function start() {
    if(window.ScumPlayerCard || !window.MidwayWorkspace)return;
    const card=getPlayerActionCard(),modal=els.playerActionModal,workspace=document.getElementById('profileWorkspace');
    if(!card||!modal||!workspace)return;
    const labels={
      profile:['Профиль','Profile','Perfil','Profil','Profil','Perfil'],statistics:['Статистика','Statistics','Estatísticas','Statistik','Statistiques','Estadísticas'],
      online:['В сети','Online','Online','Online','En ligne','En línea'],offline:['Не в сети','Offline','Offline','Offline','Hors ligne','Desconectado'],unknown:['Статус уточняется','Checking status','Verificando status','Status wird geprüft','Vérification du statut','Consultando estado'],
      close:['Закрыть профиль','Close profile','Fechar perfil','Profil schließen','Fermer le profil','Cerrar perfil'],loading:['Загрузка статистики…','Loading statistics…','Carregando estatísticas…','Statistik wird geladen…','Chargement des statistiques…','Cargando estadísticas…'],
      retry:['Повторить','Retry','Tentar novamente','Erneut versuchen','Réessayer','Reintentar'],failed:['Статистику не удалось получить.','Could not load statistics.','Não foi possível carregar as estatísticas.','Statistik konnte nicht geladen werden.','Impossible de charger les statistiques.','No se pudieron cargar las estadísticas.'],
      missing:['Для статистики нужен Steam ID.','Statistics require a Steam ID.','É necessário um Steam ID.','Eine Steam-ID wird benötigt.','Un Steam ID est requis.','Se necesita un Steam ID.']
    };
    const lang=()=>window.ScumNedUI?.language?.()||state.language||'ru';
    const t=k=>labels[k][Math.max(0,['ru','en','pt-BR','de','fr','es'].indexOf(lang()))];
    const el=(tag,cls,text='')=>{const n=document.createElement(tag);n.className=cls;n.textContent=text;return n;};
    card.classList.add('compact-player-card');
    const head=card.querySelector('.modal-head'),title=els.playerActionTitle.parentElement;
    title.classList.add('player-card-heading');
    const portrait=el('span','player-card-avatar'),identity=el('div','player-card-badges'),status=el('span','player-card-status'),copy=el('button','player-card-id');
    copy.type='button';copy.title='Steam ID';copy.onclick=async()=>{const id=String(state.selectedPlayerTarget?.steamId||'');if(id){const ok=await window.ScumPlayerTools.copyText(id,copy);if(ok)toast(window.ScumNedUI.text('copied'));}};
    identity.append(status,copy);els.playerActionTitle.after(identity);head.prepend(portrait);
    const tabs=card.querySelector('[role=tablist]'),fields=els.playerActionFields||document.getElementById('playerActionFields');
    const profile=el('section','action-pane player-card-profile');profile.dataset.playerPane='profile';profile.hidden=true;profile.append(workspace);
    const statistics=el('section','action-pane player-card-statistics');statistics.dataset.playerPane='statistics';statistics.hidden=true;
    fields.prepend(profile,statistics);
    for(const key of ['statistics','profile']){
      const button=el('button','tab',t(key));button.type='button';button.dataset.playerTab=key;button.onclick=()=>setPlayerActionTab(key);tabs.prepend(button);
    }
    const originalTab=setPlayerActionTab,originalOpen=openPlayerActionModal,originalFocus=restorePlayerCardFocus;
    let pendingPlayer=null,lastKey='',statsRequest=0,statsScope='',statsCache=new Map();
    function updateIdentity() {
      const p=state.selectedPlayerTarget;if(!p)return;
      const sid=String(p.steamId||''),key=playerCardKey(p);
      if(portrait.dataset.steamAvatar!==sid){portrait.replaceChildren();portrait.textContent=String(p.name||'SC').slice(0,2).toUpperCase();portrait.dataset.identityInitial=portrait.textContent;portrait.dataset.steamAvatar=sid;}
      const online=profileOnlineState(p.steamId,p.name,p.runtimeKey);
      status.textContent=t(online===true?'online':online===false?'offline':'unknown');status.dataset.state=online===true?'online':online===false?'offline':'unknown';
      copy.textContent=sid?sid+' ⧉':p.target||'—';copy.disabled=!sid;
      els.playerActionClose.setAttribute('aria-label',t('close'));
      if(lastKey!==key){lastKey=key;statsRequest++;statistics.replaceChildren();card.querySelector('.modal-body').scrollTop=0;}
      window.ScumNedSteam?.decorate(card);if(sid)window.ScumNedSteam?.request([sid]);
    }
    async function loadStatistics(force=false){
      const p={...state.selectedPlayerTarget},id=String(p.steamId||'');const ctx=moduleReadContext(),request=++statsRequest;
      const scope=JSON.stringify(ctx);if(statsScope!==scope){statsScope=scope;statsCache.clear();}
      statistics.replaceChildren(el('p','muted-line',t(/^\d{17}$/.test(id)?'loading':'missing')));
      if(!/^\d{17}$/.test(id))return;
      try{
        let cached=statsCache.get(id),data=cached&&Date.now()-cached.at<60000&&!force?cached.data:null;
        if(!data){data=operationsPayload(await api('/api/operations/player?steamId='+encodeURIComponent(id)));if(String(data?.player?.steamId||'')!==id)throw Error('identity');}
        if(request!==statsRequest||String(state.selectedPlayerTarget?.steamId)!==id||!moduleReadContextMatches(ctx))return;
        statsCache.set(id,{data,at:Date.now()});while(statsCache.size>20)statsCache.delete(statsCache.keys().next().value);
        const root=el('div','workspace-statistics-detail');root.id='playerCardStatistics';root.dataset.statScope='card';statistics.replaceChildren(root);
        data.lockPicking ||= {};
        data.lockPicking.playerPropertyStats=window.ScumPlayerTools.peekLocks(data.player)||{status:'loading'};
        workspaceRenderStatistics(data,root);
        // The compact card does not use refreshOperationsPlayer(). Load its
        // history explicitly, sharing the same bounded request/cache.
        let summary;
        try { summary=await window.ScumPlayerTools.loadLocks(data.player,force); }
        catch (_) { summary={status:'unavailable'}; }
        if(request!==statsRequest||String(state.selectedPlayerTarget?.steamId)!==id||!moduleReadContextMatches(ctx)||!root.isConnected)return;
        data.lockPicking.playerPropertyStats=summary;
        workspaceRenderStatistics(data,root);
      }catch{
        if(request!==statsRequest||!moduleReadContextMatches(ctx))return;
        const retry=el('button','btn',t('retry'));retry.type='button';retry.onclick=()=>loadStatistics(true);statistics.replaceChildren(el('p','muted-line',t('failed')),retry);
      }
    }
    window.setPlayerActionTab=function(tab){
      if(pendingPlayer){
        const p=state.selectedPlayerTarget,selected=setSelectedPlayerTarget(p.steamId,p.name,p.runtimeKey,p.profileId,pendingPlayer);
        if(!findPlayerByIdentity(p.steamId,p.name,p.runtimeKey)&&!playerPrefillCoordinates(pendingPlayer))selected.positionSource='no-location';
      }
      updateIdentity();originalTab(tab);card.dataset.cardTab=tab;
      if(tab==='profile')window.MidwayWorkspace.profileOpened(state.selectedPlayerTarget);
      if(tab==='statistics')loadStatistics();
    };
    window.openPlayerActionModal=function(...args){
      // Fullscreen maps need their dialog inside the fullscreen surface.
      const surface=document.fullscreenElement||document.body;
      if(modal.parentElement!==surface)surface.append(modal);
      const result=originalOpen.apply(this,args);
      // The legacy modal inerts body children. In fullscreen its own ancestor
      // must remain interactive; inert only siblings along the path instead.
      if(document.fullscreenElement&&state.playerCardInertBackground){
        const entries=state.playerCardInertBackground;
        const protect=node=>{for(const child of node.children){if(child===modal||['SCRIPT','LINK','STYLE'].includes(child.tagName))continue;if(child.contains(modal)){const saved=entries.find(e=>e.node===child);if(saved)child.inert=saved.inert;protect(child);}else if(!entries.some(e=>e.node===child)){entries.push({node:child,inert:child.inert});child.inert=true;}}};
        protect(document.body);card.focus({preventScroll:true});
      }
      updateIdentity();queueMicrotask(updateIdentity);return result;
    };
    function open(player,options={}){
      if(!player)return;
      const name=pick(player,['name','Name','playerName','memberName'],'Игрок'),sid=pick(player,['steamId','SteamId','steam','memberSteamId'],'');
      const pid=pick(player,['userProfileId','serverUserProfileId','profileId','ProfileId'],'');
      pendingPlayer=player;
      try{openPlayerActionModal(sid,name,playerRuntimeKey(player),options.tab||'profile',pid);}finally{pendingPlayer=null;}
    }
    window.openPlayerProfile=open;
    window.openPlayerStatistics=async player=>open(player,{tab:'statistics'});
    window.MidwayWorkspace.openMapProfile=open;
    window.restorePlayerCardFocus=function(trigger,target){
      if(!trigger?.isConnected&&state.page==='servers'){
        const rows=[...document.querySelectorAll('#playerConnections .connection-row')];
        const row=rows.find(r=>r.querySelector('[data-steam-avatar]')?.dataset.steamAvatar===String(target?.steamId||''));
        const replacement=row?.querySelector('.connection-name')||document.querySelector('#playerConnections button');
        if(replacement){replacement.focus({preventScroll:true});return true;}
      }
      return originalFocus(trigger,target);
    };
    // Only an explicit "On map" / squad navigation leaves the current section.
    card.addEventListener('click',e=>{const action=e.target.closest('[data-workspace]')?.dataset.workspace;if(['map-player','map-property','map-locked','map-fleet','squads'].includes(action))closePlayerActionModal();},true);
    // Include Steam links and native disclosures in the existing modal focus trap.
    card.addEventListener('keydown',e=>{
      if(e.key!=='Tab'||isPlayerActionDocked())return;
      const nodes=[...card.querySelectorAll('a[href],button,input,select,textarea,summary,[tabindex]')].filter(n=>!n.matches(':disabled')&&n.tabIndex>=0&&n.getClientRects().length);
      const first=nodes[0]||card,last=nodes.at(-1)||card;
      if(e.shiftKey&&(document.activeElement===first||document.activeElement===card)){e.preventDefault();last.focus();}
      else if(!e.shiftKey&&(document.activeElement===last||document.activeElement===card)){e.preventDefault();first.focus();}
      e.stopImmediatePropagation();
    },true);
    const translate=()=>{for(const key of ['profile','statistics'])card.querySelector(`[data-player-tab="${key}"]`).textContent=t(key);if(!modal.classList.contains('hidden'))updateIdentity();};
    window.addEventListener('scumned:panel-ui-language',translate);
    // Reuse the existing runtime refresh; no extra polling/network loop.
    const runtimeRefresh=refreshSelectedPlayerRuntime;
    window.refreshSelectedPlayerRuntime=async function(...args){const result=await runtimeRefresh.apply(this,args);if(!modal.classList.contains('hidden'))updateIdentity();return result;};
    window.ScumPlayerCard={open,updateIdentity};
    translate();
  }
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',start,{once:true});else start();
})();
