'use strict';
(async () => {
  // Only the wizard on loopback accepts its own ephemeral browser ticket.
  // A direct HTTPS session always starts at the regular access form.
  const wizard = location.protocol === 'http:' && location.hostname === '127.0.0.1';
  const ticket = wizard && /^#[0-9a-f]{64}$/.test(location.hash) ? location.hash.slice(1) : '';
  if (ticket || !wizard && (location.hash || location.search)) history.replaceState(null, '', location.pathname);
  const control = document.getElementById('serverHost');
  if (control) {
    control.value = location.origin;
    control.readOnly = true;
  }
  if (location.protocol === 'https:') {
    const description = document.querySelector('#panelAccessGate .mw-access-description');
    if (description) description.textContent = 'Адрес сервера — ' + location.host +
      '. Введите ключ доступа к веб-панели из файла https.key. После обновления страницы войдите заново.';
    if (els.panelAccessKey) els.panelAccessKey.placeholder = 'Ключ доступа к веб-панели';
    const clear = () => {
      state.apiKey = '';
      state.panelUnlocked = false;
      if (els.panelAccessKey) els.panelAccessKey.value = '';
      if (els.apiKey) els.apiKey.value = '';
      document.documentElement.classList.add('panel-access-locked');
    };
    window.addEventListener('pagehide', clear);
    window.addEventListener('pageshow', event => { if (event.persisted) location.reload(); });
    if (els.connectBtn) {
      const signOut = document.createElement('button');
      signOut.type = 'button';
      signOut.className = 'btn';
      signOut.textContent = 'Выйти';
      signOut.addEventListener('click', () => { clear(); location.replace(location.pathname); });
      els.connectBtn.after(signOut);
    }
  }
  document.getElementById('supportAuthorBtn')?.addEventListener('click', () => {
    const dialog = document.createElement('dialog');
    dialog.style.cssText = 'background:#1b1c20;border:1px solid #494b51;color:#eee;border-radius:12px;padding:24px';
    dialog.innerHTML = '<h2>Команда MOD+ и проект MIDWAY</h2><p>Добровольная поддержка на WarGM</p>';
    for (const [label, id] of [['PvE', 70946], ['PvP', 82031], ['PvE HARD', 83466]]) {
      const link = document.createElement('a');
      link.textContent = label;
      link.href = 'https://wargm.ru/server/' + id;
      link.rel = 'noopener noreferrer';
      link.target = '_blank';
      link.style.cssText = 'color:#ffb569;margin-right:18px';
      dialog.append(link);
    }
    const close = document.createElement('button');
    close.className = 'btn';
    close.textContent = 'Закрыть';
    close.onclick = () => dialog.close();
    dialog.append(close);
    dialog.onclose = () => dialog.remove();
    document.body.append(dialog);
    dialog.showModal();
  });
  const session = wizard && (ticket || sessionStorage.getItem('hostLinkSession'));
  // Both entry points share one pending operation and one connection snapshot.
  let shopPending = false;
  const statuses = {
    new: 'в очереди', reserved: 'в обработке', issued: 'команда принята',
    confirming: 'ожидают ответа магазина', confirmed: 'подтверждены в магазине',
    offline: 'получатель недоступен', unsupported: 'нет способа выдачи',
    waiting: 'ожидают выдачи', review: 'нужна проверка получения'
  };
  function checkReceipts(data) {
    if (!data || data.ok === false || data.success === false || data.error ||
        !Array.isArray(data.results) || !Array.isArray(data.review) ||
        data.results.length >= 500 || data.review.length > 100) throw new Error();
    const orders = new Map(), tickets = new Set(), pending = new Set();
    for (const row of data.results) {
      if (typeof row?.operationId !== 'string' || !/^[1-9]\d{0,29}$/.test(row.operationId) ||
          orders.has(row.operationId) || typeof row.status !== 'string' ||
          !Object.hasOwn(statuses, row.status)) throw new Error();
      orders.set(row.operationId, row.status);
      if (row.status === 'review') pending.add(row.operationId);
    }
    // Validate the entire batch before displaying the first approval prompt.
    for (const row of data.review) {
      if (!pending.delete(row?.order) || typeof row.ticket !== 'string' ||
          !/^[a-f0-9]{32}$/.test(row.ticket) || tickets.has(row.ticket) ||
          typeof row.steamId !== 'string' || !/^7656119\d{10}$/.test(row.steamId) ||
          (row.items != null) === (row.reward != null)) throw new Error();
      if (row.reward != null) {
        describeReward(row.reward);
      } else {
        if (typeof row.items !== 'string' || row.items.length > 19700 || row.items.includes('..')) throw new Error();
        const parts = row.items.split(';');
        if (parts.length > 100 || !parts.every(part =>
          /^(?=.*[A-Za-z])[A-Za-z0-9_.-]{1,192}\|(?:[1-9]\d?|100)$/.test(part))) throw new Error();
      }
      tickets.add(row.ticket);
    }
    if (pending.size) throw new Error();
    return orders;
  }
  function describeReward(value) {
    if (typeof value !== 'string' || value.length > 96 || /[^a-z0-9_|]/.test(value)) throw new Error();
    const [mode, ...fields] = value.split('|');
    const count = (s, min=1, max=2147483647) => /^(0|[1-9]\d{0,9})$/.test(s) && +s>=min && +s<=max;
    if (fields.length===1 && count(fields[0])) {
      if (mode==='fame') return 'Прибавить очки славы — ' + fields[0];
      if (mode==='setfame') return 'Установить очки славы — ' + fields[0];
      if (value==='cargodropplayer|1') return 'Сброс груза у игрока';
    }
    if (mode==='attributes' && fields.length===4 && fields.every((s,i)=>count(s,1,i===0 ? 8 : 5))) {
      return 'Сила / Телосложение / Ловкость / Интеллект — ' + fields.join(' / ');
    }
    if ((mode==='allskills' && fields.length===2 ||
         mode==='skill' && fields.length===3 && /^[a-z][a-z0-9_]{0,47}$/.test(fields[0])) &&
        count(fields.at(-2),1,4) && count(fields.at(-1),0)) {
      return (mode==='skill' ? 'Навык ' + fields[0] : 'Все навыки') +
        ', уровень ' + fields.at(-2) + ', опыт ' + fields.at(-1);
    }
    throw new Error();
  }
  function queueText(action, data, store) {
    if (!data || data.ok === false || data.success === false || data.error) throw new Error();
    const lines = [];
    if (action === 'sync') {
      if (data.synced !== true || ![data.fetched,data.pending,data.skipped].every(n => Number.isSafeInteger(n) && n >= 0)
          || data.fetched !== data.pending + data.skipped) throw new Error();
      lines.push(store + '. Получено заказов — ' + data.fetched + ', в очереди — ' + data.pending +
        ', пропущено — ' + data.skipped + '.', 'Синхронизация не запускает выдачу или подтверждение.');
    } else {
      if (!Array.isArray(data.pending)) throw new Error();
      lines.push(store + '. Заказов на момент синхронизации — ' + data.pending.length + '.');
      if (Number.isFinite(Date.parse(data.syncedUtc))) {
        lines.push('Список обновлён ' + new Date(data.syncedUtc).toLocaleString('ru-RU') + '.');
      }
    }
    if (store === 'GameStores') lines.push('Проверены корзины игроков, которые были в сети при синхронизации.');
    // Display only the relevant fields, as plain text, never raw JSON or credentials.
    const label = value => String(value ?? '').replace(/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g, ' ').slice(0,120);
    const rows = action === 'pending' ? data.pending : data.skippedPreview || [];
    if (!Array.isArray(rows)) throw new Error();
    if (action === 'sync' && rows.length) lines.push('Примеры пропущенных заказов');
    for (const row of rows) {
      if (!row?.operationId) throw new Error();
      const details = [label(row.title || row.offerId)];
      if (action === 'sync') details.push(label(row.reason));
      else {
        if (typeof row.steamId === 'string' && /^7656119\d{10}$/.test(row.steamId)) details.push('Steam ID ' + row.steamId);
        if (Number.isSafeInteger(row.quantity) && row.quantity > 0) details.push(row.quantity + ' шт.');
        if (row.deliveryEligible === false) details.push('нужна проверка правила или получателя');
      }
      lines.push('№' + label(row.operationId) + ' · ' + details.filter(Boolean).join(' · '));
    }
    return lines.join('\n');
  }
  function moduleResult() {
    let output = els.moduleActions.querySelector('[data-wargm-result]');
    if (!output) {
      output = document.createElement('pre');
      output.dataset.wargmResult = 'true';
      output.className = 'result compact';
      output.style.cssText = 'flex:1 1 100%;min-width:0;max-height:18rem;overflow:auto;overflow-wrap:anywhere';
      output.setAttribute('role','status');
      output.tabIndex = 0;
      els.moduleActions.appendChild(output);
    }
    output.scrollTop = 0;
    return output;
  }
  globalThis.runWargmAction = async function (action, target, evt, shop = 'wargm') {
    const gameStores = shop === 'gamestores', store = gameStores ? 'GameStores' : 'WarGM';
    if (shopPending || evt?.detail > 1 || !state.panelUnlocked ||
        !(gameStores || shop === 'wargm') ||
        !['sync', 'pending', 'deliver-pending', 'confirm-delivered'].includes(action) &&
        !(gameStores && action === 'process')) return;
    const connection = moduleReadContext(), selection = state.moduleSelectionGeneration;
    const moduleKey = state.selectedModule, fromModule = target === els.moduleActions;
    if (fromModule ? moduleKey !== shop + '-shop' : gameStores) return;
    const reading = action === 'pending' || action === 'sync';
    const current = () => state.panelUnlocked && moduleReadContextMatches(connection) &&
      (!fromModule || (selection === state.moduleSelectionGeneration && moduleKey === state.selectedModule));
    const confirming = action === 'confirm-delivered';
    const request = async body => {
      if (!current()) throw new Error();
      const data = await api('/api/' + shop + '/' + action, action === 'pending' ? {} : {method:'POST', body:JSON.stringify(body)});
      if (!current()) throw new Error();
      return data;
    };
    shopPending = true;
    try {
      // The separate service button already has a capture-phase confirmation.
      if (fromModule && !reading && !window.confirm(confirming
          ? 'Подтвердить в ' + store + ' заказы по квитанциям сервера? Для части наград потребуется отдельная проверка.'
          : action === 'process' ? 'Проверить и выдать заказы GameStores игрокам в сети и подтвердить выдачу транспорта и валюты?'
          : 'Начать выдачу проверенных заказов ' + store + ' игрокам на этом сервере?')) return;
      if (!current()) return;
      const el = fromModule ? moduleResult() : target;
      const present = (text, tone = 'info') => {
        if (!el || el.isConnected === false) pushPanelNotice(text.split('\n')[0], tone);
        return text;
      };
      await showActionResult(el, async () => {
        let accepted = 0, checking = '';
        try {
          const data = await request({});
          if (reading) return present(queueText(action, data, store));
          const orders = checkReceipts(data), review = data.review;
          if (!confirming && review.length) throw new Error();
          for (const row of review) {
            if (!current()) throw new Error();
            checking = row.order;
            const items = row.reward != null ? describeReward(row.reward) : row.items.replaceAll('|', ' × ').replaceAll(';', '\n');
            if (!window.confirm('Заказ ' + store + ' №' + row.order + '\nSteam ID ' + row.steamId +
                '\n\nПодтверждайте только после проверки получения всей награды игроком. ' +
                'Отправить подтверждение в магазин?\n\n' + items)) continue;
            const verified = checkReceipts(await request({reviewed:row.order, ticket:row.ticket}));
            if (verified.size !== 1 || verified.get(row.order) !== 'confirmed') throw new Error();
            orders.set(row.order, 'confirmed');
            accepted++;
          }
          if (!current()) throw new Error();
          if (!orders.size) return present(store + '. Нет подходящих заказов для этого действия.');
          const counts = new Map();
          for (const status of orders.values()) counts.set(status, (counts.get(status) || 0) + 1);
          return present(store + '. ' + Array.from(counts, ([key,n]) => statuses[key] + ' — ' + n).join(', ') +
            '.' + (counts.has('issued') ? ' Принятая команда не гарантирует получение покупки.' : '') +
            '\n' + Array.from(orders, ([id,status]) => '№' + id + ' · ' + statuses[status]).join('\n'));
        } catch (error) {
          if (reading) {
            const detail = current() && [200,400,403,409,502].includes(error?.httpStatus)
              ? error.message : 'Не удалось проверить ответ. Проверьте подключение и настройки магазина.';
            return present(store + '. ' + detail, 'error');
          }
          const prefix = store + '. ' + (accepted ? 'Проверено и подтверждено заказов — ' + accepted + '. ' : '');
          const reason = current() && [400, 403, 409].includes(error?.httpStatus)
            ? error.message + ' ' : '';
          return present(prefix + reason + 'Результат' + (checking ? ' заказа №' + checking : '') +
            ' не подтверждён. Не повторяйте действие. Сверьте журнал выдачи и очередь магазина.', 'error');
        }
      });
    } finally {
      shopPending = false;
    }
  };
  if (session) {
    try {
      await verifyPanelCredentials(session, '');
      sessionStorage.setItem('hostLinkSession', session);
      startAuthenticatedPanel();
    } catch {
      sessionStorage.removeItem('hostLinkSession');
      setPanelAccessError('Сервер не подтвердил подключение. Проверьте запуск панели и доступ к файлам.');
    }
  }
  if (els.apiKey) els.apiKey.value = '';
  document.title = 'ScumNeDjin · MOD+ и MIDWAY';
})();
