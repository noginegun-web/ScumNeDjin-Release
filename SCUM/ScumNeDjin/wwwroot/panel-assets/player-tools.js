/* Read-only player tools shared by direct panels and the website. */
(() => {
  'use strict';
  const id = value => String(value ?? '').trim();
  const steam = value => /^\d{17}$/.test(id(value)) ? id(value) : '';
  const profile = value => /^[1-9]\d*$/.test(id(value)) ? id(value) : '';
  const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

  async function copyText(value, returnFocus) {
    const text = String(value ?? '');
    if (!text) return false;
    try {
      if (navigator.clipboard?.writeText) { await navigator.clipboard.writeText(text); return true; }
    } catch (_) { /* HTTP panels and denied clipboard permissions use selection copying. */ }
    const previous = returnFocus || document.activeElement;
    const input = document.createElement('textarea');
    input.value = text;
    input.setAttribute('readonly', '');
    input.style.cssText = 'position:fixed;left:0;top:0;width:1px;height:1px;opacity:0';
    document.body.appendChild(input);
    try { input.focus({preventScroll:true}); input.select(); return document.execCommand('copy') === true; }
    catch (_) { return false; }
    finally { input.remove(); if (previous?.isConnected) previous.focus({preventScroll:true}); }
  }

  function samePlayer(row, player) {
    const selected = steam(player.steamId), actor = steam(row.steamId);
    if (selected && actor) return selected === actor;
    return !!profile(player.profileId) && profile(player.profileId) === profile(row.profileId);
  }

  function eligibleProperty(row, player) {
    if (row.kind !== 'lockpick') return false;
    const target = id(row.targetObject).toLowerCase();
    if (row.targetKind === 'practice' || /lockpick(?:ing)?board|practice/.test(target)) return false;
    const owner = steam(row.ownerSteamId), ownerProfile = profile(row.ownerProfileId);
    if (!owner && !ownerProfile) return false;
    if ((owner && [steam(player.steamId), steam(row.steamId)].includes(owner)) ||
        (ownerProfile && [profile(player.profileId), profile(row.profileId)].includes(ownerProfile))) return false;
    // Some mod vehicles are labelled "world" by the older generic Cargo classifier.
    if (/^(?:zzmidway_bp_mh6_cargo_c|скайлайн_ic_c)(?:\b|\()/i.test(target)) return true;
    if (/item_container_c(?:\b|\()/i.test(target)) return true;
    return ['door','vehicle','chest'].includes(row.targetKind);
  }

  function summarizeLocks(rows, player) {
    const result = {status:'ready', successes:0, failures:0, attempts:0, successRate:null, failureRate:null, invalid:0};
    const seen = new Set();
    for (const row of rows) {
      if (!row || !samePlayer(row, player) || !eligibleProperty(row, player)) continue;
      const eventId = id(row.eventId);
      if (eventId && seen.has(eventId)) continue;
      if (eventId) seen.add(eventId);
      if (typeof row.success !== 'boolean' || !Number.isSafeInteger(row.failedAttempts) || row.failedAttempts < 0) { result.invalid++; continue; }
      result.successes += Number(row.success);
      result.failures += row.failedAttempts;
    }
    result.attempts = result.successes + result.failures;
    if (result.attempts >= 10) {
      result.successRate = Math.round(result.successes * 1000 / result.attempts) / 10;
      result.failureRate = Math.round((100 - result.successRate) * 10) / 10;
    }
    return result;
  }

  let cache = null, pending = null;
  const currentScope = () => [state.apiBase, state.apiKey, state.apiConnectionGeneration];
  const sameScope = scope => scope && scope.every((value, index) => value === currentScope()[index]);
  function peekLocks(player) {
    if (!cache || !sameScope(cache.scope) || Date.now() - cache.at >= 60000) return null;
    const sid = steam(player.steamId), pid = profile(player.profileId), key = sid + '|' + pid;
    if (!cache.summaries.has(key)) {
      const rows = sid ? [...(cache.bySteam.get(sid) || []), ...(cache.noSteamByProfile.get(pid) || [])] : cache.byProfile.get(pid) || [];
      cache.summaries.set(key, summarizeLocks(rows, player));
    }
    return cache.summaries.get(key);
  }
  async function loadLocks(player, force = false) {
    if (force || !cache || !sameScope(cache.scope) || Date.now() - cache.at >= 60000) {
      if (!pending || !sameScope(pending.scope)) {
        const request = {scope:currentScope()};
        request.promise = api('/api/module-state?key=operations-minigames-v3&limit=5000').then(operationsPayload).then(rows => {
          if (!Array.isArray(rows)) throw new Error('История вскрытий не получена.');
          if (!sameScope(request.scope)) throw new Error('Сервер изменён.');
          const next = {scope:request.scope, at:Date.now(), bySteam:new Map(), byProfile:new Map(), noSteamByProfile:new Map(), summaries:new Map()};
          const add = (map, key, row) => { if (key) { if (!map.has(key)) map.set(key, []); map.get(key).push(row); } };
          for (const row of rows.slice(-5000)) {
            if (!row || row.kind !== 'lockpick') continue;
            add(next.bySteam, steam(row.steamId), row);
            add(next.byProfile, profile(row.profileId), row);
            if (!steam(row.steamId)) add(next.noSteamByProfile, profile(row.profileId), row);
          }
          cache = next;
        }).finally(() => { if (pending === request) pending = null; });
        pending = request;
      }
      await pending.promise;
    }
    return player ? peekLocks(player) : null;
  }

  function renderLocks(summary) {
    const title = '<h3>Взломы имущества игроков</h3><p class="hint">Двери, транспорт и сундуки других игроков — общая статистика.</p>';
    if (!summary || summary.status === 'loading') return `<section class="player-lock-summary" aria-live="polite">${title}<p>Загружаю историю вскрытий…</p></section>`;
    if (summary.status !== 'ready') return `<section class="player-lock-summary">${title}<p>История временно недоступна. Нажми «Обновить» в статистике.</p></section>`;
    const number = value => Number(value).toLocaleString('ru-RU');
    return `<section class="player-lock-summary" aria-live="polite">${title}<div class="player-lock-counts"><article><strong>${number(summary.attempts)}</strong><span>Всего попыток</span></article><article><strong>${number(summary.successes)}</strong><span>Успешных</span></article><article><strong>${number(summary.failures)}</strong><span>Неуспешных</span></article></div>
      <div class="player-lock-rates"><article><strong>${summary.successRate === null ? '—' : number(summary.successRate) + '%'}</strong><span>Успешные попытки</span></article><article><strong>${summary.failureRate === null ? '—' : number(summary.failureRate) + '%'}</strong><span>Неуспешные попытки</span></article></div>
      ${summary.attempts < 10 ? `<p class="hint">Проценты появятся с 10 попыток. Сейчас: ${number(summary.attempts)} из 10.</p>` : ''}
      <p class="hint">Без мировых контейнеров, своих объектов и записей без владельца. По сохранённой истории сервера (до 5000 событий).</p>
      ${summary.invalid ? `<p class="hint">Записей с неполными результатами, исключённых из расчёта: ${esc(summary.invalid)}.</p>` : ''}</section>`;
  }
  window.ScumPlayerTools = {copyText, summarizeLocks, loadLocks, peekLocks, renderLocks};
})();
