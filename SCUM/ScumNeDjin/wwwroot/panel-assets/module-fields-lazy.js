/* Load when opening the module editor. See ensureModuleFieldsBundle in app.js. */
// /api/plugins already includes server flags. Keep the display snapshot
// separate from strict editor reads, revision checks and write permissions.
function serverModuleFlag(row) {
  if (row.synthetic || row.migrationRequired || row.legacyAliasConflict || row.runtimeConfigActive === false) return null;
  const config = row.config;
  if (config != null && (typeof config !== 'object' || Array.isArray(config))) return null;
  const flags = [];
  for (const obj of [row, config]) {
    for (const key of ['Enabled', 'enabled']) {
      if (obj && Object.prototype.hasOwnProperty.call(obj, key)) flags.push(obj[key]);
    }
  }
  return flags.length && flags.every(value => typeof value === 'boolean' && value === flags[0]) ? flags[0] : null;
}

function moduleDisplayEnabled(row) {
  if (!row || state.modulesLoadError || !moduleReadContextMatches(state.modulesListContext)) return null;
  const verified = moduleConfiguredEnabled(row);
  if (verified !== null) return verified;
  if (row.configRead && !(moduleUsesLegacyConfig(row.key) && moduleConfigIsVerified(row))) return null;
  return row.advertised && !row.synthetic && typeof row.listedEnabled === 'boolean' ? row.listedEnabled : null;
}

function moduleDisplayLabel(row, enabled) {
  if (enabled !== null && moduleConfiguredEnabled(row) === null) {
    return enabled ? 'Включён по данным сервера' : 'Выключен по данным сервера';
  }
  return moduleStatusLabel(row);
}

function ensurePanelModules(modules) {
  const list = Array.isArray(modules) ? modules.filter(module => module && typeof module.key === 'string' && module.key.trim())
    .map(module => Object.assign({}, module, { advertised: true, configRead: null, listedEnabled: serverModuleFlag(module) })) : [];
  return list;
}

async function hydratePanelModules(list, context = moduleReadContext(), current = () => moduleReadContextMatches(context), publishRead = () => {}, onlyKey = null) {
  const hydrateKeys = [...new Set([
    ...list.map(module => String(module && module.key || '').trim().toLowerCase()).filter(Boolean)])];
  const fallbackMeta = {
    'help-response': ['Меню команды /help', 'Свой текст справки, цвета и английская версия.', 'chat'],
    'mine-protection': ['Контроль установки мин', 'Предупреждение или перемещение нарушителя к собственной мине. Требуется подтверждённый источник мин и территорий.', 'players'],
    'bot-shop': ['Магазин', 'Пакеты за деньги со счёта: /botshop и /buy.', 'commerce'],
    'midway-menu': ['Игровое меню', 'Категории, карточки и команды клиентского меню.', 'players'],
    'daily-pack': ['Ежедневный пак', 'Ежедневная выдача предметов через безопасную очередь WelcomePack.', 'players'],
    'battlepass': ['Battlepass', '30-дневная серия наград за вход.', 'players'],
    'player-stats': ['Статистика игрока', 'Убийства, смерти, время в игре и уровень VIP по команде /stats.', 'players'],
    'vip-system': ['VIP игроки', 'VIP-участники, сроки и права модулей.', 'players'],
    'scheduled-events': ['Планировщик заданий', 'События сервера по времени.', 'server'],
    'money-transfer': ['Переводы денег', 'Игроки переводят деньги друг другу.', 'commerce'],
    'raid-alerts': ['Оповещение о взломе базы', 'Личные уведомления онлайн о взломе в зоне флага своего отряда.', 'players'],
    'item-upgrade': ['Апгрейд предметов', 'Платная замена предмета в руках.', 'commerce'],
    'base-loot-collector': ['Сбор лута базы', 'Команда /loot собирает лежащий лут в сундуки своего флага.', 'players'],
    'info-response': ['Ответ команды /info', 'Настраиваемое многострочное описание команд с безопасным возвратом к динамической информации.', 'chat'],
    'command-aliases': ['Команды игроков', 'Настройка слов вызова команд. Применяется после рестарта SCUM-сервера.', 'chat'],
    'zone-robot-schedule': ['Роботы по зонам', 'Расписание зонных команд.', 'events'],
    'panel-quests': ['Квесты сервера', 'Панельная квестовая доска.', 'events']
  };
  const readConfig = async key => {
    const existing = list.find(module => String(module && module.key || '').toLowerCase() === key);
    try {
      let parsed;
      if (key === 'battlepass') {
        await refreshPlayerBattlepassConfig(true);
        const read = state.playerBattlepassRead;
        if (!playerBattlepassReadContextMatches(read) || read.loading) throw new Error('Настройки Battlepass не прочитаны');
        parsed = read.result || { available: false, error: moduleConfigReadMessage('read_failed') };
      } else {
        parsed = readModuleConfigResult(await api(moduleConfigReadRoute(key)), key);
      }
      if (!parsed.available) {
        if (existing) existing.configRead = moduleConfigReadState(parsed, context);
        return;
      }
      const config = parsed.config;
      const meta = fallbackMeta[key] || [key, '', 'server'];
      const module = existing || {
        key,
        name: config.Name || meta[0],
        description: config.Description || meta[1],
        category: meta[2]
      };
      module.config = config;
      module.name = config.Name || module.name || key;
      module.description = config.Description || module.description || '';
      module.enabled = parsed.enabled;
      // The native endpoint reports legacy-alias state separately from the config.
      // Keep this read-only: the panel must never rename, merge, or delete a file.
      module.configDiagnostics = parsed.diagnostics;
      module.configRead = moduleConfigReadState(parsed, context);
      module.serverKnown = true;
      module.synthetic = false;
      if (!existing) list.push(module);
    } catch (_) {
      // Keep previous/template values only as data, never as a verified baseline.
      if (existing) existing.configRead = { available: false, readStatus: 'read_failed',
        error: moduleUsesLegacyConfig(key) ? 'Конфиг не получен: ошибка запроса или некорректный ответ' : moduleConfigReadMessage('read_failed'), context };
    }
  };
  const advertised = list.filter(module => module.advertised).map(module => module.key.toLowerCase());
  // This lazy bundle may be opened by an already-loaded older app.js.
  const retiredKeys = new Set(list.filter(module => module && module.config && module.config.Retired === true).map(module => module.key.toLowerCase()));
  const pending = new Set([...advertised, ...hydrateKeys].filter(key => !retiredKeys.has(key)));
  if (onlyKey !== null) {
    const key = String(onlyKey).toLowerCase();
    if (pending.has(key) && current()) {
      await readConfig(key);
      if (current()) publishRead(list.find(module => module.key.toLowerCase() === key));
    }
    return list;
  }
  // Keep one connection available for the selected editor.
  let priorityRead = null;
  const readKey = async key => {
    await readConfig(key);
    if (current()) publishRead(list.find(module => module.key.toLowerCase() === key));
  };
  const prioritize = () => {
    const key = String(state.selectedModule || '').toLowerCase();
    if (priorityRead || !current() || !pending.has(key)) return;
    pending.delete(key);
    priorityRead = readKey(key).finally(() => { priorityRead = null; prioritize(); });
  };
  state.prioritizeModuleRead = prioritize;
  async function readNext() {
    while (pending.size && current()) {
      const selected = String(state.selectedModule || '').toLowerCase();
      const key = pending.has(selected) ? selected : pending.values().next().value;
      pending.delete(key);
      await readKey(key);
    }
  }
  try {
    prioritize();
    await Promise.all(Array.from({ length: Math.min(3, pending.size) }, readNext));
    while (priorityRead) await priorityRead;
  } finally {
    if (state.prioritizeModuleRead === prioritize) state.prioritizeModuleRead = null;
  }
  return list;
}

function renderModules(listOnly = false) {
  if (!listOnly) state.readSelectedModule?.();
  document.body.dataset.selectedModule = state.selectedModule || '';
  if (typeof document.getElementById === 'function') {
    const feedback = document.getElementById('moduleEditorFeedback');
    if (feedback && !listOnly) { feedback.hidden = true; feedback.textContent = ''; }
  }
  const serverModules = state.modules.filter(module => module.advertised || module.serverKnown || moduleConfigIsVerified(module));
  const templates = state.modules.filter(module => !serverModules.includes(module));
  const previousTemplates = els.moduleList.querySelector('.module-template-list');
  const templatesOpen = Boolean(previousTemplates && previousTemplates.open) || templates.some(module => module.key === state.selectedModule);
  const card = m => {
    const enabled = moduleDisplayEnabled(m);
    const status = enabled === null ? 'unknown' : enabled ? 'enabled' : 'disabled';
    const label = enabled === null ? (m.synthetic && !m.configRead ? 'Шаблон' : 'Не определено') :
      enabled ? 'Включён' : 'Выключен';
    return `<article class="module-card module-item-card ${m.key === state.selectedModule ? 'active' : ''}" data-module="${escapeAttr(m.key)}" data-module-status="${status}" data-module-search="${escapeAttr([m.name, m.key, m.description].filter(Boolean).join(' ').toLocaleLowerCase('ru'))}" role="button" tabindex="0" aria-pressed="${m.key === state.selectedModule}">
    ${moduleCardIcon(m)}
    <div class="module-meta">
      <h4>${escapeHtml(m.name || m.key)}</h4>
      <span class="module-state-pill" data-state="${status}" title="${escapeAttr(moduleDisplayLabel(m, enabled))}. Статус относится к настройкам. Работу в игре проверяйте отдельно.">${label}</span>
      ${renderModuleConfigWarning(m)}
      ${m.description ? `<p title="${escapeAttr(m.description)}">${escapeHtml(m.description)}</p>` : ''}
    </div>
  </article>`;
  };
  els.moduleList.innerHTML = `${state.modulesLoadError ? `<p role="alert" class="module-config-warning">${escapeHtml(state.modulesLoadError)}</p>` : ''}` +
    (serverModules.length ? serverModules.map(card).join('') : '<p class="muted-line">Сервер не сообщил о доступных модулях.</p>') +
    (templates.length ? `<details class="module-template-list"${templatesOpen ? ' open' : ''}><summary>Шаблоны панели (${templates.length})</summary><p class="muted-line">Не подтверждают наличие или работу модуля на сервере.</p>${templates.map(card).join('')}</details>` : '');
  if (typeof updateModuleListFilter === 'function') updateModuleListFilter();
  const selected = state.modules.find(m => m.key === state.selectedModule);
  updateModuleFavoriteControl();
  if (els.moduleSummary) {
    const statuses = serverModules.map(moduleDisplayEnabled);
    const enabled = statuses.filter(flag => flag === true).length;
    const unknown = statuses.filter(flag => flag === null).length;
    els.moduleSummary.innerHTML = `
      <article class="summary-card"><b>${serverModules.length}</b><span>модулей от сервера</span></article>
      <article class="summary-card"><b>${enabled}</b><span>включено в настройках</span></article>
      <article class="summary-card"><b>${serverModules.length - enabled - unknown}</b><span>выключено в настройках</span></article>
      <article class="summary-card"><b>${unknown}</b><span>состояние неизвестно</span></article>`;
  }
  if (listOnly) return;
  const configVerified = moduleConfigIsVerified(selected) && Boolean(state.moduleConfigBaselines[String(selected && selected.key || '').toLowerCase()]);
  const configWritable = moduleConfigIsWritable(selected);
  if (els.deleteModule) {
    els.deleteModule.disabled = !moduleCanDisable(selected);
    els.deleteModule.hidden = els.deleteModule.disabled;
  }
  els.moduleConfig.disabled = !configWritable;
  if (selected) {
    const enabled = moduleDisplayEnabled(selected);
    els.moduleTitle.innerHTML = `${escapeHtml(selected.name || selected.key)} <span class="status-badge ${enabled === null ? 'warning' : enabled ? 'enabled' : 'disabled'}">${escapeHtml(moduleDisplayLabel(selected, enabled))}</span>${renderModuleConfigWarning(selected, true)}`;
    if (els.saveModule) {
      els.saveModule.textContent = `Сохранить ${selected.name}`;
      els.saveModule.disabled = !configWritable;
      els.saveModule.title = configWritable ? '' : (moduleConfigWarning(selected) || {}).detail || 'Сохранение заблокировано: конфиг модуля не был успешно загружен с сервера.';
    }
    state.moduleDraft = configVerified ? JSON.parse(JSON.stringify(selected.config)) : {};
    setModuleDraftText();
    renderModuleActions(selected);
    if (configVerified) {
      renderModuleFields(state.moduleDraft);
      if (!configWritable) els.moduleFields.querySelectorAll('input,select,textarea,button').forEach(control => { control.disabled = true; });
    }
    else {
      clearSchedulerJobPortal(); clearSimpleModuleItemPortal(); clearSimpleSettingPortal();
      const detail = !moduleUsesLegacyConfig(selected.key) && selected.configRead && selected.configRead.error || 'Перечитайте настройки модулей. Значения локального шаблона не выдаются за конфиг сервера.';
      els.moduleFields.innerHTML = state.readSelectedModule && !selected.configRead
        ? '<p role="status" class="module-config-warning">Загружаю настройки модуля…</p>'
        : `<p role="status" class="module-config-warning">Настройки не подтверждены. ${escapeHtml(detail)}</p>`;
    }
  } else {
    if (els.saveModule) els.saveModule.disabled = true;
    state.moduleDraft = {}; setModuleDraftText();
    els.moduleTitle.textContent = 'Выберите модуль';
    els.moduleActions.innerHTML = '';
    els.moduleFields.innerHTML = '';
    clearSchedulerJobPortal(); clearSimpleModuleItemPortal(); clearSimpleSettingPortal();
  }
}

