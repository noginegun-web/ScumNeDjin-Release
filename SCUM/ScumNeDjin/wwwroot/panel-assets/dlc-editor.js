(function(root) {
  'use strict';
  const clone = value => JSON.parse(JSON.stringify(value));
  const field = (row, names, fallback) => {
    for (const name of names) if (row[name] !== undefined) return row[name];
    return fallback;
  };
  function normalize(input) {
    const config = clone(input || {}), rows = [];
    const add = row => {
      if (typeof row === 'string') rows.push({Enabled:true,Name:'',Command:row});
      else if (row && typeof row === 'object' && !Array.isArray(row)) rows.push({...row,
        Enabled:field(row,['Enabled','enabled','Active','active'],true) !== false,
        Name:field(row,['Name','name'],''),
        Command:field(row,['Command','command','CommandText','commandText','Value','value','Template','template'],'')});
      else throw Error('Список DLC содержит неподдерживаемую строку. Исправьте её в JSON.');
    };
    const authoritative = config.CommandsAuthoritative === true;
    for (const key of authoritative ? ['Commands'] : ['Commands','commands','AdminCommands','adminCommands']) {
      if (config[key] != null && !Array.isArray(config[key])) throw Error('Поле '+key+' должно быть массивом.');
      for (const row of config[key] || []) add(row);
    }
    if (!authoritative) {
      const text = field(config,['CommandsText','commandsText','AdminCommandsText','adminCommandsText'],'');
      for (const command of String(text).split(/[\r\n;]+/).map(s=>s.trim()).filter(Boolean)) add(command);
      if (!rows.some(row=>row.Enabled && row.Command.trim())) {
        // Keep disabled/custom rows and materialize the legacy Versions fallback.
        const versions = [...new Set(['Versions','versions','DeluxeVersions','deluxeVersions']
          .flatMap(key=>Array.isArray(config[key]) ? config[key] : []).filter(v=>Number.isInteger(v) && v>0))].sort((a,b)=>a-b);
        const template = field(config,['CommandTemplate','commandTemplate'],'SetDeluxeVersion {version}');
        for (const version of versions.length ? versions : Array.from({length:21},(_,i)=>i+1))
          add(String(template).replaceAll('{version}',String(version)).replaceAll('{Version}',String(version)));
      }
    }
    config.Commands = rows;
    config.CommandsAuthoritative = true;
    config.MaxCommands = field(config,['MaxCommands','maxCommands'],64);
    config.CommandDelayMs = field(config,['CommandDelayMs','commandDelayMs','InterCommandDelayMs','interCommandDelayMs'],1200);
    return config;
  }
  function validate(config) {
    if (!config || !Array.isArray(config.Commands) || config.Commands.length>128) throw Error('В списке DLC допускается до 128 строк.');
    if (!Number.isInteger(config.MaxCommands) || config.MaxCommands<1 || config.MaxCommands>128) throw Error('Лимит команд: целое число от 1 до 128.');
    if (!Number.isInteger(config.CommandDelayMs) || config.CommandDelayMs<0 || config.CommandDelayMs>10000) throw Error('Пауза: целое число от 0 до 10000 мс.');
    const seen = new Set();
    for (const row of config.Commands) {
      if (typeof row.Enabled!=='boolean' || typeof row.Command!=='string' || !row.Command.trim() ||
          row.Command.length>300 || /[\x00-\x1f;]/.test(row.Command) ||
          typeof row.Name!=='string' || row.Name.length>120) throw Error('У каждой строки должны быть название до 120 символов и одна непустая команда до 300 символов.');
      const command=row.Command.trim().replace(/^#\s*/,'').replace(/\s+/g,' ');
      if (/^SetDeluxeVersion\b/i.test(command) && !/^SetDeluxeVersion [1-9]\d{0,9}$/i.test(command))
        throw Error('Для DLC укажите SetDeluxeVersion и положительный целый номер.');
      if (row.Enabled && seen.has(command.toLowerCase())) throw Error('Активная команда повторяется: '+command);
      if (row.Enabled) seen.add(command.toLowerCase());
    }
    if (seen.size>config.MaxCommands) throw Error('Активных DLC больше лимита команд. Увеличьте лимит, чтобы список не обрезался.');
    return config;
  }
  const flushers = new WeakMap();
  function mount(host,input,changed,options={}) {
    const config=normalize(input);
    host.replaceChildren();
    const editor=document.createElement('div');editor.className='dlc-editor';host.append(editor);
    const el=(tag,text)=>{const node=document.createElement(tag);if(text!=null)node.textContent=text;return node;};
    const button=(text,fn)=>{const b=el('button',text);b.type='button';b.className='mini-action';b.onclick=fn;return b;};
    const notify=()=>{changed(config);status.textContent='Есть несохранённые изменения.';};
    const bind=(parent,label,value,type,change)=>{
      const row=el('label'),caption=el('span',label),control=el('input');control.type=type;control.setAttribute('aria-label',label);
      if(type==='checkbox')control.checked=value;else control.value=value??'';
      control.oninput=()=>{change(type==='checkbox'?control.checked:type==='number'?Number(control.value):control.value);notify();};
      row.append(caption,control);parent.append(row);return control;
    };
    editor.append(el('h3','DLC: список команд'));
    editor.append(el('p','Добавляйте номер DLC из документации обновления игры. Сохранение списка не проверяет поддержку этого номера сервером.'));
    const settings=el('div');settings.className='dlc-settings';editor.append(settings);
    const status=el('p','Настройки загружены.');status.setAttribute('role','status');
    bind(settings,'Модуль DLC включён',field(config,['Enabled','enabled'],true),'checkbox',v=>config.Enabled=v);
    bind(settings,'Лимит команд за выдачу',config.MaxCommands,'number',v=>config.MaxCommands=v);
    bind(settings,'Пауза между командами, мс',config.CommandDelayMs,'number',v=>config.CommandDelayMs=v);
    const list=el('div');list.className='dlc-list';editor.append(list);
    function renderRows() {
      list.replaceChildren();
      config.Commands.forEach((row,i)=>{
        const card=el('section');card.className='dlc-row';
        bind(card,'DLC '+(i+1)+' включён',row.Enabled,'checkbox',v=>row.Enabled=v);
        bind(card,'Название DLC '+(i+1),row.Name,'text',v=>row.Name=v);
        bind(card,'Команда DLC '+(i+1),row.Command,'text',v=>row.Command=v);
        card.append(button('Удалить DLC '+(i+1),()=>{config.Commands.splice(i,1);renderRows();notify();}));
        list.append(card);
      });
    }
    renderRows();
    const add=el('div');add.className='dlc-add';const number=bind(add,'Номер нового DLC','','number',()=>{});
    number.min='1';number.step='1';
    add.append(button('Добавить DLC',()=>{
      const id=Number(number.value);
      if(!Number.isSafeInteger(id)||id<1||id>2147483647){status.textContent='Введите положительный целый номер DLC.';return;}
      if(config.Commands.some(row=>row.Command.trim().toLowerCase()==='setdeluxeversion '+id)){status.textContent='Этот DLC уже есть в списке.';return;}
      if(config.Commands.length>=128){status.textContent='Достигнут предел: 128 строк.';return;}
      config.Commands.push({Name:'DLC '+id,Enabled:true,Command:'SetDeluxeVersion '+id});
      renderRows();notify();number.value='';
    }));editor.append(add);
    const flush=()=>{validate(config);config.Versions=config.Commands.filter(row=>row.Enabled)
      .map(row=>/^#?\s*SetDeluxeVersion\s+([1-9]\d*)\s*$/i.exec(row.Command))
      .filter(Boolean).map(match=>Number(match[1]));changed(config);return config;};
    flushers.set(host,flush);
    let busy=false;
    const save=button('Сохранить DLC',async()=>{
      if(busy)return;
      busy=true;save.disabled=true;
      try {flush();await options.save();(host.querySelector('[role="status"]') || status).textContent='Сохранено и перечитано с сервера.';}
      catch(error){status.textContent=error.message;}
      finally{busy=false;save.disabled=false;}
    });
    editor.append(save,status);
  }
  const api={normalize,validate,mount,flush:host=>flushers.get(host)?.()};
  root.DlcEditor=api;
  if(typeof module!=='undefined')module.exports=api;
})(globalThis);
