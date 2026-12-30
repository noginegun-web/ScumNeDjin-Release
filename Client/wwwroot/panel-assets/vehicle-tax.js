(function(global){
  'use strict';
  const defaults=()=>({Schema:'midway.vehicle-tax.v1',Enabled:false,Currency:'Normal',FreeVehicles:2,Rate:100,Tiers:[],ExcludedAssets:[],PeriodDays:1,Hour:4,TimezoneMinutes:240,Payer:'leader_then_member',RetryMinutes:15,BatchSize:2,PeriodMode:'days',Weekday:0,MonthDay:1,Minute:0,VehiclesEnabled:true,BaseTax:{Enabled:false,FreeElements:100,StepSize:5,Rate:100,Scope:'per_base'}});
  const normalize=value=>({...defaults(),...JSON.parse(JSON.stringify(value||{})),BaseTax:{...defaults().BaseTax,...value?.BaseTax}});
  function validate(c){
    c=normalize(c);
    const limits={FreeVehicles:[0,100000],Rate:[0,2147483647],PeriodDays:[1,365],Hour:[0,23],TimezoneMinutes:[-720,840],RetryMinutes:[5,1440],BatchSize:[1,5]};
    for(const [key,[lo,hi]] of Object.entries(limits))if(!Number.isSafeInteger(c[key])||c[key]<lo||c[key]>hi)throw Error('Проверьте числовые настройки: '+key);
    if(!['days','weekly','monthly'].includes(c.PeriodMode)||typeof c.VehiclesEnabled!=='boolean'||typeof c.BaseTax.Enabled!=='boolean')throw Error('Проверьте режим налога и расписание.');
    for(const [v,lo,hi]of [[c.Weekday,0,6],[c.MonthDay,1,31],[c.Minute,0,59],[c.BaseTax.FreeElements,0,10000000],[c.BaseTax.StepSize,1,1000000],[c.BaseTax.Rate,0,2147483647]])if(!Number.isSafeInteger(v)||v<lo||v>hi)throw Error('Проверьте день, время, порог и шаг налога на базу.');
    if(!['per_base','per_group'].includes(c.BaseTax.Scope))throw Error('Выберите способ подсчёта элементов.');
    if(!['Normal','Gold'].includes(c.Currency)||!['leader_only','leader_then_member','any_member'].includes(c.Payer))throw Error('Выберите валюту и плательщика.');
    let prior=0;for(const t of c.Tiers){if(!Number.isSafeInteger(t.From)||t.From<=prior||t.From>100000||!Number.isSafeInteger(t.Amount)||t.Amount<0||t.Amount>2147483647)throw Error('Ступени должны идти по возрастанию номера машины, суммы — целые и неотрицательные.');prior=t.From;}
    if(c.Tiers.length>100||c.ExcludedAssets.length>300||new Set(c.ExcludedAssets).size!==c.ExcludedAssets.length||c.ExcludedAssets.some(x=>!/^Vehicle:[\p{L}\p{N}_-]{1,150}$/u.test(x)))throw Error('Исключения: уникальные идентификаторы Vehicle:Имя, по одному на строку.');
    return c;
  }
  function price(count,c){let total=0;for(let i=c.FreeVehicles+1;i<=count;i++){let rate=c.Rate;for(const t of c.Tiers){if(t.From>i)break;rate=t.Amount;}total+=rate;}return total;}
  function basePrice(count,c){return Math.ceil(Math.max(0,count-c.FreeElements)/c.StepSize)*c.Rate;}
  const el=(tag,text,cls)=>{const e=document.createElement(tag);if(text!==undefined)e.textContent=text;if(cls)e.className=cls;return e;};
  function mount(host,value,onChange,api){
    let c=normalize(value),generation=0;
    const root=el('section',undefined,'vehicle-tax');host.replaceChildren(root);
    const intro=el('p','Считается транспорт с обычными, кодовыми и BCU-замками: вместе на отряд, отдельно на одиночного игрока. Несколько замков на одной машине не увеличивают её счёт. Один выбранный участник оплачивает весь налог отряда.');root.append(intro);
    const enableLabel=el('label','Включить сбор настроенных налогов'),enable=el('input');enable.type='checkbox';enable.checked=c.Enabled===true;enable.dataset.taxField='Enabled';
    enable.style.width='22px';enable.style.height='22px';enable.addEventListener('change',()=>{c.Enabled=enable.checked;changed();});enableLabel.append(enable);root.append(enableLabel);
    const tabs=el('div',undefined,'tax-tabs');root.append(tabs);
    const sections={};for(const [id,label]of [['settings','Транспорт'],['base','Элементы базы'],['schedule','Расписание'],['preview','Предварительный расчёт'],['history','Журнал']]){
      const b=el('button',label,'btn');b.type='button';b.dataset.taxTab=id;tabs.append(b);
      const panel=el('div');panel.dataset.taxPanel=id;panel.hidden=id!=='settings';sections[id]=panel;root.append(panel);
      b.setAttribute('aria-pressed',String(id==='settings'));b.addEventListener('click',()=>selectTab(id));
    }
    const note=el('p',undefined,'tax-summary'),error=el('p',undefined,'tax-error');error.setAttribute('role','status');sections.settings.append(note);root.insertBefore(error,tabs);
    const form=el('div',undefined,'tax-fields');sections.settings.append(form);
    function changed(){try{validate(c);error.textContent='';}catch(e){error.textContent=e.message;}onChange(JSON.parse(JSON.stringify(c)));summary();}
    function field(label,key,options,target=form,obj=c){const wrap=el('label'),title=el('span',label);let input;
      if(options){input=el('select');for(const [value,name]of options){const o=el('option',name);o.value=value;input.append(o);}input.value=obj[key];}
      else{input=el('input');input.type='number';input.step='1';input.value=obj[key];}
      const numeric=typeof obj[key]==='number';input.dataset.taxField=(obj===c?'':'BaseTax.')+key;input.addEventListener('change',()=>{obj[key]=options&&!numeric?input.value:(input.value.trim()===''?null:Number(input.value));changed();});wrap.append(title,input);target.append(wrap);return input;}
    function toggle(label,key,obj,target){const l=el('label',label),i=el('input');i.type='checkbox';i.checked=obj[key];i.dataset.taxField=(obj===c?'':'BaseTax.')+key;i.addEventListener('change',()=>{obj[key]=i.checked;changed();});l.append(i);target.append(l);}
    toggle('Собирать налог на транспорт','VehiclesEnabled',c,sections.settings);
    field('Валюта','Currency',[['Normal','Деньги'],['Gold','Золото']]);
    field('Бесплатно машин на отряд / одиночку','FreeVehicles');field('Налог за каждую следующую машину','Rate');
    field('Кто оплачивает налог отряда','Payer',[['leader_then_member','Сначала лидер, затем другой участник'],['leader_only','Только лидер'],['any_member','Любой участник']]);
    const schedule=el('div',undefined,'tax-fields');sections.schedule.append(el('p','Общее расписание для транспорта и баз. Месяц считается по календарю. Если выбранного числа нет, сбор переносится на последний день месяца.'),schedule);
    const mode=field('Как часто собирать','PeriodMode',[['days','Каждые N дней'],['weekly','Раз в неделю'],['monthly','Раз в месяц']],schedule);
    const days=field('Период, дней','PeriodDays',null,schedule),weekday=field('День недели','Weekday',['Понедельник','Вторник','Среда','Четверг','Пятница','Суббота','Воскресенье'].map((x,i)=>[String(i),x]),schedule),monthday=field('Число месяца','MonthDay',null,schedule);
    const cadence=()=>{days.parentElement.hidden=c.PeriodMode!=='days';weekday.parentElement.hidden=c.PeriodMode!=='weekly';monthday.parentElement.hidden=c.PeriodMode!=='monthly';};mode.addEventListener('change',cadence);cadence();
    field('Час начисления (0–23)','Hour',null,schedule);field('Минуты (0–59)','Minute',null,schedule);
    const tz=field('Часовой пояс','TimezoneMinutes',[['0','UTC'],['180','Москва · UTC+3'],['240','Самара · UTC+4'],['300','UTC+5'],['360','UTC+6'],['420','UTC+7'],['480','UTC+8']],schedule);
    if(![...tz.options].some(o=>o.value===String(c.TimezoneMinutes))){const o=el('option','UTC: смещение '+c.TimezoneMinutes+' мин.');o.value=c.TimezoneMinutes;tz.append(o);}tz.value=String(c.TimezoneMinutes);
    sections.schedule.append(el('p','После включения — ближайшая будущая дата по расписанию. При смене расписания следующая дата пересчитывается. Пропущенные периоды не начисляются пачкой; уже выставленные счета сохраняются.'));
    toggle('Собирать налог на элементы базы','Enabled',c.BaseTax,sections.base);
    sections.base.append(el('p','Считаются сохранённые строительные элементы, связанные с базой флага, включая сам флаг. Транспорт и содержимое сундуков не учитываются. Базы с неподтверждённым владельцем или захватом пропускаются до проверки; остальные подтверждённые базы учитываются.'));
    const baseForm=el('div',undefined,'tax-fields');sections.base.append(baseForm);
    field('Как учитывать бесплатный порог','Scope',[['per_base','Отдельно для каждой базы'],['per_group','Суммарно по всем базам отряда / одиночки']],baseForm,c.BaseTax);
    field('Бесплатно элементов','FreeElements',null,baseForm,c.BaseTax);
    field('Шаг: каждые N элементов (например 1, 5, 10)','StepSize',null,baseForm,c.BaseTax);
    field('Сумма за каждый начатый шаг','Rate',null,baseForm,c.BaseTax);
    const baseExample=el('p',undefined,'tax-summary');sections.base.append(baseExample,el('p','Валюта и порядок выбора плательщика общие с транспортом. В журнале видны обе части суммы. Новый налог на базу изначально выключен.'));
    const tierBox=el('div',undefined,'tax-tiers');sections.settings.append(el('h3','Повышенные ставки за большой парк'),el('p','Необязательно. Например: с 6-й машины — 500 за каждую, с 10-й — 1000. Бесплатное количество сохраняется.'),tierBox);
    function tiers(){tierBox.replaceChildren();c.Tiers.forEach((tier,index)=>{const row=el('div',undefined,'tax-tier');
      for(const [key,title]of [['From','Начиная с машины №'],['Amount','Налог за машину']]){const label=el('label',title),input=el('input');input.type='number';input.value=tier[key];input.addEventListener('change',()=>{tier[key]=input.value.trim()===''?null:Number(input.value);changed();});label.append(input);row.append(label);}
      const remove=el('button','Удалить ступень','btn');remove.type='button';remove.addEventListener('click',()=>{c.Tiers.splice(index,1);tiers();changed();});row.append(remove);tierBox.append(row);});}
    tiers();const add=el('button','+ Добавить ступень','btn');add.type='button';add.addEventListener('click',()=>{c.Tiers.push({From:Math.max(c.FreeVehicles+1,(c.Tiers.at(-1)?.From||0)+1),Amount:c.Rate});tiers();changed();});sections.settings.append(add);
    const advanced=el('details'),caption=el('summary','Исключения и нагрузка');advanced.append(caption);sections.settings.append(advanced);
    const excludeLabel=el('label','Транспорт без налога — идентификаторы Vehicle:Имя, по одному на строку'),exclude=el('textarea');exclude.rows=3;exclude.value=c.ExcludedAssets.join('\n');exclude.addEventListener('change',()=>{c.ExcludedAssets=exclude.value.split(/\r?\n/).map(x=>x.trim()).filter(Boolean);changed();});excludeLabel.append(exclude);advanced.append(excludeLabel);
    for(const [key,label]of [['RetryMinutes','Перерыв между пакетами, минут'],['BatchSize','Максимум счетов за один пакет']]){
      const l=el('label',label),i=el('input');i.type='number';i.value=c[key];i.addEventListener('change',()=>{c[key]=i.value.trim()===''?null:Number(i.value);changed();});l.append(i);advanced.append(l);}
    advanced.append(el('p','Расчёт выполняется на игровом сервере. Там же хранится журнал. Пока модуль выключен, он не опрашивает игру. При отключении игрока или нехватке средств счёт ждёт следующего пакета. Неопределённое списание не повторяется.'));
    sections.settings.append(el('p','Сохраните изменения общей кнопкой панели. Первое начисление — в ближайшую будущую дату из вкладки «Расписание»; за выключенное время налог не начисляется. Новые ставки применяются к следующим начислениям, старые счета сохраняют исходную сумму.'));
    function summary(){const unit=c.Currency==='Gold'?'золота':'денег';note.textContent=(c.Enabled?'Модуль включён. ':'Модуль выключен. ')+`Первые ${c.FreeVehicles} бесплатно. За ${c.FreeVehicles+1} машин: ${price(c.FreeVehicles+1,c)} ${unit}; за ${c.FreeVehicles+3}: ${price(c.FreeVehicles+3,c)} ${unit}.`;const b=c.BaseTax;baseExample.textContent=`До ${b.FreeElements} включительно: 0. При ${b.FreeElements+1}: ${basePrice(b.FreeElements+1,b)}; при ${b.FreeElements+b.StepSize+1}: ${basePrice(b.FreeElements+b.StepSize+1,b)} ${unit}. Неполный шаг считается целым.`;}
    summary();
    const previewButton=el('button','Рассчитать без списания','btn'),preview=el('div');previewButton.type='button';sections.preview.append(el('p','Расчёт использует текущий черновик и сохранённое состояние сервера. Никакие деньги не списываются.'),previewButton,preview);
    function table(parent,headers,rows){const wrap=el('div',undefined,'tax-table-scroll'),t=el('table'),head=el('thead'),hr=el('tr');headers.forEach(x=>hr.append(el('th',x)));head.append(hr);t.append(head);const body=el('tbody');for(const row of rows){const tr=el('tr');row.forEach(x=>tr.append(el('td',String(x))));body.append(tr);}t.append(body);wrap.append(t);parent.append(wrap);}
    previewButton.addEventListener('click',async()=>{const request=++generation;previewButton.disabled=true;preview.textContent='Получаем сохранённое состояние…';try{
      validate(c);const raw=await api('/api/vehicle-tax/preview',{method:'POST',body:JSON.stringify({config:c})});const result=raw?.data||raw;
      if(!root.isConnected||request!==generation)return;preview.replaceChildren();
      preview.append(el('p',`Всего: ${result.total} ${result.currency==='Gold'?'золота':'денег'}. Групп: ${result.groups.length}.`));
      if(result.unknownLocks||result.warnings?.some(w=>!w.reason.startsWith('base_')))preview.append(el('p','В расчёт вошёл только транспорт с подтверждённым замком и владельцем. Если данных недостаточно, автоматическое начисление приостанавливается.','tax-error'));
      const skipped=result.warnings?.filter(w=>w.reason.startsWith('base_')).length||0;if(skipped)preview.append(el('p',`Пропущено баз: ${skipped}. Их владелец или захват требуют проверки; налог за эти базы не начисляется.`,'tax-error'));
      if(!result.groups.length)preview.append(el('p','Объектов для выбранных налогов не найдено.'));
      else table(preview,['Отряд / игрок','Машин','Баз / элементов','Транспорт','Базы','Всего','Плательщики'],result.groups.map(g=>[g.name,g.count,`${g.bases?.length||0} / ${g.elementCount||0}`,g.vehicleAmount??g.amount,g.baseAmount||0,g.amount,g.blocked?'Требуется проверка владельца':g.payers.map(p=>p.name).join(' → ')]));
      if(result.nextDue)preview.append(el('p','Ближайшая дата по черновику: '+new Date(result.nextDue*1000).toLocaleString('ru-RU')));
    }catch(e){if(root.isConnected&&request===generation)preview.textContent=String(e.message).includes('base_tax_snapshot_unavailable')?'Налог на базы станет доступен после планового рестарта: сервер ещё не загрузил обновление.':'Расчёт недоступен: '+(e.message||'нет ответа сервера');}finally{previewButton.disabled=false;}});
    const history=el('div'),refresh=el('button','Обновить журнал','btn');refresh.type='button';sections.history.append(refresh,history);refresh.addEventListener('click',loadHistory);
    async function loadHistory(){const request=++generation;history.textContent='Загрузка…';try{const raw=await api('/api/module-state?key=vehicle-tax'),result=raw?.data||raw;if(!root.isConnected||request!==generation)return;history.replaceChildren();
      const states={paid:'Оплачено',free:'Без налога',pending:'Ожидает плательщика',unconfirmed:'Списание требует сверки',blocked:'Владелец не подтверждён'};
      history.append(el('p',result.enabled?'Налог включён.':'Налог выключен.'));
      if(result.nextDue)history.append(el('p','Следующее начисление: '+new Date(result.nextDue*1000).toLocaleString('ru-RU')));
      if(result.health?.state==='error')history.append(el('p','Проверка остановлена: '+result.health.reason,'tax-error'));
      if(!result.invoices.length)history.append(el('p','Начислений пока нет.'));
      else table(history,['Начислено','Отряд / игрок','Транспорт','Базы','Всего','Состояние'],result.invoices.map(r=>[new Date(r.period*1000).toLocaleString('ru-RU'),r.name,r.vehicleAmount??r.amount,r.baseAmount||0,r.amount+' '+(r.currency==='Gold'?'золота':'денег'),states[r.state]||r.state]));
    }catch(e){if(root.isConnected&&request===generation)history.textContent='Журнал недоступен: '+(e.message||'нет ответа');}}
    function selectTab(id){
      if(!Object.hasOwn(sections,id))id='settings';
      for(const [key,panel]of Object.entries(sections))panel.hidden=key!==id;
      for(const button of tabs.children)button.setAttribute('aria-pressed',String(button.dataset.taxTab===id));
      global.MidwayPanelViewState?.setModuleTab('vehicle-tax',id);
      if(id==='history')loadHistory();
    }
    selectTab(global.MidwayPanelViewState?.moduleTab('vehicle-tax')||'settings');
  }
  global.VehicleTaxEditor={mount,validate,defaults,price,basePrice};if(typeof module!=='undefined')module.exports=global.VehicleTaxEditor;
})(globalThis);