function defaultArrayItem(key, moduleKey = state.selectedModule) {
  const normalized = key.toLowerCase();
  const module = String(moduleKey || '').toLowerCase();
  if(typeof currentModuleAtlas==='function'&&currentModuleAtlas()){
    if(module==='scheduled-events'&&normalized==='points')return {Name:'Новая точка',Group:'event',X:null,Y:null,Z:null,Radius:0};
    if(module==='fast-travel'&&normalized==='outposts')return {DisplayName:'Новый маршрут',CommandAlias:'route',ArrivalPoint:[null,null,null],Price:0};
  }
  if (module === 'item-upgrade' && normalized === 'rules') {
    return { Enabled: false, Alias: 'barrett-light', DisplayName: 'Лёгкий Barrett', SourceItemId: 'Weapon_M82A1', ResultItemId: 'Weapon_M82A1', Weight: 1, Health: 0, Uses: 0, Dirtiness: 0, AmmoCount: 0, CashValue: 0, KeyCardSector: '', CostMoney: 10000, CostGold: 0, CostFame: 0, RequiredCostItemId: '', RequiredCostItemQuantity: 0, SuccessMessage: 'Предмет улучшен. Заберите новую версию рядом с собой.' };
  }
  if (module === 'zone-robot-schedule' && normalized === 'rules') {
    return { Enabled: false, Name: 'Новое правило зоны', Zone: 'B2', ScheduleTimesOn: '21:00', ScheduleTimesOff: '06:00', CommandTemplateOn: 'Announce Роботы включены в зоне {Zone}.', CommandTemplateOff: 'Announce Роботы отключены в зоне {Zone}.', AnnouncementOn: '', AnnouncementOff: '' };
  }
  if (module === 'base-loot-collector' && normalized === 'rules') {
    return { Enabled: false, Name: 'Новое правило', MatchMode: 'exact-item-id', ItemIdsText: '', ChestName: 'Loot' };
  }
  if (module === 'panel-quests' && normalized === 'quests') {
    return { Enabled: true, Alias: 'quest', Title: 'Новый квест', Mode: 'Claim', Description: 'Описание квеста.', TargetItemId: '', TargetCount: 0, RewardMoney: 0, RewardGold: 0, RewardFame: 0, RewardItemsText: 'Apple_2|1', SuccessMessage: 'Квест выполнен: {title}.', Announcement: '' };
  }
  if (normalized === 'items') return key === 'items' ? { itemId: 'Apple_2', quantity: 1 } : { ItemId: 'Apple_2', Quantity: 1 };
  if (normalized === 'vipitems') return key === 'vipitems' ? { itemId: 'Apple_2', quantity: 1 } : { ItemId: 'Apple_2', Quantity: 1 };
  if (normalized === 'rewards' || normalized === 'viprewards') {
    const vip = normalized === 'viprewards';
    return key === normalized
      ? { enabled: true, day: 1, moneyAmount: vip ? 5000 : 3000, goldAmount: 0, fameAmount: 0, itemsText: vip ? 'Apple_2|4' : 'Apple_2|2', message: vip ? 'VIP Battlepass награда {day}/{maxDays} получена.' : 'Battlepass награда {day}/{maxDays} получена.' }
      : { Enabled: true, Day: 1, MoneyAmount: vip ? 5000 : 3000, GoldAmount: 0, FameAmount: 0, ItemsText: vip ? 'Apple_2|4' : 'Apple_2|2', Message: vip ? 'VIP Battlepass награда {day}/{maxDays} получена.' : 'Battlepass награда {day}/{maxDays} получена.' };
  }
  if (normalized === 'members') {
    const expires = new Date(Date.now() + 30 * 86400 * 1000).toISOString().replace(/\.\d{3}Z$/, 'Z');
    return key === 'members'
      ? { enabled: true, steamId: '', name: '', tier: 'vip', expiresAtUtc: expires, permissions: [], note: '' }
      : { Enabled: true, SteamId: '', Name: '', Tier: 'vip', ExpiresAtUtc: expires, Permissions: [], Note: '' };
  }
  if (normalized === 'vehicles' || normalized === 'vipvehicles') return key === normalized ? { alias: 'vehicle', displayName: 'Транспорт', assetName: 'BPC_WolfsWagen', pricePer10Minutes: 0, initialCharge: 0, defaultMinutes: 10, maxMinutes: 60, missingVehiclePenalty: 0 } : { Alias: 'vehicle', DisplayName: 'Транспорт', AssetName: 'BPC_WolfsWagen', PricePer10Minutes: 0, InitialCharge: 0, DefaultMinutes: 10, MaxMinutes: 60, MissingVehiclePenalty: 0 };
  if (normalized === 'rentalvehicles' || normalized === 'welcomevehicles' || normalized === 'startervehicles') return key === normalized ? { enabled: true, alias: 'starter-vehicle', displayName: 'Стартовый транспорт', assetName: 'BPC_WolfsWagen', minutes: 1440, missingVehiclePenalty: 25000, successMessage: 'Транспорт стартового набора выдан на 24 часа.' } : { Enabled: true, Alias: 'starter-vehicle', DisplayName: 'Стартовый транспорт', AssetName: 'BPC_WolfsWagen', Minutes: 1440, MissingVehiclePenalty: 25000, SuccessMessage: 'Транспорт стартового набора выдан на 24 часа.' };
  if (normalized === 'jobs') return { Enabled: false, Name: 'Новое сообщение', Mode: 'Message', Message: 'Команды сервера: /help', ScheduleTimes: '', IntervalMinutes: 60, RunOnStartup: false, PointGroup: '', PointCount: 1, ItemSet: '', WorldEventClass: '', CommandTemplate: '', Announcement: '', MaxItemsPerRun: 30 };
  if (normalized === 'points') return { Name: 'Новая точка', Group: 'event', X: 0, Y: 0, Z: 50, Radius: 0 };
  if (normalized === 'itemsets') return { Name: 'new-set', Weight: 1, ItemsText: 'Apple_2|1' };
  if (normalized === 'outposts' || normalized === 'points') return key === 'points' ? { displayName: 'Новый маршрут', commandAlias: 'route', arrivalPoint: [0, 0, 50], price: 0 } : { DisplayName: 'Новый маршрут', CommandAlias: 'route', CenterZone: [0, 0], ArrivalPoint: [0, 0, 50], Price: 0 };
  if (normalized === 'rules') {
    const gameStoresFields = module === 'gamestores-shop'
      ? { MatchBucketId: '', MatchProductId: '', MatchCommandContains: '' }
      : {};
    const gameStoresFieldsLower = module === 'gamestores-shop'
      ? { matchBucketId: '', matchProductId: '', matchCommandContains: '' }
      : {};
    return key === 'rules'
      ? Object.assign({ enabled: true, matchOfferId: '', matchItemId: '', matchTitleContains: '', deliveryMode: 'SpawnItem', deliveryLabel: 'Выдача', itemId: 'Apple_2', items: [{ itemId: 'Apple_2', quantity: 1 }], quantity: 1, vehicleAsset: '', durationDays: 30, tier: 'vip', amount: 0, successMessage: 'Покупка выдана.' }, gameStoresFieldsLower)
      : Object.assign({ Enabled: true, MatchOfferId: '', MatchItemId: '', MatchTitleContains: '', DeliveryMode: 'SpawnItem', DeliveryLabel: 'Выдача', ItemId: 'Apple_2', Items: [{ ItemId: 'Apple_2', Quantity: 1 }], VehicleAsset: '', DurationDays: 30, Tier: 'vip', Quantity: 1, Amount: 0, SkillName: '', SkillLevel: 0, SkillExperience: 0, Strength: 0, Constitution: 0, Dexterity: 0, Intelligence: 0, CommandTemplate: '', SuccessMessage: 'Покупка выдана.' }, gameStoresFields);
  }
  if (normalized === 'skillpresets') return { Name: 'Навык', Skill: 'Survival', Level: 1, Experience: 0 };
  if (normalized === 'packs') return { Name: 'fullstats', Enabled: true, Description: 'Быстрый пакет персонажа', CooldownHours: 0, Attributes: { Strength: 8, Constitution: 8, Dexterity: 8, Intelligence: 8 }, Actions: [{ Type: 'PlayerCommand', Value: 'SetAttributes 8 8 8 8', StopOnFailure: true }], Skills: [], SuccessMessage: 'Атрибуты персонажа обновлены.' };
  return {};
}

function renderArrayInput(arrayKey, index, field, label, kind, listId, row) {
  const value = getNestedValue(row, field);
  const presentation = typeof moduleSettingPresentation === 'function' ? moduleSettingPresentation(`${arrayKey}[].${field}`) : {};
  if (presentation.known) label = presentation.label;
  const innerLabels = { RewardMoney:'Деньги', RewardGold:'Золото', RewardFame:'Очки славы', CostMoney:'Деньги', CostGold:'Золото', CostFame:'Очки славы', Health:'Состояние предмета, %', Uses:'Число использований / зарядов', RequiredCostItemId:'Предмет для оплаты', RequiredCostItemQuantity:'Количество для оплаты', ExpiresAtUtc:'Окончание VIP, UTC' };
  label = innerLabels[field] || label;
  const innerHint = moduleItemFieldHint(field, state.selectedModule) || presentation.hint;
  const hint = innerHint ? `<small class="module-settings-help module-item-help">${escapeHtml(innerHint)}</small>` : '';
  const editGuard = moduleUsesLegacyConfig(state.selectedModule) ? '' : ' data-array-edit-guard="true"';
  const base = `data-array-key="${escapeAttr(arrayKey)}" data-array-index="${index}" data-array-field="${escapeAttr(field)}" data-array-kind="${escapeAttr(kind || '')}" aria-label="${escapeAttr(label)}"${editGuard}`;
  const fieldLower = String(field || '').toLowerCase();
  const arrayLower = String(arrayKey || '').toLowerCase();
  if ((fieldLower === 'itemstext' || fieldLower === 'rewarditemstext' || fieldLower === 'itemsspec' || fieldLower === 'vehiclestext') &&
      !['itemsets'].includes(arrayLower)) {
    return renderBattlepassItemsBuilder(arrayKey, index, field, label, row || {});
  }
  if (kind === 'checkbox') {
    return `<div class="mini-check toggle-line"><span>${escapeHtml(label)}${hint}${value === '' ? '<small class="module-item-help">Не задано в конфигурации</small>' : ''}</span>${renderToggleInput(base, !!value)}</div>`;
  }
  if (kind.startsWith('select:')) {
    const choices = kind.slice(7).split('|');
    if (typeof value === 'string' && !choices.includes(value)) choices.unshift(value);
    const modeLabels = { Claim: 'Получение по команде', Manual: 'Вручную (не поддерживается)', TurnInHands: 'Сдача предмета (не поддерживается)' };
    const lootMode = state.selectedModule === 'base-loot-collector' && field === 'MatchMode';
    const lootLabels = { 'legacy-contains': 'По фрагментам ID (старый режим)', 'exact-item-id': 'По точным ID предметов' };
    const options = (value === '' ? `<option value="" selected${lootMode ? ' disabled' : ''}>${lootMode ? (Object.keys(row || {}).some(key => key.toLowerCase() === 'matchmode') ? 'Пустой режим: выберите явно' : 'Старый режим (поле не задано)') : 'Не задано'}</option>` : '') + choices.map(opt => `<option value="${escapeAttr(opt)}" ${String(value) === opt ? 'selected' : ''}>${escapeHtml(lootMode ? (lootLabels[opt] || opt) : state.selectedModule === 'panel-quests' && field === 'Mode' ? (modeLabels[opt] || opt) : selectOptionLabel(opt))}</option>`).join('');
    return `<label><span>${escapeHtml(label)}</span>${hint}<select ${base}>${options}</select></label>`;
  }
  if (kind === 'textarea') {
    return `<label class="wide"><span>${escapeHtml(label)}</span>${hint}<textarea ${base}>${escapeHtml(value)}</textarea></label>`;
  }
  if (kind === 'line-list' || kind === 'number-list') {
    const text = Array.isArray(value) ? value.join(kind === 'number-list' ? ', ' : '\n') : String(value || '');
    return `<label class="wide"><span>${escapeHtml(label)}</span>${hint}<textarea ${base}>${escapeHtml(text)}</textarea></label>`;
  }
  const inputKind = kind === 'number' ? 'number' : 'text';
  const list = listId ? ` list="${escapeAttr(listId)}"` : '';
  if (listId === 'itemCatalog' || listId === 'vehicleCatalog') {
    return renderModuleItemPicker(base, value, label, hint, listId === 'vehicleCatalog' ? 'vehicle' : 'item');
  }
  return `<label><span>${escapeHtml(label)}</span>${hint}<input ${base} type="${inputKind}"${list} value="${escapeAttr(value)}" /></label>`;
}

