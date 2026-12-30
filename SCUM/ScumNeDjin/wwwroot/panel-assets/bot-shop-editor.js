(function(root) {
  'use strict';
  const bytes = s => new TextEncoder().encode(s).length;
  const integer = (v,lo,hi) => Number.isSafeInteger(v) && v>=lo && v<=hi;
  const alias = s => typeof s==='string' && /^[a-z][a-z0-9_-]{0,31}$/.test(s);
  const reserved = new Set('buy botshop help info stats bot hello lang language sethome home homes delhome pm reply r pmhistory scan travel loot collectloot sortloot rent starter welcomepack daily dailypack daily-pack battlepass bp dlc dls pay gamestores gs sendmoney send upgrade up quest quests allert1 allert2 allert3 streak bounty huntertop wargm invdel deleteitem discordtest vip armory armoryback ed menu'.split(' '));
  function validate(c) {
    if(!c || typeof c!=='object' || Array.isArray(c)) throw Error('Настройки магазина должны быть объектом JSON.');
    if(c.SchemaVersion!==1 || typeof c.Enabled!=='boolean' || !integer(c.CooldownSeconds,10,3600) || !Array.isArray(c.Packages) || c.Packages.length>200) throw Error('Схема 1; пауза 10–3600 секунд; до 200 пакетов.');
    const seen=new Set();
    const text=(s,max)=>typeof s==='string' && bytes(s)<=max && !/[\x00-\x1f]/.test(s);
    const sections=new Set(),commands=new Set();
    if(!Array.isArray(c.Sections??[]) || (c.Sections??[]).length>40) throw Error('Не более 40 разделов.');
    for(const s of c.Sections??[]) {
      if(!s || !alias(s.Alias) || reserved.has(s.Alias) || commands.has(s.Alias)) throw Error('Команда раздела занята или некорректна.');
      if(typeof s.Enabled!=='boolean' || !text(s.Name,100) || !s.Name) throw Error('Название и доступность раздела обязательны.');
      sections.add(s.Alias);commands.add(s.Alias);
    }
    if(!Array.isArray(c.Reconciliations||[]) || (c.Reconciliations||[]).length>100) throw Error('Не более 100 отметок сверки.');
    for(const r of c.Reconciliations||[]) if(!text(r.OrderId,100)||!r.OrderId||!/^\d{17}$/.test(r.SteamId)||!text(r.Note,400)||!r.Note) throw Error('Сверка: номер заказа, SteamID и пояснение обязательны.');
    for(const p of c.Packages) {
      if(!/^[a-z][a-z0-9_-]{0,31}$/.test(p.Alias) || seen.has(p.Alias)) throw Error('Уникальное короткое имя: a-z, 0-9, _ и -.');
      seen.add(p.Alias);
      if(sections.has(p.Alias)) throw Error('Имя товара совпадает с командой раздела.');
      if(p.Section!=null && p.Section!=='' && !sections.has(p.Section)) throw Error('Раздел товара не найден.');
      if(p.Command!=null && p.Command!=='') {
        if(!alias(p.Command)||reserved.has(p.Command)||commands.has(p.Command)) throw Error('Команда покупки занята или некорректна.');
        commands.add(p.Command);
      }
      if(typeof p.Enabled!=='boolean' || !text(p.Name,100) || !p.Name || !text(p.Description||'',400) || !integer(p.Price,1,100000000)) throw Error('Проверь название, описание и целую положительную цену: '+p.Alias);
      if(!Array.isArray(p.Items) || !p.Items.length || p.Items.length>20) throw Error('Пакет содержит 1–20 строк предметов.');
      let total=0;
      for(const i of p.Items) {
        if(!/^[A-Za-z0-9][A-Za-z0-9_]{0,99}$/.test(i.ItemId) || !integer(i.Quantity,1,20) || !integer(i.AmmoCount??0,0,1000)) throw Error('Проверь ID, количество и число патронов.');
        if(i.AmmoCount && !/^Magazine_/i.test(i.ItemId)) throw Error('Патроны задаются только для Magazine_*.');
        if(i.StackCount!==undefined&&!integer(i.StackCount,0,2147483647)) throw Error('Единиц в стопке: 0–2147483647.');
        if(i.StackCount>0 && i.AmmoCount>0) throw Error('Укажи либо размер стопки, либо число патронов.');
        total+=i.Quantity;
      }
      if(total>50) throw Error('В пакете не более 50 предметов.');
    }
    for(const p of c.Packages) if(p.Command && seen.has(p.Command) && p.Command!==p.Alias) throw Error('Команда покупки совпадает с именем другого товара.');
    if(bytes(JSON.stringify(c))>262144) throw Error('Настройки магазина превышают 256 КиБ. Сократи ассортимент или описания.');
    return c;
  }
  // Portable assortment only: never transfer account settings or reconciliation decisions.
  const catalogSchema='scumned.bot-shop-catalog.v1';
  function catalog(config) {
    validate(config);
    const pick=(row,keys)=>Object.fromEntries(keys.filter(k=>row[k]!==undefined).map(k=>[k,row[k]]));
    return {schema:catalogSchema,Sections:(config.Sections||[]).map(s=>pick(s,['Alias','Name','Enabled'])),
      Packages:config.Packages.map(p=>({...pick(p,['Alias','Name','Description','Section','Command','Enabled','Price']),
        Items:p.Items.map(i=>pick(i,['ItemId','Quantity','AmmoCount','StackCount']))}))};
  }
  function importCatalog(raw, current) {
    if(typeof raw!=='string' || bytes(raw)>262144) throw Error('Файл ассортимента должен быть не больше 256 КиБ.');
    let data;try{data=JSON.parse(raw.replace(/^\uFEFF/,''));}catch{throw Error('Файл содержит ошибку JSON.');}
    const fields=(row,keys)=>row && typeof row==='object' && !Array.isArray(row) && Object.keys(row).every(k=>keys.includes(k));
    if(!fields(data,['schema','Sections','Packages']) || data.schema!==catalogSchema || !Array.isArray(data.Sections) || !Array.isArray(data.Packages)) throw Error('Выбери файл ассортимента, экспортированный из магазина.');
    for(const s of data.Sections) if(!fields(s,['Alias','Name','Enabled'])) throw Error('Неверные поля раздела.');
    for(const p of data.Packages) {
      if(!fields(p,['Alias','Name','Description','Section','Command','Enabled','Price','Items']) || !Array.isArray(p.Items)) throw Error('Неверные поля товара.');
      for(const i of p.Items) if(!fields(i,['ItemId','Quantity','AmmoCount','StackCount']) || typeof i.ItemId!=='string') throw Error('Неверные поля предмета.');
    }
    return validate({...current,Sections:data.Sections,Packages:data.Packages});
  }
  const views = new WeakMap(), flushers = new WeakMap();
  function mount(host,config,changed,api,options={}) {
    const prior=views.get(host),scope=options.scope||'';
    const view=prior?.scope===scope?prior:{scope,filter:'*',product:''};views.set(host,view);
    config.Sections??=[];
    if(view.filter!=='*' && view.filter!=='' && !config.Sections.some(s=>s.Alias===view.filter))view.filter='*';
    host.replaceChildren();host.classList.add('bot-shop-editor');
    let rename=null,dirty=false,busy=false;
    const el=(tag,text,cls)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;if(cls)n.className=cls;return n;};
    const button=(text,fn)=>{const n=el('button',text,'btn');n.type='button';n.onclick=fn;return n;};
    const card=(title)=>{const n=el('section',undefined,'shop-card');n.append(el('h4',title));return n;};
    const status=el('p','Настройки загружены.','shop-status');status.setAttribute('role','status');status.dataset.shopSaveStatus='true';
    const overview=el('pre',undefined,'shop-preview'),preview=el('pre',undefined,'shop-preview');
    const settings=card('1. Работа магазина'),settingsForm=el('div',undefined,'bot-shop-fields');settings.append(settingsForm);
    const sections=card('2. Разделы каталога'),sectionList=el('select'),sectionForm=el('div',undefined,'bot-shop-fields');
    sectionList.setAttribute('aria-label','Раздел магазина');
    const products=card('3. Товары выбранного раздела'),list=el('select'),form=el('div',undefined,'bot-shop-fields'),empty=el('p');
    list.setAttribute('aria-label','Товар магазина');
    const sectionToolbar=el('div',undefined,'button-row'),toolbar=el('div',undefined,'button-row');
    const savebar=el('div',undefined,'shop-savebar');
    const exchange=card('Перенести ассортимент'),file=el('input'),importPreview=el('p');
    file.type='file';file.accept='.json,application/json';file.setAttribute('aria-label','Файл ассортимента');
    let imported=null,importBase='';
    const applyImport=button('Заменить ассортимент в черновике',()=>{
      try {
        if(!imported) return;
        if(busy)throw Error('Дождись окончания сохранения магазина.');
        commitRename();
        if(importBase!==JSON.stringify(config)) throw Error('Черновик изменился. Выбери файл ещё раз для проверки.');
        validate(imported);config.Sections=imported.Sections;config.Packages=imported.Packages;
        imported=null;applyImport.disabled=true;file.value='';rename=null;view.filter='*';view.product='';
        update();drawSection();drawProduct();importPreview.textContent='Ассортимент заменён только в черновике. Проверь его и нажми «Сохранить магазин».';
      }catch(e){importPreview.textContent=e.message;}
    });applyImport.disabled=true;
    file.onchange=async()=>{
      imported=null;applyImport.disabled=true;importPreview.textContent='';const chosen=file.files[0];if(!chosen)return;
      try {
        commitRename();importBase=JSON.stringify(config);
        if(chosen.size>262144)throw Error('Файл ассортимента должен быть не больше 256 КиБ.');
        const raw=await chosen.text();
        if(!host.contains(file)||file.files[0]!==chosen)return;
        if(importBase!==JSON.stringify(config))throw Error('Черновик изменился. Выбери файл ещё раз для проверки.');
        imported=importCatalog(raw,config);applyImport.disabled=false;
        importPreview.textContent='Проверено: '+imported.Sections.length+' разделов, '+imported.Packages.length+' товаров. Будет заменён весь текущий ассортимент ('+config.Packages.length+' товаров). Настройки включения, пауза и сверки заказов сохранятся. На сервер ещё ничего не отправлено.';
      }catch(e){importPreview.textContent=e.message;}
    };
    const exportCatalog=button('Скачать ассортимент JSON',()=>{
      try {
        flush();const raw=JSON.stringify(catalog(config),null,2)+'\n',url=URL.createObjectURL(new Blob([raw],{type:'application/json'}));
        const link=el('a');link.href=url;link.download='bot-shop-catalog.json';link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
        importPreview.textContent='Скачивание начато. Файл содержит разделы, товары, цены и состав комплектов; сохранение на сервер не выполнялось.';
      }catch(e){importPreview.textContent=e.message;}
    });
    exchange.append(el('p','Скачай ассортимент для резервной копии или переноса на другой сервер. Импорт сначала проверяется и применяется к черновику; публикация выполняется отдельно.'),exportCatalog,file,importPreview,applyImport);
    const saveButton=button('Сохранить магазин',async()=>{
      if(busy)return;
      try {
        flush();validate(config);if(!options.save)throw Error('Используй кнопку сохранения модуля в панели.');
        busy=true;saveButton.disabled=true;status.textContent='Сохраняем и проверяем настройки на сервере…';
        await options.save();dirty=false;
        // Saving rebuilds the module form. Address its current status, not a detached node.
        const current=host.querySelector('[data-shop-save-status]');
        if(current)current.textContent='Сохранено и перечитано с сервера. Каталог применится при следующем обращении игрока (до 2 секунд).';
      } catch(e){status.textContent=e.message;} finally{busy=false;saveButton.disabled=false;}
    });savebar.append(saveButton,status);
    function visible(){return config.Packages.filter(p=>view.filter==='*'||(p.Section||'')===view.filter);}
    function selected(){return config.Packages.find(p=>p.Alias===view.product);}
    function section(){return config.Sections.find(s=>s.Alias===view.filter);}
    function message(){try{validate(config);return dirty?'Есть несохранённые изменения. Нажми «Сохранить магазин».':'Настройки загружены.';}catch(e){return e.message;}}
    function update(){dirty=true;changed(config);status.textContent=message();renderPreview();}
    function sectionText(s){const count=config.Packages.filter(p=>p.Section===s.Alias).length;return s.Name+' · /'+s.Alias+' · '+count+' товаров'+(s.Enabled?'':' · закрыт');}
    function refreshLists(){
      sectionList.replaceChildren();
      for(const [value,title] of [['*','Все товары · '+config.Packages.length],['','Без раздела · '+config.Packages.filter(p=>!p.Section).length],...config.Sections.map(s=>[s.Alias,sectionText(s)])]){const o=el('option',title);o.value=value;sectionList.append(o);}
      sectionList.value=view.filter;
      list.replaceChildren();for(const p of visible()){const o=el('option',p.Name+' · '+p.Price+' · '+(p.Enabled?'в продаже':'выключен'));o.value=p.Alias;list.append(o);}list.value=view.product;
    }
    function renderPreview(){
      const lines=['/botshop — открыть магазин'];
      for(const s of config.Sections)lines.push('/botshop '+s.Alias+' — '+s.Name+(s.Enabled?'':' (раздел закрыт)'));
      if(config.Packages.some(p=>!p.Section))lines.push('/botshop * — все товары, включая товары без раздела');
      if(!config.Enabled)lines.push('Магазин выключен: покупки недоступны.');
      overview.textContent=lines.join('\n');
      const p=selected();preview.textContent=p?[
        'Раздел: '+(p.Section?'/'+p.Section:'без раздела'),
        (p.Command?'/'+p.Command:'/buy '+p.Alias)+' — '+p.Name+' — '+p.Price,
        'Также: /buy '+p.Alias,
        ...p.Items.map(i=>i.ItemId+' × '+i.Quantity+(i.StackCount?' · по '+i.StackCount+' в стопке':'')+(i.AmmoCount?' · '+i.AmmoCount+' патронов в каждом магазине':'')),
        !p.Enabled?'Товар выключен.':(config.Sections.find(s=>s.Alias===p.Section)?.Enabled===false?'Раздел закрыт: товар не продаётся.':'')
      ].filter(Boolean).join('\n'):'Выбери товар или добавь новый в этот раздел.';
    }
    function field(parent,title,object,key,type='text',callback){
      const label=el('label',title),input=el(type==='textarea'?'textarea':'input');if(type!=='textarea')input.type=type;
      if(type==='checkbox')input.checked=object[key]===true;else input.value=object[key]??'';
      if(key==='ItemId')input.setAttribute('list','itemCatalog');
      if(type==='number'){input.step='1';input.min=['AmmoCount','StackCount'].includes(key)?'0':'1';}
      if(key==='AmmoCount')input.max='1000';
      if(key==='StackCount')input.max='2147483647';
      input.oninput=()=>{const old=object[key];object[key]=type==='checkbox'?input.checked:type==='number'?Number(input.value):input.value;if(callback)callback(old);update();refreshLists();};
      label.append(input);parent.append(label);return input;
    }
    function commitRename(){
      if(!rename)return;
      const {input,s}=rename,next=input.value.trim().replace(/^\//,'').toLowerCase();
      if(!alias(next)||reserved.has(next)||config.Sections.some(x=>x!==s&&x.Alias===next)||config.Packages.some(p=>p.Alias===next||p.Command===next)){
        input.setAttribute('aria-invalid','true');throw Error('Команда раздела должна быть уникальной: латинские буквы, цифры, _ или -. Другие товары не перемещены.');
      }
      input.removeAttribute('aria-invalid');input.value=next;
      if(next===s.Alias)return;
      const old=s.Alias;for(const p of config.Packages)if(p.Section===old)p.Section=next;
      s.Alias=next;if(view.filter===old)view.filter=next;
      update();refreshLists();drawProduct();
    }
    function flush(){commitRename();validate(config);}
    flushers.set(host,flush);
    function guarded(fn){return()=>{try{commitRename();fn();}catch(e){status.textContent=e.message;sectionList.value=view.filter;list.value=view.product;}};}
    function drawSection(){
      rename=null;sectionForm.replaceChildren();const s=section();if(!s)return;
      field(sectionForm,'Название раздела для игроков',s,'Name');
      const label=el('label','Команда раздела (например /stroika)'),input=el('input');input.value=s.Alias;label.append(input);sectionForm.append(label);rename={s,input};
      input.oninput=()=>{status.textContent='Команда редактируется. Переименование проверится при выходе из поля или сохранении.';};
      input.onchange=()=>{try{commitRename();}catch(e){status.textContent=e.message;}};
      field(sectionForm,'Раздел открыт для покупок',s,'Enabled','checkbox');
      sectionForm.append(el('p','Название — подпись для игрока. Команда — то, что он вводит в чат. При переименовании товары этого раздела сохранят привязку.'));
    }
    function drawProduct(){
      const shown=visible();if(!shown.some(p=>p.Alias===view.product))view.product=shown[0]?.Alias||'';
      refreshLists();form.replaceChildren();const p=selected();list.hidden=!shown.length;
      empty.textContent=shown.length?'Товаров здесь: '+shown.length:'В этом разделе пока нет товаров. Нажми «Добавить товар».';
      if(!p){renderPreview();return;}
      field(form,'Название товара для игроков',p,'Name');field(form,'Цена за весь комплект',p,'Price','number');
      field(form,'Товар продаётся',p,'Enabled','checkbox');
      const id=field(form,'Код товара для /buy (например ak15)',p,'Alias','text',()=>{view.product=p.Alias;});id.placeholder='ak15';
      const direct=field(form,'Короткая команда покупки (необязательно, например bricks)',p,'Command');direct.placeholder='bricks';
      field(form,'Краткое описание',p,'Description','textarea');
      const label=el('label','Переместить товар в раздел'),target=el('select');target.setAttribute('aria-label','Переместить товар в раздел');
      for(const s of [{Alias:'',Name:'Без раздела'},...config.Sections]){const o=el('option',s.Name+(s.Alias?' · /'+s.Alias:''));o.value=s.Alias;target.append(o);}target.value=p.Section||'';
      target.onchange=guarded(()=>{p.Section=target.value;view.filter=p.Section;update();drawSection();drawProduct();});label.append(target);form.append(label);
      form.append(el('h4','Что получит игрок за одну покупку'));
      p.Items.forEach((item,i)=>{const row=el('fieldset');row.append(el('legend','Предмет '+(i+1)));field(row,'ID предмета SCUM',item,'ItemId');field(row,'Количество таких предметов',item,'Quantity','number');
        const ammo=field(row,'Патронов в каждом магазине (0 — пустой)',item,'AmmoCount','number');ammo.title='Например: количество 2 и патроны 30 = два магазина по 30 патронов. Только для Magazine_*.';
        const stack=field(row,typeof starterStackText==='function'?starterStackText(1):'Единиц в стопке',item,'StackCount','number');stack.placeholder='0';stack.title='0 — размер из игры. Для магазина выбери StackCount или прежнее поле патронов.';
        row.append(button('Убрать предмет',guarded(()=>{p.Items.splice(i,1);update();drawProduct();})));form.append(row);});
      form.append(button('Добавить предмет',guarded(()=>{if(p.Items.length>=20)return;p.Items.push({ItemId:'',Quantity:1,AmmoCount:0});update();drawProduct();})));
      form.append(el('p','Пример: Weapon_AK15 × 1 и Magazine_AK15 × 2, по 30 патронов. Цена выше указана за весь комплект.'));
      renderPreview();
    }
    sectionToolbar.append(button('Добавить раздел',guarded(()=>{
      if(config.Sections.length>=40)return;let i=1;while(config.Sections.some(s=>s.Alias==='section-'+i)||config.Packages.some(p=>p.Alias==='section-'+i||p.Command==='section-'+i))i++;
      const s={Alias:'section-'+i,Name:'Новый раздел',Enabled:true};config.Sections.push(s);view.filter=s.Alias;view.product='';update();drawSection();drawProduct();
    })),button('Удалить выбранный раздел',guarded(()=>{
      const s=section();if(!s){status.textContent='Сначала выбери конкретный раздел.';return;}
      if(!root.confirm('Удалить раздел «'+s.Name+'»? Товары останутся без раздела. Товары закрытого раздела будут выключены.'))return;
      for(const p of config.Packages)if(p.Section===s.Alias){p.Section='';if(!s.Enabled)p.Enabled=false;}
      config.Sections.splice(config.Sections.indexOf(s),1);view.filter='';update();drawSection();drawProduct();
    })));
    sectionList.onchange=()=>{const next=sectionList.value;guarded(()=>{view.filter=next;view.product='';drawSection();drawProduct();})()};
    toolbar.append(button('Добавить товар',guarded(()=>{
      if(config.Packages.length>=200)return;let i=1;while(config.Packages.some(p=>p.Alias==='item-'+i||p.Command==='item-'+i)||config.Sections.some(s=>s.Alias==='item-'+i))i++;
      const p={Alias:'item-'+i,Name:'Новый товар',Description:'',Section:view.filter==='*'?'':view.filter,Command:'',Enabled:false,Price:1000,Items:[{ItemId:'',Quantity:1,AmmoCount:0}]};config.Packages.push(p);view.product=p.Alias;update();drawProduct();
    })),button('Удалить выбранный товар',guarded(()=>{
      const p=selected();if(p&&root.confirm('Убрать «'+p.Name+'» из магазина после сохранения?')){config.Packages.splice(config.Packages.indexOf(p),1);view.product='';update();drawProduct();}
    })));
    list.onchange=()=>{view.product=list.value;drawProduct();};
    field(settingsForm,'Магазин включён',config,'Enabled','checkbox');field(settingsForm,'Пауза между покупками, секунд',config,'CooldownSeconds','number');
    settings.append(el('p','Деньги списываются с банковского счёта покупателя. Если денег не хватает, покупка отклоняется. Выданные предметы появляются рядом с игроком.'));
    sections.append(el('p','Выбери раздел, затем добавь в него товары. «Все товары» показывает весь ассортимент; переключение раздела само по себе ничего не перемещает.'),sectionToolbar,sectionList,sectionForm);
    products.append(toolbar,list,empty,form);
    const game=card('Как игрок увидит магазин');game.append(overview,preview);
    const historyDetails=el('details'),history=el('pre',undefined,'shop-preview');historyDetails.append(el('summary','История покупок и спорные заказы'));
    const labels={payment_pending:'Проверка оплаты',paid:'Оплата подтверждена',delivery_pending:'Выдача начата',item_dispatched:'Команда выдачи отправлена',dispatched:'Команды выдачи отправлены',declined:'Покупка отклонена',refunded:'Деньги возвращены',refund_pending:'Возврат начат',payment_uncertain:'Проверь оплату',delivery_uncertain:'Проверь состав выданного',refund_uncertain:'Проверь возврат',storage_error:'Ошибка журнала',reconciled:'Сверено администратором'};
    const refresh=button('Обновить историю',async()=>{refresh.disabled=true;history.textContent='Загрузка…';try{const rows=await api('/api/action-log?limit=1000'),orders=new Map();for(const r of(Array.isArray(rows)?rows:[]))if(r.action==='bot_shop_order')orders.set(r.details?.operationId,r);history.textContent=[...orders.values()].slice(-30).reverse().map(r=>[r.timestampUtc,r.steamId,r.details?.alias,r.details?.price,labels[r.details?.status]||r.details?.status,r.details?.operationId].join(' | ')).join('\n')||'В последних 1000 событиях покупок нет.';}catch(e){history.textContent=e.message;}finally{refresh.disabled=false;}});
    const resolution={OrderId:'',SteamId:'',Note:''},review=el('details'),reviewForm=el('div',undefined,'bot-shop-fields');review.append(el('summary','Сверка спорного заказа'),el('p','Сначала проверь оплату и выдачу. При необходимости верни деньги или выдай недостающее вручную. Отметка ниже только разрешает новые покупки; автоматического возврата не будет.'));
    field(reviewForm,'Номер проверенного заказа',resolution,'OrderId');field(reviewForm,'SteamID покупателя',resolution,'SteamId');field(reviewForm,'Результат сверки',resolution,'Note','textarea');
    reviewForm.append(button('Заказ проверен — снять блокировку',guarded(()=>{const next={...config,Reconciliations:[...(config.Reconciliations||[]),{...resolution}]};try{validate(next);}catch(e){status.textContent=e.message;return;}if(root.confirm('Оплата и выдача проверены, вопрос с покупателем решён?')){config.Reconciliations=next.Reconciliations;update();}})));review.append(reviewForm);historyDetails.append(refresh,history,review);
    host.append(el('h3','Магазин /botshop'),el('p','Настрой разделы → добавь товары → сохрани магазин. Все изменения отправляются одной кнопкой; перезапуск для настройки ассортимента не нужен.'),savebar,settings,sections,products,game,exchange,historyDetails);
    drawSection();drawProduct();status.textContent=message();
  }
  function flush(host){flushers.get(host)?.();}
  root.BotShopEditor={validate,mount,flush};
  if(typeof module!=='undefined')module.exports={validate,catalog,importCatalog};
})(globalThis);
