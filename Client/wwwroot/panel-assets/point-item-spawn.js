/* Named coordinate groups. Changes remain drafts until the panel's Save succeeds. */
(function (global) {
  'use strict';
  const clone = value => JSON.parse(JSON.stringify(value));
  const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const fail = message => { throw new Error(message); };
  const keys = (o, expected) => {
    if (!o || typeof o !== 'object' || Array.isArray(o) || Object.keys(o).some(k => !expected.includes(k)) || expected.some(k => !(k in o))) fail('Неизвестные или отсутствующие поля настроек спавна.');
  };
  function validate(config) {
    keys(config, ['Enabled','Rules']);
    if (typeof config.Enabled !== 'boolean' || !Array.isArray(config.Rules) || config.Rules.length > 64) fail('Проверьте переключатель модуля и список точек (до 64).');
    const ids = new Set();
    const integer = (value, min, max, label) => { if (!Number.isInteger(value) || value < min || value > max) fail(label); };
    config.Rules.forEach((r, n) => {
      const prefix = `Точка ${n + 1}: `;
      keys(r, ['Id','Name','Enabled','IntervalMinutes','MinOnlinePlayers','Positions','Items']);
      if (typeof r.Id !== 'string' || !/^[a-zA-Z0-9_-]{1,64}$/.test(r.Id) || ids.has(r.Id)) fail(prefix + 'некорректный или повторяющийся ID.');
      ids.add(r.Id);
      if (typeof r.Name !== 'string' || !r.Name.trim() || new TextEncoder().encode(r.Name).length > 120 || /[\r\n\t\0]/.test(r.Name)) fail(prefix + 'укажите короткое название.');
      if (typeof r.Enabled !== 'boolean') fail(prefix + 'неверный переключатель.');
      integer(r.IntervalMinutes, 1, 43200, prefix + 'интервал — от 1 до 43200 минут.');
      integer(r.MinOnlinePlayers, 0, 1000, prefix + 'минимальный онлайн — от 0 до 1000.');
      if (!Array.isArray(r.Positions) || !r.Positions.length || r.Positions.length > 100) fail(prefix + 'добавьте от 1 до 100 координат.');
      r.Positions.forEach(p => {
        keys(p, ['X','Y','Z']);
        if (['X','Y','Z'].some(axis => !Number.isFinite(p[axis]) || Math.abs(p[axis]) > 10000000)) fail(prefix + 'заполните X, Y, Z числами.');
      });
      if (!Array.isArray(r.Items) || !r.Items.length || r.Items.length > 30) fail(prefix + 'добавьте от 1 до 30 строк предметов.');
      let total = 0;
      r.Items.forEach(i => {
        keys(i, ['ItemId','Quantity']);
        if (typeof i.ItemId !== 'string' || !/^[a-zA-Z0-9_]{1,160}$/.test(i.ItemId)) fail(prefix + 'нужен игровой ID предмета без пробелов.');
        integer(i.Quantity, 1, 100, prefix + 'количество в строке — от 1 до 100.');total += i.Quantity;
      });
      if (total > 300) fail(prefix + 'суммарно до 300 предметов за запуск.');
    });
    return config;
  }
  function createRule(index = 1) {
    const bytes = global.crypto.getRandomValues(new Uint32Array(4));
    const id = Array.from(bytes, value => value.toString(16).padStart(8,'0')).join('');
    return {Id: 'point-' + id, Name: 'Точка #' + index, Enabled: false, IntervalMinutes: 60, MinOnlinePlayers: 1,
      Positions: [{X: null, Y: null, Z: null}], Items: [{ItemId: '', Quantity: 1}]};
  }
  function mount(host, config, onChange, getStatus) {
    let draft = clone(config), selected = 0;
    const root = document.createElement('section');root.className = 'point-spawn-editor';host.replaceChildren(root);
    let statusGeneration = 0;
    const commit = () => onChange(clone(draft));
    const field = (label, path, value, options = '') => `<label>${label}<input data-ps-path="${path}" value="${esc(value)}" ${options}></label>`;
    function render() {
      statusGeneration++;
      const r = draft.Rules[selected];
      root.innerHTML = `<div class="ps-intro"><div><span class="ps-eyebrow">СОБЫТИЯ СЕРВЕРА</span><h3>Спавн предметов по точкам</h3><p>Одна точка — несколько возможных мест. При каждом запуске весь набор появляется в одной случайной координате.</p></div><label class="ps-switch"><input type="checkbox" data-ps-global ${draft.Enabled ? 'checked' : ''}> Модуль включён</label></div>
        <div class="ps-layout"><aside><div class="ps-point-list">${draft.Rules.map((point, i) => `<button type="button" data-ps-select="${i}" class="${i === selected ? 'selected' : ''}"><strong>${esc(point.Name)}</strong><small>${point.Enabled ? 'Включена' : 'Выключена'} · ${point.Positions.length} мест · ${point.IntervalMinutes} мин</small></button>`).join('')}</div><button type="button" data-ps-action="add-rule" ${draft.Rules.length >= 64 ? 'disabled' : ''}>+ Добавить точку</button></aside>
        <div class="ps-detail">${r ? `<div class="ps-rule-header">${field('Название точки', 'Name', r.Name, 'type="text" placeholder="Например, Военный тайник"')}<label class="ps-switch"><input type="checkbox" data-ps-path="Enabled" ${r.Enabled ? 'checked' : ''}> Спавнить на этой точке</label><button type="button" class="ps-remove" data-ps-action="remove-rule">Удалить точку</button></div>
        <div class="ps-timing">${field('Интервал, минут', 'IntervalMinutes', r.IntervalMinutes, 'type="number" min="1" max="43200" step="1"')}${field('Минимум игроков онлайн', 'MinOnlinePlayers', r.MinOnlinePlayers, 'type="number" min="0" max="1000" step="1"')}</div>
        <p class="ps-hint">0 игроков — без порога онлайна. Первый запуск после заданного интервала. Если игроков мало, модуль ждёт; пропущенные запуски не накапливаются.</p>
        <div class="ps-section-title"><h4>Куда спавнить</h4><span>1 случайное место из ${r.Positions.length}</span></div><p class="ps-hint">Координаты SCUM в сантиметрах. Укажите высоту Z над поверхностью. При одной строке место всегда одинаковое; при нескольких возможны повторные выпадения.</p>
        <div class="ps-rows">${r.Positions.map((p, i) => `<div class="ps-position"><span>${i + 1}</span>${['X','Y','Z'].map(axis => field(axis, `Positions.${i}.${axis}`, p[axis], `type="number" step="any" min="-10000000" max="10000000" aria-label="Место ${i+1}: ${axis}"`)).join('')}<button type="button" data-ps-action="remove-position" data-index="${i}" aria-label="Удалить координату ${i+1}">×</button></div>`).join('')}</div><button type="button" data-ps-action="add-position" ${r.Positions.length >= 100 ? 'disabled' : ''}>+ Добавить координаты</button>
        <div class="ps-section-title"><h4>Что спавнить</h4><span>Весь набор в выбранном месте</span></div>
        <div class="ps-rows">${r.Items.map((item, i) => `<div class="ps-item">${field('Игровой ID предмета', `Items.${i}.ItemId`, item.ItemId, 'list="itemCatalog" placeholder="Например, Apple_2" autocomplete="off"')}${field('Количество', `Items.${i}.Quantity`, item.Quantity, 'type="number" min="1" max="100" step="1"')}<button type="button" data-ps-action="remove-item" data-index="${i}" aria-label="Удалить предмет ${i+1}">×</button></div>`).join('')}</div><button type="button" data-ps-action="add-item" ${r.Items.length >= 30 ? 'disabled' : ''}>+ Добавить предмет</button>
        <p class="ps-hint">Предметы предыдущих запусков модуль не удаляет. Используется тот же спавн, что в планировщике сервера.</p>` : '<div class="ps-empty"><h4>Создайте первую точку</h4><p>Например: «Военный тайник», 10 координат, набор предметов каждые 60 минут при онлайне от 5 игроков.</p></div>'}</div></div>
        <div class="ps-footer"><strong>Изменения пока только в черновике.</strong> Нажмите общую кнопку «Сохранить» в панели.</div>
        <div class="ps-status"><button type="button" data-ps-action="status">Проверить состояние сервера</button><div data-ps-status role="status">Здесь отображается состояние сохранённых настроек.</div></div>`;
    }
    root.addEventListener('input', event => {
      const input = event.target;
      if (input.hasAttribute('data-ps-global')) draft.Enabled = input.checked;
      else if (input.dataset.psPath && draft.Rules[selected]) {
        const parts = input.dataset.psPath.split('.');let target = draft.Rules[selected];
        parts.slice(0,-1).forEach(key => { target = target[key]; });
        target[parts.at(-1)] = input.type === 'checkbox' ? input.checked : input.type === 'number' ? (input.value.trim() === '' ? null : Number(input.value)) : input.value;
      } else return;
      commit();
      const current = root.querySelector(`[data-ps-select="${selected}"]`);
      if (current && draft.Rules[selected]) {
        const r = draft.Rules[selected];current.querySelector('strong').textContent = r.Name;
        current.querySelector('small').textContent = `${r.Enabled ? 'Включена' : 'Выключена'} · ${r.Positions.length} мест · ${r.IntervalMinutes ?? '—'} мин`;
      }
    });
    root.addEventListener('click', async event => {
      const button = event.target.closest('button');if (!button || button.disabled) return;
      if (button.dataset.psSelect !== undefined) { selected = Number(button.dataset.psSelect);render();return; }
      const action = button.dataset.psAction, r = draft.Rules[selected], i = Number(button.dataset.index);
      if (action === 'status') {
        const generation = ++statusGeneration, box = root.querySelector('[data-ps-status]');button.disabled = true;box.textContent = 'Получаем состояние…';
        try {
          const result = await getStatus();if (!root.isConnected || generation !== statusGeneration) return;
          box.replaceChildren();const message = document.createElement('p');message.textContent = result.message || result.state;box.append(message);
          if (result.lastRun) { const last = document.createElement('p');last.textContent = `Последний запуск: ${result.lastRun.name}, место №${result.lastRun.positionIndex}. Принято команд ${result.lastRun.accepted} из ${result.lastRun.attempted}. ${result.lastRun.message}`;box.append(last); }
          (result.rules || []).forEach(row => {const line=document.createElement('p');const name=draft.Rules.find(item=>item.Id===row.id)?.Name || row.id;line.textContent=`${name}: ${row.enabled ? 'следующий срок ' + new Date(row.nextAt*1000).toLocaleString('ru-RU') : 'выключена'}`;box.append(line);});
        } catch (error) {if (root.isConnected && generation === statusGeneration) box.textContent = 'Не удалось прочитать состояние: ' + error.message;}
        finally { if (root.isConnected && generation === statusGeneration) button.disabled = false; }return;
      }
      if (action === 'add-rule' && draft.Rules.length < 64) {draft.Rules.push(createRule(draft.Rules.length+1));selected=draft.Rules.length-1;}
      else if (action === 'remove-rule' && r) {draft.Rules.splice(selected,1);selected=Math.max(0,selected-1);}
      else if (action === 'add-position' && r && r.Positions.length < 100) r.Positions.push({X:null,Y:null,Z:null});
      else if (action === 'remove-position' && r) r.Positions.splice(i,1);
      else if (action === 'add-item' && r && r.Items.length < 30) r.Items.push({ItemId:'',Quantity:1});
      else if (action === 'remove-item' && r) r.Items.splice(i,1);
      else return;
      commit();render();
    });
    render();
  }
  global.PointItemSpawnEditor = {mount, validate, createRule};
})(globalThis);