function renderWargmRulesEditor(key, value) {
  const shopName = selectedShopModuleName();
  const rows = Array.isArray(value) ? value : [];
  if (!Number.isInteger(state.wargmRuleEditIndex) || !rows[state.wargmRuleEditIndex]) state.wargmRuleEditIndex = null;
  const search = String(state.wargmRuleSearch || '').trim();
  const searchLower = search.toLowerCase();
  let visibleCount = 0;
  const body = rows.map((row, index) => {
    const mode = wargmRuleMode(row || {});
    const meta = wargmRuleModeMeta[mode] || wargmRuleModeMeta.SpawnItem;
    const enabled = wargmRuleValue(row || {}, 'Enabled', true) !== false;
    const offer = wargmRuleValue(row || {}, 'MatchOfferId', '') || 'offer не указан';
    const objectId = wargmRuleValue(row || {}, 'MatchItemId', '') || wargmRuleValue(row || {}, 'MatchObjectId', '') || wargmRuleValue(row || {}, 'MatchProductId', '');
    const title = wargmRuleValue(row || {}, 'MatchTitleContains', '') || (objectId ? `объект ${objectId}` : 'название не указано');
    const matchLine = [offer, objectId ? `объект ${objectId}` : ''].filter(Boolean).join(' / ') || 'матч не указан';
    const label = wargmRuleValue(row || {}, 'DeliveryLabel', '') || 'без метки';
    const deliveryLine = wargmRuleDeliverySummary(row || {}, mode);
    const searchText = [
      `правило ${index + 1}`,
      title,
      offer,
      objectId,
      matchLine,
      meta.label,
      deliveryLine,
      label
    ].join(' ').toLowerCase();
    const matches = !searchLower || searchText.includes(searchLower);
    if (matches) visibleCount += 1;
    return `<article class="wargm-rule-card ${state.wargmRuleEditIndex === index ? 'active' : ''}" data-wargm-rule-card="true" data-wargm-rule-search-text="${escapeAttr(searchText)}" ${matches ? '' : 'hidden'}>
      <div class="wargm-rule-card-main">
        ${renderWargmRuleVisual(row || {}, mode, 'card')}
        <div>
          <b>Правило #${index + 1}</b>
          <span>${escapeHtml(title)}</span>
        </div>
        <span class="wargm-rule-card-status ${enabled ? 'on' : 'off'}">${enabled ? 'включено' : 'выключено'}</span>
      </div>
      <div class="wargm-rule-card-meta">
        <span>${escapeHtml(matchLine)}</span>
        <span>${escapeHtml(meta.label)}</span>
        <span>${escapeHtml(deliveryLine)}</span>
        <span>${escapeHtml(label)}</span>
      </div>
      <div class="wargm-rule-card-actions">
        <button type="button" class="mini-action primary" data-wargm-rule-open="${index}">Настроить</button>
        <button type="button" class="mini-action danger" data-array-remove="${escapeAttr(key)}" data-array-index="${index}">Удалить</button>
      </div>
    </article>`;
  }).join('');
  const selectedIndex = state.wargmRuleEditIndex;
  const selectedRow = selectedIndex !== null ? rows[selectedIndex] : null;
  const modal = selectedRow ? renderWargmRuleModal(key, selectedIndex, selectedRow || {}) : '';
  const emptyText = rows.length
    ? 'Поиск ничего не нашёл. Очисти строку поиска или измени запрос.'
    : `Правил пока нет. Нажми “Добавить правило” и укажи ID/SKU товара ${shopName}.`;
  return `<div class="field wide array-editor wargm-rules-editor">
    <div class="array-title">
      <div>
        <label>Правила ${escapeHtml(shopName)}</label>
        <p>Товары занимают всю рабочую область. Настройка открывается отдельным окном по кнопке “Настроить”.</p>
      </div>
      <button type="button" class="mini-action" data-array-add="${escapeAttr(key)}">Добавить правило</button>
    </div>
    <div class="wargm-rules-toolbar">
      <input class="wargm-rule-search" data-wargm-rule-search placeholder="Поиск товара: название, ID/SKU, выдача" value="${escapeAttr(search)}" />
      <span class="wargm-rule-search-count" data-wargm-rule-search-count>${visibleCount} / ${rows.length}</span>
    </div>
    <div class="wargm-rule-list">
      ${body}
      <div class="muted-line wargm-rule-search-empty" data-wargm-rule-search-empty ${visibleCount ? 'hidden' : ''}>${escapeHtml(emptyText)}</div>
    </div>
    ${modal}
  </div>`;
}

function renderSchedulerJobActionFields(arrayKey, index, job) {
  const mode = schedulerMode(job || {});
  if (mode === 'Message') {
    return renderSchedulerArrayControl(arrayKey, index, 'Message', 'Текст сообщения',
      'Одна строка до 220 байт UTF-8. Например: Наш Discord: discord.gg/… · Команды: /help', 'text');
  }
  if (mode === 'Airdrop') {
    return `${renderSchedulerArrayControl(arrayKey, index, 'PointGroup', 'Группа точек', 'Из этой группы будет выбрана точка для cargo drop.', 'text')}
      ${renderSchedulerArrayControl(arrayKey, index, 'PointCount', 'Сколько точек взять', '1 = прежний режим: одна случайная точка. Больше 1 = за один запуск взять несколько разных точек из группы и вызвать cargo drop на каждой.', 'number')}
      ${renderSchedulerArrayControl(arrayKey, index, 'CommandTemplate', 'Команда', 'Точный формат: ScheduleWorldEvent BP_CargoDropEvent X={X} Y={Y} Z={Z}.', 'textarea')}
      ${renderSchedulerArrayControl(arrayKey, index, 'Announcement', 'Сообщение игрокам', 'Можно использовать {Point}.', 'text')}`;
  }
  if (mode === 'WorldEvent') {
    return `${renderSchedulerArrayControl(arrayKey, index, 'PointGroup', 'Группа точек', 'Из этой группы будет выбрана точка для world event.', 'text')}
      ${renderSchedulerArrayControl(arrayKey, index, 'PointCount', 'Сколько точек взять', 'Можно запустить событие в нескольких уникальных точках группы за один запуск.', 'number')}
      ${renderSchedulerArrayControl(arrayKey, index, 'WorldEventClass', 'Класс события', 'Класс из dump-подтверждённых world events.', schedulerWorldEventClassSelect)}
      ${renderSchedulerArrayControl(arrayKey, index, 'CommandTemplate', 'Команда', 'Обычно: ScheduleWorldEvent {WorldEventClass} X={X} Y={Y} Z={Z}.', 'textarea')}
      ${renderSchedulerArrayControl(arrayKey, index, 'Announcement', 'Сообщение игрокам', 'Можно использовать {Point} и {WorldEventClass}.', 'text')}`;
  }
  if (mode === 'SpawnItems') {
    return `${renderSchedulerArrayControl(arrayKey, index, 'PointGroup', 'Группа точек', 'Например: airdrop. Предметы появятся прямо в координатах выбранной точки.', 'text')}
      ${renderSchedulerArrayControl(arrayKey, index, 'ItemSet', 'Набор лута', 'Имя набора из вкладки “Точки и наборы”.', 'text')}
      ${renderSchedulerArrayControl(arrayKey, index, 'MaxItemsPerRun', 'Лимит предметов', 'Защита от случайного массового спавна.', 'number')}
      ${renderSchedulerArrayControl(arrayKey, index, 'Announcement', 'Сообщение игрокам', 'Можно использовать {Point} и {ItemSet}.', 'text')}`;
  }
  return `${renderSchedulerArrayControl(arrayKey, index, 'CommandTemplate', 'Команда', 'Например: Announce Рестарт через 10 минут. Символ # добавится автоматически.', 'textarea')}
    ${renderSchedulerArrayControl(arrayKey, index, 'Announcement', 'Сообщение после выполнения', 'Необязательно. Оставь пустым, если команда сама пишет в чат.', 'text')}`;
}

function renderSchedulerJobModal(arrayKey, index, job) {
  const mode = schedulerMode(job || {});
  const meta = schedulerModeMeta[mode] || schedulerModeMeta.Command;
  const enabled = schedulerValue(job || {}, 'Enabled', true) !== false;
  return `<div class="scheduler-job-modal wargm-rule-modal" data-scheduler-job-overlay="true" role="dialog" aria-modal="true">
    <div class="scheduler-job-modal-card wargm-rule-modal-card">
      <div class="wargm-rule-modal-head">
        <div>
          <span class="wargm-modal-kicker">Настройка задания</span>
          <h3>${escapeHtml(schedulerJobTitle(job || {}, index))}</h3>
          <p>${escapeHtml(schedulerReadableSummary(job || {}))}</p>
        </div>
        <div class="wargm-rule-modal-actions">
          <span class="wargm-mode-pill">${escapeHtml(meta.label)}</span>
          <button type="button" class="mini-action" data-scheduler-job-run="${index}">Запустить сейчас</button>
          <button type="button" class="mini-action primary" data-scheduler-job-save="true">Сохранить задание</button>
          <button type="button" class="mini-action" data-scheduler-job-close="true">Закрыть</button>
        </div>
      </div>
      <div class="scheduler-job-modal-body">
        <section class="wargm-rule-section">
          <div class="wargm-rule-section-title">
            <div><h4>1. Основное</h4><p>Название, тип и включение конкретного задания.</p></div>
            <label class="mini-check toggle-line"><span>${enabled ? 'Включено' : 'Выключено'}</span>${renderToggleInput(`data-array-key="${escapeAttr(arrayKey)}" data-array-index="${index}" data-array-field="Enabled"`, enabled)}</label>
          </div>
          <div class="array-grid scheduler-job-modal-grid">
            ${renderSchedulerArrayControl(arrayKey, index, 'Name', 'Название', 'Будет видно в списке задач и логах.', 'text')}
            ${renderSchedulerArrayControl(arrayKey, index, 'Mode', 'Что сделать', 'Сообщение в чат, событие или набор предметов.', 'select:Message|Airdrop|WorldEvent|SpawnItems|Command')}
            ${renderSchedulerArrayControl(arrayKey, index, 'RunOnStartup', 'Запуск при старте', 'Один раз после запуска сервера.', 'checkbox')}
          </div>
        </section>
        <section class="wargm-rule-section">
          <div class="wargm-rule-section-title">
            <div><h4>2. Когда запускать</h4><p>Точное время имеет приоритет. Если оно пустое, работает интервал.</p></div>
          </div>
          <div class="array-grid scheduler-job-modal-grid">
            ${renderSchedulerArrayControl(arrayKey, index, 'ScheduleTimes', 'Точное время', 'Например: 12:00, 18:30.', 'text')}
            ${renderSchedulerArrayControl(arrayKey, index, 'IntervalMinutes', 'Интервал, минут', 'Работает, если точное время не указано.', 'number')}
          </div>
        </section>
        <section class="wargm-rule-section">
          <div class="wargm-rule-section-title">
            <div><h4>3. Действие</h4><p>${escapeHtml(meta.help)}</p></div>
          </div>
          <div class="array-grid scheduler-job-modal-grid action">${renderSchedulerJobActionFields(arrayKey, index, job || {})}</div>
        </section>
      </div>
    </div>
  </div>`;
}

