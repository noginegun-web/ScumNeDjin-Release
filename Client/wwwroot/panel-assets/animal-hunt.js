/* Animal hunt configuration; all edits remain a draft until the panel Save. */
(function (global) {
 'use strict';
 const species=['Bear','Boar','Chicken','Crow','Deer','Donkey','Goat','Horse','Rabbit','Seagull','Wolf'];
 const names=['Медведь','Кабан','Курица','Ворона','Олень','Осёл','Коза','Лошадь','Кролик','Чайка','Волк'];
 const clone=x=>JSON.parse(JSON.stringify(x));
 const esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const fail=x=>{throw new Error(x);};
 function statusProgress(first,second,elapsedSeconds){
  const valid=s=>s?.module==='animal-hunt'&&Number.isFinite(s.updated)&&s.updated>0;
  if(!valid(first)||!valid(second)||!Number.isFinite(elapsedSeconds)||elapsedSeconds<5||elapsedSeconds>30)return false;
  const advance=second.updated-first.updated;
  return advance>0&&advance<=elapsedSeconds+10;
 }
 function validate(c){
  if(!c||typeof c.Enabled!=='boolean'||!(species.includes(c.Animal)||(c.AnimalMode==='random'&&['Bird','Cow','Pig','Sheep'].includes(c.Animal))))fail('Этот вид недоступен для охоты. Выбери животное из списка.');
  const integer=(n,a,b,label)=>{if(!Number.isInteger(n)||n<a||n>b)fail(label);};
  integer(c.UtcOffsetMinutes,-720,840,'Проверь часовой пояс.');integer(c.ReminderMinutes,0,1440,'Напоминание: от 0 до 1440 минут.');
  if(!/^([01]\d|2[0-3]):[0-5]\d$/.test(c.StartTime)||!/^([01]\d|2[0-3]):[0-5]\d$/.test(c.EndTime)||c.StartTime===c.EndTime)fail('Укажи разные часы начала и окончания.');
  if(!Array.isArray(c.Days)||!c.Days.length||new Set(c.Days).size!==c.Days.length||c.Days.some(n=>!Number.isInteger(n)||n<1||n>7))fail('Выбери дни недели.');
  if(typeof c.AnnounceStart!=='boolean'||typeof c.AnnounceEnd!=='boolean')fail('Проверь оповещения.');
  if(!Array.isArray(c.Items)||c.Items.length>100||(c.Enabled&&!c.Items.length))fail('Задай награду: до 100 позиций.');
  const seen=new Set();
  c.Items.forEach(i=>{
   const id=i?.ItemId;
   if(typeof id!=='string'||id.length>256||!(/^[A-Za-z0-9_][A-Za-z0-9_-]*$/.test(id)||(/^\/Game\/[A-Za-z0-9_/-]+(?:\.[A-Za-z0-9_][A-Za-z0-9_-]*)?$/.test(id)&&!id.endsWith('/')&&!id.includes('//'))))fail('Укажи игровой ID предмета без пробелов и команд.');
   if(seen.has(id))fail('Объедини одинаковые предметы в одну строку.');seen.add(id);
   integer(i.Quantity,1,100,'Количество на позицию: от 1 до 100.');
   integer(i.StackCount===undefined?0:i.StackCount,0,2147483647,'Единиц в стопке: целое число от 0 до 2147483647.');
   if(i.Name!==undefined&&(typeof i.Name!=='string'||new TextEncoder().encode(i.Name).length>256||/[\x00-\x1f]/.test(i.Name)))fail('Проверь название награды.');
  });return c;
 }
 function mount(host,config,onChange,options={}){
  let draft=clone(config),generation=0;const root=document.createElement('div');root.className='animal-hunt-editor';host.replaceChildren(root);
  const current=()=>root.isConnected&&(!options.isCurrent||options.isCurrent());
  const commit=()=>{onChange(clone(draft));preview();};
  function preview(){const box=root.querySelector('[data-ah-preview]');if(!box)return;
   box.textContent=`Охота: ${names[species.indexOf(draft.Animal)]||'выбери животное'}. Участвуют все игроки. Награда за каждое убийство: `+
    (draft.Items||[]).map(i=>`${i.Name||i.ItemId||'предмет'} × ${i.Quantity??'—'}${i.StackCount>0?` (по ${i.StackCount} в стопке)`:''}`).join('; ');
  }
  const field=(label,key,type='text',extra='')=>`<label class="ah-field"><span>${label}</span><input data-ah-key="${key}" type="${type}" ${extra} ${type==='checkbox'?(draft[key]?'checked':''):`value="${esc(draft[key])}"`}></label>`;
  function render(){
   root.innerHTML=`<style>.animal-hunt-editor{display:grid;gap:18px;min-width:0}.animal-hunt-editor section{padding:18px;border:1px solid #3b4650;border-radius:10px;min-width:0}.animal-hunt-editor h3{margin:0 0 12px}.ah-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:14px}.ah-field{display:flex;flex-direction:column;gap:6px;min-width:0}.ah-field input,.ah-field select{box-sizing:border-box;width:100%;min-width:0;min-height:38px}.ah-field input[type=checkbox]{width:20px;align-self:start}.ah-days{display:flex;flex-wrap:wrap;gap:14px;margin-top:16px}.ah-item{display:grid;grid-template-columns:minmax(0,2fr) minmax(0,1.3fr) minmax(85px,1fr) minmax(100px,1fr) 40px;gap:10px;margin-bottom:12px;align-items:end}.ah-item button{min-height:38px}.ah-preview{white-space:pre-wrap;overflow-wrap:anywhere;line-height:1.55}.ah-actions{display:flex;gap:12px;flex-wrap:wrap}.animal-hunt-editor p{color:#aebbc7;line-height:1.5}@media(max-width:650px){.ah-item{grid-template-columns:minmax(0,1fr) 90px}.ah-item .ah-field:first-child{grid-column:1/-1}.animal-hunt-editor section{padding:12px}}</style>
    <section><h3>Охота на животных</h3><p>Любой игрок получает весь набор за каждое убийство выбранного животного в часы ивента. Награда отправляется автоматически к его персонажу.</p><div class="ah-grid">${field('Ивент включён','Enabled','checkbox')}<label class="ah-field"><span>На кого охота</span><select data-ah-key="Animal">${species.map((s,i)=>`<option value="${s}" ${draft.Animal===s?'selected':''}>${names[i]}</option>`).join('')}</select></label></div></section>
    <section><h3>Когда работает ивент</h3><div class="ah-grid">${field('Начало','StartTime','time')}${field('Окончание','EndTime','time')}${field('Смещение от UTC, минуты','UtcOffsetMinutes','number','min="-720" max="840" step="15"')}</div><p>240 минут — Самара (UTC+4), 180 — Москва (UTC+3). При переходе через полночь день выбирается по началу ивента.</p><div class="ah-days">${['Пн','Вт','Ср','Чт','Пт','Сб','Вс'].map((d,i)=>`<label><input type="checkbox" data-ah-day="${i+1}" ${(draft.Days||[]).includes(i+1)?'checked':''}> ${d}</label>`).join('')}</div></section>
    <section><h3>Награда за одно убийство</h3><p>Одна строка — один вид предмета: число стопок и единиц в каждой. Размер 0 — обычный из игры. Несколько строк составляют набор; победитель получает все позиции.</p><div>${(draft.Items||[]).map((item,i)=>`<div class="ah-item"><label class="ah-field"><span>Предмет из каталога или игровой ID</span><input data-ah-item="${i}" data-ah-prop="ItemId" list="itemCatalog" value="${esc(item.ItemId)}" autocomplete="off"></label><label class="ah-field"><span>Название в объявлении</span><input data-ah-item="${i}" data-ah-prop="Name" value="${esc(item.Name||'')}" placeholder="Необязательно"></label><label class="ah-field"><span>Количество стопок</span><input type="number" min="1" max="100" step="1" data-ah-item="${i}" data-ah-prop="Quantity" value="${esc(item.Quantity)}"></label><label class="ah-field"><span>${typeof starterStackText==='function'?esc(starterStackText(1)):'Единиц в стопке'}</span><input type="number" min="0" max="2147483647" step="1" data-ah-item="${i}" data-ah-prop="StackCount" value="${esc(item.StackCount??0)}" title="0 — размер из игры; например 100 монет в каждой стопке"></label><button type="button" data-ah-remove="${i}" aria-label="Удалить предмет ${i+1}">×</button></div>`).join('')}</div><button type="button" data-ah-add ${draft.Items.length>=100?'disabled':''}>+ Добавить предмет</button></section>
    <section><h3>Оповещения всем игрокам</h3><div class="ah-grid">${field('Объявлять начало','AnnounceStart','checkbox')}${field('Объявлять завершение','AnnounceEnd','checkbox')}${field('Напоминать каждые N минут (0 — без повторов)','ReminderMinutes','number','min="0" max="1440"')}</div><p>В объявлении будут вид животного и весь состав награды.</p><div data-ah-preview class="ah-preview"></div></section>
    <div class="ah-actions"><button type="button" class="btn primary" data-ah-save>Сохранить настройки</button><button type="button" class="btn" data-ah-status>Проверить состояние</button></div><div role="status" data-ah-result>Изменения применятся после сохранения.</div>`;preview();
  }
  root.addEventListener('input',event=>{
   const el=event.target;if(el.dataset.ahKey){draft[el.dataset.ahKey]=el.type==='checkbox'?el.checked:el.type==='number'?(el.value===''?null:Number(el.value)):el.value;}
   else if(el.dataset.ahDay){const day=Number(el.dataset.ahDay);draft.Days=(draft.Days||[]).filter(n=>n!==day);if(el.checked)draft.Days.push(day);draft.Days.sort((a,b)=>a-b);}
   else if(el.dataset.ahItem!==undefined){const item=draft.Items[Number(el.dataset.ahItem)];item[el.dataset.ahProp]=el.type==='number'?(el.value===''?null:Number(el.value)):el.value;}
   else return;commit();
  });
  root.addEventListener('click',async event=>{
   const button=event.target.closest('button');if(!button||button.disabled)return;
   if(button.hasAttribute('data-ah-add')){draft.Items.push({ItemId:'',Quantity:1});commit();render();return;}
   if(button.dataset.ahRemove!==undefined){draft.Items.splice(Number(button.dataset.ahRemove),1);commit();render();return;}
   const box=root.querySelector('[data-ah-result]'),ticket=++generation;button.disabled=true;
   try{
    if(button.hasAttribute('data-ah-save')){validate(draft);if(!options.save)fail('Используй общую кнопку сохранения панели.');const result=await options.save();if(current()&&ticket===generation)box.textContent=result.message||'Настройки сохранены.';}
    else if(button.hasAttribute('data-ah-status')){
     const response=await options.status();if(!current()||ticket!==generation)return;
     const first=response?.data||response||{},started=performance.now();
     box.textContent='Проверяю обновление состояния сервера…';
     await new Promise(resolve=>setTimeout(resolve,6500));if(!current()||ticket!==generation)return;
     const next=await options.status();if(!current()||ticket!==generation)return;
     const s=next?.data||next||{},fresh=statusProgress(first,s,(performance.now()-started)/1000);
     const labels={disabled:'Ивент выключен',ready:s.active?'Охота идёт':'Ожидание времени начала',waiting_source:'Ожидание источника убийств',error:'Ошибка модуля'};
     box.textContent=fresh?`${labels[s.status]||'Состояние неизвестно'}${s.error?': '+s.error:''}`:'Свежего состояния нет. Проверь установку модуля и связь с сервером.';
    }
   }catch(error){if(current()&&ticket===generation)box.textContent=error.message;}finally{if(current()&&ticket===generation)button.disabled=false;}
  });render();
 }
 global.AnimalHuntEditor={validate,mount,species,names,statusProgress};
})(globalThis);

