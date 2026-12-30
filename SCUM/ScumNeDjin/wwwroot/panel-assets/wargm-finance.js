(function (root) {
  'use strict';
  const cache = new Map();
  const DAY = 86400;
  const esc = value => String(value ?? '').replace(/[&<>"']/g, ch => ({'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'}[ch]));
  const integer = value => Number.isSafeInteger(value) && value >= 0;
  const cents = value => integer(value) ? BigInt(value) : null;
  const date = (epoch, offset) => new Date((epoch + offset * 3600) * 1000).toISOString().slice(0, 10);
  const money = value => {
    if (value === null || value === undefined) return '—';
    const n = BigInt(value), sign = n < 0n ? '−' : '', abs = n < 0n ? -n : n;
    return `${sign}${new Intl.NumberFormat('ru-RU').format(abs / 100n)},${String(abs % 100n).padStart(2, '0')} ₽`;
  };
  const time = epoch => epoch ? new Date(epoch * 1000).toLocaleString('ru-RU') : 'ещё нет снимка';

  function summarize(snapshot, length, serverId, now = Date.now() / 1000) {
    const offset = Number.isInteger(snapshot.utcOffsetHours) ? snapshot.utcOffsetHours : 3;
    const wanted = Array.from({length}, (_, i) => date(now - i * DAY, offset));
    const days = new Map((snapshot.days || []).map(day => [day.date, day]));
    const failed = new Set(snapshot.failedDates || []), seen = new Set(), products = new Map();
    let revenue = 0n, donations = 0n, paidOrders = 0, bonusOrders = 0, pending = 0, canceled = 0, pendingAmount = 0n;
    let covered = 0, received = 0, duplicate = false, malformed = false;
    for (const dayDate of wanted) {
      const day = days.get(dayDate);
      if (!day || !Array.isArray(day.orders)) continue;
      received++;
      if (day.complete === true && !failed.has(dayDate)) covered++;
      for (const op of day.orders) {
        if (!op || !/^\d{1,20}$/.test(String(op.id || ''))) { malformed = true; continue; }
        const identity = String(op.id);
        if (seen.has(identity)) { duplicate = true; continue; }
        seen.add(identity);
        if (serverId && String(op.serverId) !== String(serverId)) continue;
        if (op.status === 'pending' || op.status === 'delivery') { pending++; if(op.currency==='credit' && cents(op.amountMinor)!==null) pendingAmount+=cents(op.amountMinor); continue; }
        if (op.status === 'canceled' || op.status === 'error') { canceled++; continue; }
        if (op.status !== 'success') { malformed = true; continue; }
        const amount = cents(op.amountMinor);
        if (amount === null || !integer(op.quantity) || op.quantity < 1 || !['credit','bonus'].includes(op.currency)) { malformed = true; continue; }
        if (op.currency === 'credit') {
          revenue += amount; paidOrders++;
          if (op.type === 'donate') donations += amount;
        } else bonusOrders++;
        if (op.type !== 'shop') continue;
        const productKey = op.offerId ? String(op.offerId) : `without-offer:${op.title || op.id}`;
        const product = products.get(productKey) || {id:productKey, offerId:op.offerId || '', title:op.title || `Операция #${op.id}`, orders:0, quantity:0, bonusOrders:0, revenue:0n};
        product.orders++; product.quantity += op.quantity;
        if (op.currency === 'bonus') product.bonusOrders++;
        else product.revenue += amount;
        products.set(productKey, product);
      }
    }
    return {length, revenue, donations, paidOrders, bonusOrders, pending, pendingAmount, canceled, covered, received,
      complete: covered === length && !duplicate && !malformed,
      duplicate, products:[...products.values()].sort((a,b) => b.orders-a.orders || b.quantity-a.quantity || a.id.localeCompare(b.id))};
  }

  function withdrawals(snapshot, length = 30, now = Date.now() / 1000) {
    const ordered = [...new Map((snapshot.snapshots || []).filter(row => row && integer(row.at) &&
      cents(row.balancesMinor?.rub) !== null && row.at <= now).map(row => [row.at, row])).values()].sort((a,b) => a.at-b.at);
    let decreases = 0n, comparisons = 0, gaps = false;
    const changes = [];
    for (let i=1; i<ordered.length; i++) {
      const before = ordered[i-1], after = ordered[i];
      // A comparison straddling the boundary is not attributable to this period.
      if (before.at < now-length*DAY) continue;
      const delta = BigInt(after.balancesMinor.rub)-BigInt(before.balancesMinor.rub);
      comparisons++;
      if (after.at-before.at > 1.5*(snapshot.intervalSeconds || 21600)) gaps = true;
      if (delta < 0n) decreases -= delta;
      changes.push({at:after.at, beforeAt:before.at, balance:BigInt(after.balancesMinor.rub), delta});
    }
    const payouts=changes.filter(row=>row.delta<0n).reverse();
    return {amount:comparisons ? decreases : null, comparisons, gaps, payouts, changes:changes.reverse().slice(0,12), since:ordered[0]?.at};
  }

  function render(snapshot, view, now = Date.now()/1000) {
    if (!snapshot || snapshot.schema !== 1 || snapshot.status === 'waiting') return '<p class="wf-note">Первый сбор ещё не завершён. История появится после запуска обновлённого серверного модуля с настроенным WARGM.</p>';
    const server = view.scope === 'server' ? snapshot.serverId : '';
    const periods = [1,7,30].map(n => summarize(snapshot, n, server, now));
    const selected = periods.find(p => p.length === view.period) || periods[2];
    const estimate = withdrawals(snapshot, 30, now);
    const balance = snapshot.balance;
    const stale = !balance?.at || now-balance.at > Math.max(300,1.5*(snapshot.intervalSeconds||21600)) || snapshot.balanceError;
    const amount = cents(balance?.balancesMinor?.rub), hold = cents(balance?.holdMinor?.rub);
    const metric = (label,value,sub='') => `<div class="wf-metric"><span>${esc(label)}</span><strong>${esc(value)}</strong><small>${esc(sub)}</small></div>`;
    const products = selected.products.slice(0,10).map((p,index) => `<tr><td>${index+1}</td><td><b>${esc(p.title)}</b><small>${p.offerId?'#'+esc(p.offerId):'Без ID товара в WARGM'}</small></td><td>${p.orders}</td><td>${p.quantity}</td><td>${esc(money(p.revenue))}</td><td>${p.bonusOrders}</td></tr>`).join('');
    const history = estimate.changes.map(row => `<tr><td>${esc(time(row.at))}</td><td>${esc(money(row.balance))}</td><td>${row.delta>0n?'+':''}${esc(money(row.delta))}</td></tr>`).join('');
    const payouts = estimate.payouts.map(row => `<tr><td>${esc(time(row.beforeAt))} — ${esc(time(row.at))}</td><td>${esc(money(-row.delta))}</td></tr>`).join('');
    const interval = Math.round((snapshot.intervalSeconds || 21600)/60);
    const inProcess = cents(balance?.inProcessMinor?.rub);
    const offset = Number(snapshot.utcOffsetHours || 0);
    return `<div class="wf-wallet">
      <p class="wf-note">Общий кошелёк магазина #${esc(snapshot.shopId)} — один для всех его серверов.</p>
      <div class="wf-metrics">
        ${metric('Баланс WARGM',money(amount),stale?'Снимок устарел или обновление не удалось':'По последнему снимку')}
        ${metric('В холде',money(hold),'Отдельное поле WARGM; к балансу не прибавляется')}
        ${metric('Выведено · 30 дней',money(estimate.amount),estimate.comparisons?`По снижению баланса · событий: ${estimate.payouts.length}`:'Нужны минимум два снимка')}
        ${metric('В обработке WARGM',money(inProcess),inProcess===null?'Поле отсутствует в старом снимке':'Отдельная сумма по данным WARGM')}
      </div>
      <p class="wf-note ${stale?'wf-warning':''}">Снимок: ${esc(time(balance?.at))}. Автосбор каждые ${interval} мин. ${snapshot.collecting?'Сейчас загружается история…':`Следующий сбор: ${esc(time(snapshot.nextAt))}.`}</p>
      <p class="wf-note">Снижение баланса учитывается как вывод и не уменьшает доход от продаж. Показана обнаруженная сумма: поступления между снимками могут скрыть часть вывода. Время — интервал обнаружения, а не банковская дата выплаты.${estimate.since?` Наблюдение с ${esc(time(estimate.since))}.`:''}${estimate.gaps?' Есть пропуски между снимками.':''}</p>
      <p class="wf-note">Комиссия WARGM: ставка не подтверждена; сумма после комиссии не рассчитывается. Комиссия платёжного сервиса и личные налоги владельца — разные расходы.</p>
      <details class="wf-history"><summary>Выводы за 30 дней · ${estimate.payouts.length}</summary><div class="wf-table-wrap"><table><thead><tr><th>Между снимками</th><th>Выведено с баланса</th></tr></thead><tbody>${payouts||'<tr><td colspan="2">Снижения баланса за период не зафиксированы.</td></tr>'}</tbody></table></div></details>
    </div>
    <div class="wf-stat-head"><h4>Доход и покупки</h4><label>Область <select data-wf-scope aria-label="Область статистики"><option value="server" ${view.scope==='server'?'selected':''}>Этот сервер #${esc(snapshot.serverId || 'не задан')}</option><option value="shop" ${view.scope==='shop'?'selected':''}>Весь магазин</option></select></label></div>
    <div class="wf-metrics">${periods.map(p => metric(p.length===1?'Сегодня':`За ${p.length} дней`,p.received?money(p.revenue):'—',`Платных операций: ${p.paidOrders}${p.complete?'':` · неполные данные (${p.covered}/${p.length} дней)`}`)).join('')}</div>
    <p class="wf-note">Сумма успешных платных покупок и донатов до комиссий и выводов. Бонусы, ожидающие и отменённые операции не входят в доход. Календарные дни, включая сегодня, UTC${offset>=0?'+':''}${offset}.</p>
    <div class="wf-stat-head"><h4>Чаще всего покупают</h4><label>Период <select data-wf-period aria-label="Период популярных товаров"><option value="1" ${view.period===1?'selected':''}>Сегодня</option><option value="7" ${view.period===7?'selected':''}>7 дней</option><option value="30" ${view.period===30?'selected':''}>30 дней</option></select></label></div>
    ${!selected.complete?'<p class="wf-note wf-warning">Показаны только полученные операции. Есть пропущенные даты, ошибка ответа или достигнут лимит WARGM (500 операций за день).</p>':''}
    <div class="wf-table-wrap"><table><thead><tr><th>№</th><th>Товар</th><th>Покупок</th><th>Штук</th><th>Оплачено</th><th>За бонусы</th></tr></thead><tbody>${products || '<tr><td colspan="6">За выбранный период покупок в полученных данных нет.</td></tr>'}</tbody></table></div>
    <p class="wf-note">Рейтинг по числу успешных покупок, включая бонусные. Платных: ${selected.paidOrders}; бонусных: ${selected.bonusOrders}; ожидают: ${selected.pending} (${esc(money(selected.pendingAmount))} платных); отменены / ошибка: ${selected.canceled}. Ожидающие операции проверяются повторно.</p>
    <details class="wf-history"><summary>Изменения баланса · последние снимки</summary><div class="wf-table-wrap"><table><thead><tr><th>Время</th><th>Баланс</th><th>Изменение</th></tr></thead><tbody>${history || '<tr><td colspan="3">История начнётся со второго снимка.</td></tr>'}</tbody></table></div></details>`;
  }

  function mount(container, request, scope) {
    container.querySelector('[data-wargm-finance]')?.remove();
    const host = document.createElement('section');
    host.className = 'wf-panel card'; host.dataset.wargmFinance = 'true';
    host.innerHTML = '<div class="wf-heading"><div><span class="wf-kicker">WARGM</span><h3>Финансы и продажи</h3></div><button type="button" class="mini-action" data-wf-refresh>Обновить данные</button></div><p class="wf-feedback" role="status"></p><div data-wf-content></div>';
    container.prepend(host);
    const content = host.querySelector('[data-wf-content]'), feedback = host.querySelector('.wf-feedback'), refresh = host.querySelector('[data-wf-refresh]');
    const view = {scope:'server',period:30};
    let snapshot = cache.get(scope)?.data || null;
    let poll = null, queued = null, failures = 0, loading = false;
    const draw = () => { if (host.isConnected) content.innerHTML = render(snapshot, view); };
    const pollLater = () => {
      clearTimeout(poll);
      if (host.isConnected) poll = setTimeout(() => load(true), failures ? Math.min(60000,15000*failures) : (snapshot?.collecting || queued ? 10000 : 60000));
    };
    const bounded = promise => new Promise((resolve,reject) => {
      const timer=setTimeout(()=>reject(new Error('finance_timeout')),45000);
      Promise.resolve(promise).then(value=>{clearTimeout(timer);resolve(value);},error=>{clearTimeout(timer);reject(error);});
    });
    async function load(force = false) {
      if (!host.isConnected || loading) return;
      loading = true;
      try {
        let entry = cache.get(scope);
        if (!entry || force || Date.now()-entry.at > 60000) {
          // Deduplicate rapid tab switches while preserving per-connection scope.
          if (!entry?.promise) {
            entry = {data:entry?.data,at:Date.now(),promise:bounded(request('/api/wargm/finance'))};
            cache.set(scope,entry);
            if (cache.size > 8) cache.delete(cache.keys().next().value);
          }
          entry.data = await entry.promise;
          entry.promise = null; entry.at = Date.now();
        } else if (entry.promise) {
          entry.data = await entry.promise; entry.promise = null;
        }
        if (!host.isConnected) return;
        snapshot = entry.data;
        failures=0;
        if (queued && (snapshot?.attemptAt > queued.baseline || queued.inProgress && snapshot?.attemptAt === queued.baseline) && !snapshot.collecting) {
          queued = null; feedback.textContent = snapshot.balanceError || snapshot.failedDates?.length ? 'Обновлено частично. Недоступные данные будут запрошены повторно.' : 'Данные обновлены.';
        } else if(queued && Date.now()-queued.started>10*60000) {
          queued=null; feedback.textContent='Сбор пока не завершён. Последние полученные данные сохранены; проверка продолжится автоматически.';
        } else if(!queued) {
          feedback.textContent = snapshot?.balanceError || snapshot?.failedDates?.length ? 'Часть данных пока недоступна. Повторное обновление выполняется автоматически.' : '';
        }
        draw();
      } catch (_) {
        cache.delete(scope); failures++;
        if (host.isConnected) {
          feedback.textContent = 'Не удалось прочитать свежую статистику. Последние данные сохранены; повторим запрос автоматически.';
          draw();
        }
      } finally {
        loading=false;pollLater();
      }
    }
    host.addEventListener('change', event => {
      event.stopPropagation(); // Financial filters must not edit the module's settings draft.
      if (event.target.matches('[data-wf-scope]')) view.scope = event.target.value === 'shop' ? 'shop' : 'server';
      if (event.target.matches('[data-wf-period]')) view.period = Number(event.target.value);
      draw();
    });
    refresh.addEventListener('click', async event => {
      event.stopPropagation();
      refresh.disabled = true;
      try {
        const receipt = await bounded(request('/api/wargm/finance/refresh', {method:'POST'}));
        if (!host.isConnected) return;
        queued = {baseline:receipt?.attemptAt ?? snapshot?.attemptAt ?? 0,inProgress:!!snapshot?.collecting,started:Date.now()};
        feedback.textContent = `Обновление запланировано. Минимальный интервал: ${receipt?.cooldownSeconds || snapshot?.refreshCooldownSeconds || 300} сек. Загрузка истории выполняется в фоне.`;
        await load(true);
      } catch (_) {
        if (host.isConnected) feedback.textContent = 'Не удалось запланировать обновление.';
      } finally { refresh.disabled = false; }
    });
    draw(); load();
  }
  root.WargmFinance = {mount, summarize, withdrawals, render, money};
})(globalThis);