function renderSchedulerModuleFields(config) {
  const jobsKey = schedulerArrayKey(config, 'Jobs', 'Jobs');
  const jobs = Array.isArray(config && config[jobsKey]) ? config[jobsKey] : [];
  const pointsKey = schedulerArrayKey(config, 'Points', 'Points');
  const itemSetsKey = schedulerArrayKey(config, 'ItemSets', 'ItemSets');
  const points = Array.isArray(config && config[pointsKey]) ? config[pointsKey] : [];
  const itemSets = Array.isArray(config && config[itemSetsKey]) ? config[itemSetsKey] : [];
  const active = ['settings', 'jobs', 'resources'].includes(state.schedulerConfigTab) ? state.schedulerConfigTab : 'settings';
  const poll = schedulerConfigNumber(config, 'PollIntervalMs', 15000);
  const runs = schedulerConfigNumber(config, 'MaxRunsPerTick', 1);
  const settings = `<section class="setting-group card module-basic-settings scheduler-main-settings">
    <h3><span class="icon">⚙</span> Основные настройки</h3>
    <div class="setting-list">
      ${renderSchedulerConfigControl('Enabled', 'Планировщик включен', 'Главный выключатель всех задач.', 'checkbox')}
      ${renderSchedulerConfigControl('Name', 'Название модуля', 'Отображается только в панели.', 'text')}
      ${renderSchedulerConfigControl('Description', 'Описание', 'Короткая подсказка для админов.', 'text')}
      ${renderSchedulerConfigControl('PollIntervalMs', 'Проверка расписания, мс', `Сейчас ${poll}. Рекомендовано 15000, минимум на сервере 5000.`, 'number')}
      ${renderSchedulerConfigControl('MaxRunsPerTick', 'Задач за одну проверку', `Сейчас ${runs}. Для стабильности держи 1.`, 'number')}
    </div>
  </section>
  <section class="setting-group card scheduler-help">
    <h3><span class="icon">i</span> Как пользоваться</h3>
    <p>Для запуска по времени заполни <b>Точное время</b>, например 12:00 или 12:00, 18:30. Для повтора каждые N минут оставь точное время пустым и заполни интервал. Кнопка “Запустить” сохраняет конфиг и сразу выполняет выбранную задачу для проверки.</p>
  </section>`;
  return `<div class="module-settings-view scheduler-module-view">
    <div class="wargm-module-tabs scheduler-module-tabs" role="tablist" aria-label="Планировщик задач">
      <button type="button" class="tab wargm-module-tab ${active === 'settings' ? 'active' : ''}" data-scheduler-config-tab="settings" role="tab" aria-selected="${active === 'settings'}">Основные настройки</button>
      <button type="button" class="tab wargm-module-tab ${active === 'jobs' ? 'active' : ''}" data-scheduler-config-tab="jobs" role="tab" aria-selected="${active === 'jobs'}">Задачи <span>${jobs.length}</span></button>
      <button type="button" class="tab wargm-module-tab ${active === 'resources' ? 'active' : ''}" data-scheduler-config-tab="resources" role="tab" aria-selected="${active === 'resources'}">Точки и наборы <span>${points.length + itemSets.length}</span></button>
    </div>
    <div class="wargm-module-tab-panel" data-scheduler-config-panel="settings" ${active === 'settings' ? '' : 'hidden'}>${settings}</div>
    <div class="wargm-module-tab-panel scheduler-jobs-tab" data-scheduler-config-panel="jobs" ${active === 'jobs' ? '' : 'hidden'}>${renderSchedulerJobsPanel(jobsKey, jobs)}</div>
    <div class="wargm-module-tab-panel scheduler-resources-tab" data-scheduler-config-panel="resources" ${active === 'resources' ? '' : 'hidden'}>${renderSchedulerResourcesPanel(config || {})}</div>
  </div>`;
}

