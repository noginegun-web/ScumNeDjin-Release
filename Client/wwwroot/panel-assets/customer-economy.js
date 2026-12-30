/* EconomyOverride drafts: paged catalogue, preserved unrelated JSON and CAS. */
(() => {
  'use strict';
  const anchor=document.getElementById('page-economy');if(!anchor)return;
  const ui=window.ScumNedUI;if(!ui)return;const t=ui.text,esc=ui.escape;
  const definitions={
    'economy-reset-time-hours':['restock','Сброс экономики, часы','Economy reset, hours','Reinício da economia, horas','Wirtschaft zurücksetzen, Stunden','Réinitialisation de l’économie, heures','Reinicio de economía, horas'],
    'fully-restock-tradeable-hours':['restock','Полное пополнение, часы','Full restock, hours','Reposição completa, horas','Vollständig auffüllen, Stunden','Réapprovisionnement complet, heures','Reposición completa, horas'],
    'traders-unlimited-stock':['restock','Неограниченный запас','Unlimited stock','Estoque ilimitado','Unbegrenzter Bestand','Stock illimité','Existencias ilimitadas'],
    'traders-unlimited-funds':['funds','Неограниченные деньги','Unlimited funds','Dinheiro ilimitado','Unbegrenztes Guthaben','Fonds illimités','Fondos ilimitados'],
    'trader-funds-change-rate-per-hour-multiplier':['funds','Пополнение денег в час, множитель','Hourly funds change multiplier','Multiplicador de dinheiro por hora','Stündliche Guthabenänderung, Faktor','Variation horaire des fonds, multiplicateur','Cambio de fondos por hora, multiplicador'],
    'prices-subject-to-delta':['prices','Изменять цену по спросу','Demand-based prices','Preços conforme a demanda','Preise nach Nachfrage','Prix selon la demande','Precios según la demanda'],
    'prices-subject-to-player-count':['prices','Учитывать число игроков','Adjust to player count','Ajustar ao número de jogadores','Spielerzahl berücksichtigen','Tenir compte du nombre de joueurs','Ajustar al número de jugadores'],
    'prices-randomization-time-hours':['prices','Случайное изменение цен, часы','Price randomization, hours','Preços aleatórios, horas','Zufällige Preise, Stunden','Prix aléatoires, heures','Precios aleatorios, horas'],
    'gold-price-subject-to-global-multiplier':['prices','Глобальный множитель для золота','Global multiplier affects gold','Multiplicador global afeta o ouro','Globaler Faktor für Gold','Multiplicateur global pour l’or','Multiplicador global para el oro'],
    'gold-base-price':['prices','Базовая цена золота','Gold base price','Preço base do ouro','Goldbasispreis','Prix de base de l’or','Precio base del oro'],
    'gold-sale-price-modifier':['prices','Множитель продажи золота','Gold sale price multiplier','Multiplicador de venda de ouro','Goldverkauf, Faktor','Multiplicateur de vente de l’or','Multiplicador de venta de oro'],
    'gold-price-change-percentage-step':['prices','Шаг изменения золота, доля','Gold price percentage step','Variação percentual do ouro','Goldpreisänderung, Anteil','Variation proportionnelle de l’or','Paso porcentual del oro'],
    'gold-price-change-per-step':['prices','Шаг изменения цены золота','Gold price step','Passo do preço do ouro','Goldpreisänderung, Betrag','Pas du prix de l’or','Paso del precio del oro'],
    'tradeable-rotation-enabled':['rotation','Ротация ассортимента','Rotate available items','Rotação de itens','Sortimentsrotation','Rotation des articles','Rotación de artículos'],
    'global-only-after-player-sale-tradeable-availability-enabled':['rotation','Наличие только после продажи игроком','Available only after a player sale','Disponível apenas após venda de jogador','Nur nach Spielerverkauf verfügbar','Disponible après vente par un joueur','Disponible tras venta de un jugador'],
    'enable-fame-point-requirement':['rotation','Требование славы для покупки','Require fame to buy','Exigir fama para comprar','Ruhm zum Kaufen erforderlich','Renommée requise pour acheter','Exigir fama para comprar'],
    'tradeable-rotation-time-ingame-hours-min':['rotation','Интервал ротации: минимум, игровые часы','Rotation interval: minimum game hours','Intervalo mínimo, horas de jogo','Rotation: Mindestintervall, Spielstunden','Rotation : intervalle minimal, heures de jeu','Rotación: intervalo mínimo, horas del juego'],
    'tradeable-rotation-time-ingame-hours-max':['rotation','Интервал ротации: максимум, игровые часы','Rotation interval: maximum game hours','Intervalo máximo, horas de jogo','Rotation: Höchstintervall, Spielstunden','Rotation : intervalle maximal, heures de jeu','Rotación: intervalo máximo, horas del juego'],
    'tradeable-rotation-time-of-day-min':['rotation','Время ротации: не раньше, час суток','Earliest rotation time, hour of day','Horário inicial de rotação','Rotation frühestens, Tagesstunde','Heure de rotation au plus tôt','Hora más temprana de rotación'],
    'tradeable-rotation-time-of-day-max':['rotation','Время ротации: не позже, час суток','Latest rotation time, hour of day','Horário final de rotação','Rotation spätestens, Tagesstunde','Heure de rotation au plus tard','Hora más tardía de rotación'],
    'economy-logging':['extra','Журнал экономики','Economy logging','Registro de economia','Wirtschaftsprotokoll','Journal économique','Registro de economía'],
    'enable-economy':['funds','Экономика включена','Enable economy','Ativar economia','Wirtschaft aktivieren','Activer l’économie','Activar economía'],
    'tradeable-code':['extra','ID предмета','Item ID','ID do item','Gegenstands-ID','ID de l’objet','ID del objeto'],
    'base-purchase-price':['prices','Цена покупки игроком','Player purchase price','Preço de compra do jogador','Kaufpreis für Spieler','Prix d’achat du joueur','Precio de compra del jugador'],
    'base-sell-price':['prices','Цена продажи игроком','Player sale price','Preço de venda do jogador','Verkaufspreis für Spieler','Prix de vente du joueur','Precio de venta del jugador'],
    'delta-price':['prices','Изменение цены','Price delta','Variação do preço','Preisänderung','Variation du prix','Variación del precio'],
    'can-be-purchased':['rotation','Разрешить покупку','Allow purchase','Permitir compra','Kauf erlauben','Autoriser l’achat','Permitir compra'],
    'required-famepoints':['rotation','Требуемая слава','Required fame','Fama necessária','Benötigter Ruhm','Renommée requise','Fama necesaria'],
    'available-after-sale-only':['rotation','Только после продажи игроком','Only after player sale','Somente após venda do jogador','Nur nach Spielerverkauf','Après vente par un joueur','Solo tras venta de un jugador']
  };
  const locales=['ru','en','pt-BR','de','fr','es'],model=window.ScumNedEconomyModel;if(!model)return;
  const words={
    defaults:['Работают настройки игры по умолчанию','Game defaults are active','Padrões do jogo ativos','Spielstandards sind aktiv','Paramètres du jeu par défaut actifs','Valores predeterminados activos'],
    empty:['У торговца нет ручных изменений. Выберите товар в каталоге ниже, чтобы настроить его.','No overrides for this trader. Choose an item below to configure it.','Sem alterações. Escolha um item abaixo.','Keine Anpassungen. Unten einen Gegenstand auswählen.','Aucune modification. Choisissez un article ci-dessous.','Sin cambios. Elige un artículo abajo.'],
    catalog:['Каталог для настройки','Configuration catalogue','Catálogo de configuração','Konfigurationskatalog','Catalogue de configuration','Catálogo de configuración'],
    category:['Категория','Category','Categoria','Kategorie','Catégorie','Categoría'],
    catalogNote:['Каталог не показывает текущие запасы и стандартные цены. SCUM применяет настройки только к товарам, которыми торгует этот торговец. Для услуг и модов укажите точный tradeable-code.','This is not live stock or default prices. SCUM applies overrides only to items this trader supports. Use an exact tradeable-code for services and mods.','Não são estoques ou preços atuais. SCUM aplica alterações apenas a itens aceitos pelo comerciante. Use o tradeable-code exato para serviços e mods.','Keine aktuellen Bestände oder Standardpreise. SCUM berücksichtigt nur unterstützte Waren. Für Dienste und Mods den genauen tradeable-code verwenden.','Ni stocks ni prix actuels. SCUM applique les réglages aux articles pris en charge. Utilisez le tradeable-code exact pour services et mods.','No son existencias ni precios actuales. SCUM aplica cambios solo a artículos admitidos. Usa el tradeable-code exacto para servicios y mods.'],
    overrides:['Настроенные товары','Configured items','Itens configurados','Angepasste Gegenstände','Articles configurés','Artículos configurados'],
    add:['Настроить товар','Configure item','Configurar item','Gegenstand einstellen','Configurer l’article','Configurar artículo'],
    remove:['Убрать изменение','Remove override','Remover alteração','Anpassung entfernen','Retirer la modification','Quitar cambio'],
    search:['Название, категория или ID товара','Item name, category or ID','Nome, categoria ou ID','Name, Kategorie oder ID','Nom, catégorie ou ID','Nombre, categoría o ID'],
    code:['Точный tradeable-code','Exact tradeable-code','tradeable-code exato','Exakter tradeable-code','tradeable-code exact','tradeable-code exacto'],
    changed:['Изменённых разделов','Changed sections','Seções alteradas','Geänderte Bereiche','Sections modifiées','Secciones modificadas'],
    bulk:['Изменить цены у настроенных товаров','Adjust configured prices','Alterar preços configurados','Angepasste Preise ändern','Modifier les prix configurés','Modificar precios configurados'],
    factor:['Множитель цен','Price multiplier','Multiplicador de preços','Preisfaktor','Multiplicateur de prix','Multiplicador de precios'],
    bulkNote:['Только этот торговец. Значения −1 и цены в золоте не изменятся.','This trader only. Values −1 and gold prices remain unchanged.','Somente este comerciante. Valores −1 e ouro não mudam.','Nur dieser Händler. Werte −1 und Goldpreise bleiben erhalten.','Ce marchand uniquement. Valeurs −1 et prix en or conservés.','Solo este comerciante. Valores −1 y precios en oro se conservan.'],
    import:['Импорт JSON','Import JSON','Importar JSON','JSON importieren','Importer JSON','Importar JSON'],
    export:['Скачать JSON','Download JSON','Baixar JSON','JSON herunterladen','Télécharger JSON','Descargar JSON'],
    invalid:['Проверьте значение. Число ≥ 0, −1 для значения игры; цены могут содержать g.','Check the value: number ≥ 0, −1 for default; prices may end in g.','Verifique: número ≥ 0, −1 para padrão; preços podem terminar em g.','Wert prüfen: Zahl ≥ 0, −1 für Standard; Preise mit g möglich.','Vérifiez : nombre ≥ 0, −1 pour défaut ; prix avec g possibles.','Comprueba: número ≥ 0, −1 para predeterminado; precios con g posibles.'],
    notFound:['Совпадений нет. Можно указать точный ID вручную.','No matches. Enter an exact ID manually.','Nenhum resultado. Insira o ID exato.','Keine Treffer. Exakte ID eingeben.','Aucun résultat. Saisissez un ID exact.','Sin resultados. Introduce un ID exacto.'],
    importPreview:['Применить импорт к черновику? Серверный файл изменится только после сохранения.','Apply import to draft? The server file changes only after saving.','Aplicar ao rascunho? O servidor só muda ao salvar.','Import übernehmen? Serverdatei ändert sich erst beim Speichern.','Appliquer au brouillon ? Le serveur ne change qu’après enregistrement.','¿Aplicar al borrador? El servidor cambia solo al guardar.'],
    conflict:['Сохранение не подтверждено. Скачайте черновик и перечитайте настройки перед повторной попыткой.','Save not confirmed. Download your draft and reload before retrying.','Gravação não confirmada. Baixe o rascunho e recarregue.','Speichern nicht bestätigt. Entwurf herunterladen und neu laden.','Enregistrement non confirmé. Téléchargez le brouillon puis rechargez.','Guardado no confirmado. Descarga el borrador y recarga.'],
    failed:['Не удалось загрузить. Нажмите «Перечитать», чтобы повторить.','Could not load. Use Reload to retry.','Não foi possível carregar. Recarregue.','Laden fehlgeschlagen. Erneut laden.','Chargement impossible. Rechargez.','No se pudo cargar. Vuelve a cargar.'],
    catalogFailed:['Каталог недоступен. Можно добавить точный ID вручную.','Catalogue unavailable. Enter an exact ID manually.','Catálogo indisponível. Use o ID exato.','Katalog nicht verfügbar. Genaue ID eingeben.','Catalogue indisponible. Saisissez un ID exact.','Catálogo no disponible. Introduce el ID exacto.']
  };
  const w=key=>words[key][Math.max(0,locales.indexOf(ui.language()))];
  const label=key=>definitions[key]?.[1+Math.max(0,locales.indexOf(ui.language()))]||key.replace(/[-_]/g,' ');
  const toggles=new Set(['traders-unlimited-stock','traders-unlimited-funds','prices-subject-to-delta','prices-subject-to-player-count','gold-price-subject-to-global-multiplier','tradeable-rotation-enabled','global-only-after-player-sale-tradeable-availability-enabled','enable-fame-point-requirement','economy-logging','enable-economy','available-after-sale-only']);
  const page=document.createElement('section');page.id='page-trader-economy';page.className='page';page.hidden=true;anchor.after(page);
  const navigation=document.createElement('button');navigation.className='nav-item';navigation.dataset.page='trader-economy';
  navigation.innerHTML='<svg class="economy-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><ellipse cx="9" cy="6" rx="6" ry="3"/><path d="M3 6v5c0 4 12 4 12 0V6M3 11v5c0 3 6 4 10 2"/><ellipse cx="18" cy="14" rx="3" ry="2"/><path d="M15 14v5c0 3 6 3 6 0v-5"/></svg><b class="economy-label"></b>';
  document.querySelector('#primaryNav [data-page="settings"]')?.before(navigation);
  const panel=document.createElement('section');panel.className='panel customer-economy';page.append(panel);
  panel.innerHTML='<h2 data-ui="economy"></h2><p data-ui="economyNotice"></p><div class="economy-toolbar"><button type="button" class="btn" data-econ-load data-ui="reload"></button><select data-econ-trader></select><input type="search" data-econ-search></div><div class="economy-savebar"><span data-econ-dirty></span><button type="button" class="btn" data-econ-discard data-ui="discard" disabled></button><button type="button" class="btn primary" data-econ-save data-ui="save" disabled></button></div><p data-econ-status role="status" aria-live="polite"></p><div data-econ-table></div><div class="economy-nav"><span data-econ-page></span><button type="button" class="btn" data-econ-prev data-ui="back"></button><button type="button" class="btn" data-econ-next data-ui="next"></button></div><details class="economy-tools"><summary data-econ-extra></summary><div class="economy-toolbar"><button type="button" class="btn" data-econ-import></button><button type="button" class="btn" data-econ-export></button><input type="file" data-econ-file accept=".json,application/json" hidden></div></details>';
  const el=name=>panel.querySelector('[data-econ-'+name+']');
  const scope=()=>[state.apiBase,state.apiKey,state.apiConnectionGeneration],sameScope=other=>other&&scope().every((v,i)=>v===other[i]);
  let draft=null,revision='',owner=null,busy=false,blocked=false,offset=0,catalog=[],catalogOwner=null,catalogState='',catalogQuery='',catalogCategory='',catalogOffset=0,expanded=null;
  const trader=()=>el('trader').value||'@global',size=30;
  function controls(){
    const editable=draft&&!busy&&!blocked&&sameScope(owner);
    panel.querySelectorAll('[data-econ-field],[data-econ-add],[data-econ-remove],[data-econ-bulk]').forEach(e=>e.disabled=!editable);
    el('save').disabled=!editable||!draft.changed.size||!!panel.querySelector(':invalid');
    el('discard').disabled=busy||!draft?.changed.size;el('load').disabled=busy;el('trader').disabled=busy;
    el('import').disabled=!editable;el('export').disabled=!draft||!sameScope(owner);el('dirty').textContent=w('changed')+': '+(draft?.changed.size||0);
  }
  function input(row,field,index){
    const value=row[field];if(value!==null&&typeof value==='object')return '<pre>'+esc(JSON.stringify(value))+'</pre>';
    const attrs='data-econ-field="'+esc(field)+'" data-econ-index="'+index+'" data-econ-scope="'+esc(trader())+'" aria-label="'+esc(label(field))+'"';
    let html,choices=typeof value==='boolean'?['false','true']:['0','1'];
    if(field==='can-be-purchased')choices=['default','true','false'];
    if((toggles.has(field)&&choices.includes(String(value)))||typeof value==='boolean'||field==='can-be-purchased'){
      html='<select '+attrs+'>'+choices.map(v=>'<option value="'+v+'" '+(String(value)===v?'selected':'')+'>'+esc(t(v==='default'?'default':v==='true'||v==='1'?'yes':'no'))+'</option>').join('')+'</select>';
    }else html='<input '+attrs+' value="'+esc(value??'')+'" '+(field==='tradeable-code'?'readonly':'')+'>';
    return '<label class="economy-field"><span>'+esc(label(field))+'</span>'+html+'<small>'+esc(field)+'</small></label>';
  }
  const price=value=>value==null||Number(value)===-1?t('default'):String(value);
  function render(){
    el('table').replaceChildren();if(!draft){controls();return;}
    const tr=trader(),query=el('search').value.trim().toLocaleLowerCase(),rows=draft.economy.traders[tr];
    if(tr==='@global'){
      const groups=new Map();for(const field of Object.keys(draft.economy)){if(field==='traders'||query&&!(field+' '+label(field)).toLocaleLowerCase().includes(query))continue;const group=definitions[field]?.[0]||'extra';if(!groups.has(group))groups.set(group,[]);groups.get(group).push(field);}
      el('table').innerHTML='<div class="economy-groups">'+[...groups].map(([g,fields])=>'<section class="economy-group"><h3>'+esc(t(g))+'</h3>'+fields.map(f=>input(draft.economy,f,0)).join('')+'</section>').join('')+'</div>';
      el('page').textContent='';el('prev').disabled=el('next').disabled=true;
    }else{
      const filtered=rows.map((row,index)=>({row,index})).filter(({row})=>JSON.stringify(row).toLocaleLowerCase().includes(query));
      offset=Math.max(0,Math.min(offset,Math.floor(Math.max(0,filtered.length-1)/size)*size));
      el('table').innerHTML=(rows.length?'<h3>'+esc(w('overrides'))+' · '+rows.length+'</h3>':'<div class="economy-default-state"><h3>'+esc(w('defaults'))+'</h3><p>'+esc(w('empty'))+'</p></div>')+
        '<div class="economy-products">'+filtered.slice(offset,offset+size).map(({row,index})=>'<details class="economy-product" data-item-index="'+index+'" '+(expanded===index?'open':'')+'><summary><strong>'+esc(row['tradeable-code'])+'</strong><span>'+esc(t('buy'))+': '+esc(price(row['base-purchase-price']))+'</span><span>'+esc(t('sell'))+': '+esc(price(row['base-sell-price']))+'</span></summary><div class="economy-product-fields">'+Object.keys(row).map(f=>input(row,f,index)).join('')+'</div><button type="button" class="btn" data-econ-remove="'+index+'">'+esc(w('remove'))+'</button></details>').join('')+'</div>'+
        (rows.length?'<details class="economy-tools"><summary>'+esc(w('bulk'))+'</summary><p>'+esc(w('bulkNote'))+'</p><div class="economy-toolbar"><label>'+esc(w('factor'))+'<input data-econ-factor type="number" min="0.01" max="100" step="0.01" value="1.1"></label><button class="btn" type="button" data-econ-bulk>'+esc(w('bulk'))+'</button></div></details>':'')+
        '<section class="economy-catalog"><h3>'+esc(w('catalog'))+'</h3><p>'+esc(w('catalogNote'))+'</p><div class="economy-toolbar"><input type="search" data-econ-catalog-search aria-label="'+esc(w('search'))+'" placeholder="'+esc(w('search'))+'" value="'+esc(catalogQuery)+'"><input data-econ-code aria-label="'+esc(w('code'))+'" placeholder="'+esc(w('code'))+'"><button type="button" class="btn" data-econ-add>'+esc(w('add'))+'</button></div><p data-econ-catalog-status></p><div data-econ-catalog-rows></div><div class="economy-nav"><span data-econ-catalog-count></span><button type="button" class="btn" data-econ-catalog-prev>'+esc(t('back'))+'</button><button type="button" class="btn" data-econ-catalog-next>'+esc(t('next'))+'</button></div></section>';
      el('page').textContent=(filtered.length?offset+1:0)+'–'+Math.min(offset+size,filtered.length)+' '+t('of')+' '+filtered.length;
      el('prev').disabled=offset===0;el('next').disabled=offset+size>=filtered.length;
      const category=document.createElement('select');category.dataset.econCategory='';category.setAttribute('aria-label',w('category'));el('catalog-search').before(category);
      renderCatalog();loadCatalog();
    }controls();
  }
  function renderCatalog(){
    if(!el('catalog-rows'))return;
    el('category').innerHTML='<option value="">'+esc(w('category'))+': '+esc(t('all'))+'</option>'+[...new Set(catalog.map(x=>x.category))].sort().map(c=>'<option value="'+esc(c)+'">'+esc(c)+'</option>').join('');el('category').value=catalogCategory;
    const query=catalogQuery.trim().toLocaleLowerCase(),found=catalog.filter(x=>(!catalogCategory||x.category===catalogCategory)&&(!query||x.search.includes(query)));
    catalogOffset=Math.max(0,Math.min(catalogOffset,Math.floor(Math.max(0,found.length-1)/size)*size));
    el('catalog-status').textContent=catalogState==='loading'?t('loading'):catalogState==='error'?w('catalogFailed'):!found.length?w('notFound'):'';
    el('catalog-rows').innerHTML=found.slice(catalogOffset,catalogOffset+size).map(x=>'<div class="economy-catalog-row"><div><strong>'+esc(x.name)+'</strong><small>'+esc(x.code)+' · '+esc(x.category)+'</small></div><button class="btn" type="button" data-econ-add="'+esc(x.code)+'">'+esc(w('add'))+'</button></div>').join('');
    el('catalog-count').textContent=(found.length?catalogOffset+1:0)+'–'+Math.min(catalogOffset+size,found.length)+' '+t('of')+' '+found.length;
    el('catalog-prev').disabled=!catalogOffset;el('catalog-next').disabled=catalogOffset+size>=found.length;controls();
  }
  async function loadCatalog(){
    if(sameScope(catalogOwner)||catalogState==='loading')return;
    const expected=scope();catalogState='loading';renderCatalog();
    try{
      const data=await api('/api/catalog/items',{timeoutMs:20000});if(!sameScope(expected))return;
      if(!Array.isArray(data?.items))throw Error('catalog');
      const unique=new Map();for(const item of data.items){
        const path=String(item.classPath||item.runtimeId||''),code=(path.includes('.')?path.split('.').pop():item.itemId||'').replace(/_C$/,'');
        if(!model.validate('tradeable-code',code))continue;const name=item.displayName||item.itemId||code,category=item.category||'';
        unique.set(code,{code,name,category,search:(name+' '+category+' '+code+' '+(item.itemId||'')).toLocaleLowerCase()});
      }
      catalog=[...unique.values()];catalogOwner=expected;catalogState='ready';
    }catch(_){catalogState='error';catalogOwner=expected;}
    finally{if(sameScope(expected))renderCatalog();else catalogState='';}
  }
  async function load(){
    if(busy)return;if(draft?.changed.size&&!confirm(t('confirmDiscard')))return;
    const expected=scope(),selected=trader();busy=true;controls();el('status').textContent=t('loading');
    try{
      const data=await api('/api/server-config?name=EconomyOverride.json',{timeoutMs:20000});if(!sameScope(expected))return;
      if(typeof data?.content!=='string'||!/^[a-f0-9]{64}$/i.test(data.contentSha256||''))throw Error(w('failed'));
      draft=new model.Draft(data.content);revision=data.contentSha256;owner=expected;blocked=false;offset=0;expanded=null;
      el('trader').innerHTML='<option value="@global">'+esc(t('globals'))+'</option>'+Object.keys(draft.economy.traders).map(name=>'<option value="'+esc(name)+'">'+esc(name.replace(/^([A-Z])_(\d)_/,'$1$2 · ').replace(/_/g,' '))+'</option>').join('');
      el('trader').value=selected==='@global'||Object.hasOwn(draft.economy.traders,selected)?selected:'@global';el('status').textContent='';render();
    }catch(error){if(sameScope(expected))el('status').textContent=w('failed')+' '+error.message;}
    finally{busy=false;controls();}
  }
  function edit(event){
    const target=event.target.closest('[data-econ-field]');if(!target||!draft||!sameScope(owner)||busy||blocked)return;
    const index=Number(target.dataset.econIndex),field=target.dataset.econField;if(field==='tradeable-code')return;
    const tr=target.dataset.econScope,row=tr==='@global'?draft.economy:draft.economy.traders[tr]?.[index];if(!row)return;
    const original=row[field];let value=target.value.trim();
    try{
      if(typeof original==='number'){if(!value||!Number.isFinite(Number(value)))throw Error();value=Number(value);}
      else if(typeof original==='boolean'){if(!['true','false'].includes(value))throw Error();value=value==='true';}
      else if(trader()==='@global'&&/^-?\d+(\.\d+)?$/.test(String(original))&&(!value||!Number.isFinite(Number(value))))throw Error();
      draft.set(tr,index,field,value);target.setCustomValidity('');target.closest('label').classList.add('is-dirty');
    }catch(_){target.setCustomValidity(w('invalid'));}controls();
  }
  panel.addEventListener('input',event=>{
    edit(event);if(event.target===el('search')){offset=0;render();}
    if(event.target.matches('[data-econ-catalog-search]')){catalogQuery=event.target.value;catalogOffset=0;renderCatalog();}
  });
  panel.addEventListener('change',event=>{edit(event);if(event.target.matches('[data-econ-category]')){catalogCategory=event.target.value;catalogOffset=0;renderCatalog();}});
  panel.addEventListener('click',event=>{
    const button=event.target.closest('button');if(!button||!draft||!sameScope(owner)||busy||blocked)return;
    if(button.hasAttribute('data-econ-add')){
      const code=button.dataset.econAdd||el('code').value.trim();
      try{expanded=draft.add(trader(),code);offset=Math.floor(expanded/size)*size;el('search').value='';render();panel.querySelector('[data-item-index="'+expanded+'"]')?.scrollIntoView({block:'nearest'});el('status').textContent='';}
      catch(_){el('status').textContent=w('code')+': A–Z, 0–9, _, -, .';}
    }
    if(button.hasAttribute('data-econ-remove')){draft.remove(trader(),Number(button.dataset.econRemove));expanded=null;render();}
    if(button.hasAttribute('data-econ-bulk')){
      const factor=Number(el('factor').value);
      if(!Number.isFinite(factor)||factor<=0||factor>100){el('factor').reportValidity();return;}
      if(confirm(w('bulk')+' × '+factor+'?\n'+w('bulkNote'))){draft.multiply(trader(),factor);render();}
    }
    if(button.hasAttribute('data-econ-catalog-prev')){catalogOffset=Math.max(0,catalogOffset-size);renderCatalog();}
    if(button.hasAttribute('data-econ-catalog-next')){catalogOffset+=size;renderCatalog();}
  });
  el('load').onclick=()=>{catalogOwner=null;load();};
  el('trader').onchange=()=>{offset=0;expanded=null;render();};el('prev').onclick=()=>{offset-=size;render();};el('next').onclick=()=>{offset+=size;render();};
  el('discard').onclick=()=>{if(confirm(t('confirmDiscard'))){draft=new model.Draft(draft.raw);render();}};
  el('save').onclick=async()=>{
    if(busy||blocked||!draft?.changed.size||!sameScope(owner))return;
    const invalid=panel.querySelector(':invalid');if(invalid){invalid.reportValidity();return;}
    const expected=owner,content=draft.output();if(new TextEncoder().encode(content).length>2*1024*1024){el('status').textContent='JSON > 2 MB';return;}
    busy=true;controls();el('status').textContent=t('loading');
    try{
      const saved=await api('/api/server-config',{method:'POST',body:JSON.stringify({name:'EconomyOverride.json',content,expectedSha256:revision}),timeoutMs:20000});
      if(!sameScope(expected))return;
      if(!saved?.saved||!/^[a-f0-9]{64}$/i.test(saved.contentSha256||''))throw Error(w('failed'));
      const check=await api('/api/server-config?name=EconomyOverride.json',{timeoutMs:20000});if(!sameScope(expected))return;
      if(check.content!==content||check.contentSha256.toLowerCase()!==saved.contentSha256.toLowerCase())throw Error(w('conflict'));
      draft=new model.Draft(check.content);revision=check.contentSha256;el('status').textContent=t('saved');render();
    }catch(error){if(sameScope(expected)){blocked=true;el('status').textContent=w('conflict')+' '+error.message;}}
    finally{busy=false;controls();}
  };
  el('import').onclick=()=>el('file').click();
  el('file').onchange=async()=>{
    const file=el('file').files[0],expected=owner;el('file').value='';if(!file||file.size>2*1024*1024||!sameScope(expected))return;
    try{
      const imported=new model.Draft(await file.text()),next=new model.Draft(draft.raw);if(!sameScope(expected))return;
      for(const [field,value] of Object.entries(imported.economy)){
        if(field==='traders')continue;if(!Object.hasOwn(next.economy,field)||typeof next.economy[field]!==typeof value||!model.validate(field,value))throw Error(field);
        next.set('@global',0,field,value);
      }
      for(const [name,rows] of Object.entries(imported.economy.traders)){
        if(!Object.hasOwn(next.economy.traders,name))throw Error(name);
        for(const row of rows)for(const [field,value] of Object.entries(row))if(!model.validate(field,value))throw Error(field);
        next.economy.traders[name]=rows;next.mark(['economy-override','traders',name]);
      }
      if(confirm(w('importPreview')+'\n'+w('changed')+': '+next.changed.size)){draft=next;render();}
    }catch(error){el('status').textContent=w('invalid')+' '+error.message;}
  };
  el('export').onclick=()=>{
    if(!draft||!sameScope(owner))return;const a=document.createElement('a'),url=URL.createObjectURL(new Blob([draft.output()],{type:'application/json'}));a.href=url;a.download='EconomyOverride.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
  };
  navigation.onclick=()=>setPage('trader-economy',false);
  window.addEventListener('scumned:panel-viewchange',event=>{
    if(event.detail?.page!=='trader-economy'||!state.panelUnlocked)return;
    els.pageTitle.textContent=t('economy');if(!busy&&(!draft||!sameScope(owner)))load();
  });
  function localize(){
    navigation.querySelector('.economy-label').textContent=t('economy');panel.querySelectorAll('[data-ui]').forEach(e=>e.textContent=t(e.dataset.ui));
    el('extra').textContent=t('extra');el('import').textContent=w('import');el('export').textContent=w('export');
    el('trader').setAttribute('aria-label',t('economy'));el('search').placeholder=t('searchSettings');el('search').setAttribute('aria-label',t('searchSettings'));
    if(!draft)el('trader').innerHTML='<option value="@global">'+esc(t('globals'))+'</option>';render();
  }
  window.addEventListener('scumned:panel-ui-language',localize);
  window.addEventListener('beforeunload',event=>{if(draft?.changed.size){event.preventDefault();event.returnValue='';}});
  setInterval(()=>{if(draft&&!sameScope(owner)){draft=null;owner=null;catalog=[];catalogOwner=null;catalogState='';blocked=true;el('table').replaceChildren();el('status').textContent=t('reload');controls();}},2000);
  localize();
})();
