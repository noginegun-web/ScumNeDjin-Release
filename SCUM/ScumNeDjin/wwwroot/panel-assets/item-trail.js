// The panel's api() supplies the authenticated server scope and unwraps the response.
(() => {
  'use strict';
  const root = document.getElementById('itemTrail');
  if (!root || typeof api !== 'function') return;
  root.innerHTML = `
    <div class="it-modes" role="group" aria-label="Что искать">
      <button type="button" data-it-mode="orders" aria-pressed="true">Покупки</button>
      <button type="button" data-it-mode="objects" aria-pressed="false">Экземпляры</button>
    </div>
    <form class="it-search" role="search" aria-label="Поиск по истории предметов">
      <label for="itemTrailQuery">Номер заказа, ник, SteamID, ID объекта или название предмета</label>
      <input id="itemTrailQuery" type="search" maxlength="100" placeholder="Поиск по покупкам" autocomplete="off" spellcheck="false">
      <button type="submit" class="it-search-button">Найти</button>
    </form>
    <div class="it-actions">
      <button type="button" data-query="">Все покупки</button>
      <button type="button" data-query="Рипер">Рипер</button>
      <button type="button" data-query="Призрак">Призрак</button>
      <button type="button" data-query="Спартанец">Спартанец</button>
      <button type="button" class="it-refresh">Обновить</button>
    </div>
    <div class="it-status" role="status" aria-live="polite"></div>
    <div class="it-notice">Раскройте строку, чтобы посмотреть историю. Изменения между сохранениями могут не попасть в снимки.</div>
    <div class="it-results"></div>
    <div class="it-pages" hidden>
      <button type="button" class="it-back">Назад</button>
      <span></span>
      <button type="button" class="it-next">Дальше</button>
    </div>`;
  const form = root.querySelector('form');
  const input = form.querySelector('input');
  const label = form.querySelector('label');
  const ordersLabel = label.textContent;
  const modes = root.querySelectorAll('[data-it-mode]');
  const all = root.querySelector('[data-query=""]');
  const feedback = root.querySelector('.it-status');
  const results = root.querySelector('.it-results');
  const pages = root.querySelector('.it-pages');
  const previous = pages.querySelector('.it-back');
  const next = pages.querySelector('.it-next');
  const filters = root.querySelectorAll('[data-query]');
  const refresh = root.querySelector('.it-refresh');
  const clock = new Intl.DateTimeFormat('ru-RU', {dateStyle:'short', timeStyle:'medium'});
  const time = seconds => Number.isFinite(seconds) && seconds > 0 ? clock.format(seconds * 1000) : 'время не записано';
  const units = new Intl.NumberFormat('ru-RU', {maximumSignificantDigits:6});
  const percent = new Intl.NumberFormat('ru-RU', {maximumFractionDigits:1});

  function element(tag, style, text) {
    const node = document.createElement(tag);
    if (style) node.className = style;
    if (text != null) node.textContent = text;
    return node;
  }

  function cell(title, subtitle, style = '') {
    const node = element('span', 'it-cell');
    node.append(element('span', style, title), element('span', 'it-muted', subtitle));
    return node;
  }

  function locationOf(event) {
    let place;
    switch (event.kind) {
      case 'player': place = event.holder ? 'У игрока ' + event.holder : event.steamId ? 'У игрока' : 'В инвентаре игрока без привязки к профилю'; break;
      case 'vehicle': place = 'В транспорте'; break;
      case 'container': place = 'В контейнере'; break;
      case 'world': place = 'В игровом мире вне инвентаря'; break;
      default: return event.reasonCode || 'В снимке нет связи с игроком или хранилищем.';
    }
    if (event.kind !== 'player' && event.holder) place += ' · ' + event.holder;
    if (event.steamId && event.holder !== event.steamId) place += ' · SteamID ' + event.steamId;
    if (event.containerId) place += (event.kind === 'container' ? ' #' : ' · Контейнер #') + event.containerId;
    return place;
  }

  function condition(event) {
    const {health, maxHealth} = event;
    if (!Number.isFinite(health)) return '';
    const label = health === 0 ? 'Нулевая прочность' : 'Прочность';
    const value = units.format(health);
    if (!Number.isFinite(maxHealth) || maxHealth <= 0) return label + ' · ' + value + ' ед.';
    const ratio = health / maxHealth * 100;
    const rate = ratio > 0 && ratio < 0.1 ? '<0,1' : percent.format(ratio);
    return label + ' · ' + rate + ' % (' + value + ' из ' + units.format(maxHealth) + ' ед.)';
  }

  function addCondition(node, event, details = false) {
    const health = condition(event);
    if (health) node.append(element('span', event.health === 0 ? 'it-alert' : 'it-health', health));
    if (event.pendingRemoval === true) {
      node.append(element('span', 'it-alert', 'Помечен к удалению при следующем запуске сервера.'));
    }
    if (event.virtualized === true) {
      node.append(element('span', 'it-exact', 'Предмет сохранён в мире в виртуальном состоянии.'));
    }
    if (Number.isFinite(event.decayPerDay) && event.decayPerDay > 0) {
      node.append(element('span', 'it-muted', details
        ? 'Предусмотрен естественный износ. По одному этому признаку причину поломки установить нельзя.'
        : 'Возможен естественный износ.'));
    }
  }

  function timeline(entity, possible) {
    const group = element('div', 'it-entity');
    group.append(element('strong', '', (possible ? 'Возможный объект #' : 'Объект #') + entity.id));
    if (entity.lastSeen) group.append(element('span', 'it-muted', 'Последнее наблюдение · ' + time(entity.lastSeen)));
    const list = element('ol', 'it-events');
    for (const [index, event] of (entity.events || []).entries()) {
      const row = element('li');
      const when = element('span', 'it-cell it-muted');
      when.append(element('span', '', time(event.at)));
      if (event.since && event.since < event.at) when.append(element('span', '', 'Предыдущий снимок · ' + time(event.since)));
      const state = element('span', 'it-cell');
      if (event.kind === 'missing') {
        state.append(element('span', 'it-candidate', event.change || event.reasonCode || 'В следующем сохранении нет этого ID.'),
          element('span', 'it-muted', 'Уничтожение не подтверждено.'));
      } else {
        const change = event.change || (entity.events[index + 1]?.kind === 'missing' ? 'Снова в снимке после перерыва' : '');
        if (change) state.append(element('span', '', change));
        const place = locationOf(event);
        if (place !== change) state.append(element('span', change ? 'it-muted' : '', place));
        addCondition(state, event, true);
      }
      row.append(when, state);
      list.append(row);
    }
    group.append(list.childElementCount ? list : element('span', 'it-muted', 'Истории перемещений пока нет.'));
    if (list.childElementCount === 100) group.append(element('span', 'it-muted', 'Показаны последние 100 событий.'));
    return group;
  }

  function observation(entity, prefix = '') {
    const node = element('span', 'it-observation');
    const event = entity.events?.[0];
    if (prefix) node.append(element('span', 'it-id', prefix + entity.id));
    const first = entity.firstHolder;
    if (first) {
      const identity = [first.holder, first.steamId].filter(Boolean).join(' · ');
      node.append(cell('Первый игрок в сохранениях', [identity, time(first.at)].filter(Boolean).join(' · ')));
    } else if (first === null && event?.kind !== 'player') {
      node.append(element('span', 'it-muted', 'В сохранениях нет записи об этом экземпляре у игрока.'));
    }
    if (event && first !== undefined) node.append(element('span', '', 'Последний снимок'));
    if (!event) {
      node.append(element('span', 'it-muted', 'Для этого ID ещё нет записей о местоположении.'));
    } else if (event.kind === 'missing') {
      const change = event.change || event.reasonCode;
      node.append(element('span', 'it-candidate', change ? change + ' · ' + time(event.at) : 'В снимке от ' + time(event.at) + ' нет предмета.'),
        element('span', 'it-muted', 'Уничтожение не подтверждено.'));
      const previous = entity.events.find(item => item.kind !== 'missing');
      const seen = entity.lastSeen || event.since || previous?.at;
      if (seen || previous) {
        const last = 'Последнее наблюдение' + (seen ? ' · ' + time(seen) : '');
        node.append(element('span', '', previous ? last + ' · ' + locationOf(previous) : last));
        if (previous) {
          const health = condition(previous);
          if (health) node.append(element('span', previous.health === 0 ? 'it-alert' : 'it-health', 'Тогда · ' + health));
          if (previous.pendingRemoval && !change) node.append(element('span', 'it-candidate', 'Ранее был помечен к удалению.'));
        }
      }
    } else {
      const place = locationOf(event);
      node.append(element('span', '', place));
      if (event.kind === 'container' || event.kind === 'vehicle') {
        node.append(element('span', 'it-muted', 'Снимок не связывает предмет с конкретным игроком.'));
      }
      if (entity.lastSeen && (!event.change || entity.lastSeen !== event.at || event.change === place)) {
        node.append(element('span', 'it-muted', 'Видели ' + time(entity.lastSeen)));
      }
      if (event.change && event.change !== place) node.append(element('span', 'it-muted', event.change + ' · ' + time(event.at)));
      addCondition(node, event);
    }
    return node;
  }

  function record(summary, buildDetails) {
    const details = element('details', 'it-order');
    details.append(summary);
    // Keep a page of results light. Build the timeline only on first expansion.
    details.addEventListener('toggle', () => details.append(buildDetails()), {once:true});
    return details;
  }

  function parties(order) {
    const buyer = cell('Покупатель', [order.buyer, order.steamId].filter(Boolean).join(' · ') || 'В заказе нет имени и SteamID');
    const address = [order.targetName, order.targetSteamId].filter(Boolean).join(' · ');
    const target = cell('Адресат команды', address || 'В квитанции нет адресата');
    if (address) {
      const conflict = order.recipient === 'mismatch';
      const recipient = order.recipient === 'match' ? 'SteamID совпадает' : conflict ? 'SteamID не совпадает' : 'Адресат не подтверждён';
      target.append(element('span', conflict ? 'it-alert' : 'it-muted', recipient));
    }
    return [buyer, target];
  }

  function linkedOrder(order, confirmed) {
    const block = element('div', 'it-cell');
    const title = confirmed ? 'Подтверждённый заказ' : order.link === 'candidate' ? 'Вероятное совпадение с заказом' : 'Возможный заказ';
    block.append(element('strong', confirmed ? 'it-exact' : 'it-candidate', title + ' #' + order.orderId + ' · ' + time(order.at)));
    const people = element('div', 'it-facts');
    people.append(...parties(order));
    if (order.requestId) people.append(cell('ID команды', order.requestId));
    block.append(people);
    const warning = captureWarning(order.captureStatus);
    if (warning) block.append(element('span', 'it-alert', warning));
    return block;
  }

  function instance(row) {
    const entity = row.entities[0];
    const origin = row.origin === 'admin' ? 'Команда SpawnItem' :
      row.origin === 'other' ? 'Другой источник' : 'В сохранении нет источника';
    const orders = Array.isArray(row.orders) ? row.orders : [];
    const more = Number.isSafeInteger(row.moreOrders) && row.moreOrders > 0 ? row.moreOrders : 0;
    const direct = orders.filter(order => order.link === 'exact' && (!order.captureStatus ||
      (order.captureStatus === 'complete' && Array.isArray(order.capturedIds) && order.capturedIds.includes(entity.id))));
    const confirmed = direct.length === 1 ? direct[0] : null;
    const variants = orders.length + more - (confirmed ? 1 : 0);
    const purchase = element('span', 'it-cell');
    purchase.append(element('span', '', 'Покупка WarGM'));
    if (confirmed) {
      purchase.append(element('span', 'it-exact', 'Заказ #' + confirmed.orderId + ' · ' +
        (confirmed.buyer || confirmed.steamId || 'Покупатель не указан')));
    }
    if (variants) {
      purchase.append(element('span', 'it-candidate', 'Возможных совпадений · ' + variants));
    } else if (!confirmed) {
      purchase.append(element('span', 'it-muted', Array.isArray(row.orders)
        ? 'В доступных заказах совпадений нет.' : 'Сведения о заказах не переданы.'));
    }
    const summary = element('summary');
    const title = element('span', 'it-overview');
    title.append(element('strong', 'it-title', row.item || row.model || 'Предмет'),
      element('span', 'it-muted', 'Объект #' + entity.id + ' · Впервые замечен ' + time(row.at)));
    if (row.reused) title.append(element('span', 'it-candidate', 'ID использован повторно'));
    const facts = element('span', 'it-parties');
    const location = element('span', 'it-cell');
    location.append(element('span', '', 'История экземпляра'), observation(entity));
    const savedPurchase = row.origin === 'other' && confirmed && confirmed.captureStatus === 'complete';
    const source = cell('Источник', savedPurchase ? 'ID из квитанции WarGM' : origin);
    if (row.model) source.append(element('span', 'it-muted', row.model));
    facts.append(source, purchase, location);
    summary.append(title, facts);
    return record(summary, () => {
      const content = element('div', 'it-detail');
      if (row.reused) content.append(element('div', 'it-candidate', 'Этот ID уже встречался. Истории разных экземпляров показаны отдельно.'));
      if (confirmed) {
        content.append(linkedOrder(confirmed, true),
          element('span', 'it-muted', 'В подтверждении выдачи указан ID этого экземпляра.'));
      } else if (row.origin === 'admin') {
        content.append(element('div', 'it-candidate', 'Команда SpawnItem сама по себе не подтверждает выдачу по заказу WarGM.'));
      }
      if (variants) {
        content.append(element('div', 'it-candidate', 'Совпадения ниже не подтверждают, что покупатель получил этот экземпляр.'));
        for (const order of orders) {
          if (order !== confirmed) content.append(linkedOrder(order, false));
        }
        if (more) content.append(element('span', 'it-muted', 'Ещё возможных заказов за пределами списка · ' + more));
      }
      content.append(timeline(entity, false));
      return content;
    });
  }

  function captureWarning(status) {
    if (status === 'conflict') return 'Противоречие в ID выдачи';
    if (status === 'incomplete') return 'ID записаны не полностью';
    return '';
  }

  function captureEvidence(row, entities) {
    // Keep identifiers as supplied, without a round trip through JS numbers.
    const source = Array.isArray(row.capturedIds) ? row.capturedIds : [];
    const ids = source.filter(id => typeof id === 'string' && id.length > 0);
    const unique = new Set(ids);
    let status = row.captureStatus || '';
    if (ids.length !== source.length || unique.size !== ids.length ||
        (status === 'complete' && row.link === 'exact' && entities.some(item => !unique.has(item.id)))) {
      status = 'conflict';
    } else if (status === 'complete' && (!ids.length || ids.length !== row.quantity)) {
      status = 'incomplete';
    }
    return {ids, complete:status === 'complete', warning:captureWarning(status)};
  }

  function captureSummary(row, capture, observed) {
    const block = element('span', 'it-explanation');
    const count = capture.ids.length + ' из ' + row.quantity;
    const ids = capture.ids.map(id => '#' + id).join(' · ');
    block.append(element('strong', 'it-id', 'ID выдачи · ' + count), element('span', '', ids ? '  ·  ' + ids : ''));
    if (capture.warning) {
      block.append(element('span', 'it-cell it-alert', 'Проверьте квитанцию команды. Связь со всеми экземплярами не подтверждена.'));
    } else if (capture.complete && observed < capture.ids.length) {
      block.append(element('span', 'it-cell it-muted', observed
        ? 'В сохранениях найдено ' + observed + ' из ' + capture.ids.length + '.'
        : 'ID записаны при выдаче. Попадание в инвентарь игрока пока не подтверждено.'));
    }
    return block;
  }

  function purchase(row) {
    const summary = element('summary');
    const entities = row.entities || [];
    const conflict = row.recipient === 'mismatch';
    const extra = Number.isSafeInteger(row.moreEntities) && row.moreEntities > 0 ? row.moreEntities : 0;
    const shared = row.sharedCandidates === true;
    const capture = captureEvidence(row, entities);
    const exact = row.link === 'exact' && !shared && !capture.warning && (!extra || capture.complete) && entities.length > 0;
    const ambiguous = row.link === 'ambiguous' || shared || (!exact && (extra > 0 || entities.length > 1));
    const link = capture.warning || (ambiguous ? 'Неоднозначная связь' : exact ? (entities.length + extra > 1 ? 'Точные ID' : 'Точный ID') :
      row.link === 'candidate' ? 'Вероятное совпадение' : capture.complete ? 'ID записаны при выдаче' : 'Связь не установлена');
    const label = exact ? 'Сохранения мира' : entities.length ? 'Возможные экземпляры' : 'Связь с предметом';
    const title = element('span', 'it-overview');
    title.append(element('strong', 'it-title', (row.item || row.model || 'Предмет') + ' × ' + row.quantity),
      element('span', 'it-muted', 'Заказ #' + row.orderId + ' · ' + time(row.at)),
      element('span', capture.warning ? 'it-alert' : exact ? 'it-exact' : 'it-candidate', link));
    const facts = element('span', 'it-parties');
    const location = element('span', 'it-cell');
    location.append(element('span', '', label));
    if (entities.length) {
      for (const entity of entities) location.append(observation(entity, exact ? 'Объект #' : 'Вариант #'));
    } else location.append(element('span', 'it-muted', row.explanation || (capture.complete
      ? 'В доступных сохранениях ещё нет этих ID.' : 'Нет данных, чтобы установить экземпляр и его держателя.')));
    if (extra) location.append(element('span', exact ? 'it-muted' : 'it-candidate', exact
      ? 'Ещё экземпляров с точным ID · ' + extra + '. Найдите их по ID выдачи.' : 'Других возможных объектов · ' + extra));
    if (shared) location.append(element('span', 'it-candidate', 'Эти объекты подходят и к другим заказам.'));
    facts.append(...parties(row), location);
    summary.append(title, facts);
    if (capture.ids.length || capture.warning) summary.append(captureSummary(row, capture, entities.length + extra));
    if (entities.length && row.explanation) summary.append(element('span', 'it-explanation', row.explanation));
    return record(summary, () => {
      const content = element('div', 'it-detail');
      const facts = element('div', 'it-facts');
      facts.append(
        cell('Модель', row.model || 'Нет данных'),
        cell('Заказ в WarGM', row.providerConfirmed === true ? 'Подтверждён' : 'Нет подтверждения')
      );
      if (row.requestId) facts.append(cell('ID команды', row.requestId));
      content.append(facts);
      if (conflict) content.append(element('div', 'it-alert', 'SteamID адресата отличается от SteamID покупателя.'));
      if (!exact && entities.length) {
        content.append(element('div', 'it-candidate', 'Совпадение не подтверждает получение предмета.'));
      }
      for (const entity of entities) content.append(timeline(entity, !exact));
      return content;
    });
  }

  let pending = false, mode = 'orders', query = '', offset = 0, limit = 30;
  let generation = 0;

  function selectMode(value) {
    mode = value;
    for (const button of modes) button.setAttribute('aria-pressed', String(mode === button.dataset.itMode));
    label.textContent = mode === 'objects' ? 'ID объекта, название предмета, ник или SteamID текущего держателя' : ordersLabel;
    input.placeholder = mode === 'objects' ? 'Поиск по экземплярам' : 'Поиск по покупкам';
    all.textContent = mode === 'objects' ? 'Все экземпляры' : 'Все покупки';
  }

  function busy(value) {
    pending = value;
    results.setAttribute('aria-busy', String(value));
    for (const control of root.querySelectorAll('input,button')) control.disabled = value;
  }

  async function readPage() {
    const owner = generation;
    input.value = query;
    busy(true);
    results.replaceChildren();
    pages.hidden = true;
    feedback.classList.remove('it-alert');
    feedback.textContent = 'Загружаем историю…';
    refresh.textContent = 'Обновить';
    for (const button of filters) button.setAttribute('aria-pressed', String(query === button.dataset.query));
    try {
      const params = new URLSearchParams({mode, q:query, offset:String(offset)});
      const data = await api('/api/item-trail?' + params, {timeoutMs:15000});
      if (owner !== generation) return;
      if (!Array.isArray(data?.rows) || !Number.isSafeInteger(data.total) || data.total < 0 ||
          !Number.isSafeInteger(data.offset) || data.offset < 0 || !Number.isSafeInteger(data.limit) || data.limit < 1) {
        throw new Error('Invalid item trail');
      }
      limit = data.limit;
      offset = data.offset;
      const end = offset + data.rows.length;
      const empty = mode === 'objects' ? 'Экземпляров не найдено' : 'Покупок не найдено';
      const range = data.rows.length ? `${offset + 1}–${end} из ${data.total}` : empty;
      const snapshot = data.snapshotAt ? 'Снимок · ' + time(data.snapshotAt) + ' (местное время)' : 'Снимка пока нет. Дождитесь планового сохранения сервера и обновите историю.';
      feedback.textContent = range + '  ·  ' + snapshot;
      results.replaceChildren(...data.rows.map(row => {
        if (mode === 'objects' && row.objectOnly === true && row.entities?.length === 1) return instance(row);
        if (mode === 'orders' && !row.objectOnly && row.orderId) return purchase(row);
        throw new Error('Invalid item trail row');
      }));
      busy(false);
      pages.hidden = offset === 0 && end >= data.total;
      pages.querySelector('span').textContent = range;
      previous.disabled = offset === 0;
      next.disabled = end >= data.total || !data.rows.length;
    } catch (error) {
      if (owner !== generation) return;
      busy(false);
      feedback.classList.add('it-alert');
      feedback.textContent = [404, 405, 501].includes(error?.httpStatus)
        ? 'На этом сервере история предметов пока недоступна.'
        : 'Не удалось загрузить историю. Проверьте подключение и повторите запрос.';
      refresh.textContent = 'Повторить';
      throw new Error(feedback.textContent);
    }
  }

  window.MidwayItemTrail = {refresh:readPage};

  function load(search, start) {
    if (pending) return;
    query = search.trim();
    offset = start;
    refreshCurrent();
  }
  form.addEventListener('submit', event => { event.preventDefault(); load(input.value, 0); });
  for (const button of modes) button.addEventListener('click', () => {
    if (pending || mode === button.dataset.itMode) return;
    selectMode(button.dataset.itMode);
    load(input.value, 0);
  });
  for (const button of filters) button.addEventListener('click', () => load(button.dataset.query, 0));
  refresh.addEventListener('click', () => load(query, offset));
  function turnPage(direction) {
    load(query, Math.max(0, offset + direction * limit));
    feedback.tabIndex = -1;
    feedback.focus({preventScroll:true});
    root.scrollIntoView({block:'start'});
  }
  previous.addEventListener('click', () => turnPage(-1));
  next.addEventListener('click', () => turnPage(1));
  // Do not carry purchase data or late responses across a manual reconnect.
  document.querySelector('#saveApiKey, #connectBtn')?.addEventListener('click', () => {
    generation++;
    busy(false);
    selectMode('orders');
    input.value = query = '';
    offset = 0;
    results.replaceChildren();
    feedback.textContent = '';
    pages.hidden = true;
  });
})();