function ordinaryModuleSettingPresentation(key, moduleKey) {
  const common = {
  "enabled": {
    "label": "Включён в конфигурации",
    "hint": "Разрешает работу модуля. После изменения нажмите «Сохранить изменения». Фактическую работу проверяйте по журналу событий.",
    "group": "general"
  },
  "name": {
    "label": "Название",
    "hint": "Название для администратора.",
    "group": "general"
  },
  "description": {
    "label": "Описание",
    "hint": "Пояснение для администратора.",
    "group": "general"
  },
  "cooldownseconds": {
    "label": "Пауза до повторного использования, с",
    "hint": "Пауза перед повторным использованием команды. Дополнительные ограничения зависят от модуля.",
    "group": "timing"
  },
  "pollintervalms": {
    "label": "Интервал фоновой проверки, мс",
    "hint": "Как часто модуль проверяет свои задачи. 1000 мс = 1 секунда. Более частые проверки увеличивают нагрузку.",
    "group": "advanced"
  },
  "requiredpermission": {
    "label": "Условие доступа команды",
    "hint": "Существующее ограничение модуля. Пустое значение не следует автоматически заполнять.",
    "group": "advanced"
  }
};
  const modules = {
  "welcome-pack": {
    "cooldownhours": {
      "label": "Пауза до повторного получения, ч",
      "hint": "Интервал для этого игрока, в часах.",
      "group": "timing"
    },
    "interitemdelayms": {
      "label": "Пауза между выдачами предметов, мс",
      "hint": "1000 мс = 1 с. Это пауза между элементами выдачи, не ожидание входа игрока.",
      "group": "advanced"
    }
  },
  "daily-pack": {
    "cooldownhours": {
      "label": "Пауза до повторного получения, ч",
      "hint": "Интервал для этого игрока, в часах.",
      "group": "timing"
    },
    "interitemdelayms": {
      "label": "Пауза между выдачами предметов, мс",
      "hint": "1000 мс = 1 с. Это пауза между элементами выдачи, не ожидание входа игрока.",
      "group": "advanced"
    }
  },
  "character-packs": {
    "cooldownhours": {
      "label": "Пауза до повторного получения, ч",
      "hint": "Интервал для этого игрока, в часах.",
      "group": "timing"
    }
  },
  "battlepass": {
    "interitemdelayms": {
      "label": "Пауза между выдачами предметов, мс",
      "hint": "1000 мс = 1 с. Это пауза между элементами выдачи, не ожидание входа игрока.",
      "group": "advanced"
    }
  },
  "home-system": {
    "teleportdelayseconds": {
      "label": "Ожидание перед перемещением, с",
      "hint": "Задержка перед попыткой телепортации, в секундах.",
      "group": "timing"
    }
  },
  "fast-travel": {
    "teleportdelayseconds": {
      "label": "Ожидание перед перемещением, с",
      "hint": "Задержка перед попыткой телепортации, в секундах.",
      "group": "timing"
    }
  },
  "server-kill-feed": {
    "enabled": {
      "label": "Публиковать события в игровом чате",
      "hint": "Выключение публикации не равнозначно остановке общей статистики убийств.",
      "group": "general"
    },
    "prefix": {
      "label": "Подпись перед сообщением",
      "hint": "Например: название сервера. Lua добавляет квадратные скобки, если префикс не начинается с «[»; пустая строка использует WILD.",
      "group": "general"
    },
    "includeweapon": {
      "label": "Показывать оружие",
      "hint": "Добавлять оружие в сообщение, если оно известно источнику события.",
      "group": "general"
    },
    "includedistance": {
      "label": "Показывать расстояние убийства",
      "hint": "Расстояние отображается в метрах, если доступно в событии.",
      "group": "general"
    },
    "announcesuicides": {
      "label": "Показывать смерти без убийцы",
      "hint": "Native-парсер фильтрует группу suicideOrDeath. Это не доказательство одинакового фильтра во всех Lua/runtime-источниках.",
      "group": "general"
    },
    "duplicatewindowseconds": {
      "label": "Не повторять одинаковое событие, с",
      "hint": "Окно устранения повторов публикации и статистики. Минимум в Lua — 1 с.",
      "group": "advanced"
    },
    "importsavefilekilllog": {
      "label": "Читать игровой журнал убийств через Lua",
      "hint": "Управляет Lua-импортом. Не считать выключателем отдельного native-парсера или всей статистики.",
      "group": "advanced"
    },
    "killlogimportintervalms": {
      "label": "Интервал Lua-импорта убийств, мс",
      "hint": "Минимум 5000 мс. Настройка bridge-safety SaveFileKillImportIntervalMs имеет приоритет; loop регистрируется при старте.",
      "group": "advanced"
    },
    "useruntimehooks": {
      "label": "Дополнительные игровые хуки убийств",
      "hint": "Технический альтернативный источник. Не включать ради оформления панели: маршрут зависит от версии игры.",
      "group": "advanced"
    },
    "source": {
      "label": null,
      "hint": "В проверенных текущих Lua/native readers потребитель этого поля не найден. Не представлять как гарантированно действующую настройку.",
      "group": "advanced",
      "effect": "unconfirmed"
    },
    "includelocations": {
      "label": null,
      "hint": "В проверенных текущих Lua/native readers потребитель этого поля не найден. Не представлять как гарантированно действующую настройку.",
      "group": "advanced",
      "effect": "unconfirmed"
    },
    "fanouttoplayers": {
      "label": null,
      "hint": "В проверенных текущих Lua/native readers потребитель этого поля не найден. Не представлять как гарантированно действующую настройку.",
      "group": "advanced",
      "effect": "unconfirmed"
    }
  },
  "bounty-hunt": {
    "enabled": {
      "label": "Охота за наградой включена",
      "hint": "Управляет объявлениями серий и наградами. При включении могут возобновиться ранее отложенные награды; общая статистика ведётся отдельно.",
      "group": "general"
    },
    "broadcastthreshold": {
      "label": "Объявлять серию начиная с, убийств подряд",
      "hint": "После достижения этого числа убийств подряд объявление повторяется при каждом следующем убийстве; также объявляется остановка такой серии.",
      "group": "general"
    },
    "herothreshold": {
      "label": "Объявлять игрока целью на серии, убийств подряд",
      "hint": "Отдельное объявление при точном достижении этой серии, не при каждом убийстве выше порога.",
      "group": "general"
    },
    "maxboardentries": {
      "label": "Игроков в таблице охотников, строк",
      "hint": "Максимум строк в ответах списка целей и рейтинга; минимум 1.",
      "group": "general"
    },
    "leaderkillrewardmode": {
      "label": "Валюта награды за остановку серии",
      "hint": "None — без награды; Gold — золото; $ и прочие существующие значения обрабатываются как обычные деньги. Не переписывать сохранённый токен при открытии формы.",
      "group": "general",
      "choices": {
        "None": "Без награды",
        "Gold": "Золото",
        "$": "Обычные деньги",
        "Normal": "Обычные деньги"
      }
    },
    "leaderkillrewardstartstreak": {
      "label": "Минимальная серия для награды, убийств подряд",
      "hint": "Серия у побеждённого игрока, начиная с которой полагается базовая награда.",
      "group": "general"
    },
    "leaderkillrewardamount": {
      "label": "Базовая награда, выбранная валюта",
      "hint": "Сумма за остановку серии на минимальном пороге. Ноль отключает денежную награду.",
      "group": "general"
    },
    "leaderkillrewardstepamount": {
      "label": "Прибавка за каждое убийство сверх порога, выбранная валюта",
      "hint": "Награда = базовая сумма + (серия побеждённого − минимальная серия) × прибавка.",
      "group": "general"
    },
    "broadcastleaderkillreward": {
      "label": "Объявлять выдачу награды",
      "hint": "Общее сообщение после успешного результата существующего маршрута отправки. Сам флаг не подтверждает изменение баланса в игре.",
      "group": "general"
    }
  },
  "sector-scan": {
    "scancost": {
      "label": "Стоимость сканирования квадрата, $",
      "hint": "Обычные деньги. При значении 0 и ниже платёж не вызывается. VIP может иметь отдельную цену или бесплатный скан.",
      "group": "general"
    },
    "cooldownseconds": {
      "label": "Пауза между сканированиями игрока, с",
      "hint": "VIP-настройка может задавать другой интервал.",
      "group": "timing"
    },
    "includeself": {
      "label": "Учитывать самого запрашивающего игрока",
      "hint": "Если он находится в выбранном квадрате, включать его в количество и список имён.",
      "group": "general"
    },
    "includeplayernames": {
      "label": "Показывать найденные имена",
      "hint": "Выключение убирает имена, но сохраняет количество найденных игроков.",
      "group": "general"
    },
    "maxlistednames": {
      "label": "Максимум имён в ответе, имён",
      "hint": "Ограничивает список имён, а не число учитываемых игроков. Используется при включённых именах.",
      "group": "general"
    },
    "positionmaxageseconds": {
      "label": "Допустимый возраст списка координат, с",
      "hint": "Параметр получения cachedPlayerInfos. Минимум 1 с; отдельный краткий кэш скана может быть использован раньше проверки этого списка. Не обещать координаты реального времени.",
      "group": "advanced"
    },
    "scanruntimecacheseconds": {
      "label": "Повторно использовать результат скана, с",
      "hint": "Время краткого общего кэша. Ноль отключает его повторное использование.",
      "group": "advanced"
    },
    "successmessage": {
      "label": null,
      "hint": "Текущий обработчик скана формирует эти ответы сам и не читает данные шаблоны. Не обещать эффект их редактирования.",
      "group": "advanced",
      "effect": "not-consumed-by-current-handler"
    },
    "emptymessage": {
      "label": null,
      "hint": "Текущий обработчик скана формирует эти ответы сам и не читает данные шаблоны. Не обещать эффект их редактирования.",
      "group": "advanced",
      "effect": "not-consumed-by-current-handler"
    },
    "notenoughmoneymessage": {
      "label": null,
      "hint": "Текущий обработчик скана формирует эти ответы сам и не читает данные шаблоны. Не обещать эффект их редактирования.",
      "group": "advanced",
      "effect": "not-consumed-by-current-handler"
    },
    "cooldownmessage": {
      "label": null,
      "hint": "Текущий обработчик скана формирует эти ответы сам и не читает данные шаблоны. Не обещать эффект их редактирования.",
      "group": "advanced",
      "effect": "not-consumed-by-current-handler"
    }
  },
  "private-messages": {
    "enabled": {
      "label": "Разрешить личные сообщения",
      "hint": "Управляет командами личного сообщения, ответа и истории.",
      "group": "general"
    },
    "usecooldown": {
      "label": "Ограничить частоту сообщений",
      "hint": "Включить паузу для /pm и ответа собеседнику.",
      "group": "timing"
    },
    "cooldowntimeseconds": {
      "label": "Пауза между личными сообщениями, с",
      "hint": "Учитывается, только когда ограничение частоты включено.",
      "group": "timing"
    },
    "usepermission": {
      "label": "Проверять существующее право команды",
      "hint": "Существующая проверка доступа для сообщения, ответа и истории; не новая система ролей.",
      "group": "advanced"
    },
    "allowpermission": {
      "label": "Название проверяемого права",
      "hint": "Используется при включённой проверке права. Значение не менять автоматически.",
      "group": "advanced"
    },
    "enablelogging": {
      "label": null,
      "hint": "Текущие /pm и /reply записывают историю без этих условий, а /pmhistory читает её без EnableHistory. Не изображать их действующими выключателями истории.",
      "group": "advanced",
      "effect": "not-consumed-by-current-handler"
    },
    "enablehistory": {
      "label": null,
      "hint": "Текущие /pm и /reply записывают историю без этих условий, а /pmhistory читает её без EnableHistory. Не изображать их действующими выключателями истории.",
      "group": "advanced",
      "effect": "not-consumed-by-current-handler"
    }
  },
  "help-response": {
    "enabled": {
      "label": "Разрешить собственный ответ команды",
      "hint": "Если выключено, команда продолжает работать со стандартной динамической справкой.",
      "group": "general"
    },
    "usecustomtext": {
      "label": "Использовать подготовленный текст",
      "hint": "При выключении сохранённый текст остаётся в конфиге, но используется стандартный ответ.",
      "group": "messages"
    },
    "text": {
      "label": "Основной текст ответа",
      "hint": "Каждая непустая строка — отдельное сообщение. Длинные строки могут разбиваться по лимиту байт. Это текст, не команда или исполняемый шаблон.",
      "group": "messages"
    },
    "englishtext": {
      "label": "Ответ для английского языка",
      "hint": "Необязательно. Если пусто, используется основной текст; если пусты оба — стандартный ответ.",
      "group": "messages"
    },
    "linedelayms": {
      "label": "Пауза между сообщениями ответа, мс",
      "hint": "Панель принимает 40–1000 мс. Фактическую отправку дополнительно ограничивает общий диспетчер чата.",
      "group": "advanced"
    },
    "maxlines": {
      "label": "Максимум сообщений в ответе, сообщений",
      "hint": "Панель принимает 1–40. Lua допускает до 80; не заявлять одинаковый предел. Существующие значения не исправлять при открытии формы.",
      "group": "advanced"
    },
    "maxlinebytes": {
      "label": "Максимальная длина сообщения, байт UTF-8",
      "hint": "Байты UTF-8, а не символы: русская буква обычно занимает 2 байта. Значение ограничивается текущим лимитом моста.",
      "group": "advanced"
    }
  },
  "info-response": {
    "enabled": {
      "label": "Разрешить собственный ответ команды",
      "hint": "Если выключено, команда продолжает работать со стандартной динамической справкой.",
      "group": "general"
    },
    "usecustomtext": {
      "label": "Использовать подготовленный текст",
      "hint": "При выключении сохранённый текст остаётся в конфиге, но используется стандартный ответ.",
      "group": "messages"
    },
    "text": {
      "label": "Основной текст ответа",
      "hint": "Каждая непустая строка — отдельное сообщение. Длинные строки могут разбиваться по лимиту байт. Это текст, не команда или исполняемый шаблон.",
      "group": "messages"
    },
    "englishtext": {
      "label": "Ответ для английского языка",
      "hint": "Необязательно. Если пусто, используется основной текст; если пусты оба — стандартный ответ.",
      "group": "messages"
    },
    "linedelayms": {
      "label": "Пауза между сообщениями ответа, мс",
      "hint": "Панель принимает 40–1000 мс. Фактическую отправку дополнительно ограничивает общий диспетчер чата.",
      "group": "advanced"
    },
    "maxlines": {
      "label": "Максимум сообщений в ответе, сообщений",
      "hint": "Панель принимает 1–40. Lua допускает до 80; не заявлять одинаковый предел. Существующие значения не исправлять при открытии формы.",
      "group": "advanced"
    },
    "maxlinebytes": {
      "label": "Максимальная длина сообщения, байт UTF-8",
      "hint": "Байты UTF-8, а не символы: русская буква обычно занимает 2 байта. Значение ограничивается текущим лимитом моста.",
      "group": "advanced"
    }
  },
  "base-loot-collector": {
    "radiuscm": {
      "label": "Радиус сбора вокруг флага, см",
      "hint": "100 см = 1 м. Используется, когда сбор по всей зоне флага выключен. Текущий мост ограничивает один запрос радиусом 8000 см (80 м), даже если здесь указано больше.",
      "group": "general"
    },
    "collectwholeflagzone": {
      "label": "Собирать по всей настроенной зоне флага",
      "hint": "Использует форму и размер зоны вместо отдельного радиуса сбора. Это не доказательство обнаружения всех предметов в игре.",
      "group": "general"
    },
    "flagzoneshape": {
      "label": "Форма зоны флага",
      "hint": "Квадрат или круг. Сохранённое значение не заменять первым пунктом списка при открытии.",
      "group": "general",
      "choices": {
        "square": "Квадрат",
        "circle": "Круг"
      }
    },
    "flagzonehalfextentcm": {
      "label": "Размер зоны от центра до края, см",
      "hint": "Для квадрата — половина стороны; 5000 см означают квадрат 100 × 100 м. Для круга — радиус. Это настройка области фильтрации модуля.",
      "group": "general"
    },
    "maxitemsperrun": {
      "label": "Максимум предметов за запуск, предметов",
      "hint": "Ограничение одного запуска; обнаружение и перенос каждого предмета проверяются отдельно.",
      "group": "general"
    },
    "maxchestsperrun": {
      "label": "Максимум сундуков за запуск, сундуков",
      "hint": "",
      "group": "advanced"
    },
    "maxscanneditems": {
      "label": "Лимит проверяемых предметов, предметов",
      "hint": "",
      "group": "advanced"
    },
    "maxscannedchests": {
      "label": "Лимит проверяемых сундуков, сундуков",
      "hint": "",
      "group": "advanced"
    },
    "namecontains": {
      "label": "Допускать совпадение части имени сундука",
      "hint": "Сначала ищется точное имя без учёта регистра. Частичное совпадение используется, если точного нет; из совпавших выбирается ближайший к предмету.",
      "group": "general"
    },
    "defaultchestname": {
      "label": "Сундук для остальных предметов",
      "hint": "Используется, если не подошло ни одно правило. Название должно соответствовать сундуку в игре.",
      "group": "general"
    },
    "fallbacktodefaultchest": {
      "label": "Использовать основной сундук, если сундук правила не найден",
      "hint": "",
      "group": "general"
    },
    "rules[].matchcontains": {
      "label": "Фрагменты ID или класса предмета",
      "hint": "Достаточно одного совпавшего фрагмента. Первое подходящее включённое правило определяет сундук — порядок правил важен.",
      "group": "general"
    },
    "rules[].chestname": {
      "label": "Сундук этого правила",
      "hint": "Имя целевого сундука в игре; пустое имя использует основной сундук.",
      "group": "general"
    },
    "batchitemspertick": {
      "label": "Предметов за один шаг обработки, предметов",
      "hint": "",
      "group": "advanced"
    },
    "batchdelayms": {
      "label": "Пауза между шагами обработки, мс",
      "hint": "",
      "group": "advanced"
    },
    "levelactorscanmaxactors": {
      "label": "Кандидатов на страницу поиска, кандидатов",
      "hint": "Ограничение native-страницы, не обещание полного числа предметов базы.",
      "group": "advanced"
    },
    "levelactorscanmaxslots": {
      "label": "Записей мира на страницу поиска, записей",
      "hint": "",
      "group": "advanced"
    },
    "levelactornativebudgetms": {
      "label": "Бюджет одной страницы поиска, мс",
      "hint": "Бюджет native-прохода; не таймер принудительного прерывания зависшего игрового вызова.",
      "group": "advanced"
    },
    "levelactorscanhardstopms": {
      "label": "Порог отклонения медленного результата, мс",
      "hint": "Проверяется elapsedMs уже вернувшегося native-ответа. Не прерывает зависший вызов игры и не равен задержке HTTP/очереди.",
      "group": "advanced"
    },
    "levelactorresolvemaxpaths": {
      "label": "Объектов для точного разрешения, путей",
      "hint": "",
      "group": "advanced"
    },
    "levelactorresolvebudgetms": {
      "label": "Бюджет точного разрешения объектов, мс",
      "hint": "Мягкий бюджет обработки, не гарантия отсутствия зависаний.",
      "group": "advanced"
    },
    "enablenativestorerpc": {
      "label": null,
      "hint": "Маршрут жёстко отключён текущей Lua-сборкой. Сохранённые значения не включают его; не давать совет включить или выставить 1.",
      "group": "advanced",
      "effect": "runtime-hard-disabled"
    },
    "nativestorerpcexclusive": {
      "label": null,
      "hint": "Маршрут жёстко отключён текущей Lua-сборкой. Сохранённые значения не включают его; не давать совет включить или выставить 1.",
      "group": "advanced",
      "effect": "runtime-hard-disabled"
    },
    "nativestorerpcmaxperrun": {
      "label": null,
      "hint": "Маршрут жёстко отключён текущей Lua-сборкой. Сохранённые значения не включают его; не давать совет включить или выставить 1.",
      "group": "advanced",
      "effect": "runtime-hard-disabled"
    },
    "nativestorerpcverifydelayms": {
      "label": null,
      "hint": "Маршрут жёстко отключён текущей Lua-сборкой. Сохранённые значения не включают его; не давать совет включить или выставить 1.",
      "group": "advanced",
      "effect": "runtime-hard-disabled"
    },
    "nativestorerpcverifyattempts": {
      "label": null,
      "hint": "Маршрут жёстко отключён текущей Lua-сборкой. Сохранённые значения не включают его; не давать совет включить или выставить 1.",
      "group": "advanced",
      "effect": "runtime-hard-disabled"
    },
    "enablesphereoverlapscan": {
      "label": null,
      "hint": "Не обычная настройка удобства. Скрывать из основного раздела, сохраняя значения без изменений; не включать при редизайне.",
      "group": "advanced"
    },
    "enablenativeoverlapscan": {
      "label": null,
      "hint": "Не обычная настройка удобства. Скрывать из основного раздела, сохраняя значения без изменений; не включать при редизайне.",
      "group": "advanced"
    },
    "enableenginedroparoundrelocation": {
      "label": null,
      "hint": "Не обычная настройка удобства. Скрывать из основного раздела, сохраняя значения без изменений; не включать при редизайне.",
      "group": "advanced"
    },
    "allowunsafedroparoundfallback": {
      "label": null,
      "hint": "Не обычная настройка удобства. Скрывать из основного раздела, сохраняя значения без изменений; не включать при редизайне.",
      "group": "advanced"
    },
    "relocatebeforemove": {
      "label": null,
      "hint": "Не обычная настройка удобства. Скрывать из основного раздела, сохраняя значения без изменений; не включать при редизайне.",
      "group": "advanced"
    },
    "controlledrelocate": {
      "label": null,
      "hint": "Не обычная настройка удобства. Скрывать из основного раздела, сохраняя значения без изменений; не включать при редизайне.",
      "group": "advanced"
    },
    "databasemode": {
      "label": null,
      "hint": "Не обычная настройка удобства. Скрывать из основного раздела, сохраняя значения без изменений; не включать при редизайне.",
      "group": "advanced"
    },
    "databasepath": {
      "label": null,
      "hint": "Не обычная настройка удобства. Скрывать из основного раздела, сохраняя значения без изменений; не включать при редизайне.",
      "group": "advanced"
    },
    "sqliteexe": {
      "label": null,
      "hint": "Не обычная настройка удобства. Скрывать из основного раздела, сохраняя значения без изменений; не включать при редизайне.",
      "group": "advanced"
    },
    "allowsqliteexefallback": {
      "label": null,
      "hint": "Не обычная настройка удобства. Скрывать из основного раздела, сохраняя значения без изменений; не включать при редизайне.",
      "group": "advanced"
    }
  },
  "money-transfer": {
    "currency": {
      "label": "Валюта переводов",
      "hint": "",
      "group": "general",
      "choices": {
        "Normal": "Обычные деньги",
        "Gold": "Золото"
      }
    },
    "minamount": {
      "label": null,
      "hint": "Пара полей «От» и «До» в выбранной валюте. Минимум 1; runtime не допускает максимум ниже минимума. Не переставлять и не исправлять значения автоматически.",
      "group": "general"
    },
    "maxamount": {
      "label": null,
      "hint": "Пара полей «От» и «До» в выбранной валюте. Минимум 1; runtime не допускает максимум ниже минимума. Не переставлять и не исправлять значения автоматически.",
      "group": "general"
    },
    "dailylimit": {
      "label": "Дневной лимит исходящих переводов, выбранная валюта",
      "hint": "Лимит суммы переводов; 0 означает отсутствие этого ограничения. Не называть скользящим окном 24 часа без проверки сброса периода.",
      "group": "general"
    },
    "feepercent": {
      "label": "Комиссия от суммы перевода, %",
      "hint": "Добавляется к фиксированной комиссии. Общая комиссия округляется вниз и списывается сверх суммы получателя.",
      "group": "general"
    },
    "feefixed": {
      "label": "Фиксированная комиссия, выбранная валюта",
      "hint": "Добавляется к процентной комиссии и списывается сверх суммы перевода.",
      "group": "general"
    },
    "requirebothonline": {
      "label": "Совместимость: присутствие игроков",
      "hint": "Текущий маршрут всегда требует получателя онлайн. false не включает офлайн-переводы.",
      "group": "advanced",
      "effect": "runtime-always-online"
    }
  },
  "scheduled-events": {
    "jobs[].scheduletimes": {
      "label": "Точное время запуска",
      "hint": "HH:mm, несколько значений через запятую. Используется локальное время процесса сервера, не часовой пояс браузера. При непустом списке интервал не используется.",
      "group": "general"
    },
    "jobs[].intervalminutes": {
      "label": "Повторять через интервал, мин",
      "hint": "Используется, только если точное время пустое. Привязка к временным интервалам сервера, не обязательно N минут после сохранения.",
      "group": "timing"
    },
    "jobs[].runonstartup": {
      "label": "Запуск при старте планировщика",
      "hint": "Может вызвать действие без ручной кнопки; не включать автоматически.",
      "group": "general"
    },
    "maxrunspertick": {
      "label": "Задач за одну проверку, задач",
      "hint": "Укажите от 1 до 5. За одну проверку сервер выполняет не более пяти задач; большее значение этот предел не увеличит.",
      "group": "advanced"
    },
    "points[].radius": {
      "label": "Радиус для шаблона действия",
      "hint": "Подставляется вместо {Radius} в команду задания. Единицы радиуса зависят от этой команды — проверьте её описание.",
      "group": "advanced"
    }
  }
};
  const name = String(key).toLowerCase();
  const map = modules[String(moduleKey).toLowerCase()] || {};
  const own = (object, field) => Object.prototype.hasOwnProperty.call(object, field) ? object[field] : null;
  const entry = own(map, name) || own(common, name);
  return entry ? {...entry, label:entry.label || configLabel(key), known:true} : null;
}