/* Animal hunt v3: personal counters, one durable winner per event run. */
(function(global){
 'use strict';
 const legacy=global.AnimalHuntEditor,copy=x=>JSON.parse(JSON.stringify(x));
 const esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const oldDefaults={StartMessage:'Началась охота «{event}»! Цель: {animal}. Награда за каждое убийство: {reward}. Участвуют все игроки.',EndMessage:'Охота «{event}» завершена. Цель: {animal}.',WinnerMessage:'{player} получил награду за охоту «{event}»: {reward}.',ReminderMessage:'Продолжается охота «{event}». Цель: {animal}. Награда: {reward}.'};
 const previousWinner='{player} победил в охоте «{event}»! Награда передана на выдачу: {reward}.';
 const previousEnd='Охота «{event}» завершена. Цель: {animal} × {target}.';
 const defaults={StartMessage:'Началась охота «{event}»! Первый игрок, убивший {target} животных вида «{animal}», забирает единственный приз: {reward}.',EndMessage:'Охота «{event}» завершена. {result} Цель: {animal} × {target}.',WinnerMessage:'Охота «{event}» завершена! Победитель: {player}. Убито: {animal} × {target}. Единственный приз: {reward}. Награда отправлена победителю.',ReminderMessage:'Охота «{event}»: убей {target} животных вида «{animal}» первым. Единственный приз: {reward}.'};
 const error=message=>{throw Error(message);};
 const bytes=x=>new TextEncoder().encode(x).length;
 const token=()=>typeof crypto.randomUUID==='function'?crypto.randomUUID():Array.from(crypto.getRandomValues(new Uint8Array(24)),n=>n.toString(16).padStart(2,'0')).join('');
 function normalize(config){
  const c=copy(config),events=c.Events??[{...c,Id:'legacy',Name:'Охота на животных'}];
  return {...c,Version:4,Events:events.map(e=>{const out={ScheduleEnabled:true,AnnounceWinner:true,TargetKills:1,AnimalMode:'fixed',ScheduleMode:'window',IntervalMinutes:30,RoundMinutes:15,...defaults,...e};for(const key of Object.keys(defaults))if(out[key]===oldDefaults[key]||(key==='WinnerMessage'&&out[key]===previousWinner)||(key==='EndMessage'&&out[key]===previousEnd))out[key]=defaults[key];return out;})};
 }
 function template(value){
  if(typeof value!=='string'||!value||bytes(value)>1200||/[\x00-\x1f\x7f]/.test(value))error('Сообщение: от 1 до 1200 байт, без переноса строк.');
  const rest=value.replace(/\{([a-z]+)\}/g,(_,key)=>{if(!['event','animal','player','reward','target','result'].includes(key))error('Неизвестная подстановка: '+key);return '';});
  if(/[{}]/.test(rest))error('Проверь скобки и подстановки сообщения.');
 }
 function validate(c){
  if(c?.Events===undefined)return legacy.validate(c);
  if(![2,3,4].includes(c.Version)||typeof c.Enabled!=='boolean'||!Array.isArray(c.Events)||c.Events.length>20)error('Проверь список ивентов: максимум 20.');
  if(c.Enabled&&!c.Events.length)error('Добавь хотя бы один ивент.');
  const seen=new Set();
  for(const e of c.Events){
   legacy.validate(e);
   if(!Number.isInteger(e.TargetKills??1)||(e.TargetKills??1)<1||(e.TargetKills??1)>1000)error('Личная цель: от 1 до 1000 животных.');
   if(!['fixed','random'].includes(e.AnimalMode??'fixed')||!['window','interval'].includes(e.ScheduleMode??'window'))error('Проверь режим животного и расписания.');
   for(const [key,fallback]of[['IntervalMinutes',30],['RoundMinutes',15]])if(!Number.isInteger(e[key]??fallback)||(e[key]??fallback)<1||(e[key]??fallback)>1440)error('Интервал и длительность: от 1 до 1440 минут.');
   if(e.ScheduleMode==='interval'&&(e.RoundMinutes??15)>(e.IntervalMinutes??30))error('Длительность раунда не должна превышать интервал запусков.');
   if(typeof e.Id!=='string'||!/^[A-Za-z0-9_-]{1,64}$/.test(e.Id)||seen.has(e.Id))error('Некорректный или повторяющийся ID ивента.');seen.add(e.Id);
   if(typeof e.Name!=='string'||!e.Name.trim()||bytes(e.Name)>160||/[\x00-\x1f\x7f]/.test(e.Name))error('Название ивента: до 160 байт.');
   if(typeof e.ScheduleEnabled!=='boolean'||typeof e.AnnounceWinner!=='boolean')error('Проверь расписание и оповещения.');
   Object.keys(defaults).forEach(key=>template(e[key]));
   if(e.Control){const r=e.Control;if(!/^[A-Za-z0-9_-]{1,64}$/.test(r.Token)||!['start','stop','repeat'].includes(r.Action)||(r.Action==='repeat'&&e.ScheduleMode!=='interval')||!Number.isInteger(r.DurationMinutes)||r.DurationMinutes<1||r.DurationMinutes>1440)error('Проверь команду запуска: от 1 до 1440 минут.');}
  }return c;
 }
 function mountV2(host,config,onChange,options,initial){
  let draft=normalize(config),selected=draft.Events[0]?.Id,duration=60,generation=0,last=initial,lastAt=performance.now();
  const root=document.createElement('div');root.className='animal-hunt-editor ah-v2';host.replaceChildren(root);
  const current=()=>root.isConnected&&(!options.isCurrent||options.isCurrent());
  const event=()=>draft.Events.find(e=>e.Id===selected);
  const commit=()=>{onChange(copy(draft));const box=root.querySelector('[data-ah-result]');if(box)box.textContent='Есть несохранённые изменения.';};
  const statusText=e=>{
   const s=(Array.isArray(last?.events)?last.events:[]).find(row=>row.id===e.Id);if(!s)return 'Состояние ещё не получено';
   const age=Math.max(0,Math.floor((performance.now()-lastAt)/1000)),stale=age>30?' · Снимок устарел — проверь состояние':'';
   const kill=last?.lastKill,result=kill?.results?.find(x=>x.eventId===e.Id);
   const reasons={module_disabled:'модуль выключен',event_disabled:'ивент выключен',unconfirmed_killer:'убийца не подтверждён',outside_window:'вне времени ивента',target_not_selected:'цель ещё не выбрана',target_unavailable:'недоступная цель',already_won:'победитель уже определён',before_config_change:'убийство до изменения настроек',wrong_animal:'другой вид животного',eligible:'вид и время подходят'};
   const progress=kill?.progress?.find(x=>x.eventId===e.Id);
   const receipt=result?` · Последнее убийство: ${kill.animalName||kill.animal||'неизвестный вид'} — ${kill.status==='ignored'?(result.reason==='eligible'?(kill.detail||'не засчитано'):reasons[result.reason]||result.reason):kill.status==='dispatch_accepted'?'выдача принята сервером':['partial','uncertain','not_dispatched'].includes(kill.status)?'выдача требует проверки':progress?`засчитано ${progress.kills}/${progress.target}`:kill.status}${result.reason==='wrong_animal'&&result.targetName?' (цель: '+result.targetName+')':''}`:'';
   const broadcast=last?.lastBroadcast?.eventId===e.Id&&last.lastBroadcast.status==='failed'?' · Общее объявление не отправлено; проверь журнал':'';
   const next=(s.nextStart?` · следующий раунд через ${Math.max(0,Math.ceil((s.nextStart-last.updated-age)/60))} мин`:'')+receipt+broadcast;
   if(s.blockedReason)return `${s.blockedReason}${stale}`;
   if(s.winner){const outcome=s.winner.status==='dispatch_accepted'?'выдача принята сервером':'выдача требует проверки';return `Победитель: ${s.winner.name} · цель ${s.targetKills} · ${outcome}. Охота завершена.${next}${stale}`;}
   if(!s.active)return `${!s.enabled?'Выключен':'Сейчас не идёт'}${next}${stale}`;
   const seconds=Math.max(0,Math.ceil(s.ends-last.updated-age));
   if(!seconds)return 'Время по последнему снимку истекло. Нажми «Проверить состояние» для подтверждения завершения.';
   return `${s.mode==='manual'?'Запущен вручную':'Идёт по расписанию'}${s.animalName?' · цель: '+s.animalName:''} · осталось ${Math.floor(seconds/60)} мин ${seconds%60} с · лучший личный счёт ${s.leadingKills||0}/${s.targetKills||1} · участников ${s.participants||0}${next}${stale}`;
  };
  const field=(e,label,key,type='text',extra='')=>`<label class="ah-field"><span>${label}</span><input data-ah-key="${key}" type="${type}" ${extra} ${type==='checkbox'?(e[key]?'checked':''):`value="${esc(e[key])}"`}></label>`;
  function preview(e,key){return e[key].replace(/\{(event|animal|player|reward|target|result)\}/g,(_,k)=>({event:e.Name,animal:e.AnimalMode==='random'?'случайно выбранное животное':legacy.names[legacy.species.indexOf(e.Animal)],player:'Имя игрока',target:e.TargetKills,result:'Время вышло. Победителя нет.',reward:e.Items.map(i=>`${i.Name||i.ItemId||'предмет'} × ${i.Quantity}${i.StackCount>0?` (по ${i.StackCount} в стопке)`:''}`).join('; ')||'награда ещё не задана'})[k]);}
  const select=(e,label,key,values)=>`<label class="ah-field"><span>${label}</span><select data-ah-key="${key}">${values.map(([value,name])=>`<option value="${value}" ${e[key]===value?'selected':''}>${name}</option>`).join('')}</select></label>`;
  function schedule(e){return `<section><h3>Запуски и выбор животного</h3><div class="ah-grid">${select(e,'Животное','AnimalMode',[['fixed','Заданный вид'],['random','Случайный вид в каждом раунде']])}${select(e,'Повторение','ScheduleMode',[['window','По дням и времени'],['interval','Каждые N минут']])}${field(e,'Автоматические запуски включены','ScheduleEnabled','checkbox')}</div>${e.AnimalMode==='random'?`<p>При старте сервер выбирает один из ${legacy.species.length} поддерживаемых видов и объявляет его игрокам. До следующего раунда цель не меняется. Повтор того же вида возможен.</p>`:''}${e.ScheduleMode==='interval'?`<div class="ah-grid">${field(e,'Новый раунд каждые, минут','IntervalMinutes','number','min="1" max="1440"')}${field(e,'Длительность раунда, минут','RoundMinutes','number','min="1" max="1440"')}</div><p>Первый раунд начинается после включения и сохранения. Интервал считается от начала раунда: ранняя победа не ускоряет следующий. Пропущенные при выключенном сервере раунды не воспроизводятся. Этот режим работает круглосуточно.</p><button type="button" class="btn primary" data-ah-repeat>Запустить повторы сейчас</button>`:`<div class="ah-grid">${field(e,'Начало','StartTime','time')}${field(e,'Окончание','EndTime','time')}${field(e,'Смещение от UTC, минуты','UtcOffsetMinutes','number','min="-720" max="840" step="15"')}</div><p>240 — Самара (UTC+4), 180 — Москва (UTC+3). Ночной интервал относится ко дню начала.</p><div class="ah-days">${['Пн','Вт','Ср','Чт','Пт','Сб','Вс'].map((day,i)=>`<label><input type="checkbox" data-ah-day="${i+1}" ${e.Days.includes(i+1)?'checked':''}> ${day}</label>`).join('')}</div>`}</section>`;}
  function previews(){const e=event();if(!e)return;for(const key of Object.keys(defaults)){const node=root.querySelector(`[data-ah-preview="${key}"]`);if(node)node.textContent=preview(e,key);}}
  function render(){
   const e=event();
   root.innerHTML=`<style>.ah-v2{display:grid;gap:16px;min-width:0}.ah-v2 section{padding:16px;border:1px solid #3b4650;border-radius:10px;min-width:0}.ah-v2 h3{margin:0 0 12px}.ah-v2 p{color:#b4c1cc;line-height:1.55}.ah-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:14px}.ah-field{display:flex;flex-direction:column;gap:6px;min-width:0}.ah-v2 input,.ah-v2 select,.ah-v2 textarea{box-sizing:border-box;width:100%;min-width:0;min-height:40px}.ah-v2 input[type=checkbox]{width:22px;align-self:start}.ah-v2 textarea{resize:vertical;min-height:76px}.ah-actions,.ah-days{display:flex;gap:12px;flex-wrap:wrap;align-items:end}.ah-days{margin-top:16px}.ah-days input{width:22px;min-height:22px}.ah-item{display:grid;grid-template-columns:minmax(0,2fr) minmax(0,1.3fr) minmax(85px,1fr) minmax(100px,1fr) 40px;gap:10px;margin-bottom:12px;align-items:end}.ah-preview{overflow-wrap:anywhere;line-height:1.5;margin:8px 0 16px}.ah-v2 button{min-height:38px}.ah-event-status{padding:10px 0;color:#d4e4dc}@media(max-width:650px){.ah-item{grid-template-columns:minmax(0,1fr) 90px}.ah-item .ah-field:first-child{grid-column:1/-1}.ah-v2 section{padding:12px}.ah-actions>label{flex:1 1 100%}}</style>
   <section><h3>Ивенты охоты</h3><div class="ah-actions"><label class="ah-field"><span>Модуль включён</span><input type="checkbox" data-ah-module ${draft.Enabled?'checked':''}></label><label class="ah-field ah-event-picker"><span>Выбрать ивент (${draft.Events.length}/20)</span><select data-ah-select aria-label="Выбрать ивент">${draft.Events.map(x=>`<option value="${esc(x.Id)}" ${x.Id===selected?'selected':''}>${esc(x.Name)}${x.Enabled?'':' · выключен'}</option>`).join('')}</select></label><button type="button" data-ah-new ${draft.Events.length>=20?'disabled':''}>+ Добавить ивент</button>${e?'<button type="button" data-ah-delete>Удалить ивент</button>':''}</div><p>Участвовать может любой игрок. У каждого свой счётчик. Первый, кто выполнит личную цель, забирает единственный набор и завершает этот ивент. У разных ивентов отдельные цели и призы.</p></section>
   ${e?`<section><h3>Настройки выбранного ивента</h3><div class="ah-grid">${field(e,'Название ивента','Name')}${field(e,'Ивент включён','Enabled','checkbox')}<label class="ah-field"><span>На кого охота</span><select data-ah-key="Animal">${legacy.species.map((s,i)=>`<option value="${s}" ${e.Animal===s?'selected':''}>${legacy.names[i]}</option>`).join('')}</select></label>${field(e,'Личная цель: убить животных','TargetKills','number','min="1" max="1000" step="1"')}</div><p>Например: 1 медведь — приз первому убившему медведя; 3 медведя — первому игроку с тремя убийствами. Изменять цель или набор нужно перед новым запуском.</p><div class="ah-event-status" data-ah-current>${esc(statusText(e))}</div><div class="ah-actions"><label class="ah-field"><span>Ручной запуск, минут</span><input data-ah-duration type="number" min="1" max="1440" value="${duration}"></label><button type="button" class="btn primary" data-ah-start>Запустить сейчас</button><button type="button" class="btn" data-ah-stop>Остановить сейчас</button></div><p>Ручной запуск сохраняет форму, включает ивент и отключает его расписание. Он завершится по таймеру или при появлении победителя. Для повторов включи расписание отдельно. Остановка сохраняет форму и прерывает текущий запуск.</p></section>
   ${schedule(e)}
   <section><h3>Единственный приз победителю</h3><p>Одна строка — один вид предмета: число стопок и единиц в каждой. Размер 0 — обычный из игры. Весь набор получает только первый игрок, выполнивший личную цель. За промежуточные убийства предметы не выдаются.</p>${e.Items.map((item,i)=>`<div class="ah-item"><label class="ah-field"><span>Предмет из каталога или игровой ID</span><input data-ah-item="${i}" data-ah-prop="ItemId" list="itemCatalog" value="${esc(item.ItemId)}"></label><label class="ah-field"><span>Название в сообщениях</span><input data-ah-item="${i}" data-ah-prop="Name" value="${esc(item.Name||'')}"></label><label class="ah-field"><span>Количество стопок</span><input type="number" min="1" max="100" data-ah-item="${i}" data-ah-prop="Quantity" value="${esc(item.Quantity)}"></label><label class="ah-field"><span>${typeof starterStackText==='function'?esc(starterStackText(1)):'Единиц в стопке'}</span><input type="number" min="0" max="2147483647" step="1" data-ah-item="${i}" data-ah-prop="StackCount" value="${esc(item.StackCount??0)}" title="0 — размер из игры; например 100 монет в каждой стопке"></label><button type="button" data-ah-remove="${i}" aria-label="Удалить предмет ${i+1}">×</button></div>`).join('')}<button type="button" data-ah-add ${e.Items.length>=100?'disabled':''}>+ Добавить предмет</button></section>
   <section><h3>Сообщения всем игрокам</h3><p>Подстановки: <code>{event}</code> — название, <code>{animal}</code> — животное, <code>{target}</code> — личная цель, <code>{player}</code> — победитель, <code>{reward}</code> — весь набор. Объявление о награде отправляется после успешной обработки команд выдачи; частичная или неопределённая выдача требует проверки.</p><div class="ah-grid">${field(e,'Объявлять начало','AnnounceStart','checkbox')}${field(e,'Объявлять завершение','AnnounceEnd','checkbox')}${field(e,'Объявлять победителя','AnnounceWinner','checkbox')}${field(e,'Напоминать каждые N минут (0 — без повторов)','ReminderMinutes','number','min="0" max="1440"')}</div>${Object.entries({StartMessage:'Сообщение о начале',EndMessage:'Сообщение о завершении',WinnerMessage:'Сообщение о победителе',ReminderMessage:'Напоминание'}).map(([key,label])=>`<label class="ah-field"><span>${label}</span><textarea data-ah-key="${key}">${esc(e[key])}</textarea></label><div class="ah-preview" data-ah-preview="${key}"></div>`).join('')}</section>`:''}
   <div class="ah-actions"><button type="button" class="btn primary" data-ah-save>Сохранить все ивенты</button><button type="button" class="btn" data-ah-status>Проверить состояние</button></div><div role="status" data-ah-result>Изменения применятся после сохранения.</div>`;previews();
   if(e)root.querySelector('[data-ah-key="Animal"]').closest('label').style.display=e.AnimalMode==='random'?'none':'';
   if(e){const help=document.createElement('p');help.textContent='Подстановка {result} в сообщении о завершении сообщает: время вышло без победителя, ивент остановлен или победитель уже определён.';root.querySelector('[data-ah-key="EndMessage"]').closest('label').before(help);}
   // The panel theme changes button borders on hover. Keep layout geometry
   // fixed so a pointer at an edge cannot repeatedly move the whole form.
   const geometry=document.createElement('style');geometry.textContent='@layer midway-hidden{.animal-hunt-editor.ah-v2 button{box-sizing:border-box!important;border-width:1px!important;border-style:solid!important;transform:none!important}}';root.prepend(geometry);
  }
  root.addEventListener('input',ev=>{const el=ev.target,e=event();
   if(el.hasAttribute('data-ah-duration')){duration=Number(el.value);return;}
   if(el.hasAttribute('data-ah-module'))draft.Enabled=el.checked;
   else if(el.dataset.ahKey&&e)e[el.dataset.ahKey]=el.type==='checkbox'?el.checked:el.type==='number'?(el.value===''?null:Number(el.value)):el.value;
   else if(el.dataset.ahDay&&e){const day=Number(el.dataset.ahDay);e.Days=e.Days.filter(x=>x!==day);if(el.checked)e.Days.push(day);e.Days.sort((a,b)=>a-b);}
   else if(el.dataset.ahItem!==undefined&&e){e.Items[Number(el.dataset.ahItem)][el.dataset.ahProp]=el.type==='number'?Number(el.value):el.value;}
   else return;commit();previews();
   if(['AnimalMode','ScheduleMode'].includes(el.dataset.ahKey)){if(e.ScheduleMode!=='interval'&&e.Control?.Action==='repeat'){delete e.Control;commit();}generation++;render();return;}
   if(['Name','Enabled'].includes(el.dataset.ahKey)){const option=root.querySelector('[data-ah-select]').selectedOptions[0];if(option)option.textContent=e.Name+(e.Enabled?'':' · выключен');}
  });
  root.addEventListener('change',ev=>{if(ev.target.hasAttribute('data-ah-select')){selected=ev.target.value;generation++;render();}});
  async function refresh(){const first=await options.status(),started=performance.now();await new Promise(r=>setTimeout(r,6500));if(!current())return null;const second=await options.status();const a=first?.data||first,b=second?.data||second;if(!legacy.statusProgress(a,b,(performance.now()-started)/1000)||b.version!==4)error('Свежее состояние случайной охоты не подтверждено.');return b;}
  root.addEventListener('click',async ev=>{
   const button=ev.target.closest('button');if(!button||button.disabled)return;let e=event();
   if(button.hasAttribute('data-ah-new')){const id=token();draft.Events.push({Id:id,Name:'Охота '+(draft.Events.length+1),Enabled:false,ScheduleEnabled:false,Animal:'Bear',TargetKills:1,AnimalMode:'random',ScheduleMode:'interval',IntervalMinutes:30,RoundMinutes:15,Items:[],Days:[1,2,3,4,5,6,7],StartTime:'18:00',EndTime:'19:00',UtcOffsetMinutes:240,AnnounceStart:true,AnnounceEnd:true,AnnounceWinner:true,ReminderMinutes:15,...defaults});selected=id;generation++;commit();render();return;}
   if(button.hasAttribute('data-ah-delete')){draft.Events=draft.Events.filter(x=>x.Id!==selected);selected=draft.Events[0]?.Id;generation++;commit();render();return;}
   if(button.hasAttribute('data-ah-add')){e.Items.push({ItemId:'',Quantity:1});commit();render();return;}
   if(button.dataset.ahRemove!==undefined){e.Items.splice(Number(button.dataset.ahRemove),1);commit();render();return;}
   const ticket=++generation,box=root.querySelector('[data-ah-result]');
   const locks=[...root.querySelectorAll('input,select,textarea,button')].map(node=>[node,node.disabled]);locks.forEach(([node])=>node.disabled=true);
   try{
    let command;
    if(button.hasAttribute('data-ah-start')||button.hasAttribute('data-ah-stop')||button.hasAttribute('data-ah-repeat')){
     const commandDuration=button.hasAttribute('data-ah-repeat')?e.RoundMinutes:duration;
     if(!Number.isInteger(commandDuration)||commandDuration<1||commandDuration>1440)error('Продолжительность: от 1 до 1440 минут.');
     command={Token:token(),Action:button.hasAttribute('data-ah-repeat')?'repeat':button.hasAttribute('data-ah-start')?'start':'stop',DurationMinutes:commandDuration};
     const candidate=copy(draft),target=candidate.Events.find(x=>x.Id===selected);target.Control=command;
     if(command.Action==='start'){target.Enabled=true;target.ScheduleEnabled=false;candidate.Enabled=true;}
     if(command.Action==='repeat'){target.Enabled=true;target.ScheduleEnabled=true;target.ScheduleMode='interval';candidate.Enabled=true;}
     validate(candidate);draft=candidate;e=event();
     root.querySelector('[data-ah-module]').checked=draft.Enabled;root.querySelector('[data-ah-key="Enabled"]').checked=e.Enabled;root.querySelector('[data-ah-key="ScheduleEnabled"]').checked=e.ScheduleEnabled;
     root.querySelector('[data-ah-select]').selectedOptions[0].textContent=e.Name+(e.Enabled?'':' · выключен');
    }
    if(button.hasAttribute('data-ah-save')||command){validate(draft);commit();const response=await options.save();if(!current()||ticket!==generation)return;if(response?.ok===false||response?.success===false)error(response.message||'Настройки не сохранены.');box.textContent=response?.message||'Настройки сохранены.';}
    if(button.hasAttribute('data-ah-status')||command){box.textContent='Проверяю состояние сервера…';const state=await refresh();if(!state||!current()||ticket!==generation)return;last=state;lastAt=performance.now();
     const row=(Array.isArray(state.events)?state.events:[]).find(x=>x.id===selected);box.textContent=state.error?`Ошибка: ${state.error}`:command?(row?.controlToken===command.Token?(command.Action==='stop'?(row.active===false?'Ивент остановлен.':'Остановка пока не подтверждена. Проверьте состояние охоты.'):row.active?(command.Action==='repeat'?'Повторы включены, первый раунд запущен.':'Ивент запущен.'):'Запрос принят, но ивент не активен. Проверь источник убийств.'):'Команда сохранена, подтверждение сервера ещё не получено.'):(state.status==='disabled'?'Модуль выключен.':e?statusText(e):'Состояние обновлено.');
     const badge=root.querySelector('[data-ah-current]');if(badge&&e)badge.textContent=statusText(e);
    }
   }catch(err){if(current()&&ticket===generation)box.textContent=err.message;}finally{if(current()&&ticket===generation)locks.forEach(([node,disabled])=>node.disabled=disabled);}
  });render();
  const ticker=setInterval(()=>{if(!current()){clearInterval(ticker);return;}const badge=root.querySelector('[data-ah-current]'),e=event();if(badge&&e){const text=statusText(e);if(badge.textContent!==text)badge.textContent=text;}},1000);
 }
 function mount(host,config,onChange,options={}){
  const placeholder=document.createElement('div');placeholder.textContent='Проверяю версию модуля на сервере…';host.replaceChildren(placeholder);
  const current=()=>placeholder.isConnected&&(!options.isCurrent||options.isCurrent());
  (async()=>{try{
   const response=await options.status();if(!current())return;const first=response?.data||response;
   if(first?.version!==4)throw Error('Обновление случайной охоты с повторением ожидает планового рестарта. На сервере пока прежняя версия; новые настройки станут доступны после активации.');
   const started=performance.now();await new Promise(r=>setTimeout(r,6500));if(!current())return;
   const next=await options.status();if(!current())return;const second=next?.data||next;
   if(second?.version!==4||!legacy.statusProgress(first,second,(performance.now()-started)/1000))throw Error('Не удалось подтвердить свежую версию модуля. Перечитай настройки после восстановления связи.');
   mountV2(host,config,onChange,options,second);
  }catch(err){if(current())placeholder.textContent=err.message;}})();
 }
 global.AnimalHuntEditor={...legacy,validate,mount,normalize,template,templates:defaults};
})(globalThis);
