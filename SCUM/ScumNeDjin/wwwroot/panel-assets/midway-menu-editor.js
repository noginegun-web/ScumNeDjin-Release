/* Server-owned menu content. Render text with DOM APIs; previews never execute commands. */
(function (root) {
  'use strict';
  const kinds = { category: 'Категория', command: 'Команда', builtin: 'Данные игрока', link: 'Ссылка', text: 'Описание' };
  const bytes = value => new TextEncoder().encode(value || '').length;
  function validate(config) {
    if (config.SchemaVersion !== 1 || !Array.isArray(config.Nodes) || config.Nodes.length > 256) throw Error('Нужна схема 1, не более 256 элементов.');
    if (bytes(config.Title) > 180) throw Error('Название меню: до 180 байт UTF-8.');
    const ids = new Map([['root', { Kind: 'category' }]]);
    for (const n of config.Nodes) {
      if (!/^[A-Za-z0-9_-]{1,40}$/.test(n.Id) || ids.has(n.Id)) throw Error('ID должен быть уникальным: ' + n.Id);
      if (!kinds[n.Kind]) throw Error('Неизвестный тип: ' + n.Kind);
      if (!n.TitleRu || bytes(n.TitleRu) > 180 || bytes(n.TitleEn) > 180) throw Error('Название: до 180 байт UTF-8.');
      if (bytes(n.DescriptionRu) > 768 || bytes(n.DescriptionEn) > 768) throw Error('Описание: до 768 байт UTF-8.');
      if (n.Kind === 'command' && (!/^\/[A-Za-z0-9_-]+/.test(n.Command || '') || /^\/midwayui/i.test(n.Command) || /[\r\n\0]/.test(n.Command) || bytes(n.Command) > 100)) throw Error('Укажите одну игровую команду /…, до 100 байт.');
      if (n.Kind === 'link') { let u; try { u = new URL(n.Target); } catch { throw Error('Некорректная ссылка.'); } if (u.protocol !== 'https:' || u.username || u.password || bytes(n.Target) > 180) throw Error('Нужна HTTPS-ссылка без учётных данных.'); }
      if (n.Kind === 'builtin' && !['homes', 'calendar', 'calendar_vip'].includes(n.Target)) throw Error('Выберите поддерживаемую панель данных.');
      if (n.Provider && (n.Provider !== 'rentals' || n.Kind !== 'category')) throw Error('Источник аренды доступен только категории.');
      if (n.Timer && !['home', 'travel', 'rental'].includes(n.Timer)) throw Error('Неизвестный таймер.');
      if (n.Icon && !['info', 'car', 'home', 'gift', 'crate', 'compass', 'scum_vip'].includes(n.Icon)) throw Error('Выберите иконку из набора клиента.');
      if (bytes(n.Permission) > 80) throw Error('Слишком длинное право доступа.');
      ids.set(n.Id, n);
    }
    for (const n of config.Nodes) {
      const seen = new Set(); let p = n;
      while (p.Id) {
        if (seen.has(p.Id)) throw Error('Цикл категорий: ' + n.Id);
        seen.add(p.Id); p = ids.get(p.Parent);
        if (!p || p.Kind !== 'category') throw Error('Родитель должен быть существующей категорией: ' + n.Id);
      }
    }
    return config;
  }
  function mount(host, config, changed) {
    host.replaceChildren(); host.classList.add('midway-editor');
    let selected = config.Nodes?.[0]?.Id || '', previewParent = 'root';
    const el = (tag, value) => { const n = document.createElement(tag); if (value !== undefined) n.textContent = value; return n; };
    const button = (label, action) => { const n = el('button', label); n.type = 'button'; n.onclick = action; return n; };
    const update = () => { changed(config); drawPreview(); };
    const head = el('div'); head.className = 'midway-editor-toolbar';
    const status = el('p'); status.setAttribute('role', 'status');
    head.append(el('h3', 'Конструктор игрового меню'), el('p', 'Категории, команды и описания обновляются из конфигурации сервера. Предпросмотр не выполняет команды.'));
    const columns = el('div'); columns.className = 'midway-editor-columns';
    const tree = el('div'), form = el('div'), preview = el('div');
    tree.className = 'midway-editor-tree'; form.className = 'midway-editor-form'; preview.className = 'midway-editor-preview';
    columns.append(tree, form, preview); host.append(head, status, columns);
    function field(label, key, n, choices) {
      const wrap = el('label', label); let input;
      if (choices) { input = el('select'); for (const [value, title] of choices) { const o = el('option', title); o.value = value; input.append(o); } }
      else if (key.startsWith('Description')) input = el('textarea');
      else { input = el('input'); input.type = ['Confirm', 'Enabled'].includes(key) ? 'checkbox' : 'text'; }
      if (input.type === 'checkbox') input.checked = n[key] !== false && (key === 'Enabled' || n[key] === true); else input.value = n[key] || '';
      input.onchange = () => { n[key] = input.type === 'checkbox' ? input.checked : input.value; if (key === 'Kind') { if (n.Kind !== 'category') n.Provider = ''; if (n.Kind === 'builtin') n.Target = 'homes'; } update(); if (['Kind', 'Parent'].includes(key)) draw(); };
      wrap.append(input); form.append(wrap);
    }
    function drawPreview() {
      preview.replaceChildren(el('h4', 'Предпросмотр'));
      try { validate(config); status.textContent = 'Проверь изменения и нажми «Сохранить». Сохранение не означает подтверждение доставки игрокам.'; }
      catch (e) { status.textContent = e.message; }
      const parent = config.Nodes?.find(n => n.Id === previewParent);
      if (previewParent !== 'root') preview.append(button('← Назад', () => { previewParent = parent?.Parent || 'root'; drawPreview(); }));
      for (const n of config.Nodes || []) if (n.Parent === previewParent && n.Enabled !== false) {
        const card = button(n.TitleRu || '(без названия)', () => { if (n.Kind === 'category') { previewParent = n.Id; drawPreview(); } });
        card.append(el('small', n.DescriptionRu || ''), el('small', n.Provider === 'rentals' ? 'Транспорт добавляется из действующей аренды сервера' : kinds[n.Kind])); preview.append(card);
      }
    }
    function draw() {
      tree.replaceChildren(el('h4', 'Элементы'));
      for (const n of config.Nodes || []) tree.append(button((n.Parent === 'root' ? '' : '↳ ') + n.TitleRu, () => { selected = n.Id; draw(); }));
      tree.append(button('+ Добавить', () => {
        if (config.Nodes.length >= 256) { status.textContent = 'Достигнут предел 256 элементов.'; return; }
        const id = 'node_' + Math.random().toString(36).slice(2, 10); const parent = config.Nodes.find(n => n.Id === selected);
        config.Nodes.push({ Id: id, Parent: parent?.Kind === 'category' ? parent.Id : 'root', Kind: 'category', TitleRu: 'Новая категория', TitleEn: '', DescriptionRu: '', DescriptionEn: '', Enabled: true, Confirm: false, Icon: 'info', Permission: '', Provider: '' });
        selected = id; update(); draw();
      }));
      form.replaceChildren();
      field('Название меню', 'Title', config); field('Меню включено', 'Enabled', config);
      const n = config.Nodes?.find(n => n.Id === selected); if (!n) { drawPreview(); return; }
      form.append(el('h4', 'Элемент: ' + n.Id));
      field('Тип', 'Kind', n, Object.entries(kinds));
      field('Категория', 'Parent', n, [['root', 'Главная'], ...config.Nodes.filter(x => x.Kind === 'category' && x.Id !== n.Id).map(x => [x.Id, x.TitleRu])]);
      for (const [label, key] of [['Название RU', 'TitleRu'], ['Название EN', 'TitleEn'], ['Описание RU', 'DescriptionRu'], ['Описание EN', 'DescriptionEn'], ['Право доступа (пусто — всем)', 'Permission']]) field(label, key, n);
      field('Иконка', 'Icon', n, ['info', 'car', 'home', 'gift', 'crate', 'compass', 'scum_vip'].map(x => [x, x]));
      field('Серверный таймер', 'Timer', n, [['', 'Автоматически по команде'], ['home', 'Кулдаун дома'], ['travel', 'Кулдаун путешествия'], ['rental', 'Срок текущей аренды']]);
      form.append(el('small', 'Длительность меняется в настройках «Дома», «Путешествия» или «Аренда». Меню показывает те же условия и личный остаток времени игрока.'));
      if (n.Kind === 'category') field('Источник дополнительных карточек', 'Provider', n, [['', 'Вручную'], ['rentals', 'Действующая аренда сервера']]);
      if (n.Kind === 'command') field('Команда игрока, например /loot help', 'Command', n);
      if (n.Kind === 'link') field('HTTPS-ссылка', 'Target', n);
      if (n.Kind === 'builtin') field('Данные', 'Target', n, [['homes', 'Мои дома'], ['calendar', 'Battle Pass'], ['calendar_vip', 'VIP Battle Pass']]);
      field('Показывать', 'Enabled', n); field('Запрашивать подтверждение', 'Confirm', n);
      const order = el('div');
      for (const [label, delta] of [['↑ Выше', -1], ['↓ Ниже', 1]]) order.append(button(label, () => { const a = config.Nodes.indexOf(n), b = a + delta; if (b >= 0 && b < config.Nodes.length) { [config.Nodes[a], config.Nodes[b]] = [config.Nodes[b], config.Nodes[a]]; update(); draw(); } }));
      order.append(button('Удалить', () => { if (config.Nodes.some(x => x.Parent === n.Id)) { status.textContent = 'Сначала перенеси или удали дочерние элементы.'; return; } config.Nodes = config.Nodes.filter(x => x !== n); selected = ''; update(); draw(); }));
      form.append(order); drawPreview();
    }
    draw();
  }
  root.MidwayMenuEditor = { validate, mount };
  if (typeof module !== 'undefined') module.exports = root.MidwayMenuEditor;
})(globalThis);