function moduleSettingPresentation(key, moduleKey = state.selectedModule) {
  if (typeof operatorSettingPresentation === 'function') {
    const friendly = operatorSettingPresentation(key, moduleKey);
    if (friendly) return friendly;
  }
  if (typeof ordinaryModuleSettingPresentation === 'function') {
    const ordinary = ordinaryModuleSettingPresentation(key, moduleKey);
    if (ordinary) return ordinary;
  }
  const name = String(key).toLowerCase();
  const common = {
    enabled: ['Включён в конфигурации', 'Изменение вступает в силу после сохранения и применения модулем.', 'general'],
    name: ['Название', 'Название модуля в панели.', 'general'],
    description: ['Описание', 'Краткое пояснение для администратора.', 'general'],
    cooldownseconds: ['Пауза между действиями, сек', 'Минимальное время до повторного действия.', 'timing'],
    cooldownhours: ['Пауза между действиями, ч', 'Интервал повторного получения или использования.', 'timing'],
    pollintervalms: ['Период проверки, мс', 'Интервал фоновой проверки. 1000 мс = 1 секунда.', 'timing'],
    updateintervalseconds: ['Период обновления, сек', 'Интервал обработки состояния модулем; не период опроса внешнего сайта.', 'timing'],
    successmessage: ['Сообщение при успехе', 'Текст сообщения, предусмотренного модулем.', 'messages'],
    errormessage: ['Сообщение об ошибке', 'Текст для неуспешного действия.', 'messages'],
    announcement: ['Объявление', 'Текст объявления модуля.', 'messages']
  };
  const own = (map, field) => Object.prototype.hasOwnProperty.call(map, field) ? map[field] : null;
  const found = own(common, name);
  const ordinary = true;
  const advancedLoot = ordinary && String(moduleKey).toLowerCase() === 'base-loot-collector' &&
    /budget|batch|scan|registry|occupancy|attempts|verify|relocat|overlap|cache|timeout|sql|database|runtime.*fallback|globalinventory|openchest|pickupfloor/.test(name);
  const group = advancedLoot ? 'advanced' : ordinary && /message$/.test(name) ? 'messages' : 'other';
  return found ? {label:found[0], hint:found[1], group:found[2]} : {label:configLabel(key), hint:'', group};
}

function renderSimpleVehicleRentalCard(profile, arrayKey, row, index, matches) {
  const title = profile.itemTitle(row, index);
  const asset = String(getNestedValue(row || {}, 'AssetName') || getNestedValue(row || {}, 'assetName') || '').trim();
  const alias = String(getNestedValue(row || {}, 'Alias') || getNestedValue(row || {}, 'alias') || '').trim();
  const price = Math.max(0, Number(getNestedValue(row || {}, 'PricePer10Minutes') || getNestedValue(row || {}, 'pricePer10Minutes') || 0));
  const start = Math.max(0, Number(getNestedValue(row || {}, 'InitialCharge') || getNestedValue(row || {}, 'initialCharge') || 0));
  const minutes = Math.max(0, Number(getNestedValue(row || {}, 'DefaultMinutes') || getNestedValue(row || {}, 'defaultMinutes') || getNestedValue(row || {}, 'Minutes') || getNestedValue(row || {}, 'minutes') || 0));
  const maxMinutes = Math.max(0, Number(getNestedValue(row || {}, 'MaxMinutes') || getNestedValue(row || {}, 'maxMinutes') || 0));
  const penalty = Math.max(0, Number(getNestedValue(row || {}, 'MissingVehiclePenalty') || getNestedValue(row || {}, 'missingVehiclePenalty') || 0));
  const catalogItem = asset ? findCatalogMatch(asset, 'vehicle') : null;
  const iconUrl = catalogItem ? (getCatalogIconUrl(catalogItem, 'vehicle') || generatedCatalogIconUrl(catalogItem, 'vehicle')) : generatedCatalogIconUrl({ vehicleId: asset, name: title, category: 'Транспорт' }, 'vehicle');
  const searchText = simpleModuleItemText(row, index, profile);
  return `<article class="wargm-item-card pack-item-card rental-vehicle-card simple-module-card ${state.simpleModuleEditIndex === index && state.simpleModuleEditArrayKey === arrayKey ? 'active' : ''}" data-simple-item-card="true" data-simple-item-array-key="${escapeAttr(arrayKey)}" data-simple-item-search-text="${escapeAttr(searchText)}" ${matches ? '' : 'hidden'}>
    <div class="wargm-item-thumb pack-item-thumb rental-vehicle-thumb" aria-hidden="true">
      ${iconUrl ? `<img src="${escapeAttr(iconUrl)}" alt="" loading="lazy" />` : ''}
      <span>${escapeHtml(shortCode(title || asset || 'VR'))}</span>
    </div>
    <div class="wargm-item-info pack-item-info rental-vehicle-info">
      <div class="wargm-item-title pack-item-title" title="${escapeAttr(title)}">${escapeHtml(title)}</div>
      <div class="pack-item-label">${escapeHtml(asset || 'ID транспорта не указан')}</div>
      <div class="vip-member-tags">
        <span class="wargm-item-category pack-item-category">${escapeHtml(alias ? `/${alias}` : 'команда не задана')}</span>
        <span class="vip-member-note">штраф: ${escapeHtml(penalty)}</span>
      </div>
    </div>
    <div class="wargm-item-pricing pack-item-metrics rental-vehicle-metrics">
      <div class="wargm-price-box pack-qty-box rental-price-box">
        <label>Старт</label>
        <strong>${escapeHtml(start)}</strong>
      </div>
      <div class="wargm-price-box pack-qty-box rental-price-box">
        <label>10 мин</label>
        <strong>${escapeHtml(price)}</strong>
      </div>
      <div class="wargm-price-box pack-qty-box rental-price-box">
        <label>Время</label>
        <strong>${escapeHtml(minutes || maxMinutes || '-')}</strong>
      </div>
    </div>
    <div class="pack-item-actions rental-vehicle-actions">
      <button type="button" class="mini-action primary pack-item-config" data-simple-item-open="${index}" data-simple-item-array-key="${escapeAttr(arrayKey)}">Настроить</button>
      <button type="button" class="wargm-item-delete pack-item-delete" data-array-remove="${escapeAttr(arrayKey)}" data-array-index="${index}" title="Удалить транспорт" aria-label="Удалить транспорт">Удалить</button>
    </div>
  </article>`;
}

function renderSimpleModuleItemsEditor(profile, arrayKey, rows) {
  if (state.simpleModuleEditArrayKey === arrayKey &&
      !state.simpleModuleEditDraft &&
      (!Number.isInteger(state.simpleModuleEditIndex) || !rows[state.simpleModuleEditIndex])) {
    resetSimpleModuleItemEditor();
  }
  const search = String(state.simpleModuleSearch || '').trim();
  const q = search.toLowerCase();
  const packMode = isPackItemsProfile(profile);
  const vipMode = isVipMembersProfile(profile);
  const vehicleMode = isVehicleRentalProfile(profile);
  const battlepassMode = isBattlepassRewardsProfile(profile);
  const upgradeMode = String(profile && profile.key || '').toLowerCase() === 'item-upgrade';
  let visible = 0;
  const cards = rows.map((row, index) => {
    const title = profile.itemTitle(row, index);
    const summary = profile.itemSummary(row, index);
    const searchText = simpleModuleItemText(row, index, profile);
    const matches = !q || searchText.includes(q);
    if (matches) visible += 1;
    if (packMode) return renderSimplePackItemCard(profile, arrayKey, row, index, matches);
    if (vipMode) return renderSimpleVipMemberCard(profile, arrayKey, row, index, matches);
    if (vehicleMode) return renderSimpleVehicleRentalCard(profile, arrayKey, row, index, matches);
    if (battlepassMode) return renderBattlepassRewardCard(profile, arrayKey, row, index, matches);
    if (upgradeMode) return renderUpgradeRuleCard(profile, arrayKey, row, index, matches);
    const enabled = getNestedValue(row || {}, 'Enabled') !== false && getNestedValue(row || {}, 'enabled') !== false;
    return `<article class="wargm-rule-card simple-module-card simple-rule-row ${state.simpleModuleEditIndex === index && state.simpleModuleEditArrayKey === arrayKey ? 'active' : ''}" data-simple-item-card="true" data-simple-item-array-key="${escapeAttr(arrayKey)}" data-simple-item-search-text="${escapeAttr(searchText)}" ${matches ? '' : 'hidden'}>
      <div class="simple-rule-main">
        <b title="${escapeAttr(title)}">${escapeHtml(title)}</b>
        <span class="wargm-rule-card-status ${enabled ? 'on' : 'off'}">${enabled ? 'включено' : 'выключено'}</span>
      </div>
      <div class="simple-rule-details">
        <span>${escapeHtml(configLabel(arrayKey))}</span>
        <p title="${escapeAttr(summary || title)}">${escapeHtml(summary || title)}</p>
      </div>
      <div class="wargm-rule-card-actions simple-rule-actions">
        <button type="button" class="mini-action primary" data-simple-item-open="${index}" data-simple-item-array-key="${escapeAttr(arrayKey)}">Редактировать</button>
        <button type="button" class="mini-action danger" data-array-remove="${escapeAttr(arrayKey)}" data-array-index="${index}">Удалить</button>
      </div>
    </article>`;
  }).join('');
  return `<div class="field wide array-editor simple-module-items-editor ${packMode ? 'pack-module-items-editor' : ''} ${vipMode ? 'vip-module-items-editor' : ''} ${vehicleMode ? 'vehicle-rental-items-editor' : ''} ${battlepassMode ? 'battlepass-items-editor' : ''} ${upgradeMode ? 'upgrade-items-editor' : ''}" data-simple-array-key="${escapeAttr(arrayKey)}">
    <div class="array-title simple-module-title">
      <label>${escapeHtml(profile.listTitle)}</label>
      <button type="button" class="mini-action primary" data-array-add="${escapeAttr(arrayKey)}">${escapeHtml(profile.addLabel)}</button>
    </div>
    <div class="wargm-rules-toolbar simple-module-toolbar">
      <input class="wargm-rule-search" data-simple-item-search placeholder="${escapeAttr(profile.searchPlaceholder)}" value="${escapeAttr(search)}" />
      <span class="wargm-rule-search-count" data-simple-item-search-count>${visible} / ${rows.length}</span>
    </div>
    <div class="wargm-rule-list simple-module-list ${packMode || vipMode || vehicleMode || battlepassMode || upgradeMode ? 'pack-module-list' : ''} ${vipMode ? 'vip-module-list' : ''} ${vehicleMode ? 'vehicle-rental-list' : ''} ${battlepassMode ? 'battlepass-list' : ''} ${upgradeMode ? 'upgrade-rule-list' : ''}">
      ${cards}
      <div class="muted-line wargm-rule-search-empty" data-simple-item-search-empty ${visible ? 'hidden' : ''}>${escapeHtml(search ? 'Ничего не найдено. Попробуйте другое название или очистите поиск.' : profile.emptyText)}</div>
    </div>
  </div>`;
}

function renderChatLinesEditor(path, meta, value) {
  const lines = normalizeChatLines(value);
  const limits = chatLineEditorLimits(state.moduleDraft || {});
  const language = chatResponseLanguageMeta(path);
  const issues = chatLineEditorIssues(lines, limits);
  const preview = lines.length
    ? lines.map((line, index) => `<div class="chat-lines-preview-row"><span>${index + 1}</span><p>${escapeHtml(line)}</p></div>`).join('')
    : `<div class="chat-lines-preview-empty">${escapeHtml(language.fallback)}</div>`;
  const rows = lines.length
    ? lines.map((line, index) => {
      const chars = chatLineCharacterCount(line);
      const bytes = chatLineByteLength(line);
      const over = bytes > limits.maxLineBytes;
      return `<div class="chat-lines-editor-row ${over ? 'is-invalid' : ''}" data-chat-lines-row="${index}">
        <span class="chat-lines-editor-index">${index + 1}</span>
        <div class="chat-lines-editor-input-wrap">
          <input type="text" data-chat-lines-input="true" data-chat-lines-index="${index}" value="${escapeAttr(line)}" autocomplete="off" />
          <small data-chat-lines-line-status="${index}" class="${over ? 'is-invalid' : ''}">${chars} симв. · ${bytes}/${limits.maxLineBytes} байт</small>
        </div>
        <div class="chat-lines-editor-actions" aria-label="Порядок строки ${index + 1}">
          <button type="button" class="mini-action" data-chat-lines-action="move-up" data-chat-lines-index="${index}" ${index === 0 ? 'disabled' : ''} title="Поднять строку">↑</button>
          <button type="button" class="mini-action" data-chat-lines-action="move-down" data-chat-lines-index="${index}" ${index >= lines.length - 1 ? 'disabled' : ''} title="Опустить строку">↓</button>
          <button type="button" class="mini-action danger" data-chat-lines-action="remove" data-chat-lines-index="${index}">Удалить</button>
        </div>
      </div>`;
    }).join('')
    : '<div class="chat-lines-editor-empty">Строк пока нет. Добавьте первую ниже или вставьте несколько строк сразу.</div>';
  return `<div class="chat-lines-editor" data-chat-lines-editor="true" data-chat-lines-path="${escapeAttr(path)}">
    <div class="chat-lines-editor-head">
      <div><span>${escapeHtml(language.label)}</span><p>Одна строка = одно сообщение игрового чата. Порядок здесь — порядок отправки.</p></div>
      <b data-chat-lines-summary="true">${formatRussianLineCount(lines.length)} / ${limits.maxLines}</b>
    </div>
    <div class="chat-lines-editor-list">${rows}</div>
    <div class="chat-lines-editor-add">
      <input type="text" data-chat-lines-new="true" placeholder="Новая строка ${escapeAttr(chatResponseCommandName())}" autocomplete="off" />
      <button type="button" class="mini-action primary" data-chat-lines-action="append">Добавить строку</button>
    </div>
    <div class="chat-lines-editor-bulk">
      <label>Вставить несколько строк</label>
      <textarea data-chat-lines-bulk="true" spellcheck="false" placeholder="Каждая новая строка станет отдельным сообщением"></textarea>
      <button type="button" class="mini-action" data-chat-lines-action="append-bulk">Добавить строки</button>
    </div>
    <div class="chat-lines-editor-feedback ${issues.length ? 'is-invalid' : ''}" data-chat-lines-feedback="true">
      ${issues.length ? escapeHtml(issues.join(' ')) : `Лимиты: до ${formatRussianLineCount(limits.maxLines)}, до ${limits.maxLineBytes} байт на строку.`}
    </div>
    <section class="chat-lines-preview">
      <div><h4>Предпросмотр отправки</h4><p>Игра отправит эти строки с заданной паузой. Технические команды не подставляются.</p></div>
      <div data-chat-lines-preview="true">${preview}</div>
    </section>
  </div>`;
}

function renderSimpleSettingControl(path, meta, value) {
  if (meta.kind === 'checkbox' && String(state.selectedModule || '').toLowerCase() === 'help-response' && path === 'AllowLanguageChange' && value == null) value = true;
  const attrs = `data-simple-setting-path="${escapeAttr(path)}" data-simple-setting-kind="${escapeAttr(meta.kind)}" aria-label="${escapeAttr(meta.label)}"`;
  if (meta.kind === 'mine-types') {
    if (!Array.isArray(value) || value.some(item => typeof item !== 'string')) return '<p class="module-config-warning">Список типов не прочитан или имеет неподдерживаемый формат. Исправьте watchedTypes в JSON; исходные данные сохранены.</p>';
    const names = {ImprovisedMine:'Самодельная мина',Mine_01:'Мина 01',Mine_02:'Мина 02',ImprovisedClaymore:'Самодельная «Клеймор»',Claymore:'«Клеймор»',PressureCookerBomb:'Бомба из скороварки',PipeBomb:'Трубчатая бомба',PromTrap:'Ловушка PromTrap',CartridgeTrap:'Патронная ловушка',StakePitTrap:'Яма с кольями',BarbedSpikeTrap:'Ловушка с шипами',FlareTrap:'Сигнальная ловушка',SilentAlarm:'Тихая сигнализация',C4:'Взрывчатка C4 (C4_Pack_ES)'};
    return `<div class="mine-type-picker">${[...new Set([...Object.keys(names),...value])].map(type => `<label><input type="checkbox" ${attrs} data-mine-type="${escapeAttr(type)}"${value.includes(type)?' checked':''} /><span>${escapeHtml(names[type] || type)}<small>${escapeHtml(type)}${names[type]?'':' · из конфигурации'}</small></span></label>`).join('')}</div><p class="module-item-help">Отмеченные типы входят в список проверки. Неизвестные ID сохраняются; список не подтверждает поддержку этих ловушек установленной игрой.</p>`;
  }
  if (meta.kind === 'checkbox' && typeof value !== 'boolean') {
    return `<select data-simple-setting-path="${escapeAttr(path)}" data-simple-setting-kind="optional-boolean" aria-label="${escapeAttr(meta.label)}"><option value="">Выберите значение</option><option value="true">Вкл.</option><option value="false">Выкл.</option></select>`;
  }
  if (meta.kind === 'checkbox') return `<div class="setting-control">${renderToggleInput(attrs, value === true || (String(state.selectedModule || '').toLowerCase() === 'help-response' && path === 'AllowLanguageChange' && value == null))}</div>`;
  if (meta.kind === 'number') {
    const selectedKey = String(state.selectedModule || '').toLowerCase();
    if (selectedKey === 'fast-travel' && String(path).toLowerCase() === 'ratepermeter') {
      const displayValue = typeof value === 'number' ? value * 10000 : value;
      return `<input ${attrs} data-travel-rate-unit="per100m" type="number" min="0" step="any" value="${escapeAttr(displayValue ?? '')}" />`;
    }
    const numericBounds = isChatResponseModuleKey(selectedKey) && path === 'LineDelayMs'
      ? ' min="40" max="1000" step="1"'
      : (isChatResponseModuleKey(selectedKey) && path === 'MaxLines'
        ? ' min="1" max="40" step="1"'
        : (isChatResponseModuleKey(selectedKey) && path === 'MaxLineBytes'
          ? ` min="16" max="${bridgeChatMessageByteLimit()}" step="1"`
          : ''));
    const effectiveValue = isChatResponseModuleKey(selectedKey) && path === 'MaxLineBytes' &&
      (value == null || String(value).trim() === '')
      ? bridgeChatMessageByteLimit()
      : value;
    return `<input ${attrs} type="number"${numericBounds || ' step="any"'} value="${escapeAttr(effectiveValue ?? '')}" />`;
  }
  if (String(meta.kind || '').startsWith('select:')) {
    const choices = String(meta.kind).slice(7).split('|');
    if (typeof value === 'string' && !choices.includes(value)) choices.unshift(value);
    const options = choices
      .map(opt => { const friendly = moduleSettingPresentation(path).choices; return `<option value="${escapeAttr(opt)}" ${String(value) === opt ? 'selected' : ''}>${escapeHtml(friendly?.[opt] || selectOptionLabel(opt))}</option>`; })
      .join('');
    return `<select ${attrs}>${options}</select>`;
  }
  if (meta.kind === 'number-list' || meta.kind === 'line-list') {
    const text = Array.isArray(value) ? value.join(meta.kind === 'number-list' ? ', ' : '\n') : String(value || '');
    return `<textarea ${attrs} spellcheck="false">${escapeHtml(text)}</textarea>`;
  }
  if (meta.kind === 'chat-lines') return renderChatLinesEditor(path, meta, value);
  if (meta.kind === 'json') {
    const text = value && typeof value === 'object' ? JSON.stringify(value, null, 2) : '{}';
    return `<textarea ${attrs} data-simple-setting-json="true" spellcheck="false">${escapeHtml(text)}</textarea>`;
  }
  const listAttr = meta.listId ? ` list="${escapeAttr(meta.listId)}"` : '';
  return `<input ${attrs}${listAttr} value="${escapeAttr(value || '')}" />`;
}

function renderSimpleModuleFields(config, profile) {
  const showMainItems = profile.noItems !== true;
  const arrayKey = simpleModuleArrayKey(config || {}, profile);
  const rows = showMainItems ? simpleModuleRows(config || {}, arrayKey) : [];
  const vipArrayKey = simpleModuleVipArrayKey(config || {}, profile);
  const vipRows = simpleModuleHasVipItems(profile) ? simpleModuleRows(config || {}, vipArrayKey) : [];
  const standaloneVipSettings = simpleModuleHasStandaloneVipSettings(profile);
  const active = simpleModuleTab(profile);
  const settings = renderSimpleSettingsPanel(config || {}, profile);
  const mainItemsProfile = showMainItems ? simpleModuleListProfile(profile, 'items') : null;
  const vipItemsProfile = simpleModuleListProfile(profile, 'vip-items');
  const extraPanels = simpleModuleExtraArrays(profile).map(extra => {
    const extraKey = simpleModuleExtraArrayKey(config || {}, extra);
    const extraRows = simpleModuleRows(config || {}, extraKey);
    const extraProfile = simpleModuleListProfile(profile, extra.tab);
    return {
      tab: extra.tab,
      label: extra.itemsTab || extra.tab,
      rows: extraRows,
      html: renderSimpleModuleItemsEditor(extraProfile, extraKey, extraRows)
    };
  });
  const vipPanel = simpleModuleHasVipItems(profile)
    ? `<div class="simple-vip-products-stack">
        ${renderSimpleModuleItemsEditor(vipItemsProfile, vipArrayKey, vipRows)}
        ${renderSimpleVipSettingsPanel(config || {}, profile)}
      </div>`
    : '';
  return `<div class="module-settings-view wargm-module-view simple-module-view">
    <div class="wargm-module-tabs simple-module-tabs" role="tablist" aria-label="${escapeAttr(profile.listTitle)}">
      <button type="button" class="tab wargm-module-tab ${active === 'settings' ? 'active' : ''}" data-simple-config-tab="settings" role="tab" aria-selected="${active === 'settings'}">Основные настройки</button>
      ${showMainItems ? `<button type="button" class="tab wargm-module-tab ${active === 'items' ? 'active' : ''}" data-simple-config-tab="items" role="tab" aria-selected="${active === 'items'}">${escapeHtml(profile.itemsTab)} <span>${rows.length}</span></button>` : ''}
      ${simpleModuleHasVipItems(profile) ? `<button type="button" class="tab wargm-module-tab ${active === 'vip-items' ? 'active' : ''}" data-simple-config-tab="vip-items" role="tab" aria-selected="${active === 'vip-items'}">${escapeHtml(profile.vipItemsTab || 'VIP товары')} <span>${vipRows.length}</span></button>` : ''}
      ${standaloneVipSettings ? `<button type="button" class="tab wargm-module-tab ${active === 'vip-settings' ? 'active' : ''}" data-simple-config-tab="vip-settings" role="tab" aria-selected="${active === 'vip-settings'}">Настройки VIP</button>` : ''}
      ${extraPanels.map(panel => `<button type="button" class="tab wargm-module-tab ${active === panel.tab ? 'active' : ''}" data-simple-config-tab="${escapeAttr(panel.tab)}" role="tab" aria-selected="${active === panel.tab}">${escapeHtml(panel.label)} <span>${panel.rows.length}</span></button>`).join('')}
    </div>
    <div class="wargm-module-tab-panel" data-simple-config-panel="settings" ${active === 'settings' ? '' : 'hidden'}>${settings}</div>
    ${showMainItems ? `<div class="wargm-module-tab-panel simple-products-panel" data-simple-config-panel="items" ${active === 'items' ? '' : 'hidden'}>${renderSimpleModuleItemsEditor(mainItemsProfile, arrayKey, rows)}</div>` : ''}
    ${simpleModuleHasVipItems(profile) ? `<div class="wargm-module-tab-panel simple-products-panel simple-vip-products-panel" data-simple-config-panel="vip-items" ${active === 'vip-items' ? '' : 'hidden'}>${vipPanel}</div>` : ''}
    ${standaloneVipSettings ? `<div class="wargm-module-tab-panel" data-simple-config-panel="vip-settings" ${active === 'vip-settings' ? '' : 'hidden'}>${renderSimpleVipSettingsPanel(config || {}, profile)}</div>` : ''}
    ${extraPanels.map(panel => `<div class="wargm-module-tab-panel simple-products-panel" data-simple-config-panel="${escapeAttr(panel.tab)}" ${active === panel.tab ? '' : 'hidden'}>${panel.html}</div>`).join('')}
  </div>`;
}

function validateGarageSettings(cfg) {
  if (!cfg || Object.keys(cfg).length !== 6 || typeof cfg.AllowVehicleLookup !== 'boolean' ||
      cfg.AllowVehicleLookup !== state.modules.find(m => m.key === 'virtual-garage')?.config?.AllowVehicleLookup ||
      typeof cfg.Enabled !== 'boolean' || typeof cfg.FeeEnabled !== 'boolean' ||
      !['mwcoin', 'cash', 'gold'].includes(cfg.FeeCurrency)) {
    throw new Error('Проверьте параметры гаража. Служебные поля менять нельзя.');
  }
  if (!Number.isInteger(cfg.CooldownSeconds) || cfg.CooldownSeconds < 0 || cfg.CooldownSeconds > 2678400)
    throw new Error('Введите целое число секунд от 0 до 2 678 400.');
  if (!Number.isInteger(cfg.FeeAmount) || cfg.FeeAmount < 1 || cfg.FeeAmount > 1000000)
    throw new Error('Введите целую сумму от 1 до 1 000 000.');
}

function renderGarageSettings(config) {
  const module = state.modules.find(m => m.key === 'virtual-garage');
  const root = els.moduleFields;
  root.innerHTML = `<section class="vehicle-tax garage-settings">
    <p class="tax-summary" data-garage-state></p>
    <div class="tax-fields">
      <label>Включить гараж<input data-garage-field="Enabled" type="checkbox"></label>
      <label>Интервал между постановками, с
        <input data-garage-field="CooldownSeconds" type="number" step="1" min="0" max="2678400" required>
        <span>0 — без ограничения. Максимум 31 день.</span>
      </label>
    </div>
    <h3>Плата за постановку</h3>
    <p>Интервал действует отдельно для каждого игрока с момента успешной постановки. Вызов транспорта всегда бесплатный.</p>
    <label>Взимать плату<input data-garage-field="FeeEnabled" type="checkbox"></label>
    <div class="tax-fields">
      <label>Валюта<select data-garage-field="FeeCurrency">
        <option value="mwcoin">MWCoin</option><option value="cash">Наличные</option><option value="gold">Золото</option>
      </select></label>
      <label>Сумма<input data-garage-field="FeeAmount" type="number" step="1" min="1" max="1000000" required></label>
    </div>
    <p data-garage-terms></p><p class="tax-error" role="status" data-garage-error></p>
  </section>`;
  const savedState = module?.configRead?.garageReady === true
    ? 'Гараж работает на выбранном сервере.'
    : !module?.config?.Enabled ? 'Гараж выключен на выбранном сервере.'
    : module.config.AllowVehicleLookup === false ? 'Гараж недоступен. Поиск транспорта отключён на сервере.'
    : 'Сервер пока не подтвердил готовность гаража.';
  const fields = root.querySelectorAll('[data-garage-field]');
  const writable = moduleConfigIsWritable(module);
  const refresh = () => {
    const cfg = state.moduleDraft;
    const changed = moduleConfigFingerprint(cfg) !== state.moduleConfigBaselines['virtual-garage'];
    root.querySelector('[data-garage-state]').textContent = savedState +
      (changed ? ' Новые условия вступят в силу после сохранения.' : '');
    for (const field of fields) {
      field.disabled = !writable || (!cfg.FeeEnabled && ['FeeAmount','FeeCurrency'].includes(field.dataset.garageField));
    }
    root.querySelector('[data-garage-terms]').textContent = !cfg.FeeEnabled ? 'Постановка бесплатная.'
      : cfg.FeeCurrency === 'gold' ? 'Золото списывается с банковского счёта.'
      : 'Игроку нужно взять в руки точную сумму одной стопкой. Сдачи нет.';
    let message = '';
    try { validateGarageSettings(cfg); } catch (error) { message = error.message; }
    root.querySelector('[data-garage-error]').textContent = message;
  };
  for (const field of fields) {
    const key = field.dataset.garageField;
    if (field.type === 'checkbox') field.checked = config[key] === true;
    else field.value = config[key];
    field.addEventListener('input', () => {
      state.moduleDraft[key] = field.type === 'checkbox' ? field.checked :
        field.type === 'number' ? field.valueAsNumber : field.value;
      setModuleDraftText();
      refresh();
    });
  }
  refresh();
}

function renderModuleFields(config) {
  if (state.selectedModule === 'virtual-garage') {
    clearSchedulerJobPortal(); clearSimpleModuleItemPortal(); clearSimpleSettingPortal();
    renderGarageSettings(config); updateModuleCatalogVisibility(); return;
  }
  if (state.selectedModule === 'animal-hunt' && globalThis.AnimalHuntEditor) {
    clearSchedulerJobPortal(); clearSimpleModuleItemPortal(); clearSimpleSettingPortal();
    const context=moduleReadContext(), selection=state.moduleSelectionGeneration;
    AnimalHuntEditor.mount(els.moduleFields, config, value => { state.moduleDraft=value; setModuleDraftText(); }, {
      save: () => saveSelectedModule(true), status: () => api('/api/module-state?key=animal-hunt'),
      context: [context.apiBase,context.generation,selection].join('|'),
      isCurrent: () => moduleReadContextMatches(context)&&state.selectedModule==='animal-hunt'&&state.moduleSelectionGeneration===selection
    });
    ensurePanelCatalogs(); updateModuleCatalogVisibility(); return;
  }
  if (state.selectedModule === 'vehicle-tax' && globalThis.VehicleTaxEditor) {
    clearSchedulerJobPortal(); clearSimpleModuleItemPortal(); clearSimpleSettingPortal();
    VehicleTaxEditor.mount(els.moduleFields, config, value => { Object.assign(state.moduleDraft,value); setModuleDraftText(); }, api);
    updateModuleCatalogVisibility(); return;
  }
  if (state.selectedModule === 'dlc' && globalThis.DlcEditor) {
    clearSchedulerJobPortal(); clearSimpleModuleItemPortal(); clearSimpleSettingPortal();
    DlcEditor.mount(els.moduleFields, config, value => { state.moduleDraft = value; setModuleDraftText(); }, {save: saveSelectedModule});
    updateModuleCatalogVisibility(); return;
  }
  if (state.selectedModule === 'bot-shop' && globalThis.BotShopEditor) {
    clearSchedulerJobPortal(); clearSimpleModuleItemPortal(); clearSimpleSettingPortal();
    BotShopEditor.mount(els.moduleFields, config, value => { state.moduleDraft = value; setModuleDraftText(); }, api, {save: saveSelectedModule, scope: state.apiBase + '|' + state.apiConnectionGeneration});
    updateModuleCatalogVisibility(); return;
  }
  if (state.selectedModule === 'point-item-spawn' && globalThis.PointItemSpawnEditor) {
    clearSchedulerJobPortal(); clearSimpleModuleItemPortal(); clearSimpleSettingPortal();
    PointItemSpawnEditor.mount(els.moduleFields, config, value => { state.moduleDraft = value; setModuleDraftText(); },
      () => api('/api/point-item-spawn/status'));
    updateModuleCatalogVisibility();
    return;
  }
  if (state.selectedModule === 'midway-menu' && globalThis.MidwayMenuEditor) {
    clearSchedulerJobPortal(); clearSimpleModuleItemPortal(); clearSimpleSettingPortal();
    MidwayMenuEditor.mount(els.moduleFields, config, value => { state.moduleDraft = value; setModuleDraftText(); });
    updateModuleCatalogVisibility();
    return;
  }
  const entries = Object.entries(config || {});
  if (String(state.selectedModule || '').toLowerCase() === 'scheduled-events') {
    clearSimpleModuleItemPortal();
    clearSimpleSettingPortal();
    els.moduleFields.innerHTML = renderSchedulerModuleFields(config || {});
    void attachModulePointTools(els.moduleFields);
    updateModuleCatalogVisibility();
    renderSchedulerJobPortal();
    return;
  }
  if (isExternalShopModule()) {
    clearSchedulerJobPortal();
    clearSimpleModuleItemPortal();
    clearSimpleSettingPortal();
    els.moduleFields.innerHTML = renderWargmModuleFields(config || {});
    if (state.selectedModule === 'wargm-shop' && globalThis.WargmFinance) {
      WargmFinance.mount(els.moduleFields, api, `${state.apiBase}|${state.apiConnectionGeneration}`);
    }
    updateModuleCatalogVisibility();
    return;
  }
  const simpleProfile = simpleModuleProfile();
  if (simpleProfile) {
    clearSchedulerJobPortal();
    els.moduleFields.innerHTML = renderSimpleModuleFields(config || {}, simpleProfile);
    if(state.selectedModule==='fast-travel')void attachModulePointTools(els.moduleFields);
    updateModuleCatalogVisibility();
    renderSimpleModuleItemPortal(config || {});
    renderSimpleSettingPortal(config || {});
    return;
  }
  clearSchedulerJobPortal();
  clearSimpleModuleItemPortal();
  clearSimpleSettingPortal();
  els.moduleFields.innerHTML = renderGenericModuleFields(config || {});
  updateModuleCatalogVisibility();
}
