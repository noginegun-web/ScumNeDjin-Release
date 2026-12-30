// Injected into the (uncached) panel HTML from the exact static file bytes.
// Direct server panels without the portal metadata use revalidation.
const STATIC_ASSET_VERSIONS = (() => {
  try {
    const versions = JSON.parse(document.querySelector('meta[name="panel-content-versions"]')?.content || '{}');
    // The portal stamps quoted asset URLs in HTML even before backend upgrades.
    for (const meta of document.querySelectorAll('meta[name="panel-catalog-asset"]')) {
      const match = /^([/]panel-assets[/][a-z-]+[.]json)[?]v=([a-f0-9]{64})$/.exec(meta.content);
      if (match) versions[match[1]] = match[2];
    }
    return versions;
  }
  catch (_) { return {}; }
})();

function versionedPanelAsset(path) {
  const version = STATIC_ASSET_VERSIONS[path];
  return version ? `${path}${path.includes('?') ? '&' : '?'}v=${encodeURIComponent(version)}` : path;
}

let moduleFieldsBundlePromise = null;
function ensureModuleFieldsBundle() {
  if (typeof renderModuleFields === 'function') return Promise.resolve();
  if (moduleFieldsBundlePromise) return moduleFieldsBundlePromise;
  moduleFieldsBundlePromise = new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = versionedPanelAsset('/panel-assets/module-fields-lazy.js');
    script.async = true;
    script.onload = () => typeof renderModuleFields === 'function' ? resolve() : reject(new Error('Модуль настроек не загрузился.'));
    script.onerror = () => reject(new Error('Не удалось загрузить редактор модулей.'));
    document.head.appendChild(script);
  }).catch(error => { moduleFieldsBundlePromise = null; throw error; });
  return moduleFieldsBundlePromise;
}

// API credentials are deliberately memory-only.  The old localStorage values
// made an already-open browser profile bypass the access screen after reload.
for (const key of ['nedjin.apiKey.v2', 'nedjin.apiKey']) {
  try { localStorage.removeItem(key); } catch (_) {}
}

const MAP_TILE_BASE = 'https://cdn.scum-map.com/tiles/scum/island/v50.0.2025.06.17-scum-1.0/regular';
const MAP_TILE_LEVELS = [
  { level: 3, columns: 2 },
  { level: 4, columns: 4 },
  { level: 5, columns: 8 },
  { level: 6, columns: 16 }
];

const state = {
  apiKey: '',
  apiBase: '',
  apiConnectionGeneration: 0,
  panelUnlocked: false,
  panelBootstrapped: false,
  page: 'servers',
  servers: [],
  players: [],
  squads: [],
  chat: [],
  chatRenderSignature: '',
  chatRenderContext: '',
  kills: [],
  homes: [],
  welcomeTimers: [],
  welcomeOptimisticTimers: [],
  welcomeClaims: [],
  welcomeTimersLoaded: false,
  welcomeTimersLoading: false,
  welcomeTimersAvailable: false,
  welcomeClaimsAvailable: false,
  welcomeReadGeneration: 0,
  playerBattlepassRead: null,
  downloads: [],
  items: [],
  vehicles: [],
  vehicleRentals: [],
  skillCatalog: [],
  itemIcons: {},
  itemIconOverrides: {},
  itemIconLookup: new Map(),
  itemIconAssetsLoaded: false,
  itemIconAssetsLoading: false,
  itemIconAssetsPromise: null,
  generatedIconCache: new Map(),
  itemBatch: [],
  wargmItems: [],
  map: null,
  modules: [],
  selectedModule: null,
  moduleSelectionGeneration: 0,
  moduleDraft: null,
  moduleConfigBaselines: {},
  moduleConfigRevisions: {},
  modulesReadGeneration: 0,
  modulesLoadError: '',
  mapZoom: 1,
  mapPan: { x: 0, y: 0 },
  mapTileSignature: '',
  mapTileExpected: 0,
  mapTileLoaded: 0,
  mapTileFailed: 0,
  mapTileReady: false,
  mapDragMoved: false,
  mapPointer: { active: false, id: null, lastX: 0, lastY: 0, startX: 0, startY: 0 },
  mapSelection: null,
  mapTrackPlayer: '',
  mapTrails: new Map(),
  mapLastSource: '',
  mapLastRefreshedAt: 0,
  mapLastGoodPlayers: [],
  mapLastGoodAt: 0,
  playersSource: '',
  playersWarning: '',
  world: { map: {}, vehicles: [], economy: {} },
  worldTab: 'bases',
  worldSearch: '',
  worldMissingCoordinatesOnly: false,
  auditTab: 'actions',
  auditRows: [],
  auditSearch: '',
  auditLoading: null,
  auditFailed: false,
  auditMarkup: '',
  auditRefreshedAt: 0,
  taskTab: 'jobs',
  taskConfig: {},
  taskJobs: [],
  taskRuns: [],
  taskSearch: '',
  taskLoading: false,
  // Console history is deliberately session-memory only. It improves the
  // operator loop without persisting commands (which may contain sensitive
  // arguments) to the browser profile.
  consoleHistory: [],
  consoleHistoryIndex: -1,
  commandPaletteOpen: false,
  commandPaletteQuery: '',
  commandPaletteIndex: 0,
  commandPaletteResults: [],
  selectedPlayerTarget: null,
  playerInventory: {},
  playerFacts: {},
  chatAuxLoaded: {},
  chatAuxLoading: {},
  playersRefreshInFlight: null,
  playersLastRefreshAttemptAt: 0,
  statusRefreshInFlight: null,
  playersLastRefreshedAt: 0,
  hiddenRuntimePlayers: 0,
  runtimeOnlyPlayers: 0,
  actionLog: [],
  operationsStatsPlayers: [],
  operationsLockpick: [],
  operationsLockpickMeta: {},
  operationsDetail: null,
  selectedOperationsProfileId: '',
  operationsStatsLoading: false,
  operationsStatsSearchTimer: null,
  lastCatalogInput: null,
  catalogMode: 'items',
  catalogSearch: '',
  catalogCategory: '',
  catalogSelected: null,
  serviceTab: 'player',
  wargmConfigTab: 'settings',
  wargmRuleEditIndex: null,
  wargmRuleSearch: '',
  vipConfigTab: 'settings',
  selectedSquadKey: '',
  selectedKillKey: '',
  simpleModuleTabs: {},
  simpleModuleEditIndex: null,
  simpleModuleEditArrayKey: null,
  simpleModuleEditDraft: null,
  simpleModuleEditIsNew: false,
  simpleSettingEditPath: null,
  simpleModuleSearch: '',
  schedulerConfigTab: 'settings',
  schedulerJobIndex: null,
  schedulerJobEditIndex: null,
  schedulerJobEditIsNew: false,
  schedulerJobSearch: '',
  language: window.SCUMNEDI18n?.initial || (() => { try { return localStorage.getItem('nedjin.language.v1'); } catch (_) { return ''; } })() || 'ru',
  lastStatus: null,
  lastDiagnosticsProblem: null,
  serverConfigs: [],
  selectedServerConfig: '',
  serverConfigExpanded: false,
  serverConfigLoadVersion: 0,
  serverConfigLoading: false,
  serverConfigSaving: false,
  serverConfigLoadedName: '',
  serverConfigLoadedContent: null,
  serverConfigLoadedRevision: '',
  serverConfigDraftDirty: false,
  pageRefreshInFlight: null,
  pageRefreshName: '',
  pageLastRefreshedAt: {},
  pageLastAttemptedAt: {},
  pageRefreshOperations: new Map(),
  pageRefreshSequence: 0
};

function normalizeApiBase(input) {
  let value = String(input || '').trim();
  if (!value) return '';
  if (!/^https?:\/\//i.test(value)) value = `http://${value}`;
  try {
    const url = new URL(value, window.location.origin);
    url.hash = '';
    url.search = '';
    url.pathname = url.pathname.replace(/\/(?:panel|index)\.html$/i, '/');
    url.pathname = url.pathname.replace(/\/+$/, '');
    return url.pathname && url.pathname !== '/' ? `${url.origin}${url.pathname}` : url.origin;
  } catch (_) {
    return '';
  }
}

state.apiBase = normalizeApiBase(state.apiBase);

const els = {};
for (const el of document.querySelectorAll('[id]')) els[el.id] = el;
if (!els.saveApiKey && els.connectBtn) els.saveApiKey = els.connectBtn;
if (els.serverHost && !els.serverHost.value) els.serverHost.value = state.apiBase || window.location.origin;

const panelI18n = {
  ru: {
    platform: 'ScumNeD',
    bridge: 'мост',
    players: 'игроки',
    checking: 'проверка...',
    online: 'в сети',
    offline: 'не в сети',
    noConnection: 'нет связи',
    readable: 'читается',
    missing: 'не найдена',
    connectedHost: 'подключённая площадка',
    pages: {
      servers: 'Обзор сервера',
      settings: 'Настройки SCUM',
      players: 'Игроки',
      map: 'Живая карта',
      squads: 'Отряды',
      chat: 'Чат',
      kills: 'Убийства',
      modules: 'Модули',
      services: 'Операции',
      'item-trail': 'История предметов',
      statistics: 'Статистика',
      world: 'Мир',
      audit: 'Журнал событий',
      tasks: 'Расписание',
      console: 'Серверная консоль',
      downloads: 'Загрузки',
      diagnostics: 'Диагностика'
    }
  },
  en: {
    platform: 'ScumNeD',
    bridge: 'bridge',
    players: 'players',
    checking: 'checking...',
    online: 'online',
    offline: 'offline',
    noConnection: 'no connection',
    readable: 'readable',
    missing: 'missing',
    connectedHost: 'connected host',
    pages: {
      servers: 'Server overview',
      settings: 'SCUM settings',
      players: 'Players',
      map: 'Live map',
      squads: 'Squads',
      chat: 'Chat',
      kills: 'Kills',
      modules: 'Plugins',
      services: 'Operations',
      'item-trail': 'Item history',
      statistics: 'Statistics',
      world: 'World',
      audit: 'Audit',
      tasks: 'Tasks',
      console: 'Console',
      downloads: 'Downloads',
      diagnostics: 'Diagnostics'
    }
  }
};

const PANEL_TEXT_EN = {
  'Панель управления': 'Control panel',
  'Подключение': 'Connection',
  'IP:PORT или URL панели': 'IP:PORT or panel URL',
  'Ключ доступа': 'Access key',
  'Ключ доступа не задан.': 'Access key is not set.',
  'Подключиться': 'Connect',
  'Сервер': 'Server',
  'Статус': 'Status',
  'Обзор сервера': 'Server overview',
  'SCUM сервер': 'SCUM server',
  'SCUM серверы': 'SCUM servers',
  'проверка...': 'checking...',
  'Язык панели': 'Panel language',
  'Русский': 'Russian',
  'Серверы': 'Servers',
  'Игроки': 'Players',
  'Отряды': 'Squads',
  'Чат': 'Chat',
  'Убийства': 'Kills',
  'Плагины': 'Plugins',
  'Сервисы': 'Services',
  'Статистика': 'Statistics',
  'Консоль': 'Console',
  'Операции': 'Operations',
  'Аудит': 'Audit',
  'Задачи': 'Tasks',
  'Планировщик сервера и история запусков в одном read-only обзоре.': 'Server scheduler and run history in one read-only overview.',
  'Задания': 'Jobs',
  'История запусков': 'Run history',
  'Открыть редактор': 'Open editor',
  'Поиск задания, режима или команды': 'Search task, mode, or command',
  'Источник: ожидание планировщика': 'Source: waiting for scheduler',
  'Единый read-only журнал операций, команд и событий. Секреты и ключи доступа маскируются.': 'Unified read-only journal of operations, commands, and events. Secrets and access keys are masked.',
  'Операции': 'Operations',
  'Команды': 'Commands',
  'События': 'Events',
  'Поиск по действию, игроку, SteamID или результату': 'Search by action, player, SteamID, or result',
  'Журнал ещё не загружен.': 'Audit log has not been loaded yet.',
  'Командный канал': 'Command channel',
  'Консоль': 'Console',
  'Команды и журнал': 'Commands and log',
  'Переподключить': 'Reconnect',
  'Адрес панели': 'Panel address',
  'Открыть меню': 'Open menu',
  'Загрузки': 'Downloads',
  'Файлы пакета': 'Package files',
  'ФАЙЛЫ ПАКЕТА': 'PACKAGE FILES',
  'Обнаружена ошибка ScumNeD': 'ScumNeD issue detected',
  'Скачайте диагностический пакет, откройте тикет в Discord и прикрепите файл вручную.': 'Download the diagnostics package, open a Discord ticket, and attach the file manually.',
  'Открыть тикет': 'Open ticket',
  'Скачать логи': 'Download logs',
  'Команды и статус обрабатываются автоматически. Ключ доступа храните только у администраторов.': 'Commands and status are processed automatically. Keep the access key admin-only.',
  'Панель сервера': 'Server panel',
  'Поддержка автора': 'Support author',
  'Обновить': 'Refresh',
  'Обновить события': 'Refresh events',
  'Подключенные игровые серверы и быстрые действия выбранного экземпляра.': 'Connected game servers and quick actions for the selected instance.',
  'Последние события': 'Recent events',
  'Быстрые действия': 'Quick actions',
  'Сообщение всем игрокам': 'Message all players',
  'Отправить': 'Send',
  '#Announce Перезапуск через 10 минут': '#Announce Restart in 10 minutes',
  'Выполнить': 'Run',
  'Отправить команду': 'Send command',
  'Выдать': 'Give',
  'В список': 'To list',
  'Выдать список': 'Give list',
  'Телепорт': 'Teleport',
  'Золото': 'Gold',
  'Создать': 'Create',
  'Транспорт': 'Vehicles',
  'Другое': 'Other',
  'Поиск по имени или SteamID': 'Search by name or SteamID',
  'Сортировка: имя': 'Sort: name',
  'Сортировка: деньги': 'Sort: money',
  'Сортировка: слава': 'Sort: fame',
  'Сортировка: последний вход': 'Sort: last login',
  'Игрок': 'Player',
  'оффлайн': 'offline',
  'онлайн': 'online',
  'SteamID не выбран': 'SteamID not selected',
  'SteamID не найден': 'SteamID not found',
  'Профиль': 'Profile',
  'Скрыть': 'Hide',
  'Выдача предметов': 'Item delivery',
  'ID предмета или поиск по каталогу': 'Item ID or catalog search',
  'Кол-во': 'Qty',
  'Выдать игроку': 'Give to player',
  'Еда': 'Food',
  'Вода': 'Water',
  'Бинт': 'Bandage',
  'Стартпак': 'Starter pack',
  'Статус обновится при открытии игрока.': 'Status updates when the player profile is opened.',
  'Выдать стартпак': 'Give starter pack',
  'Снять стартпак': 'Reset starter pack',
  'Battlepass': 'Battlepass',
  'Выдаётся автоматически после входа. Игрок может проверить статус командой /battlepass.': 'Granted automatically after login. The player can check status with /battlepass.',
  'Перемещение': 'Teleport',
  'Координаты': 'Coordinates',
  'Аренда': 'Rental',
  'Операции с игроком': 'Player operations',
  'Структурированные действия: стартпак, дома, перемещение, аренда, Wargm и Discord. Низкоуровневые команды находятся в разделе «Командный канал».': 'Structured actions: starter pack, homes, travel, rental, Wargm, and Discord. Low-level commands are in Command channel.',
  'SteamID, runtime или имя игрока': 'SteamID, runtime key, or player name',
  'Сырая команда SCUM': 'Raw SCUM command',
  'Для диагностики и редких админ-команд. Обычные выдачи, баланс и транспорт лучше выполнять через готовые формы ниже или через профиль игрока.': 'For diagnostics and rare admin commands. Use the forms below or the player profile for regular grants, balance, and vehicles.',
  'Частые команды': 'Common commands',
  'История команд этой сессии': 'Commands from this session',
  'Выбери команду': 'Choose a command',
  'Вставить': 'Insert',
  'Очистить историю': 'Clear history',
  'Скопировать результат': 'Copy result',
  'Экспортировать результат': 'Export result',
  'Ctrl+Enter — выполнить. История хранится только до закрытия вкладки.': 'Ctrl+Enter — run. History is kept only until this tab is closed.',
  'Вставь команду для выполнения.': 'Insert a command to run.',
  'Результат пока пуст.': 'No result yet.',
  'Результат скопирован.': 'Result copied.',
  'История команд очищена.': 'Command history cleared.',
  'Состояние канала': 'Channel status',
  'Показывает, принимает ли сервер команды. Игровой эффект у части действий подтверждается отдельными журналами и может быть недоступен для Ark-консоли.': 'Shows whether the server accepts commands. Some gameplay effects are confirmed by separate logs and may be unavailable through the Ark console.',
  'Координаты и баланс': 'Coordinates and balance',
  'Создание транспорта': 'Vehicle spawn',
  'Переместить игрока': 'Teleport player',
  'Открыть расширенный телепорт': 'Open advanced teleport',
  'Управление': 'Management',
  'Инвентарь': 'Inventory',
  'Баланс': 'Balance',
  'Навыки и атрибуты': 'Skills and attributes',
  'Транспорт': 'Vehicles',
  'Модерация': 'Moderation',
  'Причина действия': 'Action reason',
  'Кикнуть': 'Kick',
  'Забанить': 'Ban',
  'Живая карта': 'Live map',
  'Карта': 'Map',
  'Диагностика': 'Diagnostics',
  'Канал: проверка...': 'Channel: checking...',
  'Live-координаты игроков, транспорта и базовых объектов поверх карты.': 'Live coordinates for players, vehicles, and base objects over the map.',
  'Сброс': 'Reset',
  'Карта SCUM': 'SCUM map',
  'Слои': 'Layers',
  'Сундуки': 'Chests',
  'Флаги': 'Flags',
  'Треки перемещений': 'Movement trails',
  'Отслеживание': 'Tracking',
  'Все игроки': 'All players',
  'Очистить трек': 'Clear trail',
  'Трек строится из свежих live-снимков этой сессии панели.': 'The trail is built from fresh live snapshots in this panel session.',
  'Редкие низкоуровневые команды доступны отдельно.': 'Rare low-level commands are available separately.',
  'Открыть расширенные команды': 'Open advanced commands',
  'Курсор': 'Cursor',
  'Наведите курсор на карту': 'Move the cursor over the map',
  'Снимок:': 'Snapshot:',
  'в базе, координаты не отдаются': 'in database, coordinates unavailable',
  'нет данных': 'no data',
  'Выбранная точка': 'Selected point',
  'Ничего не выбрано.': 'Nothing selected.',
  'Поиск по отряду или участнику': 'Search by squad or member',
  'Чат сервера': 'Server chat',
  'Глобальный': 'Global',
  'Локальный': 'Local',
  'Отряд': 'Squad',
  'Админ': 'Admin',
  'Команды': 'Commands',
  'Поиск по сообщению или игроку': 'Search by message or player',
  'Отправка': 'Send message',
  'SteamID или имя, пусто = всем': 'SteamID or name, empty = everyone',
  'Убийства сервера': 'Server kills',
  'Экономика': 'Economy',
  'Дом': 'Home',
  'Дома': 'Homes',
  'Магазин': 'Shop',
  'Настройки': 'Settings',
  'Игроки VIP': 'VIP players',
  'VIP игроки': 'VIP players',
  'VIP': 'VIP',
  'Добавить': 'Add',
  'Сохранить': 'Save',
  'Удалить': 'Delete',
  'Редактировать': 'Edit',
  'Отмена': 'Cancel',
  'Закрыть': 'Close',
  'Проверить': 'Check',
  'Запустить': 'Run',
  'Выключено': 'Disabled',
  'Включено': 'Enabled',
  'работает': 'running',
  'нет связи': 'no connection',
  'читается': 'readable',
  'данные доступны': 'data available',
  'события доступны': 'events available',
  'подключённая площадка': 'connected host',
  'подключенная площадка': 'connected host',
  'мост': 'bridge',
  'игроки': 'players',
  'Сейчас серверный лог не подтверждает игроков онлайн.': 'The server log does not currently confirm online players.',
  'Событий пока нет.': 'No events yet.',
  'настроен': 'configured',
  'Ключ': 'Key',
  'Мост': 'Bridge',
  'не задан': 'not set',
  'Все': 'All',
  'Загружаю инвентарь...': 'Loading inventory...',
  'Пусто или слот не сохранён в базе.': 'Empty or the slot is not saved in the database.',
  'Быстрые слоты': 'Quick slots',
  'Экипировка и контейнеры': 'Equipment and containers',
  'Нет записей': 'No records',
  'ручная точка': 'manual point',
  'Цена считается от позиции игрока: укажи онлайн-игрока сверху.': 'The price is calculated from the player position: select an online player above.',
  'Укажи маршрут или координаты точки.': 'Select a route or point coordinates.',
  'Предметы': 'Items',
  'Для кейса добавь несколько предметов в набор. Если набор пуст, выдастся один предмет из поля ID.': 'For a case, add several items to the set. If the set is empty, one item from the ID field is delivered.',
  'Выдача транспорта ставится в live-очередь и выполняется рядом с выбранным игроком.': 'Vehicle delivery is queued live and executed near the selected player.',
  'Вызывает SCUM cargo drop по live-координатам выбранного игрока через ScheduleWorldEvent BP_CargoDropEvent X= Y= Z=.': 'Calls a SCUM cargo drop at the selected player live coordinates through ScheduleWorldEvent BP_CargoDropEvent X= Y= Z=.',
  'Выдаёт VIP-привилегию на указанное число дней. Если у игрока уже есть VIP, срок продлится от текущей даты окончания.': 'Grants VIP privileges for the selected number of days. If the player already has VIP, the expiration date is extended.',
  'Изменяет обычный баланс игрока через безопасный bridge route.': 'Changes the player normal balance through the safe bridge route.',
  'Начисляет или списывает золото игроку через безопасный bridge route.': 'Adds or removes player gold through the safe bridge route.',
  'Начисляет или списывает очки славы поверх текущей суммы.': 'Adds or removes fame points on top of the current value.',
  'Навык': 'Skill',
  'Выбери навык из каталога или введи точное имя, например Handgun или Melee Weapons.': 'Select a skill from the catalog or enter an exact name, for example Handgun or Melee Weapons.',
  'Все навыки': 'All skills',
  'Выдаёт весь список навыков SCUM выбранному игроку. Для полной прокачки оставь уровень 4.': 'Grants the full SCUM skill list to the selected player. Leave level 4 for max training.',
  'Атрибуты': 'Attributes',
  'Укажи четыре значения персонажа: сила, тело, ловкость и интеллект.': 'Set four character values: strength, constitution, dexterity, and intelligence.',
  'Команда': 'Command',
  'Для редких случаев. Используй только проверенные SCUM-команды.': 'For rare cases. Use only verified SCUM commands.',
  'цель не указана': 'target is not set',
  'Выдать предметы': 'Deliver items',
  'Укажи SteamID или имя игрока в верхнем поле.': 'Enter SteamID or player name in the field above.',
  'Добавь предмет в набор или укажи один ID предмета.': 'Add an item to the set or enter one item ID.',
  'Укажи ID транспорта.': 'Enter vehicle ID.',
  'Укажи ненулевую сумму.': 'Enter a non-zero amount.',
  'Укажи срок VIP в днях.': 'Enter VIP duration in days.',
  'Укажи навык.': 'Enter a skill.',
  'Укажи значения атрибутов.': 'Enter attribute values.',
  'Укажи команду.': 'Enter a command.',
  'Убрать': 'Remove',
  'Набор пуст. Добавь предметы для кейса или оставь один ID в поле выше.': 'The set is empty. Add case items or leave one ID in the field above.',
  'Укажи ID предмета.': 'Enter item ID.',
  'Статистика не читается в фоне. Открой вкладку и нажми обновление, когда она нужна.': 'Stats are not read in the background. Open the tab and refresh when needed.',
  'Данные персонажа не читаются в фоне. Открой вкладку и нажми обновить, когда они нужны.': 'Character data is not read in the background. Open the tab and refresh when needed.',
  'Баланс не читается в фоне. Нажми "Обновить данные", когда нужно проверить начисление.': 'Balance is not read in the background. Click "Refresh data" when you need to verify a grant.',
  'Инвентарь не мониторится автоматически. Нажми "Обновить инвентарь", когда он реально нужен.': 'Inventory is not monitored automatically. Click "Refresh inventory" when it is needed.',
  'Сначала выбери игрока.': 'Select a player first.',
  'Диагностика отключена, чтобы не нагружать сервер.': 'Diagnostics are disabled to avoid loading the server.',
  'Чат очищен на экране. На сервере логи не удалялись.': 'Chat was cleared on screen. Server logs were not deleted.',
  'Координаты вставлены в поля телепорта.': 'Coordinates inserted into teleport fields.',
  'Координаты скопированы.': 'Coordinates copied.',
  'Вставь Bot token перед сохранением.': 'Enter the bot token before saving.',
  'Задание выключено. Всё равно запустить его один раз для проверки?': 'This job is disabled. Run it once for testing anyway?',
  'Безопасное обновление выполнено: панель перечитала состояние и конфиги. Серверный процесс не перезапускался.': 'Safe refresh complete: the panel reread state and configs. The server process was not restarted.',
  'Сообщение': 'Message',
  'Очистить чат': 'Clear chat',
  'Очистить логи': 'Clear logs',
  'Очистить убийства': 'Clear kills',
  'Журналы проекта очищены. SCUM.log не изменялся.': 'Project logs were cleared. SCUM.log was not changed.',
  'Поиск по убийце, жертве, оружию': 'Search by killer, victim, or weapon',
  'Обзор денег, банка и платных действий. Начисления выполняются из карточки выбранного игрока.': 'Overview of money, bank, and paid actions. Grants are made from the selected player card.',
  'Обзор': 'Overview',
  'Цены': 'Prices',
  'Кошельки': 'Wallets',
  'Банк': 'Bank',
  'Операции': 'Operations',
  'Деньги и расходы': 'Money and expenses',
  'Баланс игрока': 'Player balance',
  'SteamID или имя': 'SteamID or name',
  'Обычные деньги': 'Normal money',
  'Изменение баланса': 'Balance change',
  'Изменить баланс': 'Change balance',
  'Начислить славу (+/-)': 'Add fame (+/-)',
  'Начислить славу': 'Add fame',
  'Настройки игровых команд, сервисов и интеграций.': 'Game command, service, and integration settings.',
  'Обновить панель': 'Refresh panel',
  'Безопасно перечитать состояние панели без перезапуска сервера': 'Safely reread panel state without restarting the server',
  'Отключить': 'Disable',
  'Модуль': 'Module',
  'Каталог': 'Catalog',
  'Поиск предмета или транспорта': 'Search item or vehicle',
  'Расширенные настройки': 'Advanced settings',
  'Ручные операции': 'Manual operations',
  'Быстрые действия для выбранного игрока. Настройки этих систем находятся во вкладке «Плагины».': 'Quick actions for the selected player. These systems are configured on the Plugins tab.',
  'SteamID или имя игрока для действий ниже': 'SteamID or player name for actions below',
  'Стартовый набор': 'Starter pack',
  'Выдача и сброс WelcomePack для тестов или ручной помощи.': 'Grant and reset WelcomePack for tests or manual help.',
  'Выдать набор': 'Give pack',
  'Сбросить таймеры': 'Reset timers',
  'Домашние точки': 'Home points',
  'Сохранённые точки игрока и быстрый возврат к ним.': 'Saved player points and quick return.',
  'Название точки': 'Point name',
  'Сохранить текущую позицию': 'Save current position',
  'Обновить список': 'Refresh list',
  'Быстрое перемещение': 'Fast travel',
  'Ручной телепорт по маршруту или координатам.': 'Manual teleport by route or coordinates.',
  'Сумма списания (если нужна)': 'Charge amount, if needed',
  'Выбери игрока и маршрут, чтобы увидеть цену.': 'Select player and route to see the price.',
  'Телепортировать': 'Teleport',
  'Аренда транспорта': 'Vehicle rental',
  'Создать арендованный транспорт рядом с игроком.': 'Create a rental vehicle near the player.',
  'Минуты аренды': 'Rental minutes',
  'Выдать транспорт': 'Spawn vehicle',
  'Очистить истёкшую аренду': 'Clean expired rentals',
  'Скан текущего квадрата': 'Current sector scan',
  'Проверка сектора вокруг выбранного игрока.': 'Check the sector around the selected player.',
  'Сканировать игрока': 'Scan player',
  'Wargm выдача': 'Wargm delivery',
  'Цель берется из поля SteamID или имени игрока сверху.': 'The target is taken from the SteamID or player name field above.',
  'Что выдать': 'What to deliver',
  'Предметы / кейс': 'Items / case',
  'Cargo drop на игрока': 'Cargo drop on player',
  'Очки славы': 'Fame points',
  'Предметы или кейс': 'Items or case',
  'Можно добавить несколько строк: всё уйдет одной заявкой.': 'You can add several rows: everything is sent as one request.',
  'ID предмета': 'Item ID',
  'Например Weapon_MK18': 'For example Weapon_MK18',
  'Очистить набор': 'Clear set',
  'ID транспорта': 'Vehicle ID',
  'Например BPC_WolfsWagen': 'For example BPC_WolfsWagen',
  'Сумма / дней VIP': 'Amount / VIP days',
  'Например 1000 или 30': 'For example 1000 or 30',
  'Уровень': 'Level',
  'Опыт': 'Experience',
  'Все навыки сразу': 'All skills at once',
  'Выдаст полный список навыков SCUM по очереди. Обычно ставь уровень 4.': 'Applies the full SCUM skill list sequentially. Usually use level 4.',
  'Сила': 'Strength',
  'Тело': 'Constitution',
  'Ловкость': 'Dexterity',
  'Интеллект': 'Intelligence',
  '#Announce Покупка выдана {name}': '#Announce Purchase delivered to {name}',
  'Синхронизировать покупки': 'Sync purchases',
  'Подтвердить выданные': 'Confirm delivered',
  'Выдать выбранное': 'Deliver selected',
  'Можно отправлять события через webhook или через Discord-бота в выбранные каналы. Токен хранится отдельно в секретном файле.': 'Events can be sent through a webhook or Discord bot to selected channels. The token is stored separately in a secret file.',
  'Куда отправить тест': 'Where to send test',
  'Система': 'System',
  'Входы/выходы': 'Joins/leaves',
  'Бои': 'Combat',
  'Вставь токен бота, если выбран режим Bot Channel': 'Enter bot token if Bot Channel mode is selected',
  'Тестовое сообщение Discord': 'Discord test message',
  'Статус': 'Status',
  'Сохранить токен': 'Save token',
  'Отправить тест': 'Send test',
  'Результат': 'Result',
  'Выдача предметов': 'Item delivery',
  'Количество': 'Quantity',
  'Требуемое право': 'Required permission',
  'Пауза между получениями, ч': 'Cooldown, h',
  'Сообщение при успехе': 'Success message',
  'Выдавать по одному игроку за раз': 'Deliver to one player at a time',
  'Пауза между предметами, мс': 'Delay between items, ms',
  'Атрибуты по умолчанию': 'Default attributes',
  'Телосложение': 'Constitution',
  'Другое': 'Other',
  'объявление сервера': 'server announcement',
  'игровая очередь': 'game queue',
  'командный канал': 'command channel',
  'Выполняется...': 'Running...',
  'Готово.': 'Done.',
  'Не выполнено.': 'Failed.',
  'Команда отправлена.': 'Command sent.',
  'Операция завершена.': 'Operation finished.',
  'Записей нет.': 'No records.',
  'не AActor': 'not AActor'
};

const PANEL_TEXT_PATTERNS_EN = [
  [/^Платформа\s*\/\s*(.+)$/i, m => `Platform / ${translatePanelText(m[1])}`],
  [/^мост:\s*(.+)$/i, m => `bridge: ${translatePanelText(m[1])}`],
  [/^игроки:\s*(\d+)$/i, m => `players: ${m[1]}`],
  [/^SERVER:[ \t]*(.+)$/i, m => `SERVER: ${m[1]}`],
  [/^STATUS:[ \t]*(.+)$/i, m => `STATUS: ${translatePanelText(m[1])}`],
  [/^SERVER:[ \t]*$/i, () => 'SERVER:'],
  [/^STATUS:[ \t]*$/i, () => 'STATUS:'],
  [/^Цена до "(.+)":\s*(.+)$/i, m => `Price to "${m[1]}": ${m[2]}`],
  [/^Цена до "(.+)":\s*(.+)\.\s*Расстояние:\s*(.+)$/i, m => `Price to "${m[1]}": ${m[2]}. Distance: ${m[3]}`],
  [/^К выдаче:\s*(\d+)\s*строк,\s*(\d+)\s*шт\.\s*Цель:\s*(.+)\.$/i, m => `To deliver: ${m[1]} rows, ${m[2]} pcs. Target: ${translatePanelText(m[3])}.`],
  [/^Выбери предмет или собери набор\.\s*Цель:\s*(.+)\.$/i, m => `Select an item or build a set. Target: ${translatePanelText(m[1])}.`],
  [/^Транспорт:\s*(.+)\.\s*Цель:\s*(.+)\.$/i, m => `Vehicle: ${translatePanelText(m[1])}. Target: ${translatePanelText(m[2])}.`],
  [/^Cargo drop будет вызван рядом с игроком\.\s*Цель:\s*(.+)\.$/i, m => `Cargo drop will be called near the player. Target: ${translatePanelText(m[1])}.`],
  [/^VIP на\s*(\d+)\s*дней\.\s*Цель:\s*(.+)\.$/i, m => `VIP for ${m[1]} days. Target: ${translatePanelText(m[2])}.`],
  [/^Баланс:\s*(.+)\.\s*Цель:\s*(.+)\.$/i, m => `Balance: ${m[1]}. Target: ${translatePanelText(m[2])}.`],
  [/^Золото:\s*(.+)\.\s*Цель:\s*(.+)\.$/i, m => `Gold: ${m[1]}. Target: ${translatePanelText(m[2])}.`],
  [/^Очки славы:\s*(.+)\.\s*Цель:\s*(.+)\.$/i, m => `Fame points: ${m[1]}. Target: ${translatePanelText(m[2])}.`],
  [/^Навык:\s*(.+),\s*уровень\s*(.+)\.\s*Цель:\s*(.+)\.$/i, m => `Skill: ${translatePanelText(m[1])}, level ${m[2]}. Target: ${translatePanelText(m[3])}.`],
  [/^Все навыки:\s*уровень\s*(.+)\.\s*Цель:\s*(.+)\.$/i, m => `All skills: level ${m[1]}. Target: ${translatePanelText(m[2])}.`],
  [/^Атрибуты:\s*(.+)\.\s*Цель:\s*(.+)\.$/i, m => `Attributes: ${m[1]}. Target: ${translatePanelText(m[2])}.`],
  [/^Команда:\s*(.+)\.\s*Цель:\s*(.+)\.$/i, m => `Command: ${translatePanelText(m[1])}. Target: ${translatePanelText(m[2])}.`],
  [/^Выдать:\s*(.+)$/i, m => `Deliver: ${translatePanelText(m[1])}`],
  [/^Поставить\s*(\d+)\s*навыка\(ов\)\s*в безопасную очередь уровнем\s*(\d+)\?$/i, m => `Put ${m[1]} skill(s) into the safe queue at level ${m[2]}?`],
  [/^Ставлю\s*(\d+)\s*навыка\(ов\)\s*в безопасную очередь\.\s*Сервер выдаст их по одному\.$/i, m => `Putting ${m[1]} skill(s) into the safe queue. The server will apply them one by one.`],
  [/^Исключить\s*(.+)\s*из отряда\?$/i, m => `Remove ${m[1]} from the squad?`],
  [/^SteamID скопирован:\s*(.+)$/i, m => `SteamID copied: ${m[1]}`],
  [/^Сбросить стартовый набор для\s*(.+)\?\s*Игрок сможет получить его заново\.$/i, m => `Reset starter pack for ${m[1]}? The player will be able to claim it again.`],
  [/^Проверяю стартпак$/i, () => 'Checking starter pack'],
  [/^Стартпак получен$/i, () => 'Starter pack received'],
  [/^Проверка\.\.\.$/i, () => 'Checking...'],
  [/^Стартпак не получен$/i, () => 'Starter pack not received'],
  [/^профиль\s*(.+)$/i, m => `profile ${m[1]}`],
  [/^не выбран$/i, () => 'not selected'],
  [/^не указана$/i, () => 'not set'],
  [/^не выбран$/i, () => 'not selected'],
  [/^В очереди:\s*(\d+)(?:\s*из\s*(\d+))?\.$/i, m => m[2] ? `Queued: ${m[1]} of ${m[2]}.` : `Queued: ${m[1]}.`],
  [/^Отправлено:\s*(\d+)\.$/i, m => `Sent: ${m[1]}.`],
  [/^Пакетов:\s*(\d+)\.$/i, m => `Packets: ${m[1]}.`],
  [/^Не получилось:\s*(.+)$/i, m => `Failed: ${m[1]}`],
  [/^Получено записей:\s*(\d+)\.$/i, m => `Records received: ${m[1]}.`],
  [/^Команда отправлена через\s*(.+)\.$/i, m => `Command sent through ${m[1]}.`],
  [/^STATUS:[ \t]*NO CONNECTION$/i, () => 'STATUS: NO CONNECTION'],
  [/^STATUS:[ \t]*ONLINE[ \t]*\((\d+)[ \t]*players\)$/i, m => `STATUS: ONLINE (${m[1]} players)`]
];

const PANEL_TRANSLATE_TEXT_SOURCES = new WeakMap();
const PANEL_TRANSLATABLE_ATTRS = ['placeholder', 'title', 'aria-label'];
const PANEL_TRANSLATE_SKIP = 'script,style,textarea,pre,#moduleConfig,#quickResult,#traceLog,#serverLog,#runtimeLog,#actionLog,.result';
let panelTranslationQueued = false;
let panelTranslationForceQueued = false;
let panelTranslationObserver = null;

function translatePanelText(source) {
  if (window.SCUMNEDI18n) return window.SCUMNEDI18n.translate(source);
  const raw = String(source == null ? '' : source);
  if (state.language !== 'en') return raw;
  const leading = raw.match(/^\s*/)[0] || '';
  const trailing = raw.match(/\s*$/)[0] || '';
  const core = raw.trim();
  if (!core) return raw;
  const compact = core.replace(/\s+/g, ' ');
  const exact = PANEL_TEXT_EN[core] || PANEL_TEXT_EN[compact];
  if (exact) return leading + exact + trailing;
  for (const [pattern, replacer] of PANEL_TEXT_PATTERNS_EN) {
    const match = core.match(pattern);
    if (match) return leading + replacer(match) + trailing;
  }
  return raw;
}

function translatePanelAttr(el, attr) {
  if (!el || !el.getAttribute) return;
  const dataKey = `i18nSource${attr.replace(/[^a-z0-9]/gi, '_')}`;
  let source = el.dataset ? el.dataset[dataKey] : null;
  if (source == null) {
    source = el.getAttribute(attr) || '';
    if (el.dataset) el.dataset[dataKey] = source;
  }
  const next = state.language === 'en' ? translatePanelText(source) : source;
  if ((el.getAttribute(attr) || '') !== next) el.setAttribute(attr, next);
}

function translatePanelNodeText(node) {
  if (!node || node.nodeType !== Node.TEXT_NODE) return;
  const parent = node.parentElement;
  if (!parent || parent.closest(PANEL_TRANSLATE_SKIP)) return;
  const current = node.nodeValue || '';
  if (!current.trim()) return;
  if (!PANEL_TRANSLATE_TEXT_SOURCES.has(node)) {
    PANEL_TRANSLATE_TEXT_SOURCES.set(node, current);
  }
  let source = PANEL_TRANSLATE_TEXT_SOURCES.get(node) || '';
  const previousTranslated = translatePanelText(source);
  if (state.language === 'en' && current !== source && current !== previousTranslated) {
    source = current;
    PANEL_TRANSLATE_TEXT_SOURCES.set(node, source);
  }
  if (state.language !== 'en' && current !== source) {
    source = current;
    PANEL_TRANSLATE_TEXT_SOURCES.set(node, source);
  }
  const next = state.language === 'en' ? translatePanelText(source) : source;
  if (node.nodeValue !== next) node.nodeValue = next;
}

function applyPanelTranslations(root = document.body) {
  if (window.SCUMNEDI18n) { window.SCUMNEDI18n.apply(root); return; }
  if (!root || !document.body) return;
  const base = root.nodeType === Node.ELEMENT_NODE ? root : document.body;
  if (base.closest && base.closest(PANEL_TRANSLATE_SKIP)) return;
  const walker = document.createTreeWalker(base, NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      const parent = node.parentElement;
      if (!parent || parent.closest(PANEL_TRANSLATE_SKIP)) return NodeFilter.FILTER_REJECT;
      return (node.nodeValue || '').trim() ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT;
    }
  });
  let node = walker.nextNode();
  while (node) {
    translatePanelNodeText(node);
    node = walker.nextNode();
  }
  const attrSelector = PANEL_TRANSLATABLE_ATTRS.map(attr => `[${attr}]`).join(',');
  base.querySelectorAll(attrSelector).forEach(el => PANEL_TRANSLATABLE_ATTRS.forEach(attr => {
    if (el.hasAttribute(attr)) translatePanelAttr(el, attr);
  }));
  // panel-refresh reacts to every lang write by updating labels in the observed body.
  const language = state.language === 'en' ? 'en' : 'ru';
  if (document.documentElement.lang !== language) document.documentElement.lang = language;
}

function queuePanelTranslations(root = document.body, force = false) {
  if (window.SCUMNEDI18n) return; // Shared portal observer owns translated DOM.
  // Russian is the native panel language. Watching every DOM change there used
  // to trigger a whole-document translation scan after each render, even though
  // there was nothing to translate. A forced scan is kept for switching back
  // from English so original labels are restored correctly.
  if (state.language !== 'en' && !force) return;
  if (force) panelTranslationForceQueued = true;
  if (panelTranslationQueued) return;
  panelTranslationQueued = true;
  window.requestAnimationFrame(() => {
    panelTranslationQueued = false;
    const shouldApply = state.language === 'en' || panelTranslationForceQueued;
    panelTranslationForceQueued = false;
    if (!shouldApply) return;
    applyPanelTranslations(document.body || root);
    // The full synchronous pass already covered these edits, including its own translations.
    panelTranslationObserver?.takeRecords();
  });
}

function stopPanelTranslationObserver() {
  if (!panelTranslationObserver) return;
  panelTranslationObserver.disconnect();
  panelTranslationObserver = null;
}

function startPanelTranslationObserver() {
  if (window.SCUMNEDI18n) return;
  if (state.language !== 'en' || panelTranslationObserver || !window.MutationObserver || !document.body) return;
  panelTranslationObserver = new MutationObserver(mutations => {
    for (const mutation of mutations) {
      if (mutation.type === 'attributes' && mutation.target.getAttribute(mutation.attributeName) === mutation.oldValue) continue;
      if (mutation.type === 'childList' || mutation.type === 'characterData' || mutation.type === 'attributes') {
        queuePanelTranslations(mutation.target && mutation.target.nodeType === Node.ELEMENT_NODE ? mutation.target : document.body);
        return;
      }
    }
  });
  panelTranslationObserver.observe(document.body, {
    subtree: true,
    childList: true,
    characterData: true,
    attributes: true,
    attributeOldValue: true,
    attributeFilter: PANEL_TRANSLATABLE_ATTRS
  });
}

function t(key, fallback) {
  if (window.SCUMNEDI18n) {
    let value = panelI18n.ru;
    for (const part of String(key || '').split('.')) value = value && value[part];
    return value == null ? (fallback || key) : value;
  }
  const lang = panelI18n[state.language] ? state.language : 'ru';
  const parts = String(key || '').split('.');
  let value = panelI18n[lang];
  for (const part of parts) value = value && value[part];
  if (value == null && lang !== 'ru') {
    value = panelI18n.ru;
    for (const part of parts) value = value && value[part];
  }
  return value == null ? (fallback || key) : value;
}

function translatePanelResultBlocks() {
  if (window.SCUMNEDI18n) {
    document.querySelectorAll('.result').forEach(el => {
      const current = el.textContent || '';
      if (!current.trim() || /^[{\[]/.test(current.trim())) return;
      let source = el.dataset.i18nResultSource;
      if (!source || (current !== el.dataset.i18nRenderedResult && current !== source)) source = current;
      el.dataset.i18nResultSource = source;
      const rendered = source.split('\n').map(translatePanelText).join('\n');
      el.dataset.i18nRenderedResult = rendered;
      if (current !== rendered) el.textContent = rendered;
    });
    return;
  }
  document.querySelectorAll('.result').forEach(el => {
    const current = el.textContent || '';
    if (!current.trim()) return;
    const trimmed = current.trim();
    if (/^[{\[]/.test(trimmed)) return;
    let source = el.dataset ? el.dataset.i18nResultSource : '';
    if (!source || (state.language === 'ru' && current !== source)) {
      source = current;
      if (el.dataset) el.dataset.i18nResultSource = source;
    }
    if (state.language === 'en' && source && current !== translatePanelText(source)) {
      el.textContent = source.split('\n').map(line => translatePanelText(line)).join('\n');
    } else if (state.language === 'ru' && source && current !== source) {
      el.textContent = source;
    }
  });
}

function setPanelLanguage(language) {
  if (window.SCUMNEDI18n) { void window.SCUMNEDI18n.setLanguage(language); return; }
  state.language = panelI18n[language] ? language : 'ru';
  try { localStorage.setItem('nedjin.language.v1', state.language); } catch (_) {}
  if (document.documentElement.lang !== state.language) document.documentElement.lang = state.language;
  if (els.panelLanguage) els.panelLanguage.value = state.language;
  const title = t(`pages.${state.page}`, state.page);
  if (els.pageTitle) els.pageTitle.textContent = title;
  if (els.crumb) els.crumb.textContent = `${t('platform', 'Платформа')} / ${title}`;
  translatePanelResultBlocks();
  if (state.language === 'en') startPanelTranslationObserver();
  else stopPanelTranslationObserver();
  queuePanelTranslations(document.body, true);
  window.MidwayWorkspace?.languageChanged();
}

function parseMaybeJson(value) {
  if (typeof value !== 'string') return value;
  const text = value.trim();
  if (!text) return value;
  if (!/^[{\[]/.test(text) && !/^"\s*[{\[]/.test(text)) return value;
  try {
    const parsed = JSON.parse(text);
    return typeof parsed === 'string' ? parseMaybeJson(parsed) : parsed;
  } catch (_) {
    return value;
  }
}

function findJsonObjectEnd(text, start) {
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = start; i < text.length; i += 1) {
    const ch = text[i];
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }
    if (ch === '"') {
      inString = true;
    } else if (ch === '{') {
      depth += 1;
    } else if (ch === '}') {
      depth -= 1;
      if (depth === 0) return i;
      if (depth < 0) return -1;
    }
  }
  return -1;
}

function salvageJsonObjects(text) {
  const source = String(text || '');
  const dataStart = source.indexOf('"data":[');
  let cursor = dataStart >= 0 ? dataStart + 8 : 0;
  const out = [];
  while (cursor < source.length) {
    const start = source.indexOf('{', cursor);
    if (start < 0) break;
    const end = findJsonObjectEnd(source, start);
    if (end < 0) break;
    const chunk = source.slice(start, end + 1);
    try {
      const parsed = JSON.parse(chunk);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) out.push(parsed);
      cursor = end + 1;
    } catch (_) {
      cursor = start + 1;
    }
  }
  return out;
}

function unwrapApiEnvelope(data) {
  const parsed = parseMaybeJson(data);
  if (parsed && typeof parsed === 'object') {
    if (Object.prototype.hasOwnProperty.call(parsed, 'data')) return parseMaybeJson(parsed.data);
    if (Object.prototype.hasOwnProperty.call(parsed, 'payload')) return parseMaybeJson(parsed.payload);
  }
  return parsed;
}

function preserveApiReceipt(envelope, payload) {
  if (!envelope || typeof envelope !== 'object' || Array.isArray(envelope)) return payload;
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return payload;
  if (envelope === payload) return payload;
  const enriched = Object.assign({}, payload);
  const receiptKeys = [
    'ok', 'success', 'message', 'error', 'result', 'statusText', 'status',
    'outcome', 'gameplayOutcome', 'operationId', 'bridgeReceipt', 'source',
    'transport', 'capability', 'playerRequirement', 'command', 'adminCommand', 'commandText', 'verified',
    'gameplayVerified', 'queued', 'failed', 'id'
  ];
  for (const key of receiptKeys) {
    if (enriched[key] === undefined && envelope[key] !== undefined) enriched[key] = envelope[key];
  }
  return enriched;
}

function apiError(data, fallback) {
  const message = data && typeof data === 'object' && data.error
    ? String(data.error)
    : String(fallback || 'Запрос не выполнен.');
  const error = new Error(message);
  const commandResult = unwrapApiEnvelope(data);
  if (commandResult && typeof commandResult === 'object' && !Array.isArray(commandResult)) {
    error.commandResult = Object.assign({}, commandResult, { ok: false });
  }
  return error;
}

// A player card is only a snapshot.  A mutating route must be tied to a
// currently advertised runtime key, otherwise the server may resolve an old
// Steam/name identity after a reconnect.  Reads remain available so an
// operator can refresh the player list and recover safely.
const RUNTIME_KEY_MAX_AGE_MS = 90 * 1000;
const CHAT_PLAYERS_REFRESH_MAX_AGE_MS = 60 * 1000;
const PLAYERS_REFRESH_RETRY_INTERVAL_MS = 10 * 1000;
const PLAYER_RUNTIME_MUTATION_PATHS = new Set([
  '/api/player/grant-item',
  '/api/player/equip-item',
  '/api/player/item-batch',
  '/api/player/teleport',
  '/api/player/change-money',
  '/api/player/change-fame',
  '/api/player/set-attributes',
  '/api/player/set-skill',
  '/api/player/apply-character-pack',
  '/api/player/spawn-vehicle',
  '/api/player/kick',
  '/api/player/ban',
  '/api/player/destroy-inventory-entities',
  '/api/welcome-pack/claim',
  '/api/welcome-pack/reset-timer',
  '/api/home/set',
  '/api/home/teleport',
  '/api/fast-travel/go',
  '/api/vehicle-rental/rent',
  '/api/vehicle/destroy',
  '/api/sector-scan',
  '/api/squads/kick',
  '/api/wargm/manual-deliver'
]);

function requestBodyObject(opts = {}) {
  const body = opts && opts.body;
  if (!body || (typeof FormData !== 'undefined' && body instanceof FormData)) return {};
  const parsed = typeof body === 'string' ? parseMaybeJson(body) : body;
  return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
}

function runtimeTargetFromRequest(body) {
  const payload = body && body.args && typeof body.args === 'object' && !Array.isArray(body.args)
    ? body.args
    : (body || {});
  return {
    steamId: cleanPlayerString(payload.targetSteamId || payload.steamId || payload.playerSteamId || ''),
    name: cleanPlayerString(payload.targetName || payload.name || payload.playerName || ''),
    runtimeKey: cleanPlayerString(payload.targetRuntimeKey || payload.runtimeKey || payload.playerRuntimeKey || '')
  };
}

function requestPath(path) {
  return String(path || '').split('?')[0];
}

function isRuntimeBoundMutation(path, opts, body) {
  const method = String(opts && opts.method || 'GET').toUpperCase();
  if (!['POST', 'PUT', 'PATCH', 'DELETE'].includes(method)) return false;
  const route = requestPath(path);
  if (PLAYER_RUNTIME_MUTATION_PATHS.has(route)) return true;
  const target = runtimeTargetFromRequest(body);
  if (route === '/api/chat') return Boolean(target.steamId || target.name || target.runtimeKey);
  if (route === '/api/plugin-command') {
    const command = String(body && body.command || '').toLowerCase();
    if (command === 'panel_kick') return false; // SCUM resolves the exact account on its game thread.
    return command === 'add_inventory_item' || Boolean(target.steamId || target.name || target.runtimeKey);
  }
  return false;
}

function runtimeTargetStatus(target) {
  const requested = target || {};
  const runtimeKey = cleanPlayerString(requested.runtimeKey);
  if (!runtimeKey) {
    return { ok: false, code: 'missing-runtime-key', message: 'Нет текущего Runtime key. Обнови список игроков и снова выбери игрока.' };
  }
  if (!state.playersLastRefreshedAt) {
    return { ok: false, code: 'players-not-refreshed', message: 'Runtime key ещё не подтверждён свежим списком игроков. Обнови список игроков.' };
  }
  if (Date.now() - state.playersLastRefreshedAt > RUNTIME_KEY_MAX_AGE_MS) {
    return { ok: false, code: 'players-stale', message: 'Список игроков устарел, поэтому команды отключены. Обнови список игроков.' };
  }
  const live = (state.players || []).find(player => playerRuntimeKey(player) === runtimeKey) || null;
  if (!live) {
    return { ok: false, code: 'runtime-key-stale', message: 'Runtime key больше не найден в текущем списке игроков. Обнови список игроков и выбери игрока заново.' };
  }
  const expectedSteam = cleanPlayerString(requested.steamId);
  const liveSteam = cleanPlayerString(pick(live, ['steamId', 'SteamId', 'steam'], ''));
  if (expectedSteam && liveSteam && expectedSteam !== liveSteam) {
    return { ok: false, code: 'runtime-key-mismatch', message: 'Runtime key не совпадает с выбранным SteamID. Обнови список игроков и выбери игрока заново.' };
  }
  const expectedName = cleanPlayerString(requested.name).toLowerCase();
  const liveName = cleanPlayerString(pick(live, ['name', 'Name', 'playerName'], '')).toLowerCase();
  if (!expectedSteam && expectedName && liveName && !isPlaceholderPlayerName(liveName) && expectedName !== liveName) {
    return { ok: false, code: 'runtime-key-mismatch', message: 'Runtime key не совпадает с выбранным игроком. Обнови список игроков и выбери игрока заново.' };
  }
  return { ok: true, code: 'ready', message: 'Runtime key подтверждён текущим списком игроков.', target: live };
}

function assertRuntimeMutationAllowed(path, opts) {
  const body = requestBodyObject(opts);
  if (!isRuntimeBoundMutation(path, opts, body)) return;
  const status = runtimeTargetStatus(runtimeTargetFromRequest(body));
  if (!status.ok) throw new Error(`Команда не отправлена: ${status.message}`);
}

function arrayFromPayload(data, keys = []) {
  const parsed = unwrapApiEnvelope(data);
  if (Array.isArray(parsed)) return parsed;
  if (!parsed || typeof parsed !== 'object') return [];
  const candidates = keys.concat(['rows', 'items', 'events', 'recent', 'entries', 'data', 'payload']);
  for (const key of candidates) {
    const value = parseMaybeJson(parsed[key]);
    if (Array.isArray(value)) return value;
    if (value && typeof value === 'object') {
      const nested = arrayFromPayload(value, keys);
      if (nested.length) return nested;
    }
  }
  return [];
}

const scumChatTextEncoder = typeof TextEncoder !== 'undefined' ? new TextEncoder() : null;

function scumChatSafeMessage(value, maxBytes = 220) {
  const normalized = String(value || '')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!scumChatTextEncoder) return normalized.slice(0, maxBytes).trim();
  let output = '';
  let usedBytes = 0;
  for (const ch of normalized) {
    if (ch === '\uFFFD') continue;
    const bytes = scumChatTextEncoder.encode(ch).length;
    if (usedBytes + bytes > maxBytes) break;
    output += ch;
    usedBytes += bytes;
  }
  return output.trim();
}

function api(path, opts = {}) {
  if (!state.apiKey && path !== '/api/health') {
    return Promise.reject(new Error('Ключ доступа не задан.'));
  }
  try {
    assertRuntimeMutationAllowed(path, opts);
  } catch (error) {
    return Promise.reject(error);
  }
  const headers = Object.assign({ 'X-API-KEY': state.apiKey }, opts.headers || {});
  // request correlation for server/proxy logs, without changing
  // the existing API-key gate or command semantics.  The native bridge keeps
  // its own operationId in the command receipt.
  if (!headers['X-Request-ID'] && !headers['x-request-id']) {
    headers['X-Request-ID'] = newIdempotencyKey('panel-request');
  }
  if (opts.body && !(opts.body instanceof FormData)) headers['Content-Type'] = 'application/json';
  const base = normalizeApiBase(state.apiBase);
  const url = base && /^https?:\/\//i.test(base) ? `${base}${path}` : path;
  const method = String(opts.method || 'GET').toUpperCase();
  const requestedTimeout = Number(opts.timeoutMs) > 0 ? Number(opts.timeoutMs) : (method === 'GET' ? 45000 : 120000);
  const timeoutMs = location.protocol === 'http:' && sessionStorage.getItem('hostLinkSession') ? Math.max(80000, requestedTimeout) : requestedTimeout;
  const controller = !opts.signal && typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = controller ? window.setTimeout(() => controller.abort(), timeoutMs) : null;
  const requestOptions = Object.assign({}, opts, {
    headers,
    cache: 'no-store',
    signal: opts.signal || (controller && controller.signal) || undefined
  });
  delete requestOptions.timeoutMs;
  if (location.protocol === 'https:') {
    if (base || typeof path !== 'string' || !path.startsWith('/api/')) {
      if (timer) window.clearTimeout(timer);
      return Promise.reject(new Error('Запрос вне панели отклонён.'));
    }
    Object.assign(requestOptions, {mode:'same-origin', redirect:'error', credentials:'omit', referrerPolicy:'no-referrer'});
  }
  return fetch(url, requestOptions)
    .then(async res => {
      const text = await res.text();
      const data = text ? parseMaybeJson(text) : {};
      if (typeof data === 'string' && path.includes('/api/kills')) {
        const salvaged = salvageJsonObjects(text);
        if (salvaged.length) return salvaged;
      }
      if (!res.ok || data.ok === false) {
        const error = apiError(data, `${res.status} ${res.statusText}`);
        error.httpStatus = res.status;
        throw error;
      }
      // Config GET returns data, not an action receipt. Adding ok/message fields
      // to a direct managed config would alter its fingerprint and saved JSON.
      if (method === 'GET' && path.split('?')[0] === '/api/plugin-config') return unwrapApiEnvelope(data);
      return preserveApiReceipt(data, unwrapApiEnvelope(data));
    })
    .catch(error => {
      if (error && error.name === 'AbortError') {
        if (path.split('?')[0] === '/api/scheduled-events/run') throw error;
        if (method === 'POST' && (PLAYER_RUNTIME_MUTATION_PATHS.has(path) || path === '/api/plugin-command')) {
          throw new Error('Время ожидания истекло. Результат неизвестен. Проверь действие перед повтором.', { cause: error });
        }
        throw new Error(`Панель не ответила за ${Math.round(timeoutMs / 1000)} сек. Проверь состояние моста и повтори.`);
      }
      throw error;
    })
    .finally(() => {
      if (timer) window.clearTimeout(timer);
    });
}

function newIdempotencyKey(prefix = 'panel') {
  const secure = window.crypto && typeof window.crypto.getRandomValues === 'function';
  const bytes = new Uint32Array(2);
  if (secure) window.crypto.getRandomValues(bytes);
  else {
    bytes[0] = Math.floor(Math.random() * 0xFFFFFFFF);
    bytes[1] = Math.floor(Math.random() * 0xFFFFFFFF);
  }
  return `${prefix}-${Date.now().toString(36)}-${bytes[0].toString(36)}${bytes[1].toString(36)}`;
}

function detectDiagnosticsProblem(status, bridgeOnline, gameThreadOverride) {
  if (!status || typeof status !== 'object') return null;
  const diagnostics = status.diagnostics || {};
  const detected = diagnostics.problem || diagnostics.crash || null;
  if (detected && typeof detected === 'object' && (detected.hasProblem || detected.active || detected.severity === 'fatal')) {
    return detected;
  }
  const bridge = status.bridge || {};
  const gameThread = gameThreadOverride || status.gameThread || status.serverRuntime || {};
  const database = status.database || {};
  const logs = status.logs || {};
  if (gameThread.serverLikelyStalled === true || gameThread.healthy === false) {
    return gameThread.reason || 'SCUM GameThread не подтверждён: сервер может быть зависшим.';
  }
  const candidates = [
    bridge.message,
    database.message,
    logs.message,
    status.error,
    status.message
  ].map(value => String(value || '')).filter(Boolean);
  const text = candidates.join(' | ');
  if (!bridgeOnline) return text || 'Bridge is offline or heartbeat is stale.';
  if (database.online === false) return text || 'SCUM database is not readable.';
  if (logs.online === false) return text || 'SCUM server log is not readable.';
  if (/(fatal|exception|crash|lua|ue4ss|failed|error|unreadable|stale|timeout)/i.test(text)) return text;
  return null;
}

function diagnosticProblemTitle(problem) {
  if (problem && typeof problem === 'object') {
    return problem.title || problem.Title || translatePanelText('Обнаружена ошибка ScumNeD');
  }
  return translatePanelText('Обнаружена ошибка ScumNeD');
}

function diagnosticProblemText(problem) {
  if (problem && typeof problem === 'object') {
    const message = problem.message || problem.Message || '';
    const source = problem.source || problem.Source || '';
    const at = problem.detectedAtUtc || problem.DetectedAtUtc || '';
    const parts = [message, source ? `Источник: ${source}.` : '', at ? `UTC: ${at}.` : ''].filter(Boolean);
    return parts.join(' ');
  }
  return String(problem || '').trim();
}

function updateDiagnosticSupport(status, problem) {
  state.lastStatus = status || null;
  state.lastDiagnosticsProblem = problem || null;
  if (!els.diagnosticSupport) return;
  const visible = !!problem;
  els.diagnosticSupport.classList.toggle('hidden', !visible);
  if (!visible) return;
  if (els.diagnosticSupportTitle) {
    els.diagnosticSupportTitle.textContent = diagnosticProblemTitle(problem);
  }
  if (els.diagnosticSupportMessage) {
    const note = diagnosticProblemText(problem);
    const actionText = translatePanelText('Скачайте диагностический пакет, откройте тикет в Discord и прикрепите файл вручную.');
    els.diagnosticSupportMessage.textContent = note
      ? `${note} ${actionText}`
      : actionText;
  }
}

function diagnosticsSupportMessage() {
  const problem = diagnosticProblemText(state.lastDiagnosticsProblem) || 'SCUM NeDjin diagnostics package';
  return [
    'SCUM NeDjin diagnostic report',
    `Problem: ${problem}`,
    `Panel: ${state.apiBase || window.location.origin}`,
    'Report an issue: https://github.com/noginegun-web/ScumNeDjin-Release/issues',
    'Attach the downloaded diagnostics file.'
  ].join('\n');
}

function diagnosticsArchiveUrl() {
  const base = normalizeApiBase(state.apiBase);
  return base && /^https?:\/\//i.test(base) ? `${base}/api/diagnostics/archive` : '/api/diagnostics/archive';
}

function responseFileName(response, fallback) {
  const disposition = response && response.headers ? response.headers.get('content-disposition') || '' : '';
  const utf = disposition.match(/filename\*=UTF-8''([^;]+)/i);
  if (utf) return decodeURIComponent(utf[1].replace(/"/g, ''));
  const plain = disposition.match(/filename="?([^";]+)"?/i);
  return plain ? plain[1] : fallback;
}

async function downloadDiagnosticsPackage() {
  if (!state.apiKey) throw new Error('Ключ доступа не задан.');
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const headers = { 'X-API-KEY': state.apiKey };
  const response = window.SCUMNED_PORTAL ? null : await fetch(diagnosticsArchiveUrl(), { headers, cache:'no-store', mode:'same-origin', redirect:'error', credentials:'omit', referrerPolicy:'no-referrer' });
  let textFallback = window.SCUMNED_PORTAL || [404, 405, 501].includes(response.status);
  if (response && !response.ok && !textFallback) {
    const text = await response.text().catch(() => '');
    throw new Error(text || `${response.status} ${response.statusText}`);
  }
  if (!textFallback) {
    const blob = await response.blob();
    const signature = new Uint8Array(await blob.slice(0, 4).arrayBuffer());
    const isZip = signature[0] === 80 && signature[1] === 75 &&
      ((signature[2] === 3 && signature[3] === 4) || (signature[2] === 5 && signature[3] === 6));
    if (isZip) {
      downloadBlob(blob, responseFileName(response, `scum-nedjin-diagnostics-${stamp}.zip`));
    } else {
      // Native hosts report an unsupported route as a JSON envelope with HTTP 200.
      // Never save that envelope (or a proxy HTML page) as a successful ZIP.
      if (blob.size <= 65536) {
        try {
          const body = JSON.parse(await blob.text());
          textFallback = body.ok === false && typeof body.error === 'string' &&
            /^Unknown API route(?::|\.)/.test(body.error);
        } catch (_) { /* Unexpected content is rejected below. */ }
      }
      if (!textFallback) throw new Error('Сервер вернул некорректный диагностический архив. Файл не скачан.');
    }
  }
  if (textFallback) {
    const text = await api('/api/diagnostics/package');
    if (typeof text !== 'string' || !text.startsWith('SCUM NeDjin diagnostics package\n')) {
      throw new Error('Сервер не вернул диагностический отчёт. Файл не скачан.');
    }
    downloadBlob(new Blob([text], { type: 'text/plain;charset=utf-8' }), `scum-nedjin-diagnostics-${stamp}.txt`);
  }
  if (navigator.clipboard && navigator.clipboard.writeText) {
    await navigator.clipboard.writeText(diagnosticsSupportMessage()).catch(() => {});
  }
  toast(`${textFallback ? 'Диагностический отчёт' : 'Диагностический архив'} скачан. Краткий текст для Discord скопирован, если браузер разрешил доступ к буферу.`);
}

function downloadBlob(blob, fileName) {
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName || `scum-nedjin-diagnostics-${stamp}.zip`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

function resultTextValue(value) {
  if (value == null) return '';
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') return String(value);
  return '';
}

function firstResultText(obj, keys) {
  if (!obj || typeof obj !== 'object') return '';
  for (const key of keys) {
    const value = resultTextValue(obj[key]);
    if (value) return value;
  }
  return '';
}

function humanTransportName(value) {
  const text = String(value || '').toLowerCase();
  if (!text) return '';
  if (text.includes('announce')) return 'объявление сервера';
  if (text.includes('world-context')) return 'мировой контекст';
  if (text.includes('player-rpc')) return 'RPC игрока';
  if (text.includes('file-async')) return 'фоновая очередь';
  if (text.includes('server-rcon')) return 'RCON сервера';
  if (text.includes('queue') || text.includes('admin') || text.includes('exec')) return 'игровая очередь';
  if (text.includes('ue4ss') || text.includes('bridge')) return 'runtime-мост';
  if (text.includes('rcon') || text.includes('nedjin')) return 'командный канал';
  return '';
}

function summarizeQueuedResult(queued) {
  if (!queued || typeof queued !== 'object') return [];
  const lines = [];
  const requested = Number(queued.requested ?? queued.total ?? 0);
  const queuedCount = Number(queued.queued ?? queued.count ?? 0);
  const chunks = Number(queued.chunks ?? 0);
  if (Number.isFinite(queuedCount) && queuedCount > 0) {
    lines.push(`В очереди: ${queuedCount}${Number.isFinite(requested) && requested > 0 ? ` из ${requested}` : ''}.`);
  } else if (Number.isFinite(requested) && requested > 0 && queued.ok !== false) {
    lines.push(`Отправлено: ${requested}.`);
  }
  if (Number.isFinite(chunks) && chunks > 1) lines.push(`Пакетов: ${chunks}.`);
  const failed = Array.isArray(queued.failed) ? queued.failed : [];
  if (failed.length) lines.push(`Не получилось: ${failed.slice(0, 3).map(item => String(item)).join('; ')}${failed.length > 3 ? '...' : ''}`);
  return lines;
}

function resultBooleanValue(obj, keys) {
  if (!obj || typeof obj !== 'object') return null;
  for (const key of keys) {
    if (!Object.prototype.hasOwnProperty.call(obj, key)) continue;
    const value = obj[key];
    if (value === true || value === false) return value;
    const normalized = String(value || '').trim().toLowerCase();
    if (normalized === 'true' || normalized === 'yes' || normalized === '1') return true;
    if (normalized === 'false' || normalized === 'no' || normalized === '0') return false;
  }
  return null;
}

function gameplayVerificationState(parsed, nested, bridgeReceipt, gameplayOutcome) {
  const explicit = String(gameplayOutcome || '').trim().toLowerCase();
  if (['verified', 'completed', 'success', 'succeeded'].includes(explicit)) return true;
  if (['unverified', 'not_completed', 'not_attempted', 'failed', 'rejected'].includes(explicit)) return false;
  for (const source of [parsed, nested, bridgeReceipt]) {
    const verified = resultBooleanValue(source, ['gameplayVerified', 'gameplayConfirmed', 'verified', 'gameplayCompleted']);
    if (verified !== null) return verified;
  }
  return null;
}

function markChatDispatchResult(value) {
  const parsed = parseMaybeJson(value);
  if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
    return Object.assign({}, parsed, { panelAction: 'chat' });
  }
  return parsed;
}

function formatPanelResult(value) {
  const parsed = parseMaybeJson(value);
  if (typeof parsed === 'string') return parsed;
  if (Array.isArray(parsed)) return parsed.length ? `Получено записей: ${parsed.length}.` : 'Записей нет.';
  if (!parsed || typeof parsed !== 'object') return resultTextValue(parsed) || '';

  const lines = [];
  const ok = parsed.ok ?? parsed.success;
  if (ok === false) lines.push('Не выполнено.');

  const nested = parsed.data && typeof parsed.data === 'object' ? parsed.data : {};
  const bridgeReceipt = parsed.bridgeReceipt && typeof parsed.bridgeReceipt === 'object'
    ? parsed.bridgeReceipt
    : (nested.bridgeReceipt && typeof nested.bridgeReceipt === 'object' ? nested.bridgeReceipt : {});
  const outcome = firstResultText(parsed, ['outcome']) || firstResultText(nested, ['outcome']) || firstResultText(bridgeReceipt, ['outcome']);
  const gameplayOutcome = firstResultText(parsed, ['gameplayOutcome']) || firstResultText(nested, ['gameplayOutcome']) || firstResultText(bridgeReceipt, ['gameplayOutcome']);
  const operationId = firstResultText(parsed, ['operationId']) || firstResultText(nested, ['operationId']) || firstResultText(bridgeReceipt, ['operationId']);
  const transportRaw = parsed.transport || nested.transport || bridgeReceipt.transport || parsed.source || nested.source || bridgeReceipt.source;
  const transport = humanTransportName(transportRaw);
  const capability = firstResultText(parsed, ['capability']) || firstResultText(nested, ['capability']) || firstResultText(bridgeReceipt, ['capability']);
  const playerRequirement = firstResultText(parsed, ['playerRequirement']) || firstResultText(nested, ['playerRequirement']) || firstResultText(bridgeReceipt, ['playerRequirement']);
  const command = firstResultText(parsed, ['command', 'adminCommand', 'commandText']) || firstResultText(nested, ['command', 'adminCommand', 'commandText']) || firstResultText(bridgeReceipt, ['command', 'adminCommand', 'commandText']);
  const transportLower = String(transportRaw || '').toLowerCase();
  const commandLower = String(command || '').toLowerCase();
  const panelAction = String(parsed.panelAction || nested.panelAction || bridgeReceipt.panelAction || '').trim().toLowerCase();
  const isChatDispatch = panelAction === 'chat' || panelAction === 'panel-chat' || transportLower.includes('chat') || transportLower.includes('announce') || commandLower.includes('chat') || commandLower.includes('announce');
  const gameplayVerified = gameplayVerificationState(parsed, nested, bridgeReceipt, gameplayOutcome);
  const transportEvidence = Boolean(outcome || operationId || command || transport || parsed.queued || nested.queued || bridgeReceipt.transport);
  const outcomeText = {
    transport_completed: 'Канал: команда принята.',
    remote_rejected: 'Канал: принимающая сторона отклонила команду.',
    uncertain: 'Канал: статус неопределён; не повторяйте команду автоматически.',
    not_dispatched: 'Канал: команда не отправлялась.'
  }[String(outcome || '').toLowerCase()];
  if (outcomeText && !lines.includes(outcomeText)) lines.push(outcomeText);
  if (transportEvidence && !outcomeText) {
    lines.push(transport
      ? `Канал: команда отправлена через ${transport}.`
      : (ok === true ? 'Канал: панель приняла запрос.' : 'Канал: команда принята к разбору.'));
  }
  if (capability) {
    const playerNote = playerRequirement === 'required' ? ' · нужен live-игрок' : playerRequirement === 'none' ? ' · игрок не нужен' : '';
    lines.push(`Маршрут: ${capability}${playerNote}.`);
  }
  const gameplayText = {
    not_completed: 'Игра: действие не выполнено.',
    not_attempted: 'Игра: действие не запускалось.'
  }[String(gameplayOutcome || '').toLowerCase()];
  if (gameplayVerified === true) {
    lines.push('Игра: результат подтверждён.');
  } else if (isChatDispatch && ok !== false) {
    // A bridge/RCON receipt only proves that a transport accepted the request;
    // it does not prove that SCUM rendered the message for a client.  Keep the
    // panel honest until a route supplies explicit gameplay verification.
    lines.push('Игра: канал принял сообщение; отображение в игре не подтверждено.');
  } else if (gameplayText) {
    lines.push(gameplayText);
  } else if (transportEvidence || gameplayVerified === false) {
    lines.push('Игра: этот канал не вернул подтверждение эффекта.');
  } else if (ok === true) {
    lines.push('Ответ панели получен.');
  }

  const primary = firstResultText(parsed, ['message', 'error', 'result', 'statusText', 'status']);
  if (primary && !lines.includes(primary)) lines.push(primary);
  const nestedMessage = firstResultText(nested, ['message', 'error', 'result', 'statusText', 'status']);
  if (nestedMessage && !lines.includes(nestedMessage)) lines.push(nestedMessage);
  if (operationId) lines.push(`ID операции: ${operationId}.`);

  for (const line of summarizeQueuedResult(parsed.queued || nested.queued)) {
    if (!lines.includes(line)) lines.push(line);
  }

  const failed = Array.isArray(parsed.failed) ? parsed.failed : (Array.isArray(nested.failed) ? nested.failed : []);
  if (failed.length) lines.push(`Не получилось: ${failed.slice(0, 3).map(item => String(item)).join('; ')}${failed.length > 3 ? '...' : ''}`);

  if (!lines.length && Object.keys(parsed).length) return 'Ответ получен; игровой эффект не подтверждается этим каналом.';
  return lines.join('\n');
}

function showResult(el, value) {
  if (!el) return;
  if (typeof value === 'string') {
    if (el.dataset) el.dataset.i18nResultSource = value;
    el.textContent = translatePanelText(value);
    return;
  }
  const hasDispatchReceipt = value && typeof value === 'object' &&
    (value.outcome || value.operationId || value.gameplayOutcome || value.bridgeReceipt ||
      Object.prototype.hasOwnProperty.call(value, 'verified') ||
      Object.prototype.hasOwnProperty.call(value, 'gameplayVerified') ||
      Object.prototype.hasOwnProperty.call(value, 'transport') ||
      Object.prototype.hasOwnProperty.call(value, 'command'));
  if (el.classList && el.classList.contains('profile-result') && value && typeof value === 'object' && !hasDispatchReceipt) {
    const primary = value.message || value.error || value.result;
    if (primary) {
      if (el.dataset) el.dataset.i18nResultSource = String(primary);
      el.textContent = translatePanelText(String(primary));
      return;
    }
  }
  const sourceText = formatPanelResult(value);
  if (el.dataset) el.dataset.i18nResultSource = sourceText;
  el.textContent = sourceText.split('\n').map(line => translatePanelText(line)).join('\n');
}

function prepareModulePortalFeedback(portal) {
  if (moduleUsesLegacyConfig(state.selectedModule)) return;
  const card = portal.querySelector('.wargm-rule-modal-card');
  if (!card) return;
  portal.moduleActionOwner = { moduleKey: state.selectedModule, selectionGeneration: state.moduleSelectionGeneration, connection: moduleReadContext() };
  const feedback = document.createElement('p');
  feedback.dataset.modulePortalFeedback = 'true';
  feedback.className = 'module-config-warning';
  feedback.hidden = true;
  feedback.setAttribute('role', 'alert');
  feedback.setAttribute('aria-atomic', 'true');
  feedback.style.margin = '12px 16px';
  feedback.style.whiteSpace = 'pre-wrap';
  card.insertBefore(feedback, card.children[1] || null);
}

function modulePortalActionContextMatches(context) {
  if (!context || context.portal.isConnected === false || context.portal.moduleActionOwner !== context.owner) return false;
  const owner = context.owner;
  return owner.moduleKey === state.selectedModule && owner.selectionGeneration === state.moduleSelectionGeneration && moduleReadContextMatches(owner.connection);
}

function modulePortalActionContext(el) {
  if (el !== els.quickResult || !state.selectedModule || moduleUsesLegacyConfig(state.selectedModule)) return null;
  for (const portal of document.querySelectorAll('[data-simple-setting-portal="true"], [data-simple-item-portal="true"], [data-scheduler-job-portal="true"]')) {
    const owner = portal.moduleActionOwner;
    if (!owner) continue;
    const context = { portal, owner, feedback: portal.querySelector('[data-module-portal-feedback="true"]') };
    if (context.feedback && modulePortalActionContextMatches(context)) return context;
  }
  return null;
}

async function showActionResult(el, action, schedulerRun = false) {
  // One outstanding action per result area. Repeated clicks must not issue
  // duplicate grants/teleports while the first request is still unresolved.
  if (el && el.dataset.actionPending === 'true') {
    pushPanelNotice('Предыдущее действие ещё выполняется. Дождись ответа перед следующей командой.', 'info');
    return;
  }
  const modulePortal = el === els.quickResult && state.selectedModule ? modulePortalActionContext(el) : null;
  const portalButtons = modulePortal ? [...modulePortal.portal.querySelectorAll('[data-simple-setting-save], [data-simple-item-save], [data-scheduler-job-save], [data-scheduler-job-run]')]
    .map(button => ({ button, disabled: button.disabled, text: button.textContent })) : [];
  const playerResult = el && (el === els.playerActionResult || el === els.profActionResult);
  const targetKey = () => {
    const target = state.selectedPlayerTarget || {};
    return JSON.stringify([target.steamId || '', target.runtimeKey || '', target.profileId || '', target.name || '']);
  };
  const startedFor = playerResult ? targetKey() : '';
  const targetLabel = playerResult ? String((state.selectedPlayerTarget || {}).name || (state.selectedPlayerTarget || {}).steamId || 'предыдущего игрока') : '';
  const present = value => {
    if (schedulerRun === true) {
      if (typeof value === 'string') pushPanelNotice(value, 'info');
      else pushPanelNotice(value.error);
    }
    if (modulePortal) {
      if (!modulePortalActionContextMatches(modulePortal)) {
        const owner = modulePortal.owner;
        if (schedulerRun === true) {
          if (owner.moduleKey === state.selectedModule && owner.selectionGeneration === state.moduleSelectionGeneration &&
              moduleReadContextMatches(owner.connection) && !modulePortalActionContext(el)) showResult(el, value);
          return;
        }
        const confirmedClose = modulePortal.portal.isConnected === false && modulePortal.portal.moduleActionSaved === owner &&
          owner.moduleKey === state.selectedModule && owner.selectionGeneration === state.moduleSelectionGeneration &&
          moduleReadContextMatches(owner.connection) && !modulePortalActionContext(el) &&
          (value === undefined || (value && value.saved === true && value.ok !== false && !value.error));
        if (confirmedClose) {
          showResult(el, value || { ok: true, saved: true, message: 'Настройки сохранены и перечитаны. Применение в игре этим не подтверждается.' });
          pushPanelNotice('Настройки сохранены и перечитаны. Применение в игре ещё не подтверждено.', 'info');
          return;
        }
        pushPanelNotice('Получен ответ для предыдущего окна настройки. Текущее окно не изменено.', 'info');
        return;
      }
      const failed = value && typeof value === 'object' && (value.ok === false || value.error);
      modulePortal.feedback.setAttribute('role', failed ? 'alert' : 'status');
      modulePortal.feedback.textContent = typeof value === 'string' ? value
        : String(value && (value.error || value.message) || 'Действие завершено.');
      modulePortal.feedback.hidden = false;
    }
    if (playerResult && targetKey() !== startedFor) {
      // The result belongs to the dispatched target, not the newly open card.
      pushPanelNotice(`Ответ на действие для ${targetLabel}: ${formatPanelResult(value).slice(0, 380)}`, 'info');
      return;
    }
    showResult(el, value);
  };
  if (el) { el.dataset.actionPending = 'true'; el.setAttribute('aria-busy', 'true'); }
  if (modulePortal) {
    modulePortal.portal.setAttribute('aria-busy', 'true');
    modulePortal.feedback.setAttribute('role', 'status');
    modulePortal.feedback.textContent = 'Выполняется… Дождитесь ответа сервера.';
    modulePortal.feedback.hidden = false;
    portalButtons.forEach(({ button }) => { button.disabled = true; button.textContent = 'Выполняется…'; });
  }
  const cardFields = el === els.playerActionResult ? document.getElementById('playerActionFields') : null;
  const cardProgress = el === els.playerActionResult ? document.getElementById('playerActionProgress') : null;
  if (cardFields) cardFields.disabled = true;
  if (cardProgress) cardProgress.textContent = 'Действие выполняется. Не повторяй команду до ответа.';
  try {
    showResult(el, 'Выполняется...');
    present(await action());
  } catch (err) {
    const receipt = err && err.commandResult && typeof err.commandResult === 'object'
      ? err.commandResult
      : null;
    // A lost response is not a negative receipt. Keep any operation ID visible.
    present({ ...receipt, ok: err?.grantUnconfirmed ? undefined : false,
      error: err && err.message ? err.message : String(err) });
  } finally {
    if (el) { delete el.dataset.actionPending; el.removeAttribute('aria-busy'); }
    if (modulePortal) {
      modulePortal.portal.removeAttribute('aria-busy');
      portalButtons.forEach(({ button, disabled, text }) => { button.disabled = disabled; button.textContent = text; });
    }
    if (cardFields) cardFields.disabled = false;
    if (cardProgress) cardProgress.textContent = '';
  }
}

function requiredCoordinates(xInput, yInput, zInput) {
  const inputs = [xInput, yInput, zInput];
  const values = inputs.map(input => String(input && input.value || '').trim());
  const invalid = values.findIndex(value => value === '' || !Number.isFinite(Number(value)));
  if (invalid >= 0) {
    if (inputs[invalid]) inputs[invalid].focus();
    throw new Error('Укажи все три координаты: X, Y и Z. Пустые поля не заменяются нулями.');
  }
  return { x: Number(values[0]), y: Number(values[1]), z: Number(values[2]) };
}

function requiredItemGrant(itemInput, quantityInput, maximum = Infinity) {
  const itemId = String(itemInput && itemInput.value || '').trim();
  const quantity = Number(String(quantityInput && quantityInput.value || '').trim());
  if (!itemId) { if (itemInput) itemInput.focus(); throw new Error('Выбери предмет или укажи его ID.'); }
  if (!Number.isSafeInteger(quantity) || quantity <= 0) {
    if (quantityInput) quantityInput.focus();
    throw new Error('Количество должно быть положительным целым числом.');
  }
  if (quantity > maximum) {
    if (quantityInput) quantityInput.focus();
    throw new Error(`Для этого действия допустимо от 1 до ${maximum} предметов. Количество не было изменено.`);
  }
  return { itemId, quantity };
}

// Keep the catalog / saved asset unchanged. The native vehicle verifier
// associates only the admin token with the ordinary Raptor's saved class.
function grantVehicleId(id) {
  return /^(?:Vehicle:)?MWRaptor_BPC_MWRaptor$/i.test(id) ? 'MW_Raptor' : id;
}

// Different controls share the same command channel in this tab.
const pendingVehicleGrants = new Set();
async function postVehicleGrant(body) {
  const vehicleId = grantVehicleId(body.vehicleId);
  const key = JSON.stringify([playerCardKey(body), vehicleId.trim().replace(/^Vehicle:/i, '').toLowerCase()]);
  if (pendingVehicleGrants.has(key)) {
    throw new Error('Выдача этой модели игроку уже выполняется. Дождись ответа на первый запрос.');
  }
  pendingVehicleGrants.add(key);
  try {
    return await postPlayerGrant('/api/player/spawn-vehicle', { ...body, vehicleId });
  } finally {
    pendingVehicleGrants.delete(key);
  }
}

const playerStackCopy = {
  ru: ['Количество', 'Стаков', 'В стаке', 'От 1 до 100 предметов, в руки до 10. Для обычной выдачи оставь поле «В стаке» пустым или укажи 0.', 'Только для предметов, которые складываются в стаки. Для выдачи в руки очисти поле «В стаке».', 'Сервер не подтвердил поддержку стаков. Команда не отправлена.'],
  en: ['Quantity', 'Stacks', 'Per stack', '1–100 items, up to 10 in hand. Leave the stack size blank or enter 0 for a normal grant.', 'Stackable items only. Clear the stack size to give in hand.', 'Stack support not confirmed. No command sent.'],
  de: ['Anzahl', 'Stapel', 'Pro Stapel', '1–100 Gegenstände, bis zu 10 in die Hand. Für die normale Ausgabe Stapelgröße leer lassen oder 0 eingeben.', 'Nur für stapelbare Gegenstände. Für die Ausgabe in die Hand die Stapelgröße löschen.', 'Stapel nicht bestätigt. Kein Befehl gesendet.'],
  es: ['Cantidad', 'Pilas', 'Por pila', 'De 1 a 100 objetos, hasta 10 en la mano. Deja el tamaño de pila vacío o en 0 para la entrega normal.', 'Solo objetos apilables. Borra el tamaño de pila para entregar en mano.', 'El servidor no confirmó la función de pilas. No se envió el comando.'],
  fr: ['Quantité', 'Piles', 'Par pile', 'De 1 à 100 objets, jusqu’à 10 en main. Laisser la taille de pile vide ou à 0 pour un don normal.', 'Objets empilables uniquement. Effacer la taille de pile pour donner en main.', 'Prise en charge des piles non confirmée. Aucune commande envoyée.'],
  pt: ['Quantidade', 'Pilhas', 'Por pilha', 'De 1 a 100 itens, até 10 na mão. Deixe o tamanho da pilha vazio ou use 0 para a entrega normal.', 'Apenas itens empilháveis. Limpe o tamanho da pilha para entregar na mão.', 'O servidor não confirmou o suporte a pilhas. Nenhum comando enviado.']
};

function playerStackText(index) {
  return (playerStackCopy[String(state.language).slice(0, 2)] || playerStackCopy.ru)[index];
}

function playerStackSize() {
  const raw = els.playerActionStackCount?.value.trim() || '';
  if (!raw) return 0;
  return /^[0-9]+$/.test(raw) && Number(raw) <= 2147483647 ? Number(raw) : NaN;
}

function syncPlayerStack() {
  if (!els.playerActionStackCount) return;
  const count = playerStackSize(), quantity = Number(els.playerActionItemQty.value);
  const stacked = count !== 0;
  els.playerItemQtyLabel.textContent = playerStackText(stacked ? 1 : 0);
  els.playerStackLabel.textContent = playerStackText(2);
  els.playerStackHint.textContent = Number.isNaN(count) ? starterStackText(3) : playerStackText(stacked ? 4 : 3);
  els.playerStackTotal.textContent = count > 0 && Number.isInteger(quantity) && quantity >= 1 && quantity <= 100
    ? [quantity, '×', count, '=', quantity * count].join(' ') : '';
  els.playerActionStackCount.setAttribute('aria-invalid', String(Number.isNaN(count)));
  els.playerActionEquipItem.disabled = stacked || els.playerActionEquipItem.dataset.runtimeGuardBlocked === 'true';
}

async function postPlayerGrant(path, body) {
  const unknown = 'Результат выдачи неизвестен. Проверь получение в игре перед повтором.';
  let result;
  try {
    result = await api(path, { method: 'POST', body: JSON.stringify(body) });
  } catch (error) {
    const receipt = error.commandResult?.bridgeReceipt || error.commandResult;
    const lostResponse = error instanceof TypeError || error.cause?.name === 'AbortError' || error.httpStatus >= 500 ||
      ['panel_result_unconfirmed', 'unknown'].includes(error.message);
    if (receipt?.outcome === 'uncertain' || (!receipt?.outcome && lostResponse)) {
      error.grantUnconfirmed = true;
      error.message = unknown;
      if (error.commandResult) error.commandResult.message = unknown;
    }
    throw error;
  }
  if (!result || typeof result !== 'object' || Array.isArray(result) ||
      (result.ok !== true && result.ok !== false && !result.outcome && !result.bridgeReceipt)) {
    throw Object.assign(new Error(unknown), { grantUnconfirmed: true });
  }
  return result;
}

async function grantPlayerStack(target, item, count) {
  // The two native grant routes rebuild a two-field spec and lose StackCount.
  // The plugin route forwards the exact spec to Lua's live-target queue.
  if (!/^[A-Za-z0-9_.:/-]+$/.test(item.itemId) || !/[A-Za-z]/.test(item.itemId)) {
    throw new Error('Проверь ID предмета. Для выдачи стаками укажи один ID из каталога.');
  }
  const context = moduleReadContext();
  const marker = await api('/api/module-state?key=' + encodeURIComponent('welcome-pack-stacks')).catch(() => null);
  if (marker?.module !== 'welcome-pack-stacks' || marker.version !== 1 || marker.status !== 'ready' ||
      marker.dropped !== 0 || !Number.isSafeInteger(marker.updated) || Math.abs(Date.now() - 1000 * marker.updated) > RUNTIME_KEY_MAX_AGE_MS) {
    throw new Error(playerStackText(5));
  }
  const current = modalTargetBody();
  const { steamId, name, runtimeKey } = target;
  if (!moduleReadContextMatches(context) || !steamId || !runtimeKey ||
      current.steamId !== steamId || current.runtimeKey !== runtimeKey || current.name !== name) {
    throw new Error('Игрок или сервер изменился. Команда не отправлена. Открой карточку заново.');
  }
  const itemsSpec = [item.itemId, item.quantity, count].join('|');
  return postPlayerGrant('/api/plugin-command', {
    command: 'deliver_items_batch', args: { steamId, name, runtimeKey, itemsSpec }
  });
}

const CONSOLE_HISTORY_LIMIT = 40;

function isSensitiveConsoleCommand(command) {
  return /(?:password|passwd|token|secret|api[-_ ]?key|credential)/i.test(String(command || ''));
}

function renderConsoleHistory() {
  if (!els.consoleHistory) return;
  const current = String(els.consoleHistory.value || '');
  const options = state.consoleHistory.map(command =>
    `<option value="${escapeAttr(command)}">${escapeHtml(command)}</option>`
  ).join('');
  els.consoleHistory.innerHTML = `<option value="">${escapeHtml(t('Выбери команду'))}</option>${options}`;
  if (current && state.consoleHistory.includes(current)) els.consoleHistory.value = current;
}

function rememberConsoleCommand(command) {
  const value = String(command || '').replace(/[\r\n\t]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (!value || isSensitiveConsoleCommand(value)) return;
  state.consoleHistory = [value].concat(state.consoleHistory.filter(item => item !== value)).slice(0, CONSOLE_HISTORY_LIMIT);
  state.consoleHistoryIndex = -1;
  renderConsoleHistory();
}

function clearConsoleHistory() {
  state.consoleHistory = [];
  state.consoleHistoryIndex = -1;
  renderConsoleHistory();
  toast(t('История команд очищена.'));
}

function selectConsoleHistoryCommand(value) {
  const command = String(value || '').trim();
  if (!command || !els.consoleCommand) return;
  els.consoleCommand.value = command;
  state.consoleHistoryIndex = state.consoleHistory.indexOf(command);
  els.consoleCommand.focus();
  els.consoleCommand.setSelectionRange(command.length, command.length);
}

async function copyConsoleResult() {
  const text = String(els.consoleResult && els.consoleResult.textContent || '').trim();
  if (!text) {
    toast(t('Результат пока пуст.'));
    return;
  }
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(text);
    } else {
      const helper = document.createElement('textarea');
      helper.value = text;
      helper.setAttribute('readonly', '');
      helper.style.position = 'fixed';
      helper.style.opacity = '0';
      document.body.appendChild(helper);
      helper.select();
      document.execCommand('copy');
      helper.remove();
    }
    toast(t('Результат скопирован.'));
  } catch (_) {
    toast('Не удалось скопировать результат.');
  }
}

function exportConsoleResult() {
  const result = String(els.consoleResult && els.consoleResult.textContent || '').trim();
  if (!result) {
    toast(t('Результат пока пуст.'));
    return;
  }
  const command = String(els.consoleCommand && els.consoleCommand.value || '').trim();
  const stamp = new Date().toISOString().replace(/[.:]/g, '-');
  const body = [
    `SCUM console export ${new Date().toISOString()}`,
    command ? `> ${command}` : '',
    '',
    result,
    ''
  ].filter((line, index) => line !== '' || index > 1).join('\n');
  downloadBlob(new Blob([body], { type: 'text/plain;charset=utf-8' }), `scum-console-${stamp}.txt`);
}

function sleep(ms) {
  return new Promise(resolve => window.setTimeout(resolve, ms));
}

function logTimeMillis(raw) {
  if (!raw) return 0;
  const ms = typeof raw === 'number' && Math.abs(raw) < 1e12 ? raw * 1000 : raw;
  return new Date(ms).getTime() || 0;
}

function fmtTime(value) {
  const ms = logTimeMillis(value);
  return ms ? new Date(ms).toLocaleString() : '';
}

function unwrapCatalogData(data, key) {
  if (Array.isArray(data)) return data;
  if (data && Array.isArray(data[key])) return data[key];
  if (data && data.data && Array.isArray(data.data[key])) return data.data[key];
  if (data && data.payload && Array.isArray(data.payload[key])) return data.payload[key];
  return [];
}

async function fetchJsonAsset(path) {
  return fetch(path, { cache: 'no-store' }).then(res => res.ok ? res.json() : null).catch(() => null);
}

// The inventory, active picker and legacy lists can request the same resources.
const catalogTableReads = new Map();
async function fetchCachedJsonAsset(path) {
  const version = STATIC_ASSET_VERSIONS[path];
  const url = versionedPanelAsset(path);
  const icons = path === '/panel-assets/item-icons-manifest.json' || path === '/panel-assets/item-icon-overrides.json';
  const share = icons || path === '/panel-assets/spawnable-items-lite.json' || path === '/panel-assets/spawnable-vehicles.json';
  if (share && catalogTableReads.has(url)) return catalogTableReads.get(url);
  const read = fetch(url, { cache: version ? 'default' : 'no-cache' })
    .then(res => res.ok ? res.json() : null)
    .catch(() => null);
  if (share) {
    catalogTableReads.set(url, read);
    read.then(data => {
      const usable = icons ? data && (!path.endsWith('manifest.json') || data.icons)
        : unwrapCatalogData(data, path.endsWith('vehicles.json') ? 'vehicles' : 'items').length;
      if (!version || !usable) catalogTableReads.delete(url);
    });
  }
  return read;
}

function normalizeCatalogEntry(entry, kind) {
  const id = kind === 'vehicle'
    ? (entry.vehicleId || entry.assetName || entry.AssetName || entry.id || '')
    : (entry.itemId || entry.runtimeId || entry.id || '');
  const name = entry.name || entry.displayName || entry.DisplayName || id;
  return Object.assign({}, entry, {
    itemId: kind === 'item' ? id : undefined,
    vehicleId: kind === 'vehicle' ? id : undefined,
    name,
    category: entry.category || entry.Category || (kind === 'vehicle' ? 'Транспорт' : 'Другое')
  });
}

function normalizeLookup(value) {
  return String(value || '')
    .trim()
    .replace(/^.*[:/\\]/, '')
    .replace(/^.*\./, '')
    .replace(/_C$/i, '')
    .replace(/_ES$/i, '')
    .replace(/[^a-z0-9]+/gi, '')
    .toLowerCase();
}

function iconLookupKeys(value) {
  const raw = String(value || '').trim();
  if (!raw) return [];
  // File extensions are not item identities. The shared asset helper treats
  // Unreal object paths (Package.Object_C), so passing Foo.uasset directly
  // would register the shared key "uasset" and leak one icon to unrelated items.
  const assetInput = raw.replace(/\.(?:uasset|uexp|ubulk|png|jpe?g|webp|dds|tga)$/i, '');
  const cleaned = cleanAssetId(assetInput);
  return Array.from(new Set([
    raw,
    raw.toLowerCase(),
    assetInput,
    assetInput.toLowerCase(),
    cleaned,
    cleaned.toLowerCase(),
    normalizeLookup(assetInput),
    normalizeLookup(cleaned)
  ].filter(key => key && !/^(?:uasset|uexp|ubulk|png|jpe?g|webp|dds|tga)$/i.test(key))));
}

function registerIconAlias(alias, url, force = false) {
  if (!alias || !url) return;
  for (const variant of iconLookupKeys(alias)) {
    if (force || !state.itemIconLookup.has(variant)) state.itemIconLookup.set(variant, url);
  }
}

function iconRecordUrl(record) {
  if (!record) return '';
  if (typeof record === 'string') return record.trim();
  if (typeof record.url === 'string') return record.url.trim();
  if (typeof record.src === 'string') return record.src.trim();
  if (typeof record.path === 'string') return record.path.trim();
  if (typeof record.local === 'string') return record.local.trim();
  if (typeof record.image === 'string') return record.image.trim();
  if (typeof record.thumbnail === 'string') return record.thumbnail.trim();
  return '';
}

function iconRecordAliases(key, record) {
  const aliases = [key];
  if (record && typeof record === 'object') {
    const rawAliases = Array.isArray(record.aliases) ? record.aliases : [];
    aliases.push(
      record.itemId,
      record.ItemId,
      record.id,
      record.name,
      record.displayName,
      record.icon,
      record.iconName,
      ...rawAliases
    );
  }
  return Array.from(new Set(aliases.filter(Boolean)));
}

function registerItemIconOverrides(overrides) {
  const data = overrides && typeof overrides === 'object' ? overrides : {};
  const icons = data.icons || data.items || data.overrides || {};
  const aliases = data.aliases || {};
  state.itemIconOverrides = data;
  if (icons && typeof icons === 'object') {
    for (const [key, record] of Object.entries(icons)) {
      const url = iconRecordUrl(record);
      if (!url) continue;
      for (const alias of iconRecordAliases(key, record)) registerIconAlias(alias, url, true);
    }
  }
  if (aliases && typeof aliases === 'object') {
    for (const [alias, target] of Object.entries(aliases)) {
      const recordUrl = iconRecordUrl(target);
      const targetUrl = recordUrl || getItemIconUrl(target) || iconRecordUrl(icons[target]);
      if (targetUrl) registerIconAlias(alias, targetUrl, true);
    }
  }
}

function buildItemIconLookup(manifest) {
  const icons = manifest && manifest.icons && typeof manifest.icons === 'object' ? manifest.icons : {};
  const aliases = manifest && manifest.aliases && typeof manifest.aliases === 'object' ? manifest.aliases : {};
  state.itemIcons = icons;
  state.itemIconLookup = new Map();
  state.generatedIconCache = new Map();
  for (const [key, url] of Object.entries(icons)) {
    if (!url) continue;
    registerIconAlias(key, url);
  }
  for (const [alias, target] of Object.entries(aliases)) {
    const url = getItemIconUrl(target);
    if (url) registerIconAlias(alias, url, true);
  }
}

function buildCatalogIconAliases(entries = []) {
  for (const entry of entries || []) {
    const probes = [
      entry.itemId,
      entry.vehicleId,
      entry.assetName,
      entry.AssetName,
      entry.id,
      entry.alias,
      entry.Alias,
      entry.displayName,
      entry.DisplayName,
      entry.name,
      entry.runtimeId,
      entry.classPath,
      entry.assetPath,
      entry.itemClass,
      entry.icon,
      entry.Icon,
      entry.iconName,
      entry.image,
      entry.thumbnail
    ];
    let url = '';
    for (const probe of probes) {
      url = getItemIconUrl(probe);
      if (url) break;
    }
    if (!url) continue;
    for (const probe of probes) registerIconAlias(probe, url);
  }

  const fixedAliases = {
    Apple_2: 'Apple',
    CannedGoulash: 'ICO_Canned_Goulash',
    Emergency_bandage_Big: 'ICO_Bandage_pack_Vicinity',
    MRE_Cheeseburger: 'ICO_Cheeseburger',
    MRE: 'ICO_Cheeseburger',
    Tactical_Jacket_01_03: 'ICO_Jacket_03_03',
    MilitaryPants_03: 'ICO_Trousers_02_04',
    Military_Backpack_01_03: 'ICO_Assault_Backpack_02',
    Military_Helmet_01_03: 'ICO_Military_Helmet_02_03',
    Bulletproof_Vest_01: 'ICO_Bulletproof_Vest_01',
    CombatBoots: 'ICO_Boots',
    Weapon_AK47: 'ICO_AK47_Vicinity',
    Cal_7_62x39mm: 'ICO_Cal_7_62x39mm_Pile',
    Magazine_RPK: 'ICO_RPK_Magazine_Empty',
    Water_05l: 'PETBottle01',
    Water_05L: 'PETBottle01',
    ci_water_bottle: 'PETBottle01',
    Weapon_BlackHawk_Crossbow: 'Weapon_Improvised_AutoCrossbow',
    '1H_KitchenKnife': '1H_KitchenKnife_02'
  };
  for (const [alias, target] of Object.entries(fixedAliases)) {
    const url = getItemIconUrl(target);
    if (url) registerIconAlias(alias, url);
  }
}

function registerVehicleIconAliases() {
  const vehicleIcons = {
    BPC_Rager: 'ICO_Rager',
    rager: 'ICO_Rager',
    Rager: 'ICO_Rager',
    BPC_WolfsWagen: 'ICO_WolfsWagen',
    WolfsWagen: 'ICO_WolfsWagen',
    Wolfswagen: 'ICO_WolfsWagen',
    wolfswaggen: 'ICO_WolfsWagen',
    BPC_Laika: 'ICO_Laika',
    Laika: 'ICO_Laika',
    BPC_RIS: 'ICO_RIS',
    RIS: 'ICO_RIS',
    'RIS Quad': 'ICO_RIS',
    BPC_Dirtbike: 'ICO_Motorcycle_01_A',
    Dirtbike: 'ICO_Motorcycle_01_A',
    'Dirt Bike': 'ICO_Motorcycle_01_A',
    BPC_Cruiser: 'ICO_Cruiser',
    Cruiser: 'ICO_Cruiser',
    BPC_Sportbike: 'ICO_Motorcycle_03',
    Sportbike: 'ICO_Motorcycle_03',
    BPC_SidecarBike: 'ICO_SidecarBike',
    SidecarBike: 'ICO_SidecarBike',
    'Sidecar Bike': 'ICO_SidecarBike',
    BPC_CityBike: 'ICO_Bicycle_01_A',
    CityBike: 'ICO_Bicycle_01_A',
    'City Bike': 'ICO_Bicycle_01_A',
    BPC_MountainBike: 'ICO_Bicycle_02_A',
    MountainBike: 'ICO_Bicycle_02_A',
    'Mountain Bike': 'ICO_Bicycle_02_A',
    BPC_Barba: 'ICO_MotorBoat_01_A',
    Barba: 'ICO_MotorBoat_01_A',
    'Wooden Motorboat': 'ICO_MotorBoat_01_A',
    BP_Motorboat_02: 'ICO_Motorboat_02',
    Motorboat: 'ICO_Motorboat_02',
    'Rubber Motorboat': 'ICO_Motorboat_02',
    BPC_SUP: 'ICO_SUP_Vicinity',
    SUP: 'ICO_SUP_Vicinity',
    BP_Improvised_Raft_Small: 'ICO_ImproSmallRaft',
    SmallRaft: 'ICO_ImproSmallRaft',
    'Small Improvised Raft': 'ICO_ImproSmallRaft',
    BPC_BigRaft: 'ICO_ImproRaftBig',
    BigRaft: 'ICO_ImproRaftBig',
    'Big Improvised Raft': 'ICO_ImproRaftBig',
    BPC_Dinghy: 'ICO_Motorboat_02',
    Dinghy: 'ICO_Motorboat_02',
    BPC_Kinglet_Duster: 'ICO_Kinglet_Duster_A',
    KingletDuster: 'ICO_Kinglet_Duster_A',
    'Kinglet Duster': 'ICO_Kinglet_Duster_A',
    BPC_Kinglet_Scout: 'ICO_Kinglet_Duster_A',
    KingletScout: 'ICO_Kinglet_Duster_A',
    'Kinglet Scout': 'ICO_Kinglet_Duster_A',
    BPC_Kinglet_Mariner: 'ICO_Kinglet_Mariner',
    KingletMariner: 'ICO_Kinglet_Mariner',
    'Kinglet Mariner': 'ICO_Kinglet_Mariner',
    BP_WheelBarrow_02: 'ICO_ImproWheelbarrow',
    WheelBarrow: 'ICO_ImproWheelbarrow',
    'Improvised Wheelbarrow': 'ICO_ImproWheelbarrow',
    BP_WheelBarrow_Metal: 'ICO_Wheelbarrow',
    MetalWheelBarrow: 'ICO_Wheelbarrow',
    'Metal Wheelbarrow': 'ICO_Wheelbarrow',
    BPC_Tractor: 'ICO_Tractor_01_A',
    Tractor: 'ICO_Tractor_01_A'
  };
  for (const [alias, target] of Object.entries(vehicleIcons)) {
    const url = getItemIconUrl(target);
    if (url) registerIconAlias(alias, url);
  }
}

function refreshCatalogIconAliases() {
  registerVehicleIconAliases();
  buildCatalogIconAliases(state.items);
  buildCatalogIconAliases(state.vehicles);
}

function rerenderIconDependentSurfaces() {
  renderCharacterPackCatalog();
  renderModuleCatalog();
  renderWargmItems();
  if (state.page === 'modules' && state.moduleDraft && els.moduleFields &&
      moduleConfigIsWritable(state.modules.find(m => m.key === state.selectedModule)) &&
      !els.moduleFields.contains(document.activeElement)) renderModuleFields(state.moduleDraft);
}

async function loadItemIconAssets(options = {}) {
  if (state.itemIconAssetsLoaded) return true;
  if (state.itemIconAssetsPromise) return state.itemIconAssetsPromise;
  const rerender = Boolean(options.rerender);
  state.itemIconAssetsLoading = true;
  state.itemIconAssetsPromise = Promise.all([
    fetchCachedJsonAsset('/panel-assets/item-icons-manifest.json'),
    fetchCachedJsonAsset('/panel-assets/item-icon-overrides.json')
  ]).then(([manifest, overrides]) => {
    if (!manifest || !manifest.icons || !Object.keys(manifest.icons).length || !overrides) return false;
    buildItemIconLookup(manifest);
    registerItemIconOverrides(overrides || {});
    refreshCatalogIconAliases();
    state.itemIconAssetsLoaded = true;
    state.generatedIconCache = new Map();
    if (rerender) rerenderIconDependentSurfaces();
    return true;
  }).catch(() => false).finally(() => {
    state.itemIconAssetsLoading = false;
    state.itemIconAssetsPromise = null;
  });
  return state.itemIconAssetsPromise;
}

function getItemIconUrl(value) {
  for (const key of iconLookupKeys(value)) {
    const url = state.itemIconLookup.get(key);
    // Manifests are shared with direct server panels; portal assets have a
    // separate authenticated namespace. Normalize at the common lookup seam.
    if (url) return window.SCUMNED_PORTAL && url.startsWith('/assets/') ? '/panel-assets' + url : url;
  }
  return '';
}

function getCatalogIconUrl(entry, kind) {
  const probes = kind === 'vehicle'
    ? [
      entry.vehicleId,
      entry.assetName,
      entry.AssetName,
      entry.id,
      entry.alias,
      entry.Alias,
      entry.displayName,
      entry.DisplayName,
      entry.name,
      entry.icon,
      entry.Icon,
      entry.iconName,
      entry.image,
      entry.thumbnail
    ]
    : [
      entry.itemId,
      entry.id,
      entry.runtimeId,
      entry.classPath,
      entry.assetPath,
      entry.itemClass,
      entry.icon,
      entry.Icon,
      entry.iconName,
      entry.image,
      entry.thumbnail
    ];
  for (const probe of probes) {
    const url = getItemIconUrl(probe);
    if (url) return url;
  }
  return '';
}

function generatedCatalogIconUrl(entry, kind) {
  const value = catalogValue(entry || {}, kind) || entry.name || entry.displayName || kind || 'item';
  const category = String(entry.category || kind || 'item').toLowerCase();
  const cacheKey = `${kind}:${category}:${value}`;
  if (state.generatedIconCache.has(cacheKey)) return state.generatedIconCache.get(cacheKey);
  const symbol = categorySymbol(entry || {}, kind);
  const palette = kind === 'vehicle'
    ? ['#312412', '#d99a2b']
    : /weapon|rifle|pistol|shotgun|bow|melee/.test(category)
      ? ['#1c2630', '#ee5b43']
      : /ammo|magazine|bullet|cartridge/.test(category)
        ? ['#222313', '#f0b94a']
        : /food|drink|water|meat|fruit|vegetable/.test(category)
          ? ['#15251d', '#2bb673']
          : /medical|bandage|pill|syringe|antibiotic/.test(category)
            ? ['#20191d', '#e35d6a']
            : /clothing|jacket|pants|boots|helmet|vest/.test(category)
              ? ['#17202b', '#72a7d8']
              : ['#17202b', '#8aa0b7'];
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="96" height="96" viewBox="0 0 96 96">
    <defs><linearGradient id="g" x1="0" x2="1" y1="0" y2="1"><stop stop-color="${palette[0]}"/><stop offset="1" stop-color="#070b10"/></linearGradient></defs>
    <rect width="96" height="96" rx="16" fill="url(#g)"/>
    <rect x="10" y="10" width="76" height="76" rx="12" fill="none" stroke="${palette[1]}" stroke-opacity=".42" stroke-width="2"/>
    <circle cx="73" cy="24" r="8" fill="${palette[1]}" fill-opacity=".22"/>
    <text x="48" y="56" text-anchor="middle" font-family="Inter,Segoe UI,Arial,sans-serif" font-size="23" font-weight="800" fill="#f3f6fb">${symbol}</text>
  </svg>`;
  const url = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  state.generatedIconCache.set(cacheKey, url);
  return url;
}

function cleanAssetId(value) {
  const raw = String(value || '').trim();
  if (!raw) return '';
  return raw
    .replace(/^.*[:/\\]/, '')
    .replace(/^.*\./, '')
    .replace(/\s+S\[.*$/i, '')
    .replace(/\s+C\[.*$/i, '')
    .replace(/\s*\[[^\]]+\].*$/i, '')
    .replace(/_C_\d+$/i, '')
    .replace(/_C$/i, '')
    .replace(/_ES$/i, '');
}

const CP1251_DECODE_TABLE = '\u0402\u0403\u201A\u0453\u201E\u2026\u2020\u2021\u20AC\u2030\u0409\u2039\u040A\u040C\u040B\u040F\u0452\u2018\u2019\u201C\u201D\u2022\u2013\u2014\uFFFD\u2122\u0459\u203A\u045A\u045C\u045B\u045F\u00A0\u040E\u045E\u0408\u00A4\u0490\u00A6\u00A7\u0401\u00A9\u0404\u00AB\u00AC\u00AD\u00AE\u0407\u00B0\u00B1\u0406\u0456\u0491\u00B5\u00B6\u00B7\u0451\u2116\u0454\u00BB\u0458\u0405\u0455\u0457\u0410\u0411\u0412\u0413\u0414\u0415\u0416\u0417\u0418\u0419\u041A\u041B\u041C\u041D\u041E\u041F\u0420\u0421\u0422\u0423\u0424\u0425\u0426\u0427\u0428\u0429\u042A\u042B\u042C\u042D\u042E\u042F\u0430\u0431\u0432\u0433\u0434\u0435\u0436\u0437\u0438\u0439\u043A\u043B\u043C\u043D\u043E\u043F\u0440\u0441\u0442\u0443\u0444\u0445\u0446\u0447\u0448\u0449\u044A\u044B\u044C\u044D\u044E\u044F';
const CP1251_ENCODE = (() => {
  const map = new Map();
  for (let i = 0; i < 128; i += 1) map.set(String.fromCharCode(i), i);
  for (let i = 0; i < CP1251_DECODE_TABLE.length; i += 1) {
    const ch = CP1251_DECODE_TABLE[i];
    if (ch !== '\uFFFD') map.set(ch, i + 128);
  }
  return map;
})();

function mojibakeScore(value) {
  const text = String(value || '');
  let score = 0;
  const hits = text.match(/[РСÐÑ][\u0080-\u04ff]|пїЅ|\?{2,}/g);
  if (hits) score += hits.length * 8;
  if (/[РС][А-Яа-яЁёІЇЄЎЃЌЉЊЋЏЂЈЌЋ]/.test(text)) score += 8;
  if (/[А-Яа-яЁё]/.test(text)) score -= 2;
  return score;
}

function repairMojibakeText(value) {
  const text = String(value || '');
  if (!text || !/[РСр][\u0400-\u04ff]|пїЅ|\?{2,}/.test(text)) return text;
  const bytes = [];
  for (const ch of text) {
    if (!CP1251_ENCODE.has(ch)) return text;
    bytes.push(CP1251_ENCODE.get(ch));
  }
  let repaired = '';
  try {
    repaired = new TextDecoder('utf-8', { fatal: true }).decode(new Uint8Array(bytes));
  } catch (_) {
    return text;
  }
  return mojibakeScore(repaired) < mojibakeScore(text) ? repaired : text;
}

function findCatalogMatch(value, kind = 'item') {
  const list = kind === 'vehicle' ? state.vehicles : state.items;
  const needle = normalizeLookup(value);
  if (!needle) return null;
  return (list || []).find(entry => {
    const id = kind === 'vehicle' ? (entry.vehicleId || entry.assetName || entry.AssetName || entry.id) : (entry.itemId || entry.runtimeId || entry.id);
    return [id, entry.name, entry.displayName, entry.runtimeId, entry.classPath]
      .some(candidate => normalizeLookup(candidate) === needle);
  }) || null;
}

function englishNameFromAssetId(value) {
  const clean = cleanAssetId(value);
  if (!clean) return '';
  return clean
    .replace(/^BPC?_?/i, '')
    .replace(/_/g, ' ')
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/\bAmmobox\b/gi, 'Ammo Box')
    .replace(/\bBirdShot\b/gi, 'Bird Shot')
    .replace(/\bBuckshot\b/gi, 'Buckshot')
    .replace(/\bSlug\b/gi, 'Slug')
    .replace(/\s+/g, ' ')
    .trim();
}

function catalogDisplayName(entry, kind = 'item') {
  const value = catalogValue(entry || {}, kind);
  const raw = String((entry && (entry.name || entry.displayName || entry.DisplayName)) || value || '').trim();
  if (state.language === 'en' && /[А-Яа-яЁё]/.test(raw)) {
    return englishNameFromAssetId(value) || raw;
  }
  return raw || value || '-';
}

function friendlyAssetName(value, kind = 'item') {
  const match = findCatalogMatch(value, kind);
  return match ? catalogDisplayName(match, kind) : (englishNameFromAssetId(value) || cleanAssetId(value) || value || '-');
}

function catalogValue(entry, kind) {
  return kind === 'vehicle'
    ? (entry.vehicleId || entry.assetName || entry.AssetName || entry.id || '')
    : (entry.itemId || entry.runtimeId || entry.id || '');
}

function catalogIdFor(entry, kind) {
  return catalogValue(entry || {}, kind);
}

function shortCode(value, fallback = 'IT') {
  const words = String(value || fallback).replace(/[_-]+/g, ' ').trim().split(/\s+/).filter(Boolean);
  const code = words.length > 1 ? words.slice(0, 2).map(word => word[0]).join('') : String(words[0] || fallback).slice(0, 3);
  return code.toUpperCase();
}

const configLabels = {
  Enabled: 'Включено',
  RequiredPermission: 'Требуемое право',
  IncludeBangAliases: 'Также принимать !команды',
  Help: 'Помощь',
  Hello: 'Проверка связи',
  Language: 'Язык',
  SetHome: 'Установить дом',
  Home: 'Телепорт домой',
  Homes: 'Список домов',
  DeleteHome: 'Удалить дом',
  PrivateMessage: 'Личное сообщение',
  Reply: 'Ответить',
  PrivateMessageHistory: 'История личных сообщений',
  SectorScan: 'Скан сектора',
  FastTravel: 'Быстрое перемещение',
  BaseLoot: 'Сбор лута',
  Rent: 'Аренда транспорта',
  MoneyTransfer: 'Перевод денег',
  Allert1: 'Охрана базы: 7 дней',
  Allert2: 'Охрана базы: 14 дней',
  Allert3: 'Охрана базы: 30 дней',
  ItemUpgrade: 'Апгрейд предметов',
  Quest: 'Квесты',
  Streak: 'Серия убийств',
  Bounty: 'Bounty',
  HunterTop: 'Топ охотников',
  InventoryDelete: 'Удаление предмета',
  DiscordTest: 'Discord тест',
  ArmoryBack: 'Возврат Armory',
  Editor: 'Редактор',
  CooldownHours: 'Пауза между получениями, ч',
  SuccessMessage: 'Сообщение при успехе',
  SerializeClaimsGlobally: 'Выдавать по одному игроку за раз',
  InterItemDelayMs: 'Пауза между предметами, мс',
  Items: 'Предметы',
  ItemId: 'ID предмета',
  Quantity: 'Количество',
  DefaultAttributes: 'Атрибуты по умолчанию',
  Strength: 'Сила',
  Constitution: 'Телосложение',
  Dexterity: 'Ловкость',
  Intelligence: 'Интеллект',
  SkillPresets: 'Наборы навыков',
  Packs: 'Пакеты персонажа',
  Actions: 'Действия',
  Name: 'Название',
  Description: 'Описание',
  Level: 'Уровень',
  Experience: 'Опыт',
  TransferCooldownMinutes: 'Пауза между перемещениями, мин',
  RatePerMeter: 'Цена за метр',
  FixedFare: 'Фиксированная цена',
  TeleportDelaySeconds: 'Задержка телепорта, сек',
  TravelConfirmationSeconds: 'Время подтверждения, сек',
  CancelMoveDistance: 'Отмена при движении, см',
  SuccessArrivalDistance: 'Радиус успешного прибытия',
  Outposts: 'Маршруты',
  DisplayName: 'Название',
  CommandAlias: 'Команда',
  CenterZone: 'Центр зоны',
  ArrivalPoint: 'Точка прибытия',
  Price: 'Цена маршрута',
  MaxHomes: 'Лимит домов',
  DefaultMaxHomes: 'Домов обычному игроку',
  VipMaxHomes: 'Домов VIP-игроку',
  VipPermission: 'Право VIP',
  DefaultTier: 'Уровень VIP по умолчанию',
  DefaultDurationDays: 'Срок VIP по умолчанию, дней',
  ExtendExisting: 'Продлевать активный VIP',
  BasePermissions: 'Базовые VIP-права',
  TierPermissions: 'Права уровней VIP',
  Permissions: 'Права игрока',
  Features: 'VIP возможности',
  WelcomePack: 'VIP стартовый набор',
  DailyPack: 'VIP ежедневный набор',
  HomeSystem: 'VIP дома',
  SectorScan: 'VIP скан сектора',
  VehicleRental: 'VIP аренда транспорта',
  DiscountPercent: 'VIP скидка, %',
  Free: 'Бесплатно для VIP',
  SpawnCooldownSeconds: 'Кулдаун спавна VIP, сек',
  Wargm: 'VIP через Wargm',
  HomeCooldownSeconds: 'Кулдаун дома, сек',
  Vehicles: 'Транспорт',
  VipVehicles: 'VIP транспорт',
  Alias: 'Команда',
  AssetName: 'ID транспорта',
  PricePer10Minutes: 'Цена / 10 мин',
  InitialCharge: 'Стартовая цена',
  DefaultRentalMinutes: 'Время по умолчанию, мин',
  MinRentalMinutes: 'Минимальное время, мин',
  MaxRentalMinutes: 'Максимальное время, мин',
  DefaultMinutes: 'Время по умолчанию, мин',
  MinMinutes: 'Минимум минут',
  MaxMinutes: 'Максимум минут',
  ChargePenaltyOnMissingVehicle: 'Штрафовать за пропавший транспорт',
  DefaultMissingVehiclePenalty: 'Штраф по умолчанию',
  MissingVehiclePenalty: 'Штраф за продажу/потерю',
  WarningMinutesBeforeExpiry: 'Предупреждения до конца аренды, мин',
  ProjectId: 'ID проекта',
  ApiKey: 'Ключ доступа',
  WargmServerId: 'ID сервера Wargm',
  ShopId: 'ID магазина GameStores',
  StoreId: 'ID магазина GameStores',
  SecretKey: 'Ключ GameStores',
  ServerId: 'ID сервера GameStores',
  GameStoresServerId: 'ID сервера GameStores',
  PollIntervalSeconds: 'Интервал опроса, сек',
  DeliveryDelaySeconds: 'Задержка выдачи, сек',
  RetryDelaySeconds: 'Повтор через, сек',
  MaxDeliveryAttempts: 'Попыток выдачи',
  DeliveryFilter: 'Фильтр выдачи',
  RequireRecipientName: 'Требовать имя получателя',
  DeliverOnlyToOnlinePlayers: 'Выдавать только онлайн',
  AllowDirectItemIdDelivery: 'Разрешить item_id как SCUM ID',
  AnnounceBeforeDelivery: 'Сообщать перед выдачей',
  AnnouncementTemplate: 'Шаблон объявления',
  BroadcastDeliveries: 'Сообщать всем о выдаче',
  AllowUnsafeCommandDelivery: 'Разрешить командную выдачу',
  UnsafeCommandInterItemDelayMs: 'Пауза между предметами, мс',
  UnsafeCommandInterOperationCooldownSeconds: 'Пауза между операциями, сек',
  UnsafeCommandMaxItemsPerOperation: 'Макс. предметов за операцию',
  UnsafeCommandMaxQuantityPerItem: 'Макс. количество предмета',
  UseClaimInsteadOfSuccess: 'Использовать claim вместо success',
  Rules: 'Правила',
  MatchOfferId: 'ID предложения',
  MatchTitleContains: 'Название содержит',
  DeliveryMode: 'Режим выдачи',
  DeliveryLabel: 'Метка выдачи',
  VehicleAsset: 'ID транспорта',
  Amount: 'Сумма',
  SkillName: 'Навык',
  SkillLevel: 'Уровень навыка',
  SkillExperience: 'Опыт навыка',
  CommandTemplate: 'Шаблон команды',
  WorldEventClass: 'Класс world event',
  WorldEventClasses: 'Классы world event',
  ScheduleTimes: 'Время запуска (HH:mm)',
  TimesOfDay: 'Время запуска (HH:mm)',
  RunTimes: 'Время запуска (HH:mm)',
  At: 'Запуск в',
  IntervalMinutes: 'Интервал, мин',
  RunOnStartup: 'Запускать при старте',
  MaxRunsPerTick: 'Макс. задач за тик',
  PointGroup: 'Группа точек',
  PointCount: 'Точек за запуск',
  ItemSet: 'Набор предметов',
  MaxItemsPerRun: 'Макс. предметов за запуск',
  Points: 'Точки планировщика',
  ItemSets: 'Наборы предметов',
  ItemsText: 'Предметы набора',
  ScanCost: 'Цена скана',
  CooldownSeconds: 'Пауза между использованиями, с',
  IncludeSelf: 'Считать самого игрока',
  IncludePlayerNames: 'Показывать имена игроков',
  MaxListedNames: 'Макс. имён в ответе',
  EmptyMessage: 'Сообщение пустого сектора',
  NotEnoughMoneyMessage: 'Сообщение нехватки денег',
  CooldownMessage: 'Сообщение кулдауна',
  BroadcastThreshold: 'Порог объявления',
  HeroThreshold: 'Порог героя',
  MaxBoardEntries: 'Строк в таблице',
  LeaderKillRewardMode: 'Режим награды за лидера',
  LeaderKillRewardAmount: 'Сумма награды за лидера',
  LeaderKillRewardStartStreak: 'Серия для награды',
  LeaderKillRewardStepAmount: 'Рост награды за убийство',
  BroadcastLeaderKillReward: 'Объявлять награду за лидера',
  Prefix: 'Префикс сообщений',
  Source: 'Источник данных',
  UseRuntimeHooks: 'Использовать live-хуки',
  AnnounceSuicides: 'Показывать самоубийства',
  IncludeDistance: 'Показывать дистанцию',
  IncludeWeapon: 'Показывать оружие',
  FanoutToPlayers: 'Рассылать игрокам',
  TransportMode: 'Режим отправки',
  ServerLabel: 'Название сервера',
  GuildId: 'ID Discord-сервера',
  DefaultChannelId: 'Канал по умолчанию',
  PresenceChannelId: 'Канал входов/выходов',
  ChatChannelId: 'Канал чата',
  CombatChannelId: 'Канал боёв',
  SystemChannelId: 'Системный канал',
  BotToken: 'Токен Discord-бота',
  DefaultWebhookUrl: 'Webhook по умолчанию',
  PresenceWebhookUrl: 'Webhook входов/выходов',
  ChatWebhookUrl: 'Webhook чата',
  CombatWebhookUrl: 'Webhook боёв',
  SystemWebhookUrl: 'Webhook системы',
  Username: 'Имя бота',
  AvatarUrl: 'Аватар',
  NotifyOnLoad: 'Сообщать о загрузке',
  NotifyPlayerConnected: 'Игрок вошёл',
  NotifyPlayerDisconnected: 'Игрок вышел',
  NotifyPlayerRespawned: 'Игрок возродился',
  NotifyPlayerChat: 'Писать чат',
  NotifyPlayerKills: 'Писать убийства',
  NotifyPlayerDeaths: 'Писать смерти',
  IncludeSteamId: 'Показывать SteamID',
  IgnoreSlashCommands: 'Игнорировать slash-команды',
  IgnoredChatPrefixes: 'Игнорируемые префиксы чата',
  ForwardLocalChat: 'Пересылать локальный чат',
  ForwardGlobalChat: 'Пересылать глобальный чат',
  ForwardSquadChat: 'Пересылать чат отряда',
  ForwardAdminChat: 'Пересылать админ-чат',
  MinPostIntervalMs: 'Минимальная пауза, мс',
  MaxQueueLength: 'Макс. очередь',
  DuplicateWindowSeconds: 'Окно дублей, сек',
  UsePermission: 'Проверять право',
  AllowPermission: 'Право доступа',
  UseCooldown: 'Включить кулдаун',
  CooldownTimeSeconds: 'Пауза между использованиями, с',
  EnableLogging: 'Вести лог',
  EnableHistory: 'Хранить историю',
  BaseUrl: 'NVIDIA/OpenAI endpoint',
  Model: 'Модель',
  ApiKeyEnv: 'Env переменная ключа',
  ApiKeyDotEnvPath: 'Локальный .env файл',
  MinDelaySeconds: 'Мин. задержка, сек',
  MaxDelaySeconds: 'Макс. задержка, сек',
  StartupSilenceSeconds: 'Пауза после старта, сек',
  HttpTimeoutSeconds: 'HTTP timeout, сек',
  ChatChannel: 'Канал ответа',
  QuestionOnly: 'Только вопросы/помощь',
  IgnoreCommands: 'Игнорировать команды',
  SuppressIfAnyHumanReply: 'Молчать, если ответили',
  RequireSameChannelToCancel: 'Отмена только в том же канале',
  AnswerWhenMentioned: 'Отвечать при упоминании ника',
  GlobalCooldownSeconds: 'Общий кулдаун, сек',
  UsePerPlayerCooldown: 'Ограничивать частоту действий игрока',
  PerPlayerCooldownSeconds: 'Пауза для одного игрока, с',
  MinRepliesPerQuestion: 'Мин. ответов на вопрос',
  MaxRepliesPerQuestion: 'Макс. ответов на вопрос',
  ConversationStickinessSeconds: 'Память диалога, сек',
  PersonaMemoryMessages: 'Память ника, сообщений',
  MemoryMaxChars: 'Память: символов в строке',
  AmbientChatEnabled: 'Живой чат между никами',
  AmbientTopic: 'Тема живого чата',
  AmbientParticipantCount: 'Участников живого чата',
  AmbientMaxMessages: 'Сообщений в цепочке',
  AmbientMinIntervalSeconds: 'Мин. интервал живого чата',
  AmbientMaxIntervalSeconds: 'Макс. интервал живого чата',
  AmbientMinReplyDelaySeconds: 'Мин. задержка реплики',
  AmbientMaxReplyDelaySeconds: 'Макс. задержка реплики',
  AmbientQuietSecondsAfterHuman: 'Пауза после живого игрока',
  MaxPending: 'Макс. ожидающих вопросов',
  ReadLimit: 'Лимит чтения чата',
  ContextMessages: 'Сообщений контекста',
  MinMessageChars: 'Мин. символов',
  Temperature: 'Температура',
  TopP: 'Top-p',
  MaxTokens: 'Макс. токенов',
  MaxResponseChars: 'Макс. символов в чат',
  EnableThinking: 'Thinking NVIDIA',
  ReasoningEffort: 'Reasoning effort',
  ServerKnowledge: 'Памятка сервера',
  Channels: 'Слушать каналы',
  IgnoredPrefixes: 'Игнорируемые префиксы',
  TriggerWords: 'Триггеры вопросов',
  BlockedWords: 'Запрещённые слова',
  PersonaLines: 'Ники и характеры',
  Personas: 'Ники и стили'
};

const selectLabels = {
  Normal: 'Обычная валюта',
  Currency: 'Обычная валюта',
  SpawnItem: 'Предмет',
  Vehicle: 'Транспорт',
  CargoDropPlayer: 'Cargo drop',
  Vip: 'VIP',
  Money: 'Баланс',
  Gold: 'Золото',
  Fame: 'Очки славы',
  Attributes: 'Атрибуты',
  Skill: 'Навык',
  AllSkills: 'Все навыки',
  PlayerCommand: 'Команда игроку',
  ServerCommand: 'Команда серверу'
};

const FULL_SCUM_SKILLS = [
  { skill: 'Resistance', name: 'Resistance', category: 'Physical' },
  { skill: 'Brawling', name: 'Brawling', category: 'Combat' },
  { skill: 'Awareness', name: 'Awareness', category: 'Support' },
  { skill: 'Rifles', name: 'Rifles', category: 'Combat' },
  { skill: 'Sniping', name: 'Sniping', category: 'Combat' },
  { skill: 'Camouflage', name: 'Camouflage', category: 'Survival' },
  { skill: 'Survival', name: 'Survival', category: 'Survival' },
  { skill: 'Melee Weapons', name: 'Melee Weapons', category: 'Combat' },
  { skill: 'Handgun', name: 'Handgun', category: 'Combat' },
  { skill: 'Running', name: 'Running', category: 'Physical' },
  { skill: 'Endurance', name: 'Endurance', category: 'Physical' },
  { skill: 'Tactics', name: 'Tactics', category: 'Combat' },
  { skill: 'Cooking', name: 'Cooking', category: 'Survival' },
  { skill: 'Thievery', name: 'Thievery', category: 'Support' },
  { skill: 'Archery', name: 'Archery', category: 'Combat' },
  { skill: 'Driving', name: 'Driving', category: 'Vehicle' },
  { skill: 'Engineering', name: 'Engineering', category: 'Craft' },
  { skill: 'Demolition', name: 'Demolition', category: 'Craft' },
  { skill: 'Medical', name: 'Medical', category: 'Support' },
  { skill: 'Motorcycling', name: 'Motorcycling', category: 'Vehicle' },
  { skill: 'Stealth', name: 'Stealth', category: 'Physical' },
  { skill: 'Aviation', name: 'Aviation', category: 'Vehicle' },
  { skill: 'Farming', name: 'Farming', category: 'Survival' }
];

function mergeSkillCatalog(skills) {
  const rows = Array.isArray(skills) ? skills.slice() : [];
  const seen = new Set(rows.map(skill => String(skill.key || skill.skill || skill.name || '').toLowerCase().replace(/[\s_"'-]+/g, '')));
  for (const skill of FULL_SCUM_SKILLS) {
    const key = String(skill.skill || skill.name || '').toLowerCase().replace(/[\s_"'-]+/g, '');
    if (!seen.has(key)) {
      rows.push(skill);
      seen.add(key);
    }
  }
  return rows;
}

function isAllSkillsValue(value) {
  return ['allskills', 'allskill', 'fullskills', 'maxskills', 'всенавыки', 'все'].includes(
    String(value || '').trim().toLowerCase().replace(/[\s_"'.-]+/g, '')
  );
}

function skillOptionHtml(skill) {
  return `<option value="${escapeAttr(skill.key || skill.skill || skill.name || '')}">${escapeHtml(skill.name || skill.category || skill.key || '')}</option>`;
}

function configLabel(key) {
  if (Object.prototype.hasOwnProperty.call(configLabels, key)) return configLabels[key];
  const match = Object.keys(configLabels).find(labelKey => labelKey.toLowerCase() === String(key).toLowerCase());
  if (match) return configLabels[match];
  return humanConfigLabel(key);
}

const configWordLabels = {
  enabled: 'включено',
  enable: 'включить',
  disabled: 'выключено',
  name: 'название',
  title: 'название',
  description: 'описание',
  message: 'сообщение',
  success: 'успех',
  error: 'ошибка',
  warning: 'предупреждение',
  cooldown: 'кулдаун',
  delay: 'задержка',
  inter: 'между',
  interval: 'интервал',
  ms: 'мс',
  seconds: 'сек',
  second: 'сек',
  minutes: 'мин',
  minute: 'мин',
  hours: 'ч',
  hour: 'ч',
  max: 'макс.',
  min: 'мин.',
  default: 'по умолчанию',
  serialize: 'сохранять',
  globally: 'глобально',
  claim: 'получение',
  claims: 'получения',
  required: 'обязательно',
  permission: 'право',
  player: 'игрок',
  players: 'игроки',
  steam: 'Steam',
  steamid: 'SteamID',
  id: 'ID',
  api: 'API',
  key: 'ключ',
  token: 'токен',
  url: 'URL',
  http: 'HTTP',
  timeout: 'таймаут',
  webhook: 'Webhook',
  channel: 'канал',
  discord: 'Discord',
  server: 'сервер',
  source: 'источник',
  prefix: 'префикс',
  use: 'использовать',
  runtime: 'runtime',
  hook: 'хук',
  hooks: 'хуки',
  broadcast: 'объявлять',
  fanout: 'рассылка',
  duplicate: 'дубликат',
  window: 'окно',
  threshold: 'порог',
  board: 'таблица',
  entries: 'записи',
  entry: 'запись',
  hero: 'герой',
  leader: 'лидер',
  kill: 'убийство',
  kills: 'убийства',
  death: 'смерть',
  deaths: 'смерти',
  suicide: 'самоубийство',
  suicides: 'самоубийства',
  weapon: 'оружие',
  distance: 'дистанция',
  reward: 'награда',
  rewards: 'награды',
  item: 'предмет',
  items: 'предметы',
  vehicle: 'транспорт',
  vehicles: 'транспорт',
  amount: 'сумма',
  price: 'цена',
  cost: 'стоимость',
  money: 'деньги',
  gold: 'золото',
  skill: 'навык',
  skills: 'навыки',
  attributes: 'атрибуты',
  strength: 'сила',
  constitution: 'телосложение',
  dexterity: 'ловкость',
  intelligence: 'интеллект',
  command: 'команда',
  commands: 'команды',
  template: 'шаблон',
  queue: 'очередь',
  length: 'длина',
  limit: 'лимит',
  route: 'маршрут',
  routes: 'маршруты',
  point: 'точка',
  points: 'точки',
  home: 'дом',
  homes: 'дома',
  vip: 'VIP',
  rental: 'аренда',
  rent: 'аренда',
  penalty: 'штраф',
  missing: 'потеря',
  scan: 'скан',
  include: 'показывать',
  ignore: 'игнорировать',
  notify: 'уведомлять',
  forward: 'пересылать',
  filter: 'фильтр',
  mode: 'режим',
  type: 'тип',
  label: 'метка',
  count: 'количество',
  quantity: 'количество'
};

function humanConfigLabel(key) {
  const raw = String(key || '').trim();
  if (!raw) return '';
  const words = raw
    .replace(/\./g, ' ')
    .replace(/[_-]+/g, ' ')
    .replace(/([a-zа-я0-9])([A-ZА-Я])/g, '$1 $2')
    .split(/\s+/)
    .filter(Boolean);
  const translated = words.map(word => {
    const normalized = word.toLowerCase().replace(/[^a-zа-я0-9]/gi, '');
    return configWordLabels[normalized] || word;
  });
  return translated.join(' ').replace(/^./, letter => letter.toUpperCase());
}

function selectOptionLabel(value) {
  return selectLabels[value] || value;
}

function categorySymbol(entry, kind) {
  if (kind === 'vehicle') return 'CAR';
  const text = String(entry.category || entry.name || entry.itemId || '').toLowerCase();
  if (/weapon|rifle|pistol|shotgun|bow|melee/.test(text)) return 'WPN';
  if (/ammo|magazine|bullet|cartridge/.test(text)) return 'AMO';
  if (/food|drink|water|meat|fruit|vegetable/.test(text)) return 'FOD';
  if (/medical|bandage|pill|syringe|antibiotic/.test(text)) return 'MED';
  if (/clothing|jacket|pants|boots|helmet|vest/.test(text)) return 'EQP';
  if (/tool|repair|kit|lockpick/.test(text)) return 'TLS';
  return shortCode(entry.name || entry.itemId, 'IT');
}

function catalogIconHtml(entry, kind) {
  const url = getCatalogIconUrl(entry || {}, kind) || generatedCatalogIconUrl(entry || {}, kind);
  const symbol = categorySymbol(entry || {}, kind);
  if (url) {
    return `<span class="catalog-icon ${escapeAttr(kind)} has-image"><img src="${escapeAttr(url)}" alt="${escapeAttr(symbol)}" loading="lazy" /></span>`;
  }
  return `<span class="catalog-icon ${escapeAttr(kind)}">${escapeHtml(symbol)}</span>`;
}

function catalogTile(entry, kind) {
  const value = catalogValue(entry, kind);
  const name = catalogDisplayName(entry, kind);
  return `<button type="button" class="catalog-tile" data-catalog-kind="${escapeAttr(kind)}" data-catalog-value="${escapeAttr(value)}" data-catalog-name="${escapeAttr(name)}" data-catalog-category="${escapeAttr(entry.category || '')}" title="${escapeAttr(value)}">
    ${catalogIconHtml(entry, kind)}
    <span class="catalog-text"><b>${escapeHtml(name)}</b><small>${escapeHtml(value)}</small></span>
    <span class="catalog-category">${escapeHtml(entry.category || '')}</span>
  </button>`;
}

function playerInventoryKey(steamId, name, runtimeKey = '') {
  return steamId || (name ? `name:${name}` : (runtimeKey ? `runtime:${runtimeKey}` : 'selected'));
}

function inventorySlotLabel(row) {
  const kind = String(row.slotKind || '').toLowerCase();
  if (kind === 'hands') return 'В руках';
  if (kind === 'equipped') return 'Экипировка';
  if (kind === 'container') return 'Контейнер';
  if (kind === 'root') return 'Корень';
  return row.slot == null ? '-' : `Слот ${row.slot}`;
}

function renderInventoryNode(row, childrenByContainer, depth = 0, visited = new Set()) {
  const entityId = String(row.entityId || '');
  if (visited.has(entityId)) return '';
  visited.add(entityId);
  const itemId = row.itemId || cleanAssetId(row.itemClass || row.itemEntitySetup || '');
  const display = friendlyAssetName(itemId || row.itemClass || row.itemEntitySetup, 'item');
  const iconEntry = {
    itemId,
    name: display,
    runtimeId: row.runtimeId || row.itemClass || row.itemEntitySetup || '',
    classPath: row.itemClass || '',
    assetPath: row.itemEntitySetup || '',
    icon: row.icon || row.Icon || row.iconName || '',
    category: row.category || ''
  };
  const children = childrenByContainer.get(entityId) || [];
  const indent = Math.min(depth, 5) * 14;
  const deleteButton = entityId ? `<button type="button" class="mini-action danger inventory-delete-btn" data-runtime-mutation
        data-inventory-delete="${escapeAttr(entityId)}"
        data-inventory-item-id="${escapeAttr(itemId || '')}"
        data-inventory-class-path="${escapeAttr(row.itemClass || '')}"
        data-inventory-asset-path="${escapeAttr(row.itemEntitySetup || '')}">Удалить</button>` : '';
  return `<div class="inventory-node" style="--depth:${indent}px">
    <div class="inventory-node-main">
      ${catalogIconHtml(iconEntry, 'item')}
      <div><b>${escapeHtml(display)}</b><small>${escapeHtml(itemId || row.itemClass || '')}</small></div>
      <span class="inventory-chip">${escapeHtml(inventorySlotLabel(row))}</span>
      ${deleteButton}
    </div>
    ${children.length ? `<div class="inventory-children">${children.map(child => renderInventoryNode(child, childrenByContainer, depth + 1, new Set(visited))).join('')}</div>` : ''}
  </div>`;
}

function renderInventoryTree(rows) {
  const safeRows = Array.isArray(rows) ? rows : [];
  if (!safeRows.length) return '<div class="muted-line">Инвентарь пока не загружен.</div>';
  const playerEntityId = String(safeRows[0].playerEntityId || '');
  const byContainer = new Map();
  for (const row of safeRows) {
    const key = String(row.containerEntityId || '');
    if (!byContainer.has(key)) byContainer.set(key, []);
    byContainer.get(key).push(row);
  }
  const roots = byContainer.get(playerEntityId) || safeRows.filter(row => Number(row.depth || 0) === 0);
  return roots.length ? roots.map(row => renderInventoryNode(row, byContainer)).join('') : '<div class="muted-line">Корневые слоты не найдены.</div>';
}

function setMobileNavigation(open) {
  const side = document.querySelector('.side');
  if (!side || !els.mobileNavToggle) return;
  const expanded = Boolean(open);
  side.classList.toggle('nav-open', expanded);
  els.mobileNavToggle.setAttribute('aria-expanded', expanded ? 'true' : 'false');
  els.mobileNavToggle.setAttribute('aria-label', expanded ? 'Закрыть меню' : 'Открыть меню');
  els.mobileNavToggle.title = expanded ? 'Закрыть меню' : 'Меню';
}

// Technical screens remain in the code for support, not in daily navigation.
const PANEL_PALETTE_EXTRA_PAGES = [];

function commandPaletteEntries() {
  const navEntries = Array.from(document.querySelectorAll('.nav-item[data-page]')).map(button => ({
    page: button.dataset.page,
    title: (button.textContent || '').replace(/\s+/g, ' ').trim(),
    hint: button.dataset.purpose || 'Открыть раздел',
    keywords: `${button.dataset.page} ${button.textContent || ''} ${button.dataset.keywords || ''}`
  }));
  const seen = new Set();
  const pages = [...navEntries, ...PANEL_PALETTE_EXTRA_PAGES].filter(entry => {
    if (!entry.page || seen.has(entry.page)) return false;
    seen.add(entry.page);
    return true;
  });
  const modules = Array.isArray(state.modules) ? state.modules : [];
  const moduleEntries = modules.map(module => {
    const key = String(module && (module.key || module.Key || module.id || module.Id || '')).trim();
    const title = String(module && (module.name || module.Name || module.title || module.Title || key)).trim();
    return key ? {
      page: 'modules',
      moduleKey: key,
      title,
      hint: 'Модули → ' + (typeof operatorModuleInfo === 'function' ? operatorModuleInfo(key).label : 'Настройки'),
      keywords: `${key} ${title} plugin плагин модуль ${typeof operatorModuleInfo === 'function' ? operatorModuleInfo(key).search : ''}`
    } : null;
  }).filter(Boolean);
  return [...pages, ...moduleEntries];
}

function closeCommandPalette() {
  state.commandPaletteOpen = false;
  state.commandPaletteQuery = '';
  state.commandPaletteIndex = 0;
  state.commandPaletteResults = [];
  if (els.commandPalette) {
    els.commandPalette.classList.add('hidden');
    els.commandPalette.setAttribute('aria-hidden', 'true');
  }
}

function renderCommandPalette() {
  if (!els.commandPaletteResults) return;
  const query = String(state.commandPaletteQuery || '').trim().toLowerCase();
  const entries = commandPaletteEntries();
  const results = entries.filter(entry => !query || `${entry.title} ${entry.hint} ${entry.keywords}`.toLowerCase().includes(query)).slice(0, 24);
  state.commandPaletteResults = results;
  if (state.commandPaletteIndex >= results.length) state.commandPaletteIndex = Math.max(0, results.length - 1);
  if (!results.length) {
    els.commandPaletteResults.innerHTML = '<div class="command-palette-empty">Ничего не найдено. Попробуйте название задачи: аренда, награды, баланс, расписание.</div>';
    return;
  }
  els.commandPaletteResults.innerHTML = results.map((entry, index) => `<button type="button" class="command-palette-result ${index === state.commandPaletteIndex ? 'active' : ''}" data-palette-index="${index}" role="option" aria-selected="${index === state.commandPaletteIndex ? 'true' : 'false'}"><span class="command-palette-result-icon">${entry.moduleKey ? '□' : '›'}</span><span><b>${escapeHtml(entry.title)}</b><small>${escapeHtml(entry.hint)}</small></span></button>`).join('');
}

function openCommandPalette() {
  if (!state.panelUnlocked || !els.commandPalette) return;
  state.commandPaletteOpen = true;
  state.commandPaletteQuery = '';
  state.commandPaletteIndex = 0;
  els.commandPalette.classList.remove('hidden');
  els.commandPalette.setAttribute('aria-hidden', 'false');
  renderCommandPalette();
  window.requestAnimationFrame(() => {
    if (els.commandPaletteInput) els.commandPaletteInput.focus();
  });
}

function activateCommandPaletteEntry(entry) {
  if (!entry) return;
  if (entry.moduleKey) selectModuleKey(entry.moduleKey);
  closeCommandPalette();
  setPage(entry.page);
}

function setPage(page, refresh = true) {
  if (page !== 'map') window.MidwayWorkspace?.closeMapProfile?.();
  if (page === 'economy') {
    page = 'players';
    toast('Отдельная экономика отключена. Баланс меняется из карточки игрока.');
  }
  if (!document.getElementById(`page-${page}`)) {
    toast('Этот раздел недоступен.');
    return;
  }
  state.page = page;
  updateRefreshMeta(page);
  document.querySelectorAll('.nav-item').forEach(btn => {
    const active = btn.dataset.page === page;
    btn.classList.toggle('active', active);
    if (active) btn.setAttribute('aria-current', 'page');
    else btn.removeAttribute('aria-current');
  });
  document.querySelectorAll('.page').forEach(section => {
    const active = section.id === `page-${page}`;
    section.classList.toggle('active', active);
    // The map used to carry a static `hidden` attribute while it was disabled.
    // Keep the page state accessible and make navigation work for both the
    // normal panel and the API-key-gated panel shell.
    section.hidden = !active;
    section.setAttribute('aria-hidden', active ? 'false' : 'true');
  });
  const title = t(`pages.${page}`, page);
  els.pageTitle.textContent = title;
  els.crumb.textContent = t('platform', 'Платформа');
  const description = document.getElementById('pageDescription');
  if (description) description.textContent = ({
    servers: 'Состояние сервера и переход к ежедневным задачам.',
    players: 'Поиск по имени или SteamID. Действия доступны в профиле игрока.',
    modules: 'Выберите модуль, измените параметры и сохраните настройки.',
    chat: 'История сообщений и общение с игроками.',
    tasks: 'Планируйте события и проверяйте результаты запусков.',
    settings: 'Файлы настроек SCUM. Правила аренды, наград и команд находятся в «Модулях».',
    audit: 'Действия администраторов и события сервера.',
    'item-trail': 'Покупки WarGM и местоположение предметов по снимкам этого сервера.',
    kills: 'События убийств, участники и обстоятельства.',
    statistics: 'Показатели игроков и история активности.',
    squads: 'Состав отрядов и поиск участников.',
    world: 'Базы, транспорт и объекты сервера.',
    console: 'Команды сервера с историей выполнения.',
    map: 'Игроки и объекты в игровом мире.'
  })[page] || '';
  if (window.matchMedia('(max-width: 1180px)').matches) setMobileNavigation(false);
  if (page === 'settings') queueServerConfigResize();
  window.MidwayPanelViewState?.changed();
  window.dispatchEvent(new CustomEvent('scumned:panel-viewchange', { detail: { page } }));
  // Reuse fresh tab data without discarding an editor draft on navigation.
  // Explicit refresh and regular polling keep their existing behavior.
  if (refresh && (!moduleReadContextMatches(state.pageRefreshContexts?.[page]) || !state.pageLastRefreshedAt[page] || Date.now() - state.pageLastRefreshedAt[page] > 15000)) refreshCurrent({ selectedOnly: page === 'modules' });
  else if (page === 'modules') state.readSelectedModule?.();
}

function updateRefreshMeta(page = state.page, text = '') {
  if (!els.refreshMeta) return;
  const value = String(text || '').trim();
  if (value) {
    els.refreshMeta.textContent = value;
    return;
  }
  const last = Number(state.pageLastRefreshedAt[page] || 0);
  els.refreshMeta.textContent = last
    ? `Обновлено ${formatShortDateTime(new Date(last).toISOString())}`
    : 'Ещё не обновлялось';
  els.refreshMeta.dataset.state = last ? 'ready' : 'idle';
}

function setServiceTab(tab) {
  state.serviceTab = tab || 'player';
  document.querySelectorAll('[data-service-tab]').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.serviceTab === state.serviceTab);
  });
  document.querySelectorAll('[data-service-section]').forEach(section => {
    section.hidden = section.dataset.serviceSection !== state.serviceTab;
  });
}

function setEconomyTab(tab) {
  state.economyTab = tab || 'overview';
  document.querySelectorAll('[data-economy-tab]').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.economyTab === state.economyTab);
  });
  document.querySelectorAll('[data-economy-section]').forEach(section => {
    section.hidden = section.dataset.economySection !== state.economyTab;
  });
}

function statusOnlinePlayerCount(status) {
  const counters = status && status.performance && status.performance.counters;
  const raw = counters && (counters.P ?? counters.p ?? counters.players ?? counters.playerCount);
  const count = Number(raw);
  return Number.isFinite(count) && count >= 0 ? Math.trunc(count) : null;
}

function displayedOnlinePlayerCount(status) {
  const cachedCount = Array.isArray(state.players) ? state.players.length : 0;
  const cacheAgeMs = Date.now() - Number(state.playersLastRefreshedAt || 0);
  if (state.playersLastRefreshedAt && cacheAgeMs < 15000) return cachedCount;
  const statusCount = statusOnlinePlayerCount(status);
  return statusCount == null ? cachedCount : statusCount;
}

// Share the two reads only within this refresh. Each view handles failures
// independently. A later refresh always requests fresh data.
function panelOverviewReads() {
  return { status: api('/api/status'), matrix: api('/api/health-matrix') };
}

function refreshStatus(reads) {
  if (state.statusRefreshInFlight) return state.statusRefreshInFlight;
  state.statusRefreshInFlight = (async () => {
  const source = reads || panelOverviewReads();
  const [status, matrix] = await Promise.all([
    source.status,
    source.matrix.catch(() => null)
  ]);
  state.lastStatus = status;
  state.healthMatrix = matrix || {};
  const bridge = status && status.bridge && typeof status.bridge === 'object' ? status.bridge : {};
  const database = status && status.database && typeof status.database === 'object' ? status.database : {};
  const logs = status && status.logs && typeof status.logs === 'object' ? status.logs : {};
  const bridgeOnline = bridge.online === true;
  const gameThread = status.gameThread || status.serverRuntime || null;
  const runtimeHealthKnown = !!(gameThread && typeof gameThread === 'object' &&
    Object.prototype.hasOwnProperty.call(gameThread, 'healthy'));
  const runtimeHealthy = runtimeHealthKnown && gameThread.healthy === true && gameThread.serverLikelyStalled !== true;
  const playerCount = displayedOnlinePlayerCount(status);
  const diagnosticsProblem = detectDiagnosticsProblem(status, bridgeOnline, gameThread);
  updateDiagnosticSupport(status, diagnosticsProblem);
  els.bridgePill.textContent = !bridgeOnline ? 'Нет связи с сервером' : runtimeHealthy ? 'Сервер работает' : 'Состояние игры не подтверждено';
  els.bridgePill.className = `pill ${bridgeOnline && runtimeHealthy ? 'good' : bridgeOnline ? 'warn' : 'bad'}`;
  if (els.playersPill) els.playersPill.textContent = `${t('players', 'игроки')}: ${runtimeHealthKnown && !runtimeHealthy ? 'не подтверждено' : playerCount}`;
  if (els.dashboardServerName) els.dashboardServerName.textContent = status.server || 'SCUM NEDJIN';
  if (els.dashboardStatusText) {
    const statusLabel = !bridgeOnline ? t('noConnection', 'нет связи') :
      runtimeHealthKnown && !runtimeHealthy ? 'игровой поток не подтверждён' : `${t('online', 'в сети')} (${playerCount})`;
    els.dashboardStatusText.textContent = statusLabel;
    els.dashboardStatusText.className = bridgeOnline && runtimeHealthy ? 'dashboard-online' : 'dashboard-offline';
  }
  if (els.serverStatusDot) els.serverStatusDot.classList.toggle('online', !!bridgeOnline && runtimeHealthy);
  if (els.serverStatusText) els.serverStatusText.textContent = !bridgeOnline ? t('offline', 'не в сети') :
    runtimeHealthKnown && !runtimeHealthy ? 'игровой поток не подтверждён' : t('online', 'в сети');
  const bridgeAge = Number(bridge.heartbeatAgeSeconds);
  const bridgeTransport = bridge.transport || bridge.transportKind || 'локальный file bridge';
  const command = matrix && (matrix.commandChannel || matrix.serverCommand) || {};
  const commandAvailability = String(command.availability || 'unknown');
  const commandLabel = commandAvailability === 'configured_not_probed'
    ? 'настроен, не проверен'
    : commandAvailability.replaceAll('_', ' ');
  if (els.dashboardBridgeMeta) {
    const heartbeat = Number.isFinite(bridgeAge) ? `heartbeat ${bridgeAge.toFixed(1)}s` : 'heartbeat неизвестен';
    els.dashboardBridgeMeta.textContent = `Канал: ${bridgeTransport} · ${heartbeat} · команды: ${commandLabel}`;
  }
  const perf = status.performance || {};
  const cards = [
    ['Игроки в сети', runtimeHealthy ? playerCount : '—', runtimeHealthy ? 'Сейчас на сервере' : 'Ожидаем подтверждение от игры', runtimeHealthy ? 'good' : 'warn'],
    ['Состояние сервера', !bridgeOnline ? 'Нет связи' : runtimeHealthy ? 'Работает' : 'Проверка',
      !bridgeOnline ? 'Не удалось получить свежий ответ' : runtimeHealthy ? 'Игра отвечает, данные обновляются' : 'Панель доступна, состояние игры ещё не подтверждено', runtimeHealthy ? 'good' : 'warn'],
    ['Производительность', perf.online && Number.isFinite(Number(perf.fps)) ? `${Number(perf.fps).toFixed(1)} FPS` : '—',
      perf.online ? (runtimeHealthy && playerCount === 0 ? 'Игроков нет · минимальная частота пустого сервера' : 'FPS сервера по последнему замеру SCUM.log') : 'Измерение пока недоступно',
      perf.online && playerCount > 0 && Number(perf.maxFrameMs) >= 200 ? 'warn' : 'neutral'],
    ['Данные мира', database.online === true ? 'Доступны' : 'Ожидание',
      database.online === true ? 'Базы, транспорт и профили игроков' : 'Данные ещё не получены', database.online === true ? 'good' : 'warn']
  ];
  els.statusGrid.innerHTML = cards.map(([name, value, note, kind]) => `
    <article class="metric ${kind}">
      <span>${escapeHtml(name)}</span>
      <b>${escapeHtml(value)}</b>
      <span>${escapeHtml(note || '')}</span>
    </article>`).join('');
  })().finally(() => {
    state.statusRefreshInFlight = null;
  });
  return state.statusRefreshInFlight;
}

async function refreshServers() {
  const servers = await api('/api/servers').catch(() => []);
  state.servers = Array.isArray(servers) ? servers : [];
  const panelBase = state.apiBase || window.location.origin;
  const panelUrl = (() => {
    try { return new URL(panelBase); } catch (_) { return new URL(window.location.origin); }
  })();
  const isLoopbackPanel = panelUrl.hostname === '127.0.0.1' || panelUrl.hostname === 'localhost' || panelUrl.hostname === '::1';
  const formatGameEndpoint = server => {
    const host = server.gameHost || server.publicHost || server.host || server.address || (isLoopbackPanel ? '127.0.0.1' : panelUrl.hostname);
    const port = server.gamePort || server.serverPort || server.game_port || server.port || (isLoopbackPanel ? '7777' : '');
    return port ? `${host}:${port}` : host;
  };
  if (els.serverSelect) {
    els.serverSelect.innerHTML = state.servers.length
      ? state.servers.map(server => `<option value="${escapeAttr(server.id || server.name || '')}">${escapeHtml(serverDisplayName(server))}</option>`).join('')
      : '<option value="">SCUM сервер</option>';
  }
  if (els.serverList) {
    els.serverList.innerHTML = state.servers.length ? state.servers.map(server => `<article class="server-card">
      <div class="server-card-head">
        <b>${escapeHtml(serverDisplayName(server))}</b>
      </div>
      <div class="server-kv">
        <span>Игровой сервер</span><b>${escapeHtml(formatGameEndpoint(server))}</b>
      </div>
      <div class="button-row">
        <button class="btn" data-server-action="players">Игроки</button>
        <button class="btn" data-server-action="map">Открыть карту</button>
        <button class="btn" data-server-action="modules">Модули</button>
      </div>
    </article>`).join('') : `<article class="server-card">
      <div class="server-card-head"><b>Сведения о сервере ещё не получены</b></div>
      <p class="hint">Обнови страницу через несколько секунд. Состояние игры показано выше.</p>
    </article>`;
  }
}

function serverDisplayName(server) {
  return server && (server.name || server.server || server.serverName) || 'SCUM сервер';
}

function serverAvailabilityBadge(server) {
  const availability = String(server && server.availability || '').trim().toLowerCase();
  if (availability === 'ready') return '<span class="pill good">подтверждён</span>';
  if (availability === 'offline' || (server && server.online === false)) return '<span class="pill bad">не подтверждён</span>';
  return '<span class="pill warn">статус неизвестен</span>';
}

async function refreshServerControlStatus() {
  if (!els.serverControlStatus) return;
  const status = await api('/api/server-control/status').catch(err => ({ configured: false, error: err && err.message ? err.message : String(err) }));
  const configured = !!(status && status.configured);
  els.serverControlStatus.textContent = configured ? 'Управление доступно' : 'Управление через хостинг недоступно';
  els.serverControlStatus.className = `pill ${configured ? 'good' : 'warn'}`;
  for (const btn of document.querySelectorAll('[data-server-control-action]')) {
    if (!btn.dataset.originalTitle) btn.dataset.originalTitle = btn.title || '';
    btn.disabled = !configured;
    btn.title = configured
      ? btn.dataset.originalTitle
      : 'Запуск и остановка доступны в личном кабинете хостинга; подключение к нему пока не настроено.';
  }
}

async function runServerControlAction(action) {
  const clean = String(action || '').trim().toLowerCase();
  if (!clean) return;
  const confirmText = clean === 'stop'
    ? 'Остановить сервер? Если панель работает внутри SCUMServer.exe, после остановки она станет недоступна.'
    : clean === 'restart'
      ? 'Перезапустить сервер через панель хостинга?'
      : 'Запустить сервер через панель хостинга?';
  if (!window.confirm(confirmText)) return;
  await showActionResult(els.serverControlResult, () => api('/api/server-control', {
    method: 'POST',
    body: JSON.stringify({ action: clean })
  }));
}

function renderServerConfigList() {
  if (!els.serverConfigList) return;
  const files = Array.isArray(state.serverConfigs) ? state.serverConfigs : [];
  els.serverConfigList.innerHTML = files.length ? files.map(file => {
    const name = file.name || '';
    const active = name && name === state.selectedServerConfig;
    const exists = file.exists !== false;
    return `<button class="server-config-item ${active ? 'active' : ''}" type="button" data-server-config="${escapeAttr(name)}" aria-current="${active ? 'true' : 'false'}" ${state.serverConfigSaving ? 'disabled' : ''}>
      <span>${escapeHtml(name || 'config')}</span>
      <small>${exists ? `${escapeHtml(file.type || '')} · ${Number(file.sizeBytes || 0)} B` : 'файл отсутствует'}</small>
    </button>`;
  }).join('') : '<div class="empty">SCUM config файлы не найдены.</div>';
}

function resizeServerConfigContent() {
  const input = els.serverConfigContent;
  if (!input) return;
  if (state.page === 'settings') {
    const height = Math.max(280, Math.min(state.serverConfigExpanded ? 720 : 480, window.innerHeight - (state.serverConfigExpanded ? 280 : 480)));
    input.style.setProperty('height', `${height}px`, 'important');
    return;
  }
  input.style.setProperty('height', 'auto', 'important');
  const narrow = typeof window.matchMedia === 'function' && window.matchMedia('(max-width: 760px)').matches;
  const minHeight = narrow ? 380 : 560;
  const height = Math.max(minHeight, Math.ceil(input.scrollHeight || 0) + 8);
  input.style.setProperty('height', `${height}px`, 'important');
}

function queueServerConfigResize() {
  if (typeof window.requestAnimationFrame === 'function') {
    window.requestAnimationFrame(resizeServerConfigContent);
    return;
  }
  setTimeout(resizeServerConfigContent, 0);
}

function sameServerConfigName(left, right) {
  return String(left || '').trim().toLowerCase() === String(right || '').trim().toLowerCase();
}

function serverConfigRevision(value) {
  return typeof value === 'string' && /^[a-f0-9]{64}$/i.test(value) ? value.toLowerCase() : '';
}

function serverConfigEditorText(value) {
  // The browser normalizes textarea line breaks, unlike the exact file revision.
  return String(value ?? '').replace(/\r\n?/g, '\n');
}

function serverConfigTextForSave(value, baseline) {
  const text = serverConfigEditorText(value);
  if (typeof baseline === 'string' && text === serverConfigEditorText(baseline)) return baseline;
  // Keep the existing Windows line-ending convention when it is unambiguous.
  return typeof baseline === 'string' && baseline.includes('\r\n') && !/(^|[^\r])\n|\r(?!\n)/.test(baseline)
    ? text.replace(/\n/g, '\r\n') : text;
}

function serverConfigHasDraft() {
  if (!els.serverConfigContent) return false;
  return state.serverConfigLoadedContent !== null
    ? serverConfigEditorText(els.serverConfigContent.value) !== serverConfigEditorText(state.serverConfigLoadedContent)
    : Boolean(state.serverConfigDraftDirty);
}

function updateServerConfigSaveState() {
  if (!els.serverConfigSave) return;
  const name = String(state.selectedServerConfig || '').trim();
  const content = els.serverConfigContent ? String(els.serverConfigContent.value || '') : '';
  const loadedForSelection = name.length > 0 && sameServerConfigName(state.serverConfigLoadedName, name);
  const nonEmptyContent = content.trim().length > 0;
  const hasRevision = Boolean(serverConfigRevision(state.serverConfigLoadedRevision));
  const disabled = state.serverConfigSaving || state.serverConfigLoading || !loadedForSelection || !nonEmptyContent || !hasRevision;
  els.serverConfigSave.disabled = disabled;
  els.serverConfigSave.textContent = state.serverConfigSaving ? 'Сохранение…' : 'Сохранить файл';
  if (els.serverConfigContent) els.serverConfigContent.readOnly = state.serverConfigLoading || state.serverConfigSaving || (loadedForSelection && !hasRevision);
  if (els.serverConfigReload) els.serverConfigReload.disabled = state.serverConfigLoading || state.serverConfigSaving;
  if (els.serverConfigRefresh) els.serverConfigRefresh.disabled = state.serverConfigSaving;
  if (els.serverConfigList) els.serverConfigList.querySelectorAll('button').forEach(button => { button.disabled = state.serverConfigSaving; });
  els.serverConfigSave.title = state.serverConfigSaving ? 'Дождитесь подтверждения сохранения.' : state.serverConfigLoading
    ? 'Дождитесь завершения чтения выбранного конфига.'
    : !loadedForSelection
      ? 'Сначала успешно загрузите выбранный конфиг.'
      : !nonEmptyContent
        ? 'Пустой конфиг нельзя сохранить через панель.'
        : !hasRevision ? 'Серверная часть не поддерживает безопасное сохранение. Доступно только чтение.' : '';
}

async function refreshServerConfigs() {
  if (!els.serverConfigList) return;
  if (state.serverConfigSaving) return;
  let data;
  try {
    data = await api('/api/server-configs');
    if (!data || !Array.isArray(data.files)) throw new Error('Сервер не вернул список конфигов.');
  } catch (err) {
    showResult(els.serverConfigResult, 'Не удалось обновить список конфигов. Текущий текст сохранён в редакторе.');
    throw err;
  }
  state.serverConfigs = data.files;
  if (!state.selectedServerConfig && state.serverConfigs.length) {
    const preferred = state.serverConfigs.find(file => String(file.name || '').toLowerCase() === 'serversettings.ini') || state.serverConfigs[0];
    state.selectedServerConfig = preferred.name || '';
  }
  renderServerConfigList();
  updateServerConfigSaveState();
  if (state.selectedServerConfig && els.serverConfigContent && !els.serverConfigContent.value && !state.serverConfigLoadedName) {
    await loadServerConfig(state.selectedServerConfig);
  }
}

async function loadServerConfig(name) {
  if (state.serverConfigSaving) return;
  const clean = String(name || state.selectedServerConfig || '').trim();
  if (!clean) return;
  if (serverConfigHasDraft() &&
      !window.confirm('В редакторе есть несохранённые изменения. Отбросить их и загрузить конфиг?')) return;
  const requestVersion = ++state.serverConfigLoadVersion;
  state.selectedServerConfig = clean;
  state.serverConfigLoading = true;
  state.serverConfigLoadedName = '';
  state.serverConfigLoadedContent = null;
  state.serverConfigLoadedRevision = '';
  state.serverConfigDraftDirty = false;
  if (els.serverConfigContent) els.serverConfigContent.value = '';
  showResult(els.serverConfigResult, `Загружаю ${clean}…`);
  if (els.serverConfigTitle) els.serverConfigTitle.textContent = clean;
  renderServerConfigList();
  updateServerConfigSaveState();
  try {
    const data = await api(`/api/server-config?name=${encodeURIComponent(clean)}`);
    if (requestVersion !== state.serverConfigLoadVersion || !sameServerConfigName(state.selectedServerConfig, clean)) return;
    if (!data || !sameServerConfigName(data.name, clean) || typeof data.content !== 'string') {
      throw new Error('Ответ сервера не соответствует выбранному конфигу.');
    }
    const loadedName = data.name;
    const content = data.content;
    state.selectedServerConfig = loadedName;
    state.serverConfigLoadedName = loadedName;
    state.serverConfigLoadedContent = content;
    state.serverConfigLoadedRevision = serverConfigRevision(data.contentSha256);
    if (els.serverConfigTitle) els.serverConfigTitle.textContent = loadedName;
    if (els.serverConfigContent) els.serverConfigContent.value = content;
    queueServerConfigResize();
    showResult(els.serverConfigResult, state.serverConfigLoadedRevision
      ? `Загружен ${loadedName}. Изменения применятся после рестарта.`
      : 'Конфиг открыт только для чтения: серверная часть пока не поддерживает защиту от перезаписи чужих изменений.');
    renderServerConfigList();
  } catch (err) {
    if (requestVersion === state.serverConfigLoadVersion) {
      state.serverConfigLoadedName = '';
      state.serverConfigLoadedContent = null;
      showResult(els.serverConfigResult, 'Конфиг не загружен. Сохранение недоступно — повторите чтение.');
    }
    throw err;
  } finally {
    if (requestVersion === state.serverConfigLoadVersion) {
      state.serverConfigLoading = false;
      updateServerConfigSaveState();
    }
  }
}

async function saveServerConfig() {
  if (state.serverConfigSaving) return;
  const name = String(state.selectedServerConfig || '').trim();
  if (!name) {
    showResult(els.serverConfigResult, 'Выберите файл из списка.');
    return;
  }
  if (state.serverConfigLoading || !sameServerConfigName(state.serverConfigLoadedName, name) || state.serverConfigLoadedContent === null) {
    showResult(els.serverConfigResult, 'Сохранение заблокировано: сначала успешно загрузите выбранный конфиг.');
    updateServerConfigSaveState();
    return;
  }
  const expectedSha256 = serverConfigRevision(state.serverConfigLoadedRevision);
  if (!expectedSha256) {
    showResult(els.serverConfigResult, 'Сохранение недоступно: обновите серверную часть вместе с панелью. Сейчас доступно только чтение.');
    updateServerConfigSaveState();
    return;
  }
  const content = serverConfigTextForSave(els.serverConfigContent ? els.serverConfigContent.value : '', state.serverConfigLoadedContent);
  if (!content.trim()) {
    showResult(els.serverConfigResult, 'Пустой конфиг не сохранён: это защищает текущие настройки сервера.');
    updateServerConfigSaveState();
    return;
  }
  if (/\.json$/i.test(name)) {
    try {
      const parsed = JSON.parse(content.replace(/^\uFEFF/, ''));
      if (parsed === null || typeof parsed !== 'object') throw new Error('root');
    } catch (_) {
      showResult(els.serverConfigResult, 'JSON содержит ошибку. Исправьте его перед сохранением; в корне должен быть объект или массив. На сервер ничего не отправлено.');
      return;
    }
  }
  const requestBody = JSON.stringify({ name, content, expectedSha256 });
  // Native HTTP currently caps the complete request at 1 MiB. Reserve room
  // for headers, and count encoded JSON bytes (including escapes), not chars.
  if (new TextEncoder().encode(requestBody).byteLength > 1000000) {
    showResult(els.serverConfigResult, 'Конфиг слишком большой для сохранения через текущий HTTP-канал (лимит запроса 1 МБ). На сервер ничего не отправлено; текст оставлен в редакторе.');
    return;
  }
  const baseline = state.serverConfigLoadedContent;
  state.serverConfigDraftDirty = serverConfigHasDraft();
  state.serverConfigSaving = true;
  updateServerConfigSaveState();
  let dispatched = false;
  let savePhase = 'precheck';
  try {
    showResult(els.serverConfigResult, 'Проверяю актуальность конфига...');
    const current = await api(`/api/server-config?name=${encodeURIComponent(name)}`);
    if (!current || typeof current.name !== 'string' || typeof current.content !== 'string') {
      throw new Error('Сервер не подтвердил актуальное содержимое конфига.');
    }
    const currentName = current.name;
    const currentContent = current.content;
    if (!sameServerConfigName(currentName, name) || currentContent !== baseline || serverConfigRevision(current.contentSha256) !== expectedSha256) {
      state.serverConfigLoadedName = '';
      state.serverConfigLoadedContent = null;
      state.serverConfigLoadedRevision = '';
      showResult(els.serverConfigResult, 'Сохранение отменено: конфиг изменился после загрузки. Перечитайте его и повторите правку вручную.');
      return;
    }
    showResult(els.serverConfigResult, 'Сохраняю...');
    dispatched = true;
    savePhase = 'post';
    const saved = await api('/api/server-config', {
      method: 'POST',
      body: requestBody
    });
    savePhase = 'readback';
    if (!saved || saved.saved !== true || !sameServerConfigName(saved.name, name)) {
      throw new Error('Сервер не подтвердил сохранение выбранного файла.');
    }
    const readback = await api(`/api/server-config?name=${encodeURIComponent(name)}`);
    if (!readback || !sameServerConfigName(readback.name, name) || readback.content !== content || !serverConfigRevision(readback.contentSha256)) {
      throw new Error('Повторное чтение не подтвердило сохранённый текст.');
    }
    state.serverConfigLoadedName = name;
    state.serverConfigLoadedContent = content;
    state.serverConfigLoadedRevision = serverConfigRevision(readback.contentSha256);
    state.serverConfigDraftDirty = false;
    showResult(els.serverConfigResult, `${name} сохранён и проверен повторным чтением. Сервер не перезапускался. Большинство настроек вступит в силу после рестарта.${saved.backup ? ' Резервная копия создана.' : ''}`);
  } catch (err) {
    const rejection = err && err.commandResult;
    const knownRejection = savePhase === 'post' && rejection && rejection.saved === false &&
      ['revision_conflict', 'revision_required', 'invalid_request', 'invalid_json'].includes(rejection.code);
    const verifiedRecovery = savePhase === 'post' && rejection && rejection.saved === false &&
      rejection.code === 'write_failed_restored' && rejection.restored === true && rejection.baselinePresent === true &&
      rejection.backupVerified === true && serverConfigRevision(rejection.currentSha256) === expectedSha256;
    if (knownRejection && rejection.code !== 'revision_conflict') {
      showResult(els.serverConfigResult, 'Сервер отклонил сохранение без записи. Проверьте формат конфига и совместимость панели; черновик сохранён.');
      return;
    }
    if (dispatched) {
      state.serverConfigLoadedName = '';
      state.serverConfigLoadedContent = null;
      state.serverConfigLoadedRevision = '';
    }
    showResult(els.serverConfigResult, verifiedRecovery
      ? 'Сохранение не удалось. Сервер подтвердил восстановление исходного конфига из резервной копии. Черновик оставлен в редакторе; перечитайте файл перед повторной правкой.'
      : knownRejection
      ? 'Сохранение отменено: конфиг изменился у другого администратора. Черновик сохранён; перечитайте файл перед повторной правкой.'
      : dispatched
      ? 'Сохранение не подтверждено. Изменения могли попасть на сервер: перечитайте файл перед новой попыткой. Текст оставлен в редакторе.'
      : `Сохранение не выполнено: ${err && err.message ? err.message : String(err)}`);
  } finally {
    state.serverConfigSaving = false;
    updateServerConfigSaveState();
  }
}

function setServerConfigExpanded(expanded) {
  state.serverConfigExpanded = Boolean(expanded);
  if (els.serverConfigPanel) els.serverConfigPanel.classList.toggle('expanded', state.serverConfigExpanded);
  if (els.serverConfigExpand) {
    els.serverConfigExpand.textContent = state.serverConfigExpanded ? '↙' : '⛶';
    els.serverConfigExpand.title = state.serverConfigExpanded ? 'Свернуть редактор' : 'Развернуть редактор';
    els.serverConfigExpand.setAttribute('aria-pressed', state.serverConfigExpanded ? 'true' : 'false');
  }
  if (state.serverConfigExpanded && els.serverConfigContent) {
    setTimeout(() => els.serverConfigContent.focus(), 0);
  }
  queueServerConfigResize();
}

function toggleServerConfigExpanded() {
  setServerConfigExpanded(!state.serverConfigExpanded);
}

function livePlayerSnapshotConfirmed(data, players) {
  let value = data;
  let explicitlyReady = false;
  let runtimeSource = false;
  for (let depth = 0; depth < 4 && value && typeof value === 'object'; depth++) {
    if (value.ok === false || value.liveQueryOk === false || value.runtimeReady === false) return false;
    const source = String(value.source || value.playerSource || '').toLowerCase();
    if (source === 'server-log' || source === 'scum-log' || source === 'log') return false;
    explicitlyReady ||= value.runtimeReady === true;
    runtimeSource ||= ['ue4ss', 'ue4ss-live', 'ue4ss+server-log'].includes(source);
    value = value.data || value.payload;
  }
  return explicitlyReady || (runtimeSource && (players || []).some(player => Boolean(playerRuntimeKey(player))));
}

async function refreshPlayers(forceLiveRefresh = false) {
  if (state.playersRefreshInFlight) return state.playersRefreshInFlight;
  // P22 serves this route from the already materialized GameState.PlayerArray
  // cache. It is a direct read-only request: it does not enqueue a UE callback,
  // refresh PlayerArray, or fall back to controller/global actor scans. Keeping
  // the card on this cache preserves the runtime key needed for safe commands.
  const playersUrl = '/api/players?refresh=1&live=1';
  state.playersLastRefreshAttemptAt = Date.now();
  state.playersRefreshInFlight = api(playersUrl).catch(async liveError => {
    // A live bridge failure must not blank the whole panel.  Retry the
    // explicitly log-backed read-only route so names/count remain visible;
    // runtime keys and coordinates are still absent and mutation controls
    // remain fail-closed until a fresh live snapshot is available.
    try {
      const fallback = await api('/api/players?mode=log');
      if (fallback && typeof fallback === 'object') {
        fallback.liveQueryOk = false;
        fallback.liveQueryError = liveError && liveError.message ? liveError.message : String(liveError);
      }
      return fallback;
    } catch (_) {
      state.playersLastRefreshedAt = 0;
      if (state.selectedPlayerTarget) state.selectedPlayerTarget.runtimeKey = '';
      throw liveError;
    }
  }).finally(() => {
    state.playersRefreshInFlight = null;
  });
  const data = await state.playersRefreshInFlight;
  const rawPlayers = playersFromPayload(data);
  const players = rawPlayers
    .map((player, index) => normalizePlayerForDisplay(player, index))
    .filter(Boolean);
  state.hiddenRuntimePlayers = rawPlayers.length - players.length;
  state.runtimeOnlyPlayers = players.filter(isRuntimeOnlyPlayer).length;
  state.players = players;
  state.playersSource = String(pick(data, ['source', 'playerSource'], '') || '');
  state.playersWarning = data && data.liveQueryOk === false
    ? String(data.liveQueryError || data.message || 'Live runtime недоступен; показан снимок из SCUM.log.')
    : '';
  // A log fallback is useful for display but cannot authorize a runtime-bound
  // mutation.  Only a confirmed live snapshot may refresh the safety clock.
  const liveSnapshotConfirmed = livePlayerSnapshotConfirmed(data, players);
  state.playersLastRefreshedAt = liveSnapshotConfirmed ? Date.now() : 0;
  if (state.selectedPlayerTarget) {
    const selected = state.selectedPlayerTarget;
    const matched = findPlayerByIdentity(selected.steamId, selected.name, selected.runtimeKey);
    selected.runtimeKey = liveSnapshotConfirmed && matched ? playerRuntimeKey(matched) || '' : '';
    selected.online = liveSnapshotConfirmed && Boolean(matched);
    if (matched) {
      // Do not retain an older key when the fresh player snapshot no longer
      // carries one.  An empty key keeps mutations fail-closed until refresh.
      selected.steamId = matched.steamId || matched.SteamId || matched.steam || selected.steamId || '';
      selected.name = matched.name || matched.Name || matched.playerName || selected.name || '';
      selected.profileId = matched.profileId || matched.ProfileId || matched.userProfileId || matched.serverUserProfileId || selected.profileId || '';
    }
  }
  els.playersPill.textContent = `${t('players', 'игроки')}: ${players.length}`;
  renderPlayers();
  syncRuntimeMutationControls();
}

function playersFromPayload(data) {
  if (Array.isArray(data)) return data;
  const candidates = [
    data,
    data && data.payload,
    data && data.data,
    data && data.payload && data.payload.data,
    data && data.data && data.data.data,
    data && data.payload && data.payload.payload
  ].filter(Boolean);
  for (const payload of candidates) {
    if (Array.isArray(payload)) return payload.slice();
    if (payload && Array.isArray(payload.players)) return payload.players.slice();
    if (payload && payload.result && Array.isArray(payload.result.players)) return payload.result.players.slice();
  }
  return [];
}

function cleanPlayerString(value) {
  return String(value == null ? '' : value).trim();
}

function playerRuntimeKey(player) {
  const value = pick(player, [
    'runtimeKey', 'RuntimeKey', 'runtime', 'Runtime', 'runtimeId', 'RuntimeId'
  ], '');
  return (typeof value === 'string' || typeof value === 'number') ? cleanPlayerString(value) : '';
}

function isPlaceholderPlayerName(name) {
  const value = cleanPlayerString(name).toLowerCase();
  return !value ||
    value === 'unknown' ||
    /^unknown\s+live(?:\s+#\d+)?$/i.test(value) ||
    /^live\s+#\d+$/i.test(value);
}

function isRuntimeOnlyPlayer(player) {
  if (!player) return false;
  const source = cleanPlayerString(pick(player, ['source', 'identitySource'], '')).toLowerCase();
  const steamId = cleanPlayerString(pick(player, ['steamId', 'SteamId', 'steam'], ''));
  const name = cleanPlayerString(pick(player, ['name', 'Name', 'playerName'], ''));
  const profileId = cleanPlayerString(pick(player, ['userProfileId', 'serverUserProfileId', 'profileId', 'ProfileId'], ''));
  const runtimeKey = playerRuntimeKey(player);
  const liveSource = source.includes('ue4ss') || source.includes('runtime') || source.includes('live');
  const missingIdentity = !(steamId && steamId !== '0') && !(profileId && profileId !== '0') && isPlaceholderPlayerName(name);
  return Boolean(player.runtimeOnly) || source.includes('runtime-only') || (missingIdentity && Boolean(runtimeKey || liveSource));
}

function isRenderablePlayer(player) {
  if (!player) return false;
  const steamId = cleanPlayerString(pick(player, ['steamId', 'SteamId', 'steam'], ''));
  const name = cleanPlayerString(pick(player, ['name', 'Name', 'playerName'], ''));
  const profileId = cleanPlayerString(pick(player, ['userProfileId', 'serverUserProfileId', 'profileId', 'ProfileId'], ''));
  const hasSteam = Boolean(steamId && steamId !== '0');
  const hasProfile = Boolean(profileId && profileId !== '0');
  const hasName = Boolean(name && !isPlaceholderPlayerName(name));
  return hasSteam || hasProfile || hasName || isRuntimeOnlyPlayer(player);
}

function normalizePlayerForDisplay(player, index = 0) {
  if (!isRenderablePlayer(player)) return null;
  const normalized = Object.assign({}, player);
  const name = cleanPlayerString(pick(normalized, ['name', 'Name', 'playerName'], ''));
  if (isPlaceholderPlayerName(name) && isRuntimeOnlyPlayer(normalized)) {
    const runtimeKey = playerRuntimeKey(normalized);
    const suffix = runtimeKey ? runtimeKey.slice(-6) : String(index + 1);
    normalized.name = `Unknown live #${suffix}`;
    normalized.runtimeOnly = true;
    normalized.identitySource = cleanPlayerString(normalized.identitySource || 'runtime-only');
  }
  return normalized;
}

function playerHasMapPosition(player) {
  const source = String(pick(player, ['positionSource', 'source'], '') || '').toLowerCase();
  if (source.includes('no-location')) return false;
  const x = Number(pick(player, ['x', 'X', 'locationX', 'LocationX'], NaN));
  const y = Number(pick(player, ['y', 'Y', 'locationY', 'LocationY'], NaN));
  return Number.isFinite(x) && Number.isFinite(y) && Math.abs(x) + Math.abs(y) > 1;
}

function renderPlayers() {
  const q = (els.playerSearch.value || '').toLowerCase();
  const sort = els.playersSort ? els.playersSort.value : 'name';
  const filtered = state.players.filter(p => JSON.stringify(p).toLowerCase().includes(q));
  filtered.sort((a, b) => {
    if (sort === 'money') return Number(pick(b, ['walletBalance', 'money', 'balance'], 0)) - Number(pick(a, ['walletBalance', 'money', 'balance'], 0));
    if (sort === 'fame') return Number(pick(b, ['famePoints', 'fame'], 0)) - Number(pick(a, ['famePoints', 'fame'], 0));
    if (sort === 'login') return String(pick(b, ['lastLoginUtc', 'lastSeen', 'login'], '')).localeCompare(String(pick(a, ['lastLoginUtc', 'lastSeen', 'login'], '')));
    return String(pick(a, ['name', 'Name', 'playerName'], '')).localeCompare(String(pick(b, ['name', 'Name', 'playerName'], '')));
  });
  if (els.playersSummary) {
    els.playersSummary.innerHTML = `
      <article class="summary-card"><b>${state.players.length}</b><span>онлайн</span></article>
      <article class="summary-card"><b>${filtered.length}</b><span>в фильтре</span></article>
      <article class="summary-card"><b>${state.runtimeOnlyPlayers || 0}</b><span>runtime без SteamID</span></article>
      ${state.playersWarning ? `<div class="players-source-warning" role="status">${escapeHtml(state.playersWarning)}${state.playersSource ? ` Источник: ${escapeHtml(state.playersSource)}.` : ''}</div>` : ''}`;
  }
  els.playersList.innerHTML = filtered.length ? filtered.map(playerCard).join('') : '<div class="panel">Сейчас серверный лог не подтверждает игроков онлайн.</div>';
  syncPlayerProfile();
}

function playerCard(p) {
  const name = pick(p, ['name', 'Name', 'playerName'], 'Игрок');
  const steamId = pick(p, ['steamId', 'SteamId', 'steam'], '');
  const runtimeKey = playerRuntimeKey(p);
  const userProfileId = pick(p, ['userProfileId', 'serverUserProfileId', 'profileId', 'ProfileId'], '');
  const initials = String(name || 'SC').slice(0, 2).toUpperCase();
  const selected = Boolean(state.selectedPlayerTarget && (
    (steamId && steamId === state.selectedPlayerTarget.steamId) ||
    (runtimeKey && runtimeKey === state.selectedPlayerTarget.runtimeKey) ||
    (name && String(name).toLowerCase() === String(state.selectedPlayerTarget.name || '').toLowerCase())
  ));
  return `<article class="player player-row${selected ? ' selected' : ''}" tabindex="0" role="button" aria-selected="${selected ? 'true' : 'false'}" aria-label="Выбрать игрока ${escapeAttr(name)}" data-steam="${escapeAttr(steamId)}" data-name="${escapeAttr(name)}" data-runtime="${escapeAttr(runtimeKey)}" data-profile="${escapeAttr(userProfileId)}">
    <div class="player-main">
      <div class="player-avatar">${escapeHtml(initials)}</div>
      <div class="player-title">
        <b class="player-name-link">${escapeHtml(name)}</b>
        <small>${escapeHtml(steamId || 'SteamID не найден')}</small>
      </div>
      <span class="pill good player-status">онлайн</span>
    </div>
    <div class="player-meta-grid">
      <span><b>Профиль</b>${escapeHtml(userProfileId || '-')}</span>
      <span><b>Runtime</b>${escapeHtml(runtimeKey || '-')}</span>
    </div>
    <button class="player-row-open" type="button" data-act="modal" data-tab="items" data-steam="${escapeAttr(steamId)}" data-name="${escapeAttr(name)}" data-runtime="${escapeAttr(runtimeKey)}" data-profile="${escapeAttr(userProfileId)}">Открыть управление</button>
  </article>`;
}

function playerCoords(player) {
  const x = Number(player && (player.x ?? player.X ?? player.locationX ?? player.LocationX ?? 0));
  const y = Number(player && (player.y ?? player.Y ?? player.locationY ?? player.LocationY ?? 0));
  const z = Number(player && (player.z ?? player.Z ?? player.locationZ ?? player.LocationZ ?? 0));
  return {
    x: Number.isFinite(x) ? x : 0,
    y: Number.isFinite(y) ? y : 0,
    z: Number.isFinite(z) ? z : 0
  };
}

function playerPrefillCoordinates(player) {
  // Editing fields must distinguish a real zero from a missing coordinate.
  // Keep playerCoords' legacy numeric contract unchanged for other consumers.
  if (!player || String(player.positionSource || player.source || '').toLowerCase().includes('no-location')) return null;
  const raw = [player.x ?? player.X ?? player.locationX ?? player.LocationX,
    player.y ?? player.Y ?? player.locationY ?? player.LocationY,
    player.z ?? player.Z ?? player.locationZ ?? player.LocationZ];
  if (raw.some(value => (typeof value !== 'number' && typeof value !== 'string') || String(value).trim() === '' || !Number.isFinite(Number(value)))) return null;
  return { x: Number(raw[0]), y: Number(raw[1]), z: Number(raw[2]) };
}

function findPlayerByIdentity(steamId, name, runtimeKey = '') {
  const steam = String(steamId || '').trim();
  const playerName = String(name || '').trim().toLowerCase();
  const runtime = String(runtimeKey || '').trim();
  const players = (Array.isArray(state.players) ? state.players : []).filter(p => p && typeof p === 'object');
  // A weaker identity must never override an explicit stronger identity. A
  // missing or ambiguous match is unavailable, not permission to pick a name.
  const matches = steam
    ? players.filter(p => String(p.steamId || p.SteamId || p.steam || '').trim() === steam)
    : runtime
      ? players.filter(p => playerRuntimeKey(p) === runtime)
      : playerName
        ? players.filter(p => String(p.name || p.Name || p.playerName || '').trim().toLowerCase() === playerName)
        : [];
  return matches.length === 1 ? matches[0] : null;
}

function isPlayerOnline(steamId, name, runtimeKey = '') {
  return Boolean(findPlayerByIdentity(steamId, name, runtimeKey));
}

function profileOnlineState(steamId, name, runtimeKey = '') {
  if (!state.playersLastRefreshedAt || Date.now() - state.playersLastRefreshedAt > RUNTIME_KEY_MAX_AGE_MS) return null;
  return isPlayerOnline(steamId, name, runtimeKey);
}

function setProfileOnlineStatus(online, checking = false) {
  const badge = els.profStatus || (els.playerProfile && els.playerProfile.querySelector('.profile-badges .badge'));
  if (!badge) return;
  badge.textContent = online === true ? 'онлайн' : online === false ? 'оффлайн' : checking ? 'проверяю статус…' : 'статус недоступен';
  badge.classList.toggle('online', online === true);
  badge.classList.toggle('offline', online === false);
}

function setSelectedPlayerTarget(steamId, name, runtimeKey = '', profileId = '', player = null) {
  const previous = state.selectedPlayerTarget;
  const onlinePlayer = profileOnlineState(steamId, name, runtimeKey) === true ? findPlayerByIdentity(steamId, name, runtimeKey) : null;
  const livePlayer = onlinePlayer || player || {};
  const coords = playerCoords(livePlayer);
  const prefill = playerPrefillCoordinates(livePlayer);
  const selected = {
    // Keep header, request identity and runtime key from the same resolved row.
    // Offline/ambiguous cards stay readable but cannot reuse a cached key.
    steamId: onlinePlayer ? pick(onlinePlayer, ['steamId', 'SteamId', 'steam'], '') : (steamId || pick(livePlayer, ['steamId', 'SteamId', 'steam'], '') || ''),
    name: onlinePlayer ? pick(onlinePlayer, ['name', 'Name', 'playerName'], '') : (name || pick(livePlayer, ['name', 'Name', 'playerName'], '') || ''),
    runtimeKey: playerRuntimeKey(onlinePlayer) || '',
    profileId: onlinePlayer ? pick(onlinePlayer, ['userProfileId', 'serverUserProfileId', 'profileId', 'ProfileId'], '') : (profileId || pick(livePlayer, ['userProfileId', 'serverUserProfileId', 'profileId', 'ProfileId'], '') || ''),
    target: '',
    online: Boolean(onlinePlayer),
    x: coords.x,
    y: coords.y,
    z: coords.z
  };
  selected.target = selected.steamId || selected.name || selected.runtimeKey || '';
  state.selectedPlayerTarget = selected;
  state.selectedPlayerContext = moduleReadContext();
  const target = selected.target || selected.steamId || selected.name || '';
  if (els.playerActionTarget) els.playerActionTarget.value = target;
  if (els.itemTarget) els.itemTarget.value = target;
  if (els.actionTarget) els.actionTarget.value = target;
  if (els.serviceTarget) els.serviceTarget.value = target;
  if (els.economyTarget) els.economyTarget.value = target;
  const samePlayer = previous && (previous.steamId || previous.runtimeKey || previous.name) === (selected.steamId || selected.runtimeKey || selected.name);
  [[els.playerActionX, 'x'], [els.playerActionY, 'y'], [els.playerActionZ, 'z']].forEach(([input, axis]) => {
    if (!input || (samePlayer && input.dataset.playerDraftDirty === 'true')) return;
    input.value = prefill ? Math.round(prefill[axis]) : '';
    delete input.dataset.playerDraftDirty;
  });
  syncRuntimeMutationControls();
  return selected;
}

function openPlayerProfile(playerOrTarget, options = {}) {
  if (!els.playerProfile || !playerOrTarget) return;
  const player = playerOrTarget || {};
  const name = pick(player, ['name', 'Name', 'playerName'], 'Игрок');
  const steamId = pick(player, ['steamId', 'SteamId', 'steam'], '');
  const runtimeKey = playerRuntimeKey(player);
  const profileId = pick(player, ['userProfileId', 'serverUserProfileId', 'profileId', 'ProfileId'], '');
  const selected = setSelectedPlayerTarget(steamId, name, runtimeKey, profileId, player);
  const online = profileOnlineState(selected.steamId, selected.name, selected.runtimeKey);
  const coords = playerPrefillCoordinates(findPlayerByIdentity(selected.steamId, selected.name, selected.runtimeKey) || player);
  const initials = String(selected.name || 'SC').slice(0, 2).toUpperCase();
  if (els.profAvatar) els.profAvatar.textContent = initials;
  if (els.profName) els.profName.textContent = selected.name || 'Игрок';
  setProfileOnlineStatus(online, options.refreshRuntime !== false);
  if (els.profSteamId) els.profSteamId.textContent = selected.steamId || 'SteamID не найден';
  if (els.profLocation) els.profLocation.textContent = coords ? `${Math.round(coords.x)}, ${Math.round(coords.y)}, ${Math.round(coords.z)}` : 'Координаты недоступны';
  if (els.profProfileId) els.profProfileId.textContent = selected.profileId || '-';
  if (els.profOverview) {
    const squad = pick(player, ['squadName', 'SquadName', 'squad'], '');
    const sector = coords ? mapSectorLabel(coords) : '';
    els.profOverview.innerHTML = `<div><small>Отряд</small><b>${escapeHtml(typeof squad === 'string' && squad || 'Нет данных')}</b></div>
      <div><small>Положение</small><b>${escapeHtml(sector || 'Не получено')}</b><span>${coords ? `${Math.round(coords.x)} · ${Math.round(coords.y)} · ${Math.round(coords.z)}` : 'Нет подтверждённых координат'}</span></div>
      <div><small>Источник</small><b>${online ? 'Текущий список игроков' : 'Сохранённая карточка'}</b><span>Недоступные сведения не заменяются нулями</span></div>`;
  }
  if (els.profX) els.profX.value = coords ? Math.round(coords.x) : '';
  if (els.profY) els.profY.value = coords ? Math.round(coords.y) : '';
  if (els.profZ) els.profZ.value = coords ? Math.round(coords.z) : '';
  if (els.profActionResult && options.clearResult !== false) els.profActionResult.textContent = '';
  refreshWelcomeTimers().catch(() => updatePlayerWelcomeControls());
  els.playerProfile.classList.remove('hidden');
  els.playerProfile.setAttribute('aria-hidden', 'false');
  const playersPage = document.getElementById('page-players');
  if (playersPage) playersPage.classList.add('profile-open');
  const dockOpen = els.profileActionDock && !els.profileActionDock.classList.contains('hidden') && isPlayerActionDocked();
  if (options.actions !== false && dockOpen) {
    const activeTab = (els.profileActionDock.querySelector('[data-player-tab].active') || {}).dataset || {};
    openPlayerActionModal(selected.steamId, selected.name, selected.runtimeKey, activeTab.playerTab || 'message', selected.profileId, { inline: true });
  }
  if (options.scroll !== false) els.playerProfile.scrollIntoView({ behavior: 'auto', block: 'start' });
  window.MidwayWorkspace?.profileOpened(player);
  if (options.refreshRuntime !== false) refreshSelectedPlayerRuntime();
}

function syncPlayerProfile() {
  if (!els.playerProfile || els.playerProfile.classList.contains('hidden') || !state.selectedPlayerTarget) return;
  const selected = state.selectedPlayerTarget;
  const player = findPlayerByIdentity(selected.steamId, selected.name, selected.runtimeKey);
  if (player) openPlayerProfile(player, { scroll: false, clearResult: false, actions: false, refreshRuntime: false });
  else setProfileOnlineStatus(profileOnlineState(selected.steamId, selected.name, selected.runtimeKey));
}

async function refreshSelectedPlayerRuntime() {
  // A card is an explicit operator action, so it may ask the bounded live cache
  // for the current runtime key.  Failure leaves the log-backed card usable and
  // must not be presented as a player disconnect.
  try {
    await refreshPlayers(true);
    syncPlayerProfile();
    syncRuntimeMutationControls();
    return true;
  } catch (_) {
    syncPlayerProfile();
    syncRuntimeMutationControls();
    return false;
  }
}

function closePlayerProfile() {
  if (!els.playerProfile) return;
  els.playerProfile.classList.add('hidden');
  els.playerProfile.setAttribute('aria-hidden', 'true');
  if (els.profileActionDock) {
    els.profileActionDock.classList.add('hidden');
    els.profileActionDock.setAttribute('aria-hidden', 'true');
  }
  const playersPage = document.getElementById('page-players');
  if (playersPage) playersPage.classList.remove('profile-open');
  window.MidwayWorkspace?.restoreMapProfile?.();
}

function openSelectedPlayerModal(tab = 'message') {
  const selected = state.selectedPlayerTarget;
  if (!selected) {
    toast('Сначала выбери игрока.');
    return;
  }
  openPlayerActionModal(selected.steamId, selected.name, selected.runtimeKey, tab, selected.profileId);
}

function isWorldDataErrorRow(row) {
  // The legacy native DbRowsOrErrorArray contract embeds SQL failure as an
  // array item, not as an HTTP error. It is never a world entity or an owner.
  return Boolean(row && typeof row === 'object' && row.source === 'sqlite' && typeof row.error === 'string');
}

function worldDataRows(rows) {
  return Array.isArray(rows) ? rows.filter(row => row && typeof row === 'object' && !isWorldDataErrorRow(row)) : [];
}

function worldDataHasErrors(rows) {
  return Array.isArray(rows) && rows.some(isWorldDataErrorRow);
}

function worldCoordinateReason(row) {
  const reason = String(row && row.coordinateReason || '').trim().toLowerCase();
  if (reason === 'parent-transform-unresolved') return 'Вложенный объект: мировые координаты ещё не рассчитаны';
  if (reason === 'missing-nonfinite-or-origin') return 'В сохранении координаты отсутствуют или не определены';
  const flag = row && row.coordinatesAvailable;
  const source = String(row && row.coordinateSource || '').trim().toLowerCase();
  if (flag === false || flag === 0 || (typeof flag === 'string' && /^(false|0)$/i.test(flag.trim())) || source === 'unknown') {
    return 'Источник не подтвердил мировые координаты';
  }
  // Keep legacy numeric-string XY projections usable, but do not coerce
  // booleans, whitespace, arrays or objects into invented map coordinates.
  const values = [pick(row, ['x', 'X', 'locationX', 'LocationX'], NaN), pick(row, ['y', 'Y', 'locationY', 'LocationY'], NaN)];
  if (!values.every(value => (typeof value === 'number' || (typeof value === 'string' && value.trim() !== '')) && Number.isFinite(Number(value)))) {
    return 'Мировые координаты не получены';
  }
  return '';
}

function worldLayerCoverage(payload, key) {
  const value = payload || {};
  const raw = key === 'chests' && !Array.isArray(value.chests) ? value.containers : value[key];
  const metadata = value.worldLayerStatus && value.worldLayerStatus[key];
  const coverage = (metadata && typeof metadata === 'object' ? metadata : null) ||
    (key === 'chests' && value.chestCoverage && typeof value.chestCoverage === 'object' ? value.chestCoverage : {});
  const hasArray = Array.isArray(raw);
  const rows = worldDataRows(raw);
  const hasErrors = worldDataHasErrors(raw);
  let status = ['available', 'unavailable', 'truncated', 'unknown'].includes(coverage.status) ? coverage.status : 'unknown';
  if (hasErrors || coverage.available === false || coverage.reason === 'query-failed') status = 'unavailable';
  if (!hasArray && status !== 'unavailable') status = 'unknown';
  const declaredTotal = coverage.total !== null && coverage.total !== undefined && coverage.total !== '' ? Number(coverage.total) : NaN;
  let total = Number.isSafeInteger(declaredTotal) && declaredTotal >= rows.length ? declaredTotal : null;
  let complete = hasArray && !hasErrors && status === 'available' && coverage.complete === true;
  if (total !== null && total > rows.length) { status = status === 'unavailable' ? status : 'truncated'; complete = false; }
  if (Number.isFinite(declaredTotal) && declaredTotal < rows.length) { total = null; complete = false; }
  if (status === 'unavailable' || !hasArray) total = null;
  if (complete && total === null) total = rows.length;
  return {key,rows,hasArray,status,complete,total,receivedCount:rows.length,
    positionedCount:rows.filter(row => mapDrawablePosition(row, value.bounds || {})).length,
    coordinateUnavailableCount:rows.filter(row => worldCoordinateReason(row)).length,
    knownSavedFamilies:key === 'chests' && coverage.scope === 'known-saved-chest-families',
    knownFamiliesComplete:hasArray && !hasErrors && status === 'available' && coverage.knownFamiliesComplete === true,
    stale:value.worldSnapshotStale === true || coverage.stale === true};
}

function worldLayerSummary(layer, onMap = false) {
  const names = {chests:'о сундуках',vehicles:'о транспорте',flags:'о базах'};
  if (!layer.hasArray || (layer.status === 'unavailable' && !layer.receivedCount)) return `Нет данных ${names[layer.key] || 'об объектах'}`;
  if (layer.stale) return `Предыдущий снимок: ${layer.receivedCount}; обновление недоступно`;
  if (layer.status === 'unavailable') return `Получено ${layer.receivedCount}; часть данных недоступна`;
  if (layer.complete && layer.receivedCount === 0) return 'В сохранении объектов нет';
  const count = layer.complete ? `Всего ${layer.total}` :
    (layer.total !== null ? `Получено ${layer.receivedCount} из ${layer.total}` : `Получено ${layer.receivedCount}`);
  const completeness = layer.knownSavedFamilies
    ? `; ${layer.knownFamiliesComplete ? 'список известных видов полный' : layer.status === 'truncated' ? 'список известных видов показан частично' : 'полнота известных видов не подтверждена'}; это не все контейнеры игры`
    : layer.complete ? '' : (layer.status === 'truncated' ? '; только часть списка' : '; полнота не подтверждена');
  const missing = layer.key === 'chests' && layer.coordinateUnavailableCount ? `; без мировых координат ${layer.coordinateUnavailableCount}` : '';
  return `${count}${onMap ? `; на карте ${layer.positionedCount}` : ''}${missing}${completeness}`;
}

function worldLayerKpi(layer) {
  if (!layer.hasArray || (layer.status === 'unavailable' && !layer.receivedCount)) return '—';
  if (layer.complete && !layer.stale) return String(layer.total);
  return `${layer.receivedCount} записей`;
}

function worldLayerPayload(world) {
  const value = world || {};
  const map = Object.assign({}, value.map || {});
  if (Array.isArray(value.vehicles) && (value.vehiclesLoaded || value.vehicles.length)) {
    map.vehicles = value.vehicles;
    // /api/vehicles is an independent snapshot: never borrow totals/proof
    // from /api/map, including when the newer vehicle response is empty.
    map.worldLayerStatus = Object.assign({}, map.worldLayerStatus || {}, {vehicles:value.vehicleCoverage || {status:'unknown'}});
  }
  if (value.snapshotPartial) map.worldSnapshotStale = true;
  return map;
}

function mapWorldDataIssues(map) {
  const value = map || {};
  return [['flags', 'базы'], ['vehicles', 'транспорт'], ['chests', 'сундуки'], ['containers', 'контейнеры']]
    .filter(([key]) => {
      if (worldDataHasErrors(value[key])) return true;
      const metadata = (value.worldLayerStatus && value.worldLayerStatus[key]) ||
        (key === 'chests' ? value.chestCoverage : null);
      // A failed saved-layer query can return [] with explicit coverage rather
      // than legacy SQL error rows. It is still a partial refresh failure.
      return metadata && (metadata.status === 'unavailable' || metadata.available === false || metadata.reason === 'query-failed');
    }).map(([, label]) => label);
}

function mapSnapshotHasUsefulData(payload) {
  const value = payload && typeof payload === 'object' ? payload : {};
  const players = Array.isArray(value.players) ? value.players : [];
  const positioned = players.filter(playerHasMapPosition);
  const flags = worldDataRows(value.flags);
  const vehicles = worldDataRows(value.vehicles);
  return Boolean(value.mapImageUrl || value.bounds || positioned.length || flags.length || vehicles.length);
}

function mapSnapshotNeedsRetry(payload) {
  const value = payload && typeof payload === 'object' ? payload : {};
  if (mapSnapshotFreshness(value).confirmed) return false;
  const recent = value.lastKnownVds && mapRecentSource(value);
  if (recent && recentMapPoints(recent, {wall:Date.now(), mono:performance.now()}).length) return false;
  const players = Array.isArray(value.players) ? value.players : [];
  const positioned = players.filter(playerHasMapPosition);
  const flags = worldDataRows(value.flags);
  const vehicles = worldDataRows(value.vehicles);
  const source = String(value.playerSource || value.source || '').toLowerCase();
  // A server-log response can contain names while deliberately omitting
  // coordinates.  Retry once before rendering that as an empty live map.
  return !mapSnapshotHasUsefulData(value) || (!positioned.length && !flags.length && !vehicles.length && /fallback|server-log|no-location/.test(source));
}

async function requestMapSnapshotWithRetry() {
  let lastError = null;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const payload = mapPayloadFromResponse(await api('/api/map?refresh=1&live=1&mode=live',{timeoutMs:10000}));
      if (!mapSnapshotNeedsRetry(payload) || attempt === 1) return payload;
    } catch (error) {
      lastError = error;
      if (attempt === 1) throw error;
    }
    await sleep(350);
  }
  if (lastError) throw lastError;
  return {};
}

function livePlayerSourceLabel(players) {
  const source = String((players || []).map(player => pick(player, ['positionSource', 'source'], '')).find(Boolean) || '').toLowerCase();
  if (source.includes('ue4ss')) return 'ue4ss players fallback';
  if (source.includes('runtime') || source.includes('live')) return 'live players endpoint';
  return 'live players endpoint';
}

function mapTileLevelForZoom(zoom) {
  const pixels = (mapViewportGeometry()?.size || 1000) * Number(zoom || 1) * Math.min(window.devicePixelRatio || 1, 2);
  return MAP_TILE_LEVELS.find(level=>pixels<=level.columns*1280) || MAP_TILE_LEVELS.at(-1);
}

function mapTilesAreAvailable() {
  const source = String(state.map && state.map.mapImageUrl || '');
  // Keep the local/test map and any operator-provided image untouched.  The
  // CDN pyramid is enabled only for the canonical SCUM map source, while the
  // existing image remains a safe fallback if the CDN is unavailable.
  try {
    const url = new URL(source, window.location.href);
    return url.protocol === 'https:' && ['scum-map.com', 'www.scum-map.com'].includes(url.hostname);
  } catch (_) { return false; }
}

function renderMapTiles() {
  const layer = els.mapTileLayer;
  const image = els.mapImage;
  if (!layer) return;
  if (!mapTilesAreAvailable()) {
    clearTimeout(state.mapTileTimeout);
    state.mapTileRequest = (state.mapTileRequest || 0) + 1;
    layer.hidden = true;
    layer.innerHTML = '';
    layer.style.removeProperty('grid-template-columns');
    layer.style.removeProperty('grid-template-rows');
    state.mapTileSignature = '';
    state.mapTileExpected = 0;
    state.mapTileLoaded = 0;
    state.mapTileFailed = 0;
    state.mapTileReady = false;
    if (image) image.style.visibility = 'visible';
    return;
  }

  const level = mapTileLevelForZoom(state.mapZoom);
  const geometry = mapViewportGeometry();
  const zoom = mapClampedZoom(state.mapZoom), pan = state.mapPan || {x:0,y:0};
  const span = (geometry?.size || 1000) * zoom;
  const columns = level.columns;
  const clampTile = value => Math.max(0, Math.min(columns - 1, value));
  const minX = clampTile(Math.floor((.5 + (-(geometry?.width || 0)/2 - pan.x)/span)*columns));
  const maxX = clampTile(Math.floor((.5 + ((geometry?.width || 0)/2 - pan.x)/span)*columns));
  const minY = clampTile(Math.floor((.5 + (-(geometry?.height || 0)/2 - pan.y)/span)*columns));
  const maxY = clampTile(Math.floor((.5 + ((geometry?.height || 0)/2 - pan.y)/span)*columns));
  const signature = `${MAP_TILE_BASE}/${level.level}/${columns}/${minX},${maxX},${minY},${maxY}`;
  if (signature === state.mapTileSignature && layer.children.length &&
      ((!state.mapTileFailed && !state.mapTileTimedOut) || Date.now() < Number(state.mapTileRetryAt || 0))) {
    layer.hidden = !state.mapTileReady;
    if (image) image.style.visibility = 'visible';
    return;
  }

  clearTimeout(state.mapTileTimeout);
  state.mapTileSignature = signature;
  state.mapTileRequest = (state.mapTileRequest || 0) + 1;
  state.mapTileExpected = (maxX-minX+1) * (maxY-minY+1);
  state.mapTileLoaded = 0;
  state.mapTileFailed = 0;
  state.mapTileReady = false;
  state.mapTileTimedOut = false;
  layer.hidden = true;
  layer.innerHTML = '';
  layer.style.gridTemplateColumns = `repeat(${level.columns}, minmax(0, 1fr))`;
  layer.style.gridTemplateRows = `repeat(${level.columns}, minmax(0, 1fr))`;
  if (image) image.style.visibility = 'visible';
  const requestId = state.mapTileRequest;
  const isCurrent = () => state.mapTileRequest === requestId;
  const finish = () => {
    if (!isCurrent()) return;
    const complete = state.mapTileLoaded + state.mapTileFailed >= state.mapTileExpected;
    if (!complete) return;
    clearTimeout(state.mapTileTimeout);
    const usable = state.mapTileLoaded > 0;
    state.mapTileTimedOut = false;
    state.mapTileReady = usable;
    state.mapTileRetryAt = state.mapTileFailed ? Date.now() + 30000 : 0;
    layer.hidden = !usable;
    if (image) image.style.visibility = 'visible';
  };
  // A stalled CDN request must not leave this level indefinitely pending.
  // Keep the base image usable and allow a bounded retry after 30 seconds.
  state.mapTileTimeout = setTimeout(() => {
    if (!isCurrent()) return;
    state.mapTileTimedOut = true;
    state.mapTileRetryAt = Date.now() + 30000;
    layer.hidden = !state.mapTileReady;
    if (image) image.style.visibility = 'visible';
    // Late load events still belong to this level and can finish it. A new
    // request invalidates the old callbacks only when a retry actually starts.
  }, 10000);
  for (let y = minY; y <= maxY; y += 1) {
    for (let x = minX; x <= maxX; x += 1) {
      const tile = document.createElement('img');
      tile.className = 'map-tile';
      tile.alt = '';
      tile.draggable = false;
      tile.decoding = 'async';
      tile.loading = 'eager';
      tile.style.gridColumn = String(x+1);
      tile.style.gridRow = String(y+1);
      tile.style.visibility = 'hidden';
      let settled = false;
      const settle = success => {
        if (!isCurrent() || settled) return;
        settled = true;
        if (success) {
          state.mapTileLoaded += 1;
          state.mapTileReady = true;
          tile.style.visibility = 'visible';
          layer.hidden = false;
        }
        else state.mapTileFailed += 1;
        finish();
      };
      tile.addEventListener('load', () => settle(tile.naturalWidth > 0), { once: true });
      tile.addEventListener('error', () => {
        settle(false);
      }, { once: true });
      tile.src = `${MAP_TILE_BASE}/${level.level}/${x}_${y}.webp`;
      layer.appendChild(tile);
    }
  }
}

function mapSnapshotFreshness(payload) {
  const value = payload || {};
  const ages = [value.cacheAgeSeconds, value.runtimeAgeSeconds]
    .filter(age => age !== null && age !== undefined && age !== '')
    .map(Number).filter(age => Number.isFinite(age) && age >= 0);
  const ageSeconds = ages.length ? Math.max(...ages) : null;
  const failed = value.liveQueryOk === false || value.runtimeReady === false;
  const ready = !failed && (value.liveQueryOk === true || value.runtimeReady === true);
  const markedStale = value.snapshotStale === true || value.snapshotUnconfirmed === true;
  const tooOld = ageSeconds !== null && ageSeconds > 120;
  return { failed, ageSeconds, tooOld,
    confirmed: ready && !markedStale && !tooOld && (value.cacheOnly !== true || ageSeconds !== null) && Array.isArray(value.players) };
}

function mapRecentSource(value) {
  const source = value?.lastKnownVds;
  if (value?.runtimeReady !== false || value.cacheOnly !== true || value.positionedPlayerCount !== 0 ||
      !Array.isArray(value.players) || value.players.some(playerHasMapPosition) ||
      !Number.isFinite(source?.serverNow) || source.serverNow < 1e9 || source.serverNow >= 1e11 ||
      !Array.isArray(source.points) || !source.points.length || source.points.length > 1024) return null;
  return source;
}

// Keep historical dots out of player objects, movement tracks and selection data.
// Count the whole request against the TTL. Wall time also advances during sleep.
function recentMapPoints(source, started) {
  if (!source) return [];
  const wall = Date.now() - started.wall;
  const elapsed = Math.max(wall, performance.now() - started.mono);
  if (wall < 0 || !Number.isFinite(elapsed)) return [];
  const points = [];
  for (const point of source.points) {
    if (!point) continue;
    const {name, x, y, at} = point;
    if (!Number.isFinite(x) || !Number.isFinite(y) || Math.abs(x) + Math.abs(y) <= 1 ||
        Math.abs(x) >= 1e7 || Math.abs(y) >= 1e7 || !Number.isSafeInteger(at) || at > source.serverNow) continue;
    const remaining = (90 - (source.serverNow - at)) * 1000 - elapsed;
    if (remaining > 0) points.push({name: typeof name === 'string' ? name.slice(0,128) : '', x, y, at, remaining});
  }
  return points;
}

function renderRecentMapPoints() {
  const layer = state.recentMap;
  if (!layer) return;
  clearTimeout(layer.timer);
  els.mapMarkers.querySelector('[data-vds-layer]')?.remove();
  els.mapStats.querySelector('[data-vds-note]')?.remove();
  const points = layer.map === state.map && moduleReadContextMatches(layer.context)
    ? recentMapPoints(layer.source, layer.started) : [];
  if (!points.length) { state.recentMap = null; return; }
  layer.source.points = points;
  // Only update this overlay. renderMap() would also refresh squad membership.
  layer.timer = setTimeout(renderRecentMapPoints, Math.ceil(Math.min(...points.map(p => p.remaining))));
  if (!els.layerPlayers.checked || document.getElementById('mapSquadFilter')?.value) return;
  const dots = [];
  let latestAt = 0;
  for (const point of window.MidwayMap?.filter(points,'player') || points) {
    const pos = mapDrawablePosition(point, state.map.bounds || {});
    if (!pos) continue;
    const time = new Date(point.at * 1000).toISOString().slice(11,19);
    latestAt = Math.max(latestAt, point.at);
    const label = escapeAttr(`${point.name || 'Игрок'} · последняя известная позиция · ${time} UTC`);
    dots.push(`<span data-vds-point title="${label}" role="img" aria-label="${label}" style="position:absolute;left:${pos.px}%;top:${pos.py}%;transform:translate(-50%,-50%) scale(var(--map-marker-scale,1));width:12px;height:12px;border:2px solid #ffc45a;border-radius:50%;background:#34281399;box-shadow:0 0 0 1px #17140e;pointer-events:auto;cursor:default"></span>`);
  }
  if (!dots.length) return;
  els.mapMarkers.insertAdjacentHTML('beforeend', `<span data-vds-layer>${dots.join('')}</span>`);
  const latest = new Date(latestAt * 1000).toISOString().slice(11,19);
  els.mapStats.insertAdjacentHTML('beforeend', `<div data-vds-note class="map-stale-note"><b style="color:#ffc45a">○ Последние известные позиции · ${dots.length}</b><br>Последняя отметка ${latest} UTC · до 90 с назад</div>`);
}

function reconcileMapPlayerSnapshot(payload, now = Date.now(), useRecent = false) {
  const value = Object.assign({}, payload || {});
  const freshness = mapSnapshotFreshness(value);
  const players = Array.isArray(value.players) ? value.players : [];
  const positioned = players.filter(playerHasMapPosition);
  const ageMs = now - Number(state.mapLastGoodAt || 0);
  if (ageMs > 120000 || ageMs < 0) {
    state.mapLastGoodPlayers = [];
    state.mapLastGoodAt = 0;
  }
  value.snapshotStale = false;
  value.snapshotUnconfirmed = !freshness.confirmed;
  if (freshness.confirmed) {
    // A confirmed empty response means players left. Never resurrect them
    // from another screen's cache, even if that cache still has coordinates.
    value.players = players;
    state.mapLastGoodPlayers = positioned.map(player => Object.assign({}, player));
    state.mapLastGoodAt = now - (freshness.ageSeconds || 0) * 1000;
    value.snapshotUnconfirmed = false;
  } else if (!freshness.failed && !freshness.tooOld && positioned.length) {
    // Compatibility with the old API: show what it returned, but do not call
    // it live, extend the confirmed cache, or write a movement-history point.
    value.players = players;
  } else {
    const cached = !useRecent && Array.isArray(state.mapLastGoodPlayers) ? state.mapLastGoodPlayers : [];
    value.players = cached.length ? cached.map(player => Object.assign({}, player)) : players.filter(player => !playerHasMapPosition(player));
    value.snapshotStale = cached.length > 0;
    value.snapshotAgeSeconds = cached.length ? Math.max(0, Math.round((now - state.mapLastGoodAt) / 1000)) : null;
  }
  return value;
}

async function refreshMap() {
  const mapContext = moduleReadContext();
  const priorMap = state.map;
  const started = {wall: Date.now(), mono: performance.now()};
  // Refresh the map's own snapshot, never another page's player cache.
  // Explicit readiness and source age distinguish a confirmed empty server
  // from a failed query; bounded cached positions stay visibly unconfirmed.
  let mapData;
  let requestError = null;
  try { mapData = await requestMapSnapshotWithRetry(); }
  catch (error) {
    requestError = error;
    // Preserve world objects and apply the same bounded coordinate-cache rule
    // on HTTP failure; a thrown request must not freeze stale dots forever.
    mapData = Object.assign({}, state.map || {}, { players: [], liveQueryOk: false, runtimeReady: false, worldSnapshotStale: true,
      liveQueryError: error && error.message ? error.message : String(error) });
  }
  if (!moduleReadContextMatches(mapContext)) return;
  const source = !requestError && mapRecentSource(mapData);
  // An intervening response (including a confirmed empty map) supersedes this fallback.
  if (source && state.map !== priorMap) return;
  const points = recentMapPoints(source, started);
  if (state.recentMap) clearTimeout(state.recentMap.timer);
  state.map = reconcileMapPlayerSnapshot(mapData, Date.now(), points.length > 0);
  delete state.map.lastKnownVds;
  state.recentMap = points.length ? {map:state.map, context:mapContext, started, source:{serverNow:source.serverNow, points}} : null;
  state.mapLastSource = String(state.map.playerSource || '');
  // Only this server's response supplies world objects. Missing chests are
  // unavailable data, never a reason to mix in an unrelated static lab file.
  updateMapTrails(state.map.players || [], !state.map.snapshotUnconfirmed && !state.map.snapshotStale, state.mapLastGoodAt);
  const databaseIssues = mapWorldDataIssues(state.map);
  if (!requestError && databaseIssues.length) requestError = new Error(`Не удалось прочитать сохранение: ${databaseIssues.join(', ')}. Показаны доступные данные.`);
  if (!requestError) state.mapLastRefreshedAt = Date.now();
  const imageUrl = state.map.mapImageUrl || '';
  if (els.mapImage.getAttribute('src') !== imageUrl) els.mapImage.src = imageUrl;
  // Position refreshes do not invalidate the independent, versioned map tiles.
  renderMap();
  // Drawing a fallback is not a successful refresh. Preserve the original
  // error for callers' retry/status handling after the stale state is visible.
  if (requestError) throw requestError;
}

function mapPayloadFromResponse(data) {
  let current = data;
  for (let depth = 0; depth < 4; depth += 1) {
    if (!current || typeof current !== 'object' || Array.isArray(current)) break;
    if (current.mapImageUrl || current.bounds || current.players || current.vehicles || current.flags) return current;
    if (current.data && typeof current.data === 'object') {
      current = current.data;
      continue;
    }
    if (current.payload && typeof current.payload === 'object') {
      current = current.payload;
      continue;
    }
    break;
  }
  return current && typeof current === 'object' ? current : {};
}

function mapPlayerKey(player) {
  const steam = String(pick(player, ['steamId', 'SteamId', 'steam', 'userId'], '') || '').trim();
  const runtime = String(playerRuntimeKey(player) || '').trim();
  return steam ? `steam:${steam}` : (runtime ? `runtime:${runtime}` : '');
}

function mapPlayerLabel(player) {
  return String(pick(player, ['name', 'Name', 'playerName'], '') || mapPlayerKey(player) || 'игрок').trim();
}

function updateMapTrails(players, snapshotConfirmed = false, sampledAt = Date.now()) {
  if (window.MidwayWorkspace?.refreshMapHistory) {
    window.MidwayWorkspace.refreshMapHistory();
    if (!state.mapHistoryLocal) return;
  }
  if (!Array.isArray(players)) return;
  const scope = `${state.apiBase || ''}|${state.apiConnectionGeneration || 0}`;
  if (state.mapTrailScope !== scope) {
    state.mapTrails.clear();
    state.mapTrackPlayer = '';
    state.mapTrailScope = scope;
  }
  const now = Date.now();
  const sampleTime = Math.min(now, Number(sampledAt) || now);
  if (!snapshotConfirmed || now - sampleTime > 120000) players = [];
  const seen = new Set();
  for (const player of players) {
    if (!playerHasMapPosition(player)) continue;
    const key = mapPlayerKey(player);
    if (!key) continue;
    seen.add(key);
    const x = Number(pick(player, ['x', 'X', 'locationX', 'LocationX'], NaN));
    const y = Number(pick(player, ['y', 'Y', 'locationY', 'LocationY'], NaN));
    const z = Number(pick(player, ['z', 'Z', 'locationZ', 'LocationZ'], 0));
    if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
    const entry = state.mapTrails.get(key) || { key, name: mapPlayerLabel(player), points: [] };
    entry.name = mapPlayerLabel(player);
    const previous = entry.points[entry.points.length - 1];
    if (previous && sampleTime <= previous.at) continue;
    const gap = previous && (sampleTime - previous.at > 30000 ||
      Math.hypot(x - previous.x, y - previous.y) > Math.max(10000, (sampleTime - previous.at) * 15));
    if (!previous || previous.x !== x || previous.y !== y || gap) {
      entry.points.push({ x, y, z: Number.isFinite(z) ? z : 0, at: sampleTime, breakBefore: !!gap });
      if (entry.points.length > 600) entry.points.splice(0, entry.points.length - 600);
    } else {
      previous.at = sampleTime;
    }
    entry.lastSeenAt = sampleTime;
    state.mapTrails.set(key, entry);
  }
  // Retain bounded session history; this never supplies current player markers.
  for (const [key, entry] of state.mapTrails.entries()) {
    entry.points = entry.points.filter(point => now - point.at <= 1800000);
    if (!seen.has(key) && now - Number(entry.lastSeenAt || 0) > 1800000) state.mapTrails.delete(key);
  }
}

function mapPercentFor(x, y, bounds) {
  if (bounds.swapAxes) [x, y] = [y, x];
  let px = ((x - Number(bounds.minX ?? -768000)) / (Number(bounds.maxX ?? 768000) - Number(bounds.minX ?? -768000))) * 100;
  let py = ((y - Number(bounds.minY ?? -768000)) / (Number(bounds.maxY ?? 768000) - Number(bounds.minY ?? -768000))) * 100;
  if (bounds.invertX ?? true) px = 100 - px;
  if (bounds.invertY ?? true) py = 100 - py;
  return { px, py };
}

function renderMapTrails(bounds) {
  if (!els.mapTrails) return;
  const paths = [];
  for (const [key, entry] of state.mapTrails.entries()) {
    if (window.MidwayMap ? !window.MidwayMap.allowsTrack(key) : (!state.mapTrackPlayer || state.mapTrackPlayer !== key)) continue;
    const commands = [];
    let connected = false, lines = 0;
    for (const sample of (window.MidwayWorkspace?.trailPoints(entry) || entry.points)) {
      const point = mapPercentFor(sample.x, sample.y, bounds);
      if (point.px < 0 || point.px > 100 || point.py < 0 || point.py > 100) { connected = false; continue; }
      const join = connected && !sample.breakBefore;
      if (join) lines++;
      commands.push(`${join ? 'L' : 'M'} ${point.px.toFixed(3)} ${point.py.toFixed(3)}`);
      connected = true;
    }
    if (!lines) continue;
    const d = commands.join(' ');
    paths.push(`<path class="map-trail-outline" d="${d}"/><path class="map-trail-path" d="${d}" data-track-key="${escapeAttr(key)}"><title>${escapeHtml(entry.name || key)}</title></path>`);
  }
  els.mapTrails.innerHTML = paths.join('');
  window.MidwayWorkspace?.tracksRendered();
}

function renderMapTrackOptions(players) {
  if (!els.mapTrackPlayer) return;
  const options = (Array.isArray(players) ? players : [])
    .filter(playerHasMapPosition)
    .map(player => ({ key: mapPlayerKey(player), name: mapPlayerLabel(player) }))
    .filter(item => item.key);
  for (const item of state.mapHistoryPlayers || []) {
    if(window.MidwayMap&&!window.MidwayMap.belongsTrack(item.key))continue;
    if (!options.some(row => row.key === item.key)) options.push(item);
  }
  for(const row of window.MidwayMap?.trackVehicles()||[]){
    const key='vehicle:'+row.entityId;
    if(!options.some(item=>item.key===key))options.push({key,name:`${window.ScumVehicleIcons?.label(row)||'Транспорт'} #${row.entityId}`});
  }
  for (const [key, entry] of state.mapTrails) {
    if(window.MidwayMap&&!window.MidwayMap.belongsTrack(key))continue;
    if (!options.some(item => item.key === key)) options.push({ key, name: `${entry.name} · недавний трек` });
  }
  if (state.mapTrackPlayer && !options.some(item => item.key === state.mapTrackPlayer)) {
    options.push({ key: state.mapTrackPlayer, name: 'Нет новых координат выбранного игрока' });
  }
  els.mapTrackPlayer.innerHTML = `<option value="">Игрок, транспорт или весь отряд</option>${options.map(item => `<option value="${escapeAttr(item.key)}" ${item.key === state.mapTrackPlayer ? 'selected' : ''}>${escapeHtml(item.name)}</option>`).join('')}`;
  els.mapTrackPlayer.value = state.mapTrackPlayer;
  if (els.mapTrailStatus) {
    if (window.MidwayWorkspace?.refreshMapHistory) {
      els.mapTrailStatus.textContent = state.mapHistoryMessage || 'Выберите игрока для просмотра маршрута.';
      return;
    }
    const tracks = [...state.mapTrails.values()].filter(entry => !state.mapTrackPlayer || entry.key === state.mapTrackPlayer);
    const points = tracks.reduce((sum, entry) => sum + entry.points.length, 0);
    els.mapTrailStatus.textContent = !els.layerTrails?.checked ? 'Включите слой «Треки перемещений».' :
      points < 2 ? 'Ожидаем перемещение и следующий свежий снимок.' :
      'История этой сессии за 30 минут. Пропуски связи и резкие переносы показаны разрывом.';
  }
}

function renderMap() {
  if (!state.map) return;
  const bounds = state.map.bounds || {};
  renderMapSectors();
  const markers = [];
  const rawMapPlayers = Array.isArray(state.map.players) ? state.map.players : [];
  const filterMap=(rows,kind)=>window.MidwayMap?.filter(rows,kind)||rows;
  const mapPlayers = filterMap(rawMapPlayers.filter(playerHasMapPosition),'player');
  const chestLayer = worldLayerCoverage(state.map, 'chests');
  const vehicleLayer = worldLayerCoverage(state.map, 'vehicles');
  const flagLayer = worldLayerCoverage(state.map, 'flags');
  const mapChests = filterMap(chestLayer.rows,'chest');
  const mapVehicles = filterMap(vehicleLayer.rows,'vehicle');
  const mapFlags = filterMap(flagLayer.rows,'flag');
  if (els.layerPlayers.checked) for (const p of mapPlayers) markers.push(markerFor(p, bounds, 'player', pick(p, ['name', 'Name'], 'игрок')));
  if (els.layerVehicles.checked) for (const v of mapVehicles) markers.push(markerFor(v, bounds, 'vehicle', pick(v, ['type', 'class', 'asset', '_table'], 'транспорт')));
  if (els.layerChests && els.layerChests.checked) for (const c of mapChests) markers.push(markerFor(c, bounds, 'chest', pick(c, ['type', 'class', 'asset', '_table'], 'сундук')));
  if (els.layerFlags.checked) for (const f of mapFlags) markers.push(markerFor(f, bounds, 'flag', pick(f, ['ownerName', 'name', '_table'], 'флаг')));
  renderMapTrackOptions(mapPlayers);
  if (!els.layerTrails || els.layerTrails.checked) renderMapTrails(bounds);
  else if (els.mapTrails) els.mapTrails.innerHTML = '';
  window.MidwayMap?.beforeRender();
  els.mapMarkers.innerHTML = markers.join('');
  window.MidwayMap?.afterRender();
  const mapLayerCount = (id, value, title = '') => {
    const el = document.getElementById(id);
    if (el) { el.textContent = String(value); el.title = title; }
  };
  mapLayerCount('layerPlayersCount', mapPlayers.length);
  for (const [layer, checkbox, badge] of [[vehicleLayer,els.layerVehicles,'layerVehiclesCount'],[chestLayer,els.layerChests,'layerChestsCount'],[flagLayer,els.layerFlags,'layerFlagsCount']]) {
    const unavailable = !layer.hasArray || (layer.status === 'unavailable' && !layer.receivedCount);
    const label = worldLayerSummary(layer, true);
    const kind=layer===vehicleLayer?'vehicle':layer===chestLayer?'chest':'flag';
    mapLayerCount(badge, unavailable ? '—' : filterMap(layer.rows,kind).filter(row=>mapDrawablePosition(row,bounds)).length, label);
    if (checkbox) { checkbox.disabled = unavailable; checkbox.title = label; }
  }
  mapLayerCount('layerTrailsCount', [...state.mapTrails.values()].filter(entry => Array.isArray(entry.points) && entry.points.length > 1).length);
  applyMapZoom();
  const coordinateState = state.map.snapshotStale ? 'Последний подтверждённый снимок' :
    (state.map.snapshotUnconfirmed && mapPlayers.length ? 'Свежесть координат не подтверждена' : (mapPlayers.length ? 'Координаты получены' : 'Нет координат игроков'));
  const coordinatesUnavailable = state.map.liveQueryOk === false || state.map.runtimeReady === false || state.map.mapDataQuality === 'runtime_unavailable';
  els.mapStats.innerHTML = `
    <div><b>Игроки:</b> ${mapPlayers.length}</div>
    <div><b>Транспорт:</b> ${worldLayerSummary(vehicleLayer, true)}</div>
    <div><b>Сундуки:</b> ${worldLayerSummary(chestLayer, true)}</div>
    <div><b>Флаги:</b> ${worldLayerSummary(flagLayer, true)}</div>
    ${mapWorldDataIssues(state.map).length ? `<div class="map-live-warning">Не удалось прочитать сохранение: ${escapeHtml(mapWorldDataIssues(state.map).join(', '))}. Это ошибка данных, а не отсутствие объектов.</div>` : ''}
    <div class="map-data-quality" title="${escapeAttr(state.map.mapDataMessage || '')}">${coordinateState}</div>
    ${coordinatesUnavailable ? '<div class="map-live-warning">Не удалось получить свежие координаты сервера. Доступные сохранённые объекты остаются на карте.</div>' : ''}
    ${state.map.snapshotStale ? '<div class="map-stale-note"><b>Не в реальном времени:</b> показаны предыдущие координаты, обновление ещё не подтверждено.</div>' : ''}
    ${state.map.snapshotUnconfirmed && !state.map.snapshotStale && mapPlayers.length ? '<div class="map-stale-note">Сервер не подтвердил возраст этого снимка. Перемещения из него не записываются.</div>' : ''}
    <div><b>Получено:</b> ${state.mapLastRefreshedAt ? escapeHtml(formatShortDateTime(new Date(state.mapLastRefreshedAt).toISOString())) : 'ожидается'}</div>`;
  renderRecentMapPoints();
  renderMapSelection();
}

// South's westernmost and easternmost sectors are only partly visible.
function focusSouthSector(code) {
  const b = state.map?.bounds, p = state.map?.mapProfile, g = mapViewportGeometry();
  if (!g || !b || p?.id !== 'south-r55' || !/^[DCBAZYXWVUT](?:[0-8]|-[12])$/.test(code)) return;
  const col = Number(code.slice(1)), row = p.rows.indexOf(code[0]);
  const east = p.gridX - (5-col)*p.step, north = b.maxY - row*p.step;
  const x = (Math.max(east,b.minX) + Math.min(east+p.step,b.maxX))/2;
  const y = (Math.max(north-p.step,b.minY) + north)/2;
  const {px,py} = mapPercentFor(x,y,b);
  const zoom = mapClampedZoom(Math.min(g.width,g.height) / g.size * (b.maxX-b.minX) / (p.step*1.25));
  state.mapZoom = zoom;
  state.mapPan = {x:(.5-px/100)*g.size*zoom, y:(.5-py/100)*g.size*zoom};
  setMapSelection(null);
  applyMapZoom();
}

function southSectorPicker() {
  const anchor = els.mapFit;
  if (!anchor) return;
  const lang = document.documentElement.lang.split('-')[0];
  const [whole, go] = ({ru:['Вся карта','К сектору'], en:['Full map','Go to sector'],
    de:['Gesamtkarte','Zum Sektor'], es:['Mapa completo','Ir al sector'],
    pt:['Mapa completo','Ir ao setor'], fr:['Carte entière','Aller au secteur']})[lang] || ['Full map','Go to sector'];
  if (anchor.textContent !== whole) anchor.textContent = whole;
  let pick = document.getElementById('mapSouthSector');
  if (!pick) {
    pick = document.createElement('select');
    pick.id='mapSouthSector';
    pick.style.cssText='width:auto;max-width:145px;min-width:94px;min-height:36px;padding:4px 8px';
    pick.add(new Option(go,''));
    for (const row of state.map.mapProfile.rows) {
      const group = document.createElement('optgroup');
      group.label = row;
      for (let col=8; col>=-2; col--) group.append(new Option(row+col,row+col));
      pick.append(group);
    }
    pick.addEventListener('change', () => {focusSouthSector(pick.value);pick.value='';});
    anchor.after(pick);
  }
  pick.setAttribute('aria-label', go);
  if (pick.options[0].text !== go) pick.options[0].text = go;
}
function renderMapSectors() {
  if (!els.mapSectors) return;
  // South already contains the game grid and its partial outer sectors.
  if (state.map?.mapProfile?.id === 'south-r55') {
    southSectorPicker();
    els.mapSectors.replaceChildren();
    return;
  }
  document.getElementById('mapSouthSector')?.remove();
  const rows = ['D', 'C', 'B', 'A', 'Z'];
  const cols = ['4', '3', '2', '1', '0'];
  els.mapSectors.innerHTML = rows.flatMap(row => cols.map(col => `<div class="map-sector-cell"><span>${row}${col}</span></div>`)).join('');
}

function setWorldTab(tab) {
  state.worldTab = ['bases', 'vehicles', 'containers', 'economy', 'owners'].includes(tab) ? tab : 'bases';
  document.querySelectorAll('[data-world-tab]').forEach(button => {
    const active = button.dataset.worldTab === state.worldTab;
    button.classList.toggle('active', active);
    button.setAttribute('aria-selected', active ? 'true' : 'false');
  });
  renderWorld();
}

function worldRowsForTab() {
  const world = state.world || {};
  const map = worldLayerPayload(world);
  if (state.worldTab === 'bases') return worldLayerCoverage(map, 'flags').rows;
  if (state.worldTab === 'vehicles') return worldLayerCoverage(map, 'vehicles').rows;
  if (state.worldTab === 'containers') return worldLayerCoverage(map, 'chests').rows;
  if (state.worldTab === 'economy') {
    const economy = world.economy || {};
    // The managed /api/economy contract currently publishes the read-only
    // leaderboard under `leaderboard`, while older panel code expected a
    // `wallets` array. Keep both shapes usable so World -> Economy does not
    // appear empty when the API has data.
    const walletRows = Array.isArray(economy.wallets)
      ? economy.wallets
      : (Array.isArray(economy.leaderboard) ? economy.leaderboard : []);
    const wallets = worldDataRows(walletRows).map(row => Object.assign({ kind: 'Кошелёк' }, row));
    const bank = worldDataRows(economy.bankAccounts).map(row => Object.assign({ kind: 'Банк' }, row));
    return wallets.concat(bank);
  }
  const owners = new Map();
  for (const flag of worldDataRows(map.flags)) {
    // Client-test and older read-only projections use `owner`/`name`, while
    // the live DB projection uses ownerName/ownerSteamId. Normalize both so
    // World -> Owners never collapses into a misleading empty owner row.
    const ownerName = flag.ownerName || flag.owner || flag.name || 'Без владельца';
    const key = String(flag.ownerSteamId || ownerName);
    const row = owners.get(key) || { ownerName, ownerSteamId: flag.ownerSteamId || '', bases: 0 };
    row.bases += 1;
    owners.set(key, row);
  }
  return [...owners.values()];
}

function worldRowMatches(row) {
  const query = String(state.worldSearch || '').trim().toLowerCase();
  return !query || JSON.stringify(row || {}).toLowerCase().includes(query);
}

function worldCell(value, className = '') {
  return `<td><span class="world-cell ${className}">${escapeHtml(value == null || value === '' ? '—' : value)}</span></td>`;
}

// Refresh only on explicit request. An expired result must never mark a base inactive.
let baseReview = null;
const reviewContext = () => [state.apiBase, state.apiConnectionGeneration, state.panelUnlocked].join('|');
function currentBaseReview() {
  if (baseReview && baseReview.context !== reviewContext()) baseReview = null;
  if (baseReview && baseReview.until && performance.now() >= baseReview.until) {
    baseReview.rows.clear();
    baseReview.until = 0;
    baseReview.note = 'Срок проверки истёк. Обновите список.';
  }
  return baseReview;
}

function reviewRow(row) {
  const match = currentBaseReview()?.rows.get(String(row.baseId));
  // The live map uses -1 for an unset timer. It is never a valid overtaker ID.
  const empty = value => value == null || value === '' || value === 0 || value === '0';
  return match && match.flagId === String(row.elementId) && match.ownerSteamId === row.ownerSteamId &&
    (row.ownerProfileId == null || String(row.ownerProfileId) === match.ownerProfileId) &&
    empty(row.overtakerProfileId) && (empty(row.overtakeEndTime) || row.overtakeEndTime === -1 ||
      row.overtakeEndTime === '-1') ? match : null;
}

function baseReviewBar() {
  const current = currentBaseReview();
  return `<div class="button-row compact" style="padding:12px 14px;align-items:center">
    <button type="button" class="btn ${current ? 'primary' : ''}" aria-pressed="${!!current}" data-base-review="toggle" style="white-space:normal">Отряды и одиночки · 10+ дней без игры</button>
    ${current ? '<button type="button" class="btn" data-base-review="refresh" ' + (current.loading ? 'disabled' : '') + '>Проверить заново</button>' : ''}
    <span class="hint" role="status">${escapeHtml(current?.note || 'Считаем полные сутки с последнего выхода владельца флага или любого участника его отряда.')}</span></div>
    <style>
      #worldList .base-review td { overflow-wrap:anywhere; font-variant-numeric:tabular-nums }
      #worldList .base-review time { white-space:nowrap }
      @media (max-width: 1150px) {
        #worldList .base-review, #worldList .base-review tbody { display:block; min-width:0 }
        #worldList .base-review thead { display:none }
        #worldList .base-review tr { display:grid; grid-template-columns:repeat(auto-fit,minmax(min(100%,230px),1fr)); padding:12px 14px; gap:10px; border-top:1px solid var(--line) }
        #worldList .base-review td { display:flex; flex-wrap:wrap; align-items:center; justify-content:space-between; gap:4px 10px; padding:0!important; border:0!important }
        #worldList .base-review td::before { content:attr(data-label); color:var(--muted); font-size:12px }
      }
    </style>`;
}

function baseReviewType(seen) {
  return seen.squadId ? `Отряд #${seen.squadId} · ${seen.members} чел.` : 'Одиночка';
}

function baseReviewTime(seconds) {
  const iso = new Date(seconds * 1000).toISOString();
  return `<time datetime="${iso}">${escapeHtml(fmtTime(iso))}</time>`;
}

async function startBaseReview() {
  const request = {context:reviewContext(), rows:new Map(), loading:true, note:'Сверяем владельцев, отряды и журнал входов…'};
  baseReview = request;
  renderWorld();
  try {
    const data = unwrapApiEnvelope(await api('/api/base-inactivity', {timeoutMs:25000}));
    if (currentBaseReview() !== request) return;
    if (data?.minDays !== 10 || !Number.isSafeInteger(data.capturedAt) || !Array.isArray(data.rows)) throw new Error();
    const rows = new Map();
    const validId = v => typeof v === 'string' && /^[1-9]\d{0,18}$/.test(v);
    for (const row of data.rows) {
      if (!Number.isSafeInteger(row.lastActive) || row.lastActive <= 0 || row.lastActive > 4102444800 ||
          !Number.isSafeInteger(row.lastLogin) || row.lastLogin <= 0 || row.lastLogin > row.lastActive ||
          row.days !== Math.floor((data.capturedAt - row.lastActive) / 86400) || row.days < 10 ||
          !Number.isSafeInteger(row.members) || row.members <= 0 ||
          ![row.baseId,row.flagId,row.ownerProfileId].every(validId) ||
          (row.squadId === '' ? row.members !== 1 : !validId(row.squadId)) ||
          typeof row.ownerSteamId !== 'string' || !/^765611\d{11}$/.test(row.ownerSteamId) ||
          rows.has(row.baseId)) throw new Error();
      rows.set(row.baseId, row);
    }
    request.rows = rows;
    request.note = 'Срок считаем с последнего выхода. Для отряда берём последние вход и выход по всему составу. Время местное.';
    request.until = performance.now() + 60000;
    setTimeout(() => {
      if (currentBaseReview() === request && state.worldTab === 'bases') renderWorld();
    }, 60100);
  } catch (_) {
    request.note = 'Не удалось сверить владельцев, составы и время игры. Повторите проверку.';
  }
  request.loading = false;
  if (currentBaseReview() === request) {
    renderWorld();
    if (state.page === 'world' && document.activeElement === document.body)
      els.worldList.querySelector('[data-base-review="toggle"]')?.focus({preventScroll:true});
  }
}

function renderWorld() {
  if (!els.worldList || !els.worldKpis) return;
  const focusedControl = typeof document !== 'undefined' ? document.activeElement : null;
  const restoreFilterFocus = focusedControl && focusedControl.hasAttribute &&
    focusedControl.hasAttribute('data-world-coordinate-filter') && els.worldList.contains(focusedControl);
  const restoreFocus = () => {
    if (restoreFilterFocus) els.worldList.querySelector('[data-world-coordinate-filter]')?.focus({ preventScroll: true });
  };
  const world = state.world || {};
  const map = worldLayerPayload(world);
  const flagLayer = worldLayerCoverage(map, 'flags');
  const vehicleLayer = worldLayerCoverage(map, 'vehicles');
  const chestLayer = worldLayerCoverage(map, 'chests');
  const flags = flagLayer.rows;
  const economy = world.economy || {};
  const economyWallets = worldDataRows(Array.isArray(economy.wallets) ? economy.wallets : economy.leaderboard);
  const dataIssues = mapWorldDataIssues(map);
  if (worldDataHasErrors(world.vehicles)) dataIssues.push('транспорт');
  if ([economy.wallets, economy.leaderboard, economy.bankAccounts].some(worldDataHasErrors)) dataIssues.push('экономика');
  const dataWarning = dataIssues.length ? `Не удалось прочитать сохранение: ${[...new Set(dataIssues)].join(', ')}. Это ошибка данных, а не отсутствие объектов.` : '';
  const owners = new Set(flags.map(row => String(row.ownerSteamId || row.ownerName || '')).filter(Boolean));
  els.worldKpis.innerHTML = [
    ['Базы', worldLayerKpi(flagLayer)],
    ['Транспорт', worldLayerKpi(vehicleLayer)],
    ['Контейнеры', worldLayerKpi(chestLayer)],
    ['Владельцы в списке', flagLayer.hasArray ? owners.size : '—'],
    ['Кошельки', economyWallets.length]
  ].map(([label, value]) => `<article><span>${label}</span><b>${value}</b></article>`).join('');
  if (els.worldSource) els.worldSource.textContent = dataWarning || (world.snapshotPartial
    ? 'Часть данных не обновлена. Показаны доступные и предыдущие записи.'
    : 'Снимок сохранения получен; полнота указана для каждого списка');

  const receivedRows = worldRowsForTab();
  const checkBases = state.worldTab === 'bases' && currentBaseReview();
  const matchingRows = receivedRows.filter(row => {
    if (!checkBases) return worldRowMatches(row);
    const seen = reviewRow(row);
    return seen && worldRowMatches({...row, squadId: seen.squadId, membership: baseReviewType(seen)});
  }).filter(row =>
    state.worldTab !== 'containers' || !state.worldMissingCoordinatesOnly || Boolean(worldCoordinateReason(row)));
  if (checkBases) matchingRows.sort((a,b) => checkBases.rows.get(String(a.baseId)).lastActive - checkBases.rows.get(String(b.baseId)).lastActive);
  const isMWChest = row => state.worldTab === 'containers' &&
    (row.family === 'mw_chest' || row.class === 'MW_Chest');
  const mwRows = matchingRows.filter(isMWChest);
  const ordinaryRows = mwRows.length ? matchingRows.filter(row => !isMWChest(row)) : matchingRows;
  const rows = [...mwRows.slice(0,500), ...ordinaryRows.slice(0,500)];
  const selectedLayer = ({bases:flagLayer,vehicles:vehicleLayer,containers:chestLayer,owners:flagLayer})[state.worldTab];
  const coverageNote = selectedLayer ? worldLayerSummary(selectedLayer) : '';
  const coordinateCount = chestLayer.hasArray && (chestLayer.status !== 'unavailable' || chestLayer.receivedCount) ? chestLayer.coordinateUnavailableCount : '—';
  const coordinateFilter = state.worldTab === 'bases' ? baseReviewBar() : state.worldTab === 'containers' ? `<div class="button-row compact">
    <button type="button" class="btn ${state.worldMissingCoordinatesOnly ? 'primary' : ''}" data-world-coordinate-filter="1" aria-pressed="${state.worldMissingCoordinatesOnly ? 'true' : 'false'}">Без координат (${coordinateCount})</button>
    <span class="hint">Среди полученных записей. Вложенные объекты не приравниваются к точке на карте.</span></div>` : '';
  const headers = {
    bases: checkBases ? ['Владелец флага', 'Последний вход', 'Последний выход', 'Без игры', 'База', 'На карте']
      : ['ID', 'Владелец', 'Координаты', 'Статус'],
    vehicles: ['ID', 'Тип', 'Владелец', 'Состояние', 'Последний доступ'],
    containers: ['ID', 'Тип', 'Координаты', 'Снимок'],
    economy: ['Тип', 'Владелец', 'Баланс', 'Последнее изменение'],
    owners: ['Владелец', 'SteamID', 'Баз']
  }[state.worldTab];
  if (!rows.length) {
    if (checkBases && !checkBases.until) {
      els.worldList.innerHTML = coordinateFilter;
      return;
    }
    const filterActive = checkBases || state.worldSearch || (state.worldTab === 'containers' && state.worldMissingCoordinatesOnly);
    const empty = dataWarning || ((!filterActive && selectedLayer) ? coverageNote : 'По этому фильтру записей нет.');
    els.worldList.innerHTML = `${coordinateFilter}<div class="world-empty"><strong>${escapeHtml(empty)}</strong><span>${selectedLayer && !selectedLayer.hasArray ? 'Источник ещё не предоставляет этот список.' : 'Можно обновить снимок или изменить поиск.'}</span></div>${coverageNote ? `<div class="world-table-foot">${escapeHtml(coverageNote)}</div>` : ''}`;
    restoreFocus();
    return;
  }
  const body = rows.map((row,index) => {
    if (state.worldTab === 'bases') {
      const coords = [row.x, row.y, row.z].every(value => value != null) ? `${Number(row.x).toFixed(0)}, ${Number(row.y).toFixed(0)}, ${Number(row.z).toFixed(0)}` : '—';
      if (checkBases) {
        const seen = reviewRow(row);
        if (!seen) return '';
        const locate = worldObjectCoords(row) && !worldCoordinateReason(row)
          ? `<button class="btn" type="button" data-base-review="locate" data-key="${escapeAttr(row.baseId)}" aria-label="Показать базу ${escapeAttr(row.baseId)} на карте">Показать</button>`
          : 'Нет координат';
        const cells = [
          `<div><strong>${escapeHtml(row.ownerName || row.owner || row.ownerSteamId)}</strong><br><span class="hint">${escapeHtml(baseReviewType(seen))}</span></div>`,
          baseReviewTime(seen.lastLogin), baseReviewTime(seen.lastActive), `<b>${seen.days} дн.</b>`,
          `<div>#${escapeHtml(seen.baseId)}<br><span class="hint">${escapeHtml(coords)}</span></div>`, locate
        ];
        return `<tr>${cells.map((cell, i) => `<td data-label="${headers[i]}">${cell}</td>`).join('')}</tr>`;
      }
      return `<tr>${worldCell(row.baseId || row.elementId || row.id || row.name)}${worldCell(row.ownerName || row.owner || row.name || 'Без владельца')}${worldCell(coords, 'mono')}${worldCell(row.overtakeEndTime && row.overtakeEndTime > 0 ? 'Овертейк' : 'Активна')}</tr>`;
    }
    if (state.worldTab === 'vehicles') {
      const stateLabel = row.functional === 0 || row.functional === false ? 'Неисправен' : 'Рабочий';
      const owner = row.ownerName || row.owner || row.ownerSteamId || (row.ownerResolution === 'no-owner' ? 'Без владельца' : 'Не определён');
      const ownerNote = ({ 'profile-not-found': 'профиль не найден', 'lookup-failed': 'владелец не подтверждён' })[row.ownerResolution];
      const ownerLabel = ownerNote ? `${owner} (${ownerNote})` : owner;
      return `<tr>${worldCell(row.entityId || row.id)}${worldCell(row.asset || row.assetId || row.assetName || row.displayName)}${worldCell(ownerLabel)}${worldCell(stateLabel)}${worldCell(row.lastAccessUtc || row.lastAccess || '—')}</tr>`;
    }
    if (state.worldTab === 'containers') {
      const reason = worldCoordinateReason(row);
      const x = pick(row, ['x', 'X', 'locationX', 'LocationX'], NaN);
      const y = pick(row, ['y', 'Y', 'locationY', 'LocationY'], NaN);
      const z = pick(row, ['z', 'Z', 'locationZ', 'LocationZ'], NaN);
      const zKnown = (typeof z === 'number' || (typeof z === 'string' && z.trim() !== '')) && Number.isFinite(Number(z));
      const coords = reason || `${Number(x).toFixed(0)}, ${Number(y).toFixed(0)}, ${zKnown ? Number(z).toFixed(0) : 'Z не указана'}`;
    const heading = !mwRows.length ? '' : index===0 ? 'MW_Chest · '+mwRows.length :
      index===Math.min(mwRows.length,500) ? 'Стандартные сундуки · '+ordinaryRows.length : '';
    const group = heading ? '<tr><th scope="rowgroup" colspan="4">'+escapeHtml(heading)+'</th></tr>' : '';
      return group + `<tr>${worldCell(row.entityId || row.id || row.elementId)}${worldCell(row.asset || row.type || row.class)}${worldCell(coords, 'mono')}${worldCell(chestLayer.stale ? 'Предыдущий' : 'Данные сохранения')}</tr>`;
    }
    if (state.worldTab === 'economy') {
      const owner = row.name || row.ownerName || row.steamId || row.ownerSteamId || '—';
      const balance = row.walletBalance ?? row.accountBalance ?? row.moneyBalance ?? row.money ?? row.famePoints ?? row.fame ?? 0;
      return `<tr>${worldCell(row.kind)}${worldCell(owner)}${worldCell(balance, 'mono')}${worldCell(row.lastLoginUtc || row.updatedUtc || row.createdUtc || '—')}</tr>`;
    }
    return `<tr>${worldCell(row.ownerName || row.owner || row.name || 'Без владельца')}${worldCell(row.ownerSteamId || row.steamId, 'mono')}${worldCell(row.bases)}</tr>`;
  }).join('');
  els.worldList.innerHTML = `${coordinateFilter}<table class="world-table${checkBases ? ' base-review' : ''}"><thead><tr>${headers.map(header => `<th>${header}</th>`).join('')}</tr></thead><tbody>${body}</tbody></table><div class="world-table-foot">Показано ${rows.length} из ${matchingRows.length} по фильтру; получено ${receivedRows.length} записей${coverageNote ? ` · ${escapeHtml(coverageNote)}` : ''}</div>`;
  restoreFocus();
}

async function refreshWorld() {
  const [mapResult, vehiclesResult, economyResult] = await Promise.allSettled([
    requestMapSnapshotWithRetry(),
    api('/api/vehicles'),
    api('/api/economy')
  ]);
  if (mapResult.status === 'fulfilled') {
    const nextMap = mapPayloadFromResponse(mapResult.value) || {};
    state.world.map = nextMap;
    // Keep the same live-player reconciliation as the map page.  World is
    // often the first page opened after unlock, so it cannot rely on a map
    // page having warmed the PlayerArray cache first.
    const positioned = Array.isArray(nextMap.players) ? nextMap.players.filter(playerHasMapPosition) : [];
    if (!positioned.length) {
      try {
        await refreshPlayers(true);
        const livePlayers = Array.isArray(state.players) ? state.players.filter(playerHasMapPosition) : [];
        if (livePlayers.length) {
          state.world.map.players = livePlayers.map(player => Object.assign({}, player));
          state.world.map.playerSource = livePlayerSourceLabel(livePlayers);
        }
      } catch (_) {}
    }
  } else if (state.map && mapSnapshotHasUsefulData(state.map)) {
    state.world.map = Object.assign({}, state.map);
  }
  if (vehiclesResult.status === 'fulfilled') {
    const raw = unwrapApiEnvelope(vehiclesResult.value);
    state.world.vehicles = arrayFromPayload(raw, ['vehicles']);
    if (!state.world.vehicles.length && Array.isArray(raw)) state.world.vehicles = raw;
    state.world.vehiclesLoaded = true;
    state.world.vehicleCoverage = raw && !Array.isArray(raw) ?
      ((raw.worldLayerStatus && raw.worldLayerStatus.vehicles) || raw.vehicleCoverage || null) : null;
  }
  if (economyResult.status === 'fulfilled') state.world.economy = unwrapApiEnvelope(economyResult.value) || {};
  state.world.snapshotPartial = [mapResult, vehiclesResult, economyResult].some(result => result.status === 'rejected');
  renderWorld();
  const failed = [mapResult, vehiclesResult, economyResult]
    .map((result, index) => result.status === 'rejected' ? ['объекты на карте', 'транспорт', 'экономика'][index] : null)
    .filter(Boolean);
  failed.push(...mapWorldDataIssues(state.world.map));
  if (worldDataHasErrors(state.world.vehicles)) failed.push('транспорт');
  const economy = state.world.economy || {};
  if ([economy.wallets, economy.leaderboard, economy.bankAccounts].some(worldDataHasErrors)) failed.push('экономика');
  if (failed.length) {
    // Keep useful old/partial data visible, but never advance last-success time.
    throw new Error(`Не удалось обновить: ${failed.join(', ')}. Часть данных может быть устаревшей.`);
  }
}

function mapViewportGeometry() {
  const frame = els.mapFrame;
  if (!frame) return null;
  const rect = frame.getBoundingClientRect();
  const width = frame.clientWidth;
  const height = frame.clientHeight;
  if (!width || !height) return null;
  const size = Math.max(width, height);
  return { width, height, size, left: (width - size) / 2, top: (height - size) / 2,
    clientLeft: rect.left + frame.clientLeft, clientTop: rect.top + frame.clientTop };
}

function clampMapPan(pan) {
  const zoom = mapClampedZoom(state.mapZoom);
  const geometry = mapViewportGeometry();
  if (!geometry) return { x: 0, y: 0 };
  const maxX = Math.max(0, (zoom * geometry.size - geometry.width) / 2);
  const maxY = Math.max(0, (zoom * geometry.size - geometry.height) / 2);
  return {
    x: Math.max(-maxX, Math.min(maxX, Number(pan && pan.x) || 0)),
    y: Math.max(-maxY, Math.min(maxY, Number(pan && pan.y) || 0))
  };
}

function mapClampedZoom(value) {
  const geometry = mapViewportGeometry();
  const minimum = geometry ? Math.min(geometry.width, geometry.height) / geometry.size : 0.25;
  return Math.max(minimum, Math.min(state.map?.mapProfile?.id === 'south-r55' ? 8 : 4, Number(value) || 1));
}

function applyMapZoom() {
  const geometry = mapViewportGeometry();
  if (!geometry) return;
  const south = state.map?.mapProfile?.id === 'south-r55';
  if (south && !state.southViewportReady) {
    state.mapZoom = Math.min(geometry.width, geometry.height) / geometry.size;
    state.mapPan = { x: 0, y: 0 };
    state.southViewportReady = true;
  }
  const zoom = mapClampedZoom(state.mapZoom);
  state.mapZoom = zoom;
  state.mapPan = clampMapPan(state.mapPan);
  const transform = `translate3d(${state.mapPan.x.toFixed(2)}px, ${state.mapPan.y.toFixed(2)}px, 0) scale(${zoom})`;
  renderMapTiles();
  for (const layer of [els.mapImage, els.mapTileLayer, els.mapMarkers, els.mapSectors, els.mapTrails]) {
    if (!layer) continue;
    // Every geographical layer shares one square, even in a tall mobile frame.
    layer.style.width = `${geometry.size}px`;
    layer.style.height = `${geometry.size}px`;
    layer.style.left = `${geometry.left}px`;
    layer.style.top = `${geometry.top}px`;
    layer.style.transform = transform;
  }
  if (els.mapMarkers) els.mapMarkers.style.setProperty('--map-marker-scale', String(1 / zoom));
  if (els.mapSectors) els.mapSectors.style.setProperty('--map-label-scale', String(1 / zoom));
  if (els.mapZoomSlider) {
    els.mapZoomSlider.max = south ? '800' : '400';
    els.mapZoomSlider.min = String(Math.floor(Math.min(geometry.width, geometry.height) / geometry.size * 100));
    els.mapZoomSlider.value = String(Math.round(zoom * 100));
  }
  if (els.mapZoomReadout) els.mapZoomReadout.textContent = `${Math.round(zoom * 100)}%`;
  positionMapSelection();
  window.MidwayMap?.scheduleLayout();
}

function zoomMapAt(delta, evt) {
  const geometry = mapViewportGeometry();
  const oldZoom = mapClampedZoom(state.mapZoom);
  const newZoom = mapClampedZoom(oldZoom + Number(delta || 0));
  if (!geometry || newZoom === oldZoom) return;
  const anchorX = evt && Number.isFinite(evt.clientX) ? evt.clientX - (geometry.clientLeft + geometry.width / 2) : 0;
  const anchorY = evt && Number.isFinite(evt.clientY) ? evt.clientY - (geometry.clientTop + geometry.height / 2) : 0;
  const pan = state.mapPan || { x: 0, y: 0 };
  const baseX = (anchorX - pan.x) / oldZoom;
  const baseY = (anchorY - pan.y) / oldZoom;
  state.mapZoom = newZoom;
  state.mapPan = { x: anchorX - newZoom * baseX, y: anchorY - newZoom * baseY };
  applyMapZoom();
}

function mapWorldFromPointer(evt) {
  const geometry = mapViewportGeometry();
  if (!geometry || !state.map) return null;
  const zoom = mapClampedZoom(state.mapZoom);
  const pan = state.mapPan || { x: 0, y: 0 };
  const localX = (evt.clientX - geometry.clientLeft - geometry.width / 2 - Number(pan.x || 0)) / zoom + geometry.size / 2;
  const localY = (evt.clientY - geometry.clientTop - geometry.height / 2 - Number(pan.y || 0)) / zoom + geometry.size / 2;
  let px = localX / geometry.size;
  let py = localY / geometry.size;
  // Letterboxed margins are not world coordinates and cannot select an edge.
  if (px < 0 || px > 1 || py < 0 || py > 1) return null;
  const bounds = state.map.bounds || {};
  const minX = Number(bounds.minX ?? -768000);
  const maxX = Number(bounds.maxX ?? 768000);
  const minY = Number(bounds.minY ?? -768000);
  const maxY = Number(bounds.maxY ?? 768000);
  if (bounds.invertX ?? true) px = 1 - px;
  if (bounds.invertY ?? true) py = 1 - py;
  const worldX = minX + (maxX - minX) * px;
  const worldY = minY + (maxY - minY) * py;
  return {
    x: bounds.swapAxes ? worldY : worldX,
    y: bounds.swapAxes ? worldX : worldY
  };
}

function mapSectorLabel(point, map = state.map) {
  if (!point || !map) return '';
  const bounds = map.bounds || {};
  const profile = map.mapProfile;
  if (profile?.id === 'south-r55') {
    const x = Number(point.x), y = Number(point.y);
    if (!(x >= bounds.minX && x <= bounds.maxX && y >= bounds.minY && y <= bounds.maxY)) return '';
    return profile.rows[Math.floor((bounds.maxY-y)/profile.step)] + String(4-Math.floor((profile.gridX-x)/profile.step));
  }
  const percent = mapPercentFor(Number(point.x), Number(point.y), bounds);
  if (!Number.isFinite(percent.px) || !Number.isFinite(percent.py)) return '';
  const row = ['D', 'C', 'B', 'A', 'Z'][Math.max(0, Math.min(4, Math.floor(percent.py / 20)))];
  const col = ['4', '3', '2', '1', '0'][Math.max(0, Math.min(4, Math.floor(percent.px / 20)))];
  return `${row}${col}`;
}

function updateMapCursor(evt) {
  if (!els.mapCursorCoords) return;
  const point = mapWorldFromPointer(evt);
  if (!point) { els.mapCursorCoords.textContent = 'Наведите курсор на карту'; return; }
  const sector = mapSectorLabel(point);
  els.mapCursorCoords.textContent = `${sector ? `${sector} · ` : ''}X ${point.x.toFixed(0)} · Y ${point.y.toFixed(0)}`;
}

function mapDrawablePosition(obj, bounds) {
  if (worldCoordinateReason(obj)) return null;
  const rawX = Number(pick(obj, ['x', 'X', 'locationX', 'LocationX'], NaN));
  const rawY = Number(pick(obj, ['y', 'Y', 'locationY', 'LocationY'], NaN));
  if (!Number.isFinite(rawX) || !Number.isFinite(rawY)) return null;
  if (state.map?.mapProfile?.id === 'south-r55' && bounds &&
      (rawX < bounds.minX || rawX > bounds.maxX || rawY < bounds.minY || rawY > bounds.maxY)) return null;
  const { px, py } = mapPercentFor(rawX, rawY, bounds || {});
  if (!Number.isFinite(px) || !Number.isFinite(py) || px < -5 || px > 105 || py < -5 || py > 105) return null;
  return {rawX, rawY, px, py};
}

function mapKindLabel(kind) {
  return ({player:'Игрок',vehicle:'Транспорт',chest:'Сундук',flag:'Флаг'})[kind] || kind;
}

function mapKindIcon(kind, object) {
  if(kind==='vehicle' && typeof object?.garageIcon==='string'){
    const photo=/^\/assets\/garage\/[a-z0-9-]{1,48}\.(png|webp)$/.test(object.garageIcon);
    return '<span class="vehicle-art">'+(photo?'<img class="vehicle-thumbnail" alt="" src="'+escapeAttr(object.garageIcon)+'">':
      '<span class="vehicle-code">'+escapeHtml(String(object.entityId||'').slice(-4))+'</span>')+'</span>';
  }
  if (kind === 'vehicle' && object && window.ScumVehicleIcons) return window.ScumVehicleIcons.html(object);
  const shapes = {
    player:'<circle cx="12" cy="7" r="3" fill="currentColor" stroke="none"/><path d="M5 20v-2a7 7 0 0 1 14 0v2z" fill="currentColor" stroke="none"/>',
    vehicle:'<path d="m4 10 2-6h12l2 6M3 10h18v8H3zM6 18v3m12-3v3M6 13h2m8 0h2"/>',
    chest:'<path d="M3 7h18v14H3zM3 7l3-4h12l3 4M3 12h18M10 10h4v5h-4z"/>',
    flag:'<path d="M5 22V3m0 1h14l-3 5 3 5H5"/>'
  };
  return `<span class="map-glyph"><svg class="map-kind-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${shapes[kind] || shapes.flag}</svg></span>`;
}

function markerFor(obj, bounds, kind, title) {
  // World counts and rendering share the same projection/bounds predicate.
  // Player sentinel and freshness checks remain in the player pipeline.
  const position = mapDrawablePosition(obj, bounds);
  if (!position) return '';
  const {rawX, rawY, px, py} = position;
  const steamId = pick(obj, ['steamId', 'steam', 'userId'], '');
  const runtimeKey = pick(obj, ['runtimeKey'], '');
  const z = Number(pick(obj, ['z', 'Z', 'locationZ', 'LocationZ'], 0));
  if (kind === 'vehicle') title = window.ScumVehicleIcons?.resolve(obj)?.name || friendlyAssetName(pick(obj, ['assetId','asset','type'], title), 'vehicle');
  if (kind === 'flag') title = window.MidwayMap?.flagTitle(obj,title) || title;
  const caption = `${mapKindLabel(kind)} · ${title || pick(obj, ['name', 'Name'], '')}`;
  const label = `<span class="map-marker-label">${escapeHtml(kind==='player'?title:caption)}</span>`;
  return `<span class="map-marker-wrap ${kind}" style="left:${px}%;top:${py}%"
    data-map-marker="1"
    data-kind="${escapeAttr(kind)}"
    data-entity-id="${escapeAttr(obj.entityId || '')}"
    data-asset-id="${escapeAttr(window.ScumVehicleIcons?.identity(obj) || '')}"
    data-title="${escapeAttr(title)}"
    data-steam="${escapeAttr(steamId)}"
    data-name="${escapeAttr(pick(obj, ['name', 'Name', 'ownerName'], title || ''))}"
    data-runtime="${escapeAttr(runtimeKey)}"
    data-x="${escapeAttr(rawX)}"
    data-y="${escapeAttr(rawY)}"
    data-z="${escapeAttr(Number.isFinite(z) ? z : 0)}">
      ${label}
      <button type="button" class="marker ${kind}" aria-label="${escapeAttr(caption)}" title="${escapeAttr(caption)}">${kind==='player'?`<span class="map-player-avatar" ${/^\d{17}$/.test(String(steamId))?`data-steam-avatar="${escapeAttr(steamId)}"`:''}>${escapeHtml(String(title||'?').slice(0,2))}</span>`:mapKindIcon(kind, obj)}</button>
    </span>`;
}

function setMapSelection(selection) {
  state.mapSelection = selection || null;
  state.selectedMapContext = selection ? moduleReadContext() : null;
  renderMapSelection();
}

function positionMapSelection() {
  const selected = state.mapSelection, card = els.mapSelection, geometry = mapViewportGeometry();
  if (!card || !geometry || !selected || card.hidden) return;
  const point = mapPercentFor(Number(selected.x), Number(selected.y), state.map?.bounds || {});
  const zoom = mapClampedZoom(state.mapZoom), pan = state.mapPan || { x: 0, y: 0 };
  const x = geometry.width / 2 + pan.x + (point.px / 100 - .5) * geometry.size * zoom;
  const y = geometry.height / 2 + pan.y + (point.py / 100 - .5) * geometry.size * zoom;
  card.style.left = `${Math.max(10, Math.min(geometry.width - card.offsetWidth - 10, x + 18))}px`;
  card.style.top = `${Math.max(10, Math.min(geometry.height - card.offsetHeight - 10, y - card.offsetHeight / 2))}px`;
}

function renderMapSelection() {
  if (!els.mapSelection) return;
  if (state.mapSelection?.kind === 'cluster' && window.MidwayWorkspace?.renderMarkerChooser()) return;
  const selected = state.mapSelection;
  if (!selected) {
    els.mapSelection.hidden = true;
    els.mapSelection.innerHTML = '';
    return;
  }
  els.mapSelection.hidden = false;
  const title = selected.title || selected.name || selected.kind || 'Точка';
  const x = Number(selected.x || 0);
  const y = Number(selected.y || 0);
  const z = Number(selected.z || 0);
  const canOpenPlayer = selected.kind === 'player' && (selected.steamId || selected.name);
  const sector = mapSectorLabel({ x, y });
  const kind = { player: 'Игрок', vehicle: 'Транспорт', chest: 'Сундук', flag: 'Флаг' }[selected.kind] || 'Точка карты';
  const html = `
    <button type="button" class="map-card-close" data-map-selection-action="close" aria-label="Закрыть карточку">×</button>
    <div class="map-card-heading"><b>${escapeHtml(title)}</b><span>${escapeHtml(sector)}</span></div>
    <small>${kind}</small>
    ${selected.savedLocation ? '<p class="workspace-source">По последнему сохранению сервера. Положение могло измениться.</p>' : ''}
    <div class="map-card-field"><span>Координаты</span><b>${x.toFixed(0)} · ${y.toFixed(0)} · ${z.toFixed(0)}</b></div>
    ${selected.steamId ? `<div class="map-card-field"><span>Steam ID</span><b>${escapeHtml(selected.steamId)}</b></div>` : ''}
    ${['vehicle','chest'].includes(selected.kind) ? `<div class="map-card-field"><span>ID ${selected.kind === 'vehicle' ? 'транспорта' : 'сундука'}</span><b>${escapeHtml(selected.entityId || 'Не получен')}</b></div>` : ''}
    <div class="button-row compact">
      <button class="btn" data-map-selection-action="copy-coords">Координаты ⧉</button>
      ${selected.steamId ? '<button class="btn" data-map-selection-action="copy-id">Steam ID ⧉</button>' : ''}
      ${['vehicle','chest'].includes(selected.kind) && /^[0-9]+$/.test(String(selected.entityId || '')) ? '<button class="btn" data-map-selection-action="copy-entity-id">ID объекта ⧉</button>' : ''}
      ${canOpenPlayer && /^\d{17}$/.test(String(selected.steamId || '')) ? '<button class="btn" data-map-selection-action="player-inventory">Инвентарь</button><button class="btn" data-map-selection-action="player-statistics">Статистика</button>' : ''}
      ${canOpenPlayer ? '<button class="btn primary" data-map-selection-action="open-player">Открыть профиль</button>' : selected.readOnly ? '' : '<button class="btn" data-map-selection-action="use-coords">В поля телепорта</button>'}
      ${!selected.readOnly && ['vehicle','chest'].includes(selected.kind) && /^[0-9]+$/.test(String(selected.entityId || '')) ? `<button class="btn primary" data-container-inventory="${escapeAttr(selected.entityId)}">Инвентарь</button>` : ''}
    </div>`;
  if (els.mapSelection.innerHTML !== html) els.mapSelection.innerHTML = html;
  positionMapSelection();
  window.MidwayWorkspace?.selectionRendered();
}

function applySelectedMapCoords() {
  const selected = state.mapSelection;
  if (!selected || selected.readOnly) return;
  const x = Number(selected.x || 0).toFixed(0);
  const y = Number(selected.y || 0).toFixed(0);
  const z = Number(selected.z || 0).toFixed(0);
  if (els.teleportX) els.teleportX.value = x;
  if (els.teleportY) els.teleportY.value = y;
  if (els.teleportZ) els.teleportZ.value = z;
  if (els.playerActionX) els.playerActionX.value = x;
  if (els.playerActionY) els.playerActionY.value = y;
  if (els.playerActionZ) els.playerActionZ.value = z;
}

async function refreshEvents() {
  if (!els.recentEvents) return;
  const context = currentLogContext(), request = state.recentEventsRequest = {};
  const [chatData, actionData] = await Promise.all([
    api('/api/chat?limit=80').catch(() => []),
    api('/api/action-log?limit=30').catch(() => [])
  ]);
  if (!moduleReadContextMatches(context) || state.recentEventsRequest !== request) return;
  const chat = Array.isArray(chatData) ? chatData : (chatData.recent || []);
  const actions = Array.isArray(actionData) ? actionData : [];
  const list = chat.concat(actions).sort((a, b) => eventTime(b) - eventTime(a));
  els.recentEvents.innerHTML = renderEvents(list.slice(0, 8));
}

// staff audit surface.  Midway keeps this strictly read-only:
// reads the action journal once; command receipts and background checks are
// views of that journal, not duplicate event/diagnostic endpoints.
function auditRedactText(value) {
  return String(value ?? '')
    .replace(/(api[-_ ]?key|token|secret|password|authorization|cookie|install\.key)\s*[:=]\s*([^\s,;]+)/gi, '$1=[REDACTED]')
    .replace(/Bearer\s+[A-Za-z0-9._~+/=-]+/gi, 'Bearer [REDACTED]')
    .slice(0, 600);
}

function auditRedactValue(value, key = '', depth = 0) {
  const keyText = String(key || '').toLowerCase();
  if (/(api[-_ ]?key|token|secret|password|authorization|cookie|install\.key)/i.test(keyText)) return '[REDACTED]';
  if (depth > 3) return '[nested]';
  if (typeof value === 'string') return auditRedactText(value);
  if (Array.isArray(value)) return value.slice(0, 30).map(item => auditRedactValue(item, '', depth + 1));
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).slice(0, 60).map(([name, item]) => [name, auditRedactValue(item, name, depth + 1)]));
  }
  return value;
}

function auditRecordValue(record, keys, fallback = '') {
  for (const key of keys) {
    if (record && record[key] !== undefined && record[key] !== null && record[key] !== '') return record[key];
  }
  return fallback;
}

const AUDIT_ACTION_NAMES = Object.freeze({
  vehicle_rental_cleanup: 'Проверка истёкшей аренды', operations_stats_scan: 'Обновление статистики',
  player_command: 'Команда игрока', player_command_queue: 'Приём команды игрока',
  mutation_queue: 'Очередь игровых действий', base_loot_chests: 'Поиск сундуков',
  base_loot_collector: 'Сбор лута', server_kill_feed_broadcast: 'Сообщение об убийстве',
  server_kill_feed_log_broadcast: 'Сообщение об убийстве', 'operator-console': 'Серверная консоль',
  'server-command': 'Команда RCON', admin_exec: 'Команда администратора',
  scheduled_events_run: 'Запуск по расписанию', chat_broadcast: 'Объявление сервера',
  welcome_pack: 'Стартовый набор', daily_pack: 'Ежедневный набор', battlepass: 'Награда Battlepass',
  vehicle_rental: 'Аренда транспорта', item_upgrade: 'Улучшение предмета', money_transfer: 'Перевод денег'
});

// The legacy `ok` flag is false for both rejected and unverified deliveries.
// Read explicit aggregate receipt fields; never infer proof from child rows.
function deliveryRecordOutcome(record) {
  const receipts = [];
  let value = record;
  for (let depth = 0; depth < 5 && value && typeof value === 'object' && !Array.isArray(value); depth++) {
    receipts.push(value);
    value = value.details || value.data || value.result;
  }
  const states = receipts.flatMap(row => [row.confirmation, row.status, row.outcome]).filter(value => typeof value === 'string');
  if (receipts.some(row => row.partial === true) || states.includes('partial-unconfirmed')) return 'partial';
  if (states.some(value => ['failed', 'rejected', 'not-dispatched', 'target-revalidation-failed'].includes(value))) return 'failed';
  if (receipts.some(row => row.gameplayConfirmed === true)) return 'confirmed';
  if (receipts.some(row => row.transportDispatched === true) || states.some(value =>
    ['transport-dispatched-no-readback', 'dispatched-unconfirmed', 'accepted-unverified'].includes(value))) return 'unconfirmed';
  return null;
}

function auditNormalizeRecord(record, kind = 'actions') {
  const source = record && typeof record === 'object' ? record : { value: record };
  const d = source.details && typeof source.details === 'object' ? source.details : {};
  const action = String(auditRecordValue(source, ['action', 'type', 'event', 'route', 'commandName'], 'unknown'));
  const command = auditRedactText(d.command || d.commandText || source.commandText || source.command || '');
  const name = auditRecordValue(source, ['actorName', 'actor', 'name', 'playerName', 'steamId', 'source'], '');
  const system = !name;
  let summary = String(auditRecordValue(source, ['message', 'description', 'result'], '') || '');
  let status = String(d.lifecycle || d.status || source.status || source.outcome || '');
  const queued = d.queued === true || action === 'player_command_queue' || /поставлен.*очеред|queued|accepted/.test(summary.toLowerCase());
  const failed = source.ok === false || source.success === false || /fail|reject|error|denied/.test(status);
  const delivery = deliveryRecordOutcome(source);
  const uncertain = delivery === 'unconfirmed' || /uncertain|reconciliation|unconfirmed/.test(status) || d.uncertain === true;
  if (summary === 'queued' || summary === 'accepted') summary = 'Команда принята в очередь. Итог появится отдельной записью.';
  if (summary === 'handled=true') summary = queued ? 'Команда принята модулем. Результат игрового действия записывается отдельно.' : 'Команда обработана модулем.';
  const rental = d.result && d.result.data || {};
  const background = action === 'operations_stats_scan' || (action === 'vehicle_rental_cleanup' && source.ok === true && Number(rental.expired) === 0 && Number(d.settled || 0) === 0 && Number(d.merged || 0) === 0 && rental.writeFailed !== true);
  if (action === 'vehicle_rental_cleanup' && source.ok === true) {
    summary = 'Проверено записей аренды: ' + (rental.checked ?? 'не указано') + '. Истекло: ' + (rental.expired ?? 'не указано') + '.';
  }
  if (action === 'operations_stats_scan' && source.ok === true) summary = 'Первичное чтение игровых журналов завершено.';
  if (/broadcast through MiscStatics global chat/i.test(summary)) summary = 'Сообщение передано серверному чату.';
  const category = command || /player_command|operator-console|server-command|admin_exec/.test(action) ? 'commands' : background ? 'background' : 'actions';
  return {
    raw: auditRedactValue(source), kind: category, action, command,
    title: AUDIT_ACTION_NAMES[action] || (/[а-яё]/i.test(action) ? action : 'Действие модуля'),
    time: auditRecordValue(source, ['timestampUtc', 'utc', 'time', 'at', 'createdAt', 'startedAt', 'when'], ''),
    actor: auditRedactText(name || 'Инициатор не указан'),
    target: auditRedactText(source.targetName || source.targetSteamId || d.targetName || ''),
    status: delivery === 'partial' ? 'Отправлено частично' : delivery === 'failed' ? 'Ошибка' : delivery === 'confirmed' ? 'Подтверждено в игре' : uncertain ? 'Не подтверждено' : failed ? 'Ошибка' : queued ? 'В очереди' : source.ok === true ? 'Завершено' : 'Состояние неизвестно',
    statusClass: delivery === 'partial' || delivery === 'failed' ? 'is-bad' : delivery === 'confirmed' ? 'is-ok' : uncertain ? 'is-neutral' : failed ? 'is-bad' : queued ? 'is-neutral' : source.ok === true ? 'is-ok' : 'is-neutral',
    summary: auditRedactText(summary || 'Подробности доступны в технической записи.'),
    background, system
  };
}

function auditRowsFromPayload(data, kind) {
  return arrayFromPayload(data, ['actions', 'commands', 'events', 'recent', 'entries', 'rows', 'trace']).map(row => auditNormalizeRecord(row, kind));
}

function auditCurrentRows() {
  const wanted = state.auditTab || 'actions';
  return (state.auditRows || []).filter(row => wanted === 'actions' ? !row.background : row.kind === wanted);
}

function renderAudit() {
  if (!els.auditList) return;
  const query = String(state.auditSearch || '').trim().toLowerCase();
  const limit = Math.max(1, Number(els.auditLimit && els.auditLimit.value || 100));
  const allRows = auditCurrentRows();
  const rows = allRows.filter(row => !query || [row.title, row.action, row.command, row.actor, row.target, row.status, row.summary].join(' ').toLowerCase().includes(query)).slice(0, limit);
  const markup = rows.length ? rows.map(row => `
    <article class="operator-audit-row">
      <div class="operator-audit-heading"><strong>${escapeHtml(row.title)}</strong><span class="audit-status ${row.statusClass}">${escapeHtml(row.status)}</span><time>${escapeHtml(fmtTime(row.time) || '—')}</time></div>
      <div class="operator-audit-actor">${escapeHtml(row.actor)}${row.target ? ' → ' + escapeHtml(row.target) : ''}</div>
      ${row.command ? '<code class="operator-audit-command">' + escapeHtml(row.command) + '</code>' : ''}
      <p>${escapeHtml(row.summary)}</p>
      <details class="audit-details"><summary>Техническая запись</summary><pre>${escapeHtml(JSON.stringify(row.raw, null, 2))}</pre></details>
    </article>`).join('') : '<div class="audit-empty">В этом разделе нет записей за загруженный период.</div>';
  if (state.auditMarkup !== markup) {
    const opened = new Set([...els.auditList.querySelectorAll('details[open] pre')].map(pre => pre.textContent));
    els.auditList.innerHTML = markup;
    state.auditMarkup = markup;
    if (opened.size) for (const detail of els.auditList.querySelectorAll('details')) {
      detail.open = opened.has(detail.querySelector('pre')?.textContent);
    }
  }
  if (els.auditMeta) els.auditMeta.textContent = [
    state.auditFailed ? 'Не удалось обновить журнал' : '',
    `${rows.length} из ${allRows.length} · новые сверху`, fmtTime(state.auditRefreshedAt)
  ].filter(Boolean).join(' · ');
  document.querySelectorAll('[data-audit-tab]').forEach(tab => {
    const selected = tab.dataset.auditTab === state.auditTab;
    tab.classList.toggle('active', selected); tab.setAttribute('aria-selected', String(selected));
  });
}

function currentLogContext() {
  if (!state.logContext) state.logContext = moduleReadContext();
  if (!moduleReadContextMatches(state.logContext)) {
    state.logContext = moduleReadContext();
    state.chat = []; state.kills = []; state.actionLog = []; state.auditRows = [];
    state.chatAuxLoaded = {}; state.chatAuxLoading = {};
    state.auditLoading = null; state.auditRefreshedAt = 0; state.auditMarkup = ''; state.auditFailed = false;
    state.chatRenderSignature = null; state.selectedKillKey = '';
    for (const node of [els.auditList, els.killsList, els.chatList, els.auditMeta, els.recentEvents,
      els.traceLog, els.serverLog, els.runtimeLog, els.actionLog]) node?.replaceChildren();
    if (els.refreshAudit) els.refreshAudit.disabled = false;
  }
  return state.logContext;
}

async function refreshAudit() {
  const context = currentLogContext();
  if (state.auditLoading) return state.auditLoading;
  if (els.refreshAudit) els.refreshAudit.disabled = true;
  if (els.auditMeta) els.auditMeta.textContent = 'Загружаю журнал…';
  state.auditLoading = readAudit(context);
  return state.auditLoading;
}

async function readAudit(context) {
  try {
    // Native event-log aliases action-log. Read once, classify actual records;
    // command-trace is diagnostics, not a second command history.
    const data = await api('/api/action-log?limit=1000');
    if (!moduleReadContextMatches(context)) return;
    // This is a single log. Redaction and display limits can make distinct entries look identical.
    state.auditRows = auditRowsFromPayload(data, 'actions').sort((a, b) => logTimeMillis(b.time) - logTimeMillis(a.time));
    state.auditFailed = false;
    state.auditRefreshedAt = Date.now();
    renderAudit();
  } catch (error) {
    if (!moduleReadContextMatches(context)) return;
    state.auditFailed = true;
    renderAudit();
    throw error;
  } finally {
    if (state.logContext === context) {
      state.auditLoading = null;
      if (els.refreshAudit) els.refreshAudit.disabled = false;
    }
  }
}

function setAuditTab(tab) {
  state.auditTab = ['actions', 'commands', 'background'].includes(tab) ? tab : 'actions';
  renderAudit();
}

function taskConfigPayload(data) {
  const result = readModuleConfigResult(data, 'scheduled-events');
  return result.available ? result.config : {};
}

function taskArrayValue(config, keys) {
  for (const key of keys) {
    if (Array.isArray(config && config[key])) return config[key];
    if (config && config[key] && typeof config[key] === 'object') {
      const nested = arrayFromPayload(config[key], keys);
      if (nested.length) return nested;
    }
  }
  return [];
}

function taskField(job, keys, fallback = '') {
  return auditRecordValue(job || {}, keys, fallback);
}

function taskJobTitle(job, index) {
  return String(taskField(job, ['Name', 'name', 'Title', 'title'], `Задание #${index + 1}`) || `Задание #${index + 1}`).trim();
}

function taskModeLabel(mode) {
  const value = String(mode || '').toLowerCase();
  return value === 'command' ? 'Команда' : value === 'worldevent' || value === 'world_event' ? 'World event' : value === 'itemset' || value === 'item_set' ? 'Набор предметов' : mode || 'Не указан';
}

function taskRunRows() {
  return (Array.isArray(state.taskRuns) ? state.taskRuns : []).filter(row => {
    const text = `${row.action} ${row.summary}`.toLowerCase();
    return /schedul|планиров|job|задан|world.?event|item.?set/.test(text);
  });
}

function renderTasks() {
  if (!els.taskList) return;
  const jobs = Array.isArray(state.taskJobs) ? state.taskJobs : [];
  const runs = taskRunRows();
  const enabled = jobs.filter(job => taskField(job, ['Enabled', 'enabled'], true) !== false).length;
  const search = String(state.taskSearch || '').trim().toLowerCase();
  if (els.taskKpis) {
    els.taskKpis.innerHTML = [
      `<article><strong>${jobs.length}</strong><span>заданий</span></article>`,
      `<article><strong>${enabled}</strong><span>включено</span></article>`,
      `<article><strong>${runs.length}</strong><span>запусков в журнале</span></article>`,
      `<article><strong>${taskField(state.taskConfig || moduleConfig('scheduled-events'), ['PollIntervalMs', 'pollIntervalMs'], '—')}</strong><span>интервал, мс</span></article>`
    ].join('');
  }
  document.querySelectorAll('[data-task-tab]').forEach(tab => tab.classList.toggle('active', tab.dataset.taskTab === state.taskTab));
  if (state.taskTab === 'runs') {
    if (!runs.length) {
      els.taskList.innerHTML = '<div class="task-empty">Запусков планировщика в журнале пока нет.</div>';
      return;
    }
    const filteredRuns = runs.filter(row => !search || `${row.action} ${row.actor} ${row.target} ${row.status} ${row.summary}`.toLowerCase().includes(search));
    els.taskList.innerHTML = `<div class="task-run-list">${filteredRuns.slice(0, 250).map(row => `<article class="task-run"><div><b>${escapeHtml(row.action)}</b><small>${escapeHtml(fmtTime(row.time) || '—')} · ${escapeHtml(row.actor || 'планировщик')}</small></div><span class="audit-status ${/ошиб|fail|reject/i.test(row.status) ? 'is-bad' : /ok|успеш|done/i.test(row.status) ? 'is-ok' : 'is-neutral'}">${escapeHtml(row.status)}</span><p>${escapeHtml(row.summary)}</p></article>`).join('')}</div>`;
    return;
  }
  const filtered = jobs.filter((job, index) => !search || `${taskJobTitle(job, index)} ${taskField(job, ['Mode', 'mode'])} ${taskField(job, ['CommandTemplate', 'commandTemplate'])} ${taskField(job, ['Announcement', 'announcement'])}`.toLowerCase().includes(search));
  if (!filtered.length) {
    els.taskList.innerHTML = '<div class="task-empty">Заданий пока нет или поиск ничего не нашёл.</div>';
    return;
  }
  els.taskList.innerHTML = `<div class="task-grid">${filtered.map((job, index) => {
    const isEnabled = taskField(job, ['Enabled', 'enabled'], true) !== false;
    const mode = taskModeLabel(taskField(job, ['Mode', 'mode'], ''));
    const schedule = taskField(job, ['ScheduleTimes', 'scheduleTimes', 'Cron', 'cron', 'IntervalMinutes', 'intervalMinutes'], '—');
    const command = taskField(job, ['CommandTemplate', 'commandTemplate', 'WorldEventClass', 'worldEventClass', 'ItemSet', 'itemSet'], '—');
    return `<article class="task-card"><div class="task-card-head"><div><h3>${escapeHtml(taskJobTitle(job, index))}</h3><span>${escapeHtml(mode)}</span></div><span class="task-enabled ${isEnabled ? 'is-on' : 'is-off'}">${isEnabled ? 'Включено' : 'Выключено'}</span></div><dl><div><dt>Расписание</dt><dd>${escapeHtml(String(schedule))}</dd></div><div><dt>Действие</dt><dd>${escapeHtml(String(command))}</dd></div><div><dt>Анонс</dt><dd>${escapeHtml(String(taskField(job, ['Announcement', 'announcement'], '—')))}</dd></div></dl></article>`;
  }).join('')}</div>`;
}

async function refreshTasks() {
  if (state.taskLoading) return;
  const context = moduleReadContext();
  state.taskLoading = true;
  if (els.refreshTasks) {
    els.refreshTasks.disabled = true;
    els.refreshTasks.setAttribute('aria-busy', 'true');
  }
  if (els.taskSource) els.taskSource.textContent = 'Загружаю состояние планировщика...';
  try {
    const results = await Promise.allSettled([
      api(moduleConfigReadRoute('scheduled-events')),
      api('/api/module-state?key=scheduled-events'),
      api('/api/action-log?limit=500')
    ]);
    if (!moduleReadContextMatches(context)) return;
    const configRead = results[0].status === 'fulfilled' ? readModuleConfigResult(results[0].value, 'scheduled-events')
      : { available: false, error: moduleConfigReadMessage('read_failed') };
    const config = configRead.available ? configRead.config : {};
    const runtime = results[1].status === 'fulfilled' ? unwrapApiEnvelope(results[1].value) : {};
    state.taskConfig = config;
    const jobs = taskArrayValue(config, ['Jobs', 'jobs']);
    const runtimeJobs = taskArrayValue(runtime, ['Jobs', 'jobs']);
    state.taskJobs = configRead.available ? jobs : runtimeJobs;
    state.taskRuns = results[2].status === 'fulfilled' ? auditRowsFromPayload(results[2].value, 'actions') : [];
    renderTasks();
    if (els.taskSource) {
      const source = configRead.available ? 'прочитанный конфиг расписания' : results[1].status === 'fulfilled' ? 'состояние планировщика' : 'недоступен';
      els.taskSource.textContent = `Источник: ${source} · только чтение · ${state.taskJobs.length} заданий${configRead.available ? '' : `. ${configRead.error}`}`;
    }
  } finally {
    state.taskLoading = false;
    if (els.refreshTasks) {
      els.refreshTasks.disabled = false;
      els.refreshTasks.removeAttribute('aria-busy');
    }
  }
}

function setTaskTab(tab) {
  state.taskTab = ['jobs', 'runs'].includes(tab) ? tab : 'jobs';
  renderTasks();
}

function eventTime(event) {
  const raw = event && (event.timestampUtc || event.utc || event.time || event.at || event.startedAt || event.expiresAt || event.createdAt);
  return logTimeMillis(raw);
}

function renderEvents(list) {
  return list.length ? list.map(e => {
    const actor = e.source === 'panel' && (e.targetName || e.targetSteamId)
      ? `Панель -> ${e.targetName || e.targetSteamId}`
      : (e.name || e.steamId || e.source || '');
    const kind = e.action || e.type || '';
    const stamp = e.timestampUtc || e.utc || '';
    const message = e.message || e.result || (e.ok === false ? 'не выполнено' : '');
    return `<article class="event">
    <div class="meta"><span>${escapeHtml(kind)}</span><span>${escapeHtml(fmtTime(stamp))}</span></div>
    ${actor ? `<small>${escapeHtml(actor)}</small>` : ''}
    <div>${escapeHtml(message)}</div>
  </article>`;
  }).join('') : '<div class="event">Событий пока нет.</div>';
}

function eventMatches(event, query) {
  if (!query) return true;
  return JSON.stringify(event || {}).toLowerCase().includes(query.toLowerCase());
}

async function refreshSquads() {
  const data = await api('/api/squads');
  const payload = unwrapApiEnvelope(data);
  if (payload && typeof payload === 'object' && Array.isArray(payload.squads)) {
    state.squads = payload.squads;
    renderSquads();
    return;
  }
  const rows = Array.isArray(payload)
    ? payload
    : arrayFromPayload(payload || data, ['rows', 'members', 'squads']);
  const grouped = new Map();
  for (const row of rows) {
    const id = pick(row, ['squadId', 'id'], '');
    const key = id || pick(row, ['squadName', 'name'], 'squad');
    if (!grouped.has(key)) grouped.set(key, Object.assign({}, row, { members: [] }));
    const squad = grouped.get(key);
    const memberName = pick(row, ['memberName', 'name'], '');
    const memberSteam = pick(row, ['memberSteamId', 'steamId'], '');
    if (memberName || memberSteam) squad.members.push({
      name: memberName,
      steamId: memberSteam,
      memberId: pick(row, ['memberId'], ''),
      squadId: id,
      squadName: pick(row, ['squadName', 'name'], ''),
      rank: pick(row, ['memberRank', 'rank'], '')
    });
  }
  state.squads = Array.from(grouped.values());
  renderSquads();
}

function renderSquads() {
  const q = els.squadSearch ? els.squadSearch.value.trim() : '';
  const list = state.squads.filter(item => eventMatches(item, q));
  if (els.squadsList) els.squadsList.className = 'squad-list';
  const rankLabel = rank => {
    const value = Number(rank || 0);
    if (value >= 4) return 'Лидер';
    if (value === 3) return 'Заместитель';
    if (value === 2) return 'Офицер';
    if (value === 1) return 'Боец';
    return 'Участник';
  };
  const formatScore = value => {
    const number = Number(value || 0);
    return Number.isFinite(number) ? number.toLocaleString('ru-RU', { maximumFractionDigits: 1 }) : '-';
  };
  const squadKey = (item, index) => String(pick(item, ['squadId', 'id'], '') || pick(item, ['squadName', 'name', 'Name'], '') || `squad-${index}`);
  if (state.selectedSquadKey && !list.some((item, index) => squadKey(item, index) === state.selectedSquadKey)) {
    state.selectedSquadKey = '';
  }
  els.squadsList.innerHTML = list.length ? list.map((item, index) => {
    const members = (item.members || []).slice().sort((a, b) =>
      Number(b.rank || 0) - Number(a.rank || 0) ||
      String(a.name || a.steamId || '').localeCompare(String(b.name || b.steamId || ''))
    );
    const key = squadKey(item, index);
    const open = state.selectedSquadKey === key;
    const name = pick(item, ['squadName', 'name', 'Name'], 'Отряд');
    const leader = members.find(member => Number(member.rank || 0) >= 4) || members[0] || {};
    const memberLimit = pick(item, ['memberLimit'], '');
    const lastSeen = pick(item, ['lastMemberLoginUtc', 'lastMemberLogoutUtc'], '');
    const description = pick(item, ['information', 'message'], '');
    const memberRows = members.length ? members.map(member => `<div class="member-row ${Number(member.rank || 0) >= 4 ? 'leader' : ''}">
      <button class="member-main" type="button" data-squad-member="true" data-steam="${escapeAttr(member.steamId || '')}" data-name="${escapeAttr(member.name || '')}">
        <span class="member-name">${escapeHtml(member.name || member.steamId || 'Участник')}</span>
        <span class="member-rank">${escapeHtml(rankLabel(member.rank))}</span>
      </button>
      <button class="mini-action danger squad-kick-btn" type="button" data-squad-kick="true" data-member-id="${escapeAttr(member.memberId || '')}" data-squad-id="${escapeAttr(member.squadId || '')}" data-steam="${escapeAttr(member.steamId || '')}" data-name="${escapeAttr(member.name || '')}" data-squad-name="${escapeAttr(member.squadName || name || '')}">Исключить</button>
    </div>`).join('') : '<div class="member-row empty-member"><span class="member-name">Участники не найдены</span><span class="member-rank">-</span></div>';
    return `<article class="squad-list-card ${open ? 'is-open' : ''}">
      <button class="squad-summary-row" type="button" data-squad-open="${escapeAttr(key)}" aria-expanded="${open ? 'true' : 'false'}">
        <div class="squad-icon" aria-hidden="true">SQ</div>
        <div class="squad-title">
          <h3 class="squad-name">${escapeHtml(name)}</h3>
          <span class="squad-count">${members.length}${memberLimit ? ` / ${escapeHtml(memberLimit)}` : ''} участников</span>
        </div>
        <div class="squad-summary-stats">
          <span><b>${escapeHtml(formatScore(pick(item, ['score'], 0)))}</b><small>очки</small></span>
          <span><b>${escapeHtml(leader.name || leader.steamId || '-')}</b><small>лидер</small></span>
          <span><b>${escapeHtml(lastSeen ? fmtTime(lastSeen) : '-')}</b><small>активность</small></span>
        </div>
        <span class="squad-open-pill">${open ? 'Скрыть' : 'Открыть'}</span>
      </button>
      ${open ? `<div class="squad-detail-panel">
        ${description ? `<p class="squad-desc">${escapeHtml(description)}</p>` : '<p class="squad-desc muted-line">Описание отряда не задано.</p>'}
        <div class="squad-detail-grid">
          <span><b>${escapeHtml(formatScore(pick(item, ['score'], 0)))}</b><small>очки отряда</small></span>
          <span><b>${escapeHtml(leader.name || leader.steamId || '-')}</b><small>лидер</small></span>
          <span><b>${escapeHtml(members.length)}${memberLimit ? ` / ${escapeHtml(memberLimit)}` : ''}</b><small>состав</small></span>
        </div>
        <div class="squad-members-list">${memberRows}</div>
      </div>` : ''}
    </article>`;
  }).join('') : '<div class="empty-state">Данные по отрядам пока не найдены.</div>';
}

async function refreshChat() {
  const context = currentLogContext();
  const request = state.chatRequest = {};
  const data = await api('/api/chat?limit=300');
  if (!moduleReadContextMatches(context) || request !== state.chatRequest) return;
  state.chat = arrayFromPayload(data, ['chat', 'messages', 'recent', 'events']);
  renderChat();
}

async function refreshChatAuxChannel(channel, force = false) {
  if (channel !== 'killfeed' && channel !== 'nedjin') return;
  const context = currentLogContext(), loading = state.chatAuxLoading;
  if (!force && state.chatAuxLoaded[channel]) return;
  if (state.chatAuxLoading[channel]) return state.chatAuxLoading[channel];
  state.chatAuxLoading[channel] = (async () => {
    if (channel === 'killfeed') {
      const data = await api('/api/kills');
      if (!moduleReadContextMatches(context) || state.chatAuxLoading !== loading) return;
      state.kills = normalizeKillEvents(arrayFromPayload(data, ['kills', 'events', 'recent', 'rows']));
    } else if (channel === 'nedjin') {
      const data = await api('/api/action-log?limit=300');
      if (!moduleReadContextMatches(context) || state.chatAuxLoading !== loading) return;
      state.actionLog = arrayFromPayload(data, ['actions', 'events', 'recent', 'rows']);
    }
    state.chatAuxLoaded[channel] = true;
  })().finally(() => {
    loading[channel] = null;
  });
  return state.chatAuxLoading[channel];
}

function renderChat() {
  const q = els.chatSearch ? els.chatSearch.value.trim() : '';
  const channel = els.chatChannel ? els.chatChannel.value : 'global';
  const list = dedupeChatMessages(chatRowsForChannel(channel).filter(item => {
    const itemChannel = normalizeChatChannel(item);
    return !['killfeed', 'nedjin', 'command'].includes(itemChannel) && (channel === 'all' || itemChannel === channel) && eventMatches(item, q);
  })).sort((a, b) => eventTime(b) - eventTime(a));
  if (!els.chatList) return;
  const meta = document.getElementById('chatReadMeta');
  if (meta) meta.textContent = `${list.length} сообщений · новые сверху · убийства и команды находятся в своих разделах`;

  // Chat refreshes frequently, while most polls return the identical set of
  // messages.  Avoid replacing the scroll surface in that case: recreating
  // all rows made the composer and the reader's scroll position jump.
  const renderContext = `${channel}\u001f${q}`;
  const renderSignature = `${renderContext}\u001e${list.map(event => {
    try { return JSON.stringify(event); } catch (_) { return String(eventTime(event)); }
  }).join('\u001d')}`;
  if (state.chatRenderSignature === renderSignature) return;

  const sameView = state.chatRenderContext === renderContext;
  const oldScrollTop = els.chatList.scrollTop;
  const oldScrollHeight = els.chatList.scrollHeight;
  els.chatList.classList.add('chat-container');
  els.chatList.innerHTML = renderChatMessages(list);

  if (sameView && oldScrollTop > 4) {
    // Rows are newest-first.  Compensate the height added above the visible
    // row so a player reading older messages stays on the same conversation.
    const maxScrollTop = Math.max(0, els.chatList.scrollHeight - els.chatList.clientHeight);
    els.chatList.scrollTop = Math.min(maxScrollTop, Math.max(0, oldScrollTop + (els.chatList.scrollHeight - oldScrollHeight)));
  } else {
    els.chatList.scrollTop = 0;
  }
  state.chatRenderContext = renderContext;
  state.chatRenderSignature = renderSignature;
}

function chatRowsForChannel(channel) {
  return Array.isArray(state.chat) ? state.chat : [];
}

function fmtChatTime(event) {
  const ms = eventTime(event);
  if (!ms) return '';
  const dt = new Date(ms);
  return dt.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

function chatActor(event) {
  if (!event) return 'Сервер';
  if (event.source === 'panel' && (event.targetName || event.targetSteamId)) {
    return repairMojibakeText(`Панель -> ${event.targetName || event.targetSteamId}`);
  }
  return repairMojibakeText(event.name || event.player || event.playerName || event.nickname || event.steamId || event.source || 'Сервер');
}

function chatSteamId(event) {
  return String(pick(event || {}, ['steamId', 'SteamId', 'steam', 'playerSteamId', 'sourceSteamId', 'targetSteamId'], '') || '').trim();
}

function chatText(event) {
  if (!event) return '';
  return repairMojibakeText(event.message || event.text || event.body || event.result || (event.ok === false ? 'не выполнено' : ''));
}

function killEventToChatRow(event) {
  const killer = cleanKillParticipantName(pick(event, ['killerName', 'killer', 'attackerName', 'attacker'], '') || killTextParticipant(event, 'killer')) || 'PVE';
  const victim = cleanKillParticipantName(pick(event, ['victimName', 'victim', 'targetName', 'target'], '') || killTextParticipant(event, 'victim')) || 'игрок';
  const weaponRaw = parseKillWeapon(event);
  const sourceLabel = killSourceLabel(event, killer, victim);
  const distance = parseKillDistance(event);
  const details = [
    victim,
    sourceLabel ? `${weaponRaw ? 'оружие' : 'причина'}: ${sourceLabel}` : '',
    distance !== '' && Number.isFinite(Number(distance)) ? `${Math.round(Number(distance))} м` : ''
  ].filter(Boolean).join(' • ');
  return Object.assign({}, event, {
    channel: 'killfeed',
    source: 'killfeed',
    name: killer,
    steamId: pick(event, ['killerSteamId', 'attackerSteamId'], '') || pick(event, ['victimSteamId', 'targetSteamId'], ''),
    message: details ? `убил ${details}` : `убил ${victim}`
  });
}

function nedjinEventToChatRow(event) {
  const action = pick(event, ['action', 'type', 'command'], 'nedjin');
  const steamId = pick(event, ['steamId', 'SteamId', 'targetSteamId', 'targetSteam', 'playerSteamId'], '');
  const actor = event && event.source === 'panel' && (event.targetName || event.targetSteamId)
    ? `Панель -> ${event.targetName || event.targetSteamId}`
    : pick(event, ['name', 'player', 'playerName', 'targetName', 'target', 'source'], 'NeDjin');
  const message = pick(event, ['message', 'result', 'text', 'body'], '') || actionTextBlob(event) || action;
  return Object.assign({}, event, {
    channel: 'nedjin',
    source: 'nedjin',
    name: `${action}`,
    steamId,
    targetName: actor,
    message
  });
}

function chatDedupeKey(event) {
  const time = eventTime(event);
  const second = time ? Math.floor(time / 1000) : '';
  return [
    second,
    normalizeChatChannel(event),
    String(chatSteamId(event) || '').trim(),
    String(chatActor(event) || '').trim().toLowerCase(),
    String(chatText(event) || '').replace(/\s+/g, ' ').trim().toLowerCase()
  ].join('|');
}

function dedupeChatMessages(list) {
  const seen = new Set();
  const out = [];
  for (const event of list || []) {
    const key = chatDedupeKey(event);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push(event);
  }
  return out;
}

function normalizeChatChannel(event) {
  const rawChannel = String(event && (event.channel || event.chatChannel || event.kind || '') || '').trim().toLowerCase();
  const source = String(event && (event.source || event.path || event.type || '') || '').toLowerCase();
  const text = String(chatText(event) || '').trim();
  const lowerText = text.toLowerCase();
  const actorText = String(event && (event.name || event.player || event.playerName || event.nickname || '') || '').toLowerCase();
  const hasTargetRecipient = Boolean(event && (event.targetName || event.targetSteamId || event.targetSteam)) || actorText.includes(' -> ');
  const privateSources = [
    'panel', 'panel-chat', 'command-reply', 'private-message', 'battlepass', 'dlc',
    'daily', 'welcome', 'vehicle-rental', 'rent', 'travel', 'fast-travel',
    'home', 'help', 'info', 'upgrade', 'wargm', 'gamestores', 'money-transfer'
  ];
  const isPrivateSource = privateSources.some(token => source.includes(token));
  const numericChannels = {
    '0': 'local',
    '1': 'squad',
    '2': 'global',
    '3': 'admin',
    '4': 'command'
  };
  if (
    rawChannel.includes('kill') ||
    rawChannel.includes('combat') ||
    source.includes('kill-feed') ||
    source.includes('killfeed') ||
    source.includes('savefile-kill-log') ||
    String(event && event.type || '').toLowerCase() === 'kill'
  ) return 'killfeed';
  // A typed slash command remains a command even if logged as numeric Global.
  if (text.startsWith('/') || text.startsWith('#')) return 'command';
  if (numericChannels[rawChannel]) return numericChannels[rawChannel];
  if (
    rawChannel.includes('private') ||
    rawChannel.includes('target') ||
    rawChannel.includes('whisper') ||
    rawChannel.includes('direct') ||
    ((rawChannel === 'global' || rawChannel === 'server' || rawChannel === 'chat' || !rawChannel) && hasTargetRecipient && isPrivateSource)
  ) return 'private';
  if (
    rawChannel.includes('nedjin') ||
    source.includes('nedjin') ||
    source.includes('panel') ||
    source.includes('action-log') ||
    source.includes('bridge')
  ) return 'nedjin';
  if (
    rawChannel.includes('command') ||
    source.includes('processadmincommand') ||
    source.includes('command-reply') ||
    text.startsWith('/') ||
    text.startsWith('#')
  ) return 'command';
  if (rawChannel.includes('local') || rawChannel.includes('proximity') || rawChannel.includes('vicinity') || rawChannel.includes('лок')) return 'local';
  if (rawChannel.includes('squad') || rawChannel.includes('team') || rawChannel.includes('clan') || rawChannel.includes('party') || rawChannel.includes('отряд')) return 'squad';
  if (rawChannel.includes('admin') || rawChannel.includes('moderator') || rawChannel.includes('админ')) return 'admin';
  if (rawChannel.includes('global') || rawChannel.includes('world') || rawChannel.includes('глоб')) return 'global';
  if (rawChannel === 'server' && (lowerText.startsWith('/') || source.includes('nedjin') || source.includes('command'))) return 'command';
  if (rawChannel === 'server') return 'server';
  if (rawChannel === 'chat' || !rawChannel) return 'global';
  return rawChannel;
}

function chatChannelLabel(channel) {
  const labels = {
    global: 'Глобальный',
    local: 'Локальный',
    squad: 'Отряд',
    admin: 'Админ',
    command: 'Команды',
    private: 'Адресные',
    server: 'Сервер',
    killfeed: 'Killfeed',
    nedjin: 'NeDjin'
  };
  return labels[channel] || channel || 'Чат';
}

function chatChannelBadge(channel) {
  return chatChannelLabel(channel);
}

function renderChatMessages(list) {
  if (!list.length) return '<div class="empty-state">Сообщений пока нет.</div>';
  return list.map(event => {
    const channel = normalizeChatChannel(event);
    const actor = chatActor(event);
    const steamId = chatSteamId(event);
    const canOpenProfile = Boolean(steamId);
    const actions = steamId
      ? `<div class="chat-actions">
          ${steamId ? `<button class="chat-action-btn" data-chat-act="copy-id" data-steam="${escapeAttr(steamId)}" title="Копировать SteamID">ID</button>` : ''}
        </div>`
      : '';
    return `<article class="chat-message chat-msg chat-msg-${escapeAttr(channel)}" data-steam="${escapeAttr(steamId)}" data-name="${escapeAttr(actor)}">
      <time class="chat-time" title="${escapeAttr(fmtTime(eventTime(event)))}">${escapeHtml(fmtChatTime(event))}</time>
      <span class="chat-badge ${escapeAttr(channel)}" title="${escapeAttr(chatChannelLabel(channel))}">${escapeHtml(chatChannelBadge(channel))}</span>
      ${canOpenProfile ? `<button class="chat-author" data-chat-act="profile" data-steam="${escapeAttr(steamId)}" data-name="${escapeAttr(actor)}" title="Открыть профиль · ${escapeAttr(steamId)}">${escapeHtml(actor)}</button>` : `<span class="chat-author">${escapeHtml(actor)}</span>`}
      <span class="chat-text">${escapeHtml(chatText(event))}</span>
      ${actions}
    </article>`;
  }).join('');
}

async function refreshKills() {
  const context = currentLogContext();
  const request = state.killsRequest = {};
  const data = await api('/api/kills');
  if (!moduleReadContextMatches(context) || request !== state.killsRequest) return;
  state.kills = normalizeKillEvents(arrayFromPayload(data, ['kills', 'events', 'recent', 'rows']));
  renderKills();
}

function renderKills() {
  const q = els.killsSearch ? els.killsSearch.value.trim() : '';
  const list = collectKillEvents(false)
    .filter(item => eventMatches(item, q))
    .sort((a, b) => eventTime(b) - eventTime(a));
  if (els.killsList) {
    els.killsList.classList.remove('kill-log-container');
    els.killsList.classList.add('killfeed-container');
  }
  if (els.killsList) els.killsList.innerHTML = renderKillEvents(list);
}

function logClearTargetForChatChannel(channel) {
  if (channel === 'killfeed') return 'kills';
  if (channel === 'nedjin') return 'action-log';
  return 'chat';
}

async function clearProjectLogs(target) {
  const cleanTarget = String(target || 'chat').trim() || 'chat';
  return api('/api/logs/clear', {
    method: 'POST',
    body: JSON.stringify({ target: cleanTarget })
  });
}

function resetLocalLogState(target) {
  if (target === 'kills' || target === 'killfeed') {
    state.killsRequest = null;
    state.kills = [];
    state.chatAuxLoaded.killfeed = true;
    return;
  }
  if (target === 'action-log' || target === 'nedjin') {
    state.actionLog = [];
    state.chatAuxLoaded.nedjin = true;
    return;
  }
  state.chatRequest = null;
  state.chat = [];
}

function killEventTextBlob(event) {
  if (!event || typeof event !== 'object') return '';
  const chunks = [];
  Object.keys(event).forEach(key => {
    const value = event[key];
    if (value == null) return;
    if (typeof value === 'string' || typeof value === 'number') {
      chunks.push(String(value));
    } else if (typeof value === 'object' && key.toLowerCase().includes('raw')) {
      try { chunks.push(JSON.stringify(value)); } catch (_) {}
    }
  });
  return chunks.join(' ');
}

function killRawText(event) {
  if (!event || typeof event !== 'object') return '';
  const raw = event.raw ?? event.Raw ?? event.rawText ?? event.logLine ?? event.messageRaw ?? '';
  const text = String(raw || '').trim();
  return text || killEventTextBlob(event);
}

function killLikeText(event) {
  return `${killEventTextBlob(event)} ${actionTextBlob(event)}`.replace(/\s+/g, ' ').trim();
}

function isKillNoiseEvent(event) {
  const text = killLikeText(event).toLowerCase();
  return /updating profile deletion|profile deletion because prisoner died|game version:|log file open/i.test(text);
}

function isKillLikeEvent(event) {
  if (!event || typeof event !== 'object') return false;
  if (isKillNoiseEvent(event)) return false;
  const type = String(event.type || event.action || '').toLowerCase();
  if (type.includes('kill') || type.includes('death')) return true;
  const text = killLikeText(event);
  return /was killed by|died\s*:|killer\s*:|victimloc|killerloc|убил|погиб|смерт|kill feed/i.test(text);
}

function textQuality(value) {
  const text = String(value || '').trim();
  if (!text) return -100;
  let score = Math.min(text.length, 32);
  if (/[A-Za-zА-Яа-яЁё0-9]/.test(text)) score += 20;
  if (/[\u0000-\u001f\u007f-\u009f�]/.test(text)) score -= 80;
  if (/^[\\u0-9;:@<>{}\s]+$/.test(text)) score -= 40;
  return score;
}

function killEventQuality(event) {
  let score = 0;
  if (parseKillWeapon(event)) score += 10;
  if (parseKillDistance(event) !== '') score += 8;
  if (parseKillLocation(event, 'killer')) score += 4;
  if (parseKillLocation(event, 'victim')) score += 4;
  const source = String(event && (event.source || event.logFile || '') || '').toLowerCase();
  if (source.includes('savefile') || source.includes('kill_')) score += 8;
  if (String(event && event.raw || '').includes('Weapon:')) score += 8;
  return score;
}

function killHasDisplayIdentity(event) {
  const victim = killParticipantIdentity(event, 'victim');
  const killer = killParticipantIdentity(event, 'killer');
  const victimText = cleanKillParticipantName(valueFromKeys(event, ['victimName', 'victim', 'targetName', 'target']) || killTextParticipant(event, 'victim'));
  const killerText = cleanKillParticipantName(valueFromKeys(event, ['killerName', 'killer', 'attackerName', 'attacker', 'sourceName']) || killTextParticipant(event, 'killer'));
  const hasVictim = victim.ids.length > 0 || !!victim.name || !!normalizedKillIdentity(victimText);
  const hasKiller = killer.ids.length > 0 || !!killer.name || !!normalizedKillIdentity(killerText);
  if (!hasVictim) return false;
  if (hasKiller) return true;
  const text = killLikeText(event).toLowerCase();
  return /погиб|died|was killed by|victimloc|killerloc|weapon\s*:/i.test(text);
}

function isDisplayableKillEvent(event) {
  if (!isKillLikeEvent(event)) return false;
  if (!killHasDisplayIdentity(event)) return false;
  const killer = normalizedKillIdentity(valueFromKeys(event, ['killerName', 'killer', 'attackerName', 'attacker', 'sourceName']) || killTextParticipant(event, 'killer'));
  const victim = normalizedKillIdentity(valueFromKeys(event, ['victimName', 'victim', 'targetName', 'target']) || killTextParticipant(event, 'victim'));
  if (!killer && !victim && killEventQuality(event) < 20) return false;
  return true;
}

function isTransientServerKillEvent(event) {
  const source = String(event && event.source || '').toLowerCase();
  const logFile = String(event && event.logFile || '').toLowerCase();
  const raw = killRawText(event);
  if (!source.includes('server-log') || logFile !== 'scum.log') return false;
  if (!/was killed by/i.test(raw)) return false;
  return !parseKillWeapon(event) &&
    parseKillDistance(event) === '' &&
    !parseKillLocation(event, 'killer') &&
    !parseKillLocation(event, 'victim');
}

function betterText(current, next) {
  return textQuality(next) > textQuality(current) ? next : current;
}

function killEventGroupKey(event) {
  const time = eventTime(event);
  const second = time ? Math.round(time / 1000) : '';
  const victimId = String(valueFromKeys(event, ['victimSteamId', 'targetSteamId', 'victimUserProfileId', 'victimProfileId']) || '').trim();
  const victimName = String(valueFromKeys(event, ['victimName', 'victim', 'targetName', 'target']) || killTextParticipant(event, 'victim') || '').trim().toLowerCase();
  const raw = String(event && event.raw || event && event.message || '').slice(0, 120);
  return `${second}|${victimId || victimName || raw}`;
}

function normalizedKillIdentity(value) {
  const text = cleanKillParticipantName(value).toLowerCase().replace(/\s+/g, ' ').trim();
  return text && !/^(unknown|неизвестно|npc|pve|-)$/.test(text) ? text : '';
}

function killParticipantIdentity(event, role) {
  const killer = role === 'killer';
  const idKeys = killer
    ? ['killerSteamId', 'attackerSteamId', 'killerUserId', 'attackerUserId', 'killerUserProfileId', 'killerProfileId', 'killerDbId']
    : ['victimSteamId', 'targetSteamId', 'victimUserId', 'targetUserId', 'victimUserProfileId', 'victimProfileId', 'victimDbId'];
  const nameKeys = killer
    ? ['killerName', 'killer', 'attackerName', 'attacker', 'sourceName']
    : ['victimName', 'victim', 'targetName', 'target'];
  const ids = idKeys
    .map(key => String(valueFromKeys(event, [key]) || '').trim())
    .filter(value => value && !/^(npc|unknown|none|null|0)$/i.test(value));
  const name = normalizedKillIdentity(valueFromKeys(event, nameKeys) || killTextParticipant(event, role));
  return { ids: [...new Set(ids)], name };
}

function killIdentitiesMatch(a, b, role) {
  const left = killParticipantIdentity(a, role);
  const right = killParticipantIdentity(b, role);
  if (left.ids.length && right.ids.length && left.ids.some(id => right.ids.includes(id))) return true;
  if (left.name && right.name && left.name === right.name) return true;
  return false;
}

function killHasParticipant(event, role) {
  const identity = killParticipantIdentity(event, role);
  return identity.ids.length > 0 || !!identity.name;
}

function killIsSelfOrDeath(event) {
  const type = String(event && (event.type || event.action || '') || '').toLowerCase();
  if (type.includes('death')) return true;
  return killIdentitiesMatch(event, event, 'killer') && killIdentitiesMatch(event, event, 'victim') &&
    killParticipantIdentity(event, 'killer').ids.some(id => killParticipantIdentity(event, 'victim').ids.includes(id));
}

function killTimestampLooksDuplicate(left, right) {
  const a = eventTime(left);
  const b = eventTime(right);
  if (!a || !b) return false;
  const delta = Math.abs(a - b);
  const moscowOffset = 3 * 60 * 60 * 1000;
  return delta <= 30 * 1000 || Math.abs(delta - moscowOffset) <= 5 * 60 * 1000;
}

function killParticipantsLookSame(left, right) {
  if (!killIdentitiesMatch(left, right, 'victim')) return false;
  if (killIdentitiesMatch(left, right, 'killer')) return true;
  const leftHasKiller = killHasParticipant(left, 'killer');
  const rightHasKiller = killHasParticipant(right, 'killer');
  if (!leftHasKiller || !rightHasKiller) return true;
  return killIsSelfOrDeath(left) || killIsSelfOrDeath(right);
}

function killEventsLikelyDuplicate(left, right) {
  if (!left || !right) return false;
  if (!killTimestampLooksDuplicate(left, right)) return false;
  if (!killParticipantsLookSame(left, right)) return false;
  const leftQuality = killEventQuality(left);
  const rightQuality = killEventQuality(right);
  const sourceText = `${left.source || ''} ${right.source || ''} ${left.logFile || ''} ${right.logFile || ''}`.toLowerCase();
  return leftQuality !== rightQuality || sourceText.includes('server-log') || sourceText.includes('savefile') || sourceText.includes('kill_');
}

function mergeKillEvents(left, right) {
  if (!left) return Object.assign({}, right);
  const merged = Object.assign({}, left);
  const preferRight = killEventQuality(right) > killEventQuality(left);
  for (const key of ['weapon', 'weaponRaw', 'cause', 'deathType', 'distance', 'distanceMeters', 'killerLocation', 'victimLocation', 'raw', 'logFile']) {
    if (right && right[key] != null && right[key] !== '' && (!merged[key] || preferRight)) merged[key] = right[key];
  }
  for (const key of ['killerName', 'killer', 'attackerName', 'attacker', 'victimName', 'victim', 'targetName', 'target']) {
    const chosen = betterText(merged[key], right && right[key]);
    if (chosen) merged[key] = chosen;
  }
  for (const key of ['killerSteamId', 'attackerSteamId', 'victimSteamId', 'targetSteamId', 'killerUserProfileId', 'victimUserProfileId']) {
    if ((!merged[key] || String(merged[key]).trim() === '') && right && right[key]) merged[key] = right[key];
  }
  if (right && right.message && (!merged.message || preferRight)) merged.message = right.message;
  if (right && right.broadcastMessage && (!merged.broadcastMessage || preferRight)) merged.broadcastMessage = right.broadcastMessage;
  if (right && right.source && !String(merged.source || '').includes(right.source)) merged.source = [merged.source, right.source].filter(Boolean).join(' + ');
  return merged;
}

function normalizeKillEvents(rows) {
  const knownNames = collectKillKnownNames(rows);
  const grouped = new Map();
  for (const row of rows || []) {
    const event = repairKillEventParticipants(hydrateKillEvent(parseMaybeJson(row)), knownNames);
    if (!isDisplayableKillEvent(event)) continue;
    const key = killEventGroupKey(event);
    grouped.set(key, mergeKillEvents(grouped.get(key), event));
  }
  const events = [...grouped.values()]
    .sort((a, b) => eventTime(b) - eventTime(a))
    .reduce((merged, event) => {
      const index = merged.findIndex(existing => killEventsLikelyDuplicate(existing, event));
      if (index >= 0) merged[index] = mergeKillEvents(merged[index], event);
      else merged.push(event);
      return merged;
    }, []);
  const useful = events.filter(event => {
    if (isTransientServerKillEvent(event)) return false;
    if (killEventQuality(event) >= 20) return true;
    return !events.some(other => {
      if (other === event || killEventQuality(other) < 20) return false;
      return killEventsLikelyDuplicate(event, other);
    });
  });
  return useful.sort((a, b) => eventTime(b) - eventTime(a));
}

function collectKillEvents(includeFallback = false) {
  const rows = Array.isArray(state.kills) ? state.kills.slice() : [];
  if (includeFallback) {
    rows.push(...(Array.isArray(state.chat) ? state.chat.filter(isDisplayableKillEvent) : []));
    rows.push(...(Array.isArray(state.actionLog) ? state.actionLog.filter(isDisplayableKillEvent) : []));
  }
  return normalizeKillEvents(rows);
}

function normalizeKillDistanceMeters(value) {
  const number = Number(String(value ?? '').replace(',', '.').replace(/[^\d.-]/g, ''));
  if (!Number.isFinite(number)) return '';
  return number > 5000 ? number / 100 : number;
}

function cleanKillParticipantName(value) {
  let text = repairMojibakeText(String(value || '')).trim();
  if (!text) return '';
  text = text.replace(/[\u0000-\u001f\u007f-\u009f]/g, '').trim();
  text = text.replace(/^['"]+|['"]+$/g, '').trim();
  const steamWrapped = text.match(/^\d{16,20}\s*:\s*(.+?)(?:\(\d+\))?$/);
  if (steamWrapped) text = steamWrapped[1].trim();
  text = text.replace(/\s*\(\d+\)\s*$/g, '').trim();
  text = text.replace(/^\[[^\]]+\]\s*/g, '').trim();
  if (/^(?:BP|BPC|NPC)_/i.test(text)) {
    text = cleanAssetId(text)
      .replace(/^(?:BP|BPC|NPC)_/i, '')
      .replace(/_/g, ' ')
      .trim();
  }
  return text;
}

function addKillKnownName(map, steam, name) {
  const id = String(steam || '').trim();
  const cleanName = cleanKillParticipantName(name);
  if (!/^\d{16,20}$/.test(id) || !cleanName) return;
  if (/^(unknown|неизвестно|npc|pve|user#\d+)$/i.test(cleanName)) return;
  const current = map.get(id) || '';
  if (textQuality(cleanName) > textQuality(current)) map.set(id, cleanName);
}

function collectKillKnownNames(rows) {
  const map = new Map();
  const addObject = obj => {
    if (!obj || typeof obj !== 'object') return;
    addKillKnownName(map, valueFromKeys(obj, ['killerSteamId', 'attackerSteamId', 'killerUserId', 'attackerUserId']), valueFromKeys(obj, ['killerName', 'killer', 'attackerName', 'attacker']));
    addKillKnownName(map, valueFromKeys(obj, ['victimSteamId', 'targetSteamId', 'victimUserId', 'targetUserId']), valueFromKeys(obj, ['victimName', 'victim', 'targetName', 'target']));
    const raw = killRawText(obj);
    const detailed = raw.match(/Died:\s*(.*?)\s*\((\d{16,20})\),\s*Killer:\s*(.*?)\s*\((\d{16,20})\)/i);
    if (detailed) {
      addKillKnownName(map, detailed[2], detailed[1]);
      addKillKnownName(map, detailed[4], detailed[3]);
    }
    raw.replace(/(\d{16,20})\s*:\s*([^'"\r\n()]+)\((\d+)\)/g, (_, steam, name) => {
      addKillKnownName(map, steam, name);
      return _;
    });
  };
  (Array.isArray(state.players) ? state.players : []).forEach(player => {
    addKillKnownName(map, valueFromKeys(player, ['steamId', 'steam', 'SteamId']), valueFromKeys(player, ['name', 'playerName', 'characterName', 'Name']));
  });
  (rows || []).forEach(row => addObject(parseMaybeJson(row)));
  return map;
}

function repairKillEventParticipants(event, knownNames) {
  if (!event || typeof event !== 'object') return event;
  const fixed = Object.assign({}, event);
  const repair = (role, steamKeys, nameKeys) => {
    const steam = String(valueFromKeys(fixed, steamKeys) || '').trim();
    if (!/^\d{16,20}$/.test(steam)) return;
    const known = knownNames && knownNames.get ? knownNames.get(steam) : '';
    if (!known) return;
    const current = valueFromKeys(fixed, nameKeys) || '';
    if (textQuality(known) <= textQuality(current)) return;
    fixed[nameKeys[0]] = known;
    if (role === 'killer' && fixed.killer) fixed.killer = known;
    if (role === 'victim' && fixed.victim) fixed.victim = known;
  };
  repair('killer', ['killerSteamId', 'attackerSteamId', 'killerUserId', 'attackerUserId'], ['killerName', 'killer', 'attackerName', 'attacker']);
  repair('victim', ['victimSteamId', 'targetSteamId', 'victimUserId', 'targetUserId'], ['victimName', 'victim', 'targetName', 'target']);
  return fixed;
}

function parseScumTimestampUtc(text) {
  const match = String(text || '').match(/(\d{4})\.(\d{2})\.(\d{2})-(\d{2})\.(\d{2})\.(\d{2})/);
  if (!match) return '';
  return `${match[1]}-${match[2]}-${match[3]}T${match[4]}:${match[5]}:${match[6]}Z`;
}

function scumLogLocation(value) {
  if (!value || typeof value !== 'object') return null;
  const x = Number(value.X ?? value.x);
  const y = Number(value.Y ?? value.y);
  const z = Number(value.Z ?? value.z);
  return [x, y, z].every(Number.isFinite) ? { x, y, z } : null;
}

function scumLogDistanceMeters(killerLocation, victimLocation) {
  if (!killerLocation || !victimLocation) return '';
  const dx = Number(killerLocation.x) - Number(victimLocation.x);
  const dy = Number(killerLocation.y) - Number(victimLocation.y);
  if (!Number.isFinite(dx) || !Number.isFinite(dy)) return '';
  return Math.sqrt(dx * dx + dy * dy) / 100;
}

function cleanScumWeapon(value) {
  const raw = String(value || '').trim();
  const withoutCause = raw.replace(/\[[^\]]+\]/g, '').trim();
  const cleaned = cleanAssetId(withoutCause.replace(/_C$/i, '')) || cleanAssetId(withoutCause) || withoutCause;
  return cleaned || '';
}

function parseScumKillJsonText(raw, event) {
  const source = String(raw || '');
  const start = source.indexOf('{"Killer"');
  if (start < 0) return null;
  const end = findJsonObjectEnd(source, start);
  if (end < 0) return null;
  let obj = null;
  try {
    obj = JSON.parse(source.slice(start, end + 1));
  } catch (_) {
    return null;
  }
  if (!obj || !obj.Killer || !obj.Victim) return null;
  const killer = obj.Killer || {};
  const victim = obj.Victim || {};
  const killerLocation = scumLogLocation(killer.ServerLocation);
  const victimLocation = scumLogLocation(victim.ServerLocation);
  const weaponRaw = String(obj.Weapon || '');
  const cause = (weaponRaw.match(/\[([^\]]+)\]/) || [])[1] || '';
  const weapon = cleanScumWeapon(weaponRaw);
  const killerSteam = /^\d{16,20}$/.test(String(killer.UserId || '').trim()) ? String(killer.UserId).trim() : '';
  const victimSteam = /^\d{16,20}$/.test(String(victim.UserId || '').trim()) ? String(victim.UserId).trim() : '';
  const killerName = cleanKillParticipantName(killer.ProfileName || killer.UserId || '');
  const victimName = cleanKillParticipantName(victim.ProfileName || victim.UserId || '');
  const distance = scumLogDistanceMeters(killerLocation, victimLocation);
  if (!victimName) return null;
  return {
    timestampUtc: parseScumTimestampUtc(source) || event.timestampUtc,
    message: killerSteam && victimSteam && killerSteam === victimSteam
      ? `${victimName} погиб`
      : `${killerName || 'NPC'} убил ${victimName}`,
    killerName,
    killerSteamId: killerSteam,
    victimName,
    victimSteamId: victimSteam,
    weapon,
    weaponRaw,
    cause,
    deathType: killCauseLabel(cause),
    distance,
    distanceMeters: distance,
    killerLocation,
    victimLocation,
    source: 'savefile-kill-log',
    raw: source
  };
}

function parseScumKillLogText(event) {
  const raw = killRawText(event);
  if (!raw) return null;
  const parsedJson = parseScumKillJsonText(raw, event || {});
  if (parsedJson) return parsedJson;
  const detailed = raw.match(/Died:\s*(.*?)\s*\(([^)]*)\),\s*Killer:\s*(.*?)\s*\(([^)]*)\)\s*Weapon:\s*([\s\S]*?)\s+S:?\[?\s*KillerLoc\s*:?\s*(-?\d+(?:[.,]\d+)?)\s*,\s*(-?\d+(?:[.,]\d+)?)\s*,\s*(-?\d+(?:[.,]\d+)?)\s+VictimLoc\s*:?\s*(-?\d+(?:[.,]\d+)?)\s*,\s*(-?\d+(?:[.,]\d+)?)\s*,\s*(-?\d+(?:[.,]\d+)?)\s*,?\s*Distance\s*:\s*([0-9]+(?:[.,][0-9]+)?)\s*m/i);
  if (detailed) {
    const weaponRaw = detailed[5].trim();
    const cause = (weaponRaw.match(/\[([^\]]+)\]/) || [])[1] || '';
    const weapon = cleanScumWeapon(weaponRaw);
    const number = value => Number(String(value || '').replace(',', '.'));
    const killerSteam = /^\d{16,20}$/.test(detailed[4].trim()) ? detailed[4].trim() : '';
    const victimSteam = /^\d{16,20}$/.test(detailed[2].trim()) ? detailed[2].trim() : '';
    const killerName = cleanKillParticipantName(detailed[3]);
    const victimName = cleanKillParticipantName(detailed[1]);
    return {
      timestampUtc: parseScumTimestampUtc(raw) || event.timestampUtc,
      message: killerSteam && victimSteam && killerSteam === victimSteam
        ? `${victimName} погиб`
        : `${killerName || 'NPC'} убил ${victimName}`,
      killerName,
      killerSteamId: killerSteam,
      victimName,
      victimSteamId: victimSteam,
      weapon,
      weaponRaw,
      cause,
      deathType: killCauseLabel(cause),
      distance: normalizeKillDistanceMeters(detailed[12]),
      distanceMeters: normalizeKillDistanceMeters(detailed[12]),
      killerLocation: { x: number(detailed[6]), y: number(detailed[7]), z: number(detailed[8]) },
      victimLocation: { x: number(detailed[9]), y: number(detailed[10]), z: number(detailed[11]) },
      source: 'savefile-kill-log',
      raw
    };
  }

  const short = raw.match(/['"]([^'"]+)['"]\s+was killed by\s+['"]([^'"]+)['"]/i);
  if (short) {
    const victimRaw = short[1].trim();
    const killerRaw = short[2].trim();
    const victimSteam = (victimRaw.match(/^(\d{16,20})\s*:/) || [])[1] || '';
    const killerSteam = (killerRaw.match(/^(\d{16,20})\s*:/) || [])[1] || '';
    const victimName = cleanKillParticipantName(victimRaw);
    const killerName = cleanKillParticipantName(killerRaw);
    return {
      timestampUtc: parseScumTimestampUtc(raw) || event.timestampUtc,
      message: killerSteam && victimSteam && killerSteam === victimSteam
        ? `${victimName} погиб`
        : `${killerName} убил ${victimName}`,
      killerName,
      killerSteamId: killerSteam,
      victimName,
      victimSteamId: victimSteam,
      source: event.source || 'server-log',
      raw
    };
  }
  return null;
}

function hydrateKillEvent(event) {
  if (!event || typeof event !== 'object') return event;
  const parsed = parseScumKillLogText(event);
  return parsed ? Object.assign({}, event, parsed) : event;
}

function parseKillDistance(event) {
  const direct = pick(event, ['distanceMeters', 'distanceM', 'distance', 'Distance'], '');
  if (direct !== '') {
    return normalizeKillDistanceMeters(direct);
  }
  const raw = killEventTextBlob(event);
  const match = raw.match(/Distance\s*:\s*([0-9]+(?:[.,][0-9]+)?)\s*m/i) || raw.match(/([0-9]+(?:[.,][0-9]+)?)\s*m\b/i);
  if (!match) return '';
  return normalizeKillDistanceMeters(match[1]);
}

function parseKillWeapon(event) {
  const direct = pick(event, ['weapon', 'weaponName', 'weaponRaw', 'item', 'Weapon'], '');
  if (direct) return cleanScumWeapon(direct) || cleanAssetId(direct) || direct;
  const raw = killEventTextBlob(event);
  const match = raw.match(/Weapon\s*:\s*([^,\]|]+)/i) || raw.match(/\b(Weapon_[A-Za-z0-9_]+)\b/);
  return match ? cleanScumWeapon(match[1].trim()) : '';
}

function killCauseLabel(value) {
  const text = String(value || '').trim();
  const lower = text.toLowerCase();
  if (lower === 'projectile') return 'пуля/снаряд';
  if (lower === 'melee') return 'ближний бой';
  if (lower === 'explosion') return 'взрыв';
  if (lower === 'vehicle') return 'транспорт';
  if (lower === 'fall') return 'падение';
  if (lower === 'suicide') return 'самоубийство';
  if (lower === 'zombie' || lower === 'puppet') return 'зомби';
  if (lower === 'sentry') return 'сентри';
  if (lower === 'animal') return 'животное';
  if (lower === 'npc' || lower === 'pve' || lower === 'monster' || lower === 'drifter') return 'NPC/монстр';
  return text;
}

function parseKillCause(event) {
  const directValues = ['deathType', 'cause', 'damageType', 'kindOfDeath', 'DeathType']
    .map(key => pick(event, [key], ''))
    .filter(value => String(value || '').trim() !== '');
  for (const value of directValues) {
    const label = killCauseLabel(value);
    if (label && !/^[?\s/\\-]+$/.test(label) && !String(label).includes('????')) return label;
  }
  const raw = killEventTextBlob(event);
  const bracket = raw.match(/\[([A-Za-z_ -]+)\]/);
  if (bracket) {
    return killCauseLabel(bracket[1]);
  }
  if (/zombie|puppet/i.test(raw)) return 'зомби';
  if (/sentry/i.test(raw)) return 'сентри';
  if (/animal|bear|wolf|boar|goat|horse|donkey|chicken/i.test(raw)) return 'животное';
  if (/npc|drifter|monster/i.test(raw)) return 'NPC/монстр';
  return 'неизвестно';
}

function killSourceLabel(event, killer = '', victim = '') {
  const weaponRaw = parseKillWeapon(event);
  if (weaponRaw) return friendlyAssetName(weaponRaw, 'item');

  const cause = parseKillCause(event);
  const blob = `${killEventTextBlob(event)} ${killer} ${victim}`.toLowerCase();
  if (/zombie|puppet/.test(blob)) return 'Зомби';
  if (/sentry/.test(blob)) return 'Сентри';
  if (/animal|bear|wolf|boar|goat|horse|donkey|chicken/.test(blob)) return 'Животное';
  if (/npc|drifter|monster/.test(blob)) return 'NPC/монстр';

  const kind = killKind(event, killer, victim);
  if (kind === 'self' || /suicide/.test(blob) || String(cause || '').toLowerCase().includes('самоубий')) {
    return 'Суицид';
  }
  if (cause && cause !== 'неизвестно') return cause;
  if (kind === 'pve') return 'NPC/PVE';
  return 'Без оружия';
}

function parseLocationValue(value) {
  if (!value) return null;
  if (typeof value === 'object') {
    const x = Number(value.x ?? value.X ?? value[0]);
    const y = Number(value.y ?? value.Y ?? value[1]);
    const z = Number(value.z ?? value.Z ?? value[2]);
    return [x, y, z].every(Number.isFinite) ? { x, y, z } : null;
  }
  const match = String(value).match(/(-?\d+(?:[.,]\d+)?)\s*,\s*(-?\d+(?:[.,]\d+)?)\s*,\s*(-?\d+(?:[.,]\d+)?)/);
  if (!match) return null;
  const nums = match.slice(1, 4).map(part => Number(String(part).replace(',', '.')));
  return nums.every(Number.isFinite) ? { x: nums[0], y: nums[1], z: nums[2] } : null;
}

function parseKillLocation(event, role) {
  const prefix = role === 'killer' ? 'killer' : 'victim';
  const direct = pick(event, [
    `${prefix}Location`,
    `${prefix}Loc`,
    `${prefix}Position`,
    `${prefix}Coords`,
    `${prefix}Coordinates`
  ], '');
  const directLocation = parseLocationValue(direct);
  if (directLocation) return directLocation;

  const x = pick(event, [`${prefix}X`, `${prefix}LocX`, `${prefix}LocationX`, `${prefix}_x`], '');
  const y = pick(event, [`${prefix}Y`, `${prefix}LocY`, `${prefix}LocationY`, `${prefix}_y`], '');
  const z = pick(event, [`${prefix}Z`, `${prefix}LocZ`, `${prefix}LocationZ`, `${prefix}_z`], '');
  const numeric = [x, y, z].map(part => Number(String(part).replace(',', '.')));
  if (numeric.every(Number.isFinite)) return { x: numeric[0], y: numeric[1], z: numeric[2] };

  const label = role === 'killer' ? 'Killer' : 'Victim';
  const raw = killEventTextBlob(event);
  const re = new RegExp(`${label}(?:Loc|Location)?\\s*:?\\s*(-?\\d+(?:[.,]\\d+)?)\\s*,\\s*(-?\\d+(?:[.,]\\d+)?)\\s*,\\s*(-?\\d+(?:[.,]\\d+)?)`, 'i');
  const match = raw.match(re);
  return match ? parseLocationValue(match.slice(1, 4).join(', ')) : null;
}

function fmtKillLocation(location) {
  if (!location) return '-';
  const x = Number(location.x);
  const y = Number(location.y);
  const z = Number(location.z);
  if (![x, y, z].every(Number.isFinite)) return '-';
  if (Math.round(x) === 0 && Math.round(y) === 0 && Math.round(z) === 0) return '-';
  return `${Math.round(location.x)}, ${Math.round(location.y)}, ${Math.round(location.z)}`;
}

function killKind(event, killer, victim) {
  const type = String(pick(event, ['kind', 'type', 'source'], '')).toLowerCase();
  const killerSteam = String(pick(event, ['killerSteamId', 'attackerSteamId', 'sourceSteamId'], '')).trim();
  const victimSteam = String(pick(event, ['victimSteamId', 'targetSteamId'], '')).trim();
  const sameSteam = killerSteam && victimSteam && killerSteam === victimSteam;
  const sameName = String(killer || '').trim().toLocaleLowerCase() === String(victim || '').trim().toLocaleLowerCase();
  if (sameSteam || (killer && victim && sameName)) return 'self';
  if (type.includes('pve') || /zombie|puppet|animal|sentry|environment/i.test(`${killer} ${event && event.raw ? event.raw : ''}`)) return 'pve';
  return 'pvp';
}

function killIconSvg() {
  return '<svg class="kf-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"></circle><line x1="22" y1="12" x2="18" y2="12"></line><line x1="6" y1="12" x2="2" y2="12"></line><line x1="12" y1="6" x2="12" y2="2"></line><line x1="12" y1="22" x2="12" y2="18"></line><circle cx="12" cy="12" r="2"></circle></svg>';
}

function isHeadshotKill(event) {
  const text = killEventTextBlob(event).toLowerCase();
  return /headshot|head shot|head\b|skull|brain|голов/.test(text);
}

function killBadgeCause(cause, headshot) {
  if (headshot) return 'HEAD';
  const lower = String(cause || '').toLowerCase();
  if (lower.includes('пуля') || lower.includes('projectile')) return 'SHOT';
  if (lower.includes('ближ') || lower.includes('melee')) return 'MELEE';
  if (lower.includes('взрыв') || lower.includes('explosion')) return 'EXP';
  if (lower.includes('транспорт') || lower.includes('vehicle')) return 'VEH';
  if (lower.includes('npc') || lower.includes('pve')) return 'PVE';
  return 'INFO';
}

function renderKillEvents(list) {
  if (!list.length) return '<div class="empty-state">Событий пока нет.</div>';
  const killKey = (event, index) => [
    event && (event.timestampUtc || event.utc || event.time || ''),
    pick(event, ['killerSteamId', 'killerName', 'killer', 'attackerName'], ''),
    pick(event, ['victimSteamId', 'victimName', 'victim', 'targetName'], ''),
    parseKillWeapon(event),
    index
  ].join('|');
  if (state.selectedKillKey && !list.some((event, index) => killKey(event, index) === state.selectedKillKey)) {
    state.selectedKillKey = '';
  }
  return list.map((event, index) => {
    const killer = cleanKillParticipantName(pick(event, ['killerName', 'killer', 'attackerName', 'attacker', 'sourceName'], '') || killTextParticipant(event, 'killer')) || 'Неизвестно';
    const victim = cleanKillParticipantName(pick(event, ['victimName', 'victim', 'targetName', 'target'], '') || killTextParticipant(event, 'victim')) || 'Неизвестно';
    const weaponRaw = parseKillWeapon(event);
    const weapon = killSourceLabel(event, killer, victim);
    const cause = parseKillCause(event);
    const distance = parseKillDistance(event);
    const killerLocation = parseKillLocation(event, 'killer');
    const victimLocation = parseKillLocation(event, 'victim');
    const kind = killKind(event, killer, victim);
    const headshot = isHeadshotKill(event);
    const kindLabel = kind === 'self' ? 'SELF' : (kind === 'pve' ? 'PVE' : 'PVP');
    const hasDistance = distance !== '' && Number.isFinite(Number(distance));
    const distanceLabel = hasDistance ? `${Math.round(Number(distance))} м` : '';
    const killerPos = fmtKillLocation(killerLocation);
    const victimPos = fmtKillLocation(victimLocation);
    const key = killKey(event, index);
    const open = state.selectedKillKey === key;
    const sourceTitle = [
      `Оружие: ${weapon}`,
      `Причина: ${cause || '-'}`,
      `Дистанция: ${hasDistance ? `${Number(distance).toFixed(1)} м` : '-'}`,
      `Откуда: ${killerPos}`,
      `Точка смерти: ${victimPos}`
    ].join('\n');
    return `<article class="kf-row ${escapeAttr(kind)}${headshot ? ' headshot' : ''}${open ? ' is-open' : ''}" title="${escapeAttr(sourceTitle)}">
      <button class="kf-summary" type="button" data-kill-open="${escapeAttr(key)}" aria-expanded="${open ? 'true' : 'false'}">
        <time class="kf-time">${escapeHtml(fmtChatTime(event))}</time>
        <div class="kf-combat">
          <span class="kf-killer" title="${escapeAttr(killer)}">${escapeHtml(killer)}</span>
          <div class="kf-weapon" title="${escapeAttr(weapon)}">
            <span>${escapeHtml(weapon)}</span>
            ${killIconSvg()}
          </div>
          <span class="kf-victim" title="${escapeAttr(victim)}">${escapeHtml(victim)}</span>
        </div>
        <div class="kf-badges">
          <span class="kf-badge ${escapeAttr(kind)}">${escapeHtml(kindLabel)}</span>
          ${distanceLabel ? `<span class="kf-badge dist">${escapeHtml(distanceLabel)}</span>` : ''}
          ${headshot ? '<span class="kf-badge head">HEAD</span>' : ''}
          <span class="kf-open-label">${open ? 'Скрыть' : 'Открыть'}</span>
        </div>
      </button>
      ${open ? `<div class="kf-detail">
        <span title="${escapeAttr(killerPos)}"><b>Откуда</b>${escapeHtml(killerPos)}</span>
        <span title="${escapeAttr(victimPos)}"><b>Точка смерти</b>${escapeHtml(victimPos)}</span>
      </div>` : ''}
    </article>`;
  }).join('');
}

async function refreshEconomy() {
  await ensureModulesLoaded().catch(() => {});
  const data = await api('/api/economy');
  state.economy = data || {};
  renderEconomy();
}

function renderEconomy() {
  const wallets = Array.isArray(state.economy.wallets)
    ? state.economy.wallets
    : (Array.isArray(state.economy.leaderboard) ? state.economy.leaderboard : []);
  const bank = Array.isArray(state.economy.bankAccounts) ? state.economy.bankAccounts : [];
  const recent = Array.isArray(state.economy.recent) ? state.economy.recent : (Array.isArray(state.economy) ? state.economy : []);
  const totalWallet = wallets.reduce((sum, w) => sum + Number(w.walletBalance ?? w.accountBalance ?? w.moneyBalance ?? w.money ?? 0), 0);
  const totalFame = wallets.reduce((sum, w) => sum + Number(w.famePoints ?? w.fame ?? 0), 0);
  const totalBank = bank.reduce((sum, b) => sum + Number(b.accountBalance || 0), 0);
  const walletHtml = wallets.slice(0, 80).map(w => `<article class="event economy-row">
    <div class="meta"><span>${escapeHtml(w.name || w.steamId || 'игрок')}</span><span>${fmtTime(w.lastLoginUtc)}</span></div>
    <div class="kv">
      <span>Кошелёк</span><b>${escapeHtml(w.walletBalance ?? 0)}</b>
      <span>Слава</span><b>${escapeHtml(w.famePoints ?? 0)}</b>
      <span>SteamID</span><b>${escapeHtml(w.steamId || '')}</b>
    </div>
  </article>`).join('');
  const bankHtml = bank.slice(0, 80).map(b => `<article class="event economy-row">
    <div class="meta"><span>${escapeHtml(b.ownerName || b.ownerSteamId || 'банковский счёт')}</span><span>${escapeHtml(b.accountNumber || '')}</span></div>
    <div class="kv">
      <span>Валюта</span><b>${escapeHtml(b.currencyType ?? '')}</b>
      <span>Баланс</span><b>${escapeHtml(b.accountBalance ?? 0)}</b>
      <span>Владелец</span><b>${escapeHtml(b.ownerSteamId || '')}</b>
    </div>
  </article>`).join('');
  const fastCfg = moduleConfig('fast-travel');
  const rentalCfg = moduleConfig('vehicle-rental');
  const scanCfg = moduleConfig('sector-scan');
  const outposts = Array.isArray(fastCfg.Outposts) ? fastCfg.Outposts : (Array.isArray(fastCfg.points) ? fastCfg.points : []);
  const vehicles = Array.isArray(rentalCfg.Vehicles) ? rentalCfg.Vehicles : (Array.isArray(rentalCfg.vehicles) ? rentalCfg.vehicles : []);
  const spendRows = []
    .concat(outposts.slice(0, 8).map(route => ({
      type: 'Телепорт',
      name: route.DisplayName || route.displayName || route.CommandAlias || route.commandAlias || 'маршрут',
      price: route.Price ?? route.price ?? fastCfg.FixedFare ?? 0,
      note: route.CommandAlias || route.commandAlias || ''
    })))
    .concat(vehicles.slice(0, 8).map(vehicle => ({
      type: 'Аренда',
      name: vehicle.DisplayName || vehicle.displayName || vehicle.Alias || vehicle.alias || vehicle.AssetName || vehicle.assetName || 'транспорт',
      price: vehicle.InitialCharge ?? vehicle.initialCharge ?? 0,
      note: `+ ${vehicle.PricePer10Minutes ?? vehicle.pricePer10Minutes ?? 0} / 10 мин`
    })))
    .concat(scanCfg.ScanCost != null || scanCfg.scanCost != null ? [{
      type: 'Скан',
      name: 'Скан сектора',
      price: scanCfg.ScanCost ?? scanCfg.scanCost ?? 0,
      note: 'команда /scan'
    }] : []);
  const spendHtml = spendRows.length ? spendRows.map(row => `<article class="economy-spend-row">
    <span>${escapeHtml(row.type)}</span>
    <b>${escapeHtml(row.name)}</b>
    <strong>${escapeHtml(row.price)}</strong>
    <em>${escapeHtml(row.note || '')}</em>
  </article>`).join('') : '<div class="event">Платные действия пока не найдены в конфигах плагинов.</div>';
  els.economyList.innerHTML = `
    <div class="economy-kpis" data-economy-section="overview">
      <article><span>Кошельков</span><b>${wallets.length}</b></article>
      <article><span>Всего в кошельках</span><b>${totalWallet}</b></article>
      <article><span>Всего в банке</span><b>${totalBank}</b></article>
      <article><span>Очков славы</span><b>${totalFame}</b></article>
    </div>
    <div class="economy-groups">
      <section class="economy-group" data-economy-section="overview">
        <div class="economy-group-head"><h3>Как пользоваться экономикой</h3><span>быстрая памятка</span></div>
        <div class="economy-help-grid">
          <article><b>Начислить игроку</b><span>Открой карточку игрока → Экономика → укажи сумму.</span></article>
          <article><b>Посмотреть расходы</b><span>Вкладка «Цены» показывает платные телепорты, аренду и скан.</span></article>
          <article><b>Проверить историю</b><span>Вкладка «Операции» показывает последние изменения денег.</span></article>
        </div>
      </section>
      <section class="economy-group" data-economy-section="prices" hidden>
        <div class="economy-group-head"><h3>Где списываются деньги</h3><span>цены из настроек плагинов</span></div>
        <div class="economy-spend-list">${spendHtml}</div>
      </section>
      <section class="economy-group" data-economy-section="wallets" hidden>
        <div class="economy-group-head"><h3>Кошельки игроков</h3><span>начисление делай из карточки игрока</span></div>
        ${walletHtml || '<div class="event">В базе пока нет кошельков игроков.</div>'}
      </section>
      <section class="economy-group" data-economy-section="bank" hidden>
        <div class="economy-group-head"><h3>Банковские счета</h3><span>балансы из игры</span></div>
        ${bankHtml || '<div class="event">В базе пока нет банковских счетов.</div>'}
      </section>
      <section class="economy-group" data-economy-section="recent" hidden>
        <div class="economy-group-head"><h3>Последние операции</h3><span>что недавно менялось</span></div>
        ${renderEvents(recent)}
      </section>
    </div>`;
  setEconomyTab(state.economyTab || 'overview');
}

async function refreshDownloads() {
  const data = await api('/api/downloads');
  state.downloads = Array.isArray(data) ? data : [];
  els.downloadsList.innerHTML = state.downloads.length ? state.downloads.map(file => `<article class="download">
    <b>${escapeHtml(file.name || file.path || 'файл')}</b>
    <span>${escapeHtml(file.description || '')}</span>
    <code>${escapeHtml(file.path || '')}</code>
  </article>`).join('') : '<div class="event">Список файлов недоступен.</div>';
}

let catalogLoad = null, catalogContext = null;
function ensurePanelCatalogs() {
  if (!moduleReadContextMatches(catalogContext)) {
    catalogContext = moduleReadContext();
    const context = catalogContext;
    catalogLoad = refreshCatalogs().then(() => {
      if (!moduleReadContextMatches(context)) return;
      renderWargmItems(); updateWargmModeUi();
    }).catch(error => { if (catalogContext === context) catalogContext = null; throw error; });
  }
  return catalogLoad || Promise.resolve();
}

// The player picker has its own icon lookup. Avoid building unrelated datalists,
// skill options and the legacy inventory alias index on its first click.
async function preparePlayerPicker(vehicle) {
  const field = vehicle ? els.playerActionVehicleId : els.playerActionItemId;
  if (!field?.closest('.mgc-bind') || !window.MidwayGameCatalog?.loadVisibility) return ensurePanelCatalogs();
  if (moduleReadContextMatches(catalogContext)) return catalogLoad;
  if (catalogContext) return ensurePanelCatalogs();
  const context = moduleReadContext();
  const key = vehicle ? 'vehicles' : 'items';
  const path = vehicle ? '/panel-assets/spawnable-vehicles.json' : '/panel-assets/spawnable-items-lite.json';
  const [data, visible] = await Promise.all([
    state[key]?.length ? state[key] : fetchCachedJsonAsset(path),
    window.MidwayGameCatalog.loadVisibility()
  ]);
  if (!moduleReadContextMatches(context)) return;
  const rows = unwrapCatalogData(data, key);
  if (!visible || !rows.length) return ensurePanelCatalogs();
  if (!state[key]?.length) state[key] = rows.map(row => normalizeCatalogEntry(row, vehicle ? 'vehicle' : 'item'));
}

async function refreshCatalogs() {
  const context = moduleReadContext();
  const [staticItems, staticVehicles, skills] = await Promise.all([
    fetchCachedJsonAsset('/panel-assets/spawnable-items-lite.json').then(data => data || fetchCachedJsonAsset('/panel-assets/spawnable-items.json')),
    fetchCachedJsonAsset('/panel-assets/spawnable-vehicles.json'),
    api('/api/player/skill-catalog').catch(() => []),
    window.MidwayGameCatalog?.loadVisibility?.()
  ]);
  let items = unwrapCatalogData(staticItems, 'items');
  let vehicles = unwrapCatalogData(staticVehicles, 'vehicles');
  if (!items.length) items = unwrapCatalogData(await api('/api/catalog/items').catch(() => []), 'items');
  if (!vehicles.length) vehicles = unwrapCatalogData(await api('/api/catalog/vehicles').catch(() => []), 'vehicles');
  if (!moduleReadContextMatches(context)) return;
  state.items = items.map(entry => normalizeCatalogEntry(entry, 'item'));
  state.vehicles = vehicles.map(entry => normalizeCatalogEntry(entry, 'vehicle'));
  if (state.itemIconAssetsLoaded) {
    refreshCatalogIconAliases();
  } else {
    loadItemIconAssets({ rerender: true }).catch(() => {});
  }
  state.skillCatalog = mergeSkillCatalog(skills);
  if (els.itemCatalog) {
    const options = window.MidwayGameCatalog?.selectable?.('item', state.items) ?? state.items;
    els.itemCatalog.innerHTML = options.map(item => `<option value="${escapeAttr(item.itemId || item.id || '')}">${escapeHtml(item.name || item.category || '')}</option>`).join('');
  }
  if (els.vehicleCatalog) {
    const options = window.MidwayGameCatalog?.selectable?.('vehicle', state.vehicles) ?? state.vehicles;
    els.vehicleCatalog.innerHTML = options.map(vehicle => `<option value="${escapeAttr(vehicle.vehicleId || vehicle.id || '')}">${escapeHtml(vehicle.name || vehicle.category || '')}</option>`).join('');
  }
  if (els.skillCatalog) {
    els.skillCatalog.innerHTML = [
      '<option value="allskills">Все навыки сразу - уровень из поля рядом</option>',
      '<option value="AllSkills">Все навыки сразу - режим Wargm</option>'
    ].concat(state.skillCatalog.map(skillOptionHtml)).join('');
  }
  renderCharacterPackCatalog();
  renderModuleCatalog();
}

function moduleIsRetired(module) {
  // Retirement belongs to this server's config, never a global module denylist.
  return Boolean(module && module.config && module.config.Retired === true);
}

async function refreshModules(selectedOnly = false) {
  // Player cards can refresh module state without first opening the modules
  // page; they are also consumers of the deferred module code.
  await ensureModuleFieldsBundle();
  const generation = (Number(state.modulesReadGeneration) || 0) + 1;
  state.modulesReadGeneration = generation;
  state.readSelectedModule = null;
  const context = moduleReadContext();
  try {
    const data = await api('/api/plugins');
    if (generation !== state.modulesReadGeneration || !moduleReadContextMatches(context)) return false;
    if (!Array.isArray(data)) throw new Error('Некорректный список модулей');
    const keys = data.map(module => module && typeof module.key === 'string' ? module.key.trim().toLowerCase() : '');
    if (keys.some(key => !key) || new Set(keys).size !== keys.length) throw new Error('Некорректные или повторяющиеся ключи модулей');
    const modules = ensurePanelModules(data);
    const current = () => generation === state.modulesReadGeneration && moduleReadContextMatches(context);
    const firstLoad = selectedOnly || !moduleReadContextMatches(state.modulesListContext) || !state.modules.length || !!state.modulesLoadError;
    const selectAvailable = () => {
      if (!state.modules.some(module => module.key === state.selectedModule)) {
        const first = state.modules.find(module => module.advertised || moduleConfigIsVerified(module)) ||
          (selectedOnly ? state.modules[0] : null);
        selectModuleKey(first ? first.key : null, { replaceHistory: true });
      }
    };
    if (firstLoad) {
      state.modules = modules.filter(module => !moduleIsRetired(module)).map(module => ({ ...module }));
      state.modulesLoadError = '';
      state.modulesListContext = context;
      rememberModuleConfigBaselines([]);
      selectAvailable();
      if (!selectedOnly) renderModules();
    }
    // Keep unread settings private until their own response is verified.
    const publishRead = module => {
      if (!firstLoad || !module || !current()) return;
      const index = state.modules.findIndex(row => row.key === module.key);
      if (moduleIsRetired(module)) {
        const wasSelected = module.key === state.selectedModule;
        if (index >= 0) state.modules.splice(index, 1);
        delete state.moduleConfigBaselines[module.key];
        delete state.moduleConfigRevisions[module.key];
        selectAvailable();
        renderModules(!wasSelected);
        return;
      }
      if (index < 0) state.modules.push(module);
      else state.modules[index] = module;
      rememberModuleConfigBaselines([module], false);
      if (module.key === state.selectedModule) renderModules();
    };
    if (selectedOnly) {
      // Automatic navigation only needs the active editor. Explicit refresh
      // retains the complete scan, including discovery of unadvertised configs.
      const pending = new Map();
      const readSelected = () => {
        if (!current() || state.page !== 'modules' || document.hidden) return;
        const key = state.selectedModule;
        const item = state.modules.find(row => row.key === key);
        if (!item || item.configRead) return;
        if (pending.has(key)) return pending.get(key);
        const read = hydratePanelModules(modules, context, current, publishRead, key)
          .then(() => {
            if (!current()) return;
            if (state.selectedModule !== key) renderModules(true);
            renderCharacterPackCatalog();
          }).catch(error => { if (current()) toast(error); })
          .finally(() => pending.delete(key));
        pending.set(key, read);
        return read;
      };
      state.readSelectedModule = readSelected;
      renderModules();
      await readSelected();
      return current();
    }
    await hydratePanelModules(modules, context, current, publishRead);
    if (!current()) return false;
    const selectionBefore = state.selectedModule;
    if (!firstLoad) {
      state.modules = modules.filter(module => !moduleIsRetired(module));
      rememberModuleConfigBaselines(state.modules);
    }
    state.modulesLoadError = '';
    selectAvailable();
    renderModules(firstLoad && selectionBefore === state.selectedModule);
    renderCharacterPackCatalog();
    return true;
  } catch (_) {
    if (generation !== state.modulesReadGeneration || !moduleReadContextMatches(context)) return false;
    state.modulesLoadError = 'Не удалось перечитать список и настройки модулей. Последние данные не используются для сохранения.';
    state.modules.forEach(module => { module.configRead = { available: false, error: 'Ошибка загрузки списка модулей', context }; });
    state.moduleConfigBaselines = {};
    state.moduleConfigRevisions = {};
    renderModules();
    throw new Error(state.modulesLoadError);
  }
}

function moduleReadContext() {
  return { apiBase: state.apiBase, apiKey: state.apiKey, generation: state.apiConnectionGeneration };
}

function moduleReadContextMatches(context) {
  return Boolean(context && context.apiBase === state.apiBase && context.apiKey === state.apiKey &&
    context.generation === state.apiConnectionGeneration);
}

function readModuleConfigPayload(data, expectedKey) {
  if (!data || typeof data !== 'object' || Array.isArray(data) || data.ok === false || data.success === false) return null;
  let payload = data;
  if (Object.prototype.hasOwnProperty.call(data, 'ok') && Object.prototype.hasOwnProperty.call(data, 'data')) payload = data.data;
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return null;
  if (payload.ok === false || payload.success === false) return null;
  const wrapped = Object.prototype.hasOwnProperty.call(payload, 'config');
  if (payload.key !== undefined && (typeof payload.key !== 'string' || payload.key.trim().toLowerCase() !== String(expectedKey).trim().toLowerCase())) return null;
  if (wrapped && typeof payload.key !== 'string') return null;
  for (const name of ['runtimeConfigActive', 'migrationRequired', 'legacyAliasConflict']) {
    if (wrapped && payload[name] !== undefined && typeof payload[name] !== 'boolean') return null;
  }
  const config = wrapped ? payload.config : payload;
  if (!config || typeof config !== 'object' || Array.isArray(config)) return null;
  const receiptNames = new Set(['ok', 'success', 'message', 'error', 'result', 'status', 'statusText', 'source', 'operationId', 'queued', 'failed',
    'key', 'name', 'description', 'category', 'runtimeConfigActive', 'migrationRequired', 'legacyAliasConflict']);
  // Native {key,config:{}} is a valid empty config. A bare empty object/receipt
  // has no module identity or settings, so cannot establish a writable baseline.
  if (!wrapped && !Object.keys(config).some(name => !receiptNames.has(name))) return null;
  const enabledKeys = ['Enabled', 'enabled'].filter(name => Object.prototype.hasOwnProperty.call(config, name));
  if (enabledKeys.some(name => typeof config[name] !== 'boolean') ||
    enabledKeys.some(name => config[name] !== config[enabledKeys[0]])) return null;
  return { config, enabled: enabledKeys.length ? config[enabledKeys[0]] : null,
    diagnostics: { legacyAliasConflict: wrapped && payload.legacyAliasConflict === true,
      migrationRequired: wrapped && payload.migrationRequired === true,
      runtimeConfigActive: !wrapped || payload.runtimeConfigActive !== false } };
}

function moduleUsesLegacyConfig(key) {
  return false;
}

function moduleConfigReadRoute(key) {
  return `/api/plugin-config?name=${encodeURIComponent(key)}${moduleUsesLegacyConfig(key) ? '' : '&strict=1'}`;
}

function moduleConfigReadMessage(status) {
  return ({
    legacy_api: 'API сервера требует обновления: происхождение конфига не подтверждено. Запись недоступна.',
    missing: 'Файл настроек не найден. Локальный шаблон не заменяет конфиг сервера.',
    invalid_json: 'Файл настроек содержит некорректный JSON. Запись заблокирована до восстановления файла.',
    invalid_root: 'Ответ или структура настроек некорректны. Запись заблокирована.',
    too_large: 'Файл настроек превышает допустимый размер чтения. Запись заблокирована.',
    read_failed: 'Не удалось прочитать файл настроек. Перечитайте настройки; запись пока недоступна.',
    read_only: 'Настройки прочитаны, но сервер не подтвердил возможность безопасной записи. Доступен только просмотр.'
  })[status] || 'Настройки не подтверждены. Перечитайте настройки модулей.';
}

function readModuleConfigResult(data, expectedKey) {
  if (moduleUsesLegacyConfig(expectedKey)) {
    const parsed = readModuleConfigPayload(data, expectedKey);
    return parsed ? { ...parsed, available: true } : { available: false, error: 'Конфиг не получен: ошибка запроса или некорректный ответ' };
  }
  let payload = data;
  if (payload && payload.ok !== false && Object.prototype.hasOwnProperty.call(payload, 'data')) payload = payload.data;
  const failed = status => ({ available: false, strict: true, readStatus: status, writable: false,
    sourceRevision: null, error: moduleConfigReadMessage(status) });
  if (!payload || typeof payload !== 'object' || Array.isArray(payload) || payload.ok === false) return failed('invalid_root');
  if (!Object.prototype.hasOwnProperty.call(payload, 'configRead')) return failed('legacy_api');
  const read = payload.configRead;
  if (typeof payload.key !== 'string' || payload.key.trim().toLowerCase() !== String(expectedKey).trim().toLowerCase() ||
    !read || typeof read !== 'object' || Array.isArray(read) || payload.runtimeLoaded !== null ||
    !['ready', 'missing', 'invalid_json', 'invalid_root', 'too_large', 'read_failed'].includes(read.readStatus) ||
    typeof read.sourceKind !== 'string' || !read.sourceKind.trim() || typeof read.writable !== 'boolean' ||
    !(read.sourceRevision === null || typeof read.sourceRevision === 'string')) return failed('invalid_root');
  if (read.readStatus !== 'ready') {
    if (payload.config !== null || read.writable || read.sourceRevision !== null) return failed('invalid_root');
    return { ...failed(read.readStatus), sourceKind: read.sourceKind };
  }
  const parsed = readModuleConfigPayload(payload, expectedKey);
  if (!parsed || (read.writable && (typeof read.sourceRevision !== 'string' || !read.sourceRevision.trim()))) return failed('invalid_root');
  return { ...parsed, diagnostics: { ...parsed.diagnostics, runtimeConfigActive: null },
    available: true, strict: true, readStatus: 'ready', sourceKind: read.sourceKind,
    sourceRevision: read.sourceRevision, writable: read.writable, runtimeLoaded: null,
    garageReady: payload.garageReady };
}

function moduleConfigIsVerified(module) {
  return Boolean(module && !module.synthetic && module.configRead && module.configRead.available === true &&
    moduleReadContextMatches(module.configRead.context) && (moduleUsesLegacyConfig(module.key) ||
      (module.configRead.strict === true && module.configRead.readStatus === 'ready')));
}

function moduleConfigReadState(result, context) {
  const { available, strict, readStatus, sourceKind, sourceRevision, writable, error } = result;
  return { available, strict, readStatus, sourceKind, sourceRevision, writable, error, context,
    garageReady: result.garageReady };
}

function moduleConfigIsWritable(module) {
  const key = String(module && module.key || '').trim().toLowerCase();
  if (!moduleConfigIsVerified(module) || !state.moduleConfigBaselines[key]) return false;
  if (moduleUsesLegacyConfig(key)) return true;
  const read = module.configRead;
  return Boolean(read.writable === true && typeof read.sourceRevision === 'string' && read.sourceRevision.trim() &&
    state.moduleConfigRevisions && state.moduleConfigRevisions[key] === read.sourceRevision);
}

function moduleConfiguredEnabled(module) {
  if (!moduleConfigIsVerified(module)) return null;
  const config = module.config || {};
  const keys = ['Enabled', 'enabled'].filter(key => Object.prototype.hasOwnProperty.call(config, key));
  if (!keys.length || keys.some(key => typeof config[key] !== 'boolean' || config[key] !== config[keys[0]])) return null;
  return config[keys[0]];
}

function moduleConfigFingerprint(config) {
  try {
    const value = JSON.stringify(config);
    return typeof value === 'string' ? value : '';
  } catch (_) {
    return '';
  }
}

function rememberModuleConfigBaselines(modules, replace = true) {
  const baselines = replace ? {} : state.moduleConfigBaselines;
  const revisions = replace ? {} : state.moduleConfigRevisions;
  (Array.isArray(modules) ? modules : []).forEach(module => {
    const key = String(module && module.key || '').trim().toLowerCase();
    const fingerprint = moduleConfigIsVerified(module) ? moduleConfigFingerprint(module.config) : '';
    delete baselines[key];
    delete revisions[key];
    if (key && fingerprint) baselines[key] = fingerprint;
    if (key && fingerprint && !moduleUsesLegacyConfig(key) && module.configRead.writable === true &&
      typeof module.configRead.sourceRevision === 'string' && module.configRead.sourceRevision.trim()) revisions[key] = module.configRead.sourceRevision;
  });
  state.moduleConfigBaselines = baselines;
  state.moduleConfigRevisions = revisions;
}

function defaultBattlepassItemsText(day, vip = false) {
  if (day === 2) return vip ? 'Apple_2|4' : 'Apple_2|2';
  if (day === 5) return vip ? 'CannedGoulash|2' : 'CannedGoulash|1';
  if (day === 10) return vip ? 'Emergency_bandage_Big|2' : 'Emergency_bandage_Big|1';
  if (day === 20) return vip ? 'Apple_2|4;CannedGoulash|2' : 'Apple_2|2;CannedGoulash|1';
  if (day === 30) return vip ? 'MRE_Cheeseburger|2;Emergency_bandage_Big|2' : 'MRE_Cheeseburger|1;Emergency_bandage_Big|1';
  return '';
}

function defaultBattlepassRewards(vip = false) {
  return Array.from({ length: 30 }, (_, index) => {
    const day = index + 1;
    const money = vip
      ? (day === 1 ? 5000 : day === 2 ? 8000 : day === 3 ? 3000 : 2500 + day * 400)
      : (day === 1 ? 3000 : day === 2 ? 5000 : day === 3 ? 1000 : 1000 + day * 250);
    const gold = vip ? (day % 5 === 0 ? 2 : 0) : ([7, 14, 21, 30].includes(day) ? 1 : 0);
    const fame = vip ? (day % 3 === 0 ? 50 : 0) : (day % 5 === 0 ? 25 : 0);
    return {
      Enabled: true,
      Day: day,
      MoneyAmount: money,
      GoldAmount: gold,
      FameAmount: fame,
      ItemsText: defaultBattlepassItemsText(day, vip),
      Message: vip ? 'VIP Battlepass награда {day}/{maxDays} получена.' : 'Battlepass награда {day}/{maxDays} получена.'
    };
  });
}





function moduleConfig(key) {
  const mod = state.modules.find(item => item.key === key);
  return mod && mod.config ? mod.config : {};
}

function characterPackOptions() {
  const cfg = moduleConfig('character-packs');
  const packs = Array.isArray(cfg.Packs) ? cfg.Packs : [];
  const presets = Array.isArray(cfg.SkillPresets) ? cfg.SkillPresets : [];
  const items = packs.map(pack => ({
    value: pack.Name || '',
    label: pack.Description || pack.Name || 'пакет'
  })).concat(presets.map(preset => ({
    value: preset.Name || preset.Skill || '',
    label: preset.Description || preset.Skill || 'пресет навыка'
  }))).filter(entry => entry.value);
  if (!items.some(entry => String(entry.value).toLowerCase() === 'fullstats')) {
    items.unshift({ value: 'fullstats', label: 'Полный пресет атрибутов' });
  }
  return items;
}

function renderCharacterPackCatalog() {
  if (!els.characterPackCatalog) return;
  els.characterPackCatalog.innerHTML = characterPackOptions()
    .map(entry => `<option value="${escapeAttr(entry.value)}">${escapeHtml(entry.label || '')}</option>`)
    .join('');
}

async function ensureModulesLoaded() {
  if (!state.modules.length || state.readSelectedModule) {
    // /api/plugins carries only module metadata.  Hydrate configs before a
    // player card derives module status, otherwise enabled modules look off.
    await refreshModules();
    updatePlayerBattlepassControls();
  }
}

function hasVerifiedModuleConfig(key) {
  const normalized = String(key || '').trim().toLowerCase();
  const module = state.modules.find(item => String(item && item.key || '').trim().toLowerCase() === normalized);
  return moduleConfigIsVerified(module);
}

async function ensurePlayerCardModulesLoaded() {
  // Card status never derives from editable templates or module metadata.
  // Only this read is needed here; opening a card must not hydrate all modules.
  await refreshPlayerBattlepassConfig();
  updatePlayerWelcomeControls();
  updatePlayerBattlepassControls();
}

function readPlayerBattlepassConfig(data) {
  const verified = readModuleConfigResult(data, 'battlepass');
  if (!verified.available || verified.enabled === null) return null;
  return { data, config: verified.config, enabled: verified.enabled,
    configurationUsable: verified.diagnostics.migrationRequired !== true, runtimeLoaded: null };
}

function playerBattlepassReadContextMatches(read) {
  return Boolean(read && read.apiBase === state.apiBase && read.apiKey === state.apiKey && read.generation === state.apiConnectionGeneration);
}

async function refreshPlayerBattlepassConfig(force = false) {
  const previous = state.playerBattlepassRead;
  const sameContext = playerBattlepassReadContextMatches(previous);
  if (sameContext && previous.loading) return previous.promise;
  // Brief cache also bounds failed automatic reads when switching players.
  // The explicit read-only retry bypasses it; rendering never starts a request.
  if (!force && sameContext && Date.now() - previous.attemptedAt >= 0 && Date.now() - previous.attemptedAt < 30000) {
    updatePlayerBattlepassControls();
    return previous.available;
  }
  const read = {
    apiBase: state.apiBase, apiKey: state.apiKey, attemptedAt: Date.now(),
    generation: state.apiConnectionGeneration,
    loading: true, available: false, snapshot: sameContext ? previous.snapshot : null, result: null, promise: null
  };
  state.playerBattlepassRead = read;
  updatePlayerBattlepassControls();
  read.promise = Promise.resolve().then(() => {
    if (state.playerBattlepassRead !== read || !playerBattlepassReadContextMatches(read)) return null;
    return api(moduleConfigReadRoute('battlepass'));
  }).then(data => {
    if (state.playerBattlepassRead !== read || !playerBattlepassReadContextMatches(read)) return false;
    read.result = readModuleConfigResult(data, 'battlepass');
    const snapshot = readPlayerBattlepassConfig(data);
    read.available = Boolean(snapshot);
    if (snapshot) read.snapshot = snapshot;
    return read.available;
  }).catch(() => {
    read.result = { available: false, error: moduleConfigReadMessage('read_failed') };
    return false;
  }).finally(() => {
    read.loading = false;
    if (state.playerBattlepassRead === read) updatePlayerBattlepassControls();
  });
  return read.promise;
}

async function refreshHomes() {
  const data = await api('/api/home/list');
  state.homes = Array.isArray(data) ? data : [];
  renderHomes();
}

function renderHomes() {
  if (!els.homeList) return;
  els.homeList.innerHTML = state.homes.length ? state.homes.slice().reverse().slice(0, 12).map(home => `<article class="event home-row">
    <div class="meta"><span>${escapeHtml(home.label || 'home')}</span><span>${fmtTime(home.utc)}</span></div>
    <div>${escapeHtml(home.name || home.steamId || '')}: ${Number(home.x || 0).toFixed(0)}, ${Number(home.y || 0).toFixed(0)}, ${Number(home.z || 0).toFixed(0)}</div>
    <button class="btn" data-home-label="${escapeAttr(home.label || 'home')}" data-home-x="${escapeAttr(home.x || 0)}" data-home-y="${escapeAttr(home.y || 0)}" data-home-z="${escapeAttr(home.z || 0)}">Телепорт</button>
  </article>`).join('') : '<div class="event">Сохранённых точек пока нет.</div>';
}

function welcomeStateRows(data) {
  if (!Array.isArray(data) || data.length > 50000) return null;
  const identityKeys = ['steamId', 'steam', 'name', 'userProfileId', 'profileId', 'targetSteamId', 'targetName', 'playerName', 'serverUserProfileId', 'ProfileId'];
  const valid = data.every(row => {
    if (!row || typeof row !== 'object' || Array.isArray(row)) return false;
    if (!identityKeys.some(key => (typeof row[key] === 'string' && row[key].trim()) ||
      (/profile/i.test(key) && Number.isSafeInteger(row[key]) && row[key] >= 0))) return false;
    if (identityKeys.some(key => row[key] != null && typeof row[key] !== 'string' &&
      !(/profile/i.test(key) && Number.isSafeInteger(row[key])))) return false;
    if (row.ok != null && typeof row.ok !== 'boolean') return false;
    if (row.result != null && (typeof row.result !== 'object' || Array.isArray(row.result) ||
      (row.result.ok != null && typeof row.result.ok !== 'boolean'))) return false;
    return true;
  });
  return valid ? data : null;
}

function welcomeStateReady() {
  return state.welcomeTimersAvailable === true && state.welcomeClaimsAvailable === true && !state.welcomeTimersLoading;
}

function assertWelcomeStateReady() {
  if (!welcomeStateReady()) throw new Error('Команда не отправлена: статус стартпака не подтверждён. Обнови данные перед действием.');
}

async function refreshWelcomeTimers() {
  const generation = (Number(state.welcomeReadGeneration) || 0) + 1;
  state.welcomeReadGeneration = generation;
  state.welcomeTimersLoading = true;
  try {
    updatePlayerWelcomeControls();
    renderWelcomeTimers();
    const results = await Promise.allSettled([
      Promise.resolve().then(() => api('/api/welcome-pack/timers')),
      Promise.resolve().then(() => api('/api/module-state?key=welcome-pack'))
    ]);
    if (generation !== state.welcomeReadGeneration) return false;
    const timers = results[0].status === 'fulfilled' ? welcomeStateRows(results[0].value) : null;
    const claims = results[1].status === 'fulfilled' ? welcomeStateRows(results[1].value) : null;
    state.welcomeTimersAvailable = timers !== null;
    state.welcomeClaimsAvailable = claims !== null;
    // A failed read is not an empty journal. Keep each last valid snapshot,
    // but do not enable state-dependent actions until both reads succeed.
    if (timers !== null) state.welcomeTimers = mergeWelcomeTimersWithOptimistic(timers);
    if (claims !== null) state.welcomeClaims = claims;
    if (timers !== null && claims !== null) state.welcomeTimersLoaded = true;
    return timers !== null && claims !== null;
  } finally {
    if (generation === state.welcomeReadGeneration) {
      state.welcomeTimersLoading = false;
      renderWelcomeTimers();
      updatePlayerWelcomeControls();
    }
  }
}

function renderWelcomeTimers() {
  if (!els.welcomeTimers) return;
  const available = welcomeStateReady();
  const notice = available ? '' : `<div class="event" role="status">${state.welcomeTimersLoading
    ? 'Обновляю статус стартпаков. Действия временно недоступны.'
    : 'Статус стартпаков недоступен. Если ниже есть записи, это последний сохранённый снимок; он может быть устаревшим. Обнови данные перед действием.'}</div>`;
  const latestByPlayer = new Map();
  const keyFor = row => String(row.steamId || row.steam || row.name || row.userProfileId || 'unknown').toLowerCase();
  for (const timer of state.welcomeTimers || []) {
    const key = keyFor(timer);
    latestByPlayer.set(key, Object.assign({}, latestByPlayer.get(key) || {}, { timer }));
  }
  for (const claim of state.welcomeClaims || []) {
    const key = keyFor(claim);
    const current = latestByPlayer.get(key) || {};
    current.claims = current.claims || [];
    current.claims.push(claim);
    latestByPlayer.set(key, current);
  }
  const rows = Array.from(latestByPlayer.values()).map(entry => {
    const claims = (entry.claims || []).slice().sort((a, b) => String(b.utc || '').localeCompare(String(a.utc || '')));
    const claim = claims[0] || {};
    const timer = entry.timer || {};
    const result = claim.result && typeof claim.result === 'object' ? claim.result : null;
    const resultData = result && result.data && typeof result.data === 'object' && !Array.isArray(result.data) ? result.data : {};
    const ok = claim.gameplayConfirmed === true || (result && result.gameplayConfirmed === true) || resultData.gameplayConfirmed === true;
    const confirmation = String(claim.confirmation || (result && result.confirmation) || resultData.confirmation || '').toLowerCase();
    const awaitingProof = !ok && (claim.transportDispatched === true || (result && result.transportDispatched === true) ||
      resultData.transportDispatched === true || Boolean(confirmation && !['failed', 'rejected', 'not-dispatched', 'target-revalidation-failed'].includes(confirmation)));
    const failed = !ok && !awaitingProof && (claim.ok === false || (result && result.ok === false));
    return {
      steamId: claim.steamId || timer.steamId || '',
      name: claim.name || timer.name || '',
      ok,
      failed,
      awaitingProof,
      claimUtc: claim.utc || timer.utc || '',
      expiresAtUtc: timer.expiresAtUtc || '',
      cooldownHours: timer.cooldownHours ?? '',
      message: claim.message || (result && result.error) || ''
    };
  }).sort((a, b) => String(b.claimUtc || '').localeCompare(String(a.claimUtc || '')));
  els.welcomeTimers.innerHTML = notice + (rows.length ? `<div class="welcome-claims">
    <div class="welcome-claims-head">
      <b>Игрок</b><b>SteamID</b><b>Получал</b><b>Следующий доступ</b><b></b>
    </div>
    ${rows.map(row => {
      const status = row.ok ? 'Получение подтверждено' : row.failed ? 'Ошибка' : row.awaitingProof ? 'Ожидает проверки' : 'Есть отметка';
      const statusClass = row.ok ? 'good-text' : (row.failed ? 'bad-text' : 'muted-line');
      const resetTarget = row.steamId || row.name || '';
      return `<article class="welcome-claim-row">
        <span><b>${escapeHtml(row.name || 'игрок')}</b><small>${escapeHtml(row.message || '')}</small></span>
        <span>${escapeHtml(row.steamId || '-')}</span>
        <span class="${statusClass}">${escapeHtml(status)}${row.claimUtc ? `<small>${escapeHtml(fmtTime(row.claimUtc))}</small>` : ''}</span>
        <span>${row.expiresAtUtc ? escapeHtml(fmtTime(row.expiresAtUtc)) : (row.cooldownHours !== '' ? `${escapeHtml(row.cooldownHours)} ч.` : '-')}</span>
        <button class="mini-action danger" type="button"
          ${available ? '' : 'disabled aria-disabled="true"'}
          data-welcome-reset="${escapeAttr(resetTarget)}"
          data-welcome-steam="${escapeAttr(row.steamId || '')}"
          data-welcome-name="${escapeAttr(row.name || '')}">Сбросить</button>
      </article>`;
    }).join('')}
  </div>` : (available ? '<div class="event">В прочитанных журналах пока нет отметок стартового набора.</div>' : ''));
}

function welcomeIdentityFrom(row) {
  return {
    steam: String(row && (row.steamId || row.steam || row.targetSteamId) || '').trim(),
    name: String(row && (row.name || row.targetName || row.playerName) || '').trim().toLowerCase(),
    profile: String(row && (row.userProfileId || row.serverUserProfileId || row.profileId || row.ProfileId) || '').trim()
  };
}

function welcomeTargetIdentity(target = state.selectedPlayerTarget) {
  const live = target ? findPlayerByIdentity(target.steamId, target.name, target.runtimeKey) : null;
  return {
    steam: String(target && target.steamId || live && (live.steamId || live.SteamId || live.steam) || '').trim(),
    name: String(target && target.name || live && (live.name || live.Name || live.playerName) || '').trim().toLowerCase(),
    profile: String(target && target.profileId || live && (live.userProfileId || live.serverUserProfileId || live.profileId || live.ProfileId) || '').trim()
  };
}

function welcomeRowMatchesTarget(row, targetIdentity) {
  const rowId = welcomeIdentityFrom(row);
  if (targetIdentity.steam && rowId.steam && targetIdentity.steam === rowId.steam) return true;
  if (targetIdentity.profile && rowId.profile && targetIdentity.profile === rowId.profile) return true;
  return Boolean(targetIdentity.name && rowId.name && targetIdentity.name === rowId.name);
}

function mergeWelcomeTimersWithOptimistic(timers) {
  const rows = Array.isArray(timers) ? timers.slice() : [];
  for (const optimistic of state.welcomeOptimisticTimers || []) {
    const identity = welcomeIdentityFrom(optimistic);
    const exists = rows.some(row => welcomeRowMatchesTarget(row, identity));
    if (!exists) rows.push(optimistic);
  }
  return rows;
}

function markWelcomePackReceivedLocal(target = modalTargetBody()) {
  const now = new Date().toISOString();
  const row = {
    utc: now,
    at: Math.floor(Date.now() / 1000),
    steamId: target.steamId || target.steam || '',
    name: target.name || '',
    userProfileId: target.profileId || target.userProfileId || '',
    optimistic: true
  };
  const identity = welcomeIdentityFrom(row);
  state.welcomeOptimisticTimers = (state.welcomeOptimisticTimers || []).filter(existing => !welcomeRowMatchesTarget(existing, identity));
  state.welcomeOptimisticTimers.push(row);
  state.welcomeTimers = mergeWelcomeTimersWithOptimistic(state.welcomeTimers || []);
  state.welcomeTimersLoaded = true;
  state.welcomeTimersLoading = false;
  renderWelcomeTimers();
  updatePlayerWelcomeControls();
}

function clearWelcomePackReceivedLocal(target = modalTargetBody()) {
  const identity = welcomeTargetIdentity(target);
  state.welcomeOptimisticTimers = (state.welcomeOptimisticTimers || []).filter(row => !welcomeRowMatchesTarget(row, identity));
  state.welcomeTimers = (state.welcomeTimers || []).filter(row => !welcomeRowMatchesTarget(row, identity));
  renderWelcomeTimers();
  updatePlayerWelcomeControls();
}

function welcomePackStatusFor(target = state.selectedPlayerTarget) {
  const targetIdentity = welcomeTargetIdentity(target);
  if (!targetIdentity.steam && !targetIdentity.name && !targetIdentity.profile) return { received: false, timer: null };
  const timers = (state.welcomeTimers || [])
    .filter(row => welcomeRowMatchesTarget(row, targetIdentity))
    .sort((a, b) => String(b.utc || '').localeCompare(String(a.utc || '')));
  return { received: timers.length > 0, timer: timers[0] || null };
}

function updatePlayerWelcomeControls() {
  const claimButtons = [els.playerActionWelcome, els.playerActionWelcomeProfile, els.playerActionWelcomeCharacter].filter(Boolean);
  const resetButtons = [els.playerActionWelcomeReset, els.playerActionWelcomeResetProfile, els.playerActionWelcomeResetCharacter].filter(Boolean);
  if (!claimButtons.length) return;
  const status = welcomePackStatusFor();
  const hasTarget = Boolean(state.selectedPlayerTarget && (state.selectedPlayerTarget.steamId || state.selectedPlayerTarget.name || state.selectedPlayerTarget.profileId));
  const checking = hasTarget && state.welcomeTimersLoading === true;
  const available = welcomeStateReady();
  const strips = [els.playerWelcomeStrip, els.playerWelcomeStripProfile].filter(Boolean);
  if (els.playerWelcomeRefresh) {
    els.playerWelcomeRefresh.disabled = state.welcomeTimersLoading === true;
    els.playerWelcomeRefresh.textContent = state.welcomeTimersLoading ? 'Проверяю статус...' : 'Проверить статус';
  }
  strips.forEach(strip => {
    strip.classList.toggle('is-checking', checking);
    strip.classList.toggle('is-received', available && status.received);
  });
  const statusText = !hasTarget ? 'Выбери игрока' : checking ? 'Проверяю стартпак' : !available
    ? 'Статус стартпака недоступен' : (status.received ? 'Есть отметка стартпака' : 'Отметки стартпака нет');
  [els.playerWelcomeStatus, els.playerWelcomeStatusProfile].filter(Boolean).forEach(label => { label.textContent = statusText; });
  const timerText = status.timer && (status.timer.utc || status.timer.timestampUtc || status.timer.time)
    ? `Последняя отметка: ${formatShortDateTime(status.timer.utc || status.timer.timestampUtc || status.timer.time)}.`
    : 'Выдача и снятие отметки находятся в окне выдачи предметов.';
  const hintText = checking ? 'Читаю отметки стартового набора...' : !available
    ? 'Не удалось подтвердить свежий статус. Прошлые записи могут быть устаревшими; обнови данные перед действием.'
    : `${timerText} Отметка таймера не подтверждает получение всех предметов в игре.`;
  [els.playerWelcomeHint, els.playerWelcomeHintProfile].filter(Boolean).forEach(label => { label.textContent = hintText; });
  claimButtons.forEach(btn => {
    const disabledByWelcomeState = !hasTarget || !available || status.received;
    btn.dataset.runtimeBusinessDisabled = disabledByWelcomeState ? 'true' : 'false';
    btn.disabled = disabledByWelcomeState;
    btn.textContent = checking ? 'Проверяю стартпак' : !available ? 'Статус недоступен' : (status.received ? 'Есть отметка стартпака' : 'Выдать стартпак');
    btn.classList.toggle('primary', hasTarget && available && !status.received);
    btn.classList.toggle('welcome-received', available && status.received);
  });
  resetButtons.forEach(btn => {
    btn.hidden = !hasTarget;
    const disabledByWelcomeState = !hasTarget || !available || !status.received;
    btn.dataset.runtimeBusinessDisabled = disabledByWelcomeState ? 'true' : 'false';
    btn.disabled = disabledByWelcomeState;
    btn.textContent = checking ? 'Проверка...' : !available ? 'Статус недоступен' : (status.received ? 'Снять отметку' : 'Отметки нет');
  });
  syncRuntimeMutationControls();
}

function updatePlayerBattlepassControls() {
  const strips = [els.playerBattlepassStrip, els.playerBattlepassStripProfile].filter(Boolean);
  if (!strips.length) return;
  const read = playerBattlepassReadContextMatches(state.playerBattlepassRead) ? state.playerBattlepassRead : null;
  const loading = Boolean(read && read.loading);
  const snapshot = read && read.available && !loading ? read.snapshot : null;
  const ready = Boolean(snapshot && snapshot.configurationUsable);
  const enabled = ready && snapshot.enabled === true;
  const cfg = ready ? snapshot.config : {};
  const maxDays = cfg.MaxDays ?? cfg.maxDays;
  const delay = cfg.DelayAfterJoinSeconds ?? cfg.delayAfterJoinSeconds ?? cfg.JoinDelaySeconds ?? cfg.joinDelaySeconds;
  const vipSettings = cfg.VipSettings || cfg.vipSettings || {};
  const vip = vipSettings.Enabled ?? vipSettings.enabled;
  const details = [];
  if (Number.isSafeInteger(maxDays) && maxDays > 0) details.push(`Дней наград: ${maxDays}.`);
  if (Number.isFinite(delay) && delay >= 0) details.push(`Задержка в конфигурации: ${delay} сек.`);
  if (typeof vip === 'boolean') details.push(vip ? 'VIP-награды включены в конфигурации.' : 'VIP-награды отключены в конфигурации.');
  const statusText = loading ? 'Проверяю Battlepass…' : !ready ? 'Статус Battlepass недоступен'
    : enabled ? 'Battlepass включён в конфигурации' : 'Battlepass отключён в конфигурации';
  const hintText = loading ? 'Читаю настройки Battlepass с сервера…' : !ready
    ? (snapshot && !snapshot.configurationUsable ? 'Сервер сообщил, что конфигурации нужна миграция. Фактический статус модуля не подтверждён.'
      : `${read && read.snapshot ? 'Предыдущий снимок устарел. ' : ''}${read && read.result && read.result.error || 'Не удалось подтвердить настройки.'} Нажми «Проверить Battlepass».`)
    : `${details.join(' ')} Фактическая работа модуля и получение награды игроком этим чтением не подтверждаются.`.trim();
  strips.forEach(strip => {
    strip.classList.toggle('is-received', enabled);
    strip.classList.toggle('is-checking', loading);
  });
  [els.playerBattlepassStatus, els.playerBattlepassStatusProfile].filter(Boolean).forEach(label => { label.textContent = statusText; });
  [els.playerBattlepassHint, els.playerBattlepassHintProfile].filter(Boolean).forEach(label => { label.textContent = hintText; });
  [els.playerBattlepassRefresh, els.playerBattlepassRefreshProfile].filter(Boolean).forEach(button => {
    button.disabled = loading;
    button.textContent = loading ? 'Проверяю Battlepass…' : 'Проверить Battlepass';
  });
}

async function refreshServices() {
  await ensureModulesLoaded();
  if (!state.players.length) await refreshPlayers().catch(() => {});
  const fast = moduleConfig('fast-travel');
  const routes = Array.isArray(fast.Outposts) ? fast.Outposts : (Array.isArray(fast.outposts) ? fast.outposts : (Array.isArray(fast.points) ? fast.points : []));
  els.fastRoute.innerHTML = '<option value="">Координаты вручную</option>' + routes.map(route => {
    const pointValue = route.ArrivalPoint || route.arrivalPoint || route.point || [];
    const point = Array.isArray(pointValue) ? pointValue.join(',') : '';
    const alias = route.CommandAlias || route.commandAlias || route.alias || '';
    const price = route.Price ?? route.price ?? '';
    const random = (route.SelectionMode ?? route.selectionMode) === 'random';
    const positions = route.Positions ?? route.positions;
    return `<option value="${escapeAttr(alias)}" data-point="${escapeAttr(point)}" data-price="${escapeAttr(price)}" data-random="${random}" data-points-count="${Array.isArray(positions)?positions.length:1}">${escapeHtml(route.DisplayName || route.displayName || alias || 'маршрут')}${random?' · случайная точка':''}</option>`;
  }).join('');
  // Refresh resets the selector to manual coordinates, including after a random route.
  [els.fastX, els.fastY, els.fastZ, els.fastFare].forEach(input => {
    if (input) { input.disabled = false; input.title = ''; }
  });
  if (els.fastFare && !els.fastFare.value) {
    const fixedFare = fast.FixedFare ?? fast.fixedFare ?? fast.TravelCost ?? fast.travelCost ?? fast.Amount ?? fast.amount ?? '';
    els.fastFare.value = fixedFare;
  }
  updateFastTravelPricePreview();

  const rental = moduleConfig('vehicle-rental');
  const vehicles = Array.isArray(rental.Vehicles) ? rental.Vehicles : (Array.isArray(rental.vehicles) ? rental.vehicles : []);
  els.rentalVehicle.innerHTML = vehicles.map(vehicle => {
    const asset = vehicle.AssetName || vehicle.assetName || vehicle.vehicleId || '';
    const alias = vehicle.Alias || vehicle.alias || '';
    const defaultMinutes = vehicle.DefaultMinutes ?? vehicle.defaultMinutes ?? rental.DefaultRentalMinutes ?? rental.defaultRentalMinutes ?? 10;
    const minMinutes = vehicle.MinMinutes ?? vehicle.minMinutes ?? rental.MinRentalMinutes ?? rental.minRentalMinutes ?? 1;
    const maxMinutes = vehicle.MaxMinutes ?? vehicle.maxMinutes ?? rental.MaxRentalMinutes ?? rental.maxRentalMinutes ?? 60;
    const penalty = vehicle.MissingVehiclePenalty ?? vehicle.missingVehiclePenalty ?? rental.DefaultMissingVehiclePenalty ?? rental.defaultMissingVehiclePenalty ?? 0;
    return `<option value="${escapeAttr(asset)}" data-alias="${escapeAttr(alias)}" data-default-minutes="${escapeAttr(defaultMinutes)}" data-min-minutes="${escapeAttr(minMinutes)}" data-max-minutes="${escapeAttr(maxMinutes)}" data-penalty="${escapeAttr(penalty)}">${escapeHtml(vehicle.DisplayName || vehicle.displayName || asset || alias)}</option>`;
  }).join('');
  applyRentalVehicleDefaults();
  await refreshWelcomeTimers().catch(toast);
  await refreshHomes().catch(toast);
}

function applyRentalVehicleDefaults() {
  if (!els.rentalVehicle || !els.rentalMinutes) return;
  const opt = els.rentalVehicle.selectedOptions[0];
  if (!opt) return;
  const min = Number(opt.dataset.minMinutes || 1);
  const max = Number(opt.dataset.maxMinutes || 1440);
  const value = Number(opt.dataset.defaultMinutes || els.rentalMinutes.value || min);
  els.rentalMinutes.min = String(min || 1);
  els.rentalMinutes.max = String(max || 1440);
  if (!els.rentalMinutes.value || Number(els.rentalMinutes.value) < min || Number(els.rentalMinutes.value) > max) {
    els.rentalMinutes.value = String(Math.min(Math.max(value || min, min), max));
  }
}

function moduleIsEnabled(module) {
  return moduleConfiguredEnabled(module) === true;
}

function moduleCardCode(module) {
  const key = String(module && module.key || '').toLowerCase();
  const codes = {
    'welcome-pack': 'WP',
    'daily-pack': 'DP',
    'battlepass': 'BP',
    'player-stats': 'ST',
    'vip-system': 'VIP',
    'wargm-shop': 'WG',
    'gamestores-shop': 'GS',
    'vehicle-rental': 'VR',
    'money-transfer': 'MT',
    'item-upgrade': 'UP',
    'fast-travel': 'FT',
    'home-system': 'HM',
    'base-loot-collector': 'LC',
    'command-aliases': 'CMD',
    'character-packs': 'SK',
    'scheduled-events': 'SE',
    'zone-robot-schedule': 'RS',
    'panel-quests': 'Q',
    'bounty-hunt': 'BH',
    'server-kill-feed': 'KF',
    'sector-scan': 'SC',
    'private-messages': 'PM',
    'discord-log': 'DS'
  };
  return codes[key] || shortCode(module && (module.name || module.key), 'PL').slice(0, 3);
}

function moduleCardIcon(module) {
  const key = String(module && module.key || '').toLowerCase();
  const code = moduleCardCode(module);
  const icon = {
    'welcome-pack': '<path d="M6 11h12v9H6z"/><path d="M12 11v9"/><path d="M5 8h14v3H5z"/><path d="M9 8c-2.7-.5-3.2-3.4-.5-3.4 1.7 0 2.4 1.7 3.5 3.4 1.1-1.7 1.8-3.4 3.5-3.4 2.7 0 2.2 2.9-.5 3.4"/>',
    'daily-pack': '<path d="M7 3h10v3H7z"/><path d="M6 6h12v15H6z"/><path d="M9 10h6"/><path d="M9 14h6"/><path d="M9 18h3"/>',
    'battlepass': '<path d="M7 4h10l2 5-7 11L5 9z"/><path d="M5 9h14"/><path d="M9 4l3 16 3-16"/>',
    'player-stats': '<path d="M5 19V9"/><path d="M12 19V5"/><path d="M19 19v-7"/><path d="M3 19h18"/>',
    'vip-system': '<path d="M5 8l3 3 4-7 4 7 3-3v10H5z"/><path d="M5 18h14"/>',
    'wargm-shop': '<path d="M6 8h13l-1.4 8H8z"/><path d="M6 8 5 5H3"/><circle cx="9" cy="20" r="1.3"/><circle cx="16" cy="20" r="1.3"/>',
    'gamestores-shop': '<path d="M6 8h13l-1.4 8H8z"/><path d="M6 8 5 5H3"/><path d="M9 12h7"/><path d="M9 15h5"/><circle cx="9" cy="20" r="1.3"/><circle cx="16" cy="20" r="1.3"/>',
    'vehicle-rental': '<path d="M5 15l2-6h10l2 6"/><path d="M7 15h10"/><circle cx="8" cy="18" r="2"/><circle cx="16" cy="18" r="2"/>',
    'money-transfer': '<path d="M5 8h14v10H5z"/><path d="M8 12h8"/><path d="m13 9 3 3-3 3"/><path d="M8 16h3"/>',
    'item-upgrade': '<path d="M7 17 17 7"/><path d="m14 7 3-3 3 3-3 3"/><path d="M5 19l4-1 9-9"/><path d="M5 19l1-4"/>',
    'fast-travel': '<path d="M4 12h11"/><path d="M11 7l5 5-5 5"/><path d="M17 5h3v14h-3"/>',
    'home-system': '<path d="M4 11 12 4l8 7"/><path d="M6 10v10h12V10"/><path d="M10 20v-6h4v6"/>',
    'base-loot-collector': '<path d="M5 8h14v11H5z"/><path d="M8 8V5h8v3"/><path d="M8 12h8"/><path d="m10 15 2 2 4-5"/>',
    'command-aliases': '<path d="M4 6h16v12H4z"/><path d="M8 10h8"/><path d="M8 14h5"/><path d="m16 14 2 2 2-4"/>',
    'character-packs': '<path d="M12 4v5"/><path d="M8 8h8"/><circle cx="12" cy="12" r="3"/><path d="M6 21c1.2-3 3.2-4.5 6-4.5s4.8 1.5 6 4.5"/>',
    'scheduled-events': '<rect x="5" y="5" width="14" height="15" rx="2"/><path d="M8 3v4M16 3v4M5 10h14"/><path d="M9 14h3v3H9z"/>',
    'zone-robot-schedule': '<rect x="7" y="8" width="10" height="8" rx="2"/><path d="M9 8V5h6v3"/><path d="M9 18h6"/><circle cx="10" cy="12" r="1"/><circle cx="14" cy="12" r="1"/><path d="M5 12H3M21 12h-2"/>',
    'panel-quests': '<path d="M7 4h10v16H7z"/><path d="M9 8h6M9 12h6M9 16h3"/><path d="m15 16 2 2 3-4"/>',
    'bounty-hunt': '<circle cx="12" cy="12" r="7"/><circle cx="12" cy="12" r="3"/><path d="M12 2v4M12 18v4M2 12h4M18 12h4"/>',
    'server-kill-feed': '<path d="M7 19 18 8"/><path d="m14 8 4-4 2 2-4 4"/><path d="M6 6l12 12"/>',
    'sector-scan': '<path d="M4 4h16v16H4z"/><path d="M8 4v16M16 4v16M4 8h16M4 16h16"/><circle cx="12" cy="12" r="2"/>',
    'private-messages': '<path d="M5 6h14v10H8l-3 3z"/><path d="M8 10h8M8 13h5"/>',
    'discord-log': '<path d="M7 8c3-2 7-2 10 0l1 8c-3 2-9 2-12 0z"/><circle cx="10" cy="13" r="1"/><circle cx="14" cy="13" r="1"/>'
  }[key] || '<path d="M5 5h14v14H5z"/><path d="M8 9h8M8 13h8M8 17h5"/>';
  return `<div class="module-icon module-icon-${escapeAttr(key || 'generic')}" title="${escapeAttr(module && (module.name || module.key) || code)}">
    <svg viewBox="0 0 24 24" aria-hidden="true">${icon}</svg>
    <span>${escapeHtml(code)}</span>
  </div>`;
}

function moduleStatusLabel(module) {
  if (!moduleConfigIsVerified(module)) return module && module.synthetic ? 'Шаблон панели — конфиг не прочитан' : 'Настройки не прочитаны';
  const enabled = moduleConfiguredEnabled(module);
  return enabled === null ? 'Состояние не задано в конфиге' : enabled ? 'Включён в конфигурации' : 'Выключен в конфигурации';
}

function moduleConfigWarning(module) {
  if (!moduleConfigIsVerified(module)) return { label: 'Нет подтверждённых настроек',
    detail: !moduleUsesLegacyConfig(module && module.key) && module && module.configRead && module.configRead.error ||
      'Сохранение и отключение недоступны, пока конфиг не будет успешно перечитан с текущего сервера.' };
  if (!moduleUsesLegacyConfig(module.key) && !moduleConfigIsWritable(module)) return { label: 'Только чтение', detail: moduleConfigReadMessage('read_only') };
  const diagnostics = module && module.configDiagnostics;
  if (!diagnostics) return null;
  if (diagnostics.migrationRequired || diagnostics.runtimeConfigActive === false) {
    return {
      label: 'Нужна миграция',
      detail: 'Найден только legacy-конфиг. Запись из панели защищена до ручной миграции с отдельной резервной копией.'
    };
  }
  if (diagnostics.legacyAliasConflict) {
    return {
      label: 'Конфликт конфигов',
      detail: 'Найдены canonical и legacy конфиги. Runtime использует canonical-конфиг; панель ничего автоматически не удаляет и не переносит.'
    };
  }
  return null;
}

function renderModuleConfigWarning(module, compact = false) {
  if (state.readSelectedModule && module && !module.configRead) return '';
  const warning = moduleConfigWarning(module);
  if (!warning) return '';
  const className = compact ? 'status-badge warning' : 'module-config-warning';
  return `<span class="${className}" title="${escapeAttr(warning.detail)}">${escapeHtml(warning.label)}</span>`;
}



// Favorites only store module keys. They never change server configuration or
// re-render the editor, so filtering and starring preserve an unsaved draft.
const moduleFavoriteCache = new Map();
function moduleFavorites() {
  let scope = 'local';
  try { scope = new URL(state.apiBase || location.origin).origin; } catch (_) {}
  const key = 'scumned.module-favorites.v1:' + scope;
  if (!moduleFavoriteCache.has(key)) {
    let saved = [];
    try { saved = JSON.parse(localStorage.getItem(key) || '[]'); } catch (_) {}
    moduleFavoriteCache.set(key, new Set((Array.isArray(saved) ? saved : [])
      .filter(value => typeof value === 'string' && /^[a-z0-9_-]{1,80}$/i.test(value)).slice(0, 200)));
  }
  return { key, values: moduleFavoriteCache.get(key) };
}
function updateModuleFavoriteControl() {
  const button = document.getElementById('moduleFavoriteToggle');
  if (!button) return;
  const selected = state.modules.find(module => module.key === state.selectedModule);
  const marked = !!selected && moduleFavorites().values.has(selected.key);
  button.disabled = !selected;
  button.setAttribute('aria-pressed', String(marked));
  button.textContent = marked ? '★ В избранном' : '☆ В избранное';
}
function toggleModuleFavorite() {
  const selected = state.modules.find(module => module.key === state.selectedModule);
  if (!selected) return;
  const {key, values} = moduleFavorites();
  if (values.has(selected.key)) values.delete(selected.key);
  else if (values.size < 200) values.add(selected.key);
  try { localStorage.setItem(key, JSON.stringify([...values])); } catch (_) {}
  updateModuleFavoriteControl();
  updateModuleListFilter();
}
// Filtering never re-renders the editor, so an unsaved draft is preserved.
function updateModuleListFilter() {
  const search = document.getElementById('moduleSearch');
  const filter = document.getElementById('moduleStateFilter');
  const count = document.getElementById('moduleFilterCount');
  if (!search || !filter || !count) return;
  const query = search.value.trim().toLocaleLowerCase('ru');
  const cards = [...els.moduleList.querySelectorAll('.module-item-card')];
  const favoriteFilter = document.getElementById('moduleFavoritesOnly');
  const favoritesOnly = !!favoriteFilter && !favoriteFilter.hidden && favoriteFilter.checked;
  const favorites = moduleFavorites().values;
  const category = document.getElementById('moduleCategoryFilter')?.value || 'all';
  let visible = 0;
  cards.forEach(card => {
    const info = typeof operatorModuleInfo === 'function' ? operatorModuleInfo(card.dataset.module) : {category:'other',search:''};
    const matches = (!query || `${card.dataset.moduleSearch} ${info.search}`.toLocaleLowerCase('ru').includes(query)) &&
      (category === 'all' || info.category === category) &&
      (filter.value === 'all' || card.dataset.moduleStatus === filter.value) &&
      (!favoritesOnly || favorites.has(card.dataset.module));
    card.dataset.favorite = String(favorites.has(card.dataset.module));
    card.hidden = !matches;
    if (matches) visible += 1;
  });
  const templates = els.moduleList.querySelector('.module-template-list');
  if (templates) {
    templates.hidden = ![...templates.querySelectorAll('.module-item-card')].some(card => !card.hidden);
    if (query || filter.value !== 'all' || favoritesOnly || category !== 'all') templates.open = true;
  }
  const serverCards = cards.filter(card => !card.closest('.module-template-list'));
  const visibleServer = serverCards.filter(card => !card.hidden).length;
  count.textContent = visible ? `На сервере: ${visibleServer} из ${serverCards.length}${visible > visibleServer ? ` · шаблонов: ${visible - visibleServer}` : ''}` : 'Ничего не найдено. Измените поиск или фильтр.';
  const reset = document.getElementById('moduleFilterReset');
  if (reset) reset.hidden = !(query || filter.value !== 'all' || favoritesOnly || category !== 'all');
}

function moduleCanDisable(module) {
  const key = String(module && module.key || '').trim().toLowerCase();
  const diagnostics = module && module.configDiagnostics || {};
  return moduleConfiguredEnabled(module) === true && moduleConfigIsWritable(module) &&
    diagnostics.runtimeConfigActive !== false && diagnostics.migrationRequired !== true;
}

function assertModuleToggleDraftClean(module) {
  const baseline = state.moduleConfigBaselines[String(module.key).trim().toLowerCase()];
  let raw;
  try { raw = JSON.parse(els.moduleConfig.value); } catch (_) { throw new Error('Сначала исправьте или отмените несохранённый черновик настроек.'); }
  if (moduleConfigFingerprint(state.moduleDraft) !== baseline || moduleConfigFingerprint(raw) !== baseline ||
    state.simpleModuleEditDraft || document.querySelector('[data-simple-setting-portal="true"], [data-simple-item-portal="true"], [data-scheduler-job-portal="true"]')) {
    throw new Error('Сначала сохраните или отмените несохранённый черновик настроек. Отключение не должно его перезаписывать.');
  }
  validateModuleJsonEditors();
}

function moduleArrayActionFor(key) {
  const normalized = String(key || '').toLowerCase();
  const simpleProfile = simpleModuleProfile(normalized);
  if (simpleProfile) {
    const active = simpleModuleTab(simpleProfile);
    const slug = normalized.replace(/[^a-z0-9]+/g, '-');
    const saveId = simpleProfile.saveId || `${slug || 'module'}SaveBtn`;
    if (active === 'items') {
      return {
        arrayKey: simpleModuleArrayKey(state.moduleDraft || {}, simpleProfile),
        label: simpleProfile.addLabel || 'Добавить',
        addId: `${slug || 'module'}AddItemBtn`,
        saveId
      };
    }
    if (active === 'vip-items' && simpleModuleHasVipItems(simpleProfile)) {
      return {
        arrayKey: simpleModuleVipArrayKey(state.moduleDraft || {}, simpleProfile),
        label: simpleProfile.vipAddLabel || 'Добавить VIP товар',
        addId: `${slug || 'module'}AddVipItemBtn`,
        saveId
      };
    }
    return { saveId };
  }
  const actions = {
    'welcome-pack': { arrayKey: 'Items', label: 'Добавить предмет', addId: 'welcomePackAddItemBtn', saveId: 'welcomePackSaveBtn' },
    'daily-pack': { arrayKey: 'Items', label: 'Добавить предмет', addId: 'dailyPackAddItemBtn', saveId: 'dailyPackSaveBtn' },
    'vip-system': { arrayKey: 'Members', label: 'Добавить VIP', addId: 'vipAddMemberBtn', saveId: 'vipSaveBtn' },
    'vehicle-rental': { arrayKey: 'Vehicles', label: 'Добавить транспорт', addId: 'vehicleRentalAddVehicleBtn', saveId: 'vehicleRentalSaveBtn' },
    'fast-travel': { arrayKey: 'Outposts', label: 'Добавить маршрут', addId: 'fastTravelAddOutpostBtn', saveId: 'fastTravelSaveBtn' },
    'wargm-shop': { saveId: 'wargmSaveBtn' },
    'gamestores-shop': { saveId: 'gamestoresSaveBtn' },
    'character-packs': { arrayKey: 'SkillPresets', label: 'Добавить набор навыков', addId: 'characterToolsAddSkillPresetBtn', saveId: 'characterToolsSaveBtn' },
    'scheduled-events': { arrayKey: 'Jobs', label: 'Добавить задание', addId: 'scheduledEventsAddJobBtn', saveId: 'scheduledEventsSaveBtn' },
    'home-system': { saveId: 'homeSystemSaveBtn' },
    'bounty-hunt': { saveId: 'bountyHuntSaveBtn' },
    'server-kill-feed': { saveId: 'serverKillFeedSaveBtn' },
    'sector-scan': { saveId: 'sectorScanSaveBtn' },
    'private-messages': { saveId: 'privateMessagesSaveBtn' },
    'discord-log': { saveId: 'discordSaveBtn' }
  };
  return actions[normalized] || { saveId: 'moduleQuickSaveBtn' };
}

function renderModuleActions(module) {
  if (!els.moduleActions) return;
  const action = moduleArrayActionFor(module && module.key);
  const stateKey = module ? module.key : '';
  const configKey = String(stateKey || '').trim().toLowerCase();
  const configVerified = moduleConfigIsWritable(module);
  const saveDisabled = configVerified
    ? ''
    : ` disabled title="${escapeAttr(moduleConfigIsVerified(module) ? 'Только просмотр: сервер не разрешил изменение этой конфигурации.' : 'Сначала загрузите настройки модуля с сервера.')}"`;
  const shopKey = String(stateKey || '').toLowerCase() === 'gamestores-shop'
    ? 'gamestores'
    : (String(stateKey || '').toLowerCase() === 'wargm-shop' ? 'wargm' : '');
  els.moduleActions.innerHTML = `
    <button class="btn primary" id="${escapeAttr(action.saveId || 'moduleQuickSaveBtn')}" type="button" data-module-save${saveDisabled}>Сохранить изменения</button>
    ${configKey === 'welcome-pack' ? `<button class="btn" type="button" data-welcome-reset-all${saveDisabled}>Сбросить стартпак всем игрокам</button><span data-welcome-reset-feedback role="status" aria-live="polite"></span>` : ''}
    ${action.arrayKey && configVerified && !simpleModuleProfile(stateKey) ? `<button class="btn" id="${escapeAttr(action.addId || 'moduleQuickAddBtn')}" type="button" data-module-add-array="${escapeAttr(action.arrayKey)}">${escapeHtml(action.label)}</button>` : ''}
    ${shopKey && configVerified ? `<button class="btn" type="button" data-shop-queue="${escapeAttr(shopKey)}">Очередь</button>
      <button class="btn" type="button" data-shop-action="${escapeAttr(shopKey)}:sync">Синхронизировать</button>
      <button class="btn" type="button" data-shop-action="${escapeAttr(shopKey)}:deliver-pending">Выдать очередь</button>
      <button class="btn" type="button" data-shop-action="${escapeAttr(shopKey)}:confirm-delivered">Подтвердить выданное</button>` : ''}
    <span id="moduleEditState" class="module-edit-state" role="status" aria-live="polite">${configVerified ? 'Измените параметры ниже и нажмите «Сохранить изменения».' : moduleConfigIsVerified(module) ? 'Только просмотр. Сервер не разрешил изменение настроек.' : 'Настройки не загружены. Нажмите «Обновить с сервера».'}</span>`;
}

function moduleUsesCatalog(moduleKey, draft) {
  return false;
}

function welcomeResetPayload(value) {
  for (let i = 0; i < 4; i++) {
    if (!value || typeof value !== 'object' || value.ok === false) break;
    if (value.module === 'welcome-pack-reset' && value.version === 1) return value;
    value = value.data;
  }
  throw new Error('Сервер не подтвердил операцию сброса. История не считается сброшенной.');
}

async function resetWelcomeForAllPlayers(button) {
  if (state.welcomeResetBusy || state.selectedModule !== 'welcome-pack') return;
  const context = moduleReadContext();
  const feedback = els.moduleActions.querySelector('[data-welcome-reset-feedback]');
  const current = () => moduleReadContextMatches(context) && state.selectedModule === 'welcome-pack';
  const present = message => { if (current() && feedback?.isConnected) feedback.textContent = message; };
  const requestId = newIdempotencyKey('welcome-reset');
  const invoke = (command, args) => api('/api/plugin-command', { method: 'POST', body: JSON.stringify({command, args}) });
  state.welcomeResetBusy = true; button.disabled = true;
  let sent = false, preview;
  try {
    present('Проверяю историю всех игроков, включая офлайн…');
    preview = welcomeResetPayload(await invoke('welcome_pack_reset_preview', {requestId}));
    if (!current()) return;
    if (preview.status !== 'preview' || preview.requestId !== requestId || typeof preview.serverId !== 'string' || !preview.serverId || !Number.isInteger(preview.players) || preview.players < 0 || preview.includesOffline !== true) throw new Error('Сервер вернул неполные данные для подтверждения.');
    if (!state.servers[0]) throw new Error('Название текущего сервера ещё не загружено. Обнови панель перед сбросом.');
    const server = serverDisplayName(state.servers[0]);
    if (!confirmDanger(`Сбросить стартовый набор ВСЕМ игрокам сервера «${server}»?\n\nПолучателей в истории: ${preview.players}, включая офлайн. Они смогут снова использовать /starter. Предметы сейчас не выдаются. Ежедневные наборы и другие награды не сбрасываются.`)) { present('Сброс отменён.'); return; }
    if (!current()) return;
    present('Сбрасываю доступ к стартпаку на выбранном сервере…'); sent = true;
    await invoke('welcome_pack_reset_all', {requestId, serverId:preview.serverId, confirm:'RESET_WELCOME_PACK_ALL'});
    if (!current()) return;
    const receipt = welcomeResetPayload(await api('/api/module-state?key=welcome-pack-reset'));
    if (receipt.status !== 'applied' || receipt.requestId !== requestId || receipt.serverId !== preview.serverId) throw new Error('Квитанция сброса не совпала.');
    state.welcomeOptimisticTimers = [];
    present(`Готово: стартпак снова доступен всем игрокам этого сервера, включая офлайн. Сброшено записей: ${receipt.rows}.`);
    await refreshWelcomeTimers().catch(() => {});
  } catch (error) {
    if (!current()) return;
    // A timeout can follow a completed mutation. Only read its exact receipt; never replay.
    if (sent) {
      try {
        const receipt = welcomeResetPayload(await api('/api/module-state?key=welcome-pack-reset'));
        if (!current()) return;
        if (receipt.status === 'applied' && receipt.requestId === requestId && receipt.serverId === preview.serverId) {
          state.welcomeOptimisticTimers = [];
          present(`Сброс подтверждён: все игроки этого сервера могут снова получить стартпак. Сброшено записей: ${receipt.rows}.`);
          await refreshWelcomeTimers().catch(() => {}); return;
        }
      } catch (_) {}
      present('Результат сброса не подтверждён. Автоматический повтор не выполнялся. Обнови состояние и проверь квитанцию операции.');
    } else present(error instanceof Error ? error.message : String(error));
  } finally {
    state.welcomeResetBusy = false;
    if (current() && button.isConnected) button.disabled = false;
  }
}

function updateModuleCatalogVisibility() {
  if (!els.moduleCatalog) return;
  const visible = moduleUsesCatalog(state.selectedModule, state.moduleDraft);
  els.moduleCatalog.hidden = !visible;
  if (visible) renderModuleCatalog();
}

function renderItemBatch() {
  if (!els.itemBatchList) return;
  els.itemBatchList.innerHTML = state.itemBatch.length
    ? state.itemBatch.map((item, index) => `<span>${escapeHtml(item.itemId)} x${escapeHtml(item.quantity)} <button type="button" class="mini-action danger" data-batch-remove="${index}" title="Удалить">Удалить</button></span>`).join('')
    : '<span>Список пуст</span>';
}

const arrayEditors = {
  Jobs: [
    ['Enabled', 'Включено', 'checkbox'],
    ['Name', 'Название', 'text'],
    ['Mode', 'Режим', 'select:Message|Airdrop|WorldEvent|SpawnItems|Command'],
    ['Message', 'Текст сообщения', 'text'],
    ['ScheduleTimes', 'Время запуска (HH:mm)', 'text'],
    ['IntervalMinutes', 'Интервал, мин', 'number'],
    ['RunOnStartup', 'Запуск при старте', 'checkbox'],
    ['PointGroup', 'Группа точек', 'text'],
    ['ItemSet', 'Набор предметов', 'text'],
    ['WorldEventClass', 'Класс world event', 'select:BP_CargoDropEvent|BP_EncounterCargoDropEvent|BP_DeathmatchGameEvent|BP_TeamDeathmatchGameEvent|BP_CTFGameEvent|BP_DropZoneGameEvent'],
    ['CommandTemplate', 'Шаблон команды', 'textarea'],
    ['Announcement', 'Объявление', 'text'],
    ['MaxItemsPerRun', 'Макс. предметов', 'number']
  ],
  Points: [
    ['Name', 'Название точки', 'text'],
    ['Group', 'Группа', 'text'],
    ['X', 'X', 'number'],
    ['Y', 'Y', 'number'],
    ['Z', 'Z', 'number'],
    ['Radius', 'Радиус', 'number']
  ],
  ItemSets: [
    ['Name', 'Название набора', 'text'],
    ['Weight', 'Вес выбора', 'number'],
    ['ItemsText', 'Предметы: ItemId|Кол-во;...', 'textarea']
  ],
  BaseLootRules: [
    ['Enabled', 'Включено', 'checkbox'],
    ['Name', 'Название правила', 'text'],
    ['MatchMode', 'Способ отбора', 'select:legacy-contains|exact-item-id'],
    ['ItemIdsText', 'Точные ID предметов', 'textarea'],
    ['MatchContains', 'Фрагменты ID — только старый режим', 'textarea'],
    ['ChestName', 'Название сундука', 'text']
  ],
  ZoneRobotRules: [
    ['Enabled', 'Включено', 'checkbox'],
    ['Name', 'Название правила', 'text'],
    ['Zone', 'Зона/сектор', 'text'],
    ['ScheduleTimesOn', 'Включить в HH:mm', 'text'],
    ['ScheduleTimesOff', 'Выключить в HH:mm', 'text'],
    ['CommandTemplateOn', 'Команда включения', 'textarea'],
    ['CommandTemplateOff', 'Команда выключения', 'textarea'],
    ['AnnouncementOn', 'Объявление включения', 'text'],
    ['AnnouncementOff', 'Объявление выключения', 'text']
  ],
  QuestRules: [
    ['Enabled', 'Включено', 'checkbox'],
    ['Alias', 'Команда квеста', 'text'],
    ['Title', 'Название', 'text'],
    ['Mode', 'Режим', 'select:Claim|Manual|TurnInHands'],
    ['Description', 'Описание', 'textarea'],
    ['TargetItemId', 'Целевой предмет', 'text', 'itemCatalog'],
    ['TargetCount', 'Кол-во цели', 'number'],
    ['RewardMoney', 'Награда деньги', 'number'],
    ['RewardGold', 'Награда золото', 'number'],
    ['RewardFame', 'Награда слава', 'number'],
    ['RewardItemsText', 'Предметы награды', 'textarea'],
    ['SuccessMessage', 'Сообщение игроку', 'text'],
    ['Announcement', 'Объявление', 'text']
  ],
  Items: [
    ['ItemId', 'ID предмета', 'text', 'itemCatalog'],
    ['Quantity', 'Количество', 'number'],
    ['StackCount', 'Единиц в стопке', 'number']
  ],
  BattlepassRewards: [
    ['Enabled', 'Включено', 'checkbox'],
    ['Day', 'День', 'number'],
    ['MoneyAmount', 'Деньги', 'number'],
    ['GoldAmount', 'Золото', 'number'],
    ['FameAmount', 'Слава', 'number'],
    ['ItemsText', 'Предметы', 'textarea'],
    ['VehiclesText', 'Транспорт', 'textarea'],
    ['Message', 'Сообщение игроку', 'text']
  ],
  Members: [
    ['Enabled', 'Включено', 'checkbox'],
    ['SteamId', 'SteamID', 'text'],
    ['Name', 'Ник / заметка', 'text'],
    ['Tier', 'Уровень VIP', 'text'],
    ['ExpiresAtUtc', 'Действует до UTC', 'text'],
    ['Permissions', 'Доп. права игрока', 'line-list'],
    ['Note', 'Заметка', 'text']
  ],
  Vehicles: [
    ['Alias', 'Команда', 'text'],
    ['DisplayName', 'Название', 'text'],
    ['AssetName', 'ID транспорта', 'text', 'vehicleCatalog'],
    ['PricePer10Minutes', 'Цена / 10 мин', 'number'],
    ['InitialCharge', 'Стартовая цена', 'number'],
    ['DefaultMinutes', 'Время, мин', 'number'],
    ['MaxMinutes', 'Макс. минут', 'number'],
    ['MissingVehiclePenalty', 'Штраф за продажу/потерю', 'number']
  ],
  WelcomeVehicles: [
    ['Enabled', 'Включено', 'checkbox'],
    ['Alias', 'Внутренний ID', 'text'],
    ['DisplayName', 'Название', 'text'],
    ['AssetName', 'ID транспорта', 'text', 'vehicleCatalog'],
    ['Minutes', 'Время аренды, мин', 'number'],
    ['MissingVehiclePenalty', 'Штраф за продажу/потерю', 'number'],
    ['SuccessMessage', 'Сообщение игроку', 'text']
  ],
  Outposts: [
    ['DisplayName', 'Название', 'text'],
    ['CommandAlias', 'Команда', 'text'],
    ['ArrivalPoint.0', 'Точка X', 'number'],
    ['ArrivalPoint.1', 'Точка Y', 'number'],
    ['ArrivalPoint.2', 'Точка Z', 'number'],
    ['Price', 'Цена маршрута', 'number']
  ],
  Rules: [
    ['Enabled', 'Включено', 'checkbox'],
    ['MatchOfferId', 'ID предложения', 'text'],
    ['MatchBucketId', 'ID строки корзины', 'text'],
    ['MatchProductId', 'ID товара / SKU', 'text'],
    ['MatchItemId', 'ID объекта магазина', 'text'],
    ['MatchTitleContains', 'Название содержит', 'text'],
    ['MatchCommandContains', 'Команда содержит', 'text'],
    ['DeliveryMode', 'Режим', 'select:SpawnItem|Vehicle|CargoDropPlayer|Vip|Money|Gold|Fame|SetFame|Attributes|Skill|AllSkills'],
    ['DeliveryLabel', 'Метка', 'text'],
    ['ItemId', 'ID предмета', 'text', 'itemCatalog'],
    ['Quantity', 'Кол-во', 'number'],
    ['VehicleAsset', 'ID транспорта', 'text', 'vehicleCatalog'],
    ['DurationDays', 'Дней VIP', 'number'],
    ['Tier', 'Уровень VIP', 'text'],
    ['Amount', 'Сумма', 'number'],
    ['SkillName', 'Навык', 'text', 'skillCatalog'],
    ['SkillLevel', 'Уровень', 'number'],
    ['SkillExperience', 'Опыт навыка', 'number'],
    ['Strength', 'Сила', 'number'],
    ['Constitution', 'Телосложение', 'number'],
    ['Dexterity', 'Ловкость', 'number'],
    ['Intelligence', 'Интеллект', 'number'],
    ['CommandTemplate', 'Шаблон команды', 'textarea'],
    ['SuccessMessage', 'Сообщение', 'text']
  ],
  UpgradeRules: [
    ['Enabled', 'Включено', 'checkbox'],
    ['Alias', 'Команда апгрейда', 'text'],
    ['DisplayName', 'Название', 'text'],
    ['SourceItemId', 'Предмет в руках', 'text', 'itemCatalog'],
    ['ResultItemId', 'Что выдать', 'text', 'itemCatalog'],
    ['Weight', 'Вес нового предмета, кг', 'number'],
    ['Health', 'HP / состояние, %', 'number'],
    ['Uses', 'Uses / заряды', 'number'],
    ['Dirtiness', 'Загрязнение, %', 'number'],
    ['AmmoCount', 'Патроны / заряд', 'number'],
    ['CashValue', 'Сумма наличных', 'number'],
    ['KeyCardSector', 'Сектор ключ-карты', 'text'],
    ['CostMoney', 'Цена деньги', 'number'],
    ['CostGold', 'Цена золото', 'number'],
    ['CostFame', 'Цена слава', 'number'],
    ['RequiredCostItemId', 'Предмет-стоимость', 'text', 'itemCatalog'],
    ['RequiredCostItemQuantity', 'Кол-во предмета-стоимости', 'number'],
    ['SuccessMessage', 'Сообщение', 'text']
  ],
  SkillPresets: [
    ['Name', 'Название', 'text'],
    ['Skill', 'Навык', 'text'],
    ['Level', 'Уровень', 'number'],
    ['Experience', 'Опыт', 'number']
  ],
  Packs: [
    ['Name', 'Название', 'text'],
    ['Enabled', 'Включено', 'checkbox'],
    ['Description', 'Описание', 'text'],
    ['CooldownHours', 'Пауза между получениями, ч', 'number'],
    ['Attributes.Strength', 'Сила', 'number'],
    ['Attributes.Constitution', 'Телосложение', 'number'],
    ['Attributes.Dexterity', 'Ловкость', 'number'],
    ['Attributes.Intelligence', 'Интеллект', 'number'],
    ['Actions.0.Value', 'Команда 1', 'text'],
    ['SuccessMessage', 'Сообщение', 'text']
  ]
};
arrayEditors.items = arrayEditors.Items;
arrayEditors.members = arrayEditors.Members;
arrayEditors.vehicles = arrayEditors.Vehicles;
arrayEditors.rules = arrayEditors.Rules;
arrayEditors.upgradeRules = arrayEditors.UpgradeRules;
arrayEditors.baseLootRules = arrayEditors.BaseLootRules;
arrayEditors.zoneRobotRules = arrayEditors.ZoneRobotRules;
arrayEditors.quests = arrayEditors.QuestRules;
arrayEditors.jobs = arrayEditors.Jobs;
arrayEditors.points = arrayEditors.Points;
arrayEditors.itemSets = arrayEditors.ItemSets;
arrayEditors.itemsets = arrayEditors.ItemSets;
arrayEditors.outposts = arrayEditors.Outposts;
arrayEditors.skillPresets = arrayEditors.SkillPresets;
arrayEditors.warningMinutes = null;

function setModuleDraftText() {
  els.moduleConfig.value = JSON.stringify(state.moduleDraft || {}, null, 2);
}

function clonePlain(value) {
  return JSON.parse(JSON.stringify(value == null ? {} : value));
}

function resetSimpleModuleItemEditor() {
  state.simpleModuleEditIndex = null;
  state.simpleModuleEditArrayKey = null;
  state.simpleModuleEditDraft = null;
  state.simpleModuleEditIsNew = false;
}

function simpleModuleArrayMatch(profile, key, config = state.moduleDraft) {
  if (!profile || !key) return null;
  const low = String(key).toLowerCase();
  if (low === simpleModuleArrayKey(config || {}, profile).toLowerCase()) return { tab: 'items' };
  if (simpleModuleHasVipItems(profile) && low === simpleModuleVipArrayKey(config || {}, profile).toLowerCase()) return { tab: 'vip-items' };
  const extra = simpleModuleExtraArrays(profile).find(entry => low === simpleModuleExtraArrayKey(config || {}, entry).toLowerCase());
  return extra ? { tab: extra.tab } : null;
}

function beginSimpleModuleCreate(arrayKey) {
  const profile = simpleModuleProfile();
  const match = simpleModuleArrayMatch(profile, arrayKey);
  if (!profile || !match) return false;
  if (!state.moduleDraft || typeof state.moduleDraft !== 'object') state.moduleDraft = {};
  state.simpleModuleTabs[profile.key] = match.tab;
  state.simpleModuleEditArrayKey = arrayKey;
  state.simpleModuleEditIndex = -1;
  state.simpleModuleEditDraft = clonePlain(defaultArrayItem(arrayKey, state.selectedModule));
  state.simpleModuleEditIsNew = true;
  state.simpleSettingEditPath = null;
  renderModuleFields(state.moduleDraft);
  return true;
}

function beginSimpleModuleEdit(arrayKey, index) {
  const profile = simpleModuleProfile();
  const match = simpleModuleArrayMatch(profile, arrayKey);
  if (!profile || !match || !state.moduleDraft || !Array.isArray(state.moduleDraft[arrayKey]) || !state.moduleDraft[arrayKey][index]) return false;
  state.simpleModuleTabs[profile.key] = match.tab;
  state.simpleModuleEditArrayKey = arrayKey;
  state.simpleModuleEditIndex = index;
  state.simpleModuleEditDraft = clonePlain(state.moduleDraft[arrayKey][index]);
  state.simpleModuleEditIsNew = false;
  state.simpleSettingEditPath = null;
  renderModuleFields(state.moduleDraft);
  return true;
}

function starterStackText(key) {
  const labels = {
    ru: ['Количество стопок', 'Единиц в стопке', 'Пусто или 0 — обычный размер из игры. Например: 1 стопка × 100 монет. Применяется к предметам, которые поддерживают стаки.', 'Укажите целое число: стопок от 1 до 100, единиц в стопке от 0 до 2147483647.', 'обычный размер'],
    en: ['Number of stacks', 'Units per stack', 'Empty or 0 uses the game default. Example: 1 stack × 100 coins. Applies to items that support stacking.', 'Enter an integer: 1–100 stacks, 0–2147483647 units per stack.', 'default size'],
    de: ['Anzahl Stapel', 'Einheiten je Stapel', 'Leer oder 0: Standardgröße im Spiel. Beispiel: 1 Stapel × 100 Münzen. Für stapelbare Gegenstände.', 'Ganze Zahl eingeben: 1–100 Stapel, 0–2147483647 Einheiten je Stapel.', 'Standardgröße'],
    fr: ['Nombre de piles', 'Unités par pile', 'Vide ou 0 : taille par défaut du jeu. Exemple : 1 pile × 100 pièces. Pour les objets empilables.', 'Saisissez un entier : 1–100 piles, 0–2147483647 unités par pile.', 'taille par défaut'],
    es: ['Número de pilas', 'Unidades por pila', 'Vacío o 0: tamaño predeterminado del juego. Ejemplo: 1 pila × 100 monedas. Para objetos apilables.', 'Introduce un entero: 1–100 pilas, 0–2147483647 unidades por pila.', 'tamaño predeterminado'],
    pt: ['Número de pilhas', 'Unidades por pilha', 'Vazio ou 0: tamanho padrão do jogo. Exemplo: 1 pilha × 100 moedas. Para itens empilháveis.', 'Insira um inteiro: 1–100 pilhas, 0–2147483647 unidades por pilha.', 'tamanho padrão']
  };
  return (labels[String(state.language || 'ru').slice(0, 2)] || labels.ru)[key];
}

function isStarterStackArray(key) {
  return ['welcome-pack', 'daily-pack', 'dlc', 'character-packs'].includes(state.selectedModule) && ['items', 'vipitems', 'vip_items'].includes(String(key).toLowerCase());
}

function starterStackValue(row, field, fallback) {
  const key = Object.keys(row || {}).find(key => key.toLowerCase() === field.toLowerCase());
  return key === undefined ? fallback : row[key];
}

function validateStarterStackRow(row) {
  for (const [field, fallback, min, max] of [['Quantity', 1, 1, 100], ['StackCount', 0, 0, 2147483647]]) {
    const raw = starterStackValue(row, field, fallback);
    const value = Number(raw);
    if (!['number', 'string'].includes(typeof raw) || !Number.isInteger(value) || value < min || value > max) throw new Error(starterStackText(3));
  }
}

function validateStarterStacks(config) {
  for (const [key, rows] of Object.entries(config || {})) {
    if (['items', 'vipitems', 'vip_items'].includes(key.toLowerCase()) && Array.isArray(rows)) rows.forEach(validateStarterStackRow);
  }
}

function starterStackSummary(row) {
  const quantity = starterStackValue(row, 'Quantity', 1);
  const stack = starterStackValue(row, 'StackCount', 0);
  return `${starterStackText(0)}: ${quantity} · ${starterStackText(1)}: ${Number(stack) > 0 ? stack : starterStackText(4)}`;
}

function renderStarterStackInput(arrayKey, index, field, row) {
  const actual = Object.keys(row || {}).find(key => key.toLowerCase() === field.toLowerCase()) || field;
  const isStack = field === 'StackCount';
  const value = starterStackValue(row, field, isStack ? '' : 1);
  const label = starterStackText(isStack ? 1 : 0);
  return `<label><span>${escapeHtml(label)}</span>${isStack ? `<small class="module-settings-help module-item-help">${escapeHtml(starterStackText(2))}</small>` : ''}<input data-array-key="${escapeAttr(arrayKey)}" data-array-index="${index}" data-array-field="${escapeAttr(actual)}" data-array-kind="number" data-array-edit-guard="true" aria-label="${escapeAttr(label)}" type="number" min="${isStack ? 0 : 1}" max="${isStack ? 2147483647 : 100}" step="1" placeholder="${isStack ? '0' : '1'}" value="${escapeAttr(value)}" /></label>`;
}

function commitSimpleModuleItemDraft(options = {}) {
  const key = state.simpleModuleEditArrayKey;
  const draft = state.simpleModuleEditDraft;
  if (!key || !draft || !state.moduleDraft) return false;
  if (isStarterStackArray(key)) validateStarterStackRow(draft);
  if (state.selectedModule === 'fast-travel') {
    validateFastTravelRoute(draft);
    validateModuleCoordinates([draft],[state.moduleDraft[key]?.[state.simpleModuleEditIndex]],true);
  }
  if (state.selectedModule === 'base-loot-collector' && String(key).toLowerCase() === 'rules') validateLootExactRule(draft);
  if (!Array.isArray(state.moduleDraft[key])) state.moduleDraft[key] = [];
  const row = clonePlain(draft);
  if (state.simpleModuleEditIsNew) {
    state.moduleDraft[key].push(row);
    state.simpleModuleEditIndex = state.moduleDraft[key].length - 1;
    state.simpleModuleEditIsNew = false;
  } else if (Number.isInteger(state.simpleModuleEditIndex) && state.moduleDraft[key][state.simpleModuleEditIndex]) {
    state.moduleDraft[key][state.simpleModuleEditIndex] = row;
  } else {
    return false;
  }
  setModuleDraftText();
  if (options.message && els.quickResult) els.quickResult.textContent = 'Изменение добавлено в черновик. Нажмите «Сохранить изменения», чтобы записать конфиг.';
  if (options.reset) resetSimpleModuleItemEditor();
  if (options.render) renderModuleFields(state.moduleDraft);
  return true;
}

async function saveSimpleModuleItemEditor(options = {}) {
  if (options.persist && !moduleUsesLegacyConfig(state.selectedModule)) {
    if (!state.simpleModuleEditArrayKey || !state.simpleModuleEditDraft) throw new Error('Нет открытого изменения. Откройте элемент заново.');
    // The shared save flushes the item draft without closing its portal. Keep
    // the editor/error surface intact until the server confirms persistence.
    const result = await saveSelectedModule();
    resetSimpleModuleItemEditor();
    renderModuleFields(state.moduleDraft);
    return result;
  }
  const committed = commitSimpleModuleItemDraft({ message: !options.persist, reset: true, render: true });
  if (committed && options.persist) {
    return saveSelectedModule();
  }
  return { ok: committed, message: committed ? 'Изменение добавлено в черновик.' : 'Нет открытого изменения.' };
}



function getNestedValue(obj, path) {
  const parts = String(path).split('.');
  let cur = obj;
  for (const part of parts) {
    if (cur == null) return '';
    const actual = Object.prototype.hasOwnProperty.call(cur, part)
      ? part
      : Object.keys(cur).find(key => key.toLowerCase() === part.toLowerCase());
    cur = actual === undefined ? undefined : cur[actual];
  }
  return cur ?? '';
}

function setNestedValue(obj, path, value) {
  const parts = String(path).split('.');
  let cur = obj;
  for (let i = 0; i < parts.length - 1; i += 1) {
    const part = Object.keys(cur).find(key => key.toLowerCase() === parts[i].toLowerCase()) || parts[i];
    const next = parts[i + 1];
    if (cur[part] == null) cur[part] = /^\d+$/.test(next) ? [] : {};
    cur = cur[part];
  }
  const last = Object.keys(cur).find(key => key.toLowerCase() === parts[parts.length - 1].toLowerCase()) || parts[parts.length - 1];
  cur[last] = value;
}



function moduleItemFieldHint(field, moduleKey) {
  if (moduleKey === 'fast-travel') {
    const hints = { CommandAlias: 'Одно короткое имя для /travel имя. Все точки этого маршрута используют одну команду.', Price: 'Стоимость маршрута. 0 оставляет расчёт общим настройкам: фиксированная цена, затем тариф по расстоянию.', 'ArrivalPoint.0': 'Игровая координата X, сантиметры. 100 см = 1 м.', 'ArrivalPoint.1': 'Игровая координата Y, сантиметры. Используйте координаты SCUM, не широту/долготу.', 'ArrivalPoint.2': 'Высота Z, сантиметры. Проверяйте безопасное место прибытия, особенно землю и воду.' };
    if (hints[field]) return hints[field];
  }
  if (moduleKey === 'base-loot-collector') {
    const lootHints = {
      MatchMode: 'Точные ID исключают случайные совпадения частей слов. Если поле не задано, сохраняется старый поиск по фрагментам. Порядок правил не меняется: срабатывает первое совпавшее.',
      ItemIdsText: 'Только для точного режима: полные короткие ID из каталога, по строкам или через ; (до 256). Например Weapon_AK47_Magazine. Конечные _C и _ES и регистр не влияют на сравнение. Пути, маски и количества не принимаются.',
      MatchContains: 'Только для старого режима: фрагменты через ;. Например cal совпадает и с Medical, а can — с Gasoline_Canister. При точном режиме это поле не используется, но сохраняется без изменений.',
      ChestName: 'Название целевого сундука. Проверка имени сундука и настройка возврата в сундук по умолчанию работают отдельно от отбора предметов.'
    };
    if (lootHints[field]) return lootHints[field];
  }
  const common = {
    Alias: 'Игрок вводит эту команду в чате с / в начале. Здесь укажите слово без /.',
    CommandAlias: 'Короткое имя маршрута для команды в чате.',
    ItemId: 'Выберите предмет из каталога или укажите точный игровой ID.',
    Quantity: 'Количество экземпляров этого предмета в одной выдаче.',
    Day: 'Номер дня награды. Обычные и VIP-награды настраиваются отдельно.',
    SteamId: '17 цифр SteamID64. Ник не заменяет идентификатор игрока.',
    ExpiresAtUtc: 'Дата и время окончания в UTC, например 2026-10-06T12:00:00Z. Не местное время.',
    Tier: 'Название VIP-уровня, используемое вашей конфигурацией.',
    Permissions: 'Дополнительные привилегии: по одной строке. Существующие значения сохраняются.',
    SourceItemId: 'Предмет, который игрок должен держать в руках для этого улучшения.',
    ResultItemId: 'Предмет, который будет выдан после успешного улучшения.',
    RequiredCostItemId: 'Дополнительная оплата предметом. Оставьте пустым, если она не нужна.',
    RequiredCostItemQuantity: 'Количество предметов для дополнительной оплаты.',
    RewardMoney: 'Сумма обычной валюты за выполнение квеста.',
    RewardGold: 'Количество золота за выполнение квеста.',
    RewardFame: 'Количество очков славы за выполнение квеста.',
    InitialCharge: 'Разовое списание при начале аренды.',
    PricePer10Minutes: 'Стоимость каждого интервала аренды в 10 минут.',
    MissingVehiclePenalty: 'Штраф при подтверждённой потере или продаже по правилам аренды. Временно не найденный или не загруженный транспорт сам по себе не доказывает потерю.',
    SuccessMessage: 'Личное сообщение после успешного действия. Сохраняйте поддерживаемые шаблоны в фигурных скобках.',
    Announcement: 'Общее объявление игрокам. Пустое значение отключает это объявление.',
    MatchContains: 'Фрагменты игровых ID для отбора предметов. Несколько значений разделяйте точкой с запятой.',
    ChestName: 'Название сундука, в который собираются подходящие предметы.'
  };
  if (moduleKey === 'panel-quests' && field === 'Mode') return 'Сейчас сервер поддерживает Claim: получение награды по команде. Другие режимы нельзя считать рабочими.';
  if (moduleKey === 'panel-quests' && field === 'Alias') return 'Идентификатор квеста. По умолчанию игрок получает награду командой /quest claim идентификатор.';
  if (moduleKey === 'item-upgrade' && field === 'Health') return 'Значение больше 0 задаёт состояние нового предмета. При 0 используется здоровье исходного предмета, если включено его сохранение; иначе параметр состояния не передаётся.';
  return common[field] || '';
}

function lootExactItemId(value) {
  if (typeof value !== 'string') return '';
  const id = value.trim().toLowerCase();
  if (!id || id.length > 128 || !/^[a-z0-9_]+$/.test(id)) return '';
  return id.replace(/_c$/, '').replace(/_es$/, '');
}

function lootRuleMatchDetails(row) {
  const fields = Object.keys(row || {});
  const modeKeys = fields.filter(key => key.toLowerCase() === 'matchmode');
  const idsKeys = fields.filter(key => key.toLowerCase() === 'itemidstext');
  const value = modeKeys.length ? row[modeKeys[0]] : 'legacy-contains';
  const mode = typeof value === 'string' ? value.trim().toLowerCase() : '';
  const error = message => ({ mode, ids: [], error: message });
  if (modeKeys.length > 1 || !['legacy-contains', 'exact-item-id'].includes(mode)) return error('Неизвестный или неоднозначный способ отбора. Выберите режим явно.');
  if (mode === 'legacy-contains') return { mode, ids: [], error: '' };
  const text = idsKeys.length === 1 ? row[idsKeys[0]] : null;
  if (typeof text !== 'string' || text.length > 32768) return error('Укажите строковый список точных ID предметов (до 32 768 символов).');
  const tokens = [...new Set(text.split(/[,;\r\n]+/).map(token => token.trim().toLowerCase()).filter(Boolean))];
  if (!tokens.length || tokens.length > 256) return error('Для включения точного правила укажите от 1 до 256 ID предметов.');
  const ids = tokens.map(lootExactItemId);
  if (ids.some(id => !id)) return error('Неверный ID предмета. Используйте короткий игровой ID из букв A–Z, цифр и подчёркиваний (до 128 символов), без пути, маски и количества.');
  return { mode, ids: [...new Set(ids)], error: '' };
}

function validateLootExactRule(row) {
  if (getNestedValue(row || {}, 'Enabled') === false) return;
  const details = lootRuleMatchDetails(row);
  if (details.error) throw new Error(`Правило Loot «${getNestedValue(row || {}, 'Name') || 'без названия'}»: ${details.error}`);
}

function validateLootRulesConfig(config) {
  const rules = getNestedValue(config || {}, 'Rules');
  if (Array.isArray(rules)) rules.forEach(validateLootExactRule);
}

function lootRulePreviewHtml(row) {
  const details = lootRuleMatchDetails(row);
  const chest = String(getNestedValue(row || {}, 'ChestName') || '').trim() || 'сундук по умолчанию';
  if (details.error) return `<p class="module-item-help" role="status">${escapeHtml(details.error)} Выключенное правило не участвует в сборе.</p>`;
  if (details.mode === 'legacy-contains') return `<p class="module-item-help">Старый режим: поиск по фрагментам ID → ${escapeHtml(chest)}. Возможны совпадения внутри других слов. Старые значения не преобразованы; точный список не используется.</p>`;
  return `<p class="module-item-help">Точные ID (${details.ids.length}) → ${escapeHtml(chest)}. <b>${escapeHtml(details.ids.slice(0, 12).join('; '))}</b>${details.ids.length > 12 ? ' …' : ''}. Это сравнение ID, а не доказательство наличия предметов или сундука в игре. Первое совпавшее правило имеет приоритет.</p>`;
}

function updateLootRulePreview(target, row) {
  if (state.selectedModule !== 'base-loot-collector' || !target.closest) return;
  const portal = target.closest('[data-simple-item-portal="true"]');
  const preview = portal && portal.querySelector('[data-loot-rule-preview]');
  if (preview) preview.innerHTML = lootRulePreviewHtml(row);
}

function moduleItemPreview(value, kind) {
  const id = String(value || '').trim();
  if (!id) return '<span class="muted-line">Предмет не выбран</span>';
  const entry = findCatalogMatch(id, kind);
  const image = getItemIconUrl(id) || (entry && getCatalogIconUrl(entry, kind));
  return `${catalogThumbHtml(id, kind, { allowGenerated: false })}<span><b>${escapeHtml(entry ? catalogDisplayName(entry, kind) : id)}</b><small>${escapeHtml(id)}</small>${image ? '' : '<small>Игровая иконка пока не найдена</small>'}</span>`;
}

function renderModuleItemPicker(base, value, label, hint = '', kind = 'item') {
  return `<div class="module-item-picker" data-module-item-picker="${escapeAttr(kind)}">
    <label><span>${escapeHtml(label)}</span><input ${base} data-module-item-id="true" value="${escapeAttr(value)}" placeholder="Игровой ID" />${hint}</label>
    <div class="module-item-preview" data-module-item-preview>${moduleItemPreview(value, kind)}</div>
    <details class="module-item-choices"><summary>Выбрать из каталога</summary>
      <label><span>Поиск по названию или ID</span><input type="search" data-module-item-search aria-label="Поиск по названию или ID" placeholder="Например: яблоко, Apple, M82" autocomplete="off" /></label>
      <div data-module-item-results class="module-item-results" role="group" aria-label="Найденные предметы"><p class="muted-line">Введите название — будут показаны первые 20 совпадений с игровыми картинками.</p></div>
    </details>
  </div>`;
}

function moduleItemSearchResults(query, kind) {
  const words = String(query || '').trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return '<p class="muted-line">Введите название или игровой ID.</p>';
  const entries = (kind === 'vehicle' ? state.vehicles : state.items) || [];
  const matches = entries.filter(entry => {
    const haystack = [catalogValue(entry, kind), catalogDisplayName(entry, kind), entry.category, ...(Array.isArray(entry.aliases) ? entry.aliases : [])].join(' ').toLocaleLowerCase();
    return words.every(word => haystack.includes(word));
  }).slice(0, 20);
  return matches.map(entry => {
    const id = catalogValue(entry, kind);
    return `<button type="button" class="module-item-choice" data-module-item-choice="${escapeAttr(id)}">${catalogThumbHtml(id, kind, { allowGenerated: false })}<span><b>${escapeHtml(catalogDisplayName(entry, kind))}</b><small>${escapeHtml(id)}</small></span></button>`;
  }).join('') || '<p class="muted-line">Совпадений нет. Можно ввести точный ID вручную; он не будет заменён автоматически.</p>';
}

function moduleItemFieldGroup(field) {
  if (/^(SuccessMessage|Message|Announcement|Description|Note)$/.test(field)) return 'messages';
  if (/^(Weight|Health|Uses|Dirtiness|AmmoCount|CashValue|KeyCardSector|Permissions|TargetItemId|TargetCount)$/.test(field)) return 'advanced';
  if (/^(Cost|RequiredCost|Price|InitialCharge|MissingVehiclePenalty)/.test(field)) return 'price';
  if (/^(Reward|MoneyAmount|GoldAmount|FameAmount|ItemsText|ItemsSpec)/.test(field)) return 'rewards';
  if (/^(SourceItemId|ResultItemId|ItemId|Quantity|StackCount|AssetName|VehicleAsset)$/.test(field)) return 'items';
  return 'main';
}

function renderModuleItemFieldGroups(fields, arrayKey, index, row) {
  const titles = { main: 'Основное', items: 'Предметы и транспорт', rewards: 'Награда', price: 'Стоимость', messages: 'Описание и сообщения', advanced: 'Дополнительные параметры' };
  const groups = new Map();
  for (const spec of fields) {
    const key = moduleItemFieldGroup(spec[0]);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(spec);
  }
  return ['main', 'items', 'rewards', 'price', 'messages', 'advanced'].filter(key => groups.has(key)).map(key => {
    const body = `<div class="array-grid simple-module-edit-grid">${groups.get(key).map(([field, label, kind, listId]) => isStarterStackArray(arrayKey) && ['Quantity', 'StackCount'].includes(field) ? renderStarterStackInput(arrayKey, index, field, row) : renderArrayInput(arrayKey, index, field, label, kind, listId, row)).join('')}</div>`;
    if (key === 'advanced') return `<details class="module-item-advanced"><summary>${titles[key]}</summary><p class="module-item-help">Специальные параметры. Неизменённые поля сохраняются как были; пустое поле не означает ноль.</p>${body}</details>`;
    return `<section class="wargm-rule-section module-item-field-group"><h4>${titles[key]}</h4>${body}</section>`;
  }).join('');
}

function battlepassItemsTextKey(row, field = '') {
  if (moduleUsesLegacyConfig(state.selectedModule)) {
    return Object.keys(row || {}).find(key => key.toLowerCase() === 'itemstext') ||
      Object.keys(row || {}).find(key => key.toLowerCase() === 'itemsspec') || 'ItemsText';
  }
  return battlepassItemsEditorState(row, field).key;
}

function battlepassItemsEditorState(row, field = '') {
  const keys = Object.keys(row || {});
  const requested = String(field || '').toLowerCase();
  if (requested === 'vehiclestext') {
    const matches = keys.filter(key => key.toLowerCase() === 'vehiclestext');
    const key = matches[0] || 'VehiclesText', text = row[key] ?? '';
    const unavailable = reason => ({editable:false,reason,key,items:[],vehicle:true});
    if (matches.length > 1 || typeof text !== 'string') return unavailable('Неверный формат транспорта. Исходное значение сохранено.');
    const items = [];
    if (text.trim()) for (const token of text.trim().split(';')) {
      const match = /^([A-Za-z0-9_][A-Za-z0-9_-]{0,127})\|([1-5])$/.exec(token.trim());
      if (!match) return unavailable('Укажите ID транспорта и количество от 1 до 5.');
      items.push({itemId:match[1],quantity:Number(match[2])});
    }
    if (items.reduce((n,item) => n + item.quantity,0) > 5) return unavailable('В одной награде допускается до 5 единиц транспорта.');
    return {editable:true,reason:'',key,items,vehicle:true};
  }
  const quest = requested === 'rewarditemstext' || (!requested && keys.some(key => key.toLowerCase() === 'rewarditemstext'));
  const aliases = quest ? ['rewarditemstext', 'itemstext'] : ['itemsspec', 'itemstext'];
  const actualKeys = keys.filter(key => aliases.includes(key.toLowerCase()));
  const key = actualKeys[0] || (quest ? 'RewardItemsText' : requested === 'itemsspec' ? 'ItemsSpec' : 'ItemsText');
  const unavailable = reason => ({ editable: false, reason, key, items: [], quest });
  if (requested && !['rewarditemstext', 'itemsspec', 'itemstext'].includes(requested)) {
    return unavailable('Этот формат предметов не поддерживается редактором. Исходное значение сохранено.');
  }
  if (actualKeys.length > 1) return unavailable('Найдены несколько полей предметной награды. Уточните исходный конфиг: редактор не выбирает и не объединяет их автоматически.');
  if (keys.some(name => ['items', 'rewarditems'].includes(name.toLowerCase()))) {
    return unavailable('Предметы заданы отдельной структурой Items. Для сохранения всех её полей используйте исходный редактор JSON; преобразование в строку отключено.');
  }
  if (actualKeys.length && typeof row[key] !== 'string') return unavailable('Поле предметов имеет неподдерживаемый тип. Исходное значение не заменено пустым списком.');
  const text = actualKeys.length ? row[key] : '';
  if (!text.trim()) return { editable: true, reason: '', key, items: [], quest };
  const tokens = quest ? text.split(';') : text.split(/[;\r\n]+/).filter(token => token.trim());
  const items = [];
  for (const token of tokens) {
    const bits = token.split('|');
    const id = String(bits[0] || '').trim();
    const quantityToken = String(bits[1] || '').trim();
    const quantity = Number(quantityToken);
    const stackCount = bits.length === 3 ? Number(bits[2]) : 0;
    if (![2, 3].includes(bits.length) || (bits.length === 3 && (!/^\d+$/.test(bits[2].trim()) || !Number.isInteger(stackCount) || stackCount < 0 || stackCount > 2147483647)) || !id || /[\r\n]/.test(id) || !/^\d+$/.test(quantityToken) || !Number.isSafeInteger(quantity) || quantity < 1 ||
        (quest && (quantity > 100 || !/^[1-9]\d*$/.test(quantityToken)))) {
      return unavailable('Некорректная строка предметов или количество. Исправьте исходное значение: оно не округляется и не заменяется единицей.');
    }
    items.push({ itemId: id, quantity, stackCount });
  }
  return { editable: true, reason: '', key, items, quest };
}

function parseBattlepassItemsText(text) {
  return String(text || '')
    .split(/[;\r\n]+/)
    .map(part => part.trim())
    .filter(Boolean)
    .map(part => {
      const bits = part.split('|');
      const itemId = String(bits[0] || '').trim();
      const quantity = Math.max(1, Math.floor(Number(bits[1] || 1) || 1));
      return itemId ? { itemId, quantity, stackCount: bits.length === 3 ? Number(bits[2]) : 0 } : null;
    })
    .filter(Boolean);
}

function formatBattlepassItemsText(items) {
  return (items || [])
    .map(item => {
      const itemId = String(item && item.itemId || '').trim();
      const quantity = Math.max(1, Math.floor(Number(item && item.quantity || 1) || 1));
      const stackCount = item.stackCount ?? 0;
      if (!Number.isInteger(stackCount) || stackCount < 0 || stackCount > 2147483647) throw new Error(starterStackText(3));
      return itemId ? `${itemId}|${quantity}${stackCount > 0 ? `|${stackCount}` : ''}` : '';
    })
    .filter(Boolean)
    .join(';');
}

function battlepassItemCountLabel(count) {
  const n = Number(count) || 0;
  if (n <= 0) return 'без предметов';
  if (n === 1) return '1 предмет';
  if (n >= 2 && n <= 4) return `${n} предмета`;
  return `${n} предметов`;
}

function battlepassItemsSummary(text) {
  return battlepassItemCountLabel(parseBattlepassItemsText(text).length);
}

function battlepassRewardItems(row, field = '') {
  if (String(field).toLowerCase() === 'vehiclestext') return battlepassItemsEditorState(row,field).items;
  if (moduleUsesLegacyConfig(state.selectedModule)) {
    const key = battlepassItemsTextKey(row || {});
    return parseBattlepassItemsText(getNestedValue(row || {}, key) || '');
  }
  return battlepassItemsEditorState(row, field).items;
}

function setBattlepassRewardItems(row, items, field = '') {
  if (!row || typeof row !== 'object') return;
  if (String(field).toLowerCase() === 'vehiclestext') {
    const editor = battlepassItemsEditorState(row,field);
    if (!editor.editable) throw new Error(editor.reason);
    if (items.some(item => !/^[A-Za-z0-9_][A-Za-z0-9_-]{0,127}$/.test(item.itemId) || !Number.isInteger(item.quantity) || item.quantity < 1 || item.quantity > 5) || items.reduce((n,item) => n + item.quantity,0) > 5) throw new Error('Проверьте ID и количество транспорта: не более 5 единиц в награде.');
    row[editor.key] = items.map(item => `${item.itemId}|${item.quantity}`).join(';');
    return;
  }
  if (moduleUsesLegacyConfig(state.selectedModule)) {
    row[battlepassItemsTextKey(row)] = formatBattlepassItemsText(items);
    return;
  }
  const editor = battlepassItemsEditorState(row, field);
  if (!editor.editable) throw new Error(editor.reason);
  if (!Array.isArray(items) || items.some(item => !item || typeof item.itemId !== 'string' || !item.itemId.trim() ||
      /[|;\r\n]/.test(item.itemId) || !Number.isSafeInteger(item.quantity) || item.quantity < 1 || (editor.quest && item.quantity > 100))) {
    throw new Error('Укажите ID каждого предмета и целое положительное количество. Значения не исправлены автоматически.');
  }
  row[editor.key] = formatBattlepassItemsText(items);
}

function renderBattlepassItemsBuilder(arrayKey, index, field, label, row) {
  if (String(field).toLowerCase() === 'vehiclestext') return renderBattlepassVehiclesBuilder(arrayKey,index,field,row);
  const editor = moduleUsesLegacyConfig(state.selectedModule) ? { editable: true } : battlepassItemsEditorState(row || {}, field);
  if (!editor.editable) return `<div class="field wide battlepass-items-builder"><b>${escapeHtml(label || 'Предметы')}</b><p class="module-item-help" role="status">${escapeHtml(editor.reason)}</p></div>`;
  const items = battlepassRewardItems(row || {}, field);
  const editGuard = moduleUsesLegacyConfig(state.selectedModule) ? '' : ' data-array-edit-guard="true"';
  const rows = items.map((item, itemIndex) => {
    const itemId = item.itemId || '';
    const quantity = item.quantity || 1;
    return `<div class="battlepass-item-row stack-item-fields" data-battlepass-item-row="${itemIndex}">
      ${renderModuleItemPicker(`data-array-key="${escapeAttr(arrayKey)}" data-array-index="${index}" data-array-field="${escapeAttr(field)}" data-battlepass-item-field="ItemId" data-battlepass-item-index="${itemIndex}" aria-label="Предмет награды ${itemIndex + 1}"${editGuard}`, itemId, 'Предмет')}
      <label class="battlepass-item-qty"><span>Количество</span><input data-array-key="${escapeAttr(arrayKey)}" data-array-index="${index}" data-array-field="${escapeAttr(field)}" data-battlepass-item-field="Quantity" data-battlepass-item-index="${itemIndex}"${editGuard} aria-label="Количество предмета награды ${itemIndex + 1}" type="number" min="1" step="1" value="${escapeAttr(quantity)}" /></label>
      <label class="battlepass-item-qty"><span>${escapeHtml(starterStackText(1))}</span><input data-array-key="${escapeAttr(arrayKey)}" data-array-index="${index}" data-array-field="${escapeAttr(field)}" data-battlepass-item-field="StackCount" data-battlepass-item-index="${itemIndex}"${editGuard} aria-label="${escapeAttr(starterStackText(1))} ${itemIndex + 1}" type="number" min="0" max="2147483647" step="1" value="${escapeAttr(item.stackCount ?? 0)}" /></label>
      <button type="button" class="mini-action danger battlepass-item-remove" data-array-key="${escapeAttr(arrayKey)}" data-array-index="${index}" data-array-field="${escapeAttr(field)}" data-battlepass-item-remove="${itemIndex}" title="Удалить предмет">Удалить</button>
    </div>`;
  }).join('');
  return `<div class="field wide battlepass-items-builder" data-array-key="${escapeAttr(arrayKey)}" data-array-index="${index}" data-array-field="${escapeAttr(field)}">
    <style>@layer midway-hidden{#page-modules .battlepass-item-row.stack-item-fields,[data-simple-item-portal="true"] .battlepass-item-row.stack-item-fields{grid-template-columns:minmax(0,1fr) 100px 150px 100px!important}@media(max-width:760px){#page-modules .battlepass-item-row.stack-item-fields,[data-simple-item-portal="true"] .battlepass-item-row.stack-item-fields{grid-template-columns:minmax(0,1fr) minmax(0,1fr)!important}.stack-item-fields>:first-child{grid-column:1/-1}}}</style>
    <div class="battlepass-items-head">
      <span>${escapeHtml(label || 'Предметы')}</span>
      <button type="button" class="mini-action primary" data-array-key="${escapeAttr(arrayKey)}" data-array-index="${index}" data-array-field="${escapeAttr(field)}" data-battlepass-item-add="true">Добавить предмет</button>
    </div>
    <div class="battlepass-item-list">
      ${rows || '<div class="muted-line battlepass-items-empty">Предметов нет. Если указаны деньги, золото или слава, награда будет только валютной.</div>'}
    </div>
    <p class="module-item-help">${escapeHtml(starterStackText(2))}</p>
  </div>`;
}

function renderBattlepassVehiclesBuilder(arrayKey,index,field,row) {
  const editor = battlepassItemsEditorState(row || {},field);
  if (!editor.editable) return `<div class="field wide"><b>Транспорт</b><p role="status">${escapeHtml(editor.reason)}</p></div>`;
  const base = `data-array-key="${escapeAttr(arrayKey)}" data-array-index="${index}" data-array-field="${escapeAttr(field)}" data-array-edit-guard="true"`;
  const rows = editor.items.map((item,n) => `<div class="battlepass-item-row">
    ${renderModuleItemPicker(`${base} data-battlepass-item-field="ItemId" data-battlepass-item-index="${n}" aria-label="Транспорт награды ${n+1}"`,item.itemId,'Транспорт','','vehicle')}
    <label><span>Количество</span><input ${base} data-battlepass-item-field="Quantity" data-battlepass-item-index="${n}" type="number" min="1" max="5" step="1" value="${item.quantity}" aria-label="Количество транспорта ${n+1}"></label>
    <button type="button" class="mini-action danger" ${base} data-battlepass-item-remove="${n}">Удалить</button></div>`).join('');
  return `<div class="field wide battlepass-items-builder"><div class="battlepass-items-head"><span>Транспорт</span><button type="button" class="mini-action primary" ${base} data-battlepass-item-add="true">Добавить транспорт</button></div><div class="battlepass-item-list">${rows || '<p class="muted-line">Транспорт в эту награду не добавлен.</p>'}</div><p class="module-item-help">Постоянный транспорт рядом с игроком. Всего до 5 единиц на награду.</p></div>`;
}

const wargmRuleModeMeta = {
  SpawnItem: {
    label: 'Предметы',
    help: 'Один товар Wargm может выдавать целый сет. Добавь несколько строк в набор ниже: каждая строка будет выдана после одной покупки.',
    fields: [['ItemId', 'ID предмета', 'text', 'itemCatalog'], ['Quantity', 'Кол-во', 'number']]
  },
  Vehicle: {
    label: 'Транспорт',
    help: 'Спавнит транспорт рядом с игроком через безопасную очередь.',
    fields: [['VehicleAsset', 'ID транспорта', 'text', 'vehicleCatalog'], ['Quantity', 'Кол-во', 'number']]
  },
  CargoDropPlayer: {
    label: 'Cargo drop',
    help: 'Вызывает SCUM cargo drop по live-координатам игрока через ScheduleWorldEvent BP_CargoDropEvent X= Y= Z=.',
    fields: []
  },
  Vip: {
    label: 'VIP',
    help: 'Активирует VIP-привилегию игроку на указанное количество дней. Срок продлевается от текущего активного VIP, если это включено в VIP-модуле.',
    fields: [['DurationDays', 'Дней VIP', 'number'], ['Tier', 'Уровень VIP', 'text']]
  },
  Money: {
    label: 'Деньги',
    help: 'Начисляет обычную валюту игроку. Укажи положительное целое число.',
    fields: [['Amount', 'Сумма', 'number']]
  },
  Gold: {
    label: 'Золото',
    help: 'Начисляет золото игроку через тот же безопасный маршрут баланса. Укажи положительное целое число.',
    fields: [['Amount', 'Сумма золота', 'number']]
  },
  SetFame: {
    label: 'Установить очки славы',
    help: 'Заменяет текущее количество очков славы. Укажите положительное целое число.',
    fields: [['Amount', 'Итоговые очки славы', 'number']]
  },
  Fame: {
    label: 'Добавить очки славы',
    help: 'Начисляет очки славы поверх текущей суммы. Укажи положительное целое число.',
    fields: [['Amount', 'Очки славы', 'number']]
  },
  Attributes: {
    label: 'Атрибуты',
    help: 'Выставляет STR / CON / DEX / INT выбранному игроку.',
    fields: [['Strength', 'Сила', 'number'], ['Constitution', 'Телосложение', 'number'], ['Dexterity', 'Ловкость', 'number'], ['Intelligence', 'Интеллект', 'number']]
  },
  Skill: {
    label: 'Навык',
    help: 'Выставляет один навык. Названия: Handgun, Melee Weapons, Rifles и другие из каталога.',
    fields: [['SkillName', 'Навык', 'text', 'skillCatalog'], ['SkillLevel', 'Уровень', 'number'], ['SkillExperience', 'Опыт', 'number']]
  },
  AllSkills: {
    label: 'Все навыки',
    help: 'Выставляет весь актуальный список навыков SCUM. Для максимума укажи уровень 4.',
    fields: [['SkillLevel', 'Уровень', 'number'], ['SkillExperience', 'Опыт', 'number']]
  },
  PlayerCommand: {
    label: 'Команда игрока',
    help: 'Редкий режим. Используй только проверенные команды.',
    fields: [['CommandTemplate', 'Шаблон команды', 'textarea']]
  },
  ServerCommand: {
    label: 'Команда сервера',
    help: 'Редкий режим. Используй только проверенные команды.',
    fields: [['CommandTemplate', 'Шаблон команды', 'textarea']]
  }
};

const wargmRuleModeAliases = {
  item: 'SpawnItem',
  items: 'SpawnItem',
  spawnitem: 'SpawnItem',
  vehicle: 'Vehicle',
  spawnvehicle: 'Vehicle',
  cargodrop: 'CargoDropPlayer',
  cargodropplayer: 'CargoDropPlayer',
  airdrop: 'CargoDropPlayer',
  scheduledcargodrop: 'CargoDropPlayer',
  vip: 'Vip',
  vipprivilege: 'Vip',
  vipprivileges: 'Vip',
  subscription: 'Vip',
  money: 'Money',
  currency: 'Money',
  balance: 'Money',
  gold: 'Gold',
  fame: 'Fame',
  famepoint: 'Fame',
  famepoints: 'Fame',
  changefame: 'Fame',
  changefamepoints: 'Fame',
  setfame: 'SetFame',
  setfamepoints: 'SetFame',
  attributes: 'Attributes',
  attribute: 'Attributes',
  stats: 'Attributes',
  skill: 'Skill',
  setskill: 'Skill',
  allskills: 'AllSkills',
  allskill: 'AllSkills',
  skillpack: 'AllSkills',
  skillspack: 'AllSkills',
  playercommand: 'PlayerCommand',
  servercommand: 'ServerCommand',
  command: 'PlayerCommand'
};

function wargmRuleValue(row, key, fallback = '') {
  if (!row) return fallback;
  const actual = Object.keys(row).find(item => item.toLowerCase() === key.toLowerCase());
  if (!actual) return fallback;
  const value = row[actual];
  return value == null ? fallback : value;
}

function wargmRuleMode(row) {
  const uiMode = String(wargmRuleValue(row, 'UiDeliveryMode', '') || '');
  if (wargmRuleModeMeta[uiMode]) return uiMode;
  const mode = String(wargmRuleValue(row, 'DeliveryMode', 'SpawnItem') || 'SpawnItem');
  if (wargmRuleModeMeta[mode]) return mode;
  const commandTemplate = String(wargmRuleValue(row, 'CommandTemplate', '') || '').toLowerCase();
  if (commandTemplate.includes('setfamepoints')) return 'SetFame';
  if (commandTemplate.includes('changefamepoints')) return 'Fame';
  const normalized = mode.toLowerCase().replace(/[\s_.-]+/g, '');
  return wargmRuleModeAliases[normalized] || 'SpawnItem';
}

function renderWargmRuleInput(arrayKey, index, row, field, label, kind, listId) {
  if (field === 'DeliveryMode') {
    return renderArrayInput(arrayKey, index, field, label, kind, listId, Object.assign({}, row || {}, { DeliveryMode: wargmRuleMode(row || {}) }));
  }
  return renderArrayInput(arrayKey, index, field, label, kind, listId, row || {});
}

function isExternalShopModule(key = state.selectedModule) {
  const normalized = String(key || '').toLowerCase();
  return normalized === 'wargm-shop' || normalized === 'gamestores-shop';
}

function selectedShopModuleName(key = state.selectedModule) {
  return String(key || '').toLowerCase() === 'gamestores-shop' ? 'GameStores' : 'Wargm';
}

function renderWargmRuleItems(arrayKey, index, row) {
  const items = Array.isArray(row && row.Items) ? row.Items : (Array.isArray(row && row.items) ? row.items : []);
  const total = items.reduce((sum, item) => sum + Math.max(1, Number(item.Quantity || item.quantity || 1)), 0);
  const rows = items.map((item, itemIndex) => {
    const itemId = String(item.ItemId || item.itemId || '').trim();
    return `<div class="rule-item-row has-thumb">
      ${catalogThumbHtml(itemId, 'item', { className: 'rule-item-thumb', attrs: 'data-rule-item-thumb="true"', allowGenerated: true })}
      <span class="rule-item-index">${itemIndex + 1}</span>
      <label><span>ID предмета</span><input data-rule-item-field="ItemId" data-array-key="${escapeAttr(arrayKey)}" data-array-index="${index}" data-rule-item-index="${itemIndex}" list="itemCatalog" value="${escapeAttr(itemId)}" placeholder="Weapon_MK18" /></label>
      <label class="qty"><span>Кол-во</span><input data-rule-item-field="Quantity" data-array-key="${escapeAttr(arrayKey)}" data-array-index="${index}" data-rule-item-index="${itemIndex}" type="number" min="1" value="${escapeAttr(item.Quantity || item.quantity || 1)}" /></label>
      <button type="button" class="mini-action danger" data-wargm-rule-item-remove="${index}" data-rule-item-index="${itemIndex}">Удалить</button>
    </div>`;
  }).join('');
  return `<div class="wargm-rule-section nested-items">
    <div class="wargm-rule-section-head">
      <div>
        <h4>Набор предметов в одном товаре</h4>
        <p>${items.length ? `В сете ${items.length} строк, всего ${total} шт.` : 'Если список пустой, будет выдан одиночный предмет из поля выше.'}</p>
      </div>
      <div class="rule-item-actions">
        <button type="button" class="mini-action" data-wargm-rule-item-copy-single="${index}">Взять ID выше</button>
        <button type="button" class="mini-action primary" data-wargm-rule-item-add="${index}">Добавить строку</button>
      </div>
    </div>
    ${rows || '<div class="muted-line">Список пуст. Будет использован одиночный ID предмета выше.</div>'}
  </div>`;
}

function wargmRulePrimaryAsset(row, mode) {
  if (mode === 'Vehicle') return String(wargmRuleValue(row, 'VehicleAsset', '') || '').trim();
  if (mode !== 'SpawnItem') return '';
  const items = Array.isArray(row && row.Items) ? row.Items : (Array.isArray(row && row.items) ? row.items : []);
  const first = items.find(item => String(item.ItemId || item.itemId || '').trim());
  return String((first && (first.ItemId || first.itemId)) || wargmRuleValue(row, 'ItemId', '') || '').trim();
}

function renderWargmRuleVisual(row, mode, context = 'card') {
  const asset = wargmRulePrimaryAsset(row || {}, mode);
  if (mode === 'SpawnItem' && asset) return catalogThumbHtml(asset, 'item', { className: `wargm-rule-visual ${context}`, allowGenerated: true });
  if (mode === 'Vehicle' && asset) return catalogThumbHtml(asset, 'vehicle', { className: `wargm-rule-visual ${context}`, allowGenerated: true });
  const label = mode === 'CargoDropPlayer' ? 'CD' : mode === 'Vip' ? 'VIP' : mode === 'Money' ? '$' : mode === 'Gold' ? 'AU' : mode === 'SetFame' ? '=FP' : mode === 'Fame' ? '+FP' : mode === 'Skill' ? 'SK' : mode === 'AllSkills' ? 'AS' : mode === 'Attributes' ? 'AT' : 'CMD';
  return `<div class="wargm-item-thumb pack-item-thumb catalog-thumb wargm-rule-visual ${escapeAttr(context)} has-no-icon" aria-hidden="true"><span>${escapeHtml(label)}</span></div>`;
}

function renderWargmRuleDeliveryPreview(row, mode) {
  if (mode === 'SpawnItem') {
    const items = Array.isArray(row && row.Items) ? row.Items : (Array.isArray(row && row.items) ? row.items : []);
    const visible = items.length ? items : [{ ItemId: wargmRuleValue(row, 'ItemId', ''), Quantity: wargmRuleValue(row, 'Quantity', 1) }];
    const cards = visible
      .filter(item => String(item.ItemId || item.itemId || '').trim())
      .slice(0, 6)
      .map(item => {
        const itemId = String(item.ItemId || item.itemId || '').trim();
        const qty = Math.max(1, Number(item.Quantity || item.quantity || 1));
        const title = friendlyAssetName(itemId, 'item');
        return `<div class="wargm-delivery-preview-card">
          ${catalogThumbHtml(itemId, 'item', { className: 'wargm-preview-thumb', allowGenerated: true })}
          <div><b>${escapeHtml(itemId)}</b><span>${escapeHtml(title !== itemId ? title : '')}</span><small>x${qty}</small></div>
        </div>`;
      }).join('');
    return cards ? `<div class="wargm-delivery-preview">${cards}</div>` : '';
  }
  if (mode === 'Vehicle') {
    const vehicle = String(wargmRuleValue(row, 'VehicleAsset', '') || '').trim();
    if (!vehicle) return '';
    return `<div class="wargm-delivery-preview">
      <div class="wargm-delivery-preview-card vehicle">
        ${catalogThumbHtml(vehicle, 'vehicle', { className: 'wargm-preview-thumb', allowGenerated: true })}
        <div><b>${escapeHtml(vehicle)}</b><span>${escapeHtml(friendlyAssetName(vehicle, 'vehicle'))}</span><small>транспорт</small></div>
      </div>
    </div>`;
  }
  return '';
}

function renderWargmRuleSummary(row) {
  const offer = wargmRuleValue(row, 'MatchOfferId', '');
  const objectId = wargmRuleValue(row, 'MatchItemId', '') || wargmRuleValue(row, 'MatchObjectId', '') || wargmRuleValue(row, 'MatchProductId', '');
  const title = wargmRuleValue(row, 'MatchTitleContains', '');
  const label = wargmRuleValue(row, 'DeliveryLabel', '');
  return [offer ? `offer ${offer}` : '', objectId ? `объект ${objectId}` : '', title ? `название: ${title}` : '', label || 'без метки'].filter(Boolean).join(' · ');
}

function wargmRuleItemCount(row) {
  const items = Array.isArray(row && row.Items) ? row.Items : (Array.isArray(row && row.items) ? row.items : []);
  return items.length;
}

function wargmRuleDeliverySummary(row, mode) {
  if (mode === 'SpawnItem') {
    const count = wargmRuleItemCount(row || {});
    return count > 0 ? `${count} предметов` : `${wargmRuleValue(row, 'ItemId', 'предмет не указан')} x${wargmRuleValue(row, 'Quantity', 1) || 1}`;
  }
  if (mode === 'Vehicle') return wargmRuleValue(row, 'VehicleAsset', '') || 'транспорт не указан';
  if (mode === 'CargoDropPlayer') return 'cargo drop рядом с игроком';
  if (mode === 'Vip') return `VIP ${wargmRuleValue(row, 'Tier', 'vip') || 'vip'} на ${Number(wargmRuleValue(row, 'DurationDays', 30) || 30)} дн.`;
  if (mode === 'Money') return `баланс: ${Number(wargmRuleValue(row, 'Amount', 0) || 0)}`;
  if (mode === 'Gold') return `золото: ${Number(wargmRuleValue(row, 'Amount', 0) || 0)}`;
  if (mode === 'SetFame') return 'установить славу ' + Number(wargmRuleValue(row, 'Amount', 0) || 0);
  if (mode === 'Fame') return `добавить славу ${Number(wargmRuleValue(row, 'Amount', 0) || 0)}`;
  if (mode === 'Skill') return `${wargmRuleValue(row, 'SkillName', 'навык')} ур. ${wargmRuleValue(row, 'SkillLevel', 0) || 0}`;
  if (mode === 'AllSkills') return `все навыки ур. ${wargmRuleValue(row, 'SkillLevel', 4) || 4}`;
  if (mode === 'Attributes') return `STR ${wargmRuleValue(row, 'Strength', 0) || 0} / CON ${wargmRuleValue(row, 'Constitution', 0) || 0} / DEX ${wargmRuleValue(row, 'Dexterity', 0) || 0} / INT ${wargmRuleValue(row, 'Intelligence', 0) || 0}`;
  return wargmRuleValue(row, 'CommandTemplate', '') || 'команда не указана';
}

function renderWargmRuleEditorBody(key, index, row) {
  const mode = wargmRuleMode(row || {});
  const meta = wargmRuleModeMeta[mode] || wargmRuleModeMeta.SpawnItem;
  const shopName = selectedShopModuleName();
  const isGameStores = shopName === 'GameStores';
  return `<div class="wargm-rule-layout">
        <section class="wargm-rule-section">
          <div class="wargm-rule-section-title">
            <div>
              <h4>1. Как найти покупку</h4>
            <p>ID/SKU берётся из карточки товара ${escapeHtml(shopName)}. Название можно оставить запасным вариантом.</p>
            </div>
            ${renderWargmRuleInput(key, index, row, 'Enabled', 'Правило включено', 'checkbox')}
          </div>
          <div class="array-grid wargm-setup-grid">
            ${renderWargmRuleInput(key, index, row, 'MatchOfferId', `ID предложения ${shopName}`, 'text')}
            ${renderWargmRuleInput(key, index, row, 'MatchItemId', `ID объекта ${shopName}`, 'text')}
            ${isGameStores ? renderWargmRuleInput(key, index, row, 'MatchBucketId', 'ID строки корзины', 'text') : ''}
            ${isGameStores ? renderWargmRuleInput(key, index, row, 'MatchProductId', 'ID товара / SKU', 'text') : ''}
            ${isGameStores ? renderWargmRuleInput(key, index, row, 'MatchCommandContains', 'Command содержит', 'text') : ''}
            ${renderWargmRuleInput(key, index, row, 'MatchTitleContains', 'Название содержит', 'text')}
            ${renderWargmRuleInput(key, index, row, 'DeliveryLabel', 'Метка для логов', 'text')}
          </div>
        </section>

        <section class="wargm-rule-section">
          <h4>2. Что выдать</h4>
          <p>${escapeHtml(meta.help)}</p>
          <div class="array-grid wargm-delivery-grid">
            ${renderWargmRuleInput(key, index, row, 'DeliveryMode', 'Тип выдачи', 'select:SpawnItem|Vehicle|CargoDropPlayer|Vip|Money|Gold|Fame|SetFame|Attributes|Skill|AllSkills')}
            ${meta.fields.map(([field, label, kind, listId]) => renderWargmRuleInput(key, index, row, field, label, kind, listId)).join('')}
          </div>
          ${renderWargmRuleDeliveryPreview(row || {}, mode)}
          ${mode === 'SpawnItem' ? renderWargmRuleItems(key, index, row || {}) : ''}
        </section>

        <section class="wargm-rule-section">
          <h4>3. Что написать игроку</h4>
          <div class="array-grid">
            ${renderWargmRuleInput(key, index, row, 'SuccessMessage', 'Сообщение после выдачи', 'text')}
          </div>
        </section>
      </div>`;
}

function renderWargmRuleModal(key, index, row) {
  const mode = wargmRuleMode(row || {});
  const meta = wargmRuleModeMeta[mode] || wargmRuleModeMeta.SpawnItem;
  return `<div class="wargm-rule-modal" data-wargm-rule-overlay="true" role="dialog" aria-modal="true">
    <div class="wargm-rule-modal-card">
      <div class="wargm-rule-modal-head">
        <div>
          <span class="wargm-modal-kicker">Настройка товара</span>
          <h3>Правило #${index + 1}</h3>
          <p>${escapeHtml(renderWargmRuleSummary(row || {}))}</p>
        </div>
        <div class="wargm-rule-modal-actions">
          <span class="wargm-mode-pill">${escapeHtml(meta.label)}</span>
          <button type="button" class="mini-action primary" data-wargm-rule-save="true">Сохранить товар</button>
          <button type="button" class="mini-action" data-wargm-rule-close="true">Закрыть</button>
        </div>
      </div>
      ${renderWargmRuleEditorBody(key, index, row || {})}
    </div>
  </div>`;
}



const schedulerModeMeta = {
  Message: {
    label: 'Сообщение всем игрокам',
    help: 'Отправляет текст в серверный чат тем же способом, что «Быстрые действия». Введите текст и интервал; команда не нужна.'
  },
  Airdrop: {
    label: 'Cargo drop',
    help: 'Запускает настоящий SCUM cargo drop через ScheduleWorldEvent BP_CargoDropEvent X={X} Y={Y} Z={Z}.'
  },
  WorldEvent: {
    label: 'World event',
    help: 'Запускает выбранный класс world event через ScheduleWorldEvent {WorldEventClass} X={X} Y={Y} Z={Z}.'
  },
  SpawnItems: {
    label: 'Лут в точку',
    help: 'Спавнит выбранный ItemSet прямо в точке карты через SpawnItem.'
  },
  Command: {
    label: 'Команда',
    help: 'Выполняет безопасную серверную команду по расписанию или интервалу.'
  }
};

const schedulerWorldEventClassSelect = 'select:BP_CargoDropEvent|BP_EncounterCargoDropEvent|BP_DeathmatchGameEvent|BP_TeamDeathmatchGameEvent|BP_CTFGameEvent|BP_DropZoneGameEvent';

function schedulerValue(row, key, fallback = '') {
  if (!row) return fallback;
  const actual = Object.keys(row).find(item => item.toLowerCase() === key.toLowerCase());
  return actual ? row[actual] : fallback;
}

function schedulerMode(row) {
  const mode = String(schedulerValue(row, 'Mode', 'Command') || 'Command');
  const actual = Object.keys(schedulerModeMeta).find(key => key.toLowerCase() === mode.toLowerCase());
  return actual || 'Command';
}

function renderToggleInput(attrs, checked) {
  const toggle = `<label class="toggle-switch">
    <input ${attrs} type="checkbox" ${checked ? 'checked' : ''} />
    <span class="slider"></span>
  </label>`;
  return `<span class="module-toggle-control">${toggle}<span class="module-toggle-value" aria-hidden="true">${checked ? 'Вкл.' : 'Выкл.'}</span></span>`;
}

function renderSchedulerTopControl(key, label, hint, kind = 'text') {
  const presentation = typeof moduleSettingPresentation === 'function' ? moduleSettingPresentation(key, 'scheduled-events') : {};
  if (presentation.known) { label = presentation.label; hint = presentation.hint; }
  const value = state.moduleDraft ? state.moduleDraft[key] : '';
  if (kind === 'checkbox') {
    return `<div class="setting-row">
      <div class="setting-label"><label>${escapeHtml(label)}</label><span>${escapeHtml(hint || '')}</span></div>
      <div class="setting-control">${renderToggleInput(`data-config-key="${escapeAttr(key)}" aria-label="${escapeAttr(label)}"`, !!value)}</div>
    </div>`;
  }
  const inputKind = kind === 'number' ? 'number' : 'text';
  return `<div class="setting-row">
    <div class="setting-label"><label>${escapeHtml(label)}</label><span>${escapeHtml(hint || '')}</span></div>
    <div class="setting-control"><input data-config-key="${escapeAttr(key)}" aria-label="${escapeAttr(label)}" type="${inputKind}" value="${escapeAttr(value ?? '')}" /></div>
  </div>`;
}

function renderSchedulerArrayControl(arrayKey, index, field, label, hint, kind = 'text') {
  const presentation = typeof moduleSettingPresentation === 'function' ? moduleSettingPresentation(`${arrayKey}[].${field}`, 'scheduled-events') : {};
  if (presentation.known) { label = presentation.label; hint = presentation.hint; }
  const row = state.moduleDraft && Array.isArray(state.moduleDraft[arrayKey]) ? state.moduleDraft[arrayKey][index] : {};
  const value = getNestedValue(row || {}, field);
  const base = `data-array-key="${escapeAttr(arrayKey)}" data-array-index="${index}" data-array-field="${escapeAttr(field)}" aria-label="${escapeAttr(label)}"`;
  if (kind === 'checkbox') {
    return `<div class="setting-row">
      <div class="setting-label"><label>${escapeHtml(label)}</label><span>${escapeHtml(hint || '')}</span></div>
      <div class="setting-control">${renderToggleInput(base, !!value)}</div>
    </div>`;
  }
  if (kind.startsWith('select:')) {
    const choices = kind.slice(7).split('|');
    if (typeof value === 'string' && !choices.includes(value)) choices.unshift(value);
    const options = choices.map(opt => {
      const modeLabel = schedulerModeMeta[opt] ? schedulerModeMeta[opt].label : selectOptionLabel(opt);
      return `<option value="${escapeAttr(opt)}" ${String(value) === opt ? 'selected' : ''}>${escapeHtml(modeLabel)}</option>`;
    }).join('');
    return `<div class="setting-row">
      <div class="setting-label"><label>${escapeHtml(label)}</label><span>${escapeHtml(hint || '')}</span></div>
      <div class="setting-control"><select ${base}>${options}</select></div>
    </div>`;
  }
  if (kind === 'textarea') {
    return `<div class="setting-row tall">
      <div class="setting-label"><label>${escapeHtml(label)}</label><span>${escapeHtml(hint || '')}</span></div>
      <div class="setting-control"><textarea ${base}>${escapeHtml(value ?? '')}</textarea></div>
    </div>`;
  }
  const inputKind = kind === 'number' ? 'number' : 'text';
  return `<div class="setting-row">
    <div class="setting-label"><label>${escapeHtml(label)}</label><span>${escapeHtml(hint || '')}</span></div>
    <div class="setting-control"><input ${base} type="${inputKind}" value="${escapeAttr(value ?? '')}" /></div>
  </div>`;
}

function renderSchedulerJobSummary(job) {
  const mode = schedulerMode(job || {});
  const times = schedulerValue(job, 'ScheduleTimes', '');
  const interval = Number(schedulerValue(job, 'IntervalMinutes', 0) || 0);
  if (times) return `${schedulerModeMeta[mode].label} · ${times}`;
  return `${schedulerModeMeta[mode].label} · каждые ${interval || 0} мин`;
}

function renderSchedulerJobsEditor(config) {
  const jobs = Array.isArray(config && config.Jobs) ? config.Jobs : [];
  const points = Array.isArray(config && config.Points) ? config.Points : [];
  const itemSets = Array.isArray(config && config.ItemSets) ? config.ItemSets : [];
  if (!Number.isInteger(state.schedulerJobIndex) || !jobs[state.schedulerJobIndex]) state.schedulerJobIndex = jobs.length ? 0 : null;
  const selectedIndex = state.schedulerJobIndex;
  const selectedJob = selectedIndex !== null ? jobs[selectedIndex] : null;
  const jobCards = jobs.map((job, index) => {
    const enabled = schedulerValue(job, 'Enabled', true) !== false;
    const mode = schedulerMode(job);
    return `<article class="scheduler-job-card ${selectedIndex === index ? 'active' : ''}" data-scheduler-job-open="${index}">
      <div class="scheduler-job-main">
        <b>${escapeHtml(schedulerValue(job, 'Name', `Задание #${index + 1}`))}</b>
        <span>${escapeHtml(renderSchedulerJobSummary(job))}</span>
      </div>
      <div class="scheduler-job-tags">
        <span>${escapeHtml(schedulerModeMeta[mode].label)}</span>
      </div>
      <button type="button" class="mini-action danger" data-array-remove="Jobs" data-array-index="${index}">Удалить</button>
    </article>`;
  }).join('');
  const workspace = selectedJob ? `<section class="scheduler-workspace">
      <div class="scheduler-workspace-head">
        <div>
          <span class="wargm-modal-kicker">Задание по расписанию</span>
          <h3>${escapeHtml(schedulerValue(selectedJob, 'Name', `Задание #${selectedIndex + 1}`))}</h3>
          <p>${escapeHtml(schedulerModeMeta[schedulerMode(selectedJob)].help)}</p>
        </div>
        <span class="wargm-mode-pill">${escapeHtml(schedulerModeMeta[schedulerMode(selectedJob)].label)}</span>
      </div>
      <div class="settings-grid scheduler-settings-grid">
        <div class="setting-group card">
          <h3><span class="icon">⚙</span> Основные</h3>
          <div class="setting-list">
            ${renderSchedulerArrayControl('Jobs', selectedIndex, 'Enabled', 'Задание включено', 'Можно временно отключить без удаления.', 'checkbox')}
            ${renderSchedulerArrayControl('Jobs', selectedIndex, 'Name', 'Название', 'Понятно видно в списке заданий.', 'text')}
            ${renderSchedulerArrayControl('Jobs', selectedIndex, 'Mode', 'Тип задания', 'Сообщение, событие, спавн набора или команда.', 'select:Message|Airdrop|WorldEvent|SpawnItems|Command')}
            ${renderSchedulerArrayControl('Jobs', selectedIndex, 'RunOnStartup', 'Запуск при старте', 'Выполнить один раз после запуска сервера.', 'checkbox')}
          </div>
        </div>
        <div class="setting-group card">
          <h3><span class="icon">⌚</span> Время</h3>
          <div class="setting-list">
            ${renderSchedulerArrayControl('Jobs', selectedIndex, 'ScheduleTimes', 'Точное время', 'Например: 12:00, 18:30. Если пусто, работает интервал.', 'text')}
            ${renderSchedulerArrayControl('Jobs', selectedIndex, 'IntervalMinutes', 'Интервал, минут', 'Запасной режим, когда точное время не указано.', 'number')}
            ${renderSchedulerArrayControl('Jobs', selectedIndex, 'MaxItemsPerRun', 'Лимит предметов', 'Защита от случайного массового спавна.', 'number')}
          </div>
        </div>
        <div class="setting-group card">
          <h3><span class="icon">📍</span> Точка и набор</h3>
          <div class="setting-list">
            ${renderSchedulerArrayControl('Jobs', selectedIndex, 'PointGroup', 'Группа точек', 'Берёт случайную точку из списка ниже.', 'text')}
            ${renderSchedulerArrayControl('Jobs', selectedIndex, 'ItemSet', 'Набор дропа', 'Имя набора из блока ItemSets.', 'text')}
            ${renderSchedulerArrayControl('Jobs', selectedIndex, 'Announcement', 'Сообщение игрокам', 'Можно использовать {Point} и {ItemSet}.', 'text')}
          </div>
        </div>
        <div class="setting-group card">
          <h3><span class="icon">⌁</span> Команда</h3>
          <div class="setting-list">
            ${renderSchedulerArrayControl('Jobs', selectedIndex, 'CommandTemplate', 'Шаблон команды', 'Поддерживает {X}, {Y}, {Z}, {Point}, {ItemSet}.', 'textarea')}
          </div>
        </div>
      </div>
    </section>` : `<section class="scheduler-workspace empty">
      <h3>Заданий пока нет</h3>
      <p>Добавь первое задание: объявление, cargo drop или спавн набора в точке карты.</p>
    </section>`;
  const pointRows = points.map((point, index) => `<div class="scheduler-resource-row">
    <div class="scheduler-resource-fields">
      ${renderArrayInput('Points', index, 'Name', 'Название', 'text', null, point)}
      ${renderArrayInput('Points', index, 'Group', 'Группа', 'text', null, point)}
      ${renderArrayInput('Points', index, 'X', 'X', 'number', null, point)}
      ${renderArrayInput('Points', index, 'Y', 'Y', 'number', null, point)}
      ${renderArrayInput('Points', index, 'Z', 'Z', 'number', null, point)}
      ${renderArrayInput('Points', index, 'Radius', 'Радиус', 'number', null, point)}
    </div>
    <button type="button" class="mini-action danger" data-array-remove="Points" data-array-index="${index}">Удалить</button>
  </div>`).join('');
  const setRows = itemSets.map((itemSet, index) => `<div class="scheduler-resource-row">
    <div class="scheduler-resource-fields itemset">
      ${renderArrayInput('ItemSets', index, 'Name', 'Название', 'text', null, itemSet)}
      ${renderArrayInput('ItemSets', index, 'Weight', 'Вес выбора', 'number', null, itemSet)}
      ${renderArrayInput('ItemSets', index, 'ItemsText', 'Предметы ItemId|Кол-во;...', 'textarea', null, itemSet)}
    </div>
    <button type="button" class="mini-action danger" data-array-remove="ItemSets" data-array-index="${index}">Удалить</button>
  </div>`).join('');
  return `<div class="field wide scheduler-editor">
    <div class="settings-header scheduler-header">
      <div class="header-info">
        <h2>Планировщик заданий</h2>
        <span class="sub-text">События по времени, интервалу, точкам карты и наборам предметов.</span>
      </div>
      <button type="button" class="btn primary" data-array-add="Jobs">Добавить задание</button>
    </div>
    <div class="scheduler-top-grid">
      <div class="setting-group card">
        <h3><span class="icon">✓</span> Базовые параметры</h3>
        <div class="setting-list">
          ${renderSchedulerTopControl('Enabled', 'Планировщик включен', 'Главный выключатель всех заданий.', 'checkbox')}
          ${renderSchedulerTopControl('Name', 'Название модуля', 'Отображается только в панели.', 'text')}
          ${renderSchedulerTopControl('MaxRunsPerTick', 'Макс. задач за тик', 'Оставь 1, чтобы не грузить сервер залпом.', 'number')}
        </div>
      </div>
      <div class="setting-group card scheduler-help">
        <h3><span class="icon">i</span> Как это работает</h3>
        <p>Укажи точное время в формате <b>12:00, 18:30</b>. Если время пустое, будет использоваться интервал в минутах. Для спавна наборов задай группу точек и ItemSet.</p>
      </div>
    </div>
    <div class="scheduler-shell">
      <aside class="scheduler-job-list">
        ${jobCards || '<div class="muted-line">Заданий пока нет.</div>'}
      </aside>
      ${workspace}
    </div>
    <div class="scheduler-resources-grid">
      <section class="setting-group card">
        <div class="scheduler-resource-head">
          <h3><span class="icon">◎</span> Точки карты</h3>
          <button type="button" class="mini-action" data-array-add="Points">Добавить точку</button>
        </div>
        ${pointRows || '<div class="muted-line">Точек пока нет.</div>'}
      </section>
      <section class="setting-group card">
        <div class="scheduler-resource-head">
          <h3><span class="icon">▦</span> Наборы предметов</h3>
          <button type="button" class="mini-action" data-array-add="ItemSets">Добавить набор</button>
        </div>
        ${setRows || '<div class="muted-line">Наборов пока нет.</div>'}
      </section>
    </div>
  </div>`;
}

schedulerModeMeta.Airdrop = {
  label: 'Cargo drop',
  help: 'Запускает настоящий SCUM cargo drop командой ScheduleWorldEvent BP_CargoDropEvent X={X} Y={Y} Z={Z}.'
};
schedulerModeMeta.WorldEvent = {
  label: 'World event',
  help: 'Запускает выбранный класс события командой ScheduleWorldEvent {WorldEventClass} X={X} Y={Y} Z={Z}.'
};
schedulerModeMeta.SpawnItems = {
  label: 'Лут в точку',
  help: 'Заспавнить выбранный набор предметов прямо в выбранной точке карты через SpawnItem.'
};
schedulerModeMeta.Command = {
  label: 'Команда',
  help: 'Выполнить одну безопасную серверную команду по времени или интервалу.'
};

function schedulerReadableSummary(job) {
  const mode = schedulerMode(job || {});
  const times = String(schedulerValue(job, 'ScheduleTimes', '') || '').trim();
  const interval = Number(schedulerValue(job, 'IntervalMinutes', 0) || 0);
  const modeLabel = schedulerModeMeta[mode] ? schedulerModeMeta[mode].label : mode;
  const pointCount = ['Airdrop', 'WorldEvent'].includes(mode) ? Math.max(Number(schedulerValue(job, 'PointCount', 1) || 1), 1) : 1;
  const suffix = pointCount > 1 ? ` · точек ${pointCount}` : '';
  if (times) return `${modeLabel}${suffix} · в ${times}`;
  return `${modeLabel}${suffix} · каждые ${interval || 0} мин.`;
}

function renderSchedulerResourceRows(arrayKey, rows, labels, emptyText) {
  if (!rows.length) return `<div class="muted-line">${escapeHtml(emptyText)}</div>`;
  return rows.map((row, index) => `<div class="scheduler-resource-row scheduler-resource-row-simple">
    <div class="scheduler-resource-fields ${arrayKey === 'ItemSets' ? 'itemset' : ''}">
      ${labels.map(([field, label, kind]) => renderArrayInput(arrayKey, index, field, label, kind, null, row || {})).join('')}
    </div>
    <button type="button" class="mini-action danger" data-array-remove="${escapeAttr(arrayKey)}" data-array-index="${index}">Удалить</button>
  </div>`).join('');
}

renderSchedulerJobsEditor = function renderSchedulerJobsEditor(config) {
  const jobs = Array.isArray(config && config.Jobs) ? config.Jobs : [];
  const points = Array.isArray(config && config.Points) ? config.Points : [];
  const itemSets = Array.isArray(config && config.ItemSets) ? config.ItemSets : [];
  if (!Number.isInteger(state.schedulerJobIndex) || !jobs[state.schedulerJobIndex]) state.schedulerJobIndex = jobs.length ? 0 : null;
  const selectedIndex = state.schedulerJobIndex;
  const selectedJob = selectedIndex !== null ? jobs[selectedIndex] : null;
  const selectedMode = schedulerMode(selectedJob || {});
  const jobCards = jobs.map((job, index) => {
    const enabled = schedulerValue(job, 'Enabled', true) !== false;
    const mode = schedulerMode(job);
    return `<article class="scheduler-job-card scheduler-job-card-compact ${selectedIndex === index ? 'active' : ''}" data-scheduler-job-open="${index}">
      <div class="scheduler-job-main">
        <b>${escapeHtml(schedulerValue(job, 'Name', `Задание #${index + 1}`))}</b>
        <span>${escapeHtml(schedulerReadableSummary(job))}</span>
      </div>
      <div class="scheduler-job-tags">
        <span>${escapeHtml(schedulerModeMeta[mode].label)}</span>
      </div>
      <button type="button" class="mini-action danger" data-array-remove="Jobs" data-array-index="${index}">Удалить</button>
    </article>`;
  }).join('');

  const actionFields = selectedJob ? (() => {
    if (selectedMode === 'Message') {
      return renderSchedulerArrayControl('Jobs', selectedIndex, 'Message', 'Текст сообщения',
        'Одна строка до 220 байт UTF-8 (примерно 110 русских букв). Например: Наш Discord: discord.gg/… · Команды сервера: /help', 'text');
    }
    if (selectedMode === 'SpawnItems') {
      return `${renderSchedulerArrayControl('Jobs', selectedIndex, 'PointGroup', 'Группа точек', 'Например: airdrop или stash. Берётся случайная точка из списка ниже.', 'text')}
        ${renderSchedulerArrayControl('Jobs', selectedIndex, 'ItemSet', 'Набор лута', 'Имя набора из блока ниже. Предметы появятся именно в координатах выбранной точки.', 'text')}
        ${renderSchedulerArrayControl('Jobs', selectedIndex, 'MaxItemsPerRun', 'Лимит предметов', 'Защита от случайного массового спавна.', 'number')}
        ${renderSchedulerArrayControl('Jobs', selectedIndex, 'Announcement', 'Сообщение игрокам', 'Можно использовать {Point} и {ItemSet}.', 'text')}`;
    }
    if (selectedMode === 'Airdrop') {
      return `${renderSchedulerArrayControl('Jobs', selectedIndex, 'PointGroup', 'Группа точек', 'Из этой группы будет выбрана точка для cargo drop.', 'text')}
        ${renderSchedulerArrayControl('Jobs', selectedIndex, 'PointCount', 'Сколько точек взять', '1 = прежний режим: одна случайная точка. Больше 1 = за один запуск взять несколько разных точек из группы и вызвать cargo drop на каждой.', 'number')}
        ${renderSchedulerArrayControl('Jobs', selectedIndex, 'CommandTemplate', 'Команда', 'Точный формат: ScheduleWorldEvent BP_CargoDropEvent X={X} Y={Y} Z={Z}.', 'textarea')}
        ${renderSchedulerArrayControl('Jobs', selectedIndex, 'Announcement', 'Сообщение игрокам', 'Можно использовать {Point}.', 'text')}`;
    }
    if (selectedMode === 'WorldEvent') {
      return `${renderSchedulerArrayControl('Jobs', selectedIndex, 'PointGroup', 'Группа точек', 'Из этой группы будет выбрана точка для world event.', 'text')}
        ${renderSchedulerArrayControl('Jobs', selectedIndex, 'PointCount', 'Сколько точек взять', 'Можно запустить событие в нескольких уникальных точках группы за один запуск.', 'number')}
        ${renderSchedulerArrayControl('Jobs', selectedIndex, 'WorldEventClass', 'Класс события', 'Класс из dump-подтверждённых world events.', schedulerWorldEventClassSelect)}
        ${renderSchedulerArrayControl('Jobs', selectedIndex, 'CommandTemplate', 'Команда', 'Обычно: ScheduleWorldEvent {WorldEventClass} X={X} Y={Y} Z={Z}.', 'textarea')}
        ${renderSchedulerArrayControl('Jobs', selectedIndex, 'Announcement', 'Сообщение игрокам', 'Можно использовать {Point} и {WorldEventClass}.', 'text')}`;
    }
    return `${renderSchedulerArrayControl('Jobs', selectedIndex, 'CommandTemplate', 'Команда', 'Например: Announce Рестарт через 10 минут.', 'textarea')}
      ${renderSchedulerArrayControl('Jobs', selectedIndex, 'Announcement', 'Сообщение после выполнения', 'Необязательно. Оставь пустым, если команда сама пишет в чат.', 'text')}`;
  })() : '';

  const workspace = selectedJob ? `<section class="scheduler-workspace scheduler-workspace-simple">
    <div class="scheduler-workspace-head">
      <div>
        <span class="wargm-modal-kicker">Задание по расписанию</span>
        <h3>${escapeHtml(schedulerValue(selectedJob, 'Name', `Задание #${selectedIndex + 1}`))}</h3>
        <p>${escapeHtml(schedulerModeMeta[selectedMode].help)}</p>
      </div>
      <span class="wargm-mode-pill">${escapeHtml(schedulerModeMeta[selectedMode].label)}</span>
    </div>
    <div class="scheduler-simple-grid">
      <section class="setting-group card">
        <h3><span class="icon">1</span> Что это за задание</h3>
        <div class="setting-list">
          ${renderSchedulerArrayControl('Jobs', selectedIndex, 'Enabled', 'Включено', 'Выключи, если хочешь сохранить, но временно не запускать.', 'checkbox')}
          ${renderSchedulerArrayControl('Jobs', selectedIndex, 'Name', 'Название', 'Будет видно слева в списке.', 'text')}
          ${renderSchedulerArrayControl('Jobs', selectedIndex, 'Mode', 'Что сделать', 'Сообщение в чат, событие или набор предметов.', 'select:Message|Airdrop|WorldEvent|SpawnItems|Command')}
          ${renderSchedulerArrayControl('Jobs', selectedIndex, 'RunOnStartup', 'Запустить при старте', 'Один раз после запуска сервера.', 'checkbox')}
        </div>
      </section>
      <section class="setting-group card">
        <h3><span class="icon">2</span> Когда запускать</h3>
        <div class="setting-list">
          ${renderSchedulerArrayControl('Jobs', selectedIndex, 'ScheduleTimes', 'Точное время', 'Например: 12:00, 18:30. Если указано, интервал не нужен.', 'text')}
          ${renderSchedulerArrayControl('Jobs', selectedIndex, 'IntervalMinutes', 'Интервал, минут', 'Работает, если поле точного времени пустое.', 'number')}
        </div>
      </section>
      <section class="setting-group card scheduler-action-card">
        <h3><span class="icon">3</span> Что выполнить</h3>
        <div class="setting-list">${actionFields}</div>
      </section>
    </div>
  </section>` : `<section class="scheduler-workspace empty">
    <h3>Заданий пока нет</h3>
    <p>Нажми “Добавить задание”, выбери тип и сохрани планировщик.</p>
  </section>`;

  const pointRows = renderSchedulerResourceRows('Points', points, [
    ['Name', 'Название', 'text'],
    ['Group', 'Группа', 'text'],
    ['X', 'X', 'number'],
    ['Y', 'Y', 'number'],
    ['Z', 'Z', 'number'],
    ['Radius', 'Радиус', 'number']
  ], 'Точек пока нет. Добавь точки для cargo drop или спавна наборов.');

  const setRows = renderSchedulerResourceRows('ItemSets', itemSets, [
    ['Name', 'Название', 'text'],
    ['Weight', 'Вес выбора', 'number'],
    ['ItemsText', 'Предметы: ItemId|Кол-во;...', 'textarea']
  ], 'Наборов пока нет. Добавь набор для режима “Лут в точку”.');

  return `<div class="field wide scheduler-editor scheduler-editor-simple">
    <div class="settings-header scheduler-header">
      <div class="header-info">
        <h2>Планировщик заданий</h2>
        <span class="sub-text">Простая схема: задание слева, настройка справа, точки и наборы ниже.</span>
      </div>
      <div class="scheduler-header-actions">
        <button type="button" class="btn" data-array-add="Jobs">Добавить задание</button>
        <button type="button" class="btn primary" data-scheduler-save>Сохранить планировщик</button>
      </div>
    </div>
    <div class="scheduler-top-grid scheduler-top-grid-simple">
      <div class="setting-group card">
        <h3><span class="icon">✓</span> Общие настройки</h3>
        <div class="setting-list">
          ${renderSchedulerTopControl('Enabled', 'Планировщик включен', 'Главный выключатель всех заданий.', 'checkbox')}
          ${renderSchedulerTopControl('Name', 'Название модуля', 'Отображается только в панели.', 'text')}
          ${renderSchedulerTopControl('PollIntervalMs', 'Проверка расписания, мс', '15000 = проверка раз в 15 секунд. Ниже лучше не ставить без нужды.', 'number')}
          ${renderSchedulerTopControl('MaxRunsPerTick', 'Задач за один тик', 'Оставь 1, чтобы сервер не получал залп команд.', 'number')}
        </div>
      </div>
      <div class="setting-group card scheduler-help">
        <h3><span class="icon">i</span> Подсказка</h3>
        <p>Если нужно запускать строго по времени, заполни <b>Точное время</b>. Если нужно повторять каждые N минут, оставь точное время пустым и укажи интервал.</p>
      </div>
    </div>
    <div class="scheduler-shell">
      <aside class="scheduler-job-list">
        ${jobCards || '<div class="muted-line">Заданий пока нет. Нажми “Добавить задание”.</div>'}
      </aside>
      ${workspace}
    </div>
    <div class="scheduler-resources-grid scheduler-resources-grid-simple">
      <section class="setting-group card">
        <div class="scheduler-resource-head">
          <h3><span class="icon">•</span> Точки карты</h3>
          <button type="button" class="mini-action" data-array-add="Points">Добавить точку</button>
        </div>
        ${pointRows}
      </section>
      <section class="setting-group card">
        <div class="scheduler-resource-head">
          <h3><span class="icon">▦</span> Наборы предметов</h3>
          <button type="button" class="mini-action" data-array-add="ItemSets">Добавить набор</button>
        </div>
        ${setRows}
      </section>
    </div>
  </div>`;
};

function schedulerArrayKey(config, wanted, fallback) {
  const actual = Object.keys(config || {}).find(key => key.toLowerCase() === wanted.toLowerCase());
  return actual || fallback || wanted;
}

function schedulerConfigNumber(config, key, fallback) {
  const value = Number(schedulerValue(config || {}, key, fallback));
  return Number.isFinite(value) ? value : fallback;
}

function renderSchedulerConfigControl(key, label, hint, kind = 'text') {
  const presentation = typeof moduleSettingPresentation === 'function' ? moduleSettingPresentation(key, 'scheduled-events') : {};
  if (presentation.known) { label = presentation.label; hint = presentation.hint; }
  const value = schedulerValue(state.moduleDraft || {}, key, kind === 'checkbox' ? false : '');
  if (kind === 'checkbox') {
    return `<div class="setting-row">
      <div class="setting-label"><label>${escapeHtml(label)}</label><span>${escapeHtml(hint || '')}</span></div>
      <div class="setting-control">${renderToggleInput(`data-config-key="${escapeAttr(key)}" aria-label="${escapeAttr(label)}"`, !!value)}</div>
    </div>`;
  }
  const inputKind = kind === 'number' ? 'number' : 'text';
  return `<div class="setting-row">
    <div class="setting-label"><label>${escapeHtml(label)}</label><span>${escapeHtml(hint || '')}</span></div>
    <div class="setting-control"><input data-config-key="${escapeAttr(key)}" aria-label="${escapeAttr(label)}" type="${inputKind}" value="${escapeAttr(value ?? '')}" /></div>
  </div>`;
}

function schedulerJobTitle(job, index) {
  return schedulerValue(job || {}, 'Name', `Задание #${index + 1}`) || `Задание #${index + 1}`;
}

function schedulerJobSearchText(job, index) {
  return [
    schedulerValue(job || {}, 'Message', ''),
    schedulerJobTitle(job, index),
    schedulerReadableSummary(job || {}),
    schedulerValue(job || {}, 'PointGroup', ''),
    schedulerValue(job || {}, 'ItemSet', ''),
    schedulerValue(job || {}, 'WorldEventClass', ''),
    schedulerValue(job || {}, 'CommandTemplate', ''),
    schedulerValue(job || {}, 'Announcement', '')
  ].join(' ').toLowerCase();
}

function schedulerActionSummary(job) {
  const mode = schedulerMode(job || {});
  if (mode === 'Message') return schedulerValue(job, 'Message', '') || 'текст не указан';
  if (mode === 'Airdrop') {
    return `cargo: ${schedulerValue(job, 'PointGroup', '') || 'точки не указаны'}`;
  }
  if (mode === 'WorldEvent') {
    return `${schedulerValue(job, 'WorldEventClass', '') || 'класс не указан'} · ${schedulerValue(job, 'PointGroup', '') || 'точки не указаны'}`;
  }
  if (mode === 'SpawnItems') {
    return `${schedulerValue(job, 'ItemSet', '') || 'набор не указан'} · лут в: ${schedulerValue(job, 'PointGroup', '') || 'точки не указаны'}`;
  }
  return schedulerValue(job, 'CommandTemplate', '') || 'команда не указана';
}





function renderSchedulerJobsPanel(arrayKey, rows) {
  const jobs = Array.isArray(rows) ? rows : [];
  if (!Number.isInteger(state.schedulerJobEditIndex) || !jobs[state.schedulerJobEditIndex]) finishSchedulerJobEditor();
  const search = String(state.schedulerJobSearch || '').trim();
  const q = search.toLowerCase();
  let visible = 0;
  const cards = jobs.map((job, index) => {
    const enabled = schedulerValue(job || {}, 'Enabled', true) !== false;
    const mode = schedulerMode(job || {});
    const meta = schedulerModeMeta[mode] || schedulerModeMeta.Command;
    const searchText = schedulerJobSearchText(job || {}, index);
    const matches = !q || searchText.includes(q);
    if (matches) visible += 1;
    return `<article class="scheduler-job-card-v2 wargm-rule-card ${state.schedulerJobEditIndex === index ? 'active' : ''}" data-scheduler-job-card="true" data-scheduler-job-search-text="${escapeAttr(searchText)}" ${matches ? '' : 'hidden'}>
      <div class="wargm-rule-card-main">
        <div>
          <b>${escapeHtml(schedulerJobTitle(job || {}, index))}</b>
          <span class="wargm-rule-card-status ${enabled ? 'on' : 'off'}">${enabled ? 'включено' : 'выключено'}</span>
        </div>
        <span>${escapeHtml(schedulerReadableSummary(job || {}))}</span>
      </div>
      <div class="wargm-rule-card-meta">
        <span>${escapeHtml(meta.label)}</span>
        <span>${escapeHtml(schedulerActionSummary(job || {}))}</span>
      </div>
      <div class="wargm-rule-card-actions">
        <button type="button" class="mini-action primary" data-scheduler-job-open="${index}">Настроить</button>
        <button type="button" class="mini-action" data-scheduler-job-run="${index}">Запустить</button>
        <button type="button" class="mini-action danger" data-array-remove="${escapeAttr(arrayKey)}" data-array-index="${index}">Удалить</button>
      </div>
    </article>`;
  }).join('');
  return `<div class="field wide array-editor scheduler-jobs-panel">
    <div class="array-title">
      <div>
        <label>Задачи планировщика</label>
        <p>Список занимает всю рабочую область. Настройка открывается отдельным окном, как в Wargm.</p>
      </div>
      <button type="button" class="mini-action" data-array-add="${escapeAttr(arrayKey)}">Добавить задание</button>
    </div>
    <div class="wargm-rules-toolbar scheduler-jobs-toolbar">
      <input class="wargm-rule-search" data-scheduler-job-search placeholder="Поиск задачи: название, команда, точка, набор" value="${escapeAttr(search)}" />
      <span class="wargm-rule-search-count" data-scheduler-job-search-count>${visible} / ${jobs.length}</span>
    </div>
    <div class="wargm-rule-list scheduler-job-list-v2">
      ${cards}
      <div class="muted-line scheduler-job-search-empty" data-scheduler-job-search-empty ${visible ? 'hidden' : ''}>Задачи не найдены.</div>
    </div>
  </div>`;
}

function clearSchedulerJobPortal() {
  document.querySelectorAll('[data-scheduler-job-portal="true"]').forEach(node => node.remove());
}

function discardNewSchedulerJobIfNeeded() {
  if (!state.schedulerJobEditIsNew || !state.moduleDraft) return false;
  const index = state.schedulerJobEditIndex;
  const jobsKey = schedulerArrayKey(state.moduleDraft || {}, 'Jobs', 'Jobs');
  const jobs = Array.isArray(state.moduleDraft[jobsKey]) ? state.moduleDraft[jobsKey] : null;
  if (!Number.isInteger(index) || !jobs || !jobs[index]) return false;
  jobs.splice(index, 1);
  setModuleDraftText();
  return true;
}

function closeSchedulerJobEditor() {
  discardNewSchedulerJobIfNeeded();
  state.schedulerJobEditIndex = null;
  state.schedulerJobEditIsNew = false;
}

function finishSchedulerJobEditor() {
  state.schedulerJobEditIndex = null;
  state.schedulerJobEditIsNew = false;
}

function openSchedulerJobEditor(index, isNew = false) {
  state.schedulerJobEditIndex = Number(index);
  state.schedulerJobEditIsNew = isNew === true;
}

function renderSchedulerJobPortal() {
  clearSchedulerJobPortal();
  if (String(state.selectedModule || '').toLowerCase() !== 'scheduled-events') return;
  const config = state.moduleDraft || {};
  const jobsKey = schedulerArrayKey(config, 'Jobs', 'Jobs');
  const jobs = Array.isArray(config[jobsKey]) ? config[jobsKey] : [];
  if (!Number.isInteger(state.schedulerJobEditIndex) || !jobs[state.schedulerJobEditIndex]) return;
  const holder = document.createElement('div');
  holder.innerHTML = renderSchedulerJobModal(jobsKey, state.schedulerJobEditIndex, jobs[state.schedulerJobEditIndex]);
  const modal = holder.firstElementChild;
  if (!modal) return;
  modal.dataset.schedulerJobPortal = 'true';
  prepareModulePortalFeedback(modal);
  document.body.appendChild(modal);
}

function renderSchedulerResourceRows(arrayKey, rows, labels, emptyText) {
  const list = Array.isArray(rows) ? rows : [];
  if (!list.length) return `<div class="muted-line">${escapeHtml(emptyText)}</div>`;
  return list.map((row, index) => `<div class="scheduler-resource-row scheduler-resource-row-simple">
    <div class="scheduler-resource-fields ${arrayKey.toLowerCase() === 'itemsets' ? 'itemset' : ''}">
      ${labels.map(([field, label, kind]) => renderArrayInput(arrayKey, index, field, label, kind, null, row || {})).join('')}
    </div>
    <button type="button" class="mini-action danger" data-array-remove="${escapeAttr(arrayKey)}" data-array-index="${index}">Удалить</button>
  </div>`).join('');
}

function renderSchedulerResourcesPanel(config) {
  const pointsKey = schedulerArrayKey(config, 'Points', 'Points');
  const itemSetsKey = schedulerArrayKey(config, 'ItemSets', 'ItemSets');
  const points = Array.isArray(config && config[pointsKey]) ? config[pointsKey] : [];
  const itemSets = Array.isArray(config && config[itemSetsKey]) ? config[itemSetsKey] : [];
  const pointRows = renderSchedulerResourceRows(pointsKey, points, [
    ['Name', 'Название', 'text'],
    ['Group', 'Группа', 'text'],
    ['X', 'X', 'number'],
    ['Y', 'Y', 'number'],
    ['Z', 'Z', 'number'],
    ['Radius', 'Радиус', 'number']
  ], 'Точек пока нет. Добавь точку для cargo drop или спавна набора.');
  const setRows = renderSchedulerResourceRows(itemSetsKey, itemSets, [
    ['Name', 'Название', 'text'],
    ['Weight', 'Вес выбора', 'number'],
    ['ItemsText', 'Предметы: ItemId|Кол-во;...', 'textarea']
  ], 'Наборов пока нет. Добавь набор для режима “Лут в точку”.');
  return `<div class="scheduler-resources-page">
    <section class="setting-group card">
      <div class="scheduler-resource-head">
        <div><h3><span class="icon">1</span> Точки карты</h3><p>Группа связывает задание с точками. Радиус даёт случайный разброс в этой зоне.</p></div>
        <button type="button" class="mini-action" data-array-add="${escapeAttr(pointsKey)}">Добавить точку</button>
      </div>
      ${pointRows}
    </section>
    <section class="setting-group card">
      <div class="scheduler-resource-head">
        <div><h3><span class="icon">2</span> Наборы предметов</h3><p>Формат строки: ItemId|Количество;ItemId2|Количество.</p></div>
        <button type="button" class="mini-action" data-array-add="${escapeAttr(itemSetsKey)}">Добавить набор</button>
      </div>
      ${setRows}
    </section>
  </div>`;
}



function updateSchedulerJobSearchFilter() {
  const input = els.moduleFields && els.moduleFields.querySelector('[data-scheduler-job-search]');
  if (!input) return;
  const query = String(input.value || '').trim();
  const q = query.toLowerCase();
  state.schedulerJobSearch = query;
  let visible = 0;
  let total = 0;
  els.moduleFields.querySelectorAll('[data-scheduler-job-card]').forEach(card => {
    total += 1;
    const match = !q || String(card.dataset.schedulerJobSearchText || '').includes(q);
    card.hidden = !match;
    if (match) visible += 1;
  });
  const count = els.moduleFields.querySelector('[data-scheduler-job-search-count]');
  if (count) count.textContent = `${visible} / ${total}`;
  const empty = els.moduleFields.querySelector('[data-scheduler-job-search-empty]');
  if (empty) empty.hidden = visible > 0;
}

let schedulerRunPending = false;
async function runSchedulerJobOnce(index) {
  if (schedulerRunPending) return;
  schedulerRunPending = true;
  try {
    await showActionResult(els.quickResult, async () => {
      await saveSelectedModule();
      const request = {index, force: true, requestId: schedulerRequestId()};
      const unknown = 'Результат запуска неизвестен. Не повторяйте запуск. Проверьте журнал и результат в игре.';
      let result;
      try {
        result = await api('/api/scheduled-events/run?index=' + encodeURIComponent(index),
          {method: 'POST', body: JSON.stringify(request)});
      } catch (error) {
        const receipt = error.commandResult;
        const outcome = receipt?.bridgeReceipt?.outcome || receipt?.outcome;
        const rejected = ['not_dispatched', 'remote_rejected'].includes(outcome);
        const lost = error.name === 'AbortError' || error instanceof TypeError ||
          error.httpStatus === 408 || error.httpStatus >= 500;
        if (outcome !== 'uncertain' && (rejected || !lost)) throw error;
        result = {outcome: 'uncertain',
          operationId: receipt?.bridgeReceipt?.operationId || receipt?.operationId || receipt?.requestId};
      }
      const receipts = [result, result?.bridgeReceipt].filter(row => row && typeof row === 'object');
      const operation = result?.operationId || result?.bridgeReceipt?.operationId || result?.requestId;
      const id = operation ? ' ID операции: ' + operation : '';
      if (receipts.some(row => row.outcome === 'uncertain')) return unknown + id;
      const rejected = receipts.find(row => row.ok === false || row.success === false || row.error ||
        ['not_dispatched', 'remote_rejected'].includes(row.outcome));
      if (rejected) {
        throw new Error((rejected.error || rejected.message || 'Сервер отклонил запуск задания.') + id);
      }
      const accepted = receipts.some(row => row.queued === true ||
        ['transport_completed', 'transport_confirmed', 'confirmed'].includes(row.outcome) ||
        (row.ok === true && !row.outcome && row.queued === undefined && row.gameplayOutcome === 'unverified'));
      return (accepted ? 'Запрос передан игре. Результат в игре не подтверждён. Не повторяйте запуск.' : unknown) + id;
    }, true);
  } finally {
    schedulerRunPending = false;
  }
}

function schedulerRequestId() {
  // Native panels also run over plain HTTP, where randomUUID may be unavailable.
  return globalThis.crypto?.randomUUID?.() || ('sched-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2));
}

function normalizeSchedulerConfigForSave(config) {
  const clone = JSON.parse(JSON.stringify(config || {}));
  const pollKey = Object.keys(clone).find(key => key.toLowerCase() === 'pollintervalms') || 'PollIntervalMs';
  const runsKey = Object.keys(clone).find(key => key.toLowerCase() === 'maxrunspertick') || 'MaxRunsPerTick';
  clone[pollKey] = Math.min(Math.max(Number(clone[pollKey] || 15000), 5000), 600000);
  clone[runsKey] = Math.min(Math.max(Number(clone[runsKey] || 1), 1), 10);
  const normalizeCargoDropTemplate = value => {
    const raw = String(value || '');
    const key = raw.trim().replace(/^#\s*/, '').replace(/\s+/g, ' ').toLowerCase();
    if (key === 'scheduleworldevent cargodrop {x} {y} {z}' || key === 'scheduleworldevent bp_cargodropevent {x} {y} {z}') {
      return 'ScheduleWorldEvent BP_CargoDropEvent X={X} Y={Y} Z={Z}';
    }
    return value;
  };
  const jobsKey = schedulerArrayKey(clone, 'Jobs', 'Jobs');
  if (Array.isArray(clone[jobsKey])) {
    const ids = new Set();
    clone[jobsKey].forEach(job => {
      if (!job || typeof job !== 'object') return;
      job.Id = String(job.Id || job.id || schedulerRequestId());
      if (job.Id.length > 100 || ids.has(job.Id)) throw new Error('У заданий должны быть разные Id длиной до 100 символов.');
      ids.add(job.Id);
      if (!schedulerValue(job, 'Name', '')) job.Name = 'Задание';
      const normalizedMode = schedulerMode(job);
      job.Mode = normalizedMode;
      if (normalizedMode === 'Message') {
        const message = String(schedulerValue(job, 'Message', '')).trim();
        if (!message || /[\r\n]/.test(message) || new TextEncoder().encode(message).length > 220)
          throw new Error(`«${job.Name}»: введите одну строку сообщения до 220 байт UTF-8.`);
        job.Message = message;
      }
      const intervalKey = Object.keys(job).find(key => key.toLowerCase() === 'intervalminutes') || 'IntervalMinutes';
      const interval = Number(job[intervalKey] ?? 60);
      if (!Number.isInteger(interval) || interval < 1 || interval > 525600)
        throw new Error(`«${job.Name}»: интервал — целое число минут от 1 до 525600.`);
      job[intervalKey] = interval;
      const timesKey = Object.keys(job).find(key => key.toLowerCase() === 'scheduletimes') || 'ScheduleTimes';
      const times = String(job[timesKey] || '').trim();
      if (times && times.split(',').some(value => !/^([01]\d|2[0-3]):[0-5]\d$/.test(value.trim())))
        throw new Error(`«${job.Name}»: время задаётся как ЧЧ:ММ через запятую. Для повтора через интервал оставьте поле времени пустым.`);
      job[timesKey] = times.split(',').map(value => value.trim()).filter(Boolean).join(', ');
      const pointCountKey = Object.keys(job).find(key => key.toLowerCase() === 'pointcount') || 'PointCount';
      job[pointCountKey] = Math.min(Math.max(Number(job[pointCountKey] || 1), 1), 10);
      const maxItemsKey = Object.keys(job).find(key => key.toLowerCase() === 'maxitemsperrun') || 'MaxItemsPerRun';
      job[maxItemsKey] = Math.min(Math.max(Number(job[maxItemsKey] || 30), 1), 300);
      const eventClassKey = Object.keys(job).find(key => key.toLowerCase() === 'worldeventclass' || key.toLowerCase() === 'eventclass') || 'WorldEventClass';
      if (normalizedMode === 'WorldEvent') {
        const eventClass = String(job[eventClassKey] || '').trim();
        job[eventClassKey] = /^[A-Za-z0-9_.-]+$/.test(eventClass) ? eventClass : 'BP_CargoDropEvent';
      }
      const commandKey = Object.keys(job).find(key => key.toLowerCase() === 'commandtemplate') || 'CommandTemplate';
      job[commandKey] = normalizeCargoDropTemplate(job[commandKey]);
      if (normalizedMode === 'WorldEvent' && !String(job[commandKey] || '').trim()) {
        job[commandKey] = 'ScheduleWorldEvent {WorldEventClass} X={X} Y={Y} Z={Z}';
      }
      if (normalizedMode === 'Airdrop' && !String(job[commandKey] || '').trim()) {
        job[commandKey] = 'ScheduleWorldEvent BP_CargoDropEvent X={X} Y={Y} Z={Z}';
      }
    });
  }
  return clone;
}

function renderArrayEditor(key, value, fields) {
  if (String(key).toLowerCase() === 'rules' && isExternalShopModule()) return renderWargmRulesEditor(key, value, fields);
  const rows = Array.isArray(value) ? value : [];
  const body = rows.map((row, index) => `<div class="array-row">
    <div class="array-row-head">
      <b>${escapeHtml(configLabel(key))} #${index + 1}</b>
      <button type="button" class="mini-action danger" data-array-remove="${escapeAttr(key)}" data-array-index="${index}">Удалить</button>
    </div>
    <div class="array-grid">
      ${fields.map(([field, label, kind, listId]) => renderArrayInput(key, index, field, label, kind, listId, row || {})).join('')}
    </div>
  </div>`).join('');
  return `<div class="field wide array-editor">
    <div class="array-title">
      <label>${escapeHtml(configLabel(key))}</label>
      <button type="button" class="mini-action" data-array-add="${escapeAttr(key)}">Добавить</button>
    </div>
    ${body || '<div class="muted-line">Пока пусто.</div>'}
  </div>`;
}

function renderPrimitiveArray(key, value) {
  const mode = key === 'WarningMinutesBeforeExpiry' ? 'number-list' : 'line-list';
  const label = escapeHtml(configLabel(key));
  const aria = escapeAttr(configLabel(key));
  const rows = Array.isArray(value) ? value : [];
  const lossless = mode === 'number-list'
    ? rows.every(item => typeof item === 'number' && Number.isFinite(item))
    : rows.every(item => typeof item === 'string' && item.length > 0 && item.trim() === item && !/[\r\n,]/.test(item));
  if (!lossless) return `<div class="field wide"><label>${label}</label><textarea data-config-key="${escapeAttr(key)}" data-config-mode="json" spellcheck="false" aria-label="${aria}">${escapeHtml(JSON.stringify(rows, null, 2))}</textarea></div>`;
  const text = Array.isArray(value) ? value.join(mode === 'number-list' ? ', ' : '\n') : '';
  return `<div class="field wide"><label>${label}</label><textarea data-config-key="${escapeAttr(key)}" data-config-mode="${mode}" aria-label="${aria}">${escapeHtml(text)}</textarea></div>`;
}

function renderObjectEditor(key, value) {
  const object = value && typeof value === 'object' ? value : {};
  if (Object.values(object).every(v => typeof v === 'number')) {
    const inputs = Object.entries(object).map(([field, fieldValue]) => `<label><span>${escapeHtml(configLabel(field))}</span><input data-object-key="${escapeAttr(key)}" data-object-field="${escapeAttr(field)}" type="number" value="${escapeAttr(fieldValue)}" /></label>`).join('');
    return `<div class="field wide object-editor"><label>${escapeHtml(configLabel(key))}</label><div class="array-grid">${inputs}</div></div>`;
  }
  return `<div class="field wide"><label>${escapeHtml(configLabel(key))}</label><textarea data-config-key="${escapeAttr(key)}" data-config-mode="json" spellcheck="false" aria-label="${escapeAttr(configLabel(key))}">${escapeHtml(JSON.stringify(object, null, 2))}</textarea></div>`;
}

// Presentation metadata only. Render the received keys/values without adding
// defaults, coercing types, or treating configured Enabled as runtime health.
// Source-backed presentation only; no config defaults, coercion, or runtime writes.
// Audit evidence: work/module-settings-ux-20260906/field-presentation.json.




function renderConfigSettingRow(key, value) {
  const safeKey = escapeAttr(key);
  const presentation = moduleSettingPresentation(key);
  const label = presentation.label;
  const hint = presentation.hint || (typeof operatorUnitHint === 'function' ? operatorUnitHint(key) : '');
  if (presentation.choices && typeof value === 'string') {
    const choices = Object.keys(presentation.choices);
    if (!choices.includes(value)) choices.unshift(value);
    const options = choices.map(option => `<option value="${escapeAttr(option)}"${option === value ? ' selected' : ''}>${escapeHtml(presentation.choices[option] || option)}</option>`).join('');
    return `<div class="setting-row module-setting-row"><div class="setting-label"><label>${escapeHtml(label)}</label><span>${escapeHtml(hint)}</span></div><div class="setting-control"><select data-config-key="${safeKey}" aria-label="${escapeAttr(label)}">${options}</select></div></div>`;
  }
  if (typeof value === 'boolean') {
    return `<div class="setting-row module-setting-row">
      <div class="setting-label"><label>${escapeHtml(label)}</label>${hint ? `<span>${escapeHtml(hint)}</span>` : ''}</div>
      <div class="setting-control">${renderToggleInput(`data-config-key="${safeKey}" aria-label="${escapeAttr(label)}"`, value)}</div>
    </div>`;
  }
  if (typeof value === 'number') {
    return `<div class="setting-row module-setting-row">
      <div class="setting-label"><label>${escapeHtml(label)}</label>${hint ? `<span>${escapeHtml(hint)}</span>` : ''}</div>
      <div class="setting-control"><input data-config-key="${safeKey}" type="number" value="${escapeAttr(value)}" aria-label="${escapeAttr(label)}" /></div>
    </div>`;
  }
  if (typeof value === 'string' && key === 'TransportMode') {
    const choices = ['Webhook', 'BotChannel'];
    if (!choices.includes(value)) choices.unshift(value);
    const options = choices.map(opt => `<option value="${escapeAttr(opt)}" ${value === opt ? 'selected' : ''}>${escapeHtml(opt === 'BotChannel' ? 'Канал бота' : opt)}</option>`).join('');
    return `<div class="setting-row module-setting-row">
      <div class="setting-label"><label>${escapeHtml(label)}</label><span>Способ доставки сообщений в Discord.</span></div>
      <div class="setting-control"><select data-config-key="${safeKey}" aria-label="${escapeAttr(label)}">${options}</select></div>
    </div>`;
  }
  if (typeof value === 'string' && String(key).toLowerCase() === 'description') {
    return `<div class="setting-row module-setting-row tall">
      <div class="setting-label"><label>${escapeHtml(label)}</label>${hint ? `<span>${escapeHtml(hint)}</span>` : ''}</div>
      <div class="setting-control"><textarea data-config-key="${safeKey}" data-config-mode="text" rows="3" aria-label="${escapeAttr(label)}">${escapeHtml(value ?? '')}</textarea></div>
    </div>`;
  }
  if (typeof value === 'string') {
    return `<div class="setting-row module-setting-row">
      <div class="setting-label"><label>${escapeHtml(label)}</label>${hint ? `<span>${escapeHtml(hint)}</span>` : ''}</div>
      <div class="setting-control"><input data-config-key="${safeKey}" value="${escapeAttr(value)}" aria-label="${escapeAttr(label)}" /></div>
    </div>`;
  }
  return `<div class="field wide"><label>${escapeHtml(label)}</label><textarea data-config-key="${safeKey}" spellcheck="false" aria-label="${escapeAttr(label)}">${escapeHtml(JSON.stringify(value, null, 2))}</textarea></div>`;
}

function renderGenericModuleFields(config) {
  const groups = {general:[], timing:[], messages:[], other:[], advanced:[]};
  const complexBlocks = [];
  Object.entries(config || {}).forEach(([key, value]) => {
    if (Array.isArray(value)) {
      if (arrayEditors[key]) complexBlocks.push(renderArrayEditor(key, value, arrayEditors[key]));
      else complexBlocks.push(renderPrimitiveArray(key, value));
      return;
    }
    if (value && typeof value === 'object') {
      complexBlocks.push(renderObjectEditor(key, value));
      return;
    }
    groups[moduleSettingPresentation(key).group].push(renderConfigSettingRow(key, value));
  });
  const titles = {general:'Работа модуля', timing:'Интервалы', messages:'Сообщения', other:'Другие параметры', advanced:'Совместимость и подключение'};
  const basic = Object.entries(groups).filter(([,rows]) => rows.length).map(([group,rows]) => {
    const body = `<div class="setting-list">${rows.join('')}</div>`;
    return group === 'advanced'
      ? `<details class="setting-group card module-basic-settings module-advanced-settings"><summary>${titles[group]}</summary><p class="module-settings-help">Расширенные параметры. Изменяйте только при подтверждённой необходимости.</p>${body}</details>`
      : `<section class="setting-group card module-basic-settings"><h3>${titles[group]}</h3>${body}</section>`;
  }).join('');
  const complex = complexBlocks.length ? `<div class="module-complex-settings">${complexBlocks.join('')}</div>` : '';
  const note = '';
  return `<div class="module-settings-view module-grouped-settings">${note}${basic}${complex}</div>`;
}

function renderWargmModuleFields(config) {
  const shopName = selectedShopModuleName();
  const primitiveRows = [];
  const complexBlocks = [];
  let rulesKey = 'Rules';
  let rulesValue = [];
  Object.entries(config || {}).forEach(([key, value]) => {
    if (String(key).toLowerCase() === 'rules') {
      rulesKey = key;
      rulesValue = Array.isArray(value) ? value : [];
      return;
    }
    if (Array.isArray(value)) {
      if (arrayEditors[key]) complexBlocks.push(renderArrayEditor(key, value, arrayEditors[key]));
      else complexBlocks.push(renderPrimitiveArray(key, value));
      return;
    }
    if (value && typeof value === 'object') {
      complexBlocks.push(renderObjectEditor(key, value));
      return;
    }
    if (/^(apikey|secretkey)$/i.test(key) && typeof value === 'string') {
      const label = String(key).toLowerCase() === 'apikey' ? 'Ключ WarGM' : 'Ключ GameStores';
      primitiveRows.push(`<div class="setting-row module-setting-row">
        <div class="setting-label"><label>${label}</label><span>Хранится на игровом сервере. Доступ к файлам сервера даёт доступ к ключу.</span></div>
        <div class="setting-control"><input type="password" autocomplete="off" spellcheck="false"
          data-config-key="${escapeAttr(key)}" value="${escapeAttr(value)}" aria-label="${label}"/></div>
      </div>`);
      return;
    }
    primitiveRows.push(renderConfigSettingRow(key, value));
  });
  const active = state.wargmConfigTab === 'products' ? 'products' : 'settings';
  const settings = `<section class="setting-group card module-basic-settings">
    <h3><span class="icon">⚙</span> Основные настройки</h3>
    <p class="module-settings-help">Ключ и правила выдачи сохраните в этой панели. Заказы обрабатывает игровой сервер, пока он запущен. После настройки мастер можно закрыть.</p>\n    <div class="setting-list">${primitiveRows.join('') || '<div class="muted-line">Основных параметров пока нет.</div>'}</div>
  </section>
  ${complexBlocks.length ? `<div class="module-complex-settings">${complexBlocks.join('')}</div>` : ''}`;
  return `<div class="module-settings-view wargm-module-view">
    <div class="wargm-module-tabs" role="tablist" aria-label="Настройки ${escapeAttr(shopName)}">
      <button type="button" class="tab wargm-module-tab ${active === 'settings' ? 'active' : ''}" data-wargm-config-tab="settings" role="tab" aria-selected="${active === 'settings'}">Основные настройки</button>
      <button type="button" class="tab wargm-module-tab ${active === 'products' ? 'active' : ''}" data-wargm-config-tab="products" role="tab" aria-selected="${active === 'products'}">Товары <span>${Array.isArray(rulesValue) ? rulesValue.length : 0}</span></button>
    </div>
    <div class="wargm-module-tab-panel" data-wargm-config-panel="settings" ${active === 'settings' ? '' : 'hidden'}>${settings}</div>
    <div class="wargm-module-tab-panel wargm-products-panel" data-wargm-config-panel="products" ${active === 'products' ? '' : 'hidden'}>${renderWargmRulesEditor(rulesKey, rulesValue)}</div>
  </div>`;
}

const simpleModuleProfiles = {
  'mine-protection': {
    key: 'mine-protection', noItems: true, listTitle: 'Контроль установки мин',
    settingsFields: [
      ['enabled', 'Включено в конфигурации', 'checkbox'],
      ['action', 'Действие после предупреждений', 'select:warn|teleport_to_mine'],
      ['warningsBeforeAction', 'Предупреждений до действия', 'number'],
      ['watchedTypes', 'Какие мины и ловушки проверять', 'mine-types'],
      ['exemptSteamIds', 'Исключения: SteamID64 игроков', 'line-list'],
      ['requireOnline', 'Требовать присутствие игрока онлайн', 'checkbox'],
      ['pollSeconds', 'Интервал проверки, с', 'number'],
      ['marginMeters', 'Допуск за границей флага, м', 'number'],
      ['channel', 'Канал уведомлений', 'select:local|global|squad|admin|server'],
      ['warnMessage', 'Текст предупреждения', 'text'],
      ['message', 'Сообщение при действии', 'text']
    ]
  },
  'player-stats': {
    key: 'player-stats',
    noItems: true,
    listTitle: 'Команда /stats',
    settingsFields: [
      ['Name', 'Название', 'text'],
      ['Description', 'Описание', 'text'],
      ['Enabled', 'Включено', 'checkbox'],
      ['LineDelayMs', 'Пауза между строками, мс', 'number'],
      ['CommandCooldownSeconds', 'Пауза между командами, с', 'number'],
      ['PlaytimePollIntervalMs', 'Интервал учёта времени, мс', 'number'],
      ['MaxPlaytimeGapSeconds', 'Максимальный разрыв учёта, сек', 'number'],
      ['VipDiscordUrl', 'Ссылка Discord для VIP', 'text']
    ]
  },
  'welcome-pack': {
    key: 'welcome-pack',
    arrayKey: 'Items',
    itemsTab: 'Товары',
    listTitle: 'Предметы стартового набора',
    addLabel: 'Добавить предмет',
    modalKicker: 'Настройка предмета',
    modalSave: 'Сохранить предмет',
    emptyText: 'В стартовом наборе пока нет предметов.',
    searchPlaceholder: 'Поиск предмета: ID или количество',
    itemTitle: row => getNestedValue(row || {}, 'ItemId') || getNestedValue(row || {}, 'itemId') || 'Предмет без ID',
    itemSummary: row => starterStackSummary(row),
    get fields() { return [arrayEditors.Items[0], ['Quantity', starterStackText(0), 'number'], ['StackCount', starterStackText(1), 'number']]; },
    extraArrays: [{
      tab: 'vehicles',
      arrayKey: 'RentalVehicles',
      itemsTab: 'Транспорт 24ч',
      listTitle: 'Бесплатный транспорт стартпака',
      addLabel: 'Добавить транспорт',
      modalKicker: 'Настройка транспорта стартпака',
      modalSave: 'Сохранить транспорт',
      emptyText: 'Транспорт стартпака пока не настроен.',
      searchPlaceholder: 'Поиск транспорта: ID, название, штраф',
      cardMode: 'vehicle',
      itemTitle: row => getNestedValue(row || {}, 'DisplayName') || getNestedValue(row || {}, 'displayName') || getNestedValue(row || {}, 'AssetName') || getNestedValue(row || {}, 'assetName') || 'Транспорт без названия',
      itemSummary: row => {
        const asset = getNestedValue(row || {}, 'AssetName') || getNestedValue(row || {}, 'assetName') || '-';
        const minutes = Number(getNestedValue(row || {}, 'Minutes') || getNestedValue(row || {}, 'minutes') || 1440);
        const penalty = Number(getNestedValue(row || {}, 'MissingVehiclePenalty') || getNestedValue(row || {}, 'missingVehiclePenalty') || 0);
        return `${asset} · ${minutes} мин · штраф ${penalty}`;
      },
      fields: arrayEditors.WelcomeVehicles
    }],
    vipArrayKey: 'VipItems',
    vipItemsTab: 'VIP товары',
    vipListTitle: 'VIP предметы стартового набора',
    vipAddLabel: 'Добавить VIP предмет',
    vipModalKicker: 'Настройка VIP предмета',
    vipModalSave: 'Сохранить VIP предмет',
    vipEmptyText: 'VIP предметов в стартовом наборе пока нет.',
    vipSearchPlaceholder: 'Поиск VIP предмета: ID или количество',
    vipSettingsKey: 'VipSettings',
    vipSettingsTitle: 'Настройки VIP стартпака',
    vipSettingsSubtitle: 'Кому добавлять VIP-предметы и какие бонусы начислять вместе со стартовым набором.',
    vipSettingsFields: [
      ['Enabled', 'Включить VIP бонусы', 'checkbox'],
      ['RequiredPermission', 'VIP право', 'text'],
      ['CooldownHours', 'VIP кулдаун, ч', 'number'],
      ['MoneyAmount', 'Деньги', 'number'],
      ['GoldAmount', 'Золото', 'number'],
      ['FameAmount', 'Слава', 'number'],
      ['SuccessMessage', 'VIP сообщение', 'text']
    ],
    settingsFields: [
      ['Enabled', 'Включено', 'checkbox'],
      ['RequiredPermission', 'Требуемое право', 'text'],
      ['CooldownHours', 'Пауза между получениями, ч', 'number'],
      ['SerializeClaimsGlobally', 'Глобальная блокировка выдачи', 'checkbox'],
      ['InterItemDelayMs', 'Пауза между предметами, мс', 'number'],
      ['RentalVehicleMinutes', 'Транспорт стартпака, мин', 'number'],
      ['RentalVehicleSalePenalty', 'Штраф за продажу транспорта', 'number'],
      ['SuccessMessage', 'Сообщение при успехе', 'text']
    ]
  },
  'daily-pack': {
    key: 'daily-pack',
    arrayKey: 'Items',
    itemsTab: 'Товары',
    listTitle: 'Предметы ежедневного набора',
    addLabel: 'Добавить предмет',
    modalKicker: 'Настройка предмета',
    modalSave: 'Сохранить предмет',
    emptyText: 'В ежедневном наборе пока нет предметов.',
    searchPlaceholder: 'Поиск предмета: ID или количество',
    itemTitle: row => getNestedValue(row || {}, 'ItemId') || getNestedValue(row || {}, 'itemId') || 'Предмет без ID',
    itemSummary: row => `кол-во: ${getNestedValue(row || {}, 'Quantity') || getNestedValue(row || {}, 'quantity') || 1}`,
    fields: arrayEditors.Items,
    vipArrayKey: 'VipItems',
    vipItemsTab: 'VIP товары',
    vipListTitle: 'VIP предметы ежедневного набора',
    vipAddLabel: 'Добавить VIP предмет',
    vipModalKicker: 'Настройка VIP предмета',
    vipModalSave: 'Сохранить VIP предмет',
    vipEmptyText: 'VIP предметов в ежедневном наборе пока нет.',
    vipSearchPlaceholder: 'Поиск VIP предмета: ID или количество',
    vipSettingsKey: 'VipSettings',
    vipSettingsTitle: 'Настройки VIP дейлипака',
    vipSettingsSubtitle: 'VIP может иметь отдельный кулдаун, дополнительные предметы и денежные бонусы.',
    vipSettingsFields: [
      ['Enabled', 'Включить VIP бонусы', 'checkbox'],
      ['RequiredPermission', 'VIP право', 'text'],
      ['CooldownHours', 'VIP кулдаун, ч', 'number'],
      ['MoneyAmount', 'Деньги', 'number'],
      ['GoldAmount', 'Золото', 'number'],
      ['FameAmount', 'Слава', 'number'],
      ['SuccessMessage', 'VIP сообщение', 'text']
    ],
    settingsFields: [
      ['Name', 'Название', 'text'],
      ['Description', 'Описание', 'text'],
      ['Enabled', 'Включено', 'checkbox'],
      ['CooldownHours', 'Пауза между получениями, ч', 'number'],
      ['RequiredPermission', 'Требуемое право', 'text'],
      ['SuccessMessage', 'Сообщение при успехе', 'text']
    ]
  },
  'battlepass': {
    key: 'battlepass',
    arrayKey: 'Rewards',
    itemsTab: 'Дни',
    listTitle: 'Обычные награды Battlepass',
    addLabel: 'Добавить день',
    modalKicker: 'Настройка дня Battlepass',
    modalSave: 'Сохранить день',
    emptyText: 'Награды Battlepass пока не настроены.',
    searchPlaceholder: 'Поиск дня: номер, предмет, сумма',
    cardMode: 'battlepass-reward',
    cardPrefix: 'День',
    itemTitle: row => `День ${getNestedValue(row || {}, 'Day') || getNestedValue(row || {}, 'day') || '-'}`,
    itemSummary: row => {
      const money = Number(getNestedValue(row || {}, 'MoneyAmount') || getNestedValue(row || {}, 'moneyAmount') || 0);
      const gold = Number(getNestedValue(row || {}, 'GoldAmount') || getNestedValue(row || {}, 'goldAmount') || 0);
      const fame = Number(getNestedValue(row || {}, 'FameAmount') || getNestedValue(row || {}, 'fameAmount') || 0);
      const items = getNestedValue(row || {}, 'ItemsText') || getNestedValue(row || {}, 'itemsText') || '';
      return `$${money} · золото ${gold} · слава ${fame} · ${battlepassItemsSummary(items)}`;
    },
    fields: arrayEditors.BattlepassRewards,
    vipArrayKey: 'VipRewards',
    vipItemsTab: 'VIP дни',
    vipListTitle: 'VIP награды Battlepass',
    vipAddLabel: 'Добавить VIP день',
    vipModalKicker: 'Настройка VIP дня Battlepass',
    vipModalSave: 'Сохранить VIP день',
    vipEmptyText: 'VIP награды Battlepass пока не настроены.',
    vipSearchPlaceholder: 'Поиск VIP дня: номер, предмет, сумма',
    vipFields: arrayEditors.BattlepassRewards,
    vipSettingsKey: 'VipSettings',
    vipSettingsTitle: 'Настройки VIP Battlepass',
    vipSettingsSubtitle: 'VIP-дни настраиваются отдельной линейкой и применяются только к активным VIP-игрокам. Обычная линейка остаётся отдельной.',
    vipSettingsFields: [
      ['Enabled', 'Включить VIP Battlepass', 'checkbox'],
      ['RequiredPermission', 'VIP право', 'text'],
      ['SuccessMessage', 'VIP сообщение', 'text']
    ],
    settingsFields: [
      ['Name', 'Название', 'text'],
      ['Description', 'Описание', 'text'],
      ['Enabled', 'Включено', 'checkbox'],
      ['MaxDays', 'Максимум дней', 'number'],
      ['DelayAfterJoinSeconds', 'Задержка после входа, сек', 'number'],
      ['PollIntervalMs', 'Интервал проверки, мс', 'number'],
      ['RetryWindowSeconds', 'Окно повторов, сек', 'number'],
      ['InterItemDelayMs', 'Пауза между предметами, мс', 'number'],
      ['RequiredPermission', 'Требуемое право', 'text'],
      ['SuccessMessage', 'Сообщение при успехе', 'text']
    ]
  },
  'vip-system': {
    key: 'vip-system',
    arrayKey: 'Members',
    itemsTab: 'Игроки',
    listTitle: 'VIP игроки',
    addLabel: 'Добавить VIP',
    modalKicker: 'Настройка VIP',
    modalSave: 'Сохранить VIP',
    emptyText: 'VIP-игроков пока нет. Добавь SteamID и дату окончания.',
    searchPlaceholder: 'Поиск VIP: SteamID, ник, уровень',
    itemTitle: row => getNestedValue(row || {}, 'Name') || getNestedValue(row || {}, 'name') || getNestedValue(row || {}, 'SteamId') || getNestedValue(row || {}, 'steamId') || 'VIP без SteamID',
    itemSummary: row => {
      const steam = getNestedValue(row || {}, 'SteamId') || getNestedValue(row || {}, 'steamId') || 'SteamID не указан';
      const tier = getNestedValue(row || {}, 'Tier') || getNestedValue(row || {}, 'tier') || 'vip';
      const expiresRaw = getNestedValue(row || {}, 'ExpiresAtUtc') || getNestedValue(row || {}, 'expiresAtUtc') || getNestedValue(row || {}, 'ExpiresAt') || getNestedValue(row || {}, 'expiresAt');
      const expires = expiresRaw ? formatShortDateTime(expiresRaw) : 'срок не указан';
      return `${steam} / ${tier} / до ${expires}`;
    },
    fields: arrayEditors.Members,
    settingsFields: [
      ['Enabled', 'Включить VIP систему', 'checkbox'],
      ['DefaultTier', 'Уровень VIP по умолчанию', 'text'],
      ['DefaultDurationDays', 'Срок VIP по умолчанию, дней', 'number'],
      ['ExtendExisting', 'Продлевать текущий VIP', 'checkbox'],
      ['BasePermissions', 'Базовые права VIP', 'line-list'],
      ['Features.HomeSystem.Enabled', 'VIP дома включены', 'checkbox'],
      ['Features.HomeSystem.MaxHomes', 'Лимит домов VIP', 'number'],
      ['Features.WelcomePack.Enabled', 'VIP бонус стартпака', 'checkbox'],
      ['Features.DailyPack.Enabled', 'VIP бонус дейлипака', 'checkbox'],
      ['Features.DailyPack.CooldownHours', 'VIP кулдаун дейлипака, ч', 'number'],
      ['Features.Battlepass.Enabled', 'VIP Battlepass', 'checkbox'],
      ['Features.SectorScan.Enabled', 'VIP скан сектора', 'checkbox'],
      ['Features.SectorScan.Free', 'VIP скан бесплатно', 'checkbox'],
      ['Features.SectorScan.CooldownSeconds', 'VIP кулдаун скана, сек', 'number'],
      ['Features.VehicleRental.Enabled', 'VIP аренда транспорта', 'checkbox'],
      ['Features.VehicleRental.DiscountPercent', 'VIP скидка аренды, %', 'number'],
      ['Features.VehicleRental.DefaultMinutes', 'VIP аренда по умолчанию, мин', 'number'],
      ['Features.VehicleRental.MaxMinutes', 'VIP максимум аренды, мин', 'number'],
      ['Features.VehicleRental.SpawnCooldownSeconds', 'VIP кулдаун транспорта, сек', 'number'],
      ['Wargm.Enabled', 'VIP выдача через Wargm', 'checkbox'],
      ['Wargm.DefaultDurationDays', 'Wargm VIP дней по умолчанию', 'number'],
      ['Wargm.SuccessMessage', 'Сообщение Wargm VIP', 'text']
    ]
  },
  'fast-travel': {
    key: 'fast-travel',
    arrayKey: 'Outposts',
    itemsTab: 'Маршруты',
    listTitle: 'Маршруты быстрого перемещения',
    addLabel: 'Добавить маршрут',
    modalKicker: 'Настройка маршрута',
    modalSave: 'Сохранить маршрут',
    emptyText: 'Маршрутов пока нет.',
    searchPlaceholder: 'Поиск маршрута: название, команда, координаты',
    itemTitle: row => getNestedValue(row || {}, 'DisplayName') || getNestedValue(row || {}, 'displayName') || getNestedValue(row || {}, 'CommandAlias') || 'Маршрут без названия',
    itemSummary: row => {
      const alias = getNestedValue(row || {}, 'CommandAlias') || getNestedValue(row || {}, 'commandAlias') || '-';
      const price = getNestedValue(row || {}, 'Price') || getNestedValue(row || {}, 'price') || 0;
      const positions = getNestedValue(row || {}, 'Positions');
      const count = getNestedValue(row || {}, 'SelectionMode') === 'random' && Array.isArray(positions) ? positions.length : 1;
      const word = count % 100 >= 11 && count % 100 <= 14 ? 'точек' : count % 10 === 1 ? 'точка' : count % 10 >= 2 && count % 10 <= 4 ? 'точки' : 'точек';
      return `/travel ${alias} · ${count} ${word} · ${Number(price)>0?'цена: '+price:'общий тариф'}`;
    },
    fields: arrayEditors.Outposts,
    settingsFields: [
      ['Enabled', 'Включено', 'checkbox'],
      ['FixedFare', 'Фиксированная цена, если маршрут без своей цены', 'number'],
      ['RatePerMeter', 'Цена за 100 метров', 'number'],
      ['TransferCooldownMinutes', 'Пауза между перемещениями, мин', 'number'],
      ['TeleportDelaySeconds', 'Задержка телепорта, сек', 'number'],
      ['CancelMoveDistance', 'Отмена при движении, см', 'number'],
      ['SuccessArrivalDistance', 'Радиус подтверждения прибытия, см', 'number'],
      ['MinArrivalZ', 'Безопасная высота прибытия Z', 'number']
    ]
  },
  'vehicle-rental': {
    key: 'vehicle-rental',
    arrayKey: 'Vehicles',
    itemsTab: 'Транспорт',
    listTitle: 'Транспорт для аренды',
    addLabel: 'Добавить транспорт',
    modalKicker: 'Настройка аренды',
    modalSave: 'Сохранить транспорт',
    emptyText: 'Транспорт для аренды пока не настроен.',
    searchPlaceholder: 'Поиск транспорта: команда, название, ID, цена',
    itemTitle: row => getNestedValue(row || {}, 'DisplayName') || getNestedValue(row || {}, 'displayName') || getNestedValue(row || {}, 'AssetName') || getNestedValue(row || {}, 'assetName') || 'Транспорт без названия',
    itemSummary: row => {
      const alias = getNestedValue(row || {}, 'Alias') || getNestedValue(row || {}, 'alias') || '-';
      const price = Number(getNestedValue(row || {}, 'PricePer10Minutes') || getNestedValue(row || {}, 'pricePer10Minutes') || 0);
      const start = Number(getNestedValue(row || {}, 'InitialCharge') || getNestedValue(row || {}, 'initialCharge') || 0);
      const minutes = Number(getNestedValue(row || {}, 'DefaultMinutes') || getNestedValue(row || {}, 'defaultMinutes') || 0);
      return `/${alias} · старт ${start} · ${price}/10 мин · ${minutes} мин`;
    },
    fields: arrayEditors.Vehicles,
    vipArrayKey: 'VipVehicles',
    vipItemsTab: 'VIP аренда',
    vipListTitle: 'VIP транспорт для аренды',
    vipAddLabel: 'Добавить VIP транспорт',
    vipModalKicker: 'Настройка VIP аренды',
    vipModalSave: 'Сохранить VIP транспорт',
    vipEmptyText: 'VIP транспорт пока не настроен. Обычные игроки не увидят эти варианты.',
    vipSearchPlaceholder: 'Поиск VIP транспорта: команда, название, ID, цена',
    vipFields: arrayEditors.Vehicles,
    settingsFields: [
      ['Enabled', 'Включено', 'checkbox'],
      ['DefaultRentalMinutes', 'Время по умолчанию, мин', 'number'],
      ['MinRentalMinutes', 'Минимальная аренда, мин', 'number'],
      ['MaxRentalMinutes', 'Максимальная аренда, мин', 'number'],
      ['ChargePenaltyOnMissingVehicle', 'Штраф за потерю', 'checkbox'],
      ['DefaultMissingVehiclePenalty', 'Штраф по умолчанию', 'number'],
      ['GlobalSpawnCooldownSeconds', 'Пауза между выдачами транспорта на сервере, с', 'number'],
      ['PlayerSpawnCooldownSeconds', 'Пауза для одного игрока, с', 'number'],
      ['WarningMinutesBeforeExpiry', 'За сколько минут предупреждать об окончании', 'number-list'],
      ['EnableRuntimeVehicleReturnDestroy', 'Удалять транспорт при возврате', 'checkbox'],
      ['EnableRuntimeVehicleExpireDestroy', 'Удалять транспорт после окончания аренды', 'checkbox'],
      ['EnableRuntimeVehicleTrackAfterSpawn', 'Отслеживать выданный транспорт', 'checkbox'],
      ['CleanupMaxPerRun', 'Максимум аренд за одну очистку', 'number']
    ]
  },
  'money-transfer': {
    key: 'money-transfer',
    noItems: true,
    listTitle: 'Переводы денег',
    settingsFields: [
      ['Name', 'Название', 'text'],
      ['Description', 'Описание', 'text'],
      ['Enabled', 'Включено', 'checkbox'],
      ['RequiredPermission', 'Требуемое право', 'text'],
      ['Currency', 'Валюта', 'select:Normal|Gold'],
      ['MinAmount', 'Минимальная сумма', 'number'],
      ['MaxAmount', 'Максимальная сумма', 'number'],
      ['DailyLimit', 'Дневной лимит', 'number'],
      ['CooldownSeconds', 'Пауза между использованиями, с', 'number'],
      ['FeePercent', 'Комиссия, %', 'number'],
      ['FeeFixed', 'Фикс. комиссия', 'number'],
      ['RequireBothOnline', 'Оба игрока онлайн', 'checkbox'],
      ['AllowSelfTransfer', 'Разрешить перевод себе', 'checkbox'],
      ['SuccessMessage', 'Сообщение отправителю', 'text'],
      ['ReceivedMessage', 'Сообщение получателю', 'text'],
      ['UsageMessage', 'Подсказка формата', 'text']
    ]
  },
  'raid-alerts': {
    key: 'raid-alerts',
    noItems: true,
    listTitle: 'Оповещение о взломе базы',
    settingsFields: [
      ['Name', 'Название', 'text'],
      ['Description', 'Описание', 'text'],
      ['Enabled', 'Включено', 'checkbox'],
      ['RuntimeValidated', 'Игровая проверка выполнена', 'checkbox', '', 'Включать только после локального теста взлома, приватного сообщения и оплаты. До проверки покупки запрещены.'],
      ['Price7Days', '/allert1: цена за 7 дней', 'number'],
      ['Price14Days', '/allert2: цена за 14 дней', 'number'],
      ['Price30Days', '/allert3: цена за 30 дней', 'number'],
      ['FlagRadiusCm', 'Полусторона зоны флага / радиус, см', 'number', '', 'Должно совпадать с территорией флага на этом сервере; 5000 см = 50 м.'],
      ['FlagZoneShape', 'Форма территории флага', 'select:square|circle'],
      ['CommandCooldownSeconds', 'Защита от повторной покупки, сек', 'number'],
      ['EventMaxAgeSeconds', 'Срок актуальности оповещения, сек', 'number'],
      ['AlertMessage', 'Личное оповещение: русский', 'text'],
      ['AlertMessageEnglish', 'Личное оповещение: английский', 'text']
    ]
  },
  'item-upgrade': {
    key: 'item-upgrade',
    arrayKey: 'Rules',
    itemsTab: 'Апгрейды',
    listTitle: 'Правила апгрейда предметов',
    addLabel: 'Добавить апгрейд',
    modalKicker: 'Настройка апгрейда',
    modalSave: 'Сохранить апгрейд',
    emptyText: 'Апгрейды пока не настроены.',
    searchPlaceholder: 'Поиск апгрейда: команда, предмет, цена',
    itemTitle: row => getNestedValue(row || {}, 'DisplayName') || getNestedValue(row || {}, 'Alias') || getNestedValue(row || {}, 'SourceItemId') || 'Апгрейд без названия',
    itemSummary: row => {
      const source = getNestedValue(row || {}, 'SourceItemId') || '-';
      const result = getNestedValue(row || {}, 'ResultItemId') || '-';
      const money = Number(getNestedValue(row || {}, 'CostMoney') || 0);
      const weight = Number(getNestedValue(row || {}, 'Weight') || getNestedValue(row || {}, 'SpawnWeight') || getNestedValue(row || {}, 'TargetWeight') || 0);
      const health = Number(getNestedValue(row || {}, 'Health') || 0);
      const mods = [weight > 0 ? `вес ${weight} кг` : '', health > 0 ? `HP ${health}%` : ''].filter(Boolean).join(' · ');
      return `${source} -> ${result}${mods ? ` · ${mods}` : ''} · ${money}`;
    },
    fields: arrayEditors.UpgradeRules,
    settingsFields: [
      ['Name', 'Название', 'text'],
      ['Description', 'Описание', 'text'],
      ['Enabled', 'Включено', 'checkbox'],
      ['AllowReplacement', 'Разрешить замену предметов', 'checkbox'],
      ['AllowSameItemId', 'Разрешить тот же ItemID с параметрами', 'checkbox'],
      ['RequiredPermission', 'Требуемое право', 'text'],
      ['CooldownSeconds', 'Пауза между использованиями, с', 'number'],
      ['RequireItemInHands', 'Требовать предмет в руках', 'checkbox'],
      ['SpawnResultNearPlayer', 'Выдавать рядом с игроком', 'checkbox'],
      ['SuccessMessage', 'Сообщение при успехе', 'text']
    ]
  },
  'base-loot-collector': {
    key: 'base-loot-collector',
    arrayKey: 'Rules',
    itemsTab: 'Правила',
    listTitle: 'Правила раскладки лута',
    addLabel: 'Добавить правило',
    modalKicker: 'Настройка правила',
    modalSave: 'Сохранить правило',
    emptyText: 'Правил раскладки пока нет. Без правил лут будет идти в сундук по умолчанию.',
    searchPlaceholder: 'Поиск правила: предмет, сундук, категория',
    itemTitle: row => getNestedValue(row || {}, 'Name') || getNestedValue(row || {}, 'ChestName') || 'Правило без названия',
    itemSummary: row => {
      const mode = lootRuleMatchDetails(row);
      const match = mode.mode === 'exact-item-id' ? (mode.error ? 'проверьте список ID' : `${mode.ids.length} точных ID`) : (mode.error || `фрагменты: ${getNestedValue(row || {}, 'MatchContains') || '-'}`);
      const chest = getNestedValue(row || {}, 'ChestName') || 'Loot';
      return `${chest} · ${String(match).slice(0, 64)}`;
    },
    fields: arrayEditors.BaseLootRules,
    vipSettingsKey: 'VipSettings',
    vipSettingsTitle: 'VIP сбор лута',
    vipSettingsSubtitle: 'VIP может иметь больший радиус, меньше кулдаун и больше предметов за один запуск.',
    vipSettingsFields: [
      ['Enabled', 'Включить VIP лимиты', 'checkbox'],
      ['RequiredPermission', 'VIP право', 'text'],
      ['RadiusCm', 'VIP радиус, см', 'number'],
      ['CooldownSeconds', 'VIP кулдаун, сек', 'number'],
      ['MaxItemsPerRun', 'VIP предметов за запуск', 'number']
    ],
    settingsFields: [
      ['Name', 'Название', 'text'],
      ['Description', 'Описание', 'text'],
      ['Enabled', 'Включено', 'checkbox'],
      ['RequiredPermission', 'Требуемое право', 'text'],
      ['RequireSquadOwnedFlag', 'Только отряд владельца флага', 'checkbox'],
      ['AllowFlagOwnerWithoutSquad', 'Разрешить владельцу без отряда', 'checkbox'],
      ['AllowAdminsBypass', 'Админ обходит проверку флага', 'checkbox'],
      ['RadiusCm', 'Радиус сбора, см', 'number'],
      ['EnableLevelActorRegistryScan', 'Использовать ограниченный native ULevel scan', 'checkbox', '', 'Основной безопасный маршрут текущей сборки. SphereOverlap и глобальный FindAll остаются отключёнными.'],
      ['LevelActorScanMaxActors', 'Native scan: кандидатов', 'number', '', 'Жёсткий предел возвращаемых сундуков и предметов (1–1000).'],
      ['LevelActorScanMaxSlots', 'Native scan: слотов ULevel', 'number', '', 'Предел просмотренных записей ULevel::Actors (64–8000).'],
      ['LevelActorNativeBudgetMs', 'Native scan: бюджет, мс', 'number', '', 'Бюджет native-скана до возврата частичного результата (20–500 мс).'],
      ['LevelActorScanHardStopMs', 'Native scan: hard stop, мс', 'number', '', 'Открывает короткий fail-closed cooldown при зависшем или повреждённом результате.'],
      ['LevelActorResolveMaxPaths', 'Exact resolve: путей', 'number', '', 'Предел точных StaticFindObject-разрешений за один запуск (16–512).'],
      ['LevelActorResolveBudgetMs', 'Exact resolve: бюджет, мс', 'number', '', 'Мягкий бюджет разрешения exact object paths (10–250 мс).'],
      ['CooldownSeconds', 'Пауза между использованиями, с', 'number'],
      ['MaxItemsPerRun', 'Предметов за запуск', 'number'],
      ['MaxChestsPerRun', 'Сундуков за запуск', 'number'],
      ['MaxScannedItems', 'Лимит скана предметов', 'number'],
      ['MaxScannedChests', 'Лимит скана сундуков', 'number'],
      ['CollectAllOnSingleCommand', 'Собирать всё за один вызов', 'checkbox'],
      ['BatchItemsPerTick', 'Предметов за тик', 'number'],
      ['BatchDelayMs', 'Пауза между пачками, мс', 'number'],
      ['MoveWorkBudgetMs', 'Бюджет пачки, мс', 'number'],
      ['SingleItemMoveBudgetMs', 'Бюджет предмета, мс', 'number'],
      ['CombinedItemScanLimit', 'Общий лимит item-scan', 'number'],
      ['InventoryLocationOccupancyBatch', 'Кэш занятых слотов за один scan', 'checkbox'],
      ['RequireOnFloorPresence', 'Только предметы на земле', 'checkbox'],
      ['NameContains', 'Искать сундук по части имени', 'checkbox'],
      ['DefaultChestName', 'Сундук по умолчанию', 'text'],
      ['FallbackToDefaultChest', 'Если нет сундука правила, использовать основной сундук', 'checkbox'],
      ['DryRun', 'Проверка без перемещения', 'checkbox'],
      ['EnableNativeStoreRpc', 'Включить native Store RPC', 'checkbox', '', 'Экспериментальный маршрут: включать только после подтверждённого local proof.'],
      ['NativeStoreRpcExclusive', 'При ошибке не переходить на legacy-маршруты', 'checkbox', '', 'Оставьте включённым: не допускает DropAround и непроверенный прямой перенос после ошибки native Store.'],
      ['NativeStoreRpcMaxPerRun', 'Native Store: предметов за запуск', 'number', '', 'Оставьте 1: следующий предмет запускается только после точной проверки предыдущего.'],
      ['NativeStoreRpcVerifyDelayMs', 'Native Store: задержка проверки, мс', 'number', '', 'Проверка попадания в конкретный сундук выполняется на следующем GameThread шаге (50–1500 мс).'],
      ['NativeStoreRpcVerifyAttempts', 'Native Store: попыток проверки', 'number', '', '1–3 отложенные проверки точного сундука; рекомендуемое значение 2.'],
      ['SuccessMessage', 'Сообщение успеха', 'text'],
      ['EmptyMessage', 'Сообщение если пусто', 'text'],
      ['NoFlagMessage', 'Сообщение вне флага', 'text'],
      ['AccessDeniedMessage', 'Сообщение нет доступа', 'text'],
      ['DbUnavailableMessage', 'Сообщение нет SQLite/DB', 'text']
    ]
  },
  'help-response': {
    key: 'help-response',
    noItems: true,
    listTitle: 'Ответ команды /help',
    settingsFields: [
      ['Name', 'Название', 'text'],
      ['Description', 'Описание', 'text'],
      ['Enabled', 'Включено', 'checkbox', '', 'Если выключено, игра всегда использует стандартную динамическую справку.'],
      ['UseCustomText', 'Использовать свой текст вместо стандартного /help', 'checkbox', '', 'При выключении сохранённые строки не удаляются, но игроки видят динамическую справку.'],
      ['AllowLanguageChange', 'Разрешить игрокам менять язык', 'checkbox', '', 'При выключении используется язык сервера, команды выбора языка скрываются из стандартного /help и не выполняются.'],
      ['Text', 'Текст /help', 'chat-lines', '', 'Каждая строка — отдельное сообщение игрового чата.'],
      ['EnglishText', 'Текст /help для английского языка', 'chat-lines', '', 'Необязательно: если пусто, английский игрок увидит русскую версию.'],
      ['LineDelayMs', 'Пауза между строками, мс', 'number', '', '40–1000 мс применяются bridge-ом.'],
      ['MaxLines', 'Максимум строк', 'number', '', 'Панель и bridge ограничивают ответ 1–40 строками.'],
      ['MaxLineBytes', 'Максимум байт на строку', 'number', '', 'Не выше текущего лимита bridge (и не более 220 байт).']
    ]
  },
  'info-response': {
    key: 'info-response',
    noItems: true,
    listTitle: 'Ответ команды /info',
    settingsFields: [
      ['Name', 'Название', 'text'],
      ['Description', 'Описание', 'text'],
      ['Enabled', 'Включено', 'checkbox', '', 'Если выключено, игра всегда использует стандартное динамическое описание команд.'],
      ['UseCustomText', 'Использовать свой текст вместо стандартного /info', 'checkbox', '', 'При выключении сохранённые строки не удаляются, но игроки видят динамическое описание команд.'],
      ['Text', 'Текст /info', 'chat-lines', '', 'Каждая строка — отдельное сообщение игрового чата.'],
      ['EnglishText', 'Текст /info для английского языка', 'chat-lines', '', 'Необязательно: если пусто, английский игрок увидит русскую версию.'],
      ['LineDelayMs', 'Пауза между строками, мс', 'number', '', '40–1000 мс применяются bridge-ом.'],
      ['MaxLines', 'Максимум строк', 'number', '', 'Панель и bridge ограничивают ответ 1–40 строками.'],
      ['MaxLineBytes', 'Максимум байт на строку', 'number', '', 'Не выше текущего лимита bridge (и не более 220 байт).']
    ]
  },
  'command-aliases': {
    key: 'command-aliases',
    noItems: true,
    listTitle: 'Команды игроков',
    settingsFields: [
      ['Name', 'Название', 'text'],
      ['Description', 'Описание', 'text'],
      ['Enabled', 'Включено', 'checkbox'],
      ['IncludeBangAliases', 'Также принимать !команды', 'checkbox'],
      ['Help', 'Помощь', 'line-list', '', 'Например: helper'],
      ['Info', 'Описание команд', 'line-list', '', 'Например: info'],
      ['Stats', 'Статистика игрока', 'line-list', '', 'Например: stats'],
      ['Hello', 'Проверка связи', 'line-list'],
      ['Language', 'Язык', 'line-list'],
      ['SetHome', 'Установить дом', 'line-list'],
      ['Home', 'Телепорт домой', 'line-list'],
      ['Homes', 'Список домов', 'line-list'],
      ['DeleteHome', 'Удалить дом', 'line-list'],
      ['PrivateMessage', 'Личное сообщение', 'line-list'],
      ['Reply', 'Ответить', 'line-list'],
      ['PrivateMessageHistory', 'История ЛС', 'line-list'],
      ['SectorScan', 'Скан сектора', 'line-list'],
      ['FastTravel', 'Быстрое перемещение', 'line-list'],
      ['BaseLoot', 'Сбор лута', 'line-list'],
      ['Rent', 'Аренда транспорта', 'line-list', '', 'Например: arenda'],
      ['WelcomePack', 'Стартовый набор', 'line-list'],
      ['DailyPack', 'Ежедневный набор', 'line-list'],
      ['Battlepass', 'Battlepass', 'line-list'],
      ['Dlc', 'DLC unlock', 'line-list'],
      ['GameStores', 'GameStores / получение покупок', 'line-list'],
      ['MoneyTransfer', 'Перевод денег', 'line-list'],
      ['Allert1', 'Охрана базы: 7 дней', 'line-list'],
      ['Allert2', 'Охрана базы: 14 дней', 'line-list'],
      ['Allert3', 'Охрана базы: 30 дней', 'line-list'],
      ['ItemUpgrade', 'Апгрейд предметов', 'line-list'],
      ['Quest', 'Квесты', 'line-list'],
      ['Streak', 'Серия убийств', 'line-list'],
      ['Bounty', 'Bounty', 'line-list'],
      ['HunterTop', 'Топ охотников', 'line-list'],
      ['Wargm', 'Wargm', 'line-list'],
      ['InventoryDelete', 'Удаление предмета', 'line-list'],
      ['Vip', 'VIP', 'line-list'],
      ['DiscordTest', 'Discord тест', 'line-list'],
      ['Armory', 'Armory', 'line-list'],
      ['ArmoryBack', 'Возврат Armory', 'line-list'],
      ['Editor', 'Редактор', 'line-list']
    ]
  },
  'zone-robot-schedule': {
    key: 'zone-robot-schedule',
    arrayKey: 'Rules',
    itemsTab: 'Правила',
    listTitle: 'Расписание зонных команд',
    addLabel: 'Добавить правило',
    modalKicker: 'Настройка зоны',
    modalSave: 'Сохранить правило',
    emptyText: 'Правила зон пока не настроены.',
    searchPlaceholder: 'Поиск зоны: сектор, время, команда',
    itemTitle: row => getNestedValue(row || {}, 'Name') || getNestedValue(row || {}, 'Zone') || 'Правило без названия',
    itemSummary: row => {
      const zone = getNestedValue(row || {}, 'Zone') || '-';
      const on = getNestedValue(row || {}, 'ScheduleTimesOn') || '-';
      const off = getNestedValue(row || {}, 'ScheduleTimesOff') || '-';
      return `${zone} · вкл ${on} · выкл ${off}`;
    },
    fields: arrayEditors.ZoneRobotRules,
    settingsFields: [
      ['Name', 'Название', 'text'],
      ['Description', 'Описание', 'text'],
      ['Enabled', 'Включено', 'checkbox'],
      ['PollIntervalMs', 'Интервал проверки, мс', 'number']
    ]
  },
  'panel-quests': {
    key: 'panel-quests',
    arrayKey: 'Quests',
    itemsTab: 'Квесты',
    listTitle: 'Квестовая доска сервера',
    addLabel: 'Добавить квест',
    modalKicker: 'Настройка квеста',
    modalSave: 'Сохранить квест',
    emptyText: 'Квестов пока нет.',
    searchPlaceholder: 'Поиск квеста: команда, название, награда',
    itemTitle: row => getNestedValue(row || {}, 'Title') || getNestedValue(row || {}, 'Alias') || 'Квест без названия',
    itemSummary: row => {
      const alias = getNestedValue(row || {}, 'Alias') || '-';
      const mode = getNestedValue(row || {}, 'Mode') || 'Claim';
      const money = Number(getNestedValue(row || {}, 'RewardMoney') || 0);
      return `/quest claim ${alias} · ${mode === 'Claim' ? 'получение награды' : mode} · $${money}`;
    },
    fields: arrayEditors.QuestRules,
    settingsFields: [
      ['Name', 'Название', 'text'],
      ['Description', 'Описание', 'text'],
      ['Enabled', 'Включено', 'checkbox'],
      ['RequiredPermission', 'Требуемое право', 'text'],
      ['ClaimCooldownHours', 'Пауза между получениями награды, ч', 'number'],
      ['AnnounceOnClaim', 'Объявлять выполнение', 'checkbox'],
      ['ListMessage', 'Сообщение списка', 'text']
    ]
  }
};

function simpleModuleProfile(key = state.selectedModule) {
  return simpleModuleProfiles[String(key || '').toLowerCase()] || null;
}

function simpleModuleArrayKey(config, profile) {
  const preferred = profile && profile.arrayKey ? profile.arrayKey : 'Items';
  return Object.keys(config || {}).find(key => key.toLowerCase() === preferred.toLowerCase()) || preferred;
}

function simpleModuleHasVipItems(profile) {
  return !!(profile && profile.vipArrayKey);
}

function simpleModuleHasStandaloneVipSettings(profile) {
  return !!(profile && !simpleModuleHasVipItems(profile) && profile.vipSettingsKey &&
    Array.isArray(profile.vipSettingsFields) && profile.vipSettingsFields.length);
}

function simpleModuleVipArrayKey(config, profile) {
  const preferred = profile && profile.vipArrayKey ? profile.vipArrayKey : 'VipItems';
  return Object.keys(config || {}).find(key => key.toLowerCase() === preferred.toLowerCase()) || preferred;
}

function simpleModuleVipSettingsKey(config, profile) {
  const preferred = profile && profile.vipSettingsKey ? profile.vipSettingsKey : 'VipSettings';
  return Object.keys(config || {}).find(key => key.toLowerCase() === preferred.toLowerCase()) || preferred;
}

function simpleModuleExtraArrays(profile) {
  return Array.isArray(profile && profile.extraArrays) ? profile.extraArrays : [];
}

function simpleModuleExtraProfile(profile, tab) {
  return simpleModuleExtraArrays(profile).find(entry => String(entry.tab || '').toLowerCase() === String(tab || '').toLowerCase()) || null;
}

function simpleModuleExtraArrayKey(config, extra) {
  const preferred = extra && extra.arrayKey ? extra.arrayKey : 'Items';
  return Object.keys(config || {}).find(key => key.toLowerCase() === preferred.toLowerCase()) || preferred;
}

function simpleModuleAllowedTabs(profile) {
  const tabs = ['settings'];
  if (!profile || profile.noItems !== true) tabs.push('items');
  if (simpleModuleHasVipItems(profile)) tabs.push('vip-items');
  if (simpleModuleHasStandaloneVipSettings(profile)) tabs.push('vip-settings');
  simpleModuleExtraArrays(profile).forEach(extra => {
    const tab = String(extra.tab || '').trim();
    if (tab) tabs.push(tab);
  });
  return tabs;
}

function simpleModuleTab(profile) {
  const key = profile && profile.key ? profile.key : state.selectedModule || '';
  const current = state.simpleModuleTabs[key] || 'settings';
  if (current === 'items' && (!profile || profile.noItems !== true)) return 'items';
  if (current === 'vip-items' && simpleModuleHasVipItems(profile)) return 'vip-items';
  if (current === 'vip-settings' && simpleModuleHasStandaloneVipSettings(profile)) return 'vip-settings';
  if (simpleModuleExtraProfile(profile, current)) return current;
  return 'settings';
}

function simpleModuleRows(config, arrayKey) {
  return Array.isArray((config || {})[arrayKey]) ? (config || {})[arrayKey] : [];
}

function simpleModuleTabArrayKey(config, profile, tab = simpleModuleTab(profile)) {
  if (tab === 'vip-items' && simpleModuleHasVipItems(profile)) return simpleModuleVipArrayKey(config || {}, profile);
  const extra = simpleModuleExtraProfile(profile, tab);
  if (extra) return simpleModuleExtraArrayKey(config || {}, extra);
  return simpleModuleArrayKey(config || {}, profile);
}

function simpleModuleListProfile(profile, mode) {
  const extra = simpleModuleExtraProfile(profile, mode);
  if (extra) {
    return Object.assign({}, profile, extra, {
      fields: extra.fields || profile.fields || arrayEditors.Items,
      itemTitle: extra.itemTitle || profile.itemTitle,
      itemSummary: extra.itemSummary || profile.itemSummary
    });
  }
  if (mode !== 'vip-items') return profile;
  return Object.assign({}, profile, {
    itemsTab: profile.vipItemsTab || 'VIP товары',
    listTitle: profile.vipListTitle || 'VIP товары',
    addLabel: profile.vipAddLabel || 'Добавить VIP товар',
    modalKicker: profile.vipModalKicker || 'Настройка VIP товара',
    modalSave: profile.vipModalSave || 'Сохранить VIP товар',
    emptyText: profile.vipEmptyText || 'VIP товары пока не настроены.',
    searchPlaceholder: profile.vipSearchPlaceholder || 'Поиск VIP товара',
    fields: profile.vipFields || profile.fields || arrayEditors.Items
  });
}

function simpleModuleItemText(row, index, profile) {
  return [
    index + 1,
    profile.itemTitle(row),
    profile.itemSummary(row),
    JSON.stringify(row || {})
  ].join(' ').toLowerCase();
}

function isPackItemsProfile(profile) {
  return profile && profile.cardMode !== 'vehicle' && profile.cardMode !== 'welcome-vehicle' && (profile.key === 'welcome-pack' || profile.key === 'daily-pack');
}

function isVipMembersProfile(profile) {
  return profile && profile.key === 'vip-system';
}

function isVehicleRentalProfile(profile) {
  return profile && (profile.key === 'vehicle-rental' || profile.cardMode === 'vehicle' || profile.cardMode === 'welcome-vehicle');
}

function isBattlepassRewardsProfile(profile) {
  return profile && (profile.key === 'battlepass' || profile.cardMode === 'battlepass-reward');
}

function normalizePackCategoryLabel(value) {
  const raw = String(value || '').trim();
  const lower = raw.toLowerCase();
  if (!raw) return '';
  if (/weapon|rifle|shotgun|pistol|bow|crossbow|melee|оруж/i.test(lower)) return 'Оружие';
  if (/magazine|clip|магаз/i.test(lower)) return 'Магазин';
  if (/(^|[^a-zа-я])cal([^a-zа-я]|$)|ammo|ammunition|bullet(?!proof)|cartridge|shell|патрон/i.test(lower)) return 'Патроны';
  if (/clothing|gear|equipment|armor|armour|helmet|vest|backpack|boots|gloves|pants|jacket|экип|одеж|брон|шлем|рюкзак/i.test(lower)) return 'Экипировка';
  if (/medical|medicine|health|bandage|мед|бинт/i.test(lower)) return 'Медицина';
  if (/food|drink|provision|water|еда|вода|провиз/i.test(lower)) return 'Провизия';
  return raw;
}

function inferPackItemCategory(itemId, catalogItem) {
  const id = String(itemId || '').toLowerCase();
  if (/weapon|rifle|shotgun|pistol|bow|crossbow|sword|knife|bayonet|grenade/.test(id)) return 'Оружие';
  if (/magazine|clip/.test(id)) return 'Магазин';
  if (/(^|_)cal[_-]|ammo|ammunition|bullet(?!proof)|cartridge|shell|arrow/.test(id)) return 'Патроны';
  if (/backpack|bag|vest|armor|armour|helmet|jacket|pants|boots|gloves|shirt|mask/.test(id)) return 'Экипировка';
  if (/bandage|medical|painkiller|vitamin|antibiotic|syringe|pill/.test(id)) return 'Медицина';
  if (/water|mre|food|meat|tuna|apple|drink|can|milk/.test(id)) return 'Провизия';
  const explicit = normalizePackCategoryLabel(catalogItem && (catalogItem.category || catalogItem.Category || catalogItem.type || catalogItem.Type));
  if (explicit) return explicit;
  return 'Items';
}

function packItemCategoryClass(category) {
  const value = String(category || '').toLowerCase();
  if (/оруж|weapon|rifle|pistol|shotgun|melee/.test(value)) return 'pack-cat-weapon';
  if (/патрон|ammo|magazine|магаз|bullet(?!proof)|cartridge|shell/.test(value)) return 'pack-cat-ammo';
  if (/экип|clothing|gear|armor|helmet|vest|backpack|boots|gloves/.test(value)) return 'pack-cat-gear';
  if (/мед|medical|bandage|health/.test(value)) return 'pack-cat-medical';
  if (/провиз|food|drink|water/.test(value)) return 'pack-cat-food';
  return 'pack-cat-misc';
}

function isGeneratedIconUrl(url) {
  return /^data:image\/svg/i.test(String(url || ''));
}

function packItemIconUrl(itemId, catalogItem, category) {
  const direct = getItemIconUrl(itemId) || (catalogItem ? getCatalogIconUrl(catalogItem, 'item') : '');
  if (direct) return direct;
  return generatedCatalogIconUrl(Object.assign({ itemId, category, name: itemId }, catalogItem || {}), 'item');
}

function catalogThumbHtml(value, kind = 'item', options = {}) {
  const id = String(value || '').trim();
  const catalogItem = id ? findCatalogMatch(id, kind) : null;
  const title = catalogItem ? catalogDisplayName(catalogItem, kind) : friendlyAssetName(id, kind);
  const category = kind === 'vehicle' ? 'Транспорт' : inferPackItemCategory(id, catalogItem);
  let iconUrl = '';
  if (id) {
    iconUrl = getItemIconUrl(id) || (catalogItem ? getCatalogIconUrl(catalogItem, kind) : '');
    if (!iconUrl && options.allowGenerated) {
      iconUrl = kind === 'vehicle'
        ? generatedCatalogIconUrl(Object.assign({ vehicleId: id, category, name: title || id }, catalogItem || {}), 'vehicle')
        : generatedCatalogIconUrl(Object.assign({ itemId: id, category, name: title || id }, catalogItem || {}), 'item');
    }
  }
  const iconClass = iconUrl ? (isGeneratedIconUrl(iconUrl) ? 'has-generated-icon' : 'has-real-icon') : 'has-no-icon';
  const extraClass = options.className ? ` ${options.className}` : '';
  const attrs = options.attrs ? ` ${options.attrs}` : '';
  const fallback = kind === 'vehicle' ? 'VH' : 'IT';
  return `<div class="wargm-item-thumb pack-item-thumb catalog-thumb ${escapeAttr(kind)} ${iconClass}${extraClass}" title="${escapeAttr(title || id || fallback)}" aria-hidden="true"${attrs}>
    ${iconUrl ? `<img src="${escapeAttr(iconUrl)}" alt="" loading="lazy" />` : ''}
    <span>${escapeHtml(shortCode(id || title || fallback, fallback))}</span>
  </div>`;
}

function renderSimplePackItemCard(profile, arrayKey, row, index, matches) {
  const itemId = String(getNestedValue(row || {}, 'ItemId') || getNestedValue(row || {}, 'itemId') || '').trim();
  const quantity = Math.max(1, Number(getNestedValue(row || {}, 'Quantity') || getNestedValue(row || {}, 'quantity') || 1));
  const catalogItem = itemId ? findCatalogMatch(itemId, 'item') : null;
  const category = inferPackItemCategory(itemId, catalogItem);
  const iconUrl = packItemIconUrl(itemId || 'Item', catalogItem, category);
  const iconClass = iconUrl ? (isGeneratedIconUrl(iconUrl) ? 'has-generated-icon' : 'has-real-icon') : 'has-no-icon';
  const categoryClass = packItemCategoryClass(category);
  const label = catalogItem ? (catalogItem.name || catalogItem.displayName || '') : '';
  const title = label || itemId || 'Предмет без ID';
  const searchText = simpleModuleItemText(row, index, profile);
  return `<article class="wargm-item-card pack-item-card simple-module-card ${categoryClass} ${state.simpleModuleEditIndex === index && state.simpleModuleEditArrayKey === arrayKey ? 'active' : ''}" data-simple-item-card="true" data-simple-item-array-key="${escapeAttr(arrayKey)}" data-simple-item-search-text="${escapeAttr(searchText)}" ${matches ? '' : 'hidden'}>
    <div class="wargm-item-thumb pack-item-thumb ${iconClass}" aria-hidden="true">
      ${iconUrl ? `<img src="${escapeAttr(iconUrl)}" alt="" loading="lazy" />` : ''}
      <span>${escapeHtml(shortCode(itemId || 'IT'))}</span>
    </div>
    <div class="wargm-item-info pack-item-info">
      <div class="wargm-item-title pack-item-title" title="${escapeAttr(title)}">${escapeHtml(title)}</div>
      ${label && label !== title ? `<div class="pack-item-label">${escapeHtml(label)}</div>` : ''}
      <div class="wargm-item-category pack-item-category">${escapeHtml(category)}</div>
    </div>
    <div class="wargm-item-pricing pack-item-metrics">
      <div class="wargm-price-box pack-qty-box">
        <label>${isPackItemsProfile(profile) ? escapeHtml(starterStackText(0)) : 'Кол-во'}</label>
        <strong>${escapeHtml(quantity)}</strong>
        ${isPackItemsProfile(profile) ? `<small title="${escapeAttr(starterStackSummary(row))}">${escapeHtml(starterStackText(1))}: ${escapeHtml(Number(starterStackValue(row, 'StackCount', 0)) > 0 ? starterStackValue(row, 'StackCount', 0) : starterStackText(4))}</small>` : ''}
      </div>
      <span class="wargm-rule-card-status on pack-config-status">в конфиге</span>
    </div>
    <div class="pack-item-actions">
      <button type="button" class="mini-action primary pack-item-config" data-simple-item-open="${index}" data-simple-item-array-key="${escapeAttr(arrayKey)}">Настроить</button>
      <button type="button" class="wargm-item-delete pack-item-delete" data-array-remove="${escapeAttr(arrayKey)}" data-array-index="${index}" title="Удалить товар" aria-label="Удалить товар">Удалить</button>
    </div>
  </article>`;
}

function renderSimpleVipMemberCard(profile, arrayKey, row, index, matches) {
  const title = profile.itemTitle(row, index);
  const steam = getNestedValue(row || {}, 'SteamId') || getNestedValue(row || {}, 'steamId') || 'SteamID не указан';
  const tier = getNestedValue(row || {}, 'Tier') || getNestedValue(row || {}, 'tier') || 'vip';
  const note = getNestedValue(row || {}, 'Note') || getNestedValue(row || {}, 'note') || '';
  const enabled = getNestedValue(row || {}, 'Enabled') !== false && getNestedValue(row || {}, 'enabled') !== false;
  const expiresRaw = getNestedValue(row || {}, 'ExpiresAtUtc') || getNestedValue(row || {}, 'expiresAtUtc') || getNestedValue(row || {}, 'ExpiresAt') || getNestedValue(row || {}, 'expiresAt') || '';
  const expires = String(expiresRaw || 'срок не указан').replace('T', ' ').replace(/:\d{2}(?:\.\d+)?Z?$/, '');
  const searchText = simpleModuleItemText(row, index, profile);
  return `<article class="wargm-item-card pack-item-card vip-member-card simple-module-card ${state.simpleModuleEditIndex === index && state.simpleModuleEditArrayKey === arrayKey ? 'active' : ''}" data-simple-item-card="true" data-simple-item-array-key="${escapeAttr(arrayKey)}" data-simple-item-search-text="${escapeAttr(searchText)}" ${matches ? '' : 'hidden'}>
    <div class="wargm-item-thumb pack-item-thumb vip-member-thumb" aria-hidden="true">
      <span>${escapeHtml(shortCode(title || steam, 'VIP'))}</span>
    </div>
    <div class="wargm-item-info pack-item-info vip-member-info">
      <div class="wargm-item-title pack-item-title" title="${escapeAttr(title)}">${escapeHtml(title)}</div>
      <div class="pack-item-label">${escapeHtml(steam)}</div>
      <div class="vip-member-tags">
        <span class="wargm-item-category pack-item-category">${escapeHtml(tier)}</span>
        ${note ? `<span class="vip-member-note">${escapeHtml(note)}</span>` : ''}
      </div>
    </div>
    <div class="wargm-item-pricing pack-item-metrics vip-member-metrics">
      <div class="wargm-price-box pack-qty-box vip-date-box">
        <label>До</label>
        <strong>${escapeHtml(expires)}</strong>
      </div>
      <span class="wargm-rule-card-status ${enabled ? 'on' : ''} pack-config-status">${enabled ? 'включено' : 'выключено'}</span>
      <span class="wargm-rule-card-status on pack-config-status">в конфиге</span>
    </div>
    <div class="pack-item-actions vip-member-actions">
      <button type="button" class="mini-action primary pack-item-config" data-simple-item-open="${index}" data-simple-item-array-key="${escapeAttr(arrayKey)}">Настроить</button>
      <button type="button" class="wargm-item-delete pack-item-delete" data-array-remove="${escapeAttr(arrayKey)}" data-array-index="${index}" title="Удалить VIP" aria-label="Удалить VIP">Удалить</button>
    </div>
  </article>`;
}



function renderBattlepassRewardCard(profile, arrayKey, row, index, matches) {
  const day = Math.max(1, Number(getNestedValue(row || {}, 'Day') || getNestedValue(row || {}, 'day') || index + 1));
  const enabled = getNestedValue(row || {}, 'Enabled') !== false && getNestedValue(row || {}, 'enabled') !== false;
  const money = Number(getNestedValue(row || {}, 'MoneyAmount') || getNestedValue(row || {}, 'moneyAmount') || getNestedValue(row || {}, 'Money') || 0);
  const gold = Number(getNestedValue(row || {}, 'GoldAmount') || getNestedValue(row || {}, 'goldAmount') || getNestedValue(row || {}, 'Gold') || 0);
  const fame = Number(getNestedValue(row || {}, 'FameAmount') || getNestedValue(row || {}, 'fameAmount') || getNestedValue(row || {}, 'Fame') || 0);
  const itemsText = String(getNestedValue(row || {}, 'ItemsText') || getNestedValue(row || {}, 'itemsText') || getNestedValue(row || {}, 'ItemsSpec') || getNestedValue(row || {}, 'itemsSpec') || '').trim();
  const firstItem = (itemsText.split(';').map(part => part.split('|')[0].trim()).find(Boolean)) || '';
  const title = `${profile.cardPrefix || 'День'} ${day}`;
  const searchText = simpleModuleItemText(row, index, profile);
  return `<article class="wargm-item-card pack-item-card battlepass-reward-card simple-module-card ${state.simpleModuleEditIndex === index && state.simpleModuleEditArrayKey === arrayKey ? 'active' : ''}" data-simple-item-card="true" data-simple-item-array-key="${escapeAttr(arrayKey)}" data-simple-item-search-text="${escapeAttr(searchText)}" ${matches ? '' : 'hidden'}>
    ${firstItem ? catalogThumbHtml(firstItem, 'item', { className: 'battlepass-reward-thumb', allowGenerated: false }) : `<div class="wargm-item-thumb pack-item-thumb battlepass-reward-thumb has-no-icon" title="${money || gold || fame ? 'Валютная награда, без предметов' : 'Награда не настроена'}" aria-hidden="true"><span>${money || gold ? '$' : fame ? '★' : '—'}</span></div>`}
    <div class="wargm-item-info pack-item-info">
      <div class="wargm-item-title pack-item-title" title="${escapeAttr(title)}">${escapeHtml(title)}</div>
      <div class="pack-item-label">${escapeHtml(battlepassItemsSummary(itemsText))}${getNestedValue(row || {}, 'VehiclesText') || getNestedValue(row || {}, 'vehiclesText') ? ' · транспорт' : ''}</div>
      <div class="vip-member-tags">
        <span class="wargm-item-category pack-item-category">${money ? `$${money}` : 'деньги 0'}</span>
        ${gold ? `<span class="vip-member-note">золото ${gold}</span>` : ''}
        ${fame ? `<span class="vip-member-note">слава ${fame}</span>` : ''}
      </div>
    </div>
    <div class="wargm-item-pricing pack-item-metrics">
      <span class="wargm-rule-card-status ${enabled ? 'on' : 'off'} pack-config-status">${enabled ? escapeHtml(arrayKey.toLowerCase().includes('vip') ? 'VIP' : 'обычный') : 'выключено'}</span>
    </div>
    <div class="pack-item-actions">
      <button type="button" class="mini-action primary pack-item-config" data-simple-item-open="${index}" data-simple-item-array-key="${escapeAttr(arrayKey)}">Настроить</button>
      <button type="button" class="wargm-item-delete pack-item-delete" data-array-remove="${escapeAttr(arrayKey)}" data-array-index="${index}" title="Удалить день" aria-label="Удалить день">Удалить</button>
    </div>
  </article>`;
}

function renderUpgradeRuleCard(profile, arrayKey, row, index, matches) {
  const title = profile.itemTitle(row, index);
  const source = String(getNestedValue(row || {}, 'SourceItemId') || '').trim();
  const result = String(getNestedValue(row || {}, 'ResultItemId') || '').trim();
  const enabled = getNestedValue(row || {}, 'Enabled') !== false && getNestedValue(row || {}, 'enabled') !== false;
  const weight = Number(getNestedValue(row || {}, 'Weight') || getNestedValue(row || {}, 'SpawnWeight') || getNestedValue(row || {}, 'TargetWeight') || 0);
  const health = Number(getNestedValue(row || {}, 'Health') || 0);
  const money = Math.max(0, Number(getNestedValue(row || {}, 'CostMoney') || 0));
  const gold = Math.max(0, Number(getNestedValue(row || {}, 'CostGold') || 0));
  const fame = Math.max(0, Number(getNestedValue(row || {}, 'CostFame') || 0));
  const alias = String(getNestedValue(row || {}, 'Alias') || '').trim();
  const searchText = simpleModuleItemText(row, index, profile);
  const cost = [money ? `$${money}` : '', gold ? `${gold} золота` : '', fame ? `${fame} славы` : ''].filter(Boolean).join(' · ') || 'бесплатно';
  return `<article class="wargm-item-card pack-item-card upgrade-rule-card simple-module-card ${state.simpleModuleEditIndex === index && state.simpleModuleEditArrayKey === arrayKey ? 'active' : ''}" data-simple-item-card="true" data-simple-item-array-key="${escapeAttr(arrayKey)}" data-simple-item-search-text="${escapeAttr(searchText)}" ${matches ? '' : 'hidden'}>
    ${catalogThumbHtml(result || source, 'item', { className: 'upgrade-rule-thumb', allowGenerated: true })}
    <div class="wargm-item-info pack-item-info upgrade-rule-info">
      <div class="wargm-item-title pack-item-title" title="${escapeAttr(title)}">${escapeHtml(title)}</div>
      <div class="pack-item-label" title="${escapeAttr(`${source} -> ${result}`)}">${escapeHtml(source || 'предмет в руках не задан')} -> ${escapeHtml(result || 'результат не задан')}</div>
      <div class="vip-member-tags">
        <span class="wargm-item-category pack-item-category">${escapeHtml(alias ? `/${alias}` : 'команда не задана')}</span>
        ${weight > 0 ? `<span class="vip-member-note">вес ${escapeHtml(weight)} кг</span>` : ''}
        ${health > 0 ? `<span class="vip-member-note">HP ${escapeHtml(health)}%</span>` : ''}
      </div>
    </div>
    <div class="wargm-item-pricing pack-item-metrics upgrade-rule-metrics">
      ${!enabled ? '<span class="wargm-rule-card-status off">Выключено</span>' : ''}
      <div class="wargm-price-box pack-qty-box">
        <label>Цена</label>
        <strong>${escapeHtml(cost)}</strong>
      </div>
    </div>
    <div class="pack-item-actions upgrade-rule-actions">
      <button type="button" class="mini-action primary pack-item-config" data-simple-item-open="${index}" data-simple-item-array-key="${escapeAttr(arrayKey)}">Редактировать</button>
      <button type="button" class="wargm-item-delete pack-item-delete" data-array-remove="${escapeAttr(arrayKey)}" data-array-index="${index}" title="Удалить апгрейд" aria-label="Удалить апгрейд">Удалить</button>
    </div>
  </article>`;
}

function fastTravelRouteField(row, name) {
  return Object.keys(row || {}).find(key => key.toLowerCase() === name.toLowerCase()) || name;
}

// Coordinates in the two editors are always drafts. A map read never edits a route.
let moduleAtlasRead;
function currentModuleAtlas() {
  const record=moduleAtlasRead;
  return record && moduleReadContextMatches(record.context) && record.selection===state.moduleSelectionGeneration &&
    record.key===state.selectedModule ? record.map : null;
}

function moduleCoordinateValues(point) {
  return Array.isArray(point) ? point : ['X','Y','Z'].map(axis=>point?.[fastTravelRouteField(point,axis)]);
}

function moduleCoordinateStatus(point, map=currentModuleAtlas()) {
  const [x,y,z]=moduleCoordinateValues(point);
  const english=state.language==='en';
  if(![x,y].every(Number.isFinite))return {error:english?'Enter X and Y':'Введите X и Y'};
  const sector=mapSectorLabel({x,y},map);
  if(!sector)return {error:english?'Outside South. Check X and Y.':'Точка за пределами South. Проверьте X и Y.'};
  if(!Number.isFinite(z))return {error:sector+(english?' · Enter Z in cm':' · Укажите высоту Z в см')};
  return {sector};
}

function validateModuleCoordinates(rows,original,travel=false) {
  if(moduleAtlasRead?.pending&&moduleReadContextMatches(moduleAtlasRead.context)&&moduleAtlasRead.key===state.selectedModule&&
      moduleAtlasRead.selection===state.moduleSelectionGeneration)
    throw new Error(state.language==='en'?'Wait for map data.':'Дождитесь загрузки карты.');
  if(!currentModuleAtlas()||!Array.isArray(rows))return;
  const points=row=>travel?fastTravelVisiblePositions(row):[row];
  rows.forEach((row,index)=>{
    if(!row)return;
    const previous=original?.[index]&&points(original[index]);
    points(row).forEach((point,i)=>{
      const {error}=moduleCoordinateStatus(point);
      if(!error)return;
      // Other settings can still be saved if an existing destination was left untouched.
      if(previous?.[i]&&moduleCoordinateValues(point).every((v,k)=>v===moduleCoordinateValues(previous[i])[k]))return;
      throw new Error((state.language==='en'?'Point ':'Точка ')+(index+1)+(travel?'.'+(i+1):'')+' · '+error);
    });
  });
}

function sourceForModulePoint(data,kind) {
  const fromMarker=kind==='marker',selected=fromMarker?state.mapSelection:state.selectedPlayerTarget;
  if(!selected||!data?.bounds||data.mapProfile?.id!=='south-r55')return null;
  if(!moduleReadContextMatches(fromMarker?state.selectedMapContext:state.selectedPlayerContext)||selected.readOnly)return null;
  let matches;
  if(!fromMarker||selected.kind==='player'){
    const key=mapPlayerKey(selected);
    if(!key||!mapSnapshotFreshness(data).confirmed)return null;
    matches=data.players.filter(p=>mapPlayerKey(p)===key&&playerHasMapPosition(p));
  }else{
    const layer={vehicle:'vehicles',flag:'flags',chest:'chests'}[selected.kind];
    const coverage=data.worldLayerStatus?.[layer];
    if(!layer||!Array.isArray(data[layer])||data.worldSnapshotStale||data.snapshotStale||
        coverage?.available===false||coverage?.status==='unavailable'||coverage?.reason==='query-failed')return null;
    matches=data[layer].filter(row=>{
      const point=playerPrefillCoordinates(row);
      return point&&point.x===selected.x&&point.y===selected.y&&
        (!selected.entityId||String(row.entityId)===String(selected.entityId));
    });
  }
  if(matches.length!==1||worldCoordinateReason(matches[0]))return null;
  const point=playerPrefillCoordinates(matches[0]);
  return point&&moduleCoordinateStatus(point,data).sector?point:null;
}

async function attachModulePointTools(host) {
  const key=state.selectedModule,selection=state.moduleSelectionGeneration;
  if(!host||!['fast-travel','scheduled-events'].includes(key))return;
  if(!moduleAtlasRead||!moduleReadContextMatches(moduleAtlasRead.context)||
      moduleAtlasRead.key!==key||moduleAtlasRead.selection!==selection){
    const context=moduleReadContext();
    moduleAtlasRead={context,key,selection,pending:true,promise:api('/api/map').then(raw=>{
      const {mapProfile,bounds}=mapPayloadFromResponse(raw);
      return {mapProfile,bounds};
    })};
  }
  const record=moduleAtlasRead;
  const active=()=>record===moduleAtlasRead&&moduleReadContextMatches(record.context)&&
    selection===state.moduleSelectionGeneration&&key===state.selectedModule&&host.isConnected;
  const add=host.querySelector('[data-array-add="Points" i], [data-array-add="Outposts" i]');
  const waiting=record.pending&&add&&!add.disabled;
  if(waiting)add.disabled=true;
  let map;
  try{map=await record.promise;}catch{if(moduleAtlasRead===record)moduleAtlasRead=null;return;}
  finally{record.pending=false;if(waiting&&add.isConnected)add.disabled=false;}
  if(!active()||map?.mapProfile?.id!=='south-r55'||!map.bounds)return;
  record.map={mapProfile:map.mapProfile,bounds:map.bounds};
  const travel=key==='fast-travel',english=state.language==='en';
  const rows=host.querySelectorAll(travel?'.travel-point-row':'.scheduler-resource-fields:not(.itemset)');
  for(const row of rows){
    if(row.querySelector('[data-south-point]'))continue;
    const inputs=['X','Y','Z'].map(axis=>row.querySelector(travel?'[data-travel-axis="'+axis+'"]':'[data-array-field="'+axis+'" i]'));
    if(inputs.some(el=>!el))continue;
    const wrap=document.createElement('div'),label=document.createElement('span');
    wrap.dataset.southPoint='';wrap.className='button-row compact';
    wrap.style.cssText='grid-column:1/-1;flex-wrap:wrap;min-width:0;gap:8px';
    label.setAttribute('role','status');
    const update=()=>{
      const result=moduleCoordinateStatus(inputs.map(el=>el.valueAsNumber),record.map);
      label.textContent=result.error||'South · '+result.sector;
      label.className=result.error?'module-config-warning':'module-item-help';
    };
    for(const input of inputs)input.addEventListener('input',update);
    wrap.append(label);
    for(const [kind,title] of [['marker',english?'Use map marker':'Из метки карты'],['player',english?'Use selected player':'От выбранного игрока']]){
      const btn=document.createElement('button');
      btn.type='button';btn.className='mini-action';btn.textContent=title;btn.dataset.southCopy=kind;
      btn.disabled=inputs.some(el=>el.disabled||el.readOnly);
      btn.addEventListener('click',async()=>{
        if(!active()||!row.isConnected||btn.disabled||inputs.some(el=>el.disabled||el.readOnly))return;
        const values=inputs.map(el=>el.value);
        const source=kind==='marker'?state.mapSelection:state.selectedPlayerTarget;
        btn.disabled=true;
        try{
          const snapshot=await api('/api/map?refresh=1&live=1&mode=live',{timeoutMs:10000});
          if(!active()||!row.isConnected||inputs.some((el,i)=>el.disabled||el.readOnly||el.value!==values[i])||
              source!==(kind==='marker'?state.mapSelection:state.selectedPlayerTarget))return;
          const point=sourceForModulePoint(mapPayloadFromResponse(snapshot),kind);
          if(!point)throw Error('missing');
          moduleCoordinateValues(point).forEach((v,i)=>{inputs[i].value=String(v);});
          for(const input of inputs)input.dispatchEvent(new Event('input',{bubbles:true}));
          update();
          toast(english?'Draft updated. Check the height before saving.':'Координаты в черновике. Проверьте высоту перед сохранением.');
        }catch{
          if(active()&&row.isConnected)toast(english?'Select a confirmed marker or online player with X, Y and Z.':
            'Выберите метку на карте или игрока онлайн. Нужны подтверждённые X, Y и Z.');
        }finally{btn.disabled=inputs.some(el=>el.disabled||el.readOnly);}
      });
      wrap.append(btn);
    }
    row.append(wrap);update();
  }
}

function validateFastTravelRoute(route) {
  if (!route || typeof route !== 'object' || Array.isArray(route)) throw new Error('Маршрут должен быть объектом настроек.');
  const modeKey = fastTravelRouteField(route, 'SelectionMode');
  const mode = Object.prototype.hasOwnProperty.call(route, modeKey) ? route[modeKey] : 'single';
  if (!['single', 'random'].includes(mode)) throw new Error('Маршрут: выберите одну точку или случайный выбор.');
  const positionsKey = fastTravelRouteField(route, 'Positions');
  const hasPositions = Object.prototype.hasOwnProperty.call(route, positionsKey);
  const positions = route[positionsKey];
  if (hasPositions || mode === 'random') {
    if (!Array.isArray(positions) || !positions.length || positions.length > 64) throw new Error('У маршрута должно быть от 1 до 64 точек.');
    positions.forEach((point, index) => {
      if (!point || typeof point !== 'object' || Array.isArray(point) || ['X','Y','Z'].some(axis => typeof point[fastTravelRouteField(point, axis)] !== 'number' || !Number.isFinite(point[fastTravelRouteField(point, axis)]))) {
        throw new Error(`Точка ${index + 1}: заполните X, Y и Z конечными числами. Пустые координаты не заменяются нулём.`);
      }
    });
  }
  if (mode === 'single') {
    const arrival = route[fastTravelRouteField(route, 'ArrivalPoint')];
    if (!Array.isArray(arrival) || arrival.length !== 3 || arrival.some(value => typeof value !== 'number' || !Number.isFinite(value))) {
      throw new Error('Для одной точки заполните X, Y и Z прибытия конечными числами.');
    }
  }
}

function fastTravelVisiblePositions(row) {
  const mode = row[fastTravelRouteField(row,'SelectionMode')] ?? 'single';
  if (mode === 'random') return row[fastTravelRouteField(row,'Positions')];
  const arrival = row[fastTravelRouteField(row,'ArrivalPoint')];
  const stored = row[fastTravelRouteField(row,'Positions')];
  const point = Array.isArray(stored)&&stored.length===1&&stored[0]&&typeof stored[0]==='object'&&!Array.isArray(stored[0]) ? {...stored[0]} : {};
  ['X','Y','Z'].forEach((axis,index)=>{point[fastTravelRouteField(point,axis)]=arrival?.[index]??null;});
  return [point];
}

function setFastTravelPositions(row, points) {
  row[fastTravelRouteField(row,'Positions')] = points;
  row[fastTravelRouteField(row,'SelectionMode')] = points.length > 1 ? 'random' : 'single';
  if (points.length === 1) row[fastTravelRouteField(row,'ArrivalPoint')] = ['X','Y','Z'].map(axis => points[0][fastTravelRouteField(points[0],axis)]);
}

function renderTravelDestinations(arrayKey, index, row) {
  const positionsKey = fastTravelRouteField(row, 'Positions'), modeKey = fastTravelRouteField(row, 'SelectionMode');
  const positions = row[positionsKey], mode = row[modeKey] ?? 'single';
  const hasPositions = Object.prototype.hasOwnProperty.call(row, positionsKey);
  const editable = !hasPositions || (Array.isArray(positions) && positions.length <= 64 && positions.every(point => point && typeof point === 'object' && !Array.isArray(point)));
  if (!editable) return '<p class="module-config-warning">Список точек имеет неподдерживаемую структуру. Исходные данные сохранены; исправьте Positions в JSON. Автоматического преобразования нет.</p>';
  const base = `data-array-key="${escapeAttr(arrayKey)}" data-array-index="${index}"`;
  if (!['single','random'].includes(mode)) return `<p class="module-config-warning">Неизвестный режим маршрута: ${escapeHtml(mode)}. Исправьте его в расширенной конфигурации; исходные поля не изменены.</p>`;
  const rows = fastTravelVisiblePositions(row);
  if(!Array.isArray(rows))return '<p class="module-config-warning">Точки маршрута не прочитаны. Исправьте список в расширенной конфигурации.</p>';
  return `<section class="wargm-rule-section travel-destinations"><h4>Точки прибытия</h4>
    <p class="module-item-help">Одна точка — игрок всегда прибывает туда. Несколько точек — при каждом вызове команды сервер выбирает одну случайную. Например, /travel warzone с 10 точками даёт один из 10 вариантов.</p>
    <p class="module-item-help">Координаты SCUM в сантиметрах: 100 см = 1 м; Z — высота. В пределах одной поездки выбранная точка не меняется.</p>
    ${mode==='single'&&hasPositions&&positions.length>1?`<details class="module-item-advanced"><summary>Сохранён старый неиспользуемый список (${positions.length} точек)</summary><p class="module-item-help">Текущий маршрут использует только постоянную точку. Открытие окна сохраняет старые настройки; изменение списка ниже заменит неиспользуемые точки.</p></details>`:''}
    <div class="travel-point-list">${rows.map((point, pointIndex) => `<div class="travel-point-row"><b>Точка ${pointIndex+1}</b>${['X','Y','Z'].map(axis => `<label><span>${axis}, см</span><input type="number" step="any" ${base} data-travel-point="${pointIndex}" data-travel-axis="${axis}" value="${escapeAttr(point[fastTravelRouteField(point,axis)] ?? '')}" aria-label="Точка ${pointIndex+1}: ${axis}, см" /></label>`).join('')}<button type="button" class="mini-action danger" data-travel-remove="${pointIndex}"${rows.length===1?' disabled':''} aria-label="Удалить точку ${pointIndex+1}">Удалить</button></div>`).join('')}</div><button type="button" class="mini-action" data-travel-add${rows.length >= 64 ? ' disabled' : ''}>+ Добавить точку</button><p class="module-item-help">${rows.length} из 64 точек. Проверьте каждое место в игре: координаты сами по себе не подтверждают безопасную поверхность.</p></section>`;
}

function syncTravelDestination(target, options = {}) {
  if (state.selectedModule !== 'fast-travel' || !target.dataset || !target.dataset.travelAxis) return false;
  const ctx = arrayTargetRow(target, target.dataset.arrayKey, Number(target.dataset.arrayIndex));
  if (!ctx.row) return true;
  const row=ctx.row,points=fastTravelVisiblePositions(row);
  const point = Array.isArray(points) && points[Number(target.dataset.travelPoint)];
  if (!point || !['X','Y','Z'].includes(target.dataset.travelAxis)) return true;
  if (options.fromSaveFlush && target.dataset.travelEdited !== 'true') return true;
  const value = String(target.value).trim() ? Number(target.value) : NaN;
  if (!Number.isFinite(value)) {
    target.setAttribute('aria-invalid','true');
    if (options.fromSaveFlush) throw new Error('Заполните X, Y и Z каждой точки. Пустые координаты не заменяются нулём.');
  } else target.removeAttribute('aria-invalid');
  target.dataset.travelEdited='true';
  point[fastTravelRouteField(point,target.dataset.travelAxis)] = Number.isFinite(value) ? value : null;
  if(currentModuleAtlas()){
    // Editing a coordinate must not switch modes or rewrite a dormant Positions list.
    if((row[fastTravelRouteField(row,'SelectionMode')]??'single')==='single')
      row[fastTravelRouteField(row,'ArrivalPoint')]=moduleCoordinateValues(point);
  }else setFastTravelPositions(row,points);
  markArrayTargetChanged(ctx);
  return true;
}

function renderSimpleModuleItemModal(profile, arrayKey, index, row) {
  const fields = profile.fields || arrayEditors[arrayKey] || arrayEditors[arrayKey.toLowerCase()] || [];
  const stacks = fields.some(field => ['StackCount', 'RewardItemsText', 'ItemsText', 'ItemsSpec'].includes(field[0]));
  return `<div class="wargm-rule-modal simple-module-modal${stacks ? ' item-stack-modal' : ''}" data-simple-item-overlay="true" role="dialog" aria-modal="true" aria-label="${escapeAttr(profile.modalKicker)}" tabindex="-1">
    ${stacks ? '<style>@layer midway-hidden{@media(max-width:760px){.item-stack-modal .wargm-rule-modal-head{display:flex!important;flex-direction:column!important;align-items:stretch!important;gap:12px!important}.item-stack-modal .wargm-rule-modal-head>div{width:100%!important;min-width:0!important}.item-stack-modal .wargm-rule-modal-actions{display:flex!important;flex-wrap:wrap!important;justify-content:flex-start!important}.item-stack-modal .wargm-rule-modal-head p{word-break:normal!important;overflow-wrap:anywhere!important}}}</style>' : ''}
    <div class="wargm-rule-modal-card simple-module-modal-card">
      <div class="wargm-rule-modal-head">
        <div>
          <span class="wargm-modal-kicker">${escapeHtml(profile.modalKicker)}</span>
          <h3>${escapeHtml(profile.itemTitle(row, index))}</h3>
          <p>${escapeHtml(profile.itemSummary(row, index))}</p>
        </div>
        <div class="wargm-rule-modal-actions">
          <span class="wargm-mode-pill">${escapeHtml(profile.itemsTab)}</span>
          <button type="button" class="mini-action primary" data-simple-item-save="true">${escapeHtml(profile.modalSave)}</button>
          <button type="button" class="mini-action" data-simple-item-close="true">Закрыть</button>
        </div>
      </div>
      <div class="wargm-rule-layout simple-module-modal-body">
        <p class="module-item-help">«${escapeHtml(profile.modalSave)}» записывает изменения на сервер. «Закрыть» отменяет правки в этом окне.</p>
        ${profile.key === 'base-loot-collector' ? `<div data-loot-rule-preview>${lootRulePreviewHtml(row || {})}</div>` : ''}
        ${renderModuleItemFieldGroups(profile.key === 'fast-travel' ? fields.filter(field => !field[0].startsWith('ArrivalPoint.')) : fields, arrayKey, index, row || {})}
        ${profile.key === 'fast-travel' ? renderTravelDestinations(arrayKey,index,row || {}) : ''}
      </div>
    </div>
  </div>`;
}



function clearSimpleModuleItemPortal() {
  document.querySelectorAll('[data-simple-item-portal="true"]').forEach(node => node.remove());
}

function renderSimpleModuleItemPortal(config = state.moduleDraft) {
  clearSimpleModuleItemPortal();
  const profile = simpleModuleProfile();
  if (!profile) return;
  const fallbackKey = simpleModuleTabArrayKey(config || {}, profile);
  const arrayKey = state.simpleModuleEditArrayKey || fallbackKey;
  const rows = Array.isArray(config && config[arrayKey]) ? config[arrayKey] : [];
  if (!state.simpleModuleEditDraft && (!Number.isInteger(state.simpleModuleEditIndex) || !rows[state.simpleModuleEditIndex])) return;
  let modalProfile = profile;
  if (arrayKey.toLowerCase() === simpleModuleVipArrayKey(config || {}, profile).toLowerCase()) {
    modalProfile = simpleModuleListProfile(profile, 'vip-items');
  } else {
    const extra = simpleModuleExtraArrays(profile).find(entry => simpleModuleExtraArrayKey(config || {}, entry).toLowerCase() === arrayKey.toLowerCase());
    if (extra) modalProfile = simpleModuleListProfile(profile, extra.tab);
  }
  const row = state.simpleModuleEditDraft || rows[state.simpleModuleEditIndex] || {};
  const index = Number.isInteger(state.simpleModuleEditIndex) ? state.simpleModuleEditIndex : -1;
  const holder = document.createElement('div');
  holder.innerHTML = renderSimpleModuleItemModal(modalProfile, arrayKey, index, row);
  const modal = holder.firstElementChild;
  if (!modal) return;
  modal.dataset.simpleItemPortal = 'true';
  prepareModulePortalFeedback(modal);
  document.body.appendChild(modal);
  if(state.selectedModule==='fast-travel')void attachModulePointTools(modal);
  modal.addEventListener('keydown', handleModuleItemDialogKeydown);
  modal.focus({ preventScroll: true });
}

function handleModuleItemDialogKeydown(event) {
  const modal = event.currentTarget;
  if (event.key === 'Escape') {
    event.preventDefault();
    event.stopPropagation();
    if (modal.getAttribute('aria-busy') !== 'true') modal.querySelector('[data-simple-item-close]').click();
    return;
  }
  if (event.key !== 'Tab') return;
  const controls = [...modal.querySelectorAll('button, input, select, textarea, summary, [tabindex="0"]')]
    .filter(el => !el.disabled && el.getClientRects().length > 0);
  const first = controls[0], last = controls[controls.length - 1];
  if (!first) { event.preventDefault(); return; }
  if (event.shiftKey && (document.activeElement === first || document.activeElement === modal)) { event.preventDefault(); last.focus(); }
  else if (!event.shiftKey && (document.activeElement === last || document.activeElement === modal)) { event.preventDefault(); first.focus(); }
}

function simpleSettingKind(value, configuredKind) {
  if (configuredKind) return configuredKind;
  if (typeof value === 'boolean') return 'checkbox';
  if (typeof value === 'number') return 'number';
  if (Array.isArray(value)) {
    if (value.every(entry => typeof entry === 'number' && Number.isFinite(entry))) return 'number-list';
    return value.every(entry => typeof entry === 'string' && entry.trim() === entry && entry.length > 0 && !/[\r\n,]/.test(entry)) ? 'line-list' : 'json';
  }
  if (value && typeof value === 'object') return 'json';
  return 'text';
}

function simpleSettingSummary(value, kind) {
  if (value == null || (kind === 'checkbox' && typeof value !== 'boolean')) return 'не задано';
  if (kind === 'checkbox') return value === true ? 'включено' : 'выключено';
  if (kind === 'chat-lines') {
    const lines = normalizeChatLines(value);
    if (!lines.length) return 'не задано — используется динамическая справка';
    const first = lines[0].length > 54 ? `${lines[0].slice(0, 51)}...` : lines[0];
    return `${formatRussianLineCount(lines.length)} · ${first}`;
  }
  if (kind === 'number-list' || kind === 'line-list' || kind === 'mine-types') {
    const rows = Array.isArray(value) ? value : [];
    return rows.length ? rows.join(', ') : 'не задано';
  }
  if (kind === 'json') {
    if (!value || typeof value !== 'object') return 'не задано';
    return `${Object.keys(value).length} параметров`;
  }
  if (value === '' || value == null) return 'не задано';
  return String(value);
}

function simpleSettingKindLabel(kind) {
  return {
    checkbox: 'переключатель',
    number: 'число',
    text: 'текст',
    'number-list': 'список',
    'line-list': 'список',
    'chat-lines': 'строки чата',
    json: 'json'
  }[kind] || 'параметр';
}

function simpleSettingValue(object, path) {
  let value = object;
  for (const part of String(path).split('.')) {
    if (value == null || typeof value !== 'object') return undefined;
    const actual = Object.keys(value).find(key => key.toLowerCase() === part.toLowerCase());
    if (actual === undefined) return undefined;
    value = value[actual];
  }
  return value;
}

function simpleSettingMeta(profile, path, value, configured) {
  const field = configured || [];
  const presentation = typeof moduleSettingPresentation === 'function' ? moduleSettingPresentation(path, profile.key || state.selectedModule) : {};
  return {
    path,
    label: (presentation.known && presentation.label) || field[1] || configLabel(path.split('.').pop()),
    kind: presentation.choices && typeof value === 'string' ? `select:${Object.keys(presentation.choices).join('|')}` : simpleSettingKind(value, field[2]),
    listId: field[3] || '',
    hint: (presentation.known && presentation.hint) || field[4] || (typeof operatorUnitHint === 'function' ? operatorUnitHint(path) : '') || (!configured && !presentation.known ? 'Дополнительный параметр исходной конфигурации. Его назначение не описано этой версией панели; значение сохраняется без автоматического преобразования.' : ''),
    group: !configured && !presentation.known ? 'advanced' : presentation.group || 'other'
  };
}

function simpleSettingConfiguredFields(profile, config, mode) {
  const vipKey = simpleModuleVipSettingsKey(config || {}, profile);
  if (mode === 'vip') {
    return (profile.vipSettingsFields || []).map(field => [`${vipKey}.${field[0]}`, field[1], field[2], field[3], field[4]]);
  }
  return profile.settingsFields || [];
}

function simpleSettingCardsForProfile(config, profile, mode = 'settings') {
  const explicit = simpleSettingConfiguredFields(profile, config, mode);
  const seen = new Set();
  const rows = [];
  explicit.forEach(field => {
    const path = field[0];
    const value = simpleSettingValue(config || {}, path);
    seen.add(path.toLowerCase());
    rows.push({ meta: simpleSettingMeta(profile, path, value, field), value });
  });
  if (mode === 'vip') return rows;

  const excluded = new Set([
    simpleModuleArrayKey(config || {}, profile).toLowerCase(),
    simpleModuleVipArrayKey(config || {}, profile).toLowerCase(),
    simpleModuleVipSettingsKey(config || {}, profile).toLowerCase()
  ]);
  simpleModuleExtraArrays(profile).forEach(extra => excluded.add(simpleModuleExtraArrayKey(config || {}, extra).toLowerCase()));
  Object.entries(config || {}).forEach(([key, value]) => {
    const low = key.toLowerCase();
    if (profile.key === 'mine-protection' && low === 'runtimevalidated') return;
    if (excluded.has(low) || seen.has(low)) return;
    rows.push({ meta: simpleSettingMeta(profile, key, value), value });
  });
  return rows;
}

function renderSimpleSettingCard(row) {
  const meta = row.meta;
  const summary = simpleSettingSummary(row.value, meta.kind);
  const isInline = (meta.kind === 'checkbox' && typeof row.value === 'boolean') ||
    (meta.kind === 'number' && typeof row.value === 'number') ||
    ((meta.kind === 'text' || String(meta.kind).startsWith('select:')) && typeof row.value === 'string');
  if (isInline) {
    return `<article class="setting-row module-setting-row simple-setting-card is-inline">
      <div class="setting-label simple-setting-card-main"><label>${escapeHtml(meta.label)}</label>${meta.hint ? `<span>${escapeHtml(meta.hint)}</span>` : ''}</div>
      <div class="setting-control">${renderSimpleSettingControl(meta.path, meta, row.value)}</div>
    </article>`;
  }
  const side = `<div class="simple-setting-card-side">
        <button type="button" class="mini-action" data-simple-setting-open="${escapeAttr(meta.path)}">${row.value == null || (meta.kind === 'checkbox' && typeof row.value !== 'boolean') ? 'Задать значение' : 'Открыть редактор'}</button>
      </div>`;
  return `<article class="simple-setting-card">
    <div class="simple-setting-card-main">
      <span>${escapeHtml(meta.label)}</span>
      ${meta.hint ? `<small>${escapeHtml(meta.hint)}</small>` : ''}
    </div>
    <strong class="simple-setting-card-value" title="${escapeAttr(summary)}">${row.value == null || (meta.kind === 'checkbox' && typeof row.value !== 'boolean') ? 'Не задано в конфигурации' : escapeHtml(summary)}</strong>
    ${side}
  </article>`;
}

const vipMovementSettings = [
  {
    path: 'Features.HomeSystem.CooldownReductionMinutes',
    label: 'Сократить паузу между /home, мин',
    hint: 'При паузе 60 мин и сокращении на 15 мин VIP сможет вернуться домой через 45 мин. Задержка перед телепортом не меняется. Нужна настройка «VIP дома включены».',
    max: 2147483647
  },
  {
    path: 'Features.FastTravel.DiscountPercent',
    label: 'Скидка на поездки к торговцам, %',
    hint: 'Только /travel A0, B4, C2 и Z3. При скидке 25 % поездка за 1 000 обойдётся в 750. При 100 % поездка бесплатна.',
    max: 100
  }
];

function renderVipMovementSettings(config) {
  const rows = vipMovementSettings.map(({ path, label, hint, max }, index) => {
    const stored = simpleSettingValue(config, path);
    const id = 'vip-movement-' + index;
    return `<article class="setting-row module-setting-row simple-setting-card is-inline">
      <div class="setting-label simple-setting-card-main"><label for="${id}">${escapeHtml(label)}</label><span id="${id}-hint">${escapeHtml(hint)}</span></div>
      <div class="setting-control"><input type="number" id="${id}" min="0" max="${max}" step="1" value="${escapeAttr(stored === undefined ? 0 : stored)}" aria-label="${escapeAttr(label)}" aria-describedby="${id}-hint" data-simple-setting-kind="number" data-simple-setting-path="${path}" /></div>
    </article>`;
  }).join('');
  return `<section class="setting-group" data-vip-movement><h3>Перемещения VIP</h3>
    <p class="module-settings-help">Для всех действующих VIP. Ноль оставляет обычные условия. После окончания VIP снова действуют общие настройки сервера.</p>
    <div class="simple-setting-card-grid setting-list">${rows}</div>
  </section>`;
}

function validateVipMovement(config) {
  for (const { path, label, max } of vipMovementSettings) {
    const value = simpleSettingValue(config, path);
    if (value !== undefined && (!Number.isSafeInteger(value) || value < 0 || value > max)) {
      throw new Error(`«${label}» — укажите ${max === 100 ? 'целое число от 0 до 100' : 'целое число минут от 0 до 2 147 483 647'}.`);
    }
  }
}

function renderSimpleSettingsPanel(config, profile) {
  const cards = simpleSettingCardsForProfile(config, profile, 'settings');
  const groups = {general:[],timing:[],messages:[],other:[],advanced:[]};
  cards.forEach(row => (groups[row.meta.group] || groups.other).push(row));
  const titles = {general:'Работа модуля',timing:'Время и интервалы',messages:'Сообщения игрокам',other:'Параметры модуля',advanced:'Дополнительно'};
  const grouped = Object.entries(groups).filter(([,rows]) => rows.length).map(([group,rows]) => {
    const body = `<div class="simple-setting-card-grid setting-list">${rows.map(renderSimpleSettingCard).join('')}</div>`;
    return group === 'advanced'
      ? `<details class="setting-group module-advanced-settings"><summary>${titles[group]}</summary><p class="module-settings-help">Технические параметры и совместимость. Сохранённые значения не изменяются при открытии раздела.</p>${body}</details>`
      : `<section class="setting-group"><h3>${titles[group]}</h3>${body}</section>`;
  }).join('');
  return `<section class="setting-group card module-basic-settings simple-module-settings simple-settings-click-panel">
    <div class="simple-settings-head">
      <div>
        <h3><span class="icon">⚙</span> Основные настройки</h3>
        <p>Меняйте параметры прямо в строке, затем нажмите «Сохранить изменения». Для списков и сложных данных есть отдельный редактор.</p>
      </div>
    </div>
    ${profile.key === 'vip-system' ? renderVipMovementSettings(config) : ''}
    ${grouped || '<div class="muted-line">Основных параметров пока нет.</div>'}
  </section>`;
}

function renderSimpleVipSettingsPanel(config, profile) {
  const cards = simpleSettingCardsForProfile(config, profile, 'vip');
  return `<section class="setting-group card simple-vip-settings-panel">
    <div class="simple-settings-head">
      <div>
        <h3>${escapeHtml(profile.vipSettingsTitle || 'Настройки VIP')}</h3>
        <p>${escapeHtml(profile.vipSettingsSubtitle || 'Параметры меняются прямо в строке. Нажмите «Сохранить изменения», чтобы применить их.')}</p>
      </div>
    </div>
    <div class="simple-setting-card-grid">${cards.map(renderSimpleSettingCard).join('')}</div>
  </section>`;
}

function simpleSettingMetaForPath(config, profile, path) {
  const all = simpleSettingConfiguredFields(profile, config, 'settings').concat(simpleSettingConfiguredFields(profile, config, 'vip'));
  const configured = all.find(field => String(field[0]).toLowerCase() === String(path).toLowerCase());
  const value = simpleSettingValue(config || {}, path);
  return simpleSettingMeta(profile, path, value, configured);
}

function formatRussianLineCount(value) {
  const count = Math.max(0, Math.floor(Number(value) || 0));
  const lastTwo = count % 100;
  const last = count % 10;
  const word = lastTwo >= 11 && lastTwo <= 14
    ? 'строк'
    : (last === 1 ? 'строка' : (last >= 2 && last <= 4 ? 'строки' : 'строк'));
  return `${count} ${word}`;
}

function normalizeChatLines(value) {
  const raw = Array.isArray(value) ? value : [value];
  const lines = [];
  raw.forEach(entry => {
    String(entry == null ? '' : entry).replace(/\r\n?/g, '\n').split('\n').forEach(line => {
      const clean = String(line || '').trim();
      if (clean) lines.push(clean);
    });
  });
  return lines;
}

function bridgeChatMessageByteLimit() {
  const bridgeModule = (state.modules || []).find(module => String(module && module.key || '').toLowerCase() === 'bridge-safety');
  const bridgeConfig = bridgeModule && bridgeModule.config && typeof bridgeModule.config === 'object' ? bridgeModule.config : {};
  const value = getNestedValue(bridgeConfig, 'MaxChatMessageBytes') ?? getNestedValue(bridgeConfig, 'maxChatMessageBytes');
  const raw = value == null || String(value).trim() === '' || typeof value === 'boolean' ? NaN : Number(value);
  return Number.isFinite(raw) ? Math.max(16, Math.min(220, Math.floor(raw))) : 220;
}

function isChatResponseModuleKey(key) {
  const normalized = String(key || '').trim().toLowerCase();
  return normalized === 'help-response' || normalized === 'info-response';
}

function chatResponseCommandName() {
  return String(state.selectedModule || '').trim().toLowerCase() === 'info-response' ? '/info' : '/help';
}

function chatLineEditorLimits(config) {
  const linesValue = getNestedValue(config || {}, 'MaxLines');
  const bytesValue = getNestedValue(config || {}, 'MaxLineBytes');
  const rawMaxLines = linesValue == null || String(linesValue).trim() === '' ? NaN : Number(linesValue);
  const rawMaxBytes = bytesValue == null || String(bytesValue).trim() === '' ? NaN : Number(bytesValue);
  const configuredMaxLineBytes = Number.isFinite(rawMaxBytes) ? Math.max(16, Math.min(220, Math.floor(rawMaxBytes))) : 220;
  const bridgeMaxLineBytes = bridgeChatMessageByteLimit();
  return {
    maxLines: Number.isFinite(rawMaxLines) ? Math.max(1, Math.min(40, Math.floor(rawMaxLines))) : 24,
    maxLineBytes: Math.min(configuredMaxLineBytes, bridgeMaxLineBytes),
    configuredMaxLineBytes,
    bridgeMaxLineBytes
  };
}

function chatLineByteLength(value) {
  const text = String(value || '');
  if (typeof TextEncoder !== 'undefined') return new TextEncoder().encode(text).length;
  return unescape(encodeURIComponent(text)).length;
}

function chatLineCharacterCount(value) {
  return Array.from(String(value || '')).length;
}

function chatLinesForPath(path) {
  return normalizeChatLines(getNestedValue(state.moduleDraft || {}, path));
}

function setChatLinesForPath(path, lines) {
  if (!state.moduleDraft || !path) return [];
  const normalized = normalizeChatLines(lines);
  setNestedValue(state.moduleDraft, path, normalized.join('\n'));
  setModuleDraftText();
  return normalized;
}

function chatLineEditorIssues(lines, limits) {
  const issues = [];
  if (lines.length > limits.maxLines) issues.push(`Максимум ${formatRussianLineCount(limits.maxLines)}.`);
  lines.forEach((line, index) => {
    const bytes = chatLineByteLength(line);
    if (bytes > limits.maxLineBytes) issues.push(`Строка ${index + 1}: ${bytes}/${limits.maxLineBytes} байт.`);
  });
  return issues;
}

function chatResponseInteger(config, path, fallback, min, max, label, issues) {
  const key = Object.keys(config || {}).find(key => key.toLowerCase() === path.toLowerCase());
  if (key === undefined) return fallback;
  const raw = config[key];
  const value = raw == null || String(raw).trim() === '' || typeof raw === 'boolean' ? NaN : Number(raw);
  if (!Number.isFinite(value) || Math.floor(value) !== value || value < min || value > max) {
    issues.push(`${label}: укажите целое значение от ${min} до ${max}.`);
    return fallback;
  }
  return value;
}

function validateChatResponseDraft(config) {
  // Defaults bound validation only. Editing Description must not materialize
  // unrelated absent settings or overwrite unknown nested configuration.
  const issues = [];
  const bridgeMaxLineBytes = bridgeChatMessageByteLimit();
  const maxLines = chatResponseInteger(config, 'MaxLines', 24, 1, 40, 'Максимум строк', issues);
  const maxLineBytes = chatResponseInteger(config, 'MaxLineBytes', bridgeMaxLineBytes, 16, 220, 'Максимум байт на строку', issues);
  chatResponseInteger(config, 'LineDelayMs', 140, 40, 1000, 'Пауза между строками', issues);
  if (maxLineBytes > bridgeMaxLineBytes) {
    issues.push(`Максимум байт на строку не может быть выше лимита bridge: ${bridgeMaxLineBytes}.`);
  }
  const limits = { maxLines, maxLineBytes: Math.min(maxLineBytes, bridgeMaxLineBytes) };
  [
    ['Text', 'Русская версия'],
    ['EnglishText', 'Английская версия']
  ].forEach(([path, label]) => {
    const lineIssues = chatLineEditorIssues(normalizeChatLines(getNestedValue(config || {}, path)), limits);
    lineIssues.forEach(issue => issues.push(`${label}: ${issue}`));
  });
  if (issues.length) throw new Error(`Исправьте настройки ${chatResponseCommandName()} перед сохранением: ${issues.join(' ')}`);
  return limits;
}

function chatResponseLanguageMeta(path) {
  const english = String(path || '').toLowerCase().includes('english');
  const command = chatResponseCommandName();
  const fallback = command === '/info'
    ? 'Если свой текст выключен или здесь нет строк, игра покажет стандартное динамическое описание команд.'
    : 'Если свой текст выключен или здесь нет строк, игра покажет стандартную динамическую справку.';
  return english
    ? { label: 'Английская версия', fallback: 'Если она пустая, англоязычный игрок увидит русскую версию.' }
    : { label: 'Русская версия', fallback };
}



function updateChatLinesEditorFeedback(editor) {
  if (!editor) return;
  const path = editor.dataset.chatLinesPath || '';
  const lines = chatLinesForPath(path);
  const limits = chatLineEditorLimits(state.moduleDraft || {});
  const issues = chatLineEditorIssues(lines, limits);
  const summary = editor.querySelector('[data-chat-lines-summary]');
  if (summary) summary.textContent = `${formatRussianLineCount(lines.length)} / ${limits.maxLines}`;
  const feedback = editor.querySelector('[data-chat-lines-feedback]');
  if (feedback) {
    feedback.classList.toggle('is-invalid', issues.length > 0);
    feedback.textContent = issues.length ? issues.join(' ') : `Лимиты: до ${formatRussianLineCount(limits.maxLines)}, до ${limits.maxLineBytes} байт на строку.`;
  }
  const preview = editor.querySelector('[data-chat-lines-preview]');
  if (preview) {
    const language = chatResponseLanguageMeta(path);
    preview.innerHTML = lines.length
      ? lines.map((line, index) => `<div class="chat-lines-preview-row"><span>${index + 1}</span><p>${escapeHtml(line)}</p></div>`).join('')
      : `<div class="chat-lines-preview-empty">${escapeHtml(language.fallback)}</div>`;
  }
}

function syncChatLinesEditorInput(target) {
  const editor = target && target.closest && target.closest('[data-chat-lines-editor="true"]');
  if (!editor || !state.moduleDraft) return false;
  const index = Number(target.dataset.chatLinesIndex);
  const path = editor.dataset.chatLinesPath || '';
  const lines = chatLinesForPath(path);
  if (!Number.isInteger(index) || index < 0 || index >= lines.length) return false;
  lines[index] = String(target.value || '').trim();
  const normalized = setChatLinesForPath(path, lines);
  if (normalized.length !== lines.length) {
    renderSimpleSettingPortal(state.moduleDraft);
    return true;
  }
  const bytes = chatLineByteLength(normalized[index]);
  const chars = chatLineCharacterCount(normalized[index]);
  const limit = chatLineEditorLimits(state.moduleDraft).maxLineBytes;
  const over = bytes > limit;
  const row = target.closest('[data-chat-lines-row]');
  if (row) row.classList.toggle('is-invalid', over);
  const status = row && row.querySelector('[data-chat-lines-line-status]');
  if (status) {
    status.classList.toggle('is-invalid', over);
    status.textContent = `${chars} симв. · ${bytes}/${limit} байт`;
  }
  updateChatLinesEditorFeedback(editor);
  return true;
}

function appendChatLinesForEditor(editor, incoming, replaceIndex = null) {
  if (!editor || !state.moduleDraft) return { accepted: 0, rejected: 0 };
  const path = editor.dataset.chatLinesPath || '';
  const limits = chatLineEditorLimits(state.moduleDraft);
  const candidates = normalizeChatLines(incoming);
  if (!candidates.length) return { accepted: 0, rejected: 0 };
  const lines = chatLinesForPath(path);
  if (Number.isInteger(replaceIndex) && replaceIndex >= 0 && replaceIndex < lines.length) lines.splice(replaceIndex, 1);
  const available = Math.max(0, limits.maxLines - lines.length);
  const accepted = candidates.slice(0, available);
  lines.push(...accepted);
  setChatLinesForPath(path, lines);
  return { accepted: accepted.length, rejected: Math.max(0, candidates.length - accepted.length) };
}

function handleChatLinesEditorClick(evt, modal) {
  const action = evt.target && evt.target.closest && evt.target.closest('[data-chat-lines-action]');
  if (!action) return false;
  const editor = action.closest('[data-chat-lines-editor="true"]');
  if (!editor) return false;
  evt.preventDefault();
  evt.stopPropagation();
  const path = editor.dataset.chatLinesPath || '';
  const kind = action.dataset.chatLinesAction || '';
  const index = Number(action.dataset.chatLinesIndex);
  if (kind === 'append') {
    const input = editor.querySelector('[data-chat-lines-new]');
    const result = appendChatLinesForEditor(editor, input ? input.value : '');
    if (!result.accepted) toast('Введите непустую строку перед добавлением.');
    else if (result.rejected) toast(`Добавлено ${formatRussianLineCount(result.accepted)}; лимит ${formatRussianLineCount(chatLineEditorLimits(state.moduleDraft).maxLines)}.`);
  } else if (kind === 'append-bulk') {
    const input = editor.querySelector('[data-chat-lines-bulk]');
    const result = appendChatLinesForEditor(editor, input ? input.value : '');
    if (!result.accepted) toast('Вставьте хотя бы одну непустую строку.');
    else if (result.rejected) toast(`Добавлено ${formatRussianLineCount(result.accepted)}; остальные строки не поместились в лимит.`);
  } else {
    const lines = chatLinesForPath(path);
    if (!Number.isInteger(index) || index < 0 || index >= lines.length) return true;
    if (kind === 'remove') lines.splice(index, 1);
    else if (kind === 'move-up' && index > 0) [lines[index - 1], lines[index]] = [lines[index], lines[index - 1]];
    else if (kind === 'move-down' && index < lines.length - 1) [lines[index + 1], lines[index]] = [lines[index], lines[index + 1]];
    setChatLinesForPath(path, lines);
  }
  renderSimpleSettingPortal(state.moduleDraft);
  return true;
}



function renderSimpleSettingModal(config, profile, path) {
  const meta = simpleSettingMetaForPath(config || {}, profile, path);
  const value = simpleSettingValue(config || {}, path);
  return `<div class="wargm-rule-modal simple-module-modal simple-setting-modal" data-simple-setting-overlay="true" role="dialog" aria-modal="true">
    <div class="wargm-rule-modal-card simple-module-modal-card simple-setting-modal-card">
      <div class="wargm-rule-modal-head">
        <div>
          <span class="wargm-modal-kicker">Настройка параметра</span>
          <h3>${escapeHtml(meta.label)}</h3>
          <p>${escapeHtml(meta.hint || 'Редактор сложного параметра модуля.')}</p>
        </div>
        <div class="wargm-rule-modal-actions">
          <button type="button" class="mini-action primary" data-simple-setting-save="true">Сохранить настройку</button>
          <button type="button" class="mini-action" data-simple-setting-close="true">Закрыть</button>
        </div>
      </div>
      <div class="wargm-rule-layout simple-module-modal-body">
        <section class="wargm-rule-section">
          <div class="wargm-rule-section-title">
            <div><h4>${escapeHtml(meta.label)}</h4><p>После сохранения параметра общий конфиг модуля тоже будет сохранён.</p></div>
          </div>
          <div class="simple-setting-modal-field">${renderSimpleSettingControl(path, meta, value)}</div>
        </section>
      </div>
    </div>
  </div>`;
}

function clearSimpleSettingPortal() {
  document.querySelectorAll('[data-simple-setting-portal="true"]').forEach(node => node.remove());
}

function renderSimpleSettingPortal(config = state.moduleDraft) {
  clearSimpleSettingPortal();
  const profile = simpleModuleProfile();
  if (!profile || !state.simpleSettingEditPath) return;
  const holder = document.createElement('div');
  holder.innerHTML = renderSimpleSettingModal(config || {}, profile, state.simpleSettingEditPath);
  const modal = holder.firstElementChild;
  if (!modal) return;
  modal.dataset.simpleSettingPortal = 'true';
  prepareModulePortalFeedback(modal);
  document.body.appendChild(modal);
}



function updateWargmRuleSearchFilter() {
  const input = els.moduleFields && els.moduleFields.querySelector('[data-wargm-rule-search]');
  if (!input) return;
  const query = String(input.value || '').trim();
  const q = query.toLowerCase();
  state.wargmRuleSearch = query;
  let visible = 0;
  let total = 0;
  els.moduleFields.querySelectorAll('[data-wargm-rule-card]').forEach(card => {
    total += 1;
    const haystack = String(card.dataset.wargmRuleSearchText || '');
    const match = !q || haystack.includes(q);
    card.hidden = !match;
    if (match) visible += 1;
  });
  const count = els.moduleFields.querySelector('[data-wargm-rule-search-count]');
  if (count) count.textContent = `${visible} / ${total}`;
  const empty = els.moduleFields.querySelector('[data-wargm-rule-search-empty]');
  if (empty) empty.hidden = visible > 0;
}

function updateSimpleModuleSearchFilter() {
  const input = els.moduleFields && (els.moduleFields.querySelector('[data-simple-config-panel]:not([hidden]) [data-simple-item-search]') || els.moduleFields.querySelector('[data-simple-item-search]'));
  if (!input) return;
  const query = String(input.value || '').trim();
  const q = query.toLowerCase();
  state.simpleModuleSearch = query;
  let visible = 0;
  let total = 0;
  const scope = input.closest('[data-simple-config-panel]') || els.moduleFields;
  scope.querySelectorAll('[data-simple-item-card]').forEach(card => {
    total += 1;
    const haystack = String(card.dataset.simpleItemSearchText || '');
    const match = !q || haystack.includes(q);
    card.hidden = !match;
    if (match) visible += 1;
  });
  const count = scope.querySelector('[data-simple-item-search-count]');
  if (count) count.textContent = `${visible} / ${total}`;
  const empty = scope.querySelector('[data-simple-item-search-empty]');
  if (empty) empty.hidden = visible > 0;
}

function syncSimpleSettingInput(target, strictJson = false) {
  if (!target || !target.dataset || !target.dataset.simpleSettingPath || !state.moduleDraft) return false;
  const path = target.dataset.simpleSettingPath;
  const kind = target.dataset.simpleSettingKind || '';
  if (kind === 'mine-types') {
    const selected = getNestedValue(state.moduleDraft,path);
    if (!Array.isArray(selected)) throw new Error('Список типов мин не прочитан. Исходное значение не изменено.');
    const type = target.dataset.mineType;
    if (!type) return true;
    const values = selected.slice();
    if (target.checked && !values.includes(type)) values.push(type);
    if (!target.checked) for (let i=values.length-1;i>=0;i--) if(values[i]===type)values.splice(i,1);
    setNestedValue(state.moduleDraft,path,values);setModuleDraftText();return true;
  }
  let value;
  if (kind === 'optional-boolean') {
    if (!['true', 'false'].includes(target.value)) {
      if (strictJson) throw new Error(`Выберите «Вкл.» или «Выкл.» для параметра «${path}».`);
      return true;
    }
    value = target.value === 'true';
  } else if (kind === 'checkbox' || target.type === 'checkbox') {
    value = target.checked;
  } else if (kind === 'number' || target.type === 'number') {
    if (String(target.value).trim() === '') {
      if (strictJson) throw new Error(`Укажите число для параметра «${path}». Пустое поле не заменяется нулём.`);
      return true;
    }
    value = Number(target.value);
    if (!Number.isFinite(value)) throw new Error(`Некорректное число в параметре «${path}».`);
    if (target.dataset.travelRateUnit === 'per100m' && String(state.selectedModule).toLowerCase() === 'fast-travel' && path.toLowerCase() === 'ratepermeter') {
      const current = getNestedValue(state.moduleDraft, path);
      // Save flush also visits untouched controls: do not round-trip their stored number.
      if (typeof current === 'number' && value === current * 10000) return true;
      if (value < 0) throw new Error('Цена за 100 метров не может быть отрицательной.');
      value /= 10000;
    }
  } else if (kind === 'number-list') {
    value = String(target.value || '')
      .split(/\r?\n|,/)
      .map(x => Number(String(x).trim()))
      .filter(Number.isFinite);
  } else if (kind === 'line-list') {
    value = String(target.value || '')
      .split(/\r?\n|,/)
      .map(x => x.trim())
      .filter(Boolean);
  } else if (kind === 'json') {
    if (!strictJson) return true;
    try {
      value = target.value.trim() ? JSON.parse(target.value) : {};
    } catch (error) {
      if (moduleUsesLegacyConfig(state.selectedModule)) throw error;
      throw new Error(`Некорректный JSON в параметре «${path}». Проверьте кавычки, запятые и скобки.`);
    }
  } else {
    value = target.value;
  }
  setNestedValue(state.moduleDraft, path, value);
  setModuleDraftText();
  return true;
}

function arrayTargetRow(target, key, index) {
  const simplePortal = target && target.closest && target.closest('[data-simple-item-portal="true"]');
  if (simplePortal && state.simpleModuleEditDraft && String(key || '').toLowerCase() === String(state.simpleModuleEditArrayKey || '').toLowerCase()) {
    return { row: state.simpleModuleEditDraft, draft: true };
  }
  if (state.moduleDraft && Array.isArray(state.moduleDraft[key]) && state.moduleDraft[key][index]) {
    return { row: state.moduleDraft[key][index], draft: false };
  }
  return { row: null, draft: false };
}

function markArrayTargetChanged(ctx) {
  if (!ctx || ctx.draft) return;
  setModuleDraftText();
}


function renderModuleCatalog() {
  if (!els.moduleCatalogGrid || state.page !== 'modules' || els.moduleCatalog?.hidden) return;
  const mode = els.moduleCatalogMode ? els.moduleCatalogMode.value : state.catalogMode;
  const nextMode = mode === 'vehicles' ? 'vehicles' : 'items';
  if (state.catalogMode !== nextMode) state.catalogCategory = '';
  state.catalogMode = nextMode;
  const q = (els.moduleCatalogSearch ? els.moduleCatalogSearch.value : state.catalogSearch || '').trim().toLowerCase();
  state.catalogSearch = q;
  const kind = state.catalogMode === 'vehicles' ? 'vehicle' : 'item';
  const allRows = kind === 'vehicle' ? state.vehicles : state.items;
  const source = window.MidwayGameCatalog?.selectable?.(kind, allRows || []) ?? allRows;
  const categories = Array.from(new Set((source || []).map(entry => entry.category || 'Другое').filter(Boolean))).sort((a, b) => a.localeCompare(b));
  if (els.moduleCatalogCategories) {
    els.moduleCatalogCategories.innerHTML = [`<button type="button" class="${state.catalogCategory ? '' : 'active'}" data-catalog-category="">Все</button>`]
      .concat(categories.slice(0, 26).map(category => `<button type="button" class="${state.catalogCategory === category ? 'active' : ''}" data-catalog-category="${escapeAttr(category)}">${escapeHtml(category)}</button>`))
      .join('');
  }
  const filtered = (source || []).filter(entry => {
    if (state.catalogCategory && entry.category !== state.catalogCategory) return false;
    if (!q) return true;
    return [catalogValue(entry, kind), entry.name, entry.displayName, entry.category, entry.runtimeId]
      .some(value => String(value || '').toLowerCase().includes(q));
  }).slice(0, 120);
  els.moduleCatalogGrid.innerHTML = filtered.length
    ? filtered.map(entry => catalogTile(entry, kind)).join('')
    : '<div class="muted-line">Ничего не найдено.</div>';
  if (els.moduleCatalogCount) {
    els.moduleCatalogCount.textContent = `${filtered.length} / ${(source || []).length}`;
  }
  if (els.moduleCatalogSelected) {
    const selected = state.catalogSelected;
    els.moduleCatalogSelected.innerHTML = selected
      ? `<b>${escapeHtml(selected.name || selected.value)}</b><span>${escapeHtml(selected.value || '')}</span><small>${escapeHtml(selected.category || selected.kind || '')}</small>`
      : 'Ничего не выбрано.';
  }
}

function syncModuleField(target, options = {}) {
  if (typeof syncTravelDestination === 'function' && syncTravelDestination(target, options)) return;
  const guardedArray = target.dataset && target.dataset.arrayEditGuard === 'true' && !moduleUsesLegacyConfig(state.selectedModule);
  if (guardedArray) {
    if (options.fromSaveFlush && target.dataset.arrayEdited !== 'true') return;
    if (!options.fromSaveFlush) target.dataset.arrayEdited = 'true';
  }
  if (syncSimpleSettingInput(target, false)) return;

  if (target.dataset && target.dataset.battlepassItemField) {
    const key = target.dataset.arrayKey;
    const index = Number(target.dataset.arrayIndex);
    const itemIndex = Number(target.dataset.battlepassItemIndex);
    const field = target.dataset.battlepassItemField;
    const ctx = arrayTargetRow(target, key, index);
    if (!ctx.row) return;
    const reward = ctx.row;
    const sourceField = target.dataset.arrayField || '';
    const editor = battlepassItemsEditorState(reward, sourceField);
    if (!moduleUsesLegacyConfig(state.selectedModule) && !editor.editable) throw new Error(editor.reason);
    const items = battlepassRewardItems(reward, sourceField);
    if (!items[itemIndex]) throw new Error('Строка награды изменилась. Откройте её заново.');
    if (field === 'ItemId') {
      items[itemIndex].itemId = target.value;
      const rowEl = target.closest && target.closest('.battlepass-item-row');
      const thumb = rowEl && rowEl.querySelector('[data-battlepass-item-thumb]');
      if (thumb) thumb.outerHTML = catalogThumbHtml(target.value, 'item', { className: 'battlepass-item-thumb', attrs: 'data-battlepass-item-thumb="true"', allowGenerated: true });
    } else if (field === 'StackCount') {
      const value = Number(target.value);
      if (!Number.isInteger(value) || value < 0 || value > 2147483647) {
        if (options.fromSaveFlush) throw new Error(starterStackText(3));
        return;
      }
      items[itemIndex].stackCount = value;
    } else if (field === 'Quantity') {
      if (guardedArray) {
        const quantity = Number(target.value);
        if (!String(target.value).trim() || !Number.isSafeInteger(quantity) || quantity < 1 || (editor.quest && quantity > 100) || (editor.vehicle && quantity > 5)) {
          if (options.fromSaveFlush) throw new Error('Укажите целое положительное количество предмета. Пустое или неверное значение не заменяется единицей.');
          return;
        }
        items[itemIndex].quantity = quantity;
      } else {
        items[itemIndex].quantity = Math.max(1, Math.floor(Number(target.value || 1) || 1));
      }
    }
    setBattlepassRewardItems(reward, items, sourceField);
    markArrayTargetChanged(ctx);
    return;
  }

  if (target.dataset.ruleItemField) {
    const key = target.dataset.arrayKey;
    const ruleIndex = Number(target.dataset.arrayIndex);
    const itemIndex = Number(target.dataset.ruleItemIndex);
    const field = target.dataset.ruleItemField;
    if (!state.moduleDraft || !Array.isArray(state.moduleDraft[key]) || !state.moduleDraft[key][ruleIndex]) return;
    const rule = state.moduleDraft[key][ruleIndex];
    const itemKey = Array.isArray(rule.items) && !Array.isArray(rule.Items) ? 'items' : 'Items';
    const fieldKey = itemKey === 'items' ? (field === 'ItemId' ? 'itemId' : 'quantity') : field;
    if (!Array.isArray(rule[itemKey])) rule[itemKey] = [];
    if (!rule[itemKey][itemIndex]) rule[itemKey][itemIndex] = itemKey === 'items' ? { itemId: '', quantity: 1 } : { ItemId: '', Quantity: 1 };
    rule[itemKey][itemIndex][fieldKey] = target.type === 'number' ? Number(target.value || 0) : target.value;
    setModuleDraftText();
    if (field === 'ItemId') {
      const rowEl = target.closest && target.closest('.rule-item-row');
      const thumb = rowEl && rowEl.querySelector('[data-rule-item-thumb]');
      if (thumb) thumb.outerHTML = catalogThumbHtml(target.value, 'item', { className: 'rule-item-thumb', attrs: 'data-rule-item-thumb="true"', allowGenerated: true });
    }
    return;
  }

  if (target.dataset.arrayKey) {
    const key = target.dataset.arrayKey;
    const index = Number(target.dataset.arrayIndex);
    const field = target.dataset.arrayField;
    const ctx = arrayTargetRow(target, key, index);
    if (!ctx.row) return;
    const kind = target.dataset.arrayKind || '';
    let value = target.type === 'checkbox' ? target.checked : target.value;
    if (target.type === 'number') {
      if(state.selectedModule==='scheduled-events'&&currentModuleAtlas()&&key.toLowerCase()==='points'&&/^[xyz]$/i.test(field)&&
          !Number.isFinite(target.valueAsNumber)){
        setNestedValue(ctx.row,field,null);
        markArrayTargetChanged(ctx);
        return;
      }
      if (guardedArray && ((!String(target.value).trim() && field.toLowerCase() !== 'stackcount') || !Number.isFinite(Number(target.value)))) {
        if (options.fromSaveFlush) throw new Error(`Укажите число для поля «${field}». Пустое или неверное значение не заменяется нулём.`);
        return;
      }
      value = Number(target.value || 0);
    }
    else if (kind === 'number-list') {
      value = String(target.value || '')
        .split(/\r?\n|,/)
        .map(x => Number(String(x).trim()))
        .filter(Number.isFinite);
    } else if (kind === 'line-list') {
      value = String(target.value || '')
        .split(/\r?\n|,/)
        .map(x => x.trim())
        .filter(Boolean);
    }
    setNestedValue(ctx.row, field, value);
    if (field === 'DeliveryMode') {
      if (value === 'Fame') ctx.row.UiDeliveryMode = 'Fame';
      else delete ctx.row.UiDeliveryMode;
    }
    markArrayTargetChanged(ctx);
    if (state.selectedModule === 'base-loot-collector' && String(key).toLowerCase() === 'rules') updateLootRulePreview(target, ctx.row);
    return;
  }

  if (target.dataset.objectKey) {
    const key = target.dataset.objectKey;
    const field = target.dataset.objectField;
    if (!state.moduleDraft[key] || typeof state.moduleDraft[key] !== 'object') state.moduleDraft[key] = {};
    state.moduleDraft[key][field] = Number(target.value || 0);
    setModuleDraftText();
    return;
  }

  const key = target.dataset.configKey;
  if (!key || !state.moduleDraft) return;
  let value;
  if (target.type === 'checkbox') value = target.checked;
  else if (target.type === 'number') value = Number(target.value || 0);
  else if (target.dataset.configMode === 'number-list') value = target.value.split(',').map(x => Number(x.trim())).filter(Number.isFinite);
  else if (target.dataset.configMode === 'line-list') value = target.value.split(/\r?\n|,/).map(x => x.trim()).filter(Boolean);
  else if (target.dataset.configMode === 'text') value = target.value;
  else if (target.tagName === 'TEXTAREA') value = target.value.trim() ? JSON.parse(target.value) : null;
  else value = target.value;
  state.moduleDraft[key] = value;
  setModuleDraftText();
}

function handleBattlepassItemsClick(evt) {
  const add = evt.target.closest && evt.target.closest('[data-battlepass-item-add]');
  const remove = evt.target.closest && evt.target.closest('[data-battlepass-item-remove]');
  if (!add && !remove) return false;
  evt.preventDefault();
  const source = add || remove;
  const key = source.dataset.arrayKey;
  const index = Number(source.dataset.arrayIndex);
  const ctx = arrayTargetRow(source, key, index);
  if (!ctx.row) return true;
  const reward = ctx.row;
  const sourceField = source.dataset.arrayField || '';
  try {
    const editor = battlepassItemsEditorState(reward, sourceField);
    if (!moduleUsesLegacyConfig(state.selectedModule) && !editor.editable) throw new Error(editor.reason);
    const portal = source.closest && source.closest('[data-simple-item-portal="true"]');
    if (portal && !moduleUsesLegacyConfig(state.selectedModule)) syncPortalFields(portal);
    const items = battlepassRewardItems(reward, sourceField);
    if (add) {
      items.push({ itemId: editor.vehicle ? (catalogValue((state.vehicles || [])[0] || {}, 'vehicle') || 'BPC_WolfsWagen') : 'Apple_2', quantity: 1 });
    } else {
      const itemIndex = Number(remove.dataset.battlepassItemRemove);
      if (Number.isInteger(itemIndex) && itemIndex >= 0) items.splice(itemIndex, 1);
    }
    setBattlepassRewardItems(reward, items, sourceField);
    markArrayTargetChanged(ctx);
    renderModuleFields(state.moduleDraft);
  } catch (err) {
    toast(err);
  }
  return true;
}

function normalizeWargmConfigForSave(config) {
  const clone = JSON.parse(JSON.stringify(config || {}));
  const isGameStores = String(state.selectedModule || '').toLowerCase() === 'gamestores-shop';
  const rulesKey = Array.isArray(clone.Rules) ? 'Rules' : (Array.isArray(clone.rules) ? 'rules' : '');
  if (!rulesKey) return clone;
  clone[rulesKey].forEach(rule => {
    if (!rule || typeof rule !== 'object') return;
    const objectId = String(
      wargmRuleValue(rule, 'MatchItemId', '') ||
      wargmRuleValue(rule, 'MatchObjectId', '') ||
      wargmRuleValue(rule, 'MatchProductId', '') ||
      ''
    ).trim();
    if (objectId) {
      const preferred = isGameStores && wargmRuleValue(rule, 'MatchProductId', '') ? 'MatchProductId' : 'MatchItemId';
      const actual = Object.keys(rule).find(key => key.toLowerCase() === preferred.toLowerCase()) || preferred;
      rule[actual] = objectId;
    } else {
      for (const optionalKey of ['MatchItemId', 'matchItemId', 'MatchObjectId', 'matchObjectId', 'MatchGoodsId', 'matchGoodsId', 'MatchProductId', 'matchProductId']) {
        const actual = Object.keys(rule).find(key => key.toLowerCase() === optionalKey.toLowerCase());
        if (actual && rule[actual] == null) rule[actual] = '';
      }
    }
    const mode = wargmRuleMode(rule);
    if (mode === 'Fame') {
      if (Object.prototype.hasOwnProperty.call(rule, 'deliveryMode') && !Object.prototype.hasOwnProperty.call(rule, 'DeliveryMode')) {
        rule.deliveryMode = 'Fame';
        delete rule.uiDeliveryMode;
        delete rule.commandTemplate;
      } else {
        rule.DeliveryMode = 'Fame';
        delete rule.UiDeliveryMode;
        delete rule.CommandTemplate;
      }
    } else {
      delete rule.UiDeliveryMode;
      delete rule.uiDeliveryMode;
    }
  });
  return clone;
}

function normalizeFastTravelConfigForSave(config) {
  const clone = JSON.parse(JSON.stringify(config || {}));
  const outpostsKey = Array.isArray(clone.Outposts) ? 'Outposts' : (Array.isArray(clone.outposts) ? 'outposts' : '');
  if (!outpostsKey) return clone;
  clone[outpostsKey].forEach(route => {
    if (!route || typeof route !== 'object') return;
    validateFastTravelRoute(route);
  });
  return clone;
}

function syncPortalFields(portal) {
  if (!portal) return;
  portal.querySelectorAll('input, textarea, select').forEach(field => {
    syncModuleField(field, { fromSaveFlush: true });
  });
}

function flushOpenModuleEditorsForSave() {
  if (state.selectedModule === 'bot-shop' && globalThis.BotShopEditor) BotShopEditor.flush(els.moduleFields);
  if (state.selectedModule === 'dlc' && globalThis.DlcEditor) DlcEditor.flush(els.moduleFields);
  const simpleSettingPortal = document.querySelector('[data-simple-setting-portal="true"]');
  if (simpleSettingPortal && state.simpleSettingEditPath) {
    const input = simpleSettingPortal.querySelector('[data-simple-setting-path]');
    if (input) syncSimpleSettingInput(input, true);
  }

  const simpleItemPortal = document.querySelector('[data-simple-item-portal="true"]');
  if (simpleItemPortal && state.simpleModuleEditDraft) {
    syncPortalFields(simpleItemPortal);
    commitSimpleModuleItemDraft({ reset: false, render: false, message: false });
  }

  setModuleDraftText();
}

const commandAliasConfigKeys = [
  'Help', 'Info', 'Hello', 'Language',
  'SetHome', 'Home', 'Homes', 'DeleteHome',
  'PrivateMessage', 'Reply', 'PrivateMessageHistory',
  'SectorScan', 'FastTravel', 'BaseLoot', 'Rent',
  'WelcomePack', 'DailyPack', 'Battlepass', 'Dlc', 'GameStores',
  'MoneyTransfer', 'ItemUpgrade', 'Quest',
  'Allert1', 'Allert2', 'Allert3',
  'Streak', 'Bounty', 'HunterTop', 'Wargm',
  'InventoryDelete', 'Vip', 'DiscordTest',
  'Armory', 'ArmoryBack', 'Editor'
];

function normalizeCommandAliasToken(value) {
  let text = String(value || '').trim().toLowerCase().replace(/\s+/g, '');
  if (!text) return '';
  const first = text[0];
  if (first === '/' || first === '!') {
    const body = text.slice(1).replace(/^[!/]+/, '');
    if (!body) return '';
    return first === '!' ? `!${body}` : body;
  }
  return text.replace(/^[!/]+/, '');
}

function normalizeCommandAliasList(value) {
  const raw = Array.isArray(value)
    ? value
    : String(value || '').split(/\r?\n|,|;/);
  const seen = new Set();
  const out = [];
  raw.forEach(item => {
    const alias = normalizeCommandAliasToken(item);
    if (!alias || seen.has(alias)) return;
    seen.add(alias);
    out.push(alias);
  });
  return out;
}

function normalizeCommandAliasesConfigForSave(rawConfig) {
  const config = Object.assign({}, rawConfig || {});
  commandAliasConfigKeys.forEach(key => {
    if (Object.prototype.hasOwnProperty.call(config, key)) {
      config[key] = normalizeCommandAliasList(config[key]);
    }
  });
  return config;
}

function selectModuleKey(key, options = {}) {
  if (state.selectedModule !== key) {
    state.moduleSelectionGeneration = (Number(state.moduleSelectionGeneration) || 0) + 1;
  }
  state.selectedModule = key;
  window.MidwayPanelViewState?.moduleSelected(options);
  state.prioritizeModuleRead?.();
}

function moduleSaveEditorFingerprint() {
  const controls = [];
  const roots = [els.moduleFields, ...document.querySelectorAll('[data-simple-setting-portal="true"], [data-simple-item-portal="true"], [data-scheduler-job-portal="true"]')];
  roots.filter(Boolean).forEach(root => root.querySelectorAll('input, textarea, select').forEach(input => {
    controls.push([input.value, Boolean(input.checked)]);
  }));
  return JSON.stringify([state.moduleDraft, els.moduleConfig.value, state.simpleModuleEditDraft, controls]);
}

function moduleSaveContextMatches(context) {
  return state.selectedModule === context.moduleKey &&
    state.moduleSelectionGeneration === context.selectionGeneration &&
    state.apiConnectionGeneration === context.connectionGeneration &&
    state.apiBase === context.apiBase && state.apiKey === context.apiKey &&
    state.moduleDraft === context.draft &&
    (!context.portal || modulePortalActionContextMatches(context.portal)) &&
    moduleSaveEditorFingerprint() === context.editorFingerprint;
}

function validateModuleJsonEditors() {
  const validate = (field, label, allowEmpty = false) => {
    try {
      if (!allowEmpty || String(field.value).trim()) JSON.parse(field.value);
    } catch (_) {
      if (field.focus) field.focus();
      throw new Error(`Исправьте JSON в поле «${label}» перед сохранением. Настройки не отправлены.`);
    }
  };
  validate(els.moduleConfig, 'Расширенные настройки');
  const roots = [els.moduleFields, ...document.querySelectorAll('[data-simple-setting-portal="true"], [data-simple-item-portal="true"]')];
  roots.filter(Boolean).forEach(root => root.querySelectorAll('textarea').forEach(field => {
    const key = field.dataset.configKey;
    if (key && (field.dataset.configMode === 'json' ||
      (!field.dataset.configMode && typeof (state.moduleDraft || {})[key] === 'object'))) {
      validate(field, configLabel(key), true);
    } else if (field.dataset.simpleSettingKind === 'json' || field.dataset.arrayKind === 'json') {
      validate(field, field.dataset.simpleSettingPath || field.dataset.arrayField || 'Вложенные настройки', true);
    }
  }));
  if (!moduleUsesLegacyConfig(state.selectedModule)) roots.filter(Boolean).forEach(root => {
    root.querySelectorAll('input[data-simple-setting-kind="number"], select[data-simple-setting-kind="optional-boolean"]').forEach(field => {
      if (String(field.value).trim() === '' || (field.checkValidity && !field.checkValidity())) {
        if (field.focus) field.focus();
        if (state.selectedModule === 'vip-system' && field.closest?.('[data-vip-movement]')) {
          throw new Error(field.max === '100' ? 'Укажите скидку целым числом от 0 до 100 %.' : 'Укажите сокращение паузы целым числом минут от 0 до 2 147 483 647.');
        }
        throw new Error(`Проверьте значение «${field.getAttribute ? field.getAttribute('aria-label') : field.dataset.simpleSettingPath}». Настройки не отправлены.`);
      }
    });
  });
}

function validateItemDeliveryConfig(config, moduleKey) {
  if (moduleKey === 'welcome-pack') validateStarterStacks(config);
  const modules = ['daily-pack', 'welcome-pack', 'battlepass', 'wargm-shop', 'gamestores-shop', 'bot-shop', 'character-packs', 'dlc', 'item-upgrade', 'panel-quests', 'scheduled-events', 'vip-system'];
  if (!modules.includes(String(moduleKey || '').toLowerCase())) return;
  const checkId = (value, path) => {
    if (typeof value !== 'string' || !/[A-Za-z]/.test(value) || !/^[A-Za-z0-9_./:\-]+$/.test(value.trim())) {
      throw new Error(`Поле ${path}: укажите игровой ID предмета из каталога, например Sewing_kit, без пробелов. Название предмета не подходит. Настройки не отправлены.`);
    }
  };
  const walk = (value, path) => {
    if (Array.isArray(value)) { value.forEach((row, index) => walk(row, `${path}[${index}]`)); return; }
    if (!value || typeof value !== 'object' || value.Enabled === false || value.enabled === false) return;
    if (Object.keys(value).some(key => key.toLowerCase() === 'stackcount')) validateStarterStackRow(value);
    const mode = String(value.DeliveryMode || value.deliveryMode || '').toLowerCase();
    for (const [key, field] of Object.entries(value)) {
      const location = path ? `${path}.${key}` : key;
      const lower = key.toLowerCase();
      if (lower === 'itemid' && ['', 'spawnitem', 'item', 'items'].includes(mode) && field !== '') checkId(field, location);
      if (['itemstext', 'itemsspec', 'rewarditemstext'].includes(lower) && field !== '') {
        if (typeof field !== 'string') throw new Error(`Поле ${location}: нужен список ID|Количество. Настройки не отправлены.`);
        field.split(';').filter(token => token.trim()).forEach((token, index) => {
          const parts = token.split('|');
          checkId(parts[0], `${location}[${index}]`);
          if (![2, 3].includes(parts.length) || !/^\d+$/.test(parts[1].trim()) || Number(parts[1]) < 1 || Number(parts[1]) > 100 || (parts.length === 3 && (!/^\d+$/.test(parts[2].trim()) || Number(parts[2]) > 2147483647))) {
            throw new Error(`Поле ${location}[${index}]: используйте ID|Количество или ID|Количество|ЕдиницВСтопке. ${starterStackText(3)}`);
          }
        });
      }
      walk(field, location);
    }
  };
  walk(config, '');
}

async function saveSelectedModule(keepHuntForm = false) {
  const moduleKey = state.selectedModule;
  const selected = state.modules.find(module => module && module.key === moduleKey);
  const selectedKey = String(moduleKey || '').trim().toLowerCase();
  const baseline = state.moduleConfigBaselines[selectedKey] || '';
  if (!moduleConfigIsVerified(selected) || !baseline) {
    throw new Error('Сохранение заблокировано: конфиг модуля не был успешно загружен с сервера. Обновите список модулей.');
  }
  const legacy = moduleUsesLegacyConfig(moduleKey);
  if (!moduleConfigIsWritable(selected)) throw new Error(moduleConfigReadMessage('read_only'));
  const expectedRevision = legacy ? null : state.moduleConfigRevisions[selectedKey];

  // Flush and normalize one captured draft before any asynchronous boundary.
  // Validate raw editor text first: flushing must not conceal a failed JSON edit.
  validateModuleJsonEditors();
  flushOpenModuleEditorsForSave();
  const rawConfig = JSON.parse(els.moduleConfig.value);
  let config = rawConfig;
  if (isExternalShopModule(moduleKey)) config = normalizeWargmConfigForSave(rawConfig);
  if (moduleKey === 'scheduled-events') config = normalizeSchedulerConfigForSave(rawConfig);
  if (moduleKey === 'fast-travel') config = normalizeFastTravelConfigForSave(rawConfig);
  if (moduleKey === 'scheduled-events' || moduleKey === 'fast-travel') {
    const travel=moduleKey==='fast-travel', key=fastTravelRouteField(config,travel?'Outposts':'Points');
    validateModuleCoordinates(config[key],moduleConfig(moduleKey)[key],travel);
  }
  if (selectedKey === 'command-aliases') config = normalizeCommandAliasesConfigForSave(rawConfig);
  if (isChatResponseModuleKey(selectedKey)) validateChatResponseDraft(config);
  if (selectedKey === 'base-loot-collector') validateLootRulesConfig(config);
  if (selectedKey === 'mine-protection') validateMineProtectionConfig(config);
  if (selectedKey === 'point-item-spawn') PointItemSpawnEditor.validate(config);
  if (selectedKey === 'animal-hunt') AnimalHuntEditor.validate(config);
  if (selectedKey === 'vehicle-tax') VehicleTaxEditor.validate(config);
  if (selectedKey === 'virtual-garage') validateGarageSettings(config);
  if (selectedKey === 'vip-system') validateVipMovement(config);
  validateItemDeliveryConfig(config, selectedKey);
  if (selectedKey === 'midway-menu') MidwayMenuEditor.validate(config);
  if (selectedKey === 'bot-shop') BotShopEditor.validate(config);
  if (selectedKey === 'dlc') DlcEditor.validate(config);
  const body = JSON.stringify(legacy ? { name: moduleKey, config } : { name: moduleKey, config, expectedRevision });
  const context = {
    moduleKey, selectionGeneration: state.moduleSelectionGeneration,
    connectionGeneration: state.apiConnectionGeneration, apiBase: state.apiBase, apiKey: state.apiKey,
    draft: state.moduleDraft, editorFingerprint: moduleSaveEditorFingerprint(), portal: modulePortalActionContext(els.quickResult)
  };
  const route = moduleConfigReadRoute(moduleKey);
  const current = await api(route);
  if (!moduleSaveContextMatches(context)) {
    throw new Error('Сохранение отменено: модуль, подключение или черновик изменились во время проверки. Новые настройки не отправлены.');
  }
  const currentRead = readModuleConfigResult(current, moduleKey);
  const currentConfig = currentRead.available && currentRead.config;
  if (!legacy && (!currentRead.available || !currentRead.writable)) {
    throw new Error(currentRead.error || moduleConfigReadMessage('read_only'));
  }
  if (!currentConfig || moduleConfigFingerprint(currentConfig) !== baseline || (!legacy && currentRead.sourceRevision !== expectedRevision)) {
    throw new Error('Сохранение отменено: конфиг модуля изменился после загрузки. Черновик сохранён в панели; перечитайте конфиг перед повторной записью.');
  }

  // The client precheck is not atomic. Non-legacy writes also carry the original
  // strict-read revision for the server's check; a newer precheck cannot replace it.
  const sentMessage = `Запрос сохранения модуля «${moduleKey}» уже отправлен. `;
  let data;
  try {
    data = await api('/api/plugin-config', { method: 'POST', body });
  } catch (error) {
    if (!legacy && [400, 409, 428].includes(error && error.httpStatus)) {
      throw new Error('Сервер отклонил сохранение: настройки изменились, недоступны для записи или запрос не прошёл проверку. Черновик оставлен; перечитайте настройки перед повтором.');
    }
    throw new Error(sentMessage + 'Успешное сохранение не подтверждено. Черновик оставлен; проверьте конфиг перед повтором.');
  }
  if (!moduleSaveContextMatches(context)) {
    throw new Error(sentMessage + 'Текущий редактор изменился и не перезаписан. Проверьте сохранённый конфиг перед повтором.');
  }
  if (!legacy && (!data || data.saved !== true)) {
    throw new Error(sentMessage + 'Сервер не подтвердил сохранение файла. Черновик оставлен; проверьте конфиг перед повтором.');
  }
  let saved;
  try {
    // Read only this module: a full refresh could overwrite a different/newer draft.
    saved = await api(route);
  } catch (_) {
    throw new Error(sentMessage + 'Не удалось перечитать результат. Черновик оставлен; проверьте конфиг перед повтором.');
  }
  if (!moduleSaveContextMatches(context)) {
    throw new Error(sentMessage + 'Текущий редактор изменился и не перезаписан. Проверьте сохранённый конфиг перед повтором.');
  }
  const savedRead = readModuleConfigResult(saved, moduleKey);
  const savedConfig = savedRead.available && savedRead.config;
  if (!savedConfig) {
    throw new Error(sentMessage + 'Ответ чтения не содержит объекта настроек. Черновик оставлен; проверьте конфиг перед повтором.');
  }
  if (!legacy && (moduleConfigFingerprint(savedConfig) !== moduleConfigFingerprint(config) ||
    (data.configRead && data.configRead.sourceRevision !== undefined && data.configRead.sourceRevision !== savedRead.sourceRevision))) {
    throw new Error(sentMessage + 'Перечитанные настройки отличаются от отправленных или их версия изменилась. Черновик оставлен; проверьте конфиг перед повтором.');
  }
  selected.config = JSON.parse(JSON.stringify(savedConfig));
  selected.configDiagnostics = savedRead.diagnostics;
  selected.configRead = moduleConfigReadState(savedRead, moduleReadContext());
  state.moduleConfigBaselines[selectedKey] = moduleConfigFingerprint(savedConfig);
  if (!legacy) {
    if (savedRead.writable && savedRead.sourceRevision) state.moduleConfigRevisions[selectedKey] = savedRead.sourceRevision;
    else delete state.moduleConfigRevisions[selectedKey];
  }
  // A successful save intentionally rebuilds/closes its own portal. Mark only
  // after saved:true and strict readback; disconnect alone is never success.
  if (!legacy && context.portal) context.portal.portal.moduleActionSaved = context.portal.owner;
  renderModules(keepHuntForm === true && selectedKey === 'animal-hunt');
  renderCharacterPackCatalog();
  return legacy ? data : { ...data, message: 'Настройки сохранены и перечитаны. Применение в игре этим не подтверждается.' };
}

async function refreshDiagnostics(reads = panelOverviewReads()) {
  const [status, queue, matrix] = await Promise.all([
    reads.status.catch(err => ({
      bridge: { online: false, message: err && err.message ? err.message : 'status unavailable' },
      database: { online: false },
      logs: { online: false },
      error: err && err.message ? err.message : String(err || 'status unavailable')
    })),
    api('/api/queue').catch(err => ({
      available: false,
      depth: 0,
      pending: 0,
      message: err && err.message ? err.message : 'queue status unavailable'
    })),
    reads.matrix.catch(err => ({
      overall: 'unknown',
      serverCommand: { availability: 'unknown', message: err && err.message ? err.message : 'health matrix unavailable' }
    }))
  ]);
  const bridgeOnline = !!(status && status.bridge && status.bridge.online);
  updateDiagnosticSupport(status, detectDiagnosticsProblem(status, bridgeOnline));
  renderDiagnosticSummary(status, queue, matrix);
  const commandAvailability = matrix && matrix.serverCommand && matrix.serverCommand.availability
    ? matrix.serverCommand.availability
    : 'unknown';
  const statusText = bridgeOnline
    ? `Мост отвечает. Канал команд: ${commandAvailability}. Логи не читаются автоматически; каждая кнопка ниже делает отдельный ограниченный запрос.`
    : `Мост не отвечает. ${status && status.bridge && status.bridge.message ? status.bridge.message : 'Проверьте загрузку bridge и скачайте диагностический пакет.'}`;
  const queueText = queue && queue.message
    ? `${statusText}\nОчередь: ${queue.message}`
    : statusText;
  if (els.queueStatus) els.queueStatus.textContent = queueText;
  if (els.traceLog) els.traceLog.textContent = 'Trace не загружается автоматически. Нажмите ↻, чтобы получить ограниченный снимок.';
  if (els.serverLog) els.serverLog.textContent = 'SCUM.log не читается автоматически. Нажмите ↻, чтобы получить ограниченный tail.';
  if (els.runtimeLog) els.runtimeLog.textContent = 'Runtime-лог не читается автоматически. Нажмите ↻, чтобы получить ограниченный tail.';
  if (els.actionLog) els.actionLog.textContent = 'Журнал действий не читается автоматически. Нажмите ↻, чтобы получить последние записи.';
}

function renderDiagnosticSummary(status, queue, matrix = {}) {
  const bridge = status && status.bridge ? status.bridge : {};
  const queueDepth = Number(queue && queue.depth || 0);
  const pending = Number(queue && queue.pending || 0);
  const current = queue && queue.current && queue.current.label ? queue.current.label : 'idle';
  const last = queue && queue.lastDelivery ? queue.lastDelivery : null;
  if (els.diagBridge) {
    els.diagBridge.textContent = bridge.online ? 'online' : 'offline';
    els.diagBridge.className = bridge.online ? 'ok-text' : 'bad-text';
  }
  if (els.diagHeartbeat) els.diagHeartbeat.textContent = bridge.heartbeatAgeSeconds == null ? '-' : `${bridge.heartbeatAgeSeconds}s`;
  if (els.diagQueue) els.diagQueue.textContent = `${queueDepth} / pending ${pending}`;
  if (els.diagCurrent) els.diagCurrent.textContent = current;
  if (els.diagServerCommand) {
    const command = matrix && (matrix.commandChannel || matrix.serverCommand) ? (matrix.commandChannel || matrix.serverCommand) : {};
    const availability = String(command.availability || 'unknown');
    els.diagServerCommand.textContent = availability.replaceAll('_', ' ');
    els.diagServerCommand.className = availability === 'configured_not_probed'
      ? 'warn-text'
      : availability === 'not_configured' ? 'bad-text' : '';
  }
  if (els.diagRuntime) {
    const runtime = matrix && matrix.gameThread ? matrix.gameThread : {};
    const runtimeStatus = String(runtime.status || (runtime.healthy ? 'healthy' : 'unknown'));
    const runtimeAge = runtime.scheduler && runtime.scheduler.ageSeconds != null
      ? ` ${runtime.scheduler.ageSeconds}s`
      : '';
    els.diagRuntime.textContent = `${runtimeStatus.replaceAll('_', ' ')}${runtimeAge}`.trim();
    els.diagRuntime.className = runtime.healthy ? 'ok-text' : runtime.serverLikelyStalled ? 'bad-text' : 'warn-text';
  }
  if (els.diagServerLog) {
    const log = matrix && matrix.logs && matrix.logs.server ? matrix.logs.server : {};
    const age = Number(log.ageSeconds);
    els.diagServerLog.textContent = log.available === false
      ? 'unavailable'
      : Number.isFinite(age) && age >= 0 ? `${age}s` : 'unknown';
    els.diagServerLog.className = log.available === false
      ? 'bad-text'
      : Number.isFinite(age) && age <= 45 ? 'ok-text' : 'warn-text';
  }
  if (els.diagLastDelivery) {
    if (last && typeof last === 'object') {
      const receipt = auditNormalizeRecord(last);
      els.diagLastDelivery.textContent = `${last.action || 'delivery'}: ${receipt.status} ${receipt.summary}`.trim();
      els.diagLastDelivery.className = receipt.statusClass === 'is-ok' ? 'ok-text' : receipt.statusClass === 'is-bad' ? 'bad-text' : 'warn-text';
    } else {
      els.diagLastDelivery.textContent = 'none';
      els.diagLastDelivery.className = '';
    }
  }
}

function diagnosticText(data) {
  const value = unwrapApiEnvelope(data);
  if (typeof value === 'string') return value;
  try { return JSON.stringify(value == null ? {} : value, null, 2); } catch (_) { return String(value || ''); }
}

function operationsPayload(data) {
  const value = unwrapApiEnvelope(data);
  return value && typeof value === 'object' ? value : {};
}

function operationsNumber(value, fallback = 0) {
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
}

function operationsField(row, keys, fallback = '') {
  return valueFromKeys(row || {}, keys) || fallback;
}

function operationsPlayerIsOnline(player) {
  const profileId = String(player && player.profileId || '').trim();
  const steamId = String(player && player.steamId || '').trim();
  const name = normalizePlayerNameText(player && player.name);
  return (Array.isArray(state.players) ? state.players : []).some(live => {
    const liveProfile = String(valueFromKeys(live, ['profileId', 'userProfileId', 'serverUserProfileId', 'ProfileId']) || '').trim();
    const liveSteam = String(valueFromKeys(live, ['steamId', 'SteamId', 'steam', 'SteamID']) || '').trim();
    const liveName = normalizePlayerNameText(valueFromKeys(live, ['name', 'Name', 'playerName', 'nickname']));
    return (profileId && liveProfile && profileId === liveProfile) ||
      (steamId && liveSteam && steamId === liveSteam) ||
      (name && liveName && name === liveName);
  });
}

function operationsLockAggregateFor(player) {
  const rows = Array.isArray(state.operationsLockpick) ? state.operationsLockpick : [];
  const steam = String(player?.steamId || '').trim(), profile = String(player?.profileId || '').trim();
  if (steam) return rows.find(item=>String(item.steamId || '')===steam) || null;
  if (profile) return rows.find(item=>String(item.profileId || '')===profile) || null;
  return null;
}

const OPERATIONS_LOCK_REVIEW_THRESHOLDS = Object.freeze({ minimumSessions: 10, minimumAttempts: 10, successPercent: 70 });

function operationsLockAssessment(aggregate) {
  const cohort = aggregate?.schemaVersion === 2 && aggregate.assessmentReady === true ? aggregate.otherOwnerStats : null;
  const sessions = operationsNumber(cohort?.sessions);
  const successes = operationsNumber(cohort?.successes);
  const failures = operationsNumber(cohort?.failedAttempts);
  const totalAttempts = successes + failures;
  const sufficient = !!cohort && sessions >= 10 && totalAttempts >= 10;
  const flagged = sufficient && successes * 100 > totalAttempts * 70;
  const attemptRate = totalAttempts ? successes * 100 / totalAttempts : 0;
  const reasons = !cohort
    ? ['История с владельцами ещё не восстановлена или перестала обновляться. Оценка недоступна.']
    : [
      `Чужие сундуки и двери: ${formatStatNumber(sessions)} сессий, ${formatStatNumber(successes)} успешных результатов, ${formatStatNumber(failures)} записанных ошибок.`,
      sufficient
        ? `Успех по записанным попыткам: ${formatStatNumber(attemptRate, 2)}% (${successes} / ${totalAttempts}). ${flagged ? 'Выше порога 70% — требуется ручная проверка.' : 'Порог 70% не превышен.'}`
        : `Для отметки нужны минимум 10 сессий и 10 записанных попыток. Сейчас: ${sessions} / ${totalAttempts}.`,
      'Учитываются Basic, Medium и Advanced. Свои объекты, тренировочные и мировые замки, транспорт и записи без владельца исключены.',
      'Другой владелец не обязательно противник: принадлежность отряду и флагу на момент события неизвестна.',
      'Время в журнале относится к сессии. Навык взлома и длительность отдельных попыток не записаны; подозрение по времени не выставляется.'
    ];
  return { score: flagged ? 1 : 0, flagged, level: flagged ? 'high' : sufficient ? 'normal' : 'insufficient',
    label: flagged ? 'подозрительный: проверить' : sufficient ? 'порог не превышен' : 'мало данных',
    sufficient, confidence: sufficient ? 'low' : 'insufficient', confidenceLabel: sufficient ? `${sessions} сессий в выборке` : 'мало данных',
    reasons, sessions, successes, totalAttempts, attemptRate };
}

function renderOperationsSuspiciousList() {
  let panel = document.getElementById('operationsSuspiciousList');
  if (!panel) {
    const layout = document.querySelector('#page-statistics .statistics-layout');
    if (!layout) return;
    panel = document.createElement('section'); panel.id = 'operationsSuspiciousList'; panel.className = 'panel';
    panel.style.marginBottom = '16px'; layout.before(panel);
    panel.addEventListener('click', event => {
      const button = event.target.closest('[data-suspect-profile]');
      if (button) selectOperationsPlayer(button.dataset.suspectProfile).catch(toast);
    });
  }
  const query = String(els.operationsStatsSearch?.value || '').trim().toLowerCase();
  const all = (state.operationsLockpick || []).filter(item => operationsLockAssessment(item).flagged);
  const rows = all.filter(item => !query || [item.name,item.steamId,item.profileId].join(' ').toLowerCase().includes(query));
  const unavailable = state.operatorLocksAvailable === false;
  panel.innerHTML = `<h2>Подозрительные · ${all.length}</h2>
    <p class="hint">Чужие сундуки и двери: от 10 сессий и 10 записанных попыток, успех строго больше 70%. Это очередь ручной проверки, не вероятность читерства. Автобана нет.</p>
    ${state.operationsLockpickMeta?.assessmentReady === false ? '<p class="hint">Идёт восстановление истории или чтение журналов недоступно. Новые отметки временно не выставляются.</p>' : ''}
    ${unavailable ? '<p class="hint">Обновление истории недоступно. Показаны ранее полученные данные.</p>' : ''}
    <div style="display:grid;gap:8px;max-height:360px;overflow:auto">${rows.map(item => {
      const a = operationsLockAssessment(item);
      return `<button type="button" class="btn" style="display:block;text-align:left;white-space:normal;overflow-wrap:anywhere;font:inherit;text-transform:none" data-suspect-profile="${escapeAttr(item.profileId)}">
        <strong style="display:inline;font:inherit;font-weight:600">${escapeHtml(item.name || item.steamId)}</strong> · ${escapeHtml(item.steamId)}<br>
        ${escapeHtml(formatStatNumber(a.attemptRate,2))}%: ${a.successes} / ${a.totalAttempts} попыток, ${a.sessions} сессий.<br>
        Причина: превышен порог успеха на сундуках или дверях другого владельца. Открыть записи и типы замков →
      </button>`;
    }).join('') || '<p class="hint">По доступным данным и текущему поиску совпадений нет.</p>'}</div>`;
}

function operationsLogTime(event) {
  // A wall clock in the SCUM log has no proven timezone. Never apply a
  // browser-local UTC conversion to the compatibility timestampUtc field.
  return String(event.timestampUtc || '').replace('T',' ').replace(/Z$/, '') + ' (время журнала)';
}


function operationsLockRanking() {
  const sort = String(els.operationsStatsSort && els.operationsStatsSort.value || '').trim();
  if (sort === 'property-lock-rate') return {key:'successRate', property:true};
  if (sort === 'property-lock-successes') return {key:'successes', property:true};
  if (sort === 'property-lock-attempts') return {key:'attempts', property:true};
  if (sort === 'lock-review') return { key: 'reviewScore', label: 'проверка', apiSort: 'successes', assessment: true };
  if (sort === 'lock-session-rate') return { key: 'successRate', label: 'сессий', apiSort: 'successRate' };
  if (sort === 'lock-attempt-rate') return { key: 'attemptSuccessRate', label: 'попыток', apiSort: 'attemptSuccessRate' };
  return null;
}

function operationsLockRankingValue(player, ranking = operationsLockRanking()) {
  if (ranking?.property) return window.ScumPlayerTools.peekLocks(player)?.[ranking.key] ?? -1;
  const aggregate = operationsLockAggregateFor(player);
  if (ranking && ranking.assessment) return operationsLockAssessment(aggregate).score;
  return ranking && aggregate ? operationsNumber(aggregate[ranking.key]) : 0;
}

function operationsDuration(minutes) {
  const total = Math.max(0, Math.round(operationsNumber(minutes)));
  const days = Math.floor(total / 1440);
  const hours = Math.floor((total % 1440) / 60);
  const mins = total % 60;
  if (days) return `${days} д ${hours} ч`;
  if (hours) return `${hours} ч ${mins} мин`;
  return `${mins} мин`;
}

function operationsHumanField(key) {
  const labels = {
    kills: 'Убийства всего',
    prisoner_kills: 'Убийства игроков',
    puppets_killed: 'Убийства зомби',
    animals_killed: 'Убийства животных',
    headshots: 'Хедшоты',
    deaths: 'Смерти',
    minutes_survived: 'Время в игре',
    locks_picked: 'Вскрытия замков',
    shots_fired: 'Выстрелы',
    shots_hit: 'Попадания',
    fame_points: 'Очки славы',
    last_login_time: 'Последний вход',

    // SCUM.db animal counters.
    crows_killed: 'Убито ворон',
    seagulls_killed: 'Убито чаек',
    horses_killed: 'Убито лошадей',
    boars_killed: 'Убито кабанов',
    bears_killed: 'Убито медведей',
    goats_killed: 'Убито коз',
    deers_killed: 'Убито оленей',
    chickens_killed: 'Убито куриц',
    rabbits_killed: 'Убито кроликов',
    donkeys_killed: 'Убито ослов',
    wolves_killed: 'Убито волков',

    // SCUM.db survival and activity counters.
    alcohol_drank: 'Выпито алкоголя',
    animals_skinned: 'Освежевано животных',
    archery_kills: 'Убийства из лука',
    arrows_crafted: 'Изготовлено стрел',
    bare_handed_kills: 'Убийства голыми руками',
    bullets_crafted: 'Изготовлено патронов',
    clothing_crafted: 'Изготовлено одежды',
    containers_looted: 'Обыскано контейнеров',
    deaths_by_prisoners: 'Смерти от игроков',
    diarrheas: 'Диарея',
    distance_sailed: 'Расстояние под парусом',
    distance_travel_by_boat: 'Расстояние на лодке',
    distance_travelled_by_foot: 'Расстояние пешком',
    distance_travelled_in_vehicle: 'Расстояние на транспорте',
    distance_travelled_swimming: 'Расстояние вплавь',
    doors_claimed: 'Захвачено дверей',
    drone_kills: 'Убийства дронов',
    firearm_kills: 'Убийства из огнестрельного оружия',
    foliage_cut: 'Срублено растительности',
    food_eaten: 'Съедено еды',
    guns_crafted: 'Изготовлено оружия',
    heart_attacks: 'Сердечные приступы',
    highest_damage_taken: 'Максимальный полученный урон',
    highest_fat: 'Максимальный процент жира',
    highest_muscle_mass: 'Максимальная мышечная масса',
    highest_positive_fame_points: 'Максимум положительной славы',
    highest_weight_carried: 'Максимальный переносимый вес',
    items_picked_up: 'Подобрано предметов',
    items_put_into_containers: 'Предметов положено в контейнеры',
    last_fame_point_award_consecutive_days: 'Дней подряд с наградой славы',
    lights_fired: 'Использовано осветительных средств',
    liquid_drank: 'Выпито жидкости',
    longest_animal_kill_distance: 'Дальняя дистанция убийства животного',
    longest_kill_distance: 'Дальняя дистанция убийства',
    lowest_negative_fame_points: 'Минимум отрицательной славы',
    melee_kills: 'Убийства в ближнем бою',
    melee_weapon_hits: 'Попадания оружием ближнего боя',
    melee_weapon_swings: 'Взмахи оружием ближнего боя',
    melee_weapons_crafted: 'Изготовлено оружия ближнего боя',
    mushrooms_eaten: 'Съедено грибов',
    overdose: 'Передозировки',
    players_knocked_out: 'Игроки выведены из строя',
    puppets_knocked_out: 'Зомби выведены из строя',
    sentry_kills: 'Убийства турелей',
    starvation: 'Смерти от голода',
    teeth_lost: 'Потеряно зубов',
    times_caught_by_shark: 'Нападения акулы',
    times_escaped_shark_bite: 'Спасения от укуса акулы',
    times_mauled_by_bear: 'Нападения медведя',
    total_calories_intake: 'Получено калорий',
    total_defecations: 'Дефекации',
    total_urinations: 'Мочеиспускания',
    vomits: 'Рвота',
    wounds_patched: 'Обработано ран',

    // SCUM.db fishing_stats counters.
    fish_caught: 'Поймано рыбы',
    fish_kept: 'Оставлено рыбы',
    fish_released: 'Отпущено рыбы',
    lines_broken: 'Оборвано лесок',
    heaviest_fish_caught: 'Самая тяжёлая рыба',
    longest_fish_caught: 'Самая длинная рыба',
    bass_caught: 'Поймано окуней',
    catfish_caught: 'Поймано сомов',
    pike_caught: 'Поймано щук',
    carp_caught: 'Поймано карпов',
    amur_caught: 'Поймано амуров',
    bleak_caught: 'Поймано уклеек',
    chub_caught: 'Поймано голавлей',
    ruffe_caught: 'Поймано ершей',
    prussian_carp_caught: 'Поймано карасей',
    crucian_carp_caught: 'Поймано серебряных карасей',
    sardine_caught: 'Поймано сардин',
    dentex_caught: 'Поймано зубанов',
    orata_caught: 'Поймано дорад',
    tuna_caught: 'Поймано тунца'
  };
  if (labels[key]) return labels[key];
  return String(key || '').replace(/_/g, ' ').replace(/\b\w/g, ch => ch.toUpperCase());
}

function operationsValueHtml(key, value) {
  if (value === undefined || value === null || value === '') return '<span class="muted-line">нет данных</span>';
  if (key === 'minutes_survived') return escapeHtml(operationsDuration(value));
  if (key === 'last_login_time') return escapeHtml(formatShortDateTime(value));
  if (typeof value === 'number' || /^-?\d+(?:\.\d+)?$/.test(String(value))) {
    return escapeHtml(formatStatNumber(value, String(value).includes('.') ? 2 : 0));
  }
  return escapeHtml(String(value));
}

function operationsStatsRows(player, fishingStats = {}) {
  if (!player || typeof player !== 'object') return [];
  const fishing = fishingStats && typeof fishingStats === 'object' ? fishingStats : {};
  const merged = { ...player, ...fishing };
  const fishingKeys = ['fish_caught', 'fish_kept', 'fish_released', 'lines_broken', 'heaviest_fish_caught', 'longest_fish_caught', 'bass_caught', 'catfish_caught', 'pike_caught', 'carp_caught', 'amur_caught', 'bleak_caught', 'chub_caught', 'ruffe_caught', 'prussian_carp_caught', 'crucian_carp_caught', 'sardine_caught', 'dentex_caught', 'orata_caught', 'tuna_caught'];
  const groups = [
    { title: 'Бой и выживание', keys: ['kills', 'prisoner_kills', 'puppets_killed', 'animals_killed', 'headshots', 'deaths', 'minutes_survived', 'shots_fired', 'shots_hit', 'fame_points'] },
    { title: 'Животные по видам', keys: Object.keys(merged).filter(key => /_killed$/i.test(key) && !['puppets_killed', 'animals_killed'].includes(key)) },
    { title: 'Рыбалка', keys: fishingKeys },
    { title: 'Прочие показатели SCUM', keys: Object.keys(merged).filter(key => !['profileId', 'steamId', 'name', 'lastLoginTime', 'last_login_time', 'user_profile_id'].includes(key) && !['kills', 'prisoner_kills', 'puppets_killed', 'animals_killed', 'headshots', 'deaths', 'minutes_survived', 'shots_fired', 'shots_hit', 'fame_points'].includes(key) && !fishingKeys.includes(key) && !/_killed$/i.test(key)).sort() }
  ];
  return groups.map(group => {
    const seen = new Set();
    const items = group.keys.filter(key => {
      if (seen.has(key) || merged[key] === undefined || merged[key] === null) return false;
      seen.add(key);
      return true;
    }).map(key => {
      const label = operationsHumanField(key);
      return `<div class="statistics-metric"><span title="${escapeHtml(label)}">${escapeHtml(label)}</span><strong>${operationsValueHtml(key, merged[key])}</strong></div>`;
    }).join('');
    return items ? `<section class="statistics-group"><h3>${escapeHtml(group.title)}</h3><div class="statistics-metric-grid">${items}</div></section>` : '';
  }).filter(Boolean).join('');
}

function operationsDerivedPercent(part, total) {
  const denominator = operationsNumber(total);
  return denominator > 0 ? `${formatStatNumber(operationsNumber(part) * 100 / denominator, 1)}%` : 'нет данных';
}

function operationsDerivedRows(player) {
  const kills = operationsNumber(player && player.kills);
  const deaths = operationsNumber(player && player.deaths);
  const minutes = operationsNumber(player && player.minutes_survived);
  const kd = deaths > 0 ? formatStatNumber(kills / deaths, 2) : (kills > 0 ? 'без смертей' : 'нет данных');
  const killsPerHour = minutes > 0 ? formatStatNumber(kills / (minutes / 60), 2) : 'нет данных';
  const metrics = [
    ['K/D', kd],
    ['Доля хедшотов от убийств', operationsDerivedPercent(player && player.headshots, kills)],
    ['Точность стрельбы', operationsDerivedPercent(player && player.shots_hit, player && player.shots_fired)],
    ['Доля убийств игроков', operationsDerivedPercent(player && player.prisoner_kills, kills)],
    ['Доля убийств животных', operationsDerivedPercent(player && player.animals_killed, kills)],
    ['Убийств в час', killsPerHour]
  ];
  const items = metrics.map(([label, value]) => `<div class="statistics-metric"><span title="${escapeHtml(label)}">${escapeHtml(label)}</span><strong>${escapeHtml(value)}</strong></div>`).join('');
  return `<section class="statistics-group"><h3>Производные показатели</h3><div class="statistics-metric-grid">${items}</div><p class="hint">Расчёт выполняется из накопительных счётчиков SCUM.db. «Нет данных» означает, что знаменатель не был записан.</p></section>`;
}

function renderOperationsLockBreakdown(title, items, valueLabel) {
  if (!Array.isArray(items) || !items.length) return '';
  const rows = items.slice(0, 12).map(item => `
    <div class="statistics-lock-breakdown-row">
      <strong title="${escapeHtml(item.name || 'Не указан')}">${escapeHtml(item.name || 'Не указан')}</strong>
      <span>${escapeHtml(formatStatNumber(item.sessions))} сессий · ${escapeHtml(formatStatNumber(item.successes))} успешно</span>
      <b>${escapeHtml(formatStatNumber(item.successRate, 1))}% / ${escapeHtml(formatStatNumber(item.attemptSuccessRate, 1))}%<small>${escapeHtml(formatStatNumber(item.averageSuccessElapsedSeconds, 2))} с в среднем</small></b>
    </div>`).join('');
  return `<div class="statistics-lock-breakdown"><h4>${escapeHtml(title)}</h4><small>${escapeHtml(valueLabel)}</small>${rows}</div>`;
}

function renderOperationsLockAssessment(aggregate) {
  const assessment = operationsLockAssessment(aggregate);
  const reasons = assessment.reasons.map(reason => `<li>${escapeHtml(reason)}</li>`).join('');
  const score = assessment.flagged ? '!' : '—';
  return `
    <section class="statistics-lock-review is-${escapeAttr(assessment.level)}">
      <div class="statistics-lock-review-score"><strong>${score}</strong><span>приоритет проверки</span></div>
      <div class="statistics-lock-review-copy">
        <div><strong>${escapeHtml(assessment.label)}</strong><span class="statistics-confidence is-${escapeAttr(assessment.confidence)}">${escapeHtml(assessment.confidenceLabel)}</span></div>
        <ul>${reasons}</ul>
        <p>Индикатор формирует очередь ручной проверки и не является доказательством нарушения или основанием для автоматического бана.</p>
      </div>
    </section>`;
}

function operationsActivityCategoryLabel(category) {
  return ({ 'player-property': 'Постройки и контейнеры других игроков', 'player-vehicle': 'Транспорт других игроков', world: 'Объекты мира без владельца', self: 'Собственное имущество', practice: 'Тренировочные объекты', unknown: 'Владелец не прочитан' })[category] || 'Владелец не прочитан';
}

function renderOperationsActivityCategories(aggregate) {
  const categories = aggregate && aggregate.categoryStats;
  if (!Array.isArray(categories)) return '<p class="hint">Разделение по владельцу появится после обновления сборщика статистики.</p>';
  const rows = ['player-property', 'player-vehicle', 'world', 'self', 'practice', 'unknown'].map(key => {
    const row = categories.find(item => item.name === key);
    if (!row) return '';
    const attempts = operationsNumber(row.successes) + operationsNumber(row.failedAttempts);
    return `<div class="statistics-lock-breakdown-row"><strong>${escapeHtml(operationsActivityCategoryLabel(key))}</strong><span>${escapeHtml(formatStatNumber(row.successes))} успешно / ${escapeHtml(formatStatNumber(row.sessions))} сессий<br>${escapeHtml(formatStatNumber(attempts))} записанных попыток</span><b>${row.sessions ? escapeHtml(formatStatNumber(row.successRate, 1)) + '%' : '—'} / ${attempts ? escapeHtml(formatStatNumber(row.attemptSuccessRate, 1)) + '%' : '—'}</b></div>`;
  }).join('');
  return `<div class="statistics-lock-breakdown"><h4>По принадлежности объекта</h4><small>Успех сессий / успех записанных попыток. Объекты без владельца относятся к миру; записи с нечитаемым владельцем выделены отдельно.</small>${rows}</div>`;
}

async function copyOperationsSteamId(button) {
  const steamId = String(button.dataset.copySteamid || '');
  if (!/^\d{17}$/.test(steamId)) return false;
  const copied = await window.ScumPlayerTools.copyText(steamId, button);
  button.textContent = copied ? 'SteamID скопирован' : 'Выделите SteamID рядом и нажмите Ctrl+C';
  return copied;
}

document.addEventListener('click', event => {
  const button = event.target.closest && event.target.closest('[data-copy-steamid]');
  if (!button || button.disabled) return;
  event.preventDefault();
  event.stopPropagation();
  void copyOperationsSteamId(button);
});

function renderOperationsLockpick(lockPicking, activity = 'lockpick') {
  const defusal = activity === 'defusal';
  if (!defusal) return window.ScumPlayerTools.renderLocks(lockPicking?.playerPropertyStats);
  const aggregate = Array.isArray(lockPicking && lockPicking.players) ? lockPicking.players[0] : null;
  const events = Array.isArray(lockPicking && lockPicking.events) ? lockPicking.events : [];
  if (!aggregate && !events.length) return `<div class="statistics-empty-line">В доступной истории нет записанных ${defusal ? 'разминирований замков' : 'взломов'} этого игрока. Процент успеха неизвестен.</div>`;
  const sessions = operationsNumber(aggregate && aggregate.sessions);
  const successes = operationsNumber(aggregate && aggregate.successes);
  const failedAttempts = operationsNumber(aggregate && aggregate.failedAttempts);
  const failedSessions = aggregate && Object.prototype.hasOwnProperty.call(aggregate, 'failedSessions') ? operationsNumber(aggregate.failedSessions) : Math.max(0, sessions - successes);
  const totalAttempts = aggregate && Object.prototype.hasOwnProperty.call(aggregate, 'totalAttempts') ? operationsNumber(aggregate.totalAttempts) : successes + failedAttempts;
  const sessionRate = aggregate && Object.prototype.hasOwnProperty.call(aggregate, 'successRate') ? operationsNumber(aggregate.successRate) : (sessions ? successes * 100 / sessions : 0);
  const attemptRate = aggregate && Object.prototype.hasOwnProperty.call(aggregate, 'attemptSuccessRate') ? operationsNumber(aggregate.attemptSuccessRate) : (totalAttempts ? successes * 100 / totalAttempts : 0);
  const averageSuccessSeconds = operationsNumber(aggregate && aggregate.averageSuccessElapsedSeconds);
  const minimumSeconds = operationsNumber(aggregate && aggregate.minimumElapsedSeconds);
  const failedAttemptsPerSession = sessions > 0 ? failedAttempts / sessions : 0;
  const types = aggregate && aggregate.lockTypes ? Object.entries(aggregate.lockTypes).map(([key, value]) => `<span class="statistics-lock-type">${escapeHtml(key)}: ${escapeHtml(formatStatNumber(value))}</span>`).join('') : '';
  const eventHtml = events.slice(0, 100).map(event => `
    <article class="statistics-lock-event ${event.success ? 'is-success' : 'is-failed'}">
      <div><strong>${escapeHtml(event.success ? 'Успешно' : 'Неудачно')}</strong><span>${escapeHtml(operationsLogTime(event))}</span></div>
      <p>${escapeHtml(event.targetObject || 'объект не указан')} · ${escapeHtml(event.lockType || 'тип не указан')}</p>
      <small>${escapeHtml(formatStatNumber(event.elapsedSeconds, 2))} с за сессию · неудачных попыток: ${escapeHtml(formatStatNumber(event.failedAttempts))}</small>
      <p>${escapeHtml(operationsActivityCategoryLabel(event.category))} · Владелец: ${escapeHtml(event.ownerSteamId || event.ownerProfileId || 'не прочитан')}${defusal ? '' : (event.reviewEligible ? ' · входит в выборку чужих сундуков/дверей' : ' · исключено из подозрительной выборки')}</p>
      <details><summary>Источник и исходная запись</summary><small>${escapeHtml(event.logFile || '')} · ${escapeHtml(event.eventId || '')}</small><pre style="white-space:pre-wrap;overflow-wrap:anywhere">${escapeHtml(event.raw || '')}</pre></details>
    </article>`).join('');
  return `
    <div class="statistics-lock-kpis">
      ${lockPicking.assessmentReady === false ? '<p class="hint">История перечитывается. Показатели пока неполные; дождитесь завершения загрузки.</p>' : ''}
      <article class="lock-rate-primary"><strong>${sessions ? escapeHtml(formatStatNumber(sessionRate, 1)) + '%' : '—'}</strong><span>Успех сессий — все категории</span><small>${successes} из ${sessions} сессий</small></article>
      <article class="lock-rate-primary"><strong>${totalAttempts ? escapeHtml(formatStatNumber(attemptRate, 1)) + '%' : '—'}</strong><span>Успех записанных попыток</span><small>${successes} из ${totalAttempts} попыток</small></article>
      <article><strong>${escapeHtml(formatStatNumber(failedSessions))}</strong><span>неудачных сессий</span></article>
      <article><strong>${escapeHtml(formatStatNumber(operationsNumber(aggregate && aggregate.averageElapsedSeconds), 2))} с</strong><span>среднее время сессии</span></article>
      <article><strong>${averageSuccessSeconds > 0 ? `${escapeHtml(formatStatNumber(averageSuccessSeconds, 2))} с` : '—'}</strong><span>среднее успешной сессии</span></article>
      <article><strong>${minimumSeconds > 0 ? `${escapeHtml(formatStatNumber(minimumSeconds, 2))} с` : '—'}</strong><span>минимум по сессиям</span></article>
      <article><strong>${escapeHtml(formatStatNumber(failedAttemptsPerSession, 2))}</strong><span>ошибок на сессию</span></article>
    </div>
    <div class="statistics-lock-quality">Успех сессий = успешные результаты / записанные сессии. Записанные попытки = успешные результаты + счётчик Failed attempts. Сессия без успеха и без ошибок не добавляет попытку. Время — за всю сессию, не за отдельную попытку. Навык в момент события и точный таймер попытки неизвестны. История ограничена последними 5000 сохранёнными событиями (до 8 МиБ); всего распознано в текущей выборке: ${escapeHtml(formatStatNumber(lockPicking.eventsParsed))}.</div>
    ${renderOperationsActivityCategories(aggregate)}
    ${defusal ? '' : `<details class="statistics-review-details" open><summary>Оценка для администратора — не доказательство нарушения</summary>${renderOperationsLockAssessment(aggregate)}</details>`}
    ${renderOperationsLockBreakdown('Чужие сундуки и двери — по типу замка', aggregate && aggregate.otherOwnerLockTypeStats, 'Только эта выборка используется для отметки. Процент сессий / процент записанных попыток.')}
    ${types ? `<div class="statistics-lock-types">${types}</div>` : ''}
    ${renderOperationsLockBreakdown('По типу замка', aggregate && aggregate.lockTypeStats, 'Сначала процент сессий, затем процент записанных попыток.')}
    ${renderOperationsLockBreakdown('По объекту', aggregate && aggregate.targetStats, 'Сначала процент сессий, затем процент записанных попыток.')}
    <div class="statistics-lock-events">${eventHtml || '<div class="statistics-empty-line">Последние события не загружены.</div>'}</div>`;
}

function renderOperationsStatsList() {
  if (!els.operationsStatsList) return;
  const rows = Array.isArray(state.operationsStatsPlayers) ? state.operationsStatsPlayers : [];
  if (!rows.length) {
    els.operationsStatsList.innerHTML = '<div class="statistics-empty-line">Профили не найдены.</div>';
    const pager = document.getElementById('statisticsPager');
    if (pager) pager.innerHTML = '';
    return;
  }
  const ranking = operationsLockRanking();
  if (els.operationsStatsLockColumn) {
    els.operationsStatsLockColumn.textContent = 'Взлом имущества';
  }
  const pageSize = 60;
  const pageCount = Math.max(1, Math.ceil(rows.length / pageSize));
  state.operatorStatsPage = Math.min(pageCount - 1, Math.max(0, state.operatorStatsPage || 0));
  const pageStart = state.operatorStatsPage * pageSize;
  const pager = document.getElementById('statisticsPager');
  if (pager) pager.innerHTML = `<button class="btn" data-stats-page="-1" ${!pageStart ? 'disabled' : ''}>← Назад</button><span>${pageStart + 1}–${Math.min(rows.length,pageStart + pageSize)} из ${rows.length}</span><button class="btn" data-stats-page="1" ${state.operatorStatsPage + 1 === pageCount ? 'disabled' : ''}>Далее →</button>`;
  els.operationsStatsList.innerHTML = rows.slice(pageStart,pageStart + pageSize).map(player => {
    const profileId = String(player.profileId || '');
    const online = operationsPlayerIsOnline(player);
    const locks = window.ScumPlayerTools.peekLocks(player);
    const assessment = {level:'neutral'};
    const lockValue = ranking?.property && ranking.key !== 'successRate'
      ? (locks ? formatStatNumber(locks[ranking.key]) : '—')
      : locks?.successRate != null ? `${formatStatNumber(locks.successRate, 1)}%` : '—';
    const lockLabel = locks ? `${formatStatNumber(locks.successes)} успешных · ${formatStatNumber(locks.attempts)} попыток` : 'нет данных';
    return `<button type="button" class="statistics-player-row ${profileId === state.selectedOperationsProfileId ? 'is-selected' : ''}" data-operations-profile="${escapeAttr(profileId)}">
      <span class="statistics-player-status ${online ? 'is-online' : 'is-offline'}" title="${online ? 'В сети' : 'Оффлайн'}" aria-label="${online ? 'В сети' : 'Оффлайн'}"></span>
      <span class="statistics-player-main"><strong>${escapeHtml(player.name || 'Без имени')}</strong><small>${escapeHtml(player.steamId || `профиль ${profileId}`)}</small></span>
      <span class="statistics-player-figures"><b>${escapeHtml(formatStatNumber(player.kills))}</b><small>убийств</small></span>
      <span class="statistics-player-figures"><b>${escapeHtml(formatStatNumber(player.headshots))}</b><small>хедшотов</small></span>
      <span class="statistics-player-figures statistics-player-review is-${escapeAttr(assessment.level)}"><b>${escapeHtml(lockValue)}</b><small title="${escapeAttr(lockLabel)}">${escapeHtml(lockLabel)}</small></span>
    </button>`;
  }).join('');
}

function renderOperationsStatsDetail() {
  if (!els.operationsStatsDetail) return;
  const detail = state.operationsDetail;
  const player = detail && detail.player;
  if (player && typeof workspaceRenderStatistics === 'function') { workspaceRenderStatistics(detail); return; }
  if (!player) {
    els.operationsStatsDetail.innerHTML = '<div class="statistics-detail-empty">Выбери игрока из списка.</div>';
    if (els.operationsStatsDetailTitle) els.operationsStatsDetailTitle.textContent = 'Профиль игрока';
    if (els.operationsStatsDetailSource) els.operationsStatsDetailSource.textContent = 'Выбери игрока слева.';
    return;
  }
  const online = operationsPlayerIsOnline(player);
  const lockPicking = detail.lockPicking || {};
  const fishingEnvelope = detail.fishingStats || {};
  const fishingStats = fishingEnvelope.available && fishingEnvelope.stats && typeof fishingEnvelope.stats === 'object' ? fishingEnvelope.stats : {};
  const cumulativeLocks = operationsField(player, ['locks_picked'], 0);
  if (els.operationsStatsDetailTitle) els.operationsStatsDetailTitle.textContent = player.name || 'Профиль игрока';
  if (els.operationsStatsDetailSource) els.operationsStatsDetailSource.textContent = `${online ? 'в сети' : 'оффлайн'} · SteamID ${player.steamId || '-'}`;
  els.operationsStatsDetail.innerHTML = `
    <div class="statistics-detail-hero">
      <div><span class="statistics-detail-kicker">ПРОФИЛЬ ${escapeHtml(player.profileId || '-')}</span><h3>${escapeHtml(player.name || 'Без имени')}</h3><small>Последний вход: ${escapeHtml(formatShortDateTime(player.lastLoginTime || player.last_login_time))}</small></div>
      <span class="statistics-status ${online ? 'is-online' : 'is-offline'}">${online ? 'В сети' : 'Оффлайн'}</span>
    </div>
    <div class="statistics-detail-kpis">
      <article><strong>${escapeHtml(formatStatNumber(player.kills))}</strong><span>убийств всего</span></article>
      <article><strong>${escapeHtml(formatStatNumber(player.headshots))}</strong><span>хедшотов</span></article>
      <article><strong>${escapeHtml(formatStatNumber(player.deaths))}</strong><span>смертей</span></article>
      <article><strong>${escapeHtml(operationsDuration(player.minutes_survived))}</strong><span>времени в игре</span></article>
    </div>
    <div class="statistics-steamid"><span style="user-select:all">${escapeHtml(player.steamId || 'SteamID не найден')}</span> <button type="button" class="btn" data-copy-steamid="${escapeAttr(String(player.steamId || ''))}" ${/^\d{17}$/.test(String(player.steamId || '')) ? '' : 'disabled'} aria-live="polite">Скопировать SteamID</button></div>
    <div class="statistics-group statistics-lock-section"><div class="statistics-group-head"><h3>Вскрытие замков</h3><span>По доступной истории игры</span></div>${renderOperationsLockpick(lockPicking)}</div>
    <div class="statistics-group statistics-lock-section"><div class="statistics-group-head"><h3>Разминирование замков</h3><span>Отдельно от взлома</span></div><p class="hint">События разминирования мини-игры замков, включая Killbox. Обезвреживание наземных мин здесь не подтверждается этим журналом.</p>${renderOperationsLockpick(detail.defusing || {}, 'defusal')}</div>
    <details class="statistics-more"><summary>Бой, выживание и рыбалка</summary>${operationsDerivedRows(player)}${operationsStatsRows(player, fishingStats)}</details>`;
}

function renderOperationsStats() {
  document.getElementById('operationsSuspiciousList')?.remove();
  renderOperationsStatsList();
  renderOperationsStatsDetail();
  const rows = Array.isArray(state.operationsStatsPlayers) ? state.operationsStatsPlayers : [];
  const lockRows = (state.operatorStatsAll || rows).map(player => window.ScumPlayerTools.peekLocks(player)).filter(Boolean);
  const lockCount = lockRows.reduce((sum, item) => sum + item.attempts, 0);
  const reviewCount = lockRows.reduce((sum, item) => sum + item.successes, 0);
  const sufficientCount = lockRows.filter(item => item.attempts >= 10).length;
  if (els.operationsStatsPlayerCount) els.operationsStatsPlayerCount.textContent = formatStatNumber((state.operatorStatsAll || rows).length);
  if (els.operationsStatsLockCount) els.operationsStatsLockCount.textContent = lockRows.length ? formatStatNumber(lockCount) : '—';
  if (els.operationsStatsReviewCount) els.operationsStatsReviewCount.textContent = lockRows.length ? formatStatNumber(reviewCount) : '—';
  if (els.operationsStatsCoverage) els.operationsStatsCoverage.textContent = lockRows.length ? formatStatNumber(sufficientCount) : '—';
  if (els.operationsStatsMeta) els.operationsStatsMeta.textContent = `${formatStatNumber(rows.length)} игроков · поиск и сортировка без повторной загрузки${state.operatorLocksAvailable === false ? ' · История вскрытий недоступна, проценты не обновлены' : ''}${(state.operatorStatsAll || []).length >= 2500 ? ' · Показаны первые 2500 профилей' : ''}`;
}

async function openPlayerStatistics(player) {
  const sid = String(player?.steamId || '');
  if (!/^\d{17}$/.test(sid)) throw new Error('Для статистики нужен Steam ID игрока.');
  const request = (state.playerStatisticsRequest || 0) + 1;
  state.playerStatisticsRequest = request;
  const context = moduleReadContext();
  setPage('statistics', false);
  state.selectedOperationsProfileId = '';
  state.operationsDetail = null;
  if (els.operationsStatsDetail) els.operationsStatsDetail.textContent = 'Загружаю статистику выбранного игрока…';
  const data = operationsPayload(await api('/api/operations/player?steamId=' + encodeURIComponent(sid)));
  if (!moduleReadContextMatches(context) || state.playerStatisticsRequest !== request || state.page !== 'statistics' || state.selectedOperationsProfileId) return;
  if (String(data?.player?.steamId || '') !== sid || !data.player.profileId) throw new Error('Сервер не вернул статистику выбранного игрока.');
  ensureOperationsProfileCache();
  const id = String(data.player.profileId);
  state.operatorProfileCache.set(id, {at:Date.now(), data});
  await selectOperationsPlayer(id);
  refreshOperationsStats().catch(toast);
}

function ensureOperationsProfileCache() {
  if (!moduleReadContextMatches(state.operatorProfileContext)) {
    state.operatorProfileContext = moduleReadContext();
    state.operatorProfileCache = new Map();
    state.operatorProfilePending = new Map();
  }
}

async function refreshOperationsPlayer(force = false) {
  const context = moduleReadContext();
  const id = state.selectedOperationsProfileId;
  if (!id) return;
  ensureOperationsProfileCache();
  const profileCache = state.operatorProfileCache, profilePending = state.operatorProfilePending;
  const cached = profileCache.get(id);
  let data = cached && !force && Date.now() - cached.at < 60000 ? cached.data : null;
  if (!data) {
    let pending = profilePending.get(id);
    if (!pending) {
      pending = api('/api/operations/player?profileId=' + encodeURIComponent(id))
        .then(operationsPayload).then(value => {
          if (!value || !value.player || String(value.player.profileId) !== String(id)) throw new Error('Сервер не вернул выбранный профиль.');
          if (!moduleReadContextMatches(context)) throw new Error('Сервер изменён.');
          profileCache.set(id, {at:Date.now(),data:value}); return value;
        }).finally(() => profilePending.delete(id));
      profilePending.set(id, pending);
    }
    data = await pending;
  }
  if (!moduleReadContextMatches(context) || state.selectedOperationsProfileId !== id) return;
  data.lockPicking ||= {};
  data.lockPicking.playerPropertyStats = window.ScumPlayerTools.peekLocks(data.player) || {status:'loading'};
  state.operationsDetail = data;
  renderOperationsStatsDetail();
  try {
    const summary = await window.ScumPlayerTools.loadLocks(data.player, force);
    if (!moduleReadContextMatches(context) || state.operationsDetail !== data || state.selectedOperationsProfileId !== id) return;
    data.lockPicking.playerPropertyStats = summary;
  } catch (_) {
    if (!moduleReadContextMatches(context) || state.operationsDetail !== data || state.selectedOperationsProfileId !== id) return;
    data.lockPicking.playerPropertyStats = {status:'unavailable'};
  }
  renderOperationsStatsDetail();
  renderOperationsStatsList();
}

async function selectOperationsPlayer(profileId) {
  const id = String(profileId || '');
  state.selectedOperationsProfileId = id;
  state.operationsDetail = null;
  renderOperationsStatsList();
  if (!id) return;
  if (els.operationsStatsDetail) els.operationsStatsDetail.innerHTML = '<div class="statistics-detail-empty">Загружаю профиль…</div>';
  try { await refreshOperationsPlayer(); }
  catch (error) {
    if (state.selectedOperationsProfileId === id && els.operationsStatsDetail) els.operationsStatsDetail.textContent = error.message || String(error);
  }
}

function filterOperationsStats() {
  const query = String(els.operationsStatsSearch?.value || '').trim().toLowerCase();
  const sort = els.operationsStatsSort?.value || 'kills';
  const ranking = operationsLockRanking();
  const fields = {kills:'kills',headshots:'headshots',locks:'locksPicked',playtime:'minutesSurvived',deaths:'deaths',animals:'animalKills',players:'playerKills'};
  const rows = (state.operatorStatsAll || []).filter(p => !query || [p.name,p.steamId,p.profileId].join(' ').toLowerCase().includes(query));
  rows.sort((a,b) => {
    if (ranking) {
      const aLocks = ranking.property ? window.ScumPlayerTools.peekLocks(a)?.[ranking.key] != null : operationsLockAggregateFor(a), bLocks = ranking.property ? window.ScumPlayerTools.peekLocks(b)?.[ranking.key] != null : operationsLockAggregateFor(b);
      // No observations are not a zero-percent result.
      if (!!aLocks !== !!bLocks) return Number(!!bLocks) - Number(!!aLocks);
      const difference = operationsLockRankingValue(b,ranking) - operationsLockRankingValue(a,ranking);
      if (difference) return difference;
    } else {
      const difference = operationsNumber(b[fields[sort] || 'kills']) - operationsNumber(a[fields[sort] || 'kills']);
      if (difference) return difference;
    }
    return String(a.name || '').localeCompare(String(b.name || ''),'ru');
  });
  state.operationsStatsPlayers = rows;
  state.operatorStatsPage = 0;
  renderOperationsStats();
  if (!state.selectedOperationsProfileId && rows.length) selectOperationsPlayer(rows[0].profileId).catch(toast);
}

async function refreshOperationsStats(force = false) {
  if (state.operatorStatsPending) return state.operatorStatsPending;
  if (!force && state.operatorStatsLoadedAt && Date.now() - state.operatorStatsLoadedAt < 60000) {
    filterOperationsStats(); return;
  }
  state.operationsStatsLoading = true;
  if (els.refreshOperationsStats) els.refreshOperationsStats.disabled = true;
  if (els.operationsStatsMeta) els.operationsStatsMeta.textContent = 'Загружаю список игроков…';
  const load = async () => {
    // Independent sources: a slow lock log must not block the player list.
    const locks = window.ScumPlayerTools.loadLocks(null, force).then(() => {
      state.operatorLocksAvailable = true;
      if (state.operatorStatsAll) filterOperationsStats();
    }).catch(() => { state.operatorLocksAvailable = false; renderOperationsStats(); });
    try {
      const data = operationsPayload(await api('/api/operations/players?limit=2500&sort=kills&compact=1'));
      if (!Array.isArray(data.players) || data.players.some(p => p.error)) throw new Error('Список игроков временно недоступен.');
      state.operatorStatsAll = data.players;
      state.operatorStatsLoadedAt = Date.now();
      filterOperationsStats();
      if (els.operationsStatsSnapshot) els.operationsStatsSnapshot.textContent = formatShortDateTime(new Date(state.operatorStatsLoadedAt).toISOString());
      await locks;
      renderOperationsStats();
    } catch (error) {
      state.operatorStatsLoadedAt = 0;
      if (els.operationsStatsMeta) els.operationsStatsMeta.textContent = 'Не удалось обновить статистику. Повтори обновление.';
      throw error;
    }
  };
  state.operatorStatsPending = load().finally(() => {
    state.operationsStatsLoading = false;
    state.operatorStatsPending = null;
    if (els.refreshOperationsStats) els.refreshOperationsStats.disabled = false;
  });
  return state.operatorStatsPending;
}

async function readDiagnosticTail(node, url) {
  if (!node) return;
  const context = currentLogContext();
  const requests = state.diagnosticReads ||= new WeakMap();
  const current = requests.get(node);
  if (current?.context === context) return current.work;
  const work = api(url).then(data => {
    if (moduleReadContextMatches(context)) node.textContent = diagnosticText(data);
  }).finally(() => {
    if (requests.get(node)?.work === work) requests.delete(node);
  });
  requests.set(node, {context, work});
  return work;
}

async function refreshTraceLog() {
  return readDiagnosticTail(els.traceLog, '/api/command-trace');
}

async function refreshServerLogTail() {
  return readDiagnosticTail(els.serverLog, '/api/server-log?limit=300');
}

async function refreshRuntimeLogTail() {
  return readDiagnosticTail(els.runtimeLog, '/api/runtime-log?limit=300');
}

async function refreshActionLogTail() {
  return readDiagnosticTail(els.actionLog, '/api/action-log?limit=300');
}

function smokeTargetBody(extra = {}) {
  return Object.assign(serviceTargetBody(), extra);
}

function refreshPlayersIfStale() {
  const now = Date.now();
  const liveFresh = state.playersLastRefreshedAt > 0 &&
    now - state.playersLastRefreshedAt < CHAT_PLAYERS_REFRESH_MAX_AGE_MS;
  const retryBlocked = state.playersLastRefreshAttemptAt > 0 &&
    now - state.playersLastRefreshAttemptAt < PLAYERS_REFRESH_RETRY_INTERVAL_MS;
  if (liveFresh || retryBlocked) return Promise.resolve();
  return refreshPlayers(true);
}

function currentPageRefreshTasks(page, selectedOnly = false) {
  if (page === 'item-trail') return [window.MidwayItemTrail?.refresh()];
  const overview = page === 'diagnostics' ? panelOverviewReads() : null;
  // Two reads can run at once. Dispatch the visible list ahead of health checks.
  const tasks = page === 'players' ? [refreshPlayers(), refreshStatus(overview)] : [refreshStatus(overview)];
  if (['modules','tasks','world','map'].includes(page)) tasks.push(ensurePanelCatalogs());
  if (page === 'servers') {
    tasks.push(refreshServers(), refreshServerControlStatus());
  }
  if (page === 'map') tasks.push(refreshMap());
  if (page === 'settings') tasks.push(refreshServerConfigs());
  if (page === 'world') tasks.push(refreshWorld());
  if (page === 'audit') tasks.push(refreshAudit());
  if (page === 'tasks') tasks.push(refreshTasks());
  if (page === 'diagnostics') tasks.push(refreshDiagnostics(overview));
  if (page === 'squads') tasks.push(refreshSquads());
  if (page === 'chat') tasks.push(refreshChat(), refreshPlayersIfStale());
  if (page === 'console') tasks.push(refreshConsoleTransportStatus());
  if (page === 'kills') tasks.push(refreshKills());
  if (page === 'modules') tasks.push(refreshModules(selectedOnly));
  if (page === 'statistics') {
    tasks.push(refreshOperationsStats());
    if (!Array.isArray(state.players) || !state.players.length) tasks.push(refreshPlayers());
  }
  if (page === 'downloads') tasks.push(refreshDownloads());
  return tasks;
}

function refreshCurrent(options = {}) {
  const page = state.page;
  const connection = moduleReadContext();
  const prior = state.pageRefreshOperations.get(page);
  const previous = moduleReadContextMatches(prior?.connection) ? prior.work : null;
  const sequence = ++state.pageRefreshSequence;
  const silent = options && options.silent === true;
  document.documentElement.classList.add('is-refreshing');
  updateRefreshMeta(page, 'Обновляю…');
  if (els.refreshMeta) els.refreshMeta.dataset.state = 'busy';
  if (els.refreshBtn) {
    els.refreshBtn.disabled = true;
    els.refreshBtn.setAttribute('aria-busy', 'true');
  }
  state.pageRefreshName = page;
  // Reuse a page's outstanding requests when navigating away and back.
  // A late completion may not change the status of the newly selected page.
  // Module editor code is only fetched on its first visit. A successful load
  // is reused across later navigation, language changes and repeat visits.
  const work = previous || (page === 'modules'
    ? ensureModuleFieldsBundle().then(() => Promise.allSettled(currentPageRefreshTasks(page, options?.selectedOnly === true)),
        error => [{ status: 'rejected', reason: error }])
    : Promise.allSettled(currentPageRefreshTasks(page)));
  state.pageRefreshOperations.set(page, {connection, work});
  const operation = work.then(results => {
    if (!moduleReadContextMatches(connection)) return {ok:false, stale:true, failures:[]};
    const failures = results.filter(result => result.status === 'rejected');
    state.pageLastAttemptedAt[page] = Date.now();
    if (!failures.length && moduleReadContextMatches(connection)) {
      state.pageLastRefreshedAt[page] = Date.now();
      (state.pageRefreshContexts ||= {})[page] = connection;
    }
    const active = state.page === page && state.pageRefreshSequence === sequence;
    if (active) {
      const refreshedText = failures.length ? 'Не все данные обновились · повторить ↻' : `Обновлено ${formatShortDateTime(new Date(state.pageLastRefreshedAt[page]).toISOString())}`;
      updateRefreshMeta(page, refreshedText);
      if (els.refreshMeta) els.refreshMeta.dataset.state = failures.length ? 'warning' : 'ready';
    }
    if (active && failures.length && !silent) {
      const first = failures[0].reason;
      toast(first && first.message ? first.message : first);
    }
    return { ok: failures.length === 0, failures };
  }).finally(() => {
    if (state.pageRefreshOperations.get(page)?.work === work) state.pageRefreshOperations.delete(page);
    if (state.pageRefreshSequence === sequence) {
      state.pageRefreshInFlight = null;
      state.pageRefreshName = '';
      document.documentElement.classList.remove('is-refreshing');
      if (els.refreshBtn) {
        els.refreshBtn.disabled = false;
        els.refreshBtn.removeAttribute('aria-busy');
      }
    }
  });
  state.pageRefreshInFlight = operation;
  return operation;
}

function pick(obj, keys, fallback = '') {
  for (const key of keys) if (obj && obj[key] !== undefined && obj[key] !== null && obj[key] !== '') return obj[key];
  return fallback;
}

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
}

function escapeAttr(value) {
  return escapeHtml(value).replace(/`/g, '&#96;');
}

function pushPanelNotice(message, tone = 'error') {
  const text = String(message || '').trim();
  if (!text || !els.noticeRegion) return;
  const notice = document.createElement('div');
  notice.className = `panel-notice ${tone}`;
  notice.setAttribute('role', tone === 'error' ? 'alert' : 'status');
  const body = document.createElement('span');
  body.textContent = translatePanelText(text);
  const dismiss = document.createElement('button');
  dismiss.className = 'icon-btn panel-notice-dismiss';
  dismiss.type = 'button';
  dismiss.setAttribute('aria-label', 'Закрыть уведомление');
  dismiss.title = 'Закрыть';
  dismiss.textContent = '×';
  dismiss.addEventListener('click', () => notice.remove());
  notice.append(body, dismiss);
  while (els.noticeRegion.children.length >= 4) els.noticeRegion.firstElementChild.remove();
  els.noticeRegion.appendChild(notice);
  window.setTimeout(() => notice.remove(), tone === 'error' ? 9000 : 6000);
}

function toast(err) {
  const msg = err && err.message ? err.message : String(err);
  if (els.quickResult) {
    if (els.quickResult.dataset) els.quickResult.dataset.i18nResultSource = msg;
    els.quickResult.textContent = translatePanelText(msg);
  }
  const tone = /(ошиб|не выполн|не доступ|не ответ|failed|error|timeout|отклон)/i.test(msg) ? 'error' : 'info';
  pushPanelNotice(msg, tone);
}

function confirmDanger(message) {
  return window.confirm(translatePanelText(message));
}

function panelFieldValue(id) {
  const el = els[id] || document.getElementById(id);
  return el && 'value' in el ? String(el.value || '').trim() : '';
}

function panelTargetLabel(ids, fallback = 'выбранного игрока') {
  for (const id of ids) {
    const value = panelFieldValue(id);
    if (value) return value;
  }
  const selected = state.selectedPlayerTarget || {};
  return selected.name || selected.steamId || selected.profileId || fallback;
}

const LIVE_ACTION_CONFIRMATIONS = {
  runConsole: () => {
    const command = panelFieldValue('consoleCommand') || '#ListPlayers';
    return `Отправить сырую команду в игровой сервер?\n\n${command}`;
  },
  fastTravelGo: () => `Телепортировать игрока ${panelTargetLabel(['serviceTarget'])}?`,
  rentVehicle: () => `Выдать арендованный транспорт игроку ${panelTargetLabel(['serviceTarget'])}?`,
  rentalCleanup: 'Очистить истёкшие записи аренды транспорта?',
  wargmConfirm: 'Подтвердить выданные покупки Wargm?',
  wargmDeliver: () => `Выполнить ручную выдачу Wargm для ${panelTargetLabel(['serviceTarget'])}?`,
  teleportPlayer: () => `Телепортировать игрока ${panelTargetLabel(['actionTarget'])}?`,
  changeMoney: () => `Изменить баланс игрока ${panelTargetLabel(['actionTarget'])}?`,
  spawnVehicle: 'Создать транспорт в игровом мире?',
  economyApply: () => `Изменить баланс игрока ${panelTargetLabel(['economyTarget'])}?`,
  fameApply: () => `Начислить славу игроку ${panelTargetLabel(['economyTarget'])}?`,
  profSpawnBtn: () => `Создать транспорт для ${panelTargetLabel(['profTarget'])}?`,
  profTeleportBtn: () => `Телепортировать ${panelTargetLabel(['profTarget'])}?`,
  playerActionTeleport: () => `Телепортировать ${panelTargetLabel([], 'открытого игрока')}?`,
  playerActionMoney: () => `Изменить баланс ${panelTargetLabel([], 'открытого игрока')}?`,
  playerActionFame: () => `Изменить славу ${panelTargetLabel([], 'открытого игрока')}?`,
  playerActionAttributes: () => `Изменить атрибуты ${panelTargetLabel([], 'открытого игрока')}?`,
  playerActionCharacterPackApply: () => `Применить набор персонажа к ${panelTargetLabel([], 'открытому игроку')}?`,
  playerActionFullStats: () => `Выдать полный набор характеристик ${panelTargetLabel([], 'открытому игроку')}?`,
  playerActionSkillApply: () => `Изменить навык ${panelTargetLabel([], 'открытого игрока')}?`,
  playerActionAllSkills: () => `Изменить все навыки ${panelTargetLabel([], 'открытого игрока')}?`,
  playerActionSpawnVehicle: () => `Создать транспорт для ${panelTargetLabel([], 'открытого игрока')}?`,
  playerActionRentVehicle: () => `Выдать аренду транспорта ${panelTargetLabel([], 'открытому игроку')}?`,
  playerActionDestroyVehicle: () => `Удалить транспорт ${panelTargetLabel([], 'открытого игрока')}?`
};

function installLiveActionConfirmations() {
  document.addEventListener('click', evt => {
    const button = evt.target && evt.target.closest ? evt.target.closest('button') : null;
    if (!button || button.disabled || !button.id) return;
    const rule = LIVE_ACTION_CONFIRMATIONS[button.id];
    if (!rule) return;
    const message = typeof rule === 'function' ? rule(button) : rule;
    if (!message) return;
    if (confirmDanger(message)) return;
    evt.preventDefault();
    evt.stopImmediatePropagation();
  }, true);
}

function normalizeTargetText(target) {
  const value = String(target || '').trim();
  const lower = value.toLowerCase();
  if (['name', 'steamid', 'steam_id', 'targetname', 'targetsteamid', 'player'].includes(lower)) return '';
  return value;
}

function playerTargetBody(target) {
  target = normalizeTargetText(target);
  const lowerTarget = target.toLowerCase();
  const matched = (state.players || []).find(p => {
    const steamId = String(p.steamId || p.SteamId || p.steam || '');
    const name = String(p.name || p.Name || p.playerName || '');
    const runtimeKey = String(p.runtimeKey || p.RuntimeKey || '');
    return target && (steamId === target || name.toLowerCase() === lowerTarget || runtimeKey === target);
  }) || null;
  return {
    steamId: matched ? (matched.steamId || matched.SteamId || matched.steam || null) : (/^\d{16,20}$/.test(target) ? target : null),
    name: matched ? (matched.name || matched.Name || matched.playerName || null) : (/^\d{16,20}$/.test(target) ? null : target),
    runtimeKey: matched ? (matched.runtimeKey || matched.RuntimeKey || null) : null
  };
}

async function refreshPlayerTargetForMutation(targetValue) {
  const normalized = normalizeTargetText(targetValue);
  if (!normalized) throw new Error('Игрок для адресной команды не выбран.');
  await refreshPlayers(true);
  const identity = playerTargetBody(normalized);
  const status = runtimeTargetStatus(identity);
  if (!status.ok) throw new Error(`Команда не отправлена: ${status.message}`);
  return identity;
}

function selectedPlayerBody() {
  if (!state.selectedPlayerTarget) return null;
  return {
    steamId: state.selectedPlayerTarget.steamId || null,
    name: state.selectedPlayerTarget.name || null,
    runtimeKey: state.selectedPlayerTarget.runtimeKey || null,
    profileId: state.selectedPlayerTarget.profileId || null,
    userProfileId: state.selectedPlayerTarget.profileId || null,
    serverUserProfileId: state.selectedPlayerTarget.profileId || null
  };
}

async function sendPlayerModeration(action, target) {
  if (action !== 'kick' && action !== 'ban') throw new Error('Неизвестное действие модерации.');
  const steamId = target && target.steamId;
  if (typeof steamId !== 'string' || !/^765611\d{11}$/.test(steamId)) {
    throw new Error('Открой карточку игрока с подтверждённым SteamID64.');
  }
  const reason = String(target.reason || '').trim();
  if (reason.length > 240 || /[\x00-\x1f\x7f-\x9f\u2028\u2029]/.test(reason)) {
    throw new Error('Причина должна занимать одну строку до 240 знаков.');
  }
  const context = playerFactsReadContext();
  function checkSelection() {
    if (!playerFactsReadContextMatches(context) || selectedPlayerBody()?.steamId !== steamId) {
      throw new Error('Выбранный сервер или игрок изменился. Открой нужную карточку ещё раз.');
    }
  }
  async function kick() {
    checkSelection();
    const result = await api('/api/plugin-command', {
      method: 'POST',
      body: JSON.stringify({ command: 'panel_kick', args: { steamId, runtimeKey: target.runtimeKey || '', reason } })
    });
    const data = result?.data || result;
    if (data?.steamId !== steamId) throw new Error('Мост не подтвердил SteamID в результате. Проверь журнал действий.');
    if (data.status === 'offline') return 'Активное подключение этого SteamID отсутствует.';
    if (data.status !== 'kick_accepted') throw new Error('Игровой режим не подтвердил исключение. Проверь журнал действий.');
    return 'Игровой режим SCUM принял кик для ' + steamId + '.';
  }
  checkSelection();
  if (action === 'kick') return kick();
  const name = 'BannedUsers.ini';
  const path = '/api/server-config?name=' + name;
  const listed = content => content.split(/\r?\n/).some(line => line.trim() === steamId);
  const before = await api(path);
  checkSelection();
  if (before?.name !== name || typeof before.content !== 'string' || !/^[a-f0-9]{64}$/i.test(before.contentSha256 || '')) {
    throw new Error('Сервер не вернул список банов с проверяемой версией.');
  }
  if (!listed(before.content)) {
    const eol = before.content.includes('\r\n') ? '\r\n' : '\n';
    const separator = before.content && !before.content.endsWith('\n') ? eol : '';
    const content = before.content + separator + steamId + eol;
    let saveError;
    try {
      await api('/api/server-config', { method: 'POST', body: JSON.stringify({ name, content, expectedSha256: before.contentSha256 }) });
    } catch (error) { saveError = error; }
    if (!playerFactsReadContextMatches(context)) throw new Error('Сервер изменился. Проверь список банов на первоначальном сервере.');
    const after = await api(path);
    if (after?.name !== name || typeof after.content !== 'string' || !listed(after.content)) {
      throw saveError || new Error('Не удалось подтвердить запись SteamID в списке банов.');
    }
  }
  const saved = 'SteamID ' + steamId + ' есть в штатном списке банов SCUM.';
  try {
    return saved + ' ' + await kick();
  } catch (error) {
    return saved + ' Кик отдельно не подтверждён. ' + String(error?.message || error);
  }
}

function playerFactsReadContext() {
  return { apiBase: state.apiBase, apiKey: state.apiKey, generation: state.apiConnectionGeneration };
}

function playerFactsReadContextMatches(context) {
  return Boolean(context && context.apiBase === state.apiBase && context.apiKey === state.apiKey &&
    context.generation === state.apiConnectionGeneration);
}

function playerFactsCacheKey(steamId, name, runtimeKey = '') {
  return JSON.stringify([state.apiBase || '', state.apiConnectionGeneration || 0,
    playerInventoryKey(steamId, name, runtimeKey), String(runtimeKey || '')]);
}

function cachedPlayerFacts(steamId, name, runtimeKey = '') {
  const facts = state.playerFacts[playerFactsCacheKey(steamId, name, runtimeKey)];
  return facts && playerFactsReadContextMatches(facts.context) ? facts : null;
}

function playerFactNumber(value) {
  if ((typeof value !== 'number' && typeof value !== 'string') || String(value).trim() === '') return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function normalizePlayerFactRead(kind, data, steamId = '') {
  const fail = error => ({ data: { error }, available: false, error, readAt: null });
  if (!data || typeof data !== 'object' || Array.isArray(data)) return fail('Сервер не вернул читаемые данные.');
  if (data.error || data.ok === false || data.success === false) return fail(String(data.error || 'Сервер не подтвердил чтение данных.'));
  if (steamId && data.steamId && String(steamId) !== String(data.steamId)) return fail('Ответ относится к другому игроку. Перечитайте данные.');
  const fields = kind === 'wallet' ? ['normalBalance', 'moneyBalance', 'goldBalance', 'famePoints']
    : ['strength', 'Strength', 'str', 'STR', 'constitution', 'Constitution', 'con', 'CON',
      'dexterity', 'Dexterity', 'dex', 'DEX', 'intelligence', 'Intelligence', 'int', 'INT'];
  const readable = kind === 'skills' ? Array.isArray(data.skills) && data.skills.every(skill => skill && typeof skill === 'object' && !Array.isArray(skill))
    : fields.some(field => playerFactNumber(data[field]) !== null);
  if (!readable) return fail('В ответе нет распознанных значений. Пустой ответ не означает нулевые показатели.');
  return { data, available: true, error: null, readAt: new Date().toISOString(),
    source: String(data.source || '').toLowerCase().startsWith('client-test') ? 'simulation' : 'saved' };
}

function playerFactsReadNote(facts, kind) {
  const read = facts && facts.reads && facts.reads[kind];
  if (!read || !read.available) return '';
  const source = read.source === 'simulation' ? 'Тестовые данные' : 'Сохранённые данные сервера; могут отставать от игры';
  const time = read.readAt ? ` · Прочитано: ${formatShortDateTime(read.readAt)}` : '';
  return `<div class="economy-facts-note">${escapeHtml(source + time)}</div>`;
}

function playerFactsReadError(error) {
  const message = String(error && error.message ? error.message : error || '').trim();
  const status = Number(error && error.httpStatus) || Number((message.match(/^(?:HTTP\s+)?(\d{3})\b/i) || [])[1]);
  if (status === 401 || status === 403) return 'Нет доступа к чтению данных. Проверьте подключение и ключ панели.';
  if (status === 404) return 'Этот раздел данных недоступен на сервере. Проверьте версию и подключение панели.';
  if (status === 429) return 'Слишком частые запросы. Подождите немного и нажмите «Обновить данные».';
  if (status >= 500 && status <= 599) return 'Сервер временно не смог прочитать сохранённые данные. Нажмите «Обновить данные», чтобы повторить.';
  if (/Failed to fetch|NetworkError|Load failed|fetch failed/i.test(message)) return 'Не удалось связаться с сервером. Проверьте подключение и повторите чтение данных.';
  return message || 'Не удалось прочитать данные. Нажмите «Обновить данные», чтобы повторить.';
}

async function loadPlayerFacts(steamId, name, runtimeKey = '', force = false) {
  if (typeof runtimeKey === 'boolean') {
    force = runtimeKey;
    runtimeKey = '';
  }
  if (!els.playerStatsBody && !els.playerFactsBody && !els.playerCharacterFactsBody && !els.playerEconomyFactsBody) return null;
  const key = playerFactsCacheKey(steamId, name, runtimeKey);
  const cached = cachedPlayerFacts(steamId, name, runtimeKey);
  if (cached && cached.loading && !force) return cached.promise;
  const age = cached ? Date.now() - cached.attemptedAt : NaN;
  if (cached && !force && !cached.loading && age >= 0 && age < 30000) {
    renderPlayerFactsPanel();
    return cached;
  }
  const read = { loading: true, context: playerFactsReadContext(), attemptedAt: Date.now(),
    wallet: {}, attributes: {}, skills: {}, reads: {}, promise: null };
  state.playerFacts[key] = read;
  renderPlayerFactsPanel();
  const query = `steamId=${encodeURIComponent(steamId || '')}&name=${encodeURIComponent(name || '')}&runtimeKey=${encodeURIComponent(runtimeKey || '')}`;
  read.promise = Promise.all(['wallet', 'attributes', 'skills'].map(kind =>
    api(`/api/player/${kind}?${query}`)
      .then(data => normalizePlayerFactRead(kind, data, steamId))
      .catch(err => normalizePlayerFactRead(kind, { error: playerFactsReadError(err) }))
  )).then(results => {
    // A late response must not populate another server/session or overwrite a
    // newer forced read. Public inventory keys and connection helpers stay unchanged.
    if (state.playerFacts[key] !== read || !playerFactsReadContextMatches(read.context)) return null;
    ['wallet', 'attributes', 'skills'].forEach((kind, index) => {
      read[kind] = results[index].data;
      read.reads[kind] = results[index];
    });
    return read;
  }).finally(() => {
    read.loading = false;
    if (state.playerFacts[key] === read && playerFactsReadContextMatches(read.context)) renderPlayerFactsPanel();
  });
  return read.promise;
}

function renderPlayerFactsPanel() {
  renderPlayerStatsPanel();
  renderPlayerCharacterFactsPanel();
  renderPlayerEconomyFactsPanel();
  if (!els.playerFactsBody || !state.selectedPlayerTarget) return;
  const { steamId, name, runtimeKey } = state.selectedPlayerTarget;
  const facts = cachedPlayerFacts(steamId, name, runtimeKey);
  if (!facts || facts.loading) {
    els.playerFactsBody.innerHTML = '<div class="muted-line">Читаю кошелёк, славу и атрибуты...</div>';
    return;
  }
  const wallet = facts.wallet || {};
  const attrs = facts.attributes || {};
  const skills = facts.skills || {};
  const walletError = wallet.error ? `<div class="inventory-errors"><span>Кошелёк: ${escapeHtml(wallet.error)}</span></div>` : '';
  const attrsError = attrs.error ? `<div class="inventory-errors"><span>Атрибуты: ${escapeHtml(attrs.error)}</span></div>` : '';
  els.playerFactsBody.innerHTML = `
    <div class="inventory-summary">
      <article><b>${escapeHtml(playerFactNumber(wallet.normalBalance) ?? playerFactNumber(wallet.moneyBalance) ?? '-')}</b><span>Баланс</span></article>
      <article><b>${escapeHtml(playerFactNumber(wallet.goldBalance) ?? '-')}</b><span>Золото</span></article>
      <article><b>${escapeHtml(playerFactNumber(wallet.famePoints) ?? '-')}</b><span>Слава</span></article>
      <article><b>${escapeHtml(playerFactNumber(attrs.strength) ?? '-')} / ${escapeHtml(playerFactNumber(attrs.constitution) ?? '-')} / ${escapeHtml(playerFactNumber(attrs.dexterity) ?? '-')} / ${escapeHtml(playerFactNumber(attrs.intelligence) ?? '-')}</b><span>STR CON DEX INT</span></article>
    </div>
    ${playerFactsReadNote(facts, 'wallet')}${playerFactsReadNote(facts, 'attributes')}${walletError}${attrsError}`;
}

function renderPlayerCharacterFactsPanel() {
  if (!els.playerCharacterFactsBody || !state.selectedPlayerTarget) return;
  const { steamId, name, runtimeKey } = state.selectedPlayerTarget;
  const facts = cachedPlayerFacts(steamId, name, runtimeKey);
  if (!facts || facts.loading) {
    els.playerCharacterFactsBody.innerHTML = facts && facts.loading
      ? '<div class="muted-line">Читаю сохранённые данные персонажа…</div>'
      : '<div class="muted-line">Нажмите «Обновить данные», чтобы прочитать сохранённые атрибуты персонажа.</div>';
    return;
  }
  const attrs = facts.attributes || {};
  const errors = [
    attrs.error ? `Атрибуты: ${attrs.error}` : ''
  ].filter(Boolean);
  const strength = playerFactNumber(statValueFrom([attrs], ['strength', 'Strength', 'str', 'STR']));
  const constitution = playerFactNumber(statValueFrom([attrs], ['constitution', 'Constitution', 'con', 'CON']));
  const dexterity = playerFactNumber(statValueFrom([attrs], ['dexterity', 'Dexterity', 'dex', 'DEX']));
  const intelligence = playerFactNumber(statValueFrom([attrs], ['intelligence', 'Intelligence', 'int', 'INT']));
  const attributesHtml = [
    attributeBox('STR', 'Сила', strength),
    attributeBox('CON', 'Телосложение', constitution),
    attributeBox('DEX', 'Ловкость', dexterity),
    attributeBox('INT', 'Интеллект', intelligence)
  ].filter(Boolean).join('');
  els.playerCharacterFactsBody.innerHTML = `
    ${errors.length ? `<div class="inventory-errors">${errors.map(err => `<span>${escapeHtml(err)}</span>`).join('')}</div>` : ''}
    ${attributesHtml ? `<section class="player-stats-section compact-character-section">
      <div class="player-stats-section-head"><h3>Сохранённые атрибуты</h3></div>
      <div class="attributes-grid">${attributesHtml}</div>
      ${playerFactsReadNote(facts, 'attributes')}
    </section>` : '<div class="muted-line">Атрибуты пока не найдены.</div>'}
  `;
}

function renderPlayerEconomyFactsPanel() {
  if (!els.playerEconomyFactsBody || !state.selectedPlayerTarget) return;
  const { steamId, name, runtimeKey } = state.selectedPlayerTarget;
  const facts = cachedPlayerFacts(steamId, name, runtimeKey);
  if (!facts || facts.loading) {
    els.playerEconomyFactsBody.innerHTML = facts && facts.loading
      ? '<div class="muted-line">Читаю сохранённый баланс…</div>'
      : '<div class="muted-line">Нажмите «Обновить данные», чтобы прочитать сохранённый баланс.</div>';
    return;
  }
  const wallet = facts.wallet || {};
  const walletError = wallet.error ? `<div class="inventory-errors"><span>Баланс: ${escapeHtml(wallet.error)}</span></div>` : '';
  const balance = playerFactNumber(wallet.normalBalance) ?? playerFactNumber(wallet.moneyBalance);
  const metricHtml = [
    tacticalMetric('Баланс', hasStatValue(balance) ? formatStatNumber(balance) : '-'),
    tacticalMetric('Золото', playerFactNumber(wallet.goldBalance) !== null ? formatStatNumber(wallet.goldBalance) : '-'),
    tacticalMetric('Слава', playerFactNumber(wallet.famePoints) !== null ? formatStatNumber(wallet.famePoints, 2) : '-')
  ].join('');
  els.playerEconomyFactsBody.innerHTML = `
    <div class="tactical-metrics-grid economy-facts-money">${metricHtml}</div>
    ${playerFactsReadNote(facts, 'wallet')}
    ${walletError}
  `;
}

function metricCard(label, value, tone = '') {
  const className = tone ? ` class="${escapeAttr(tone)}"` : '';
  return `<article${className}><b>${escapeHtml(value ?? 0)}</b><span>${escapeHtml(label)}</span></article>`;
}

function formatShortDateTime(raw) {
  const ms = typeof raw === 'number' ? raw * 1000 : eventTime({ timestampUtc: raw });
  if (!ms) return '-';
  try {
    return new Date(ms).toLocaleString('ru-RU', {
      day: '2-digit',
      month: '2-digit',
      year: '2-digit',
      hour: '2-digit',
      minute: '2-digit'
    });
  } catch (_) {
    return '-';
  }
}

function selectedIdentitySet(selected) {
  const live = selected ? findPlayerByIdentity(selected.steamId, selected.name, selected.runtimeKey) : null;
  return {
    steam: String(selected && selected.steamId || live && (live.steamId || live.SteamId || live.steam) || '').trim(),
    name: String(selected && selected.name || live && (live.name || live.Name || live.playerName) || '').trim().toLowerCase(),
    profile: String(selected && selected.profileId || live && (live.userProfileId || live.serverUserProfileId || live.profileId || live.ProfileId) || '').trim(),
    runtime: String(selected && selected.runtimeKey || live && (live.runtimeKey || live.RuntimeKey) || '').trim()
  };
}

function valueFromKeys(obj, keys) {
  if (!obj || typeof obj !== 'object') return '';
  for (const key of keys) {
    const value = obj[key];
    if (value !== undefined && value !== null && String(value).trim() !== '') return value;
  }
  const lowerMap = new Map(Object.keys(obj).map(key => [String(key).toLowerCase(), key]));
  for (const key of keys) {
    const realKey = lowerMap.get(String(key).toLowerCase());
    if (!realKey) continue;
    const value = obj[realKey];
    if (value !== undefined && value !== null && String(value).trim() !== '') return value;
  }
  return '';
}

function normalizePlayerNameText(value) {
  return String(value || '')
    .replace(/\[[^\]]+\]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

function looseNameMatches(left, right) {
  const a = normalizePlayerNameText(left);
  const b = normalizePlayerNameText(right);
  if (!a || !b) return false;
  if (a === b) return true;
  return (a.length >= 3 && b.includes(a)) || (b.length >= 3 && a.includes(b));
}

function killTextParticipant(event, role) {
  const text = String(
    pick(event || {}, ['message', 'broadcastMessage', 'raw', 'text', 'line'], '') ||
    killEventTextBlob(event)
  ).replace(/\s+/g, ' ').trim();
  if (!text) return '';
  const patterns = [
    { re: /(?:^|\])\s*(.+?)\s+убил(?:а)?\s+(.+?)(?:\s+с\s+|\s+из\s+|\s+\[|,\s*Weapon|,\s*Distance|$)/i, killer: 1, victim: 2 },
    { re: /['"]?([^'"]+?)['"]?\s+was killed by\s+['"]?([^'"]+?)['"]?(?:$|\s|,|\.)/i, killer: 2, victim: 1 },
    { re: /(?:^|\])\s*(.+?)\s+killed\s+(.+?)(?:\s+with\s+|\s+\[|,\s*Weapon|,\s*Distance|$)/i, killer: 1, victim: 2 },
    { re: /killer\s*[:=]\s*([^,\]|]+).*?victim\s*[:=]\s*([^,\]|]+)/i, killer: 1, victim: 2 }
  ];
  for (const pattern of patterns) {
    const re = pattern.re;
    const match = text.match(re);
    if (!match) continue;
    const index = (role === 'victim' || role === 'target') ? pattern.victim : pattern.killer;
    return cleanKillParticipantName(match[index].trim());
  }
  return '';
}

function eventMatchesSelected(event, selected, role = '') {
  const id = selectedIdentitySet(selected);
  const prefix = role ? `${role}` : '';
  const steamKeys = role
    ? [`${prefix}SteamId`, `${prefix}SteamID`, `${prefix}Steam`, `${prefix}_steam_id`, `${prefix}steamId`]
    : ['steamId', 'SteamId', 'steam', 'targetSteamId', 'targetSteam', 'playerSteamId', 'actorSteamId', 'sourceSteamId', 'recipientSteamId'];
  const nameKeys = role
    ? [`${prefix}Name`, `${prefix}`, `${prefix}_name`]
    : ['name', 'Name', 'player', 'playerName', 'nickname', 'author', 'source', 'targetName', 'target', 'actorName', 'recipientName'];
  const profileKeys = role
    ? [`${prefix}UserProfileId`, `${prefix}ProfileId`, `${prefix}DbId`, `${prefix}_profile_id`]
    : ['userProfileId', 'serverUserProfileId', 'profileId', 'ProfileId', 'playerProfileId', 'targetProfileId'];
  const runtimeKeys = ['runtimeKey', 'RuntimeKey', 'targetRuntimeKey'];
  const eventSteam = String(valueFromKeys(event, steamKeys)).trim();
  const eventName = String(valueFromKeys(event, nameKeys)).trim().toLowerCase();
  const eventProfile = String(valueFromKeys(event, profileKeys)).trim();
  const eventRuntime = String(valueFromKeys(event, runtimeKeys)).trim();
  if (id.steam && eventSteam && id.steam === eventSteam) return true;
  if (id.profile && eventProfile && id.profile === eventProfile) return true;
  if (id.runtime && eventRuntime && id.runtime === eventRuntime) return true;
  if (id.name && eventName && looseNameMatches(id.name, eventName)) return true;
  if (role) {
    const participant = killTextParticipant(event, role);
    if (id.name && participant && looseNameMatches(id.name, participant)) return true;
  } else {
    const blob = actionTextBlob(event).toLowerCase();
    if (id.steam && blob.includes(id.steam)) return true;
    if (id.name && blob && looseNameMatches(id.name, blob)) return true;
  }
  return false;
}

function actionTextBlob(event) {
  const parts = [
    event && event.action,
    event && event.message,
    event && event.text,
    event && event.body,
    event && event.type,
    event && event.command,
    event && event.player,
    event && event.target,
    event && event.source,
    event && event.details && JSON.stringify(event.details)
  ];
  return parts.filter(Boolean).join(' ');
}

function buildPlayerCombatStats(selected) {
  const events = collectKillEvents(false)
    .slice()
    .sort((a, b) => eventTime(a) - eventTime(b));
  let kills = 0;
  let deaths = 0;
  let current = 0;
  let best = 0;
  let maxDistance = 0;
  let lastKill = null;
  let lastDeath = null;
  const weapons = new Map();
  const involved = [];
  for (const event of events) {
    const asKiller = eventMatchesSelected(event, selected, 'killer') || eventMatchesSelected(event, selected, 'attacker');
    const asVictim = eventMatchesSelected(event, selected, 'victim') || eventMatchesSelected(event, selected, 'target');
    if (!asKiller && !asVictim) continue;
    involved.push(event);
    if (asKiller && !asVictim && String(event.type || '').toLowerCase() !== 'death') {
      kills += 1;
      current += 1;
      best = Math.max(best, current);
      lastKill = event;
      const weapon = parseKillWeapon(event);
      if (weapon) weapons.set(weapon, (weapons.get(weapon) || 0) + 1);
      const distance = Number(parseKillDistance(event));
      if (Number.isFinite(distance) && distance > maxDistance) maxDistance = distance;
    }
    if (asVictim) {
      deaths += 1;
      current = 0;
      lastDeath = event;
    }
  }
  const favoriteWeapon = [...weapons.entries()].sort((a, b) => b[1] - a[1])[0];
  return {
    sourceAvailable: events.length > 0,
    eventsChecked: events.length,
    involvedCount: involved.length,
    kills,
    deaths,
    current,
    best,
    maxDistance,
    lastKill,
    lastDeath,
    favoriteWeapon: favoriteWeapon ? favoriteWeapon[0] : ''
  };
}

function buildPlayerActivityStats(selected) {
  const actions = Array.isArray(state.actionLog) ? state.actionLog : [];
  const chats = Array.isArray(state.chat) ? state.chat : [];
  const relatedActions = actions.filter(event => eventMatchesSelected(event, selected));
  const relatedChats = chats.filter(event => eventMatchesSelected(event, selected));
  const lockRegex = /lockpick|picklock|lock\s*picked|lock\s*open|замк|замок|замка|взлом/i;
  const commandCount = relatedChats.filter(event => String(event.channel || '').toLowerCase() === 'command' || String(event.message || '').trim().startsWith('/')).length;
  const locks = relatedActions.concat(relatedChats).filter(event => lockRegex.test(actionTextBlob(event))).length;
  const grants = relatedActions.filter(event => /grant|deliver|item|welcome|daily|wargm|spawn/i.test(actionTextBlob(event))).length;
  const money = relatedActions.filter(event => /money|currency|balance|fame|gold|баланс|слава|золото/i.test(actionTextBlob(event))).length;
  const vehicles = relatedActions.filter(event => /vehicle|rental|rent|spawn-vehicle|транспорт|аренд/i.test(actionTextBlob(event))).length;
  return {
    actionsChecked: actions.length > 0 || chats.length > 0,
    commands: commandCount,
    lockpicks: locks,
    grants,
    money,
    vehicles,
    lastAction: relatedActions.sort((a, b) => eventTime(b) - eventTime(a))[0] || null
  };
}

function formatStatNumber(value, digits = 0) {
  const number = Number(value);
  if (!Number.isFinite(number)) return value === 0 ? '0' : '-';
  return number.toLocaleString('ru-RU', {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits
  });
}

function hasStatValue(value) {
  if (value === undefined || value === null) return false;
  const text = String(value).trim();
  return text !== '' && text !== '-' && text.toLowerCase() !== 'нет данных' && text.toLowerCase() !== 'не найден';
}

function optionalHtml(condition, html) {
  return condition ? html : '';
}

function formatCoordsShort(coords) {
  return `${formatStatNumber(Math.round(coords.x))}, ${formatStatNumber(Math.round(coords.y))}, ${formatStatNumber(Math.round(coords.z))}`;
}

function statHeroItem(label, value, note = '') {
  return `<article>
    <span>${escapeHtml(label)}</span>
    <b>${escapeHtml(value ?? '-')}</b>
    ${note ? `<small>${escapeHtml(note)}</small>` : ''}
  </article>`;
}

function statLine(label, value, tone = '') {
  const className = tone ? ` class="${escapeAttr(tone)}"` : '';
  return `<div${className}><span>${escapeHtml(label)}</span><b>${escapeHtml(value ?? '-')}</b></div>`;
}

function statValueFrom(sources, keys) {
  for (const source of sources || []) {
    const value = valueFromKeys(source || {}, keys);
    if (value !== undefined && value !== null && String(value).trim() !== '') return value;
  }
  return '';
}

function statPercent(value) {
  if (value === undefined || value === null || String(value).trim() === '') return null;
  const number = Number(value);
  if (!Number.isFinite(number)) return null;
  const normalized = number >= 0 && number <= 1 ? number * 100 : number;
  return Math.max(0, Math.min(100, Math.round(normalized)));
}

function statBar(label, value, className) {
  const percent = statPercent(value);
  if (percent === null) return '';
  const text = `${percent}%`;
  const width = percent === null ? 0 : percent;
  return `<div class="stat-bar-group">
    <div class="stat-bar-header"><span>${escapeHtml(label)}</span><b>${escapeHtml(text)}</b></div>
    <div class="stat-bar-bg"><div class="stat-bar-fill ${escapeAttr(className)}${percent === null ? ' no-data' : ''}" style="width:${width}%"></div></div>
  </div>`;
}

function attributeBox(code, label, value) {
  if (!hasStatValue(value)) return '';
  const clean = formatStatNumber(value, 1);
  return `<article class="attribute-box">
    <span class="attr-val">${escapeHtml(clean)}</span>
    <span class="attr-code">${escapeHtml(code)}</span>
    <small>${escapeHtml(label)}</small>
  </article>`;
}

function tacticalMetric(label, value, note = '', tone = '') {
  const className = tone ? ` tactical-metric ${escapeAttr(tone)}` : 'tactical-metric';
  return `<article class="${className}">
    <span>${escapeHtml(label)}</span>
    <b>${escapeHtml(value ?? '-')}</b>
    ${note ? `<small>${escapeHtml(note)}</small>` : ''}
  </article>`;
}

function noDataBlock(text = 'Нет данных.') {
  return `<div class="player-stat-empty">${escapeHtml(text)}</div>`;
}

function sourceMetric(label, value, known, note = '') {
  return tacticalMetric(label, known ? value : 'нет данных', known ? note : '', known ? '' : 'muted');
}

function techInfoItem(label, value) {
  return `<div><span>${escapeHtml(label)}</span><b>${escapeHtml(value ?? '-')}</b></div>`;
}

function skillLevelLabel(level) {
  const n = Number(level);
  if (!Number.isFinite(n)) return '-';
  if (n >= 3) return 'Макс';
  if (n >= 2) return 'Средний';
  if (n >= 1) return 'Базовый';
  return 'Нет';
}

function renderSkillMatrix(skillsData) {
  const skills = Array.isArray(skillsData && skillsData.skills) ? skillsData.skills : [];
  if (!skills.length) {
    return '';
  }
  return `<div class="player-skills-grid">${skills.map(skill => {
    const rawLevel = playerFactNumber(skill.level ?? skill.Level);
    const displayLevel = Number.isFinite(rawLevel) && rawLevel >= 3 ? 4 : rawLevel;
    const width = Math.max(0, Math.min(100, (Number.isFinite(displayLevel) ? displayLevel : 0) / 4 * 100));
    const name = skill.name || skill.skillName || skill.dbName || '-';
    const experience = playerFactNumber(skill.experience ?? skill.Experience);
    return `<article class="player-skill-chip" title="DB level: ${escapeAttr(Number.isFinite(rawLevel) ? rawLevel : '-')}. В панели 3 отображается как игровой максимум 4.">
      <div>
        <b>${escapeHtml(name)}</b>
        <span>${escapeHtml(Number.isFinite(rawLevel) ? skillLevelLabel(rawLevel) : 'Неизвестно')}${Number.isFinite(experience) && experience > 0 ? ` · XP ${escapeHtml(Math.round(experience))}` : ''}</span>
      </div>
      <strong>${escapeHtml(Number.isFinite(displayLevel) ? displayLevel : '-')}</strong>
      <i><em style="width:${width}%"></em></i>
    </article>`;
  }).join('')}</div>`;
}

function statMini(label, value, note = '') {
  return `<article>
    <span>${escapeHtml(label)}</span>
    <b>${escapeHtml(value ?? 0)}</b>
    ${note ? `<small>${escapeHtml(note)}</small>` : ''}
  </article>`;
}

function statList(items, emptyText = 'Нет данных.') {
  const clean = (items || []).filter(Boolean);
  if (!clean.length && !emptyText) return '';
  if (!clean.length) return `<div class="player-stat-empty">${escapeHtml(emptyText)}</div>`;
  return `<div class="player-stat-list">${clean.join('')}</div>`;
}

function compactAssetLabel(obj, fallbackType = 'item') {
  const id = pick(obj || {}, ['itemId', 'ItemId', 'itemEntitySetup', 'itemClass', 'type', 'class', 'asset', 'vehicleId', 'VehicleId', 'vehicleType', 'vehicleAsset', '_table'], '');
  return id ? friendlyAssetName(id, fallbackType) : '-';
}

function worldObjectCoords(obj) {
  const x = Number(valueFromKeys(obj || {}, ['x', 'X', 'locationX', 'LocationX', 'coordX', 'posX', 'worldX']));
  const y = Number(valueFromKeys(obj || {}, ['y', 'Y', 'locationY', 'LocationY', 'coordY', 'posY', 'worldY']));
  const z = Number(valueFromKeys(obj || {}, ['z', 'Z', 'locationZ', 'LocationZ', 'coordZ', 'posZ', 'worldZ']));
  return [x, y, z].every(Number.isFinite) ? { x, y, z } : null;
}

function worldObjectCoordText(obj) {
  const coords = worldObjectCoords(obj);
  return coords ? formatCoordsShort(coords) : '';
}

function worldObjectIdText(obj) {
  const value = valueFromKeys(obj || {}, [
    'entityId', 'EntityId', 'vehicleEntityId', 'VehicleEntityId', 'vehicle_entity_id',
    'id', 'Id', 'itemEntityId', 'ItemEntityId'
  ]);
  return value ? `ID ${value}` : '';
}

function renderWorldObjectList(objects, fallbackType, emptyText) {
  const rows = (objects || []).filter(Boolean);
  if (!rows.length) return emptyText ? `<div class="player-stat-empty">${escapeHtml(emptyText)}</div>` : '';
  return `<div class="player-stat-list player-object-list">${rows.map(obj => {
    const id = worldObjectIdText(obj);
    const coords = worldObjectCoordText(obj);
    const details = [coords, id].filter(Boolean).join(' · ');
    return `<article>
      <b>${escapeHtml(compactAssetLabel(obj, fallbackType))}</b>
      ${details ? `<span>${escapeHtml(details)}</span>` : ''}
      ${/^[0-9]+$/.test(String(obj.entityId || '')) ? `<button class="btn" data-container-inventory="${escapeAttr(obj.entityId)}">Инвентарь</button>` : ''}
    </article>`;
  }).join('')}</div>`;
}

function objectMatchesSelected(obj, selected) {
  const id = selectedIdentitySet(selected);
  if (!obj || typeof obj !== 'object') return false;
  const steam = String(valueFromKeys(obj, [
    'steamId', 'SteamId', 'steam', 'ownerSteamId', 'OwnerSteamId', 'ownerSteam',
    'userSteamId', 'user_steam_id', 'lastOwnerSteamId', 'playerSteamId'
  ])).trim();
  const name = String(valueFromKeys(obj, [
    'name', 'Name', 'ownerName', 'OwnerName', 'playerName', 'targetName', 'createdByName', 'lastOwnerName'
  ])).trim().toLowerCase();
  const profile = String(valueFromKeys(obj, [
    'profileId', 'ProfileId', 'userProfileId', 'serverUserProfileId', 'ownerProfileId',
    'ownerUserProfileId', 'OwnerUserProfileId', 'ownerDbId', 'userId', 'UserId'
  ])).trim();
  if (id.steam && steam && id.steam === steam) return true;
  if (id.profile && profile && id.profile === profile) return true;
  if (id.name && name && id.name === name) return true;
  return false;
}

// vehicle-rentals is an append-only audit log.  The runtime cleanup uses the
// most recent row per player, so player statistics must not mistake an older
// `active` row for a vehicle that is still rented after a later expiry/return.
// Keep the raw history in state for audit screens; normalize only the view.
function currentVehicleRentalRecords(rows) {
  const latest = new Map();
  const anonymous = [];
  for (const row of rows || []) {
    if (!row || typeof row !== 'object') continue;
    const steamId = String(valueFromKeys(row, ['steamId', 'SteamId']) || '').trim();
    const name = String(valueFromKeys(row, ['name', 'Name']) || '').trim().toLowerCase();
    const key = steamId ? `steam:${steamId}` : (name ? `name:${name}` : '');
    if (!key) {
      anonymous.push(row);
      continue;
    }
    latest.set(key, row);
  }
  return anonymous.concat(Array.from(latest.values()));
}

function distance2d(a, b) {
  const ax = Number(a && (a.x ?? a.X ?? a.locationX ?? a.LocationX));
  const ay = Number(a && (a.y ?? a.Y ?? a.locationY ?? a.LocationY));
  const bx = Number(b && (b.x ?? b.X ?? b.locationX ?? b.LocationX));
  const by = Number(b && (b.y ?? b.Y ?? b.locationY ?? b.LocationY));
  if (![ax, ay, bx, by].every(Number.isFinite)) return Infinity;
  const dx = ax - bx;
  const dy = ay - by;
  return Math.sqrt(dx * dx + dy * dy);
}

function classifyContainerObject(obj) {
  const text = JSON.stringify(obj || {}).toLowerCase();
  const label = compactAssetLabel(obj, 'item').toLowerCase();
  const combined = `${text} ${label}`;
  const buried = /buried|burial|underground|закоп|bury/.test(combined);
  const chest = /chest|crate|box|сундук|ящик|container|storage/.test(combined);
  const locked = /lock|замок|locked|dial|code|gold|silver|iron/.test(combined);
  return { buried, chest, locked };
}

function buildPlayerWorldStats(selected, coords) {
  const mapLoaded = !!state.map;
  const map = state.map || {};
  const vehicles = Array.isArray(map.vehicles) ? map.vehicles : [];
  const rentals = currentVehicleRentalRecords(Array.isArray(state.vehicleRentals) ? state.vehicleRentals : []);
  const chests = Array.isArray(map.chests) ? map.chests : (Array.isArray(map.containers) ? map.containers : []);
  const flags = Array.isArray(map.flags) ? map.flags : [];
  const hasOwnerData = obj => !!valueFromKeys(obj || {}, [
    'steamId', 'SteamId', 'ownerSteamId', 'OwnerSteamId', 'ownerSteam',
    'userSteamId', 'user_steam_id', 'profileId', 'ProfileId', 'userProfileId',
    'ownerProfileId', 'ownerUserProfileId', 'ownerName', 'OwnerName', 'playerName'
  ]);
  const linkedDbVehicles = vehicles.filter(obj => objectMatchesSelected(obj, selected));
  const linkedRentalVehicles = rentals
    .filter(obj => objectMatchesSelected(obj, selected))
    .filter(obj => {
      const status = String(valueFromKeys(obj || {}, ['status', 'Status']) || '').toLowerCase();
      return !status || status === 'active' || status === 'pending' || status === 'verified';
    })
    .map(obj => Object.assign({}, obj, {
      asset: valueFromKeys(obj || {}, ['vehicleId', 'VehicleId', 'displayName', 'DisplayName', 'alias', 'Alias']),
      entityId: valueFromKeys(obj || {}, ['destroyRef', 'entityId', 'vehicleEntityId'])
    }));
  const rentalSeen = new Set();
  const compactRentalVehicles = linkedRentalVehicles
    .sort((a, b) => eventTime(b) - eventTime(a))
    .filter(obj => {
      const key = [
        valueFromKeys(obj, ['destroyRef', 'entityId', 'vehicleEntityId']),
        valueFromKeys(obj, ['startedAt', 'vehicleId', 'displayName']),
        Math.round(Number(valueFromKeys(obj, ['x', 'X']) || 0)),
        Math.round(Number(valueFromKeys(obj, ['y', 'Y']) || 0))
      ].join('|');
      if (rentalSeen.has(key)) return false;
      rentalSeen.add(key);
      return true;
    });
  const linkedVehicles = linkedDbVehicles.length ? linkedDbVehicles.concat(compactRentalVehicles) : compactRentalVehicles;
  const linkedChests = chests.filter(obj => objectMatchesSelected(obj, selected));
  const linkedFlags = flags.filter(obj => objectMatchesSelected(obj, selected));
  const nearVehicles = vehicles.filter(obj => !objectMatchesSelected(obj, selected) && distance2d(obj, coords) <= 12000);
  const nearChests = chests.filter(obj => !objectMatchesSelected(obj, selected) && distance2d(obj, coords) <= 12000);
  const linkedChestRows = linkedChests.map(obj => Object.assign({ __statsClass: classifyContainerObject(obj) }, obj));
  const classifiedChests = linkedChestRows.map(obj => obj.__statsClass);
  const classifiedNearChests = nearChests.map(classifyContainerObject);
  return {
    source: mapLoaded ? (map.chestSource || map.playerSource || 'карта') : '',
    mapLoaded,
    vehiclesTotal: vehicles.length,
    chestsTotal: chests.length,
    flagsTotal: flags.length,
    vehiclesWithOwner: vehicles.filter(hasOwnerData).length,
    chestsWithOwner: chests.filter(hasOwnerData).length,
    flagsWithOwner: flags.filter(hasOwnerData).length,
    linkedVehicles,
    linkedChests,
    linkedBuriedChests: linkedChestRows.filter(obj => obj.__statsClass && obj.__statsClass.buried),
    linkedStorageChests: linkedChestRows.filter(obj => obj.__statsClass && !obj.__statsClass.buried),
    linkedFlags,
    nearVehicles,
    nearChests,
    buriedChests: classifiedChests.filter(item => item.buried).length,
    lockedChests: classifiedChests.filter(item => item.locked).length,
    nearBuriedChests: classifiedNearChests.filter(item => item.buried).length,
    nearLockedChests: classifiedNearChests.filter(item => item.locked).length
  };
}

function classifyInventoryLocks(rows) {
  const counters = {
    total: 0,
    gold: 0,
    silver: 0,
    iron: 0,
    code: 0,
    keycard: 0,
    other: 0
  };
  const lockRows = [];
  for (const row of rows || []) {
    const raw = [
      row && row.itemId,
      row && row.itemEntitySetup,
      row && row.itemClass,
      row && row.slotKind,
      row && row.name
    ].filter(Boolean).join(' ');
    const lower = raw.toLowerCase();
    if (!/lock|padlock|dial|code|замок|keycard|bcu_lock|gold|silver|iron/.test(lower)) continue;
    counters.total += 1;
    if (/gold|золот/.test(lower)) counters.gold += 1;
    else if (/silver|сереб/.test(lower)) counters.silver += 1;
    else if (/iron|metal|желез/.test(lower)) counters.iron += 1;
    else if (/dial|code|combination|код/.test(lower)) counters.code += 1;
    else if (/keycard|card/.test(lower)) counters.keycard += 1;
    else counters.other += 1;
    lockRows.push(row);
  }
  return { counters, rows: lockRows };
}

function buildPlayerLockStats(selected, rows) {
  const inv = classifyInventoryLocks(rows);
  const actions = Array.isArray(state.actionLog) ? state.actionLog : [];
  const chats = Array.isArray(state.chat) ? state.chat : [];
  const related = actions.concat(chats).filter(event => eventMatchesSelected(event, selected));
  const opened = { total: 0, gold: 0, silver: 0, iron: 0, code: 0, keycard: 0, other: 0, player: 0, world: 0, unknown: 0 };
  const lockEvents = [];
  for (const event of related) {
    const text = actionTextBlob(event).toLowerCase();
    if (!/lockpick|picklock|lock\s*picked|unlock|замк|замок|взлом|отмыч/.test(text)) continue;
    opened.total += 1;
    if (/gold|золот/.test(text)) opened.gold += 1;
    else if (/silver|сереб/.test(text)) opened.silver += 1;
    else if (/iron|metal|желез/.test(text)) opened.iron += 1;
    else if (/dial|code|combination|код/.test(text)) opened.code += 1;
    else if (/keycard|card|ключ-карт|карта/.test(text)) opened.keycard += 1;
    else opened.other += 1;
    if (/player|prisoner|игрок/.test(text)) opened.player += 1;
    else if (/world|door|container|base|мир|двер|сундук|ящик|база/.test(text)) opened.world += 1;
    else opened.unknown += 1;
    lockEvents.push(event);
  }
  return { inventory: inv, opened, events: lockEvents.sort((a, b) => eventTime(b) - eventTime(a)).slice(0, 5) };
}

function renderPlayerStatsPanel() {
  if (!els.playerStatsBody || !state.selectedPlayerTarget) return;
  const selected = state.selectedPlayerTarget;
  const player = findPlayerByIdentity(selected.steamId, selected.name, selected.runtimeKey) || {};
  const key = playerInventoryKey(selected.steamId, selected.name, selected.runtimeKey);
  const facts = cachedPlayerFacts(selected.steamId, selected.name, selected.runtimeKey) || {};
  const inv = state.playerInventory[key] || {};
  const wallet = facts.wallet || {};
  const attrs = facts.attributes || {};
  const skills = facts.skills || {};
  const rows = Array.isArray(inv.rows) ? inv.rows : [];
  const coordSource = Object.keys(player).length ? player : selected;
  const coordX = valueFromKeys(coordSource || {}, ['x', 'X', 'locationX', 'LocationX']);
  const coordY = valueFromKeys(coordSource || {}, ['y', 'Y', 'locationY', 'LocationY']);
  const coordsKnown = Number.isFinite(Number(coordX)) && Number.isFinite(Number(coordY));
  const coords = playerCoords(coordSource);
  const coordText = coordsKnown ? formatCoordsShort(coords) : '';
  const combat = buildPlayerCombatStats(selected);
  const activity = buildPlayerActivityStats(selected);
  const world = buildPlayerWorldStats(selected, coords);
  const lockStats = buildPlayerLockStats(selected, rows);
  const recentEvents = collectKillEvents(false)
    .filter(event => eventMatchesSelected(event, selected, 'killer') || eventMatchesSelected(event, selected, 'victim') || eventMatchesSelected(event, selected, 'attacker') || eventMatchesSelected(event, selected, 'target'))
    .sort((a, b) => eventTime(b) - eventTime(a))
    .slice(0, 4);
  const playerVehicles = world.linkedVehicles || [];
  const playerChests = world.linkedStorageChests || [];
  const playerBuried = world.linkedBuriedChests || [];
  const errors = [
    wallet.error ? `Кошелёк: ${wallet.error}` : '',
    attrs.error ? `Атрибуты: ${attrs.error}` : '',
    skills.error ? `Навыки: ${skills.error}` : '',
    inv.error ? `Инвентарь: ${inv.error}` : ''
  ].filter(Boolean);
  const dossierPills = [
    selected.steamId ? `<span>${escapeHtml(selected.steamId)}</span>` : '',
    selected.profileId ? `<span>профиль ${escapeHtml(selected.profileId)}</span>` : ''
  ].filter(Boolean).join('');
  const balanceValue = playerFactNumber(wallet.normalBalance) ?? playerFactNumber(wallet.moneyBalance);
  const dossierKpis = [
    coordText ? tacticalMetric('Позиция', coordText) : '',
    hasStatValue(balanceValue) ? tacticalMetric('Баланс', formatStatNumber(balanceValue)) : '',
    playerFactNumber(wallet.famePoints) !== null ? tacticalMetric('Слава', formatStatNumber(wallet.famePoints, 2)) : '',
    playerFactNumber(wallet.goldBalance) !== null ? tacticalMetric('Золото', formatStatNumber(wallet.goldBalance)) : '',
    tacticalMetric('Транспорт', playerVehicles.length)
  ].filter(Boolean).join('');
  const strength = playerFactNumber(statValueFrom([attrs], ['strength', 'Strength', 'str', 'STR']));
  const constitution = playerFactNumber(statValueFrom([attrs], ['constitution', 'Constitution', 'con', 'CON']));
  const dexterity = playerFactNumber(statValueFrom([attrs], ['dexterity', 'Dexterity', 'dex', 'DEX']));
  const intelligence = playerFactNumber(statValueFrom([attrs], ['intelligence', 'Intelligence', 'int', 'INT']));
  const attributesHtml = [
    attributeBox('STR', 'Сила', strength),
    attributeBox('CON', 'Телосложение', constitution),
    attributeBox('DEX', 'Ловкость', dexterity),
    attributeBox('INT', 'Интеллект', intelligence)
  ].filter(Boolean).join('');
  const skillsHtml = renderSkillMatrix(skills);
  const combatSourceNote = combat.eventsChecked
    ? `\u0438\u0437 kill-\u043b\u043e\u0433\u043e\u0432: ${combat.eventsChecked}`
    : '\u0436\u0434\u0443 \u0441\u0432\u0435\u0436\u0438\u0435 kill-\u043b\u043e\u0433\u0438';
  const worldSourceNote = world.mapLoaded
    ? `карта: ${world.vehiclesTotal} \u0442\u0440\u0430\u043d\u0441\u043f., ${world.chestsTotal} \u043e\u0431\u044a.`
    : '\u0436\u0434\u0443 \u0434\u0430\u043d\u043d\u044b\u0435 \u043a\u0430\u0440\u0442\u044b';
  const lockSourceNote = (Array.isArray(state.actionLog) || Array.isArray(state.chat))
    ? `\u043b\u043e\u0433\u0438: ${lockStats.events.length} \u0441\u043e\u0431.`
    : '\u0436\u0434\u0443 \u043b\u043e\u0433\u0438';
  const tacticalMetrics = [
    tacticalMetric('\u0423\u0431\u0438\u0439\u0441\u0442\u0432\u0430', combat.kills, combatSourceNote),
    tacticalMetric('\u0421\u043c\u0435\u0440\u0442\u0438', combat.deaths, combatSourceNote),
    tacticalMetric('\u0421\u0435\u0440\u0438\u044f', combat.current, `\u043b\u0443\u0447\u0448\u0430\u044f: ${combat.best}`),
    combat.maxDistance > 0 ? tacticalMetric('\u041c\u0430\u043a\u0441. \u0434\u0438\u0441\u0442\u0430\u043d\u0446\u0438\u044f', `${Math.round(combat.maxDistance)} \u043c`) : '',
    tacticalMetric('\u0422\u0440\u0430\u043d\u0441\u043f\u043e\u0440\u0442', playerVehicles.length, worldSourceNote),
    tacticalMetric('\u0421\u0443\u043d\u0434\u0443\u043a\u0438', playerChests.length, worldSourceNote),
    tacticalMetric('\u0417\u0430\u043a\u043e\u043f\u043a\u0438', playerBuried.length, worldSourceNote),
    tacticalMetric('\u0412\u0441\u043a\u0440\u044b\u0442\u0438\u044f', lockStats.opened.total, lockSourceNote)
  ].filter(Boolean).join('');
  const combatLines = [
    combat.maxDistance > 0 ? statLine('Макс. дистанция', `${Math.round(combat.maxDistance)} м`) : '',
    combat.favoriteWeapon ? statLine('Оружие чаще всего', friendlyAssetName(combat.favoriteWeapon, 'item')) : '',
    combat.lastKill ? statLine('Последнее убийство', formatShortDateTime(eventTime(combat.lastKill) / 1000)) : '',
    combat.lastDeath ? statLine('Последняя смерть', formatShortDateTime(eventTime(combat.lastDeath) / 1000)) : ''
  ].filter(Boolean).join('');
  const openedLockStats = [
    ['Всего вскрыто', lockStats.opened.total],
    ['Золотые', lockStats.opened.gold],
    ['Серебряные', lockStats.opened.silver],
    ['Железные', lockStats.opened.iron],
    ['Кодовые', lockStats.opened.code],
    ['Карты / ключи', lockStats.opened.keycard],
    ['Прочие', lockStats.opened.other]
  ];
  const recentLockEvents = lockStats.events.map(event => `<article>
    <b>${escapeHtml(formatShortDateTime(eventTime(event) / 1000))}</b>
    <span>${escapeHtml(actionTextBlob(event).slice(0, 170) || 'событие замка')}</span>
  </article>`);
  const activityLines = [
    activity.lastAction ? statLine('Последнее действие панели', formatShortDateTime(eventTime(activity.lastAction) / 1000)) : '',
    activity.lastAction ? statLine('Текст последнего действия', actionTextBlob(activity.lastAction).slice(0, 180)) : ''
  ].filter(Boolean).join('');
  const recentKillHtml = recentEvents.map(event => {
    const weapon = parseKillWeapon(event) || '';
    const distance = parseKillDistance(event);
    const text = pick(event, ['message', 'broadcastMessage'], `${pick(event, ['killerName', 'killer'], '')} -> ${pick(event, ['victimName', 'victim'], '')}`);
    const meta = [
      weapon ? friendlyAssetName(weapon, 'item') : '',
      distance ? `${Math.round(Number(distance))} м` : ''
    ].filter(Boolean).join(' · ');
    return `<article><b>${escapeHtml(formatShortDateTime(eventTime(event) / 1000))}</b><span>${escapeHtml(text)}</span>${meta ? `<small>${escapeHtml(meta)}</small>` : ''}</article>`;
  }).join('');
  const activitySection = '';
  els.playerStatsBody.innerHTML = `
    <div class="player-stats-dashboard">
      <section class="player-dossier">
        <div class="player-dossier-main">
          <div class="player-dossier-avatar">${escapeHtml(String(selected.name || 'UN').slice(0, 2).toUpperCase())}</div>
          <div>
            <small>Досье игрока</small>
            <h3>${escapeHtml(selected.name || 'Игрок')}</h3>
            ${dossierPills ? `<div class="player-dossier-pills">${dossierPills}</div>` : ''}
          </div>
        </div>
        <div class="player-dossier-kpis">${dossierKpis}</div>
        ${playerFactsReadNote(facts, 'wallet')}
        ${errors.length ? `<div class="inventory-errors">${errors.map(err => `<span>${escapeHtml(err)}</span>`).join('')}</div>` : ''}
      </section>

      ${attributesHtml ? `<div class="player-stats-tactical-grid player-stats-character-grid">
        <section class="attributes-card player-stats-section">
          <div class="player-stats-section-head">
            <h3>Сохранённые атрибуты</h3>
            <span>STR / CON / DEX / INT</span>
          </div>
          <div class="attributes-grid">${attributesHtml}</div>
          ${playerFactsReadNote(facts, 'attributes')}
        </section>
      </div>` : ''}

      ${skillsHtml ? `<section class="player-stats-section player-stats-section-wide player-skills-card">
        <div class="player-stats-section-head">
          <h3>Навыки персонажа</h3>
          <span>сохранённые уровень и опыт</span>
        </div>
        ${skillsHtml}
        ${playerFactsReadNote(facts, 'skills')}
      </section>` : ''}

      <section class="player-stats-section player-stats-section-wide">
        <div class="player-stats-section-head">
          <h3>Тактическая сводка</h3>
          <span>боевые итоги, имущество и вскрытия без технических заглушек</span>
        </div>
        <div class="tactical-metrics-grid">${tacticalMetrics}</div>
      </section>
    </div>

    <div class="player-stats-layout">
      <section class="player-stats-section">
        <div class="player-stats-section-head">
          <h3>Боевые показатели</h3>
          <span>киллфид и серии</span>
        </div>
        <div class="player-stat-scoreboard">
          ${statMini('\u0423\u0431\u0438\u0439\u0441\u0442\u0432\u0430', combat.kills, combatSourceNote)}
          ${statMini('\u0421\u043c\u0435\u0440\u0442\u0438', combat.deaths, combatSourceNote)}
          ${statMini('\u0422\u0435\u043a\u0443\u0449\u0430\u044f \u0441\u0435\u0440\u0438\u044f', combat.current)}
          ${statMini('\u041b\u0443\u0447\u0448\u0430\u044f \u0441\u0435\u0440\u0438\u044f', combat.best)}
        </div>
        ${combatLines ? `<div class="player-stat-lines">${combatLines}</div>` : ''}
      </section>

      <section class="player-stats-section">
        <div class="player-stats-section-head">
          <h3>Транспорт</h3>
          <span>только транспорт игрока и координаты, если они известны</span>
        </div>
        <div class="player-stat-scoreboard">${statMini('\u0422\u0440\u0430\u043d\u0441\u043f\u043e\u0440\u0442 \u0438\u0433\u0440\u043e\u043a\u0430', playerVehicles.length, worldSourceNote)}</div>
        ${renderWorldObjectList(playerVehicles, 'vehicle', '')}
      </section>

      <section class="player-stats-section">
        <div class="player-stats-section-head">
          <h3>Сундуки и закопки</h3>
          <span>количество и координаты объектов игрока</span>
        </div>
        <div class="player-stat-scoreboard">
          ${statMini('\u0421\u0443\u043d\u0434\u0443\u043a\u0438', playerChests.length, worldSourceNote)}
          ${statMini('\u0417\u0430\u043a\u043e\u043f\u043a\u0438', playerBuried.length, worldSourceNote)}
          ${statMini('\u0412\u0441\u0435\u0433\u043e', playerChests.length + playerBuried.length)}
        </div>
        ${playerChests.length ? `<div class="player-stat-subtitle">Сундуки</div>${renderWorldObjectList(playerChests, 'item', '')}` : ''}
        ${playerBuried.length ? `<div class="player-stat-subtitle">Закопки</div>${renderWorldObjectList(playerBuried, 'item', '')}` : ''}
      </section>

      <section class="player-stats-section">
        <div class="player-stats-section-head">
          <h3>\u0417\u0430\u043c\u043a\u0438 \u0438 \u0432\u0441\u043a\u0440\u044b\u0442\u0438\u044f</h3>
          <span>\u0442\u043e\u043b\u044c\u043a\u043e \u0432\u0441\u043a\u0440\u044b\u0442\u044b\u0435 \u0437\u0430\u043c\u043a\u0438 \u043f\u043e \u0442\u0438\u043f\u0430\u043c</span>
        </div>
        <div class="player-stat-scoreboard">
          ${openedLockStats.slice(0, 4).map(([label, value]) => statMini(label, value)).join('')}
        </div>
        <div class="player-stat-lines">
          ${openedLockStats.slice(4).map(([label, value]) => statLine(label, value)).join('')}
        </div>
        ${statList(recentLockEvents, '')}
      </section>

      ${activitySection}
    </div>`;
}

async function loadPlayerStats(steamId, name, runtimeKey = '', force = false) {
  const context = currentLogContext();
  const previous = {kills:state.kills, chat:state.chat, actionLog:state.actionLog};
  renderPlayerStatsPanel();
  const tasks = [
    loadPlayerFacts(steamId, name, runtimeKey, force).catch(err => ({ error: err && err.message ? err.message : String(err) })),
    loadPlayerInventory(steamId, name, runtimeKey, force).catch(err => ({ error: err && err.message ? err.message : String(err) }))
  ];
  if (force || !Array.isArray(state.kills) || !state.kills.length) {
    tasks.push(api('/api/kills').then(data => {
      if (!moduleReadContextMatches(context) || state.kills !== previous.kills) return;
      state.kills = normalizeKillEvents(arrayFromPayload(data, ['kills', 'events', 'recent', 'rows']));
    }).catch(() => {}));
  }
  if (force || !state.map) {
    tasks.push(api('/api/map').then(data => {
      if (!moduleReadContextMatches(context)) return;
      state.map = data || {};
      // Missing/empty saved containers remain this server's result. Never mix
      // another environment's static laboratory data into a player profile.
    }).catch(() => {}));
  }
  if (force || !Array.isArray(state.vehicleRentals) || !state.vehicleRentals.length) {
    tasks.push(api('/api/module-state?key=vehicle-rental').then(data => {
      if (moduleReadContextMatches(context)) state.vehicleRentals = arrayFromPayload(data, ['rentals', 'vehicles', 'items', 'rows']);
    }).catch(() => {}));
  }
  if (force || !Array.isArray(state.chat) || !state.chat.length || !Array.isArray(state.actionLog) || !state.actionLog.length) {
    tasks.push(Promise.all([
      api('/api/chat?limit=300').then(data => {
        if (moduleReadContextMatches(context) && state.chat === previous.chat) state.chat = arrayFromPayload(data, ['chat', 'messages', 'recent', 'events']);
      }).catch(() => {}),
      api('/api/action-log?limit=300').then(data => {
        if (moduleReadContextMatches(context) && state.actionLog === previous.actionLog) state.actionLog = arrayFromPayload(data, ['actions', 'events', 'recent', 'rows']);
      }).catch(() => {})
    ]));
  }
  await Promise.all(tasks);
  if (moduleReadContextMatches(context)) renderPlayerStatsPanel();
}

async function loadPlayerInventory(steamId, name, runtimeKey = '', force = false) {
  if (typeof runtimeKey === 'boolean') {
    force = runtimeKey;
    runtimeKey = '';
  }
  const key = playerInventoryKey(steamId, name, runtimeKey);
  const cached = state.playerInventory[key];
  if (cached && !force && !cached.error && !cached.loading) {
    renderPlayerInventoryPanel();
    return cached;
  }
  state.playerInventory[key] = Object.assign({}, cached || {}, { loading: true, error: null });
  renderPlayerInventoryPanel();
  // Show loading immediately; thumbnails must not delay the inventory request.
  loadItemIconAssets({ rerender: true }).catch(() => {});
  try {
    const data = await api(`/api/player-inventory?steamId=${encodeURIComponent(steamId || '')}&name=${encodeURIComponent(name || '')}&runtimeKey=${encodeURIComponent(runtimeKey || '')}`);
    state.playerInventory[key] = Object.assign({}, data || {}, { loading: false, error: null, fetchedAt: new Date().toISOString() });
  } catch (err) {
    state.playerInventory[key] = { loading: false, error: err && err.message ? err.message : String(err), rows: [], quickSlots: [] };
  }
  renderPlayerInventoryPanel();
  renderPlayerStatsPanel();
  return state.playerInventory[key];
}

function renderPlayerInventoryPanel() {
  if (!els.playerInventoryBody || !state.selectedPlayerTarget) return;
  const { steamId, name, runtimeKey } = state.selectedPlayerTarget;
  const inv = state.playerInventory[playerInventoryKey(steamId, name, runtimeKey)];
  if (!inv || inv.loading) {
    els.playerInventoryBody.innerHTML = '<div class="muted-line">Загружаю инвентарь...</div>';
    return;
  }
  if (inv.error) {
    els.playerInventoryBody.innerHTML = `<div class="event">${escapeHtml(inv.error)}</div>`;
    return;
  }
  const rows = Array.isArray(inv.rows) ? inv.rows : [];
  const quick = Array.isArray(inv.quickSlots) ? inv.quickSlots : [];
  const hands = rows.find(row => String(row.slotKind || '').toLowerCase() === 'hands');
  const errors = Array.isArray(inv.errors) ? inv.errors : [];
  els.playerInventoryBody.innerHTML = `
    <div class="inventory-block">
      <h3>В руках</h3>
      ${hands ? renderInventoryNode(hands, new Map()) : '<div class="muted-line">Пусто или слот не сохранён в базе.</div>'}
    </div>
    <div class="inventory-block">
      <h3>Быстрые слоты</h3>
      <div class="quick-slots">${quick.length ? quick.map(slot => {
        const id = slot.itemId || slot.itemEntitySetup || slot.itemClass || '';
        return `<span><b>${escapeHtml(slot.slotIndex ?? '-')}</b> ${catalogIconHtml({ itemId: id }, 'item')} ${escapeHtml(friendlyAssetName(id, 'item'))}</span>`;
      }).join('') : '<span>Нет записей</span>'}</div>
    </div>
    <div class="inventory-block">
      <h3>Экипировка и контейнеры</h3>
      <div class="inventory-tree">${renderInventoryTree(rows)}</div>
    </div>
    ${errors.length ? `<div class="inventory-errors">${errors.map(err => `<span>${escapeHtml(err.area || 'db')}: ${escapeHtml(err.message || '')}</span>`).join('')}</div>` : ''}`;
  syncRuntimeMutationControls();
}

function refreshSelectedInventorySoon(delay = 1600, target = state.selectedPlayerTarget) {
  const selected = target ? Object.assign({}, target) : null;
  if (!selected) return;
  window.setTimeout(() => loadPlayerInventory(selected.steamId, selected.name, selected.runtimeKey, true).catch(toast), delay);
}

function refreshSelectedFactsSoon(delay = 1200) {
  const selected = state.selectedPlayerTarget;
  if (!selected) return;
  window.setTimeout(() => loadPlayerFacts(selected.steamId, selected.name, selected.runtimeKey, true).catch(toast), delay);
}

function serviceTargetBody() {
  return playerTargetBody((els.serviceTarget && els.serviceTarget.value || '').trim());
}

function serviceTargetPlayer() {
  const target = normalizeTargetText((els.serviceTarget && els.serviceTarget.value || '').trim());
  const lower = target.toLowerCase();
  if (!target) return null;
  return (state.players || []).find(player => {
    const steamId = String(player.steamId || player.SteamId || player.steam || '');
    const name = String(player.name || player.Name || player.playerName || '');
    const runtimeKey = String(player.runtimeKey || player.RuntimeKey || '');
    return steamId === target || name.toLowerCase() === lower || runtimeKey === target;
  }) || null;
}

function numberFromKeys(obj, keys) {
  for (const key of keys) {
    const value = Number(obj && obj[key]);
    if (Number.isFinite(value)) return value;
  }
  return null;
}

function playerXY(player) {
  if (!player) return null;
  const x = numberFromKeys(player, ['x', 'X', 'locationX', 'LocationX']);
  const y = numberFromKeys(player, ['y', 'Y', 'locationY', 'LocationY']);
  return Number.isFinite(x) && Number.isFinite(y) ? { x, y } : null;
}

function distance2dClient(ax, ay, bx, by) {
  const dx = Number(ax) - Number(bx);
  const dy = Number(ay) - Number(by);
  return Math.sqrt(dx * dx + dy * dy);
}

function selectedFastRoutePoint() {
  const opt = els.fastRoute && els.fastRoute.selectedOptions ? els.fastRoute.selectedOptions[0] : null;
  const parts = opt && opt.dataset.point ? opt.dataset.point.split(',').map(Number) : [];
  const routeX = parts.length >= 2 && Number.isFinite(parts[0]) ? parts[0] : Number(els.fastX && els.fastX.value || 0);
  const routeY = parts.length >= 2 && Number.isFinite(parts[1]) ? parts[1] : Number(els.fastY && els.fastY.value || 0);
  return { option: opt, x: routeX, y: routeY };
}

function fastTravelConfiguredPrice(route) {
  const explicit = els.fastFare && els.fastFare.value.trim() !== '' ? Number(els.fastFare.value) : null;
  if (Number.isFinite(explicit) && explicit > 0) return Math.max(0, Math.floor(explicit));
  const optionPrice = route && route.option && route.option.dataset.price !== '' ? Number(route.option.dataset.price) : null;
  if (Number.isFinite(optionPrice) && optionPrice > 0) return Math.max(0, Math.floor(optionPrice));
  const fast = moduleConfig('fast-travel');
  const fixed = Number(fast.FixedFare ?? fast.fixedFare ?? fast.TravelCost ?? fast.travelCost ?? 0);
  if (Number.isFinite(fixed) && fixed > 0) return Math.max(0, Math.floor(fixed));
  return null;
}

function updateFastTravelPricePreview() {
  if (!els.fastPricePreview) return;
  const route = selectedFastRoutePoint();
  if (route.option?.dataset.random === 'true') {
    els.fastPricePreview.textContent = `Сервер выберет одну из ${route.option.dataset.pointsCount || '?'} точек для этой поездки и рассчитает цену. Ручные координаты и цена здесь не применяются.`;
    return;
  }
  const fixedPrice = fastTravelConfiguredPrice(route);
  const player = serviceTargetPlayer();
  const position = playerXY(player);
  const routeName = route.option ? route.option.textContent.trim() : 'ручная точка';
  if (fixedPrice !== null) {
    els.fastPricePreview.textContent = `Цена до "${routeName}": ${fixedPrice}.`;
    return;
  }
  if (!position) {
    els.fastPricePreview.textContent = 'Цена считается от позиции игрока: укажи онлайн-игрока сверху.';
    return;
  }
  if (!Number.isFinite(route.x) || !Number.isFinite(route.y)) {
    els.fastPricePreview.textContent = 'Укажи маршрут или координаты точки.';
    return;
  }
  const fast = moduleConfig('fast-travel');
  const rate = Number(fast.RatePerMeter ?? fast.ratePerMeter ?? 0.5);
  const fare = Math.max(0, Math.floor(distance2dClient(position.x, position.y, route.x, route.y) * (Number.isFinite(rate) ? rate : 0.5) + 0.5));
  els.fastPricePreview.textContent = `Цена до "${routeName}": ${fare}. Расстояние: ${Math.floor(distance2dClient(position.x, position.y, route.x, route.y) + 0.5)} см.`;
}

const wargmModeMeta = {
  item: {
    label: 'Предметы',
    hint: 'Для кейса добавь несколько предметов в набор. Если набор пуст, выдастся один предмет из поля ID.'
  },
  vehicle: {
    label: 'Транспорт',
    hint: 'Выдача транспорта ставится в live-очередь и выполняется рядом с выбранным игроком.'
  },
  cargodrop: {
    label: 'Cargo drop',
    hint: 'Вызывает SCUM cargo drop по live-координатам выбранного игрока через ScheduleWorldEvent BP_CargoDropEvent X= Y= Z=.'
  },
  vip: {
    label: 'VIP',
    hint: 'Выдаёт VIP-привилегию на указанное число дней. Если у игрока уже есть VIP, срок продлится от текущей даты окончания.'
  },
  money: {
    label: 'Баланс',
    hint: 'Изменяет обычный баланс игрока через безопасный bridge route.'
  },
  gold: {
    label: 'Золото',
    hint: 'Начисляет или списывает золото игроку через безопасный bridge route.'
  },
  fame: {
    label: 'Очки славы',
    hint: 'Начисляет или списывает очки славы поверх текущей суммы.'
  },
  skill: {
    label: 'Навык',
    hint: 'Выбери навык из каталога или введи точное имя, например Handgun или Melee Weapons.'
  },
  allskills: {
    label: 'Все навыки',
    hint: 'Выдаёт весь список навыков SCUM выбранному игроку. Для полной прокачки оставь уровень 4.'
  },
  attributes: {
    label: 'Атрибуты',
    hint: 'Укажи четыре значения персонажа: сила, тело, ловкость и интеллект.'
  },
  command: {
    label: 'Команда',
    hint: 'Для редких случаев. Используй только проверенные SCUM-команды.'
  }
};

function findCatalogItemLabel(itemId) {
  const key = String(itemId || '').trim().toLowerCase();
  if (!key) return '';
  const item = (state.items || []).find(row => String(row.itemId || row.id || '').toLowerCase() === key);
  if (!item) return '';
  return item.name || item.category || '';
}

function wargmTargetLabel() {
  const target = (els.serviceTarget && els.serviceTarget.value || '').trim();
  return target || 'цель не указана';
}

function buildWargmPreview() {
  const mode = els.wargmMode ? els.wargmMode.value : 'item';
  if (mode === 'item') {
    const items = state.wargmItems.length
      ? state.wargmItems
      : ((els.wargmItemId && els.wargmItemId.value.trim()) ? [{ ItemId: els.wargmItemId.value.trim(), Quantity: Number(els.wargmQty && els.wargmQty.value || 1) }] : []);
    const count = items.reduce((sum, item) => sum + Math.max(1, Number(item.Quantity || 1)), 0);
    return items.length
      ? `К выдаче: ${items.length} строк, ${count} шт. Цель: ${wargmTargetLabel()}.`
      : `Выбери предмет или собери набор. Цель: ${wargmTargetLabel()}.`;
  }
  if (mode === 'vehicle') return `Транспорт: ${(els.wargmVehicleId && els.wargmVehicleId.value.trim()) || 'не выбран'}. Цель: ${wargmTargetLabel()}.`;
  if (mode === 'cargodrop') return `Cargo drop будет вызван рядом с игроком. Цель: ${wargmTargetLabel()}.`;
  if (mode === 'vip') return `VIP на ${Number(els.wargmAmount && els.wargmAmount.value || 30)} дней. Цель: ${wargmTargetLabel()}.`;
  if (mode === 'money') return `Баланс: ${Number(els.wargmAmount && els.wargmAmount.value || 0)}. Цель: ${wargmTargetLabel()}.`;
  if (mode === 'gold') return `Золото: ${Number(els.wargmAmount && els.wargmAmount.value || 0)}. Цель: ${wargmTargetLabel()}.`;
  if (mode === 'fame') return `Очки славы: ${Number(els.wargmAmount && els.wargmAmount.value || 0)}. Цель: ${wargmTargetLabel()}.`;
  if (mode === 'skill') return `Навык: ${(els.wargmSkill && els.wargmSkill.value.trim()) || 'не выбран'}, уровень ${Number(els.wargmSkillLevel && els.wargmSkillLevel.value || 0)}. Цель: ${wargmTargetLabel()}.`;
  if (mode === 'allskills') return `Все навыки: уровень ${Number(els.wargmAllSkillLevel && els.wargmAllSkillLevel.value || 4)}. Цель: ${wargmTargetLabel()}.`;
  if (mode === 'attributes') {
    return `Атрибуты: ${Number(els.wargmStrength && els.wargmStrength.value || 0)} / ${Number(els.wargmConstitution && els.wargmConstitution.value || 0)} / ${Number(els.wargmDexterity && els.wargmDexterity.value || 0)} / ${Number(els.wargmIntelligence && els.wargmIntelligence.value || 0)}. Цель: ${wargmTargetLabel()}.`;
  }
  return `Команда: ${(els.wargmCommand && els.wargmCommand.value.trim()) || 'не указана'}. Цель: ${wargmTargetLabel()}.`;
}

function updateWargmModeUi() {
  const mode = els.wargmMode ? els.wargmMode.value : 'item';
  const meta = wargmModeMeta[mode] || wargmModeMeta.item;
  document.querySelectorAll('[data-wargm-mode]').forEach(block => {
    const modes = String(block.dataset.wargmMode || '').split(/\s+/).filter(Boolean);
    block.hidden = !modes.includes(mode);
  });
  if (els.wargmModePill) els.wargmModePill.textContent = meta.label;
  if (els.wargmModeHint) els.wargmModeHint.textContent = meta.hint;
  if (els.wargmPreview) els.wargmPreview.textContent = buildWargmPreview();
  if (els.wargmDeliver) els.wargmDeliver.textContent = mode === 'item' ? 'Выдать предметы' : `Выдать: ${meta.label.toLowerCase()}`;
}

function validateWargmRequest() {
  const mode = els.wargmMode ? els.wargmMode.value : 'item';
  const target = (els.serviceTarget && els.serviceTarget.value || '').trim();
  if (!target) return 'Укажи SteamID или имя игрока в верхнем поле.';
  if (mode === 'item') {
    const hasSingle = !!(els.wargmItemId && els.wargmItemId.value.trim());
    if (!state.wargmItems.length && !hasSingle) return 'Добавь предмет в набор или укажи один ID предмета.';
  }
  if (mode === 'vehicle' && !(els.wargmVehicleId && els.wargmVehicleId.value.trim())) return 'Укажи ID транспорта.';
  if ((mode === 'money' || mode === 'gold' || mode === 'fame') && !Number(els.wargmAmount && els.wargmAmount.value || 0)) return 'Укажи ненулевую сумму.';
  if (mode === 'vip' && Number(els.wargmAmount && els.wargmAmount.value || 0) < 1) return 'Укажи срок VIP в днях.';
  if (mode === 'skill' && !(els.wargmSkill && els.wargmSkill.value.trim())) return 'Укажи навык.';
  if (mode === 'attributes') {
    const values = [els.wargmStrength, els.wargmConstitution, els.wargmDexterity, els.wargmIntelligence].map(input => Number(input && input.value || 0));
    if (values.every(value => value === 0)) return 'Укажи значения атрибутов.';
  }
  if (mode === 'command' && !(els.wargmCommand && els.wargmCommand.value.trim())) return 'Укажи команду.';
  return '';
}

function renderWargmItems() {
  if (!els.wargmItemsList) return;
  els.wargmItemsList.innerHTML = state.wargmItems.length
    ? state.wargmItems.map((item, index) => `<div class="mini-row">
        ${catalogThumbHtml(item.ItemId, 'item', { className: 'wargm-mini-item-thumb', allowGenerated: true })}
        <span><b>${escapeHtml(item.ItemId)}</b>${findCatalogItemLabel(item.ItemId) ? ` <em>${escapeHtml(findCatalogItemLabel(item.ItemId))}</em>` : ''} x ${Number(item.Quantity || 1)}</span>
        <button class="mini-action danger" type="button" data-wargm-remove-item="${index}">Удалить</button>
      </div>`).join('')
    : '<span class="muted-line">Набор пуст. Добавь предметы для кейса или оставь один ID в поле выше.</span>';
  updateWargmModeUi();
}

function addWargmItemFromInputs() {
  const itemId = (els.wargmItemId && els.wargmItemId.value || '').trim();
  const quantity = Math.max(1, Number(els.wargmQty && els.wargmQty.value || 1));
  if (!itemId) {
    toast('Укажи ID предмета.');
    return;
  }
  state.wargmItems.push({ ItemId: itemId, Quantity: quantity });
  if (els.wargmItemId) els.wargmItemId.value = '';
  if (els.wargmQty) els.wargmQty.value = '1';
  renderWargmItems();
}

function resetSelectedPlayerDetailPanels() {
  if (els.playerStatsBody) {
    els.playerStatsBody.innerHTML = '<div class="muted-line">Статистика не читается в фоне. Открой вкладку и нажми обновление, когда она нужна.</div>';
  }
  if (els.playerFactsBody) {
    els.playerFactsBody.innerHTML = '';
  }
  if (els.playerCharacterFactsBody) {
    els.playerCharacterFactsBody.innerHTML = '<div class="muted-line">Данные персонажа не читаются в фоне. Открой вкладку и нажми обновить, когда они нужны.</div>';
  }
  if (els.playerEconomyFactsBody) {
    els.playerEconomyFactsBody.innerHTML = '<div class="muted-line">Баланс не читается в фоне. Нажми "Обновить данные", когда нужно проверить начисление.</div>';
  }
  if (els.playerInventoryBody) {
    els.playerInventoryBody.innerHTML = '<div class="muted-line">Инвентарь не мониторится автоматически. Нажми "Обновить инвентарь", когда он реально нужен.</div>';
  }
}

function getPlayerActionCard() {
  return els.playerActionCard ||
    document.getElementById('playerActionCard') ||
    (els.playerActionModal && els.playerActionModal.querySelector('.modal-card')) ||
    (els.profileActionDock && els.profileActionDock.querySelector('.modal-card'));
}

function playerCardKey(target = state.selectedPlayerTarget) {
  return target ? String(target.steamId || target.runtimeKey || target.name || '') : '';
}

function rememberPlayerCardDraft(input) {
  if (!input || !input.id || input.readOnly || !playerCardKey()) return;
  input.dataset.playerDraftDirty = 'true';
  if (!state.playerCardDrafts) state.playerCardDrafts = new Map();
  const key = playerCardKey();
  const draft = state.playerCardDrafts.get(key) || {};
  draft[input.id] = { value: input.value, checked: input.checked };
  state.playerCardDrafts.delete(key);
  state.playerCardDrafts.set(key, draft);
  // Session-memory only: never persist player messages or administrative forms.
  while (state.playerCardDrafts.size > 20) state.playerCardDrafts.delete(state.playerCardDrafts.keys().next().value);
}

function restorePlayerCardDraft() {
  const card = getPlayerActionCard();
  if (!card) return;
  const draft = state.playerCardDrafts && state.playerCardDrafts.get(playerCardKey()) || {};
  card.querySelectorAll('input, textarea, select').forEach(input => {
    if (!input.id || input.readOnly) return;
    const saved = draft[input.id];
    if (saved) {
      input.value = saved.value;
      if (typeof saved.checked === 'boolean') input.checked = saved.checked;
      input.dataset.playerDraftDirty = 'true';
    } else if (!['playerActionX', 'playerActionY', 'playerActionZ'].includes(input.id)) {
      input.value = input.tagName === 'SELECT' ? (Array.from(input.options).find(option => option.defaultSelected) || input.options[0] || {}).value || '' : input.defaultValue || '';
      delete input.dataset.playerDraftDirty;
    }
  });
}

function restorePlayerCardFocus(trigger, target) {
  const card = getPlayerActionCard();
  const tryFocus = node => {
    if (!node || !node.isConnected || node === document.body || node === document.documentElement ||
        typeof node.focus !== 'function' || (card && card.contains(node))) return false;
    if (node.matches(':disabled') || node.closest('[inert], [hidden], [aria-hidden="true"]') || !node.getClientRects().length) return false;
    try {
      node.focus({ preventScroll: true });
      return document.activeElement === node;
    } catch { return false; }
  };
  if (tryFocus(trigger)) return true;
  // Polling rebuilds the player rows while the modal is open. Resolve the
  // replacement opener by captured identity, not a stale node or CSS text.
  const steam = String(target?.steamId || '').trim();
  const runtime = String(target?.runtimeKey || '').trim();
  const name = String(target?.name || '').trim().toLowerCase();
  const openers = Array.from(els.playersList?.querySelectorAll('.player-row-open, button[data-act="modal"]') || []);
  const matches = openers.filter(node => steam ? String(node.dataset.steam || '').trim() === steam
    : runtime ? String(node.dataset.runtime || '').trim() === runtime
      : name && String(node.dataset.name || '').trim().toLowerCase() === name);
  if (matches.length === 1 && tryFocus(matches[0])) return true;
  // A disconnected/filtered/ambiguous player must not redirect keyboard
  // focus to another player. Return to a usable section control instead.
  for (const node of [els.playerSearch, els.refreshPlayers, els.playersSort,
    document.querySelector('.nav-item[data-page="players"]'), els.globalSearchButton]) {
    if (tryFocus(node)) return true;
  }
  return false;
}

function setPlayerCardModalMode(modal) {
  const card = getPlayerActionCard();
  if (!card) return;
  card.setAttribute('role', modal ? 'dialog' : 'region');
  if (modal) card.setAttribute('aria-modal', 'true');
  else card.removeAttribute('aria-modal');
  if (modal && !state.playerCardInertBackground) {
    state.playerCardReturnFocus = document.activeElement;
    state.playerCardReturnTarget = { ...state.selectedPlayerTarget };
    state.playerCardInertBackground = Array.from(document.body.children)
      .filter(node => node !== els.playerActionModal && !['SCRIPT', 'STYLE', 'LINK'].includes(node.tagName))
      .map(node => ({ node, inert: node.inert }));
    state.playerCardInertBackground.forEach(entry => { entry.node.inert = true; });
    card.focus({ preventScroll: true });
  } else if (!modal && state.playerCardInertBackground) {
    state.playerCardInertBackground.forEach(entry => { entry.node.inert = entry.inert; });
    state.playerCardInertBackground = null;
    const trigger = state.playerCardReturnFocus;
    const target = state.playerCardReturnTarget;
    state.playerCardReturnFocus = null;
    state.playerCardReturnTarget = null;
    restorePlayerCardFocus(trigger, target);
  }
}

function handlePlayerCardKeydown(event) {
  const card = getPlayerActionCard();
  if (!card || state.commandPaletteOpen) return;
  if (event.key === 'Escape') {
    event.preventDefault();
    event.stopPropagation();
    closePlayerActionModal();
    return;
  }
  const tab = event.target.closest('[data-player-tab]');
  if (tab && ['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) {
    const tabs = Array.from(card.querySelectorAll('[data-player-tab]'));
    const index = tabs.indexOf(tab);
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? tabs.length - 1 : (index + (event.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length;
    event.preventDefault();
    setPlayerActionTab(tabs[next].dataset.playerTab);
    tabs[next].focus({ preventScroll: true });
    return;
  }
  if (!isPlayerActionDocked() && event.key === 'Tab') {
    const focusable = Array.from(card.querySelectorAll('button, input, select, textarea, summary, [tabindex]'))
      .filter(node => !node.matches(':disabled') && node.tabIndex >= 0 && node.getClientRects().length);
    const first = focusable[0] || card, last = focusable[focusable.length - 1] || card;
    if (event.shiftKey && (document.activeElement === first || document.activeElement === card)) {
      event.preventDefault(); last.focus();
    } else if (!event.shiftKey && (document.activeElement === last || document.activeElement === card)) {
      event.preventDefault(); first.focus();
    }
  }
  // Keep global navigation shortcuts from opening a second overlay behind a modal.
  if (!isPlayerActionDocked() && (event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
    event.preventDefault(); event.stopPropagation();
  }
}

function mountPlayerActionCard(inline = false) {
  const card = getPlayerActionCard();
  if (!card) return false;
  if (inline && els.profileActionDock) {
    setPlayerCardModalMode(false);
    if (card.parentNode !== els.profileActionDock) els.profileActionDock.appendChild(card);
    els.profileActionDock.classList.remove('hidden');
    els.profileActionDock.setAttribute('aria-hidden', 'false');
    if (els.playerActionModal) {
      els.playerActionModal.classList.add('hidden');
      els.playerActionModal.setAttribute('aria-hidden', 'true');
    }
    if (els.playerActionClose) els.playerActionClose.textContent = 'Скрыть';
    return true;
  }
  if (els.playerActionModal && card.parentNode !== els.playerActionModal) els.playerActionModal.appendChild(card);
  if (els.profileActionDock) {
    els.profileActionDock.classList.add('hidden');
    els.profileActionDock.setAttribute('aria-hidden', 'true');
  }
  if (els.playerActionClose) els.playerActionClose.textContent = '×';
  return false;
}

function isPlayerActionDocked() {
  const card = getPlayerActionCard();
  return Boolean(card && els.profileActionDock && card.parentNode === els.profileActionDock);
}

function openPlayerActionModal(steamId, name, runtimeKey = '', tab = 'message', profileId = '', options = {}) {
  if (['message', 'stats', 'inventory', 'items', 'position', 'economy', 'character', 'vehicle', 'guard'].includes(runtimeKey)) {
    tab = runtimeKey;
    runtimeKey = '';
  }
  if (tab === 'stats') tab = 'character';
  const selected = setSelectedPlayerTarget(steamId, name, runtimeKey, profileId);
  const sameCard = state.playerCardIdentity === playerCardKey(selected);
  state.playerCardIdentity = playerCardKey(selected);
  const target = selected.target || '';
  els.playerActionTarget.value = target;
  syncRuntimeMutationControls();
  els.playerActionTitle.textContent = selected.name || 'Игрок без имени';
  restorePlayerCardDraft();
  syncPlayerStack();
  if (!sameCard) {
    if (els.playerActionResult && els.playerActionResult.dataset.actionPending !== 'true') els.playerActionResult.textContent = '';
    resetSelectedPlayerDetailPanels();
  }
  if (els.playerActionVehicleId && !els.playerActionVehicleId.value) {
    const firstVehicle = (state.vehicles || [])[0];
    els.playerActionVehicleId.value = firstVehicle ? catalogIdFor(firstVehicle, 'vehicle') : 'BPC_WolfsWagen';
  }
  setPlayerActionTab(tab);
  updatePlayerWelcomeControls();
  updatePlayerBattlepassControls();
  ensurePlayerCardModulesLoaded().catch(() => {
    // A failed read is unknown, never an enabled/disabled runtime claim.
    updatePlayerBattlepassControls();
  });
  refreshWelcomeTimers().catch(() => updatePlayerWelcomeControls());
  // This bounded, read-only refresh is required before a player mutation can
  // become available.  A failed refresh deliberately leaves the controls off.
  refreshSelectedPlayerRuntime().then(syncRuntimeMutationControls);
  const shouldDock = Boolean(options.inline);
  if (mountPlayerActionCard(shouldDock)) return;
  els.playerActionModal.classList.remove('hidden');
  els.playerActionModal.setAttribute('aria-hidden', 'false');
  setPlayerCardModalMode(true);
}

function closePlayerActionModal() {
  if (els.playerActionResult && els.playerActionResult.dataset.actionPending === 'true') {
    pushPanelNotice('Действие уже отправлено. Закрытие карточки его не отменяет; результат появится после ответа.', 'info');
  }
  if (isPlayerActionDocked()) {
    if (els.profileActionDock) {
      els.profileActionDock.classList.add('hidden');
      els.profileActionDock.setAttribute('aria-hidden', 'true');
    }
    setPlayerCardModalMode(false);
    return;
  }
  els.playerActionModal.classList.add('hidden');
  els.playerActionModal.setAttribute('aria-hidden', 'true');
  // Hide the dialog, release its inert background, then restore external
  // focus. No focus is left inside an element that is about to be hidden.
  setPlayerCardModalMode(false);
}

function setPlayerActionTab(tab) {
  if (tab === 'items' || tab === 'vehicle') preparePlayerPicker(tab === 'vehicle').catch(toast);
  if (tab === 'inventory' || tab === 'character') ensurePanelCatalogs().catch(toast);
  document.querySelectorAll('[data-player-tab]').forEach(btn => {
    const active = btn.dataset.playerTab === tab;
    btn.classList.toggle('active', active);
    btn.setAttribute('role', 'tab');
    btn.id = `player-tab-${btn.dataset.playerTab}`;
    btn.setAttribute('aria-controls', `player-pane-${btn.dataset.playerTab}`);
    btn.setAttribute('aria-selected', String(active));
    btn.tabIndex = active ? 0 : -1;
  });
  document.querySelectorAll('[data-player-pane]').forEach(pane => {
    pane.classList.toggle('active', pane.dataset.playerPane === tab);
    pane.classList.remove('group-active');
    pane.id = `player-pane-${pane.dataset.playerPane}`;
    pane.setAttribute('role', 'tabpanel');
    pane.setAttribute('aria-labelledby', `player-tab-${pane.dataset.playerPane}`);
    pane.hidden = pane.dataset.playerPane !== tab;
  });
  if (tab === 'vehicle' && els.playerActionVehicleId && !els.playerActionVehicleId.value) {
    const firstVehicle = (state.vehicles || [])[0];
    els.playerActionVehicleId.value = firstVehicle ? catalogIdFor(firstVehicle, 'vehicle') : 'BPC_WolfsWagen';
  }
  if (tab === 'stats' && state.selectedPlayerTarget) {
    loadPlayerStats(state.selectedPlayerTarget.steamId, state.selectedPlayerTarget.name, state.selectedPlayerTarget.runtimeKey).catch(toast);
  }
  if (tab === 'character' && state.selectedPlayerTarget) {
    loadPlayerFacts(state.selectedPlayerTarget.steamId, state.selectedPlayerTarget.name, state.selectedPlayerTarget.runtimeKey).catch(toast);
  }
  if (tab === 'economy' && state.selectedPlayerTarget) {
    loadPlayerFacts(state.selectedPlayerTarget.steamId, state.selectedPlayerTarget.name, state.selectedPlayerTarget.runtimeKey).catch(toast);
  }
  if (tab === 'inventory' && state.selectedPlayerTarget) {
    loadPlayerInventory(state.selectedPlayerTarget.steamId, state.selectedPlayerTarget.name, state.selectedPlayerTarget.runtimeKey).catch(toast);
  }
}

function modalTargetBody() {
  const target = (els.playerActionTarget && els.playerActionTarget.value || '').trim();
  const selected = state.selectedPlayerTarget;
  if (!selected || !target || ![selected.target, selected.steamId, selected.name].includes(target)) {
    throw new Error('Цель действия не совпадает с открытой карточкой. Выбери игрока заново в списке.');
  }
  // Return a new request snapshot. Never reinterpret the card's display field
  // as a second player, independently of its header/confirmation context.
  return selectedPlayerBody();
}

function runtimeMutationUiTarget() {
  try {
    return modalTargetBody();
  } catch (_) {
    // A tampered/mismatched read-only field must disable the card, never enable
    // actions for a different player that happens to exist in the live list.
    return {};
  }
}

function syncRuntimeMutationControls() {
  const status = runtimeTargetStatus(runtimeMutationUiTarget());
  const blocked = !status.ok;
  const explanation = blocked ? `Для действий с персонажем требуется активное подключение. ${status.message}` : '';
  document.querySelectorAll('[data-runtime-mutation]').forEach(control => {
    if (blocked) {
      if (control.dataset.runtimeGuardBlocked !== 'true') {
        control.dataset.runtimeGuardBlocked = 'true';
        control.dataset.runtimeGuardWasDisabled = control.disabled ? 'true' : 'false';
        control.dataset.runtimeGuardTitle = control.getAttribute('title') || '';
      }
      control.disabled = true;
      control.setAttribute('aria-disabled', 'true');
      control.title = status.message;
      return;
    }
    if (control.dataset.runtimeGuardBlocked === 'true') {
      control.disabled = control.dataset.runtimeBusinessDisabled === 'true' || control.dataset.runtimeGuardWasDisabled === 'true';
      if (control.dataset.runtimeGuardTitle) control.title = control.dataset.runtimeGuardTitle;
      else control.removeAttribute('title');
      delete control.dataset.runtimeGuardBlocked;
      delete control.dataset.runtimeGuardWasDisabled;
      delete control.dataset.runtimeGuardTitle;
    }
    control.removeAttribute('aria-disabled');
  });
  document.querySelectorAll('[data-runtime-mutation-status]').forEach(el => {
    el.textContent = explanation;
    el.setAttribute('aria-hidden', blocked ? 'false' : 'true');
  });
  document.querySelectorAll('[data-runtime-mutation-guard]').forEach(el => {
    el.classList.toggle('hidden', !blocked);
    el.setAttribute('aria-hidden', blocked ? 'false' : 'true');
  });
  syncPlayerStack();
  return status;
}

async function refreshRuntimeMutationTarget() {
  const refreshed = await refreshSelectedPlayerRuntime();
  const status = syncRuntimeMutationControls();
  if (!refreshed && !status.ok) {
    showResult(els.playerActionResult || els.profActionResult || els.quickResult, { ok: false, error: status.message });
  }
  return status;
}

function uniqueInventoryEntityIds(rows) {
  const seen = new Set();
  return (Array.isArray(rows) ? rows : [])
    .filter(row => row && row.entityId)
    .sort((a, b) => Number(b.depth || 0) - Number(a.depth || 0))
    .map(row => String(row.entityId || '').trim())
    .filter(id => {
      if (!id || id === '0' || seen.has(id)) return false;
      seen.add(id);
      return true;
    });
}

async function destroyInventoryEntitiesFast(ids, target) {
  const cleanIds = uniqueInventoryEntityIds((ids || []).map(id => ({ entityId: id })));
  if (!cleanIds.length) throw new Error('Нет EntityID для удаления.');
  const chunks = [];
  for (let i = 0; i < cleanIds.length; i += 6) chunks.push(cleanIds.slice(i, i + 6));
  const result = { ok: true, requested: cleanIds.length, batch: true, chunks: chunks.length, queued: 0, failed: [] };
  for (let i = 0; i < chunks.length; i += 1) {
    const chunk = chunks[i];
    try {
      const body = Object.assign({}, target, {
        targetSteamId: target.steamId,
        targetName: target.name,
        targetRuntimeKey: target.runtimeKey,
        entityIds: chunk,
        entitiesText: chunk.join(' ')
      });
      const batch = await api('/api/player/destroy-inventory-entities', {
        method: 'POST',
        body: JSON.stringify(body)
      });
      const batchData = batch && (batch.payload || batch.data || batch);
      const payload = batchData && (batchData.payload || batchData.data || batchData);
      result.queued += Number((payload && (payload.batchSize || payload.requested || payload.sent)) || chunk.length || 0);
    } catch (err) {
      result.ok = false;
      result.failed.push(`batch ${i + 1}: ${err && err.message ? err.message : String(err)}`);
    }
    if (i < chunks.length - 1) await sleep(220);
  }
  return result;
}

async function addItemToInventory(itemId, quantity, target) {
  const cleanItemId = String(itemId || '').trim();
  const cleanQuantity = Math.max(1, Math.min(Number(quantity || 1), 20));
  if (!cleanItemId) throw new Error('ID предмета не указан.');
  return api('/api/plugin-command', {
    method: 'POST',
    body: JSON.stringify({
      command: 'add_inventory_item',
      args: Object.assign({}, target, {
        targetSteamId: target.steamId,
        targetName: target.name,
        targetRuntimeKey: target.runtimeKey,
        itemId: cleanItemId,
        quantity: cleanQuantity
      })
    })
  });
}

async function grantAllSkillsToSelectedPlayer() {
  const level = Math.max(0, Math.min(4, Number(els.playerActionSkillLevel && els.playerActionSkillLevel.value || 4)));
  const experience = 0;
  const target = modalTargetBody();
  const skills = mergeSkillCatalog(state.skillCatalog || FULL_SCUM_SKILLS)
    .map(skill => String(skill.skill || skill.key || skill.name || '').trim())
    .filter(Boolean)
    .filter(skill => !isAllSkillsValue(skill))
    .filter((skill, index, list) => list.findIndex(item => item.toLowerCase() === skill.toLowerCase()) === index);

  if (!skills.length) throw new Error('Каталог навыков пуст.');
  if (!window.confirm(`Поставить ${skills.length} навыка(ов) в безопасную очередь уровнем ${level}?`)) {
    return { ok: false, cancelled: true };
  }

  if (els.playerActionResult) {
    showResult(els.playerActionResult, `Ставлю ${skills.length} навыка(ов) в безопасную очередь. Сервер выдаст их по одному.`);
  }
  const response = await api('/api/player/set-skill', {
    method: 'POST',
    body: JSON.stringify(Object.assign({}, target, { skill: 'allskills', skillName: 'allskills', allSkills: true, AllSkills: true, level, experience }))
  });
  refreshSelectedFactsSoon(1500);
  return Object.assign({ ok: true, queued: true, level, total: skills.length }, response || {});
}


function setPanelAccessError(message = '') {
  if (els.panelAccessError) els.panelAccessError.textContent = message;
}

function setPanelAccessBusy(busy) {
  if (els.panelAccessSubmit) els.panelAccessSubmit.disabled = !!busy;
  if (els.panelAccessKey) els.panelAccessKey.disabled = !!busy;
}

async function verifyPanelCredentials(apiKey, apiBase = '') {
  const key = String(apiKey || '').trim();
  if (!key) throw new Error('Введите ключ доступа.');

  const previous = { apiKey: state.apiKey, apiBase: state.apiBase };
  const normalizedBase = normalizeApiBase(apiBase);
  const https = location.protocol === 'https:';
  if (!https && !(location.protocol === 'http:' && location.hostname === '127.0.0.1')) {
    throw new Error('Для удалённого входа откройте панель по HTTPS.');
  }
  if (https && (!/^[0-9a-f]{64}$/.test(key) || (apiBase && normalizedBase !== location.origin))) {
    throw new Error('Проверьте адрес панели и ключ доступа.');
  }
  state.apiConnectionGeneration = (Number(state.apiConnectionGeneration) || 0) + 1;
  renderRecentMapPoints();
  state.apiKey = key;
  state.apiBase = normalizedBase && normalizedBase !== window.location.origin ? normalizedBase : '';
  currentLogContext();
  try {
    // /api/status is protected by the runtime API key and is read-only.
    const status = await api('/api/status');
    if (https && (status?.ok !== true || status.mode !== 'server' || !status.bridge)) {
      throw new Error('Панель не подтвердила состояние сервера.');
    }
    return true;
  } catch (error) {
    state.apiKey = previous.apiKey;
    state.apiBase = previous.apiBase;
    currentLogContext();
    throw error;
  }
}

function startAuthenticatedPanel() {
  if (state.panelBootstrapped) return;
  state.panelBootstrapped = true;
  state.panelUnlocked = true;
  document.documentElement.classList.remove('panel-access-locked');
  document.title = 'ScumNeD';
  if (els.panelAccessKey) els.panelAccessKey.value = '';
  if (els.apiKey) els.apiKey.value = location.protocol === 'https:' ? '' : state.apiKey;
  if (els.serverHost) els.serverHost.value = state.apiBase || window.location.origin;

  // Catalogs are loaded when a page actually needs them.
  window.MidwayPanelViewState?.restore();
  renderWargmItems();
  setServiceTab(state.serviceTab);
  setEconomyTab(state.economyTab);
  setWorldTab(state.worldTab);
  setAuditTab(state.auditTab);
  setTaskTab(state.taskTab);
  setPage(state.page);
}

async function unlockPanelFromGate() {
  const key = els.panelAccessKey ? els.panelAccessKey.value : '';
  setPanelAccessError('');
  setPanelAccessBusy(true);
  try {
    // The access screen always validates against the panel currently open in this tab.
    await verifyPanelCredentials(key, '');
    startAuthenticatedPanel();
  } catch (error) {
    if (location.protocol === 'https:' && els.panelAccessKey) els.panelAccessKey.value = '';
    setPanelAccessError(error?.httpStatus === 429
      ? 'Слишком много попыток входа. Повторите через минуту.'
      : 'Ключ не принят или панель пока недоступна.');
    if (els.panelAccessKey) els.panelAccessKey.focus();
  } finally {
    setPanelAccessBusy(false);
  }
}

installLiveActionConfirmations();
document.querySelectorAll('.nav-item').forEach(btn => btn.addEventListener('click', () => setPage(btn.dataset.page)));
document.querySelectorAll('[data-page-link]').forEach(btn => btn.addEventListener('click', () => {
    if (btn.dataset.taskModule) selectModuleKey(btn.dataset.taskModule);
  setPage(btn.dataset.pageLink);
}));
if (els.mobileNavToggle) {
  els.mobileNavToggle.addEventListener('click', () => {
    const side = document.querySelector('.side');
    setMobileNavigation(!(side && side.classList.contains('nav-open')));
  });
}
document.addEventListener('keydown', event => {
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
    event.preventDefault();
    if (state.commandPaletteOpen) closeCommandPalette();
    else openCommandPalette();
    return;
  }
  if (event.key === 'Escape') {
    if (state.commandPaletteOpen) closeCommandPalette();
    else setMobileNavigation(false);
  }
});
if (els.globalSearchButton) els.globalSearchButton.addEventListener('click', openCommandPalette);
if (els.commandPaletteClose) els.commandPaletteClose.addEventListener('click', closeCommandPalette);
if (els.commandPalette) els.commandPalette.addEventListener('click', event => {
  if (event.target === els.commandPalette) closeCommandPalette();
});
if (els.commandPaletteInput) els.commandPaletteInput.addEventListener('input', () => {
  state.commandPaletteQuery = els.commandPaletteInput.value || '';
  state.commandPaletteIndex = 0;
  renderCommandPalette();
});
if (els.commandPaletteInput) els.commandPaletteInput.addEventListener('keydown', event => {
  if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
    event.preventDefault();
    const count = state.commandPaletteResults.length;
    if (!count) return;
    state.commandPaletteIndex = (state.commandPaletteIndex + (event.key === 'ArrowDown' ? 1 : -1) + count) % count;
    renderCommandPalette();
    return;
  }
  if (event.key === 'Enter') {
    event.preventDefault();
    activateCommandPaletteEntry(state.commandPaletteResults[state.commandPaletteIndex]);
  }
});
if (els.commandPaletteResults) els.commandPaletteResults.addEventListener('click', event => {
  const button = event.target.closest('[data-palette-index]');
  if (!button) return;
  activateCommandPaletteEntry(state.commandPaletteResults[Number(button.dataset.paletteIndex)]);
});
if (els.refreshOperationsStats) els.refreshOperationsStats.addEventListener('click', () => refreshOperationsStats(true).catch(toast));
if (els.refreshOperationsPlayer) els.refreshOperationsPlayer.addEventListener('click', () => refreshOperationsPlayer(true).catch(toast));
document.getElementById('statisticsPager')?.addEventListener('click', event => {
  const button = event.target.closest('[data-stats-page]');
  if (!button || button.disabled) return;
  state.operatorStatsPage = (state.operatorStatsPage || 0) + Number(button.dataset.statsPage);
  renderOperationsStatsList();
  els.operationsStatsList.scrollTop = 0;
});
if (els.operationsStatsList) els.operationsStatsList.addEventListener('click', event => {
  const button = event.target.closest('[data-operations-profile]');
  if (button) selectOperationsPlayer(button.dataset.operationsProfile);
});
if (els.operationsStatsSort) els.operationsStatsSort.addEventListener('change', filterOperationsStats);
if (els.operationsStatsSearch) els.operationsStatsSearch.addEventListener('input', () => {
  clearTimeout(state.operationsStatsSearchTimer);
  state.operationsStatsSearchTimer = setTimeout(filterOperationsStats, 150);
});
document.querySelectorAll('[data-event-tab]').forEach(btn => btn.addEventListener('click', () => {
  state.eventTab = btn.dataset.eventTab;
  document.querySelectorAll('[data-event-tab]').forEach(tab => tab.classList.toggle('active', tab === btn));
  refreshEvents().catch(toast);
}));
document.querySelectorAll('[data-service-tab]').forEach(btn => btn.addEventListener('click', () => setServiceTab(btn.dataset.serviceTab)));
document.querySelectorAll('[data-economy-tab]').forEach(btn => btn.addEventListener('click', () => setEconomyTab(btn.dataset.economyTab)));
document.querySelectorAll('[data-world-tab]').forEach(btn => btn.addEventListener('click', () => setWorldTab(btn.dataset.worldTab)));
document.querySelectorAll('[data-audit-tab]').forEach(btn => btn.addEventListener('click', () => setAuditTab(btn.dataset.auditTab)));
document.querySelectorAll('[data-task-tab]').forEach(btn => btn.addEventListener('click', () => setTaskTab(btn.dataset.taskTab)));
if (els.refreshWorld) els.refreshWorld.addEventListener('click', () => refreshWorld().catch(toast));
if (els.refreshAudit) els.refreshAudit.addEventListener('click', () => refreshAudit().catch(toast));
if (els.refreshTasks) els.refreshTasks.addEventListener('click', () => refreshTasks().catch(toast));
if (els.worldSearch) els.worldSearch.addEventListener('input', () => {
  state.worldSearch = els.worldSearch.value || '';
  renderWorld();
});
if (els.worldList) els.worldList.addEventListener('click', event => {
  const review = event.target?.closest?.('[data-base-review]');
  if (review && els.worldList.contains(review) && state.worldTab === 'bases') {
    if (review.dataset.baseReview === 'locate') {
      const row = worldRowsForTab().find(r => String(r.baseId) === review.dataset.key && reviewRow(r));
      if (row && window.MidwayWorkspace?.showMapRow) window.MidwayWorkspace.showMapRow(row, 'flag');
      else renderWorld();
    } else if (review.dataset.baseReview === 'toggle' && currentBaseReview()) {
      baseReview = null;
      renderWorld();
      els.worldList.querySelector('[data-base-review="toggle"]')?.focus({preventScroll:true});
    } else startBaseReview();
    return;
  }
  const button = event.target && event.target.closest ? event.target.closest('[data-world-coordinate-filter]') : null;
  if (!button || !els.worldList.contains(button) || state.worldTab !== 'containers') return;
  state.worldMissingCoordinatesOnly = !state.worldMissingCoordinatesOnly;
  renderWorld();
  els.worldList.querySelector('[data-world-coordinate-filter]')?.focus({ preventScroll: true });
});
if (els.auditSearch) els.auditSearch.addEventListener('input', () => {
  state.auditSearch = els.auditSearch.value || '';
  renderAudit();
});
if (els.auditLimit) els.auditLimit.addEventListener('change', renderAudit);
if (els.taskSearch) els.taskSearch.addEventListener('input', () => {
  state.taskSearch = els.taskSearch.value || '';
  renderTasks();
});

els.apiKey.value = location.protocol === 'https:' ? '' : state.apiKey;
if (els.serverHost) els.serverHost.value = state.apiBase || window.location.origin;
if (window.SCUMNEDI18n) {
  window.addEventListener('scumned:languagechange', event => {
    state.language = event.detail.language;
    syncPlayerStack();
    if (els.panelLanguage) els.panelLanguage.value = state.language;
    const title = t(`pages.${state.page}`, state.page);
    if (els.pageTitle) els.pageTitle.textContent = title;
    if (els.crumb) els.crumb.textContent = `${t('platform', 'Платформа')} / ${title}`;
    translatePanelResultBlocks();
    window.MidwayWorkspace?.languageChanged();
    window.SCUMNEDI18n.apply();
  });
} else setPanelLanguage(state.language);
if (els.panelLanguage && !window.SCUMNEDI18n) {
  els.panelLanguage.addEventListener('change', () => {
    setPanelLanguage(els.panelLanguage.value);
    setPage(state.page, false);
    refreshStatus().catch(toast);
    if (state.page === 'players') renderPlayers();
    if (state.page === 'world') renderWorld();
    if (state.page === 'audit') renderAudit();
    if (state.page === 'tasks') renderTasks();
  });
}
els.saveApiKey.addEventListener('click', async () => {
  try {
    await verifyPanelCredentials(els.apiKey ? els.apiKey.value : '', els.serverHost ? els.serverHost.value : '');
    if (els.apiKey) els.apiKey.value = location.protocol === 'https:' ? '' : state.apiKey;
    if (els.serverHost) els.serverHost.value = state.apiBase || window.location.origin;
    showResult(els.quickResult, 'Подключено. Обновляю состояние...');
    refreshCatalogs().catch(toast);
    refreshCurrent();
  } catch (_) {
    toast('Ключ не принят или выбранная панель недоступна.');
  }
});
if (els.panelAccessForm) {
  els.panelAccessForm.addEventListener('submit', event => {
    event.preventDefault();
    unlockPanelFromGate();
  });
}
if (els.playerActionTarget) {
  els.playerActionTarget.addEventListener('input', syncRuntimeMutationControls);
  els.playerActionTarget.addEventListener('change', syncRuntimeMutationControls);
}
document.querySelectorAll('[data-refresh-runtime-target]').forEach(button => {
  button.addEventListener('click', async () => {
    button.disabled = true;
    try {
      await refreshRuntimeMutationTarget();
    } finally {
      button.disabled = false;
    }
  });
});
if (els.downloadDiagnosticsPackage) els.downloadDiagnosticsPackage.addEventListener('click', () => downloadDiagnosticsPackage().catch(toast));
if (els.serverList) els.serverList.addEventListener('click', evt => {
  const btn = evt.target.closest('[data-server-action]');
  if (!btn) return;
  setPage(btn.dataset.serverAction);
});
document.querySelectorAll('[data-server-control-action]').forEach(btn => {
  btn.addEventListener('click', () => runServerControlAction(btn.dataset.serverControlAction).catch(toast));
});
if (els.serverConfigList) els.serverConfigList.addEventListener('click', evt => {
  const btn = evt.target.closest('[data-server-config]');
  if (!btn) return;
  loadServerConfig(btn.dataset.serverConfig).catch(toast);
});
if (els.serverConfigRefresh) els.serverConfigRefresh.addEventListener('click', () => refreshServerConfigs().catch(toast));
if (els.serverConfigExpand) els.serverConfigExpand.addEventListener('click', toggleServerConfigExpanded);
if (els.serverConfigReload) els.serverConfigReload.addEventListener('click', () => loadServerConfig(state.selectedServerConfig).catch(toast));
if (els.serverConfigSave) els.serverConfigSave.addEventListener('click', () => saveServerConfig().catch(toast));
if (els.serverConfigContent) els.serverConfigContent.addEventListener('input', () => {
  state.serverConfigDraftDirty = true;
  queueServerConfigResize();
  updateServerConfigSaveState();
});
window.addEventListener('resize', queueServerConfigResize);
document.addEventListener('keydown', evt => {
  if (evt.key === 'Escape' && state.serverConfigExpanded) {
    setServerConfigExpanded(false);
  }
});
els.refreshBtn.addEventListener('click', refreshCurrent);
// The compact profile also exposes catalog inputs outside the tabbed dialog.
els.profItemSearch?.addEventListener('focus', () => ensurePanelCatalogs().catch(toast));
els.refreshEventsSmall?.addEventListener('click', () => refreshEvents().catch(toast));
els.refreshPlayers.addEventListener('click', () => refreshPlayers(true).catch(toast));
els.playerSearch.addEventListener('input', renderPlayers);
if (els.playersSort) els.playersSort.addEventListener('change', renderPlayers);
els.refreshSquads.addEventListener('click', () => refreshSquads().catch(toast));
els.squadSearch.addEventListener('input', renderSquads);
if (els.squadsList) els.squadsList.addEventListener('click', evt => {
  const kick = evt.target.closest('[data-squad-kick]');
  if (kick) {
    evt.preventDefault();
    evt.stopPropagation();
    const memberId = Number(kick.dataset.memberId || 0);
    const squadId = Number(kick.dataset.squadId || 0);
    const steamId = kick.dataset.steam || '';
    const name = kick.dataset.name || '';
    const label = name || steamId || 'участника';
    const liveMember = findPlayerByIdentity(steamId, name);
    const runtimeKey = playerRuntimeKey(liveMember);
    if (!runtimeKey) {
      showResult(els.quickResult, {
        ok: false,
        error: 'Команда не отправлена: у участника нет актуального Runtime key. Обнови список игроков и повтори.'
      });
      return;
    }
    const targetSteamId = cleanPlayerString(pick(liveMember, ['steamId', 'SteamId', 'steam'], '') || steamId);
    const targetName = cleanPlayerString(pick(liveMember, ['name', 'Name', 'playerName'], '') || name);
    const runtimeStatus = runtimeTargetStatus({ steamId: targetSteamId, name: targetName, runtimeKey });
    if (!runtimeStatus.ok) {
      showResult(els.quickResult, { ok: false, error: `Команда не отправлена: ${runtimeStatus.message}` });
      return;
    }
    if (!confirmDanger(`Исключить ${label} из отряда?`)) return;
    showActionResult(els.quickResult, () => api('/api/squads/kick', {
      method: 'POST',
      body: JSON.stringify({
        memberId,
        squadId,
        steamId: targetSteamId,
        name: targetName,
        targetSteamId,
        targetName,
        runtimeKey,
        targetRuntimeKey: runtimeKey,
        squadName: kick.dataset.squadName || ''
      })
    })).then(() => refreshSquads().catch(toast)).catch(toast);
    return;
  }
  const squadOpen = evt.target.closest('[data-squad-open]');
  if (squadOpen) {
    evt.preventDefault();
    const key = squadOpen.dataset.squadOpen || '';
    state.selectedSquadKey = state.selectedSquadKey === key ? '' : key;
    renderSquads();
    return;
  }
  const member = evt.target.closest('[data-squad-member]');
  if (!member) return;
  const steamId = member.dataset.steam || '';
  const name = member.dataset.name || '';
  const player = findPlayerByIdentity(steamId, name, '') || { steamId, name };
  setPage('players', false);
  openPlayerProfile(player);
  refreshSelectedPlayerRuntime().catch(() => {});
});
els.refreshChat.addEventListener('click', () => refreshChat().catch(toast));
els.chatSearch.addEventListener('input', renderChat);
els.chatChannel.addEventListener('change', () => {
  renderChat();
  renderChat();
});
if (els.chatList) els.chatList.addEventListener('click', async evt => {
  const action = evt.target.closest('[data-chat-act]');
  if (!action) return;
  evt.preventDefault();
  evt.stopPropagation();
  const row = action.closest('.chat-message');
  const steamId = action.dataset.steam || (row && row.dataset.steam) || '';
  const name = action.dataset.name || (row && row.dataset.name) || '';
  if (action.dataset.chatAct === 'copy-id') {
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(steamId);
      } else {
        const ta = document.createElement('textarea');
        ta.value = steamId;
        ta.setAttribute('readonly', '');
        ta.style.position = 'fixed';
        ta.style.left = '-9999px';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        ta.remove();
      }
      toast(steamId ? `SteamID скопирован: ${steamId}` : 'SteamID не найден');
    } catch (_) {
      toast(steamId);
    }
    return;
  }
  if (action.dataset.chatAct === 'profile') {
    const player = findPlayerByIdentity(steamId, name, '') || { steamId, name };
    setPage('players', false);
    openPlayerProfile(player);
    refreshSelectedPlayerRuntime().catch(() => {});
  }
});
if (els.clearChat) els.clearChat.addEventListener('click', async () => {
  const channel = els.chatChannel ? els.chatChannel.value : 'global';
  const target = logClearTargetForChatChannel(channel);
  const label = target === 'kills' ? 'логи убийств' : target === 'action-log' ? 'журнал NeDjin' : 'чат';
  if (!window.confirm(`Очистить ${label} в файлах проекта? SCUM.log не изменится.`)) return;
  try {
    showResult(els.chatResult, 'Очищаю журнал проекта...');
    await clearProjectLogs(target);
    resetLocalLogState(target);
    state.chatAuxLoading = {};
    if (els.chatSearch) els.chatSearch.value = '';
    renderChat();
    showResult(els.chatResult, 'Журналы проекта очищены. SCUM.log не изменялся.');
  } catch (err) {
    showResult(els.chatResult, { ok: false, error: err && err.message ? err.message : String(err) });
  }
});
els.refreshKills.addEventListener('click', () => refreshKills().catch(toast));
if (els.clearKills) els.clearKills.addEventListener('click', async () => {
  if (!window.confirm('Очистить логи убийств в файлах проекта? SCUM.log не изменится.')) return;
  try {
    await clearProjectLogs('kills');
    resetLocalLogState('kills');
    renderKills();
    toast('Журналы проекта очищены. SCUM.log не изменялся.');
  } catch (err) {
    toast(err);
  }
});
els.killsSearch.addEventListener('input', renderKills);
if (els.killsList) els.killsList.addEventListener('click', evt => {
  const toggle = evt.target.closest('[data-kill-open]');
  if (!toggle) return;
  evt.preventDefault();
  const key = toggle.dataset.killOpen || '';
  state.selectedKillKey = state.selectedKillKey === key ? '' : key;
  renderKills();
});
els.refreshEconomy.addEventListener('click', () => refreshEconomy().catch(toast));
els.refreshDownloads.addEventListener('click', () => refreshDownloads().catch(toast));
els.homeListRefresh.addEventListener('click', () => refreshHomes().catch(toast));
if (els.refreshMap) els.refreshMap.addEventListener('click', () => refreshMap().catch(toast));
els.layerPlayers.addEventListener('change', renderMap);
els.layerVehicles.addEventListener('change', renderMap);
if (els.layerChests) els.layerChests.addEventListener('change', renderMap);
els.layerFlags.addEventListener('change', renderMap);
if (els.layerTrails) els.layerTrails.addEventListener('change', renderMap);
if (els.mapTrackPlayer) els.mapTrackPlayer.addEventListener('change', () => {
  state.mapTrackPlayer = els.mapTrackPlayer.value || '';
  if (state.mapTrackPlayer && els.layerTrails) els.layerTrails.checked = true;
  window.MidwayWorkspace?.refreshMapHistory(true);
  renderMap();
});
if (els.mapClearTrail) els.mapClearTrail.addEventListener('click', () => {
  state.mapTrackPlayer = '';
  state.mapTrails.clear();
  window.MidwayWorkspace?.refreshMapHistory(true);
  renderMap();
});
if (els.mapZoomIn) els.mapZoomIn.addEventListener('click', () => zoomMapAt(0.2));
if (els.mapZoomOut) els.mapZoomOut.addEventListener('click', () => zoomMapAt(-0.2));
if (els.mapReset) els.mapReset.addEventListener('click', () => { state.mapZoom = 1; state.mapPan = { x: 0, y: 0 }; applyMapZoom(); setMapSelection(null); });
if (els.mapFit) els.mapFit.addEventListener('click', () => {
  const geometry = mapViewportGeometry();
  if (!geometry) return;
  state.mapZoom = Math.min(geometry.width, geometry.height) / geometry.size;
  state.mapPan = { x: 0, y: 0 };
  applyMapZoom();
});
if (els.mapZoomSlider) els.mapZoomSlider.addEventListener('input', () => {
  const value = Number(els.mapZoomSlider.value);
  if (!Number.isFinite(value)) return;
  zoomMapAt(value / 100 - state.mapZoom);
});
function updateMapFullscreenButton() {
  if (!els.mapFullscreen) return;
  const active = document.fullscreenElement === els.mapFrame;
  els.mapFullscreen.textContent = active ? 'Выйти из полного экрана' : 'На весь экран';
  els.mapFullscreen.title = active ? 'Вернуться к обычному виду карты' : 'Открыть карту на весь экран';
  els.mapFullscreen.setAttribute('aria-pressed', active ? 'true' : 'false');
}
if (els.mapFullscreen) els.mapFullscreen.addEventListener('click', async () => {
  try {
    if (document.fullscreenElement === els.mapFrame) await document.exitFullscreen();
    else if (els.mapFrame && els.mapFrame.requestFullscreen) await els.mapFrame.requestFullscreen();
    else throw new Error('Полноэкранный режим не поддерживается этим браузером.');
  } catch (error) {
    toast(error);
  }
  updateMapFullscreenButton();
});
document.addEventListener('fullscreenchange', () => { updateMapFullscreenButton(); applyMapZoom(); });
if (els.mapFrame && typeof ResizeObserver !== 'undefined') {
  const mapResizeObserver = new ResizeObserver(() => applyMapZoom());
  mapResizeObserver.observe(els.mapFrame);
}
if (els.mapFrame) els.mapFrame.addEventListener('pointerdown', evt => {
  if (evt.button !== undefined && evt.button !== 0) return;
  if (evt.isPrimary === false || (state.mapPointer && state.mapPointer.active)) return;
  if (evt.target && evt.target.closest && evt.target.closest('[data-map-marker], [data-vds-point], #mapSelection')) return;
  els.mapFrame.focus({ preventScroll: true });
  state.mapPointer = { active: true, id: evt.pointerId, lastX: evt.clientX, lastY: evt.clientY, startX: evt.clientX, startY: evt.clientY };
  state.mapDragMoved = false;
  els.mapFrame.classList.add('is-panning');
  if (els.mapFrame.setPointerCapture) els.mapFrame.setPointerCapture(evt.pointerId);
  evt.preventDefault();
});
if (els.mapFrame) els.mapFrame.addEventListener('pointermove', evt => {
  const pointer = state.mapPointer || {};
  if (!pointer.active || pointer.id !== evt.pointerId) return;
  const dx = evt.clientX - pointer.lastX;
  const dy = evt.clientY - pointer.lastY;
  pointer.lastX = evt.clientX;
  pointer.lastY = evt.clientY;
  if (Math.hypot(evt.clientX - pointer.startX, evt.clientY - pointer.startY) > 3) state.mapDragMoved = true;
  state.mapPan = { x: (state.mapPan && state.mapPan.x || 0) + dx, y: (state.mapPan && state.mapPan.y || 0) + dy };
  applyMapZoom();
  evt.preventDefault();
});
if (els.mapFrame) {
  const endMapPan = evt => {
    const pointer = state.mapPointer || {};
    if (!pointer.active || (evt.pointerId !== undefined && pointer.id !== evt.pointerId)) return;
    pointer.active = false;
    els.mapFrame.classList.remove('is-panning');
    if (els.mapFrame.releasePointerCapture && evt.pointerId !== undefined) {
      try { els.mapFrame.releasePointerCapture(evt.pointerId); } catch (_) {}
    }
    state.mapPointer = pointer;
  };
  els.mapFrame.addEventListener('pointerup', endMapPan);
  els.mapFrame.addEventListener('pointercancel', endMapPan);
  els.mapFrame.addEventListener('wheel', evt => {
    if (evt.target.closest('#mapSelection')) return;
    if (!evt.deltaY) return;
    evt.preventDefault();
    const unit = evt.deltaMode === 1 ? 16 : (evt.deltaMode === 2 ? els.mapFrame.clientHeight : 1);
    const factor = Math.exp(-Math.max(-180, Math.min(180, evt.deltaY * unit)) * 0.0015);
    zoomMapAt(state.mapZoom * (factor - 1), evt);
  }, { passive: false });
  els.mapFrame.addEventListener('dblclick', evt => {
    if (evt.target.closest('.map-profile-overlay')) return;
    if (evt.target.closest('[data-map-marker], [data-vds-point], #mapSelection')) return;
    evt.preventDefault();
    zoomMapAt(evt.shiftKey ? -0.4 : 0.4, evt);
  });
  els.mapFrame.addEventListener('keydown', evt => {
    if (evt.target.closest('.map-profile-overlay')) return;
    const key = String(evt.key || '');
    if (key === 'Escape') { setMapSelection(null); els.mapFrame.focus({preventScroll:true}); return; }
    if (evt.target.closest('#mapSelection')) return;
    if (['+', '=', '-', '_', '0', 'Home'].includes(key)) {
      if (key === '0' || key === 'Home') { state.mapZoom = 1; state.mapPan = { x: 0, y: 0 }; applyMapZoom(); }
      else zoomMapAt(key === '-' || key === '_' ? -0.2 : 0.2);
      evt.preventDefault();
      return;
    }
    if (!['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(key)) return;
    const step = evt.shiftKey ? 80 : 35;
    const pan = state.mapPan || { x: 0, y: 0 };
    if (key === 'ArrowUp') state.mapPan = { x: pan.x, y: pan.y + step };
    if (key === 'ArrowDown') state.mapPan = { x: pan.x, y: pan.y - step };
    if (key === 'ArrowLeft') state.mapPan = { x: pan.x + step, y: pan.y };
    if (key === 'ArrowRight') state.mapPan = { x: pan.x - step, y: pan.y };
    applyMapZoom();
    evt.preventDefault();
  });
}
if (els.mapFrame) els.mapFrame.addEventListener('mousemove', updateMapCursor);
if (els.mapFrame) els.mapFrame.addEventListener('mouseleave', () => {
  if (els.mapCursorCoords) els.mapCursorCoords.textContent = 'Наведите курсор на карту';
});
if (els.mapFrame) els.mapFrame.addEventListener('click', evt => {
  if (evt.target.closest('.map-profile-overlay')) return;
  if (state.mapDragMoved) {
    state.mapDragMoved = false;
    evt.preventDefault();
    return;
  }
  if (evt.target && evt.target.closest && evt.target.closest('[data-map-marker], [data-vds-point], #mapSelection')) return;
  if (!state.map || !els.mapSelection) return;
  if (state.mapVisitPick) {
    const point = mapWorldFromPointer(evt);
    if (point) window.MidwayWorkspace?.visitPoint(point);
    return;
  }
  setMapSelection(null);
});
if (els.mapMarkers) els.mapMarkers.addEventListener('click', evt => {
  const marker = evt.target.closest('[data-map-marker]');
  if (!marker) return;
  if (state.mapDragMoved) return;
  if (window.MidwayWorkspace?.chooseMarker(marker)) return;
  setMapSelection({
    kind: marker.dataset.kind || '',
    entityId: marker.dataset.entityId || '',
    assetId: marker.dataset.assetId || '',
    title: marker.dataset.title || marker.dataset.name || '',
    steamId: marker.dataset.steam || '',
    name: marker.dataset.name || '',
    runtimeKey: marker.dataset.runtime || '',
    x: Number(marker.dataset.x || 0),
    y: Number(marker.dataset.y || 0),
    z: Number(marker.dataset.z || 0)
  });
});
if (els.mapSelection) els.mapSelection.addEventListener('click', async evt => {
  const action = evt.target.closest('[data-map-selection-action]');
  if (!action || !state.mapSelection) return;
  if (action.dataset.mapSelectionAction === 'close') {
    setMapSelection(null);
    els.mapFrame.focus({preventScroll:true});
  } else if (action.dataset.mapSelectionAction === 'use-coords') {
    applySelectedMapCoords();
    toast('Координаты вставлены в поля телепорта.');
  } else if (action.dataset.mapSelectionAction === 'copy-coords') {
    const s = state.mapSelection;
    const text = `${Number(s.x || 0).toFixed(0)} ${Number(s.y || 0).toFixed(0)} ${Number(s.z || 0).toFixed(0)}`;
    const copied = await window.ScumPlayerTools.copyText(text, action);
    toast(copied ? 'Координаты скопированы.' : 'Не удалось скопировать. Выдели координаты в карточке и нажми Ctrl+C.');
  } else if (action.dataset.mapSelectionAction === 'copy-id') {
    const copied = await window.ScumPlayerTools.copyText(state.mapSelection.steamId, action);
    toast(copied ? 'Steam ID скопирован.' : 'Не удалось скопировать. Выдели Steam ID в карточке и нажми Ctrl+C.');
  } else if (action.dataset.mapSelectionAction === 'copy-entity-id') {
    const copied = await window.ScumPlayerTools.copyText(String(state.mapSelection.entityId), action);
    toast(copied ? 'ID объекта скопирован.' : 'Не удалось скопировать. Выдели ID в карточке и нажми Ctrl+C.');
  } else if (action.dataset.mapSelectionAction === 'player-inventory') {
    const s = state.mapSelection;
    openPlayerActionModal(s.steamId, s.name, s.runtimeKey, 'inventory', s.profileId || '');
  } else if (action.dataset.mapSelectionAction === 'player-statistics') {
    openPlayerStatistics(state.mapSelection).catch(toast);
  } else if (action.dataset.mapSelectionAction === 'open-player') {
    const s = state.mapSelection;
    window.MidwayWorkspace.openMapProfile(findPlayerByIdentity(s.steamId, s.name, s.runtimeKey) || s);
  }
});
els.refreshTrace.addEventListener('click', () => refreshTraceLog().catch(toast));
if (els.refreshQueueStatus) els.refreshQueueStatus.addEventListener('click', () => refreshDiagnostics().catch(toast));
els.refreshServerLog.addEventListener('click', () => refreshServerLogTail().catch(toast));
if (els.refreshRuntimeLog) els.refreshRuntimeLog.addEventListener('click', () => refreshRuntimeLogTail().catch(toast));
if (els.refreshActionLog) els.refreshActionLog.addEventListener('click', () => refreshActionLogTail().catch(toast));
if (els.smokeBridge) els.smokeBridge.addEventListener('click', async () => {
  await showActionResult(els.quickResult, async () => {
    const status = await api('/api/status');
    if (state.statusRefreshInFlight) await state.statusRefreshInFlight.catch(() => {});
    else await refreshStatus({ status: Promise.resolve(status), matrix: api('/api/health-matrix') }).catch(() => {});
    const bridge = status && status.bridge ? status.bridge : {};
    return {
      ok: !!bridge.online,
      message: bridge.online
        ? `Мост в сети${bridge.heartbeatAgeSeconds == null ? '' : `, heartbeat ${bridge.heartbeatAgeSeconds}s`}.`
        : `Мост не в сети${bridge.message ? `: ${bridge.message}` : '.'}`,
      bridge
    };
  });
});
if (els.smokeApple) els.smokeApple.addEventListener('click', async () => {
  await showActionResult(els.quickResult, () => api('/api/player/grant-item', {
    method: 'POST',
    body: JSON.stringify(smokeTargetBody({ itemId: 'Apple_2', quantity: 1 }))
  }));
});
if (els.smokeWeapon) els.smokeWeapon.addEventListener('click', async () => {
  await showActionResult(els.quickResult, () => api('/api/player/grant-item', {
    method: 'POST',
    body: JSON.stringify(smokeTargetBody({ itemId: 'Weapon_MK18', quantity: 1 }))
  }));
});
if (els.smokeVehicle) els.smokeVehicle.addEventListener('click', async () => {
  const vehicleId = (els.rentalVehicle && els.rentalVehicle.value) || 'BPC_WolfsWagen';
  // quickResult is hidden and parsed after this script in the portal.
  let result = document.getElementById('smokeVehicleResult');
  if (!result) {
    result = document.createElement('pre');
    result.id = 'smokeVehicleResult';
    result.className = 'result compact';
    result.setAttribute('role', 'status');
    (els.smokeVehicle.closest('.smoke-actions') || els.smokeVehicle).after(result);
  }
  await showActionResult(result, () => postVehicleGrant(smokeTargetBody({ vehicleId })));
});

els.quickBroadcast?.addEventListener('click', async () => {
  const message = scumChatSafeMessage(els.quickMessage.value);
  if (!message) {
    showResult(els.quickResult, { ok: false, error: 'Укажи сообщение для отправки.' });
    return;
  }
  await showActionResult(els.quickResult, async () => markChatDispatchResult(await api('/api/chat', { method: 'POST', body: JSON.stringify({ message, channel: 'server' }) })));
  await sleep(750);
  await refreshEvents().catch(toast);
});
els.quickCommandRun?.addEventListener('click', async () => {
  const command = String(els.quickCommand.value || '').trim();
  if (!command) {
    showResult(els.quickResult, { ok: false, error: 'Укажи команду SCUM.' });
    return;
  }
  await showActionResult(els.quickResult, () => api('/api/rcon', {
    method: 'POST',
    headers: { 'Idempotency-Key': newIdempotencyKey('panel-rcon') },
    body: JSON.stringify({ command })
  }));
  await sleep(750);
  await refreshEvents().catch(toast);
});
els.welcomeClaim.addEventListener('click', async () => {
  await showActionResult(els.serviceResult, async () => {
    assertWelcomeStateReady();
    const result = await api('/api/welcome-pack/claim', { method: 'POST', body: JSON.stringify(serviceTargetBody()) });
    await refreshWelcomeTimers();
    return result;
  });
});
els.welcomeReset.addEventListener('click', async () => {
  await showActionResult(els.serviceResult, async () => {
    assertWelcomeStateReady();
    const result = await api('/api/welcome-pack/reset-timer', { method: 'POST', body: JSON.stringify(serviceTargetBody()) });
    await refreshWelcomeTimers();
    return result;
  });
});
if (els.welcomeTimers) els.welcomeTimers.addEventListener('click', async evt => {
  const btn = evt.target.closest('[data-welcome-reset]');
  if (!btn) return;
  if (!welcomeStateReady()) {
    await showActionResult(els.serviceResult, () => assertWelcomeStateReady());
    return;
  }
  const label = btn.dataset.welcomeSteam || btn.dataset.welcomeName || btn.dataset.welcomeReset || 'игрок';
  if (!confirmDanger(`Сбросить стартовый набор для ${label}? Игрок сможет получить его заново.`)) return;
  await showActionResult(els.serviceResult, async () => {
    assertWelcomeStateReady();
    const result = await api('/api/welcome-pack/reset-timer', {
      method: 'POST',
      body: JSON.stringify({
        steamId: btn.dataset.welcomeSteam || null,
        name: btn.dataset.welcomeName || null,
        targetSteamId: btn.dataset.welcomeSteam || null,
        targetName: btn.dataset.welcomeName || null
      })
    });
    await refreshWelcomeTimers();
    return result;
  });
});
els.homeSet.addEventListener('click', async () => {
  const body = Object.assign(serviceTargetBody(), { label: els.homeLabel.value.trim() || 'home' });
  await showActionResult(els.serviceResult, async () => {
    const result = await api('/api/home/set', { method: 'POST', body: JSON.stringify(body) });
    await refreshHomes();
    return result;
  });
});
els.homeList.addEventListener('click', async evt => {
  const btn = evt.target.closest('button[data-home-x]');
  if (!btn) return;
  const body = Object.assign(serviceTargetBody(), {
    label: btn.dataset.homeLabel || '',
    x: Number(btn.dataset.homeX || 0),
    y: Number(btn.dataset.homeY || 0),
    z: Number(btn.dataset.homeZ || 0)
  });
  await showActionResult(els.serviceResult, () => api('/api/home/teleport', { method: 'POST', body: JSON.stringify(body) }));
});
els.fastRoute.addEventListener('change', () => {
  const opt = els.fastRoute.selectedOptions[0];
  const random = opt?.dataset.random === 'true';
  [els.fastX,els.fastY,els.fastZ,els.fastFare].forEach(input=>{if(input){input.disabled=random;input.title=random?'Для случайного маршрута место и цену выбирает сервер.':'';}});
  const parts = opt && opt.dataset.point ? opt.dataset.point.split(',') : [];
  if (parts.length >= 3) {
    els.fastX.value = parts[0];
    els.fastY.value = parts[1];
    els.fastZ.value = parts[2];
  }
  if (els.fastFare && opt && opt.dataset.price !== undefined && opt.dataset.price !== '') {
    els.fastFare.value = opt.dataset.price;
  }
  updateFastTravelPricePreview();
});
[
  els.serviceTarget,
  els.fastFare,
  els.fastX,
  els.fastY,
  els.fastZ
].forEach(input => {
  if (input) input.addEventListener('input', updateFastTravelPricePreview);
});
els.fastTravelGo.addEventListener('click', async () => {
  const body = Object.assign(serviceTargetBody(), {
    alias: els.fastRoute.value,
    x: Number(els.fastX.value || 0),
    y: Number(els.fastY.value || 0),
    z: Number(els.fastZ.value || 0)
  });
  const fareText = els.fastFare ? els.fastFare.value.trim() : '';
  if (fareText !== '') {
    body.amount = Number(fareText || 0);
    body.fare = Number(fareText || 0);
  }
  if (els.fastRoute.selectedOptions[0]?.dataset.random === 'true') {
    delete body.x; delete body.y; delete body.z; delete body.amount; delete body.fare;
  }
  await showActionResult(els.serviceResult, () => api('/api/fast-travel/go', { method: 'POST', body: JSON.stringify(body) }));
});
if (els.rentalVehicle) els.rentalVehicle.addEventListener('change', applyRentalVehicleDefaults);
els.rentVehicle.addEventListener('click', async () => {
  const opt = els.rentalVehicle.selectedOptions[0];
  const body = Object.assign(serviceTargetBody(), {
    vehicleId: els.rentalVehicle.value,
    alias: opt ? opt.dataset.alias : '',
    minutes: Number(els.rentalMinutes && els.rentalMinutes.value || 10)
  });
  await showActionResult(els.serviceResult, () => api('/api/vehicle-rental/rent', { method: 'POST', body: JSON.stringify(body) }));
});
if (els.rentalCleanup) els.rentalCleanup.addEventListener('click', async () => {
  await showActionResult(els.serviceResult, () => api('/api/vehicle-rental/cleanup', { method: 'POST', body: JSON.stringify({}) }));
});
els.scanSector.addEventListener('click', async () => {
  await showActionResult(els.serviceResult, () => api('/api/sector-scan', { method: 'POST', body: JSON.stringify(serviceTargetBody()) }));
});
if (els.wargmSync) els.wargmSync.addEventListener('click', evt => globalThis.runWargmAction('sync', els.serviceResult, evt));
if (els.wargmConfirm) els.wargmConfirm.addEventListener('click', evt => globalThis.runWargmAction('confirm-delivered', els.serviceResult, evt));
if (els.discordStatus) els.discordStatus.addEventListener('click', async () => {
  await showActionResult(els.serviceResult, () => api('/api/discord/status'));
});
if (els.discordSaveToken) els.discordSaveToken.addEventListener('click', async () => {
  const token = els.discordBotToken ? els.discordBotToken.value.trim() : '';
  await showActionResult(els.serviceResult, async () => {
    if (!token) throw new Error('Вставь Bot token перед сохранением.');
    const data = await api('/api/discord-log-bridge/secret', {
      method: 'POST',
      body: JSON.stringify({ botToken: token })
    });
    if (els.discordBotToken) els.discordBotToken.value = '';
    return data;
  });
});
if (els.discordTest) els.discordTest.addEventListener('click', async () => {
  await showActionResult(els.serviceResult, () => api('/api/discord/test', {
    method: 'POST',
    body: JSON.stringify({
      route: els.discordRoute ? els.discordRoute.value : 'system',
      message: els.discordMessage ? els.discordMessage.value : ''
    })
  }));
});
if (els.wargmAddItem) els.wargmAddItem.addEventListener('click', addWargmItemFromInputs);
if (els.wargmClearItems) els.wargmClearItems.addEventListener('click', () => {
  state.wargmItems = [];
  renderWargmItems();
});
if (els.wargmMode) els.wargmMode.addEventListener('change', updateWargmModeUi);
[
  els.serviceTarget,
  els.wargmItemId,
  els.wargmQty,
  els.wargmVehicleId,
  els.wargmAmount,
    els.wargmSkill,
    els.wargmSkillLevel,
    els.wargmSkillExperience,
    els.wargmAllSkillLevel,
    els.wargmAllSkillExperience,
    els.wargmStrength,
  els.wargmConstitution,
  els.wargmDexterity,
  els.wargmIntelligence,
  els.wargmCommand
].forEach(input => {
  if (input) input.addEventListener('input', updateWargmModeUi);
});
if (els.wargmItemsList) els.wargmItemsList.addEventListener('click', evt => {
  const btn = evt.target.closest('[data-wargm-remove-item]');
  if (!btn) return;
  state.wargmItems.splice(Number(btn.dataset.wargmRemoveItem), 1);
  renderWargmItems();
});
els.wargmDeliver.addEventListener('click', async () => {
  const validationMessage = validateWargmRequest();
  if (validationMessage) {
    toast(validationMessage);
    if (els.wargmPreview) els.wargmPreview.textContent = validationMessage;
    return;
  }
  const selectedMode = els.wargmMode.value;
  const amount = Number(els.wargmAmount.value || 0);
  const items = state.wargmItems.length
    ? state.wargmItems
    : (els.wargmItemId.value.trim() ? [{ ItemId: els.wargmItemId.value.trim(), Quantity: Number(els.wargmQty.value || 1) }] : []);
  const isAllSkills = selectedMode === 'allskills';
  const skillLevel = isAllSkills
    ? Number(els.wargmAllSkillLevel && els.wargmAllSkillLevel.value || 4)
    : Number(els.wargmSkillLevel && els.wargmSkillLevel.value || 0);
  const skillExperience = isAllSkills
    ? Number(els.wargmAllSkillExperience && els.wargmAllSkillExperience.value || 0)
    : Number(els.wargmSkillExperience && els.wargmSkillExperience.value || 0);
  const body = Object.assign(serviceTargetBody(), {
    mode: selectedMode,
    itemId: els.wargmItemId.value.trim(),
    quantity: Number(els.wargmQty.value || 1),
    Items: items,
    vehicleId: els.wargmVehicleId.value.trim(),
    amount,
    durationDays: selectedMode === 'vip' ? Math.max(1, Number(amount || 30)) : undefined,
    currency: selectedMode === 'gold' ? 'Gold' : 'Normal',
    skill: isAllSkills ? 'allskills' : (els.wargmSkill ? els.wargmSkill.value.trim() : ''),
    skillName: isAllSkills ? 'allskills' : (els.wargmSkill ? els.wargmSkill.value.trim() : ''),
    allSkills: isAllSkills,
    AllSkills: isAllSkills,
    level: skillLevel,
    skillLevel,
    experience: skillExperience,
    skillExperience,
    strength: Number(els.wargmStrength && els.wargmStrength.value || 0),
    constitution: Number(els.wargmConstitution && els.wargmConstitution.value || 0),
    dexterity: Number(els.wargmDexterity && els.wargmDexterity.value || 0),
    intelligence: Number(els.wargmIntelligence && els.wargmIntelligence.value || 0),
    command: els.wargmCommand ? els.wargmCommand.value.trim() : ''
  });
  await showActionResult(els.serviceResult, () => api('/api/wargm/manual-deliver', { method: 'POST', body: JSON.stringify(body) }));
});
els.sendChat.addEventListener('click', async () => {
  const rawTarget = els.chatTarget.value.trim();
  const message = scumChatSafeMessage(els.chatMessage.value);
  if (!message) {
    showResult(els.chatResult, { ok: false, error: 'Укажи сообщение для отправки.' });
    return;
  }
  await showActionResult(els.chatResult, async () => {
    const body = { channel: 'server', message };
    if (rawTarget) {
      const target = await refreshPlayerTargetForMutation(rawTarget);
      Object.assign(body, target, {
        targetSteamId: target.steamId,
        targetName: target.name,
        targetRuntimeKey: target.runtimeKey
      });
    }
    return markChatDispatchResult(await api('/api/chat', { method: 'POST', body: JSON.stringify(body) }));
  });
});
els.economyApply.addEventListener('click', async () => {
  const body = Object.assign(playerTargetBody(els.economyTarget.value.trim()), {
    currency: els.economyCurrency.value,
    amount: Number(els.economyAmount.value || 0)
  });
  await showActionResult(els.economyResult, () => api('/api/player/change-money', { method: 'POST', body: JSON.stringify(body) }));
});
els.fameApply.addEventListener('click', async () => {
  const body = Object.assign(playerTargetBody(els.economyTarget.value.trim()), { amount: Number(els.fameAmount.value || 0) });
  await showActionResult(els.economyResult, () => api('/api/player/change-fame', { method: 'POST', body: JSON.stringify(body) }));
});
if (els.consoleUsePreset) els.consoleUsePreset.addEventListener('click', () => {
  const command = String(els.consolePreset && els.consolePreset.value || '').trim();
  if (!command) {
    toast(t('Вставь команду для выполнения.'));
    return;
  }
  selectConsoleHistoryCommand(command);
  if (els.consolePreset) els.consolePreset.value = '';
});
if (els.consoleHistory) els.consoleHistory.addEventListener('change', () => {
  selectConsoleHistoryCommand(els.consoleHistory.value);
});
if (els.consoleClearHistory) els.consoleClearHistory.addEventListener('click', clearConsoleHistory);
if (els.consoleCopyResult) els.consoleCopyResult.addEventListener('click', () => copyConsoleResult());
if (els.consoleExportResult) els.consoleExportResult.addEventListener('click', exportConsoleResult);
if (els.consoleCommand) els.consoleCommand.addEventListener('keydown', event => {
  if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
    event.preventDefault();
    els.runConsole && els.runConsole.click();
  }
});
renderConsoleHistory();
function renderOperatorConsoleReceipt(receipt) {
  const labels = {read_completed:'Данные получены', read_failed:'Источник недоступен', transport_confirmed:'Отправка подтверждена мостом', uncertain:'Результат не подтверждён', not_completed:'Не выполнено'};
  const parts = [labels[receipt?.outcome] || 'Результат запроса', receipt?.message || ''];
  if (receipt?.replayed) parts.push('Сохранённый результат: повторной отправки не было.');
  if (receipt?.source) parts.push('Источник: ' + ({'saved-database-read-only':'база сохранения (не live-скан)', 'runtime-health':'состояние игрового потока', 'ue4ss-live-players':'живой серверный список', 'queue-snapshot':'снимок очереди', 'ue4ss-chat-broadcast':'серверный игровой мост'}[receipt.source] || receipt.source));
  if (receipt?.output) parts.push(JSON.stringify(receipt.output,null,2));
  els.consoleResult.textContent = parts.filter(Boolean).join('\n\n');
}
els.runConsole.addEventListener('click', async () => {
  if (state.operatorConsoleBusy) return;
  const command = String(els.consoleCommand?.value || '').trim();
  const verb = command.replace(/^#/,'').split(/\s/)[0].toLowerCase();
  const normalized = verb === 'broadcast' ? 'announce' : verb === 'listplayersjson' ? 'listplayers' : verb;
  const entry = state.operatorConsoleCommands?.find(item => item.command.replace(/^#/,'').trim().toLowerCase() === normalized);
  if (!entry || !command || /[\r\n\t]/.test(command)) {
    els.consoleResult.textContent = 'Выберите доступную команду из справочника. Команды игрока здесь не выполняются.';
    return;
  }
  if (entry.mutation && !window.confirm('Отправить всем игрокам объявление?\n\n' + command.replace(/^#?\S+\s*/,''))) return;
  // After a timeout retain the key across reloads in this tab. A repeat fetches
  // the durable receipt instead of dispatching the same announcement twice.
  const storageKey = 'midway-console-keys:' + normalizeApiBase(state.apiBase);
  let saved = {};
  try { saved = JSON.parse(sessionStorage.getItem(storageKey) || '{}'); } catch (_) {}
  const pending = state.operatorConsoleReceiptKeys ||= new Map();
  const key = pending.get(command) || (entry.mutation && saved[command]) || newIdempotencyKey('server-console');
  if (entry.mutation) {
    pending.set(command,key);
    saved[command] = key;
    try { sessionStorage.setItem(storageKey,JSON.stringify(saved)); } catch (_) {}
  }
  state.operatorConsoleBusy = true;
  els.runConsole.disabled = true;
  rememberConsoleCommand(command);
  els.consoleResult.textContent = 'Выполняется один запрос…';
  try {
    const receipt = await api('/api/operator-console', {method:'POST', headers:{'Idempotency-Key':key}, body:JSON.stringify({command}), timeoutMs:15000});
    renderOperatorConsoleReceipt(receipt);
    if (entry.mutation && receipt?.outcome === 'transport_confirmed') {
      pending.delete(command);
      delete saved[command];
      try { sessionStorage.setItem(storageKey,JSON.stringify(saved)); } catch (_) {}
    }
  } catch (error) {
    if (error.commandResult?.outcome) renderOperatorConsoleReceipt(error.commandResult);
    else els.consoleResult.textContent = 'Запрос не завершён: ' + error.message;
    if (entry.mutation) els.consoleResult.textContent += '\n\nПроверьте чат перед новой отправкой. Повтор этой же команды запросит сохранённый результат.';
  } finally {
    state.operatorConsoleBusy = false;
    els.runConsole.disabled = !state.operatorConsoleCommands?.length;
  }
});
async function refreshConsoleTransportStatus() {
  if (!els.consoleTransportStatus) return;
  els.consoleTransportStatus.textContent = 'Проверяю серверную консоль…';
  try {
    const catalog = await api('/api/operator-console');
    if (catalog?.schema !== 'midway-server-console-v1' || !Array.isArray(catalog.commands)) throw new Error('Сервер ещё не поддерживает новую консоль.');
    state.operatorConsoleCommands = catalog.commands;
    els.consoleTransportStatus.textContent = 'Обработчик доступен · не требует игрока · API текущей панели. Игровой мост проверяется при выполнении команды.';
    const list = document.getElementById('operatorConsoleCatalog');
    if (list) list.innerHTML = catalog.commands.map(item => '<article><div><strong>' + escapeHtml(item.title) + '</strong><code>' + escapeHtml(item.command) + '</code></div><p>' + escapeHtml(item.description) + '</p><button type="button" class="btn" data-operator-command="' + escapeAttr(item.command) + '">Вставить команду</button></article>').join('');
  } catch (error) {
    state.operatorConsoleCommands = [];
    els.consoleTransportStatus.textContent = 'Консоль недоступна: ' + error.message;
    const list = document.getElementById('operatorConsoleCatalog');
    if (list) list.textContent = 'Справочник не получен. Выполнение отключено.';
  }
  els.runConsole.disabled = !!state.operatorConsoleBusy || !state.operatorConsoleCommands?.length;
}
document.getElementById('operatorConsoleCatalog')?.addEventListener('click', event => {
  const button = event.target.closest('[data-operator-command]');
  if (!button) return;
  els.consoleCommand.value = button.dataset.operatorCommand;
  els.consoleCommand.focus();
});
if (els.refreshConsoleTransport) {
  els.refreshConsoleTransport.addEventListener('click', refreshConsoleTransportStatus);
}
els.grantItem.addEventListener('click', async () => {
  const target = els.itemTarget.value.trim();
  const itemId = els.itemId.value.trim();
  const quantity = Number(els.itemQty.value || 0);
  if (!target) {
    showResult(els.consoleResult, { ok: false, error: 'Укажи SteamID, runtime или имя игрока.' });
    return;
  }
  if (!itemId) {
    showResult(els.consoleResult, { ok: false, error: 'Укажи ID предмета.' });
    return;
  }
  if (!Number.isFinite(quantity) || quantity < 1) {
    showResult(els.consoleResult, { ok: false, error: 'Количество предметов должно быть не меньше 1.' });
    return;
  }
  const body = Object.assign(playerTargetBody(target), { itemId, quantity });
  await showActionResult(els.consoleResult, () => api('/api/player/grant-item', { method: 'POST', body: JSON.stringify(body) }));
});
els.equipItem.addEventListener('click', async () => {
  const target = els.itemTarget.value.trim();
  const itemId = els.itemId.value.trim();
  const quantity = Number(els.itemQty.value || 0);
  if (!target) {
    showResult(els.consoleResult, { ok: false, error: 'Укажи SteamID, runtime или имя игрока.' });
    return;
  }
  if (!itemId) {
    showResult(els.consoleResult, { ok: false, error: 'Укажи ID предмета.' });
    return;
  }
  if (!Number.isFinite(quantity) || quantity < 1) {
    showResult(els.consoleResult, { ok: false, error: 'Количество предметов должно быть не меньше 1.' });
    return;
  }
  const body = Object.assign(playerTargetBody(target), { itemId, quantity, equip: true });
  await showActionResult(els.consoleResult, () => api('/api/player/equip-item', { method: 'POST', body: JSON.stringify(body) }));
});
els.prewarmItem.addEventListener('click', async () => {
  const itemId = els.itemId.value.trim();
  const quantity = Number(els.itemQty.value || 0);
  if (!itemId) {
    showResult(els.consoleResult, { ok: false, error: 'Укажи ID предмета для проверки.' });
    return;
  }
  if (!Number.isFinite(quantity) || quantity < 1) {
    showResult(els.consoleResult, { ok: false, error: 'Количество предметов должно быть не меньше 1.' });
    return;
  }
  const body = { itemId, quantity };
  await showActionResult(els.consoleResult, () => api('/api/items/prewarm', { method: 'POST', body: JSON.stringify(body) }));
});
els.addItemBatch.addEventListener('click', () => {
  const itemId = els.itemId.value.trim();
  const quantity = Number(els.itemQty.value || 0);
  if (!itemId) {
    showResult(els.consoleResult, { ok: false, error: 'Укажи ID предмета перед добавлением в список.' });
    return;
  }
  if (!Number.isFinite(quantity) || quantity < 1) {
    showResult(els.consoleResult, { ok: false, error: 'Количество предметов должно быть не меньше 1.' });
    return;
  }
  state.itemBatch.push({ itemId, quantity });
  renderItemBatch();
});
els.grantItemBatch.addEventListener('click', async () => {
  const target = els.itemTarget.value.trim();
  if (!target) {
    showResult(els.consoleResult, { ok: false, error: 'Укажи SteamID, runtime или имя игрока.' });
    return;
  }
  if (!state.itemBatch.length) {
    showResult(els.consoleResult, { ok: false, error: 'Сначала добавь хотя бы один предмет в список.' });
    return;
  }
  const body = Object.assign(playerTargetBody(target), { Items: state.itemBatch.map(item => ({ ItemId: item.itemId, Quantity: item.quantity })) });
  await showActionResult(els.consoleResult, async () => {
    const result = await api('/api/player/item-batch', { method: 'POST', body: JSON.stringify(body) });
    state.itemBatch = [];
    renderItemBatch();
    return result;
  });
});
els.itemBatchList.addEventListener('click', evt => {
  const btn = evt.target.closest('[data-batch-remove]');
  if (!btn) return;
  state.itemBatch.splice(Number(btn.dataset.batchRemove), 1);
  renderItemBatch();
});
els.teleportPlayer.addEventListener('click', async () => {
  const target = els.actionTarget.value.trim();
  const coordinates = [els.teleportX.value, els.teleportY.value, els.teleportZ.value];
  if (!target) {
    showResult(els.consoleResult, { ok: false, error: 'Укажи SteamID, runtime или имя игрока.' });
    return;
  }
  if (coordinates.some(value => value === '' || !Number.isFinite(Number(value)))) {
    showResult(els.consoleResult, { ok: false, error: 'Укажи все три координаты телепорта.' });
    return;
  }
  const body = Object.assign(playerTargetBody(target), {
    x: Number(els.teleportX.value),
    y: Number(els.teleportY.value),
    z: Number(els.teleportZ.value)
  });
  await showActionResult(els.consoleResult, () => api('/api/player/teleport', { method: 'POST', body: JSON.stringify(body) }));
});
els.changeMoney.addEventListener('click', async () => {
  const target = els.actionTarget.value.trim();
  const amount = Number(els.moneyAmount.value);
  if (!target) {
    showResult(els.consoleResult, { ok: false, error: 'Укажи SteamID, runtime или имя игрока.' });
    return;
  }
  if (!Number.isFinite(amount) || amount === 0) {
    showResult(els.consoleResult, { ok: false, error: 'Укажи ненулевую сумму для изменения баланса.' });
    return;
  }
  const body = Object.assign(playerTargetBody(target), { currency: els.moneyCurrency.value, amount });
  await showActionResult(els.consoleResult, () => api('/api/player/change-money', { method: 'POST', body: JSON.stringify(body) }));
});
els.spawnVehicle.addEventListener('click', async () => {
  const target = els.actionTarget.value.trim();
  const vehicleId = els.vehicleId.value.trim();
  if (!target) {
    showResult(els.consoleResult, { ok: false, error: 'Укажи SteamID, runtime или имя игрока.' });
    return;
  }
  if (!vehicleId) {
    showResult(els.consoleResult, { ok: false, error: 'Укажи ID транспорта.' });
    return;
  }
  const minutes = Number(els.vehicleMinutes && els.vehicleMinutes.value || 0);
  if (!Number.isFinite(minutes) || minutes < 0) {
    showResult(els.consoleResult, { ok: false, error: 'Время жизни транспорта не может быть отрицательным.' });
    return;
  }
  const body = Object.assign(playerTargetBody(target), { vehicleId, minutes });
  await showActionResult(els.consoleResult, () => postVehicleGrant(body));
});
els.playersList.addEventListener('click', async evt => {
  const btn = evt.target.closest('.player-row-open, button[data-act]');
  if (btn && (btn.dataset.act === 'modal' || btn.classList.contains('player-row-open'))) {
    evt.preventDefault();
    evt.stopPropagation();
    const card = btn.closest('.player[data-steam], .player[data-name]');
    const steamId = btn.dataset.steam || card?.dataset.steam || null;
    const name = btn.dataset.name || card?.dataset.name || null;
    const runtimeKey = btn.dataset.runtime || card?.dataset.runtime || '';
    const profileId = btn.dataset.profile || card?.dataset.profile || '';
    openPlayerActionModal(steamId, name, runtimeKey, btn.dataset.tab || 'items', profileId);
    return;
  }
  if (!btn) {
    const card = evt.target.closest('.player[data-steam], .player[data-name]');
    if (!card) return;
    const player = findPlayerByIdentity(card.dataset.steam || '', card.dataset.name || '', card.dataset.runtime || '') || {
      steamId: card.dataset.steam || '',
      name: card.dataset.name || '',
      runtimeKey: card.dataset.runtime || '',
      profileId: card.dataset.profile || ''
    };
    setSelectedPlayerTarget(player.steamId || '', player.name || '', player.runtimeKey || '', player.profileId || '', player);
    renderPlayers();
    return;
  }
  const steamId = btn.dataset.steam || null;
  const name = btn.dataset.name || null;
  const runtimeKey = btn.dataset.runtime || '';
  const profileId = btn.dataset.profile || '';
  if (btn.dataset.act === 'open-card') {
    const player = findPlayerByIdentity(steamId, name, runtimeKey) || { steamId, name, runtimeKey, profileId };
    openPlayerProfile(player);
    refreshSelectedPlayerRuntime().catch(() => {});
    return;
  }
  if (btn.dataset.act === 'details') {
    openPlayerActionModal(steamId, name, runtimeKey, 'inventory', profileId);
    await showActionResult(els.playerActionResult || els.quickResult, () => api(`/api/player-details?steamId=${encodeURIComponent(steamId || '')}&name=${encodeURIComponent(name || '')}&runtimeKey=${encodeURIComponent(runtimeKey || '')}`));
    return;
  }
});
els.playerActionClose.addEventListener('click', closePlayerActionModal);
const playerActionCardEvents = getPlayerActionCard();
if (playerActionCardEvents) {
  playerActionCardEvents.addEventListener('keydown', handlePlayerCardKeydown);
  playerActionCardEvents.addEventListener('input', event => rememberPlayerCardDraft(event.target));
  playerActionCardEvents.addEventListener('change', event => rememberPlayerCardDraft(event.target));
}
els.playerActionModal.addEventListener('click', evt => {
  if (evt.target === els.playerActionModal) evt.stopPropagation();
});
if (els.profClose) els.profClose.addEventListener('click', closePlayerProfile);
if (els.playerProfile) els.playerProfile.addEventListener('click', evt => {
  const preset = evt.target.closest('[data-profile-preset]');
  if (!preset || !els.profItemSearch) return;
  els.profItemSearch.value = preset.dataset.profilePreset || '';
  els.profItemSearch.focus();
});
if (els.playersList) els.playersList.addEventListener('keydown', evt => {
  if (evt.key !== 'Enter' && evt.key !== ' ') return;
  const card = evt.target.closest('.player[data-steam], .player[data-name]');
  if (!card) return;
  evt.preventDefault();
  const player = findPlayerByIdentity(card.dataset.steam || '', card.dataset.name || '', card.dataset.runtime || '') || {
    steamId: card.dataset.steam || '',
    name: card.dataset.name || '',
    runtimeKey: card.dataset.runtime || '',
    profileId: card.dataset.profile || ''
  };
  setSelectedPlayerTarget(player.steamId || '', player.name || '', player.runtimeKey || '', player.profileId || '', player);
  renderPlayers();
});
if (els.profSpawnBtn) els.profSpawnBtn.addEventListener('click', async () => {
  if (!state.selectedPlayerTarget) {
    toast('Сначала выбери игрока.');
    return;
  }
  await showActionResult(els.profActionResult, () => {
    const body = Object.assign(selectedPlayerBody(), requiredItemGrant(els.profItemSearch, els.profItemAmount));
    return api('/api/player/grant-item', { method: 'POST', body: JSON.stringify(body) });
  });
  refreshSelectedInventorySoon();
});
if (els.profTeleportBtn) els.profTeleportBtn.addEventListener('click', async () => {
  if (!state.selectedPlayerTarget) {
    toast('Сначала выбери игрока.');
    return;
  }
  await showActionResult(els.profActionResult, () => {
    const body = Object.assign(selectedPlayerBody(), requiredCoordinates(els.profX, els.profY, els.profZ));
    return api('/api/player/teleport', { method: 'POST', body: JSON.stringify(body) });
  });
});
if (els.profOpenPositionBtn) els.profOpenPositionBtn.addEventListener('click', () => openSelectedPlayerModal('position'));
if (els.profStatsBtn) els.profStatsBtn.addEventListener('click', () => openSelectedPlayerModal('stats'));
document.querySelectorAll('[data-profile-view]').forEach(button => button.addEventListener('click', () => openSelectedPlayerModal(button.dataset.profileView)));
if (els.profInventoryBtn) els.profInventoryBtn.addEventListener('click', () => openSelectedPlayerModal('inventory'));
if (els.profBalanceBtn) els.profBalanceBtn.addEventListener('click', () => openSelectedPlayerModal('economy'));
if (els.profCharacterBtn) els.profCharacterBtn.addEventListener('click', () => openSelectedPlayerModal('character'));
if (els.profVehicleBtn) els.profVehicleBtn.addEventListener('click', () => openSelectedPlayerModal('vehicle'));
if (els.profKickBtn) els.profKickBtn.addEventListener('click', async () => {
  if (!state.selectedPlayerTarget) {
    toast('Сначала выбери игрока.');
    return;
  }
  if (!confirmDanger('Кикнуть выбранного игрока с сервера?')) return;
  const body = Object.assign(selectedPlayerBody(), { reason: (els.profReason && els.profReason.value || '').trim() || 'действие администратора через панель' });
  await showActionResult(els.profActionResult, () => sendPlayerModeration('kick', body));
});
if (els.profBanBtn) els.profBanBtn.addEventListener('click', async () => {
  if (!state.selectedPlayerTarget) {
    toast('Сначала выбери игрока.');
    return;
  }
  if (!confirmDanger('Забанить выбранного игрока?')) return;
  const body = Object.assign(selectedPlayerBody(), { reason: (els.profReason && els.profReason.value || '').trim() || 'действие администратора через панель' });
  await showActionResult(els.profActionResult, () => sendPlayerModeration('ban', body));
});
document.querySelectorAll('[data-player-tab]').forEach(btn => {
  btn.addEventListener('click', () => setPlayerActionTab(btn.dataset.playerTab));
});
if (els.playerStatsRefresh) els.playerStatsRefresh.addEventListener('click', () => {
  if (!state.selectedPlayerTarget) return;
  loadPlayerStats(state.selectedPlayerTarget.steamId, state.selectedPlayerTarget.name, state.selectedPlayerTarget.runtimeKey, true).catch(toast);
});
if (els.playerCharacterFactsRefresh) els.playerCharacterFactsRefresh.addEventListener('click', () => {
  if (!state.selectedPlayerTarget) return;
  loadPlayerFacts(state.selectedPlayerTarget.steamId, state.selectedPlayerTarget.name, state.selectedPlayerTarget.runtimeKey, true).catch(toast);
});
if (els.playerEconomyRefresh) els.playerEconomyRefresh.addEventListener('click', () => {
  if (!state.selectedPlayerTarget) return;
  loadPlayerFacts(state.selectedPlayerTarget.steamId, state.selectedPlayerTarget.name, state.selectedPlayerTarget.runtimeKey, true).catch(toast);
});
if (els.playerInventoryRefresh) els.playerInventoryRefresh.addEventListener('click', () => {
  if (!state.selectedPlayerTarget) return;
  loadPlayerInventory(state.selectedPlayerTarget.steamId, state.selectedPlayerTarget.name, state.selectedPlayerTarget.runtimeKey, true).catch(toast);
});
if (els.playerInventoryAddItem) els.playerInventoryAddItem.addEventListener('click', async () => {
  if (!state.selectedPlayerTarget) return;
  const target = modalTargetBody();
  const itemId = (els.playerInventoryAddItemId && els.playerInventoryAddItemId.value || '').trim();
  const quantity = Number(els.playerInventoryAddItemQty && els.playerInventoryAddItemQty.value || 1);
  await showActionResult(els.playerActionResult, async () => {
    const result = await addItemToInventory(itemId, quantity, target);
    refreshSelectedInventorySoon(1800);
    return result;
  });
});
if (els.playerInventoryBody) els.playerInventoryBody.addEventListener('click', async evt => {
  const btn = evt.target.closest('[data-inventory-delete]');
  if (!btn || !state.selectedPlayerTarget) return;
  const entityId = btn.dataset.inventoryDelete || '';
  const itemId = btn.dataset.inventoryItemId || '';
  const label = itemId || entityId || 'предмет';
  if (!entityId) {
    toast('У предмета нет EntityID, удалить его точечно нельзя.');
    return;
  }
  if (!confirmDanger(`Удалить предмет ${label} у выбранного игрока?`)) return;
  const target = modalTargetBody();
  await showActionResult(els.playerActionResult, async () => {
    const queued = await destroyInventoryEntitiesFast([entityId], target);
    refreshSelectedInventorySoon(1600);
    return {
      ok: queued && queued.ok !== false,
      message: `Удаление отправлено: ${label}. Инвентарь обновится автоматически после ответа игры.`,
      queued
    };
  });
});
els.playerActionSendMessage.addEventListener('click', async () => {
  const selectedTarget = modalTargetBody();
  await showActionResult(els.playerActionResult, async () => {
    const target = await refreshPlayerTargetForMutation(selectedTarget.steamId || selectedTarget.name || selectedTarget.runtimeKey);
    return markChatDispatchResult(await api('/api/chat', { method: 'POST', body: JSON.stringify({ targetSteamId: target.steamId, targetName: target.name, targetRuntimeKey: target.runtimeKey, runtimeKey: target.runtimeKey, message: scumChatSafeMessage(els.playerActionMessage.value), channel: 'server' }) }));
  });
  refreshChat().catch(() => {});
});
els.playerActionStackCount?.addEventListener('input', syncPlayerStack);
els.playerActionItemQty.addEventListener('input', syncPlayerStack);
els.playerActionGrantItem.addEventListener('click', async () => {
  await showActionResult(els.playerActionResult, async () => {
    const target = modalTargetBody();
    const item = requiredItemGrant(els.playerActionItemId, els.playerActionItemQty, 100);
    const count = playerStackSize();
    if (Number.isNaN(count)) throw new Error(starterStackText(3));
    const result = count > 0
      ? await grantPlayerStack(target, item, count)
      : await postPlayerGrant('/api/player/grant-item', { ...target, ...item });
    refreshSelectedInventorySoon(1600, target);
    return result;
  });
});
els.playerActionEquipItem.addEventListener('click', async () => {
  await showActionResult(els.playerActionResult, async () => {
    if (playerStackSize() !== 0) throw new Error(playerStackText(4));
    const body = Object.assign(modalTargetBody(), requiredItemGrant(els.playerActionItemId, els.playerActionItemQty, 10), { equip: true });
    const result = await postPlayerGrant('/api/player/equip-item', body);
    refreshSelectedInventorySoon(1600, body);
    return result;
  });
});
els.playerActionPrewarmItem.addEventListener('click', async () => {
  await showActionResult(els.playerActionResult, () => {
    const body = requiredItemGrant(els.playerActionItemId, els.playerActionItemQty, 100);
    return api('/api/items/prewarm', { method: 'POST', body: JSON.stringify(body) });
  });
});
function welcomeActionResultEl(evt) {
  const id = evt && evt.currentTarget ? String(evt.currentTarget.id || '') : '';
  return id.includes('Profile') ? (els.profActionResult || els.playerActionResult) : els.playerActionResult;
}

async function claimSelectedWelcomePack(evt) {
  let capturedTarget = null;
  await showActionResult(welcomeActionResultEl(evt), async () => {
    assertWelcomeStateReady();
    const target = modalTargetBody();
    const result = await api('/api/welcome-pack/claim', { method: 'POST', body: JSON.stringify(target) });
    capturedTarget = { ...target };
    // A queued transport receipt is not a proof that the game created every
    // starter-pack item.  Keep the button state driven only by the persisted
    // server timer / a future verified receipt, never by an optimistic click.
    const identity = welcomeTargetIdentity(target);
    state.welcomeOptimisticTimers = (state.welcomeOptimisticTimers || [])
      .filter(row => !welcomeRowMatchesTarget(row, identity));
    await refreshWelcomeTimers().catch(() => updatePlayerWelcomeControls());
    return result;
  });
  if (capturedTarget) refreshSelectedInventorySoon(2200, capturedTarget);
}

async function resetSelectedWelcomePack(evt) {
  if (!welcomeStateReady()) {
    await showActionResult(welcomeActionResultEl(evt), () => assertWelcomeStateReady());
    return;
  }
  const target = modalTargetBody();
  const label = target.steamId || target.name || 'игрок';
  if (!confirmDanger(`Снять отметку стартпака для ${label}? После этого игрок сможет получить стартовый набор заново.`)) return;
  await showActionResult(welcomeActionResultEl(evt), async () => {
    assertWelcomeStateReady();
    const result = await api('/api/welcome-pack/reset-timer', { method: 'POST', body: JSON.stringify(target) });
    const identity = welcomeTargetIdentity(target);
    state.welcomeOptimisticTimers = (state.welcomeOptimisticTimers || []).filter(row => !welcomeRowMatchesTarget(row, identity));
    // Keep the last persisted snapshot until its replacement is read. A
    // successful reset receipt followed by a read failure is still stale UI.
    await refreshWelcomeTimers();
    return result;
  });
}

[els.playerBattlepassRefresh, els.playerBattlepassRefreshProfile].filter(Boolean).forEach(button => {
  button.addEventListener('click', () => refreshPlayerBattlepassConfig(true));
});
if (els.playerWelcomeRefresh) els.playerWelcomeRefresh.addEventListener('click', () => {
  if (state.welcomeTimersLoading) return;
  return refreshWelcomeTimers().catch(() => updatePlayerWelcomeControls());
});
if (els.playerActionWelcome) els.playerActionWelcome.addEventListener('click', claimSelectedWelcomePack);
if (els.playerActionWelcomeProfile) els.playerActionWelcomeProfile.addEventListener('click', claimSelectedWelcomePack);
if (els.playerActionWelcomeCharacter) els.playerActionWelcomeCharacter.addEventListener('click', claimSelectedWelcomePack);
if (els.playerActionWelcomeReset) els.playerActionWelcomeReset.addEventListener('click', resetSelectedWelcomePack);
if (els.playerActionWelcomeResetProfile) els.playerActionWelcomeResetProfile.addEventListener('click', resetSelectedWelcomePack);
if (els.playerActionWelcomeResetCharacter) els.playerActionWelcomeResetCharacter.addEventListener('click', resetSelectedWelcomePack);
els.playerActionClearInventory.addEventListener('click', async () => {
  if (!confirmDanger('Очистить инвентарь выбранного игрока?')) return;
  await showActionResult(els.playerActionResult, async () => {
    const target = modalTargetBody();
    const inventory = await loadPlayerInventory(target.steamId, target.name, target.runtimeKey, true);
    const rows = Array.isArray(inventory && inventory.rows) ? inventory.rows : [];
    const items = rows
      .filter(row => row && row.entityId)
      .sort((a, b) => Number(b.depth || 0) - Number(a.depth || 0));
    if (!items.length) {
      return { ok: false, error: 'В панели нет списка предметов для удаления. Обнови инвентарь или попроси игрока открыть его.' };
    }
    const sentIds = uniqueInventoryEntityIds(items);
    const failed = [];
    let sent = 0;
    let destroyResult = null;
    try {
      destroyResult = await destroyInventoryEntitiesFast(sentIds, target);
      sent = sentIds.length;
    } catch (err) {
      failed.push(err && err.message ? err.message : String(err));
    }
    refreshSelectedInventorySoon(Math.min(3500, 1200 + Number((destroyResult && destroyResult.chunks) || 1) * 350));
    return {
      ok: failed.length === 0 && (!destroyResult || destroyResult.ok !== false),
      message: `Команды очистки отправлены: ${sent}/${items.length}. Инвентарь перечитается автоматически после обновления данных.`,
      failed
    };
  });
});
els.playerActionTeleport.addEventListener('click', async () => {
  await showActionResult(els.playerActionResult, () => {
    const body = Object.assign(modalTargetBody(), requiredCoordinates(els.playerActionX, els.playerActionY, els.playerActionZ));
    return api('/api/player/teleport', { method: 'POST', body: JSON.stringify(body) });
  });
});
els.playerActionSetHome.addEventListener('click', async () => {
  const body = Object.assign(modalTargetBody(), { label: els.playerActionHomeLabel.value.trim() || 'home' });
  await showActionResult(els.playerActionResult, () => api('/api/home/set', { method: 'POST', body: JSON.stringify(body) }));
  refreshHomes().catch(() => {});
});
els.playerActionMoney.addEventListener('click', async () => {
  const body = Object.assign(modalTargetBody(), { currency: els.playerActionCurrency.value, amount: Number(els.playerActionAmount.value || 0) });
  if (!Number.isFinite(body.amount) || body.amount === 0) {
    toast('Укажи ненулевую сумму изменения баланса.');
    return;
  }
  await showActionResult(els.playerActionResult, () => api('/api/player/change-money', { method: 'POST', body: JSON.stringify(body) }));
  refreshSelectedFactsSoon();
});
els.playerActionFame.addEventListener('click', async () => {
  const body = Object.assign(modalTargetBody(), { amount: Number(els.playerActionAmount.value || 0) });
  await showActionResult(els.playerActionResult, () => api('/api/player/change-fame', { method: 'POST', body: JSON.stringify(body) }));
  refreshSelectedFactsSoon();
});
els.playerActionAttributes.addEventListener('click', async () => {
  const body = Object.assign(modalTargetBody(), {
    strength: Number(els.playerActionStrength.value || 0),
    constitution: Number(els.playerActionConstitution.value || 0),
    dexterity: Number(els.playerActionDexterity.value || 0),
    intelligence: Number(els.playerActionIntelligence.value || 0)
  });
  await showActionResult(els.playerActionResult, () => api('/api/player/set-attributes', { method: 'POST', body: JSON.stringify(body) }));
  refreshSelectedFactsSoon();
});
if (els.playerActionCharacterPackApply) els.playerActionCharacterPackApply.addEventListener('click', async () => {
  const body = Object.assign(modalTargetBody(), { pack: (els.playerActionCharacterPack && els.playerActionCharacterPack.value.trim()) || 'fullstats' });
  await showActionResult(els.playerActionResult, () => api('/api/player/apply-character-pack', { method: 'POST', body: JSON.stringify(body) }));
  refreshSelectedFactsSoon(1800);
});
if (els.playerActionFullStats) els.playerActionFullStats.addEventListener('click', async () => {
  if (els.playerActionCharacterPack) els.playerActionCharacterPack.value = 'fullstats';
  const body = Object.assign(modalTargetBody(), { pack: 'fullstats' });
  await showActionResult(els.playerActionResult, () => api('/api/player/apply-character-pack', { method: 'POST', body: JSON.stringify(body) }));
  refreshSelectedFactsSoon(1800);
});
els.playerActionSkillApply.addEventListener('click', async () => {
  if (isAllSkillsValue(els.playerActionSkill.value)) {
    await showActionResult(els.playerActionResult, grantAllSkillsToSelectedPlayer);
    return;
  }
  const body = Object.assign(modalTargetBody(), { skill: els.playerActionSkill.value.trim(), level: Number(els.playerActionSkillLevel.value || 0) });
  await showActionResult(els.playerActionResult, () => api('/api/player/set-skill', { method: 'POST', body: JSON.stringify(body) }));
});
if (els.playerActionAllSkills) els.playerActionAllSkills.addEventListener('click', async () => {
  await showActionResult(els.playerActionResult, grantAllSkillsToSelectedPlayer);
});
els.playerActionSpawnVehicle.addEventListener('click', async () => {
  const vehicleId = els.playerActionVehicleId.value.trim();
  if (!vehicleId) {
    toast('Выбери транспорт из каталога или введи ID транспорта.');
    return;
  }
  const body = Object.assign(modalTargetBody(), {
    vehicleId,
    // Administrative grant: rental duration applies only to the Rent action.
    minutes: 0
  });
  await showActionResult(els.playerActionResult, async () => {
    const field = els.playerActionVehicleEntityId;
    // A previous vehicle is never the deletion target for a new grant.
    if (field) {
      field.value = '';
      delete state.playerCardDrafts?.get(playerCardKey())?.[field.id];
    }
    const result = await postVehicleGrant(body);
    const entityId = result && (result.entityId || (result.data && result.data.entityId));
    if (field && result.ok === true && /^[1-9]\d*$/.test(entityId) &&
        playerCardKey(body) === playerCardKey() && body.runtimeKey === state.selectedPlayerTarget?.runtimeKey) {
      field.value = entityId;
    }
    return result;
  });
});
els.playerActionRentVehicle.addEventListener('click', async () => {
  const vehicleId = els.playerActionVehicleId.value.trim();
  if (!vehicleId) {
    toast('Выбери транспорт для аренды.');
    return;
  }
  const body = Object.assign(modalTargetBody(), {
    vehicleId,
    minutes: Number(els.playerActionRentalMinutes && els.playerActionRentalMinutes.value || 10)
  });
  await showActionResult(els.playerActionResult, async () => {
    const result = await api('/api/vehicle-rental/rent', { method: 'POST', body: JSON.stringify(body) });
    if (result && result.entityId && els.playerActionVehicleEntityId) els.playerActionVehicleEntityId.value = result.entityId;
    refreshSelectedFactsSoon(1800);
    return result;
  });
});
if (els.playerActionDestroyVehicle) els.playerActionDestroyVehicle.addEventListener('click', async () => {
  const body = Object.assign(modalTargetBody(), {
    entityId: (els.playerActionVehicleEntityId && els.playerActionVehicleEntityId.value || '').trim(),
    reason: 'panel-player-card'
  });
  await showActionResult(els.playerActionResult, () => api('/api/vehicle/destroy', { method: 'POST', body: JSON.stringify(body) }));
});
els.playerActionKick.addEventListener('click', async () => {
  if (!confirmDanger('Кикнуть выбранного игрока с сервера?')) return;
  const body = Object.assign(modalTargetBody(), { reason: els.playerActionReason.value.trim() || 'действие администратора через панель' });
  await showActionResult(els.playerActionResult, () => sendPlayerModeration('kick', body));
});
els.playerActionBan.addEventListener('click', async () => {
  if (!confirmDanger('Забанить выбранного игрока?')) return;
  const body = Object.assign(modalTargetBody(), { reason: els.playerActionReason.value.trim() || 'действие администратора через панель' });
  await showActionResult(els.playerActionResult, () => sendPlayerModeration('ban', body));
});
document.getElementById('moduleSearch')?.addEventListener('input', updateModuleListFilter);
document.getElementById('moduleStateFilter')?.addEventListener('change', updateModuleListFilter);
document.getElementById('moduleFavoritesOnly')?.addEventListener('change', updateModuleListFilter);
document.getElementById('moduleFavoriteToggle')?.addEventListener('click', toggleModuleFavorite);
document.addEventListener('change', evt => {
  const control = evt.target;
  if (!control || control.type !== 'checkbox' || !control.closest) return;
  const value = control.closest('.module-toggle-control')?.querySelector('.module-toggle-value');
  if (value) value.textContent = control.checked ? 'Вкл.' : 'Выкл.';
});
els.moduleList.addEventListener('click', evt => {
  const card = evt.target.closest('[data-module]');
  if (!card) return;
  if (card.dataset.module !== state.selectedModule) {
    state.wargmRuleEditIndex = null;
    state.wargmRuleSearch = '';
    closeSchedulerJobEditor();
    state.schedulerJobSearch = '';
    resetSimpleModuleItemEditor();
    state.simpleSettingEditPath = null;
    state.simpleModuleSearch = '';
    if (isExternalShopModule(card.dataset.module)) state.wargmConfigTab = 'settings';
    if (String(card.dataset.module || '').toLowerCase() === 'scheduled-events') state.schedulerConfigTab = 'settings';
    if (simpleModuleProfile(card.dataset.module)) state.simpleModuleTabs[String(card.dataset.module || '').toLowerCase()] = 'settings';
  }
  selectModuleKey(card.dataset.module);
  renderModules();
});
els.moduleList.addEventListener('keydown', evt => {
  if (evt.key !== 'Enter' && evt.key !== ' ') return;
  const card = evt.target.closest && evt.target.closest('[data-module]');
  if (!card || evt.target !== card) return;
  const key = card.dataset.module;
  evt.preventDefault();
  card.click();
  // renderModules replaces the cards. Restore focus to the same logical item.
  const current = Array.from(els.moduleList.querySelectorAll('[data-module]')).find(item => item.dataset.module === key);
  if (current) current.focus();
});
els.moduleFields.addEventListener('click', async evt => {
  if (handleBattlepassItemsClick(evt)) return;
  const consumeModulePortalClick = () => {
    evt.preventDefault();
    evt.stopPropagation();
  };
  const wargmTab = evt.target.closest('[data-wargm-config-tab]');
  const schedulerTab = evt.target.closest('[data-scheduler-config-tab]');
  const simpleTab = evt.target.closest('[data-simple-config-tab]');
  const openRule = evt.target.closest('[data-wargm-rule-open]');
  const closeRule = evt.target.closest('[data-wargm-rule-close]');
  const saveRule = evt.target.closest('[data-wargm-rule-save]');
  const overlay = evt.target && evt.target.dataset && evt.target.dataset.wargmRuleOverlay === 'true';
  const openSimpleItem = evt.target.closest('[data-simple-item-open]');
  const closeSimpleItem = evt.target.closest('[data-simple-item-close]');
  const saveSimpleItem = evt.target.closest('[data-simple-item-save]');
  const simpleOverlay = evt.target && evt.target.dataset && evt.target.dataset.simpleItemOverlay === 'true';
  const openSimpleSetting = evt.target.closest('[data-simple-setting-open]');
  const closeSimpleSetting = evt.target.closest('[data-simple-setting-close]');
  const saveSimpleSetting = evt.target.closest('[data-simple-setting-save]');
  const simpleSettingOverlay = evt.target && evt.target.dataset && evt.target.dataset.simpleSettingOverlay === 'true';
  const openSchedulerJob = evt.target.closest('[data-scheduler-job-open]');
  const closeSchedulerJob = evt.target.closest('[data-scheduler-job-close]');
  const saveSchedulerJob = evt.target.closest('[data-scheduler-job-save]');
  const runSchedulerJob = evt.target.closest('[data-scheduler-job-run]');
  const schedulerOverlay = evt.target && evt.target.dataset && evt.target.dataset.schedulerJobOverlay === 'true';
  const add = evt.target.closest('[data-array-add]');
  const remove = evt.target.closest('[data-array-remove]');
  const addRuleItem = evt.target.closest('[data-wargm-rule-item-add]');
  const copySingleRuleItem = evt.target.closest('[data-wargm-rule-item-copy-single]');
  const removeRuleItem = evt.target.closest('[data-wargm-rule-item-remove]');
  const saveScheduler = evt.target.closest('[data-scheduler-save]');
  if (wargmTab) {
    state.wargmConfigTab = wargmTab.dataset.wargmConfigTab === 'products' ? 'products' : 'settings';
    renderModuleFields(state.moduleDraft);
    return;
  }
  if (schedulerTab) {
    const next = schedulerTab.dataset.schedulerConfigTab || 'settings';
    state.schedulerConfigTab = ['settings', 'jobs', 'resources'].includes(next) ? next : 'settings';
    if (state.schedulerConfigTab !== 'jobs') closeSchedulerJobEditor();
    renderModuleFields(state.moduleDraft);
    return;
  }
  if (simpleTab) {
    const key = String(state.selectedModule || '').toLowerCase();
    const requested = simpleTab.dataset.simpleConfigTab || 'settings';
    const allowed = simpleModuleAllowedTabs(simpleModuleProfile());
    state.simpleModuleTabs[key] = allowed.includes(requested) ? requested : 'settings';
    resetSimpleModuleItemEditor();
    state.simpleSettingEditPath = null;
    state.simpleModuleSearch = '';
    const selected = state.modules.find(m => m.key === state.selectedModule);
    if (selected) renderModuleActions(selected);
    renderModuleFields(state.moduleDraft);
    return;
  }
  if (closeSimpleSetting) {
    consumeModulePortalClick();
    state.simpleSettingEditPath = null;
    renderModuleFields(state.moduleDraft);
    return;
  }
  if (saveSimpleSetting) {
    consumeModulePortalClick();
    try {
      const modal = saveSimpleSetting.closest('[data-simple-setting-portal="true"], [data-simple-setting-overlay="true"]');
      const legacy = moduleUsesLegacyConfig(state.selectedModule);
      const input = modal && modal.querySelector('[data-simple-setting-path]');
      if (legacy && input) syncSimpleSettingInput(input, true);
      await showActionResult(els.quickResult, async () => {
        if (!legacy && input) syncSimpleSettingInput(input, true);
        await saveSelectedModule();
        state.simpleSettingEditPath = null;
        renderModuleFields(state.moduleDraft);
      });
    } catch (err) {
      toast(err);
    }
    return;
  }
  if (openSimpleSetting) {
    state.simpleSettingEditPath = openSimpleSetting.dataset.simpleSettingOpen || '';
    resetSimpleModuleItemEditor();
    renderModuleFields(state.moduleDraft);
    return;
  }
  if (closeSimpleItem) {
    consumeModulePortalClick();
    resetSimpleModuleItemEditor();
    renderModuleFields(state.moduleDraft);
    return;
  }
  if (saveSimpleItem) {
    consumeModulePortalClick();
    try {
      await showActionResult(els.quickResult, () => saveSimpleModuleItemEditor({ persist: true }));
    } catch (err) {
      toast(err);
    }
    return;
  }
  if (openSimpleItem && !evt.target.closest('[data-array-remove]')) {
    const arrayKey = openSimpleItem.dataset.simpleItemArrayKey || (openSimpleItem.closest('[data-simple-array-key]') && openSimpleItem.closest('[data-simple-array-key]').dataset.simpleArrayKey) || simpleModuleTabArrayKey(state.moduleDraft || {}, simpleModuleProfile());
    beginSimpleModuleEdit(arrayKey, Number(openSimpleItem.dataset.simpleItemOpen));
    return;
  }
  if (saveScheduler) {
    showActionResult(els.quickResult, saveSelectedModule).catch(toast);
    return;
  }
  if (closeSchedulerJob) {
    consumeModulePortalClick();
    closeSchedulerJobEditor();
    renderModuleFields(state.moduleDraft);
    return;
  }
  if (saveSchedulerJob) {
    consumeModulePortalClick();
    try {
      await showActionResult(els.quickResult, async () => {
        await saveSelectedModule();
        finishSchedulerJobEditor();
        renderModuleFields(state.moduleDraft);
      });
    } catch (err) {
      toast(err);
    }
    return;
  }
  if (runSchedulerJob) {
    consumeModulePortalClick();
    const index = Number(runSchedulerJob.dataset.schedulerJobRun);
    const jobsKey = schedulerArrayKey(state.moduleDraft || {}, 'Jobs', 'Jobs');
    if (evt.detail > 1) return;
    const job = state.moduleDraft && Array.isArray(state.moduleDraft[jobsKey]) ? state.moduleDraft[jobsKey][index] : null;
    if (!job) return;
    const enabled = schedulerValue(job, 'Enabled', true) !== false;
    if (!enabled && !confirmDanger('Задание выключено. Всё равно запустить его один раз для проверки?')) return;
    try {
      await runSchedulerJobOnce(index);
    } catch (err) {
      toast(err);
    }
    return;
  }
  if (openSchedulerJob && !evt.target.closest('[data-array-remove]')) {
    openSchedulerJobEditor(openSchedulerJob.dataset.schedulerJobOpen, false);
    renderModuleFields(state.moduleDraft);
    return;
  }
  if (closeRule) {
    state.wargmRuleEditIndex = null;
    renderModuleFields(state.moduleDraft);
    return;
  }
  if (saveRule) {
    try {
      await showActionResult(els.quickResult, async () => {
        await saveSelectedModule();
        state.wargmRuleEditIndex = null;
        renderModuleFields(state.moduleDraft);
      });
    } catch (err) {
      toast(err);
    }
    return;
  }
  if (openRule) {
    state.wargmRuleEditIndex = Number(openRule.dataset.wargmRuleOpen);
    renderModuleFields(state.moduleDraft);
    return;
  }
  if (addRuleItem) {
    const index = Number(addRuleItem.dataset.wargmRuleItemAdd);
    const key = 'Rules';
    const actualKey = state.moduleDraft && Array.isArray(state.moduleDraft.Rules) ? 'Rules' : 'rules';
    if (!state.moduleDraft || !Array.isArray(state.moduleDraft[actualKey]) || !state.moduleDraft[actualKey][index]) return;
    const rule = state.moduleDraft[actualKey][index];
    const itemKey = Array.isArray(rule.items) && !Array.isArray(rule.Items) ? 'items' : 'Items';
    if (!Array.isArray(rule[itemKey])) rule[itemKey] = [];
    rule[itemKey].push(itemKey === 'items' ? { itemId: 'Apple_2', quantity: 1 } : { ItemId: 'Apple_2', Quantity: 1 });
    setModuleDraftText();
    renderModuleFields(state.moduleDraft);
    return;
  }
  if (copySingleRuleItem) {
    const index = Number(copySingleRuleItem.dataset.wargmRuleItemCopySingle);
    const actualKey = state.moduleDraft && Array.isArray(state.moduleDraft.Rules) ? 'Rules' : 'rules';
    if (!state.moduleDraft || !Array.isArray(state.moduleDraft[actualKey]) || !state.moduleDraft[actualKey][index]) return;
    const rule = state.moduleDraft[actualKey][index];
    const itemKey = Array.isArray(rule.items) && !Array.isArray(rule.Items) ? 'items' : 'Items';
    const id = wargmRuleValue(rule, 'ItemId', 'Apple_2') || 'Apple_2';
    const quantity = Math.max(1, Number(wargmRuleValue(rule, 'Quantity', 1) || 1));
    if (!Array.isArray(rule[itemKey])) rule[itemKey] = [];
    rule[itemKey].push(itemKey === 'items' ? { itemId: id, quantity } : { ItemId: id, Quantity: quantity });
    setModuleDraftText();
    renderModuleFields(state.moduleDraft);
    return;
  }
  if (removeRuleItem) {
    const index = Number(removeRuleItem.dataset.wargmRuleItemRemove);
    const itemIndex = Number(removeRuleItem.dataset.ruleItemIndex);
    const actualKey = state.moduleDraft && Array.isArray(state.moduleDraft.Rules) ? 'Rules' : 'rules';
    if (state.moduleDraft && Array.isArray(state.moduleDraft[actualKey]) && state.moduleDraft[actualKey][index]) {
      const rule = state.moduleDraft[actualKey][index];
      const itemKey = Array.isArray(rule.items) && !Array.isArray(rule.Items) ? 'items' : 'Items';
      if (!Array.isArray(rule[itemKey])) return;
      rule[itemKey].splice(itemIndex, 1);
      setModuleDraftText();
      renderModuleFields(state.moduleDraft);
    }
    return;
  }
  if (add) {
    const key = add.dataset.arrayAdd;
    const simpleProfileForAdd = simpleModuleProfile();
    if (simpleProfileForAdd && simpleModuleArrayMatch(simpleProfileForAdd, key)) {
      beginSimpleModuleCreate(key);
      return;
    }
    if (!Array.isArray(state.moduleDraft[key])) state.moduleDraft[key] = [];
    state.moduleDraft[key].push(defaultArrayItem(key, state.selectedModule));
    if (isExternalShopModule() && String(key).toLowerCase() === 'rules') state.wargmRuleEditIndex = state.moduleDraft[key].length - 1;
    if (String(key).toLowerCase() === 'jobs') {
      openSchedulerJobEditor(state.moduleDraft[key].length - 1, true);
      state.schedulerConfigTab = 'jobs';
    }
    const simpleProfile = simpleModuleProfile();
    if (simpleProfile && String(key).toLowerCase() === simpleModuleArrayKey(state.moduleDraft || {}, simpleProfile).toLowerCase()) {
      state.simpleModuleEditIndex = state.moduleDraft[key].length - 1;
      state.simpleModuleEditArrayKey = key;
      state.simpleModuleTabs[simpleProfile.key] = 'items';
    }
    if (simpleProfile && String(key).toLowerCase() === simpleModuleVipArrayKey(state.moduleDraft || {}, simpleProfile).toLowerCase()) {
      state.simpleModuleEditIndex = state.moduleDraft[key].length - 1;
      state.simpleModuleEditArrayKey = key;
      state.simpleModuleTabs[simpleProfile.key] = 'vip-items';
    }
    if (simpleProfile) {
      const extra = simpleModuleExtraArrays(simpleProfile).find(entry => String(key).toLowerCase() === simpleModuleExtraArrayKey(state.moduleDraft || {}, entry).toLowerCase());
      if (extra) {
        state.simpleModuleEditIndex = state.moduleDraft[key].length - 1;
        state.simpleModuleEditArrayKey = key;
        state.simpleModuleTabs[simpleProfile.key] = extra.tab;
      }
    }
    setModuleDraftText();
    renderModuleFields(state.moduleDraft);
    return;
  }
  if (remove) {
    const key = remove.dataset.arrayRemove;
    const index = Number(remove.dataset.arrayIndex);
    if (Array.isArray(state.moduleDraft[key])) state.moduleDraft[key].splice(index, 1);
    if (String(key).toLowerCase() === 'rules') {
      if (state.wargmRuleEditIndex === index) state.wargmRuleEditIndex = null;
      else if (state.wargmRuleEditIndex > index) state.wargmRuleEditIndex -= 1;
    }
    if (String(key).toLowerCase() === 'jobs') {
      if (state.schedulerJobEditIndex === index) finishSchedulerJobEditor();
      else if (state.schedulerJobEditIndex > index) state.schedulerJobEditIndex -= 1;
    }
    const simpleProfile = simpleModuleProfile();
    if (simpleProfile && String(key).toLowerCase() === (state.simpleModuleEditArrayKey || '').toLowerCase()) {
      if (state.simpleModuleEditIndex === index) resetSimpleModuleItemEditor();
      else if (state.simpleModuleEditIndex > index) state.simpleModuleEditIndex -= 1;
      if (state.simpleModuleEditIndex == null) state.simpleModuleEditArrayKey = null;
    }
    setModuleDraftText();
    renderModuleFields(state.moduleDraft);
    return;
  }
});
els.moduleFields.addEventListener('input', evt => {
  if (evt.target && evt.target.matches && evt.target.matches('[data-wargm-rule-search]')) {
    updateWargmRuleSearchFilter();
    return;
  }
  if (evt.target && evt.target.matches && evt.target.matches('[data-scheduler-job-search]')) {
    updateSchedulerJobSearchFilter();
    return;
  }
  if (evt.target && evt.target.matches && evt.target.matches('[data-simple-item-search]')) {
    updateSimpleModuleSearchFilter();
    return;
  }
  try { syncModuleField(evt.target); } catch (err) { toast(err); }
});
els.moduleFields.addEventListener('focusin', evt => {
  if (evt.target.matches('input[list="itemCatalog"], input[list="vehicleCatalog"], input[list="skillCatalog"]')) {
    state.lastCatalogInput = evt.target;
  }
});
els.moduleFields.addEventListener('change', evt => {
  try {
    syncModuleField(evt.target);
    if (evt.target && evt.target.dataset && evt.target.dataset.simpleSettingInline === 'true') {
      renderModuleFields(state.moduleDraft);
      return;
    }
    if (String(state.selectedModule || '').toLowerCase() === 'scheduled-events' &&
        evt.target && evt.target.dataset && evt.target.dataset.arrayField === 'Mode') {
      renderModuleFields(state.moduleDraft);
      return;
    }
    if (evt.target && evt.target.dataset && evt.target.dataset.arrayField === 'DeliveryMode') {
      if (evt.target.value === 'AllSkills') {
        const key = evt.target.dataset.arrayKey;
        const index = Number(evt.target.dataset.arrayIndex);
        const row = state.moduleDraft && Array.isArray(state.moduleDraft[key]) ? state.moduleDraft[key][index] : null;
        if (row && !Number(row.SkillLevel || row.skillLevel || 0)) row.SkillLevel = 4;
      }
      if ((evt.target.value === 'Gold' || evt.target.value === 'Fame') && state.moduleDraft) {
        const key = evt.target.dataset.arrayKey;
        const index = Number(evt.target.dataset.arrayIndex);
        const row = Array.isArray(state.moduleDraft[key]) ? state.moduleDraft[key][index] : null;
        if (row && !Number(row.Amount || row.amount || 0)) row.Amount = 1000;
      }
      if (evt.target.value === 'Vip' && state.moduleDraft) {
        const key = evt.target.dataset.arrayKey;
        const index = Number(evt.target.dataset.arrayIndex);
        const row = Array.isArray(state.moduleDraft[key]) ? state.moduleDraft[key][index] : null;
        if (row && !Number(row.DurationDays || row.durationDays || 0)) row.DurationDays = 30;
        if (row && !String(row.Tier || row.tier || '').trim()) row.Tier = 'vip';
      }
      renderModuleFields(state.moduleDraft);
      return;
    }
    if (isExternalShopModule() &&
        evt.target && evt.target.dataset && evt.target.dataset.arrayKey &&
        ['ItemId', 'VehicleAsset'].includes(evt.target.dataset.arrayField || '')) {
      renderModuleFields(state.moduleDraft);
      return;
    }
  } catch (err) { toast(err); }
});
document.addEventListener('click', async evt => {
  if (evt.defaultPrevented) return;
  const modal = evt.target.closest('[data-scheduler-job-portal="true"]');
  if (!modal) return;
  const closeSchedulerJob = evt.target.closest('[data-scheduler-job-close]');
  const saveSchedulerJob = evt.target.closest('[data-scheduler-job-save]');
  const runSchedulerJob = evt.target.closest('[data-scheduler-job-run]');
  const schedulerOverlay = evt.target && evt.target.dataset && evt.target.dataset.schedulerJobOverlay === 'true';

  if (closeSchedulerJob) {
    evt.preventDefault();
    evt.stopPropagation();
    closeSchedulerJobEditor();
    renderModuleFields(state.moduleDraft);
    return;
  }

  if (saveSchedulerJob) {
    evt.preventDefault();
    evt.stopPropagation();
    try {
      await showActionResult(els.quickResult, async () => {
        await saveSelectedModule();
        finishSchedulerJobEditor();
        renderModuleFields(state.moduleDraft);
      });
    } catch (err) {
      toast(err);
    }
    return;
  }

  if (runSchedulerJob) {
    evt.preventDefault();
    evt.stopPropagation();
    const index = Number(runSchedulerJob.dataset.schedulerJobRun);
    const jobsKey = schedulerArrayKey(state.moduleDraft || {}, 'Jobs', 'Jobs');
    if (evt.detail > 1) return;
    const job = state.moduleDraft && Array.isArray(state.moduleDraft[jobsKey]) ? state.moduleDraft[jobsKey][index] : null;
    if (!job) return;
    const enabled = schedulerValue(job, 'Enabled', true) !== false;
    if (!enabled && !confirmDanger('Задание выключено. Всё равно запустить его один раз для проверки?')) return;
    try {
      await runSchedulerJobOnce(index);
    } catch (err) {
      toast(err);
    }
    return;
  }
});
document.addEventListener('input', evt => {
  const picker = evt.target.closest && evt.target.closest('[data-module-item-picker]');
  if (!picker) return;
  const kind = picker.dataset.moduleItemPicker;
  if (evt.target.matches('[data-module-item-search]')) picker.querySelector('[data-module-item-results]').innerHTML = moduleItemSearchResults(evt.target.value, kind);
  if (evt.target.matches('[data-module-item-id]')) picker.querySelector('[data-module-item-preview]').innerHTML = moduleItemPreview(evt.target.value, kind);
});
document.addEventListener('click', evt => {
  const choice = evt.target.closest && evt.target.closest('[data-module-item-choice]');
  if (!choice) return;
  const picker = choice.closest('[data-module-item-picker]');
  const input = picker && picker.querySelector('[data-module-item-id]');
  if (!input) return;
  evt.preventDefault();
  input.value = choice.dataset.moduleItemChoice;
  input.dispatchEvent(new Event('input', { bubbles: true }));
  input.dispatchEvent(new Event('change', { bubbles: true }));
  picker.querySelector('details').open = false;
  input.focus();
});
document.addEventListener('click', async evt => {
  if (evt.defaultPrevented) return;
  const modal = evt.target.closest('[data-simple-item-portal="true"]');
  if (!modal) return;
  if (handleBattlepassItemsClick(evt)) return;
  const closeSimpleItem = evt.target.closest('[data-simple-item-close]');
  const saveSimpleItem = evt.target.closest('[data-simple-item-save]');
  const simpleOverlay = evt.target && evt.target.dataset && evt.target.dataset.simpleItemOverlay === 'true';

  if (closeSimpleItem) {
    evt.preventDefault();
    evt.stopPropagation();
    resetSimpleModuleItemEditor();
    renderModuleFields(state.moduleDraft);
    return;
  }

  if (saveSimpleItem) {
    evt.preventDefault();
    evt.stopPropagation();
    try {
      await showActionResult(els.quickResult, () => saveSimpleModuleItemEditor({ persist: true }));
    } catch (err) {
      toast(err);
    }
  }
});
document.addEventListener('click', async evt => {
  if (evt.defaultPrevented) return;
  const modal = evt.target.closest('[data-simple-setting-portal="true"]');
  if (!modal) return;
  if (handleChatLinesEditorClick(evt, modal)) return;
  const closeSimpleSetting = evt.target.closest('[data-simple-setting-close]');
  const saveSimpleSetting = evt.target.closest('[data-simple-setting-save]');
  const simpleSettingOverlay = evt.target && evt.target.dataset && evt.target.dataset.simpleSettingOverlay === 'true';

  if (closeSimpleSetting) {
    evt.preventDefault();
    evt.stopPropagation();
    state.simpleSettingEditPath = null;
    renderModuleFields(state.moduleDraft);
    return;
  }

  if (saveSimpleSetting) {
    evt.preventDefault();
    evt.stopPropagation();
    try {
      const legacy = moduleUsesLegacyConfig(state.selectedModule);
      const validateSetting = () => {
        const chatEditor = modal.querySelector('[data-chat-lines-editor="true"]');
        if (chatEditor) {
          const issues = chatLineEditorIssues(
            chatLinesForPath(chatEditor.dataset.chatLinesPath || ''),
            chatLineEditorLimits(state.moduleDraft || {})
          );
          if (issues.length) throw new Error(`Исправьте текст /help перед сохранением: ${issues.join(' ')}`);
        } else {
          const input = modal.querySelector('[data-simple-setting-path]');
          if (input) syncSimpleSettingInput(input, true);
        }
      };
      if (legacy) validateSetting();
      await showActionResult(els.quickResult, async () => {
        if (!legacy) validateSetting();
        await saveSelectedModule();
        state.simpleSettingEditPath = null;
        renderModuleFields(state.moduleDraft);
      });
    } catch (err) {
      toast(err);
    }
  }
});
document.addEventListener('input', evt => {
  if (!evt.target.closest || (!evt.target.closest('[data-scheduler-job-portal="true"]') && !evt.target.closest('[data-simple-item-portal="true"]') && !evt.target.closest('[data-simple-setting-portal="true"]'))) return;
  if (evt.target.matches && evt.target.matches('[data-chat-lines-input]')) {
    try { syncChatLinesEditorInput(evt.target); } catch (err) { toast(err); }
    return;
  }
  try { syncModuleField(evt.target); } catch (err) { toast(err); }
});
document.addEventListener('paste', evt => {
  const target = evt.target;
  if (!target || !target.matches || !target.matches('[data-chat-lines-input]')) return;
  const text = evt.clipboardData && evt.clipboardData.getData ? evt.clipboardData.getData('text') : '';
  if (!/[\r\n]/.test(text)) return;
  const editor = target.closest('[data-chat-lines-editor="true"]');
  if (!editor) return;
  evt.preventDefault();
  const result = appendChatLinesForEditor(editor, text, Number(target.dataset.chatLinesIndex));
  if (!result.accepted) toast('В буфере нет непустых строк для добавления.');
  else if (result.rejected) toast(`Добавлено ${formatRussianLineCount(result.accepted)}; остальные строки не поместились в лимит.`);
  renderSimpleSettingPortal(state.moduleDraft);
});
document.addEventListener('change', evt => {
  const schedulerPortal = evt.target.closest && evt.target.closest('[data-scheduler-job-portal="true"]');
  const simplePortal = evt.target.closest && evt.target.closest('[data-simple-item-portal="true"]');
  const simpleSettingPortal = evt.target.closest && evt.target.closest('[data-simple-setting-portal="true"]');
  if (!schedulerPortal && !simplePortal && !simpleSettingPortal) return;
  try {
    syncModuleField(evt.target);
    if (schedulerPortal && evt.target && evt.target.dataset && evt.target.dataset.arrayField === 'Mode') {
      renderModuleFields(state.moduleDraft);
    } else if (schedulerPortal) {
      renderSchedulerJobPortal();
    }
  } catch (err) { toast(err); }
});
document.addEventListener('focusin', evt => {
  if (evt.target.matches('input[list="itemCatalog"], input[list="vehicleCatalog"], input[list="skillCatalog"]')) {
    state.lastCatalogInput = evt.target;
  }
});
if (els.moduleCatalogSearch) els.moduleCatalogSearch.addEventListener('input', renderModuleCatalog);
if (els.moduleCatalogMode) els.moduleCatalogMode.addEventListener('change', renderModuleCatalog);
if (els.moduleCatalogCategories) els.moduleCatalogCategories.addEventListener('click', evt => {
  const btn = evt.target.closest('[data-catalog-category]');
  if (!btn) return;
  state.catalogCategory = btn.dataset.catalogCategory || '';
  renderModuleCatalog();
});
if (els.moduleCatalogGrid) els.moduleCatalogGrid.addEventListener('click', evt => {
  const tile = evt.target.closest('[data-catalog-value]');
  if (!tile) return;
  const value = tile.dataset.catalogValue || '';
  state.catalogSelected = {
    kind: tile.dataset.catalogKind || '',
    value,
    name: tile.dataset.catalogName || value,
    category: tile.dataset.catalogCategory || ''
  };
  const input = state.lastCatalogInput && document.contains(state.lastCatalogInput) ? state.lastCatalogInput : null;
  if (input) {
    input.value = value;
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
    input.focus();
  }
  renderModuleCatalog();
});
if (els.moduleActions) els.moduleActions.addEventListener('click', async evt => {
  const resetAll = evt.target.closest('[data-welcome-reset-all]');
  if (resetAll) { await resetWelcomeForAllPlayers(resetAll); return; }
  const save = evt.target.closest('[data-module-save]');
  const add = evt.target.closest('[data-module-add-array]');
  const stateBtn = evt.target.closest('[data-module-state]');
  const shopQueue = evt.target.closest('[data-shop-queue]');
  const shopAction = evt.target.closest('[data-shop-action]');
  if (save) {
    if (moduleUsesLegacyConfig(state.selectedModule)) {
      await showActionResult(els.quickResult, saveSelectedModule);
    } else {
      const feedback = document.getElementById('moduleEditorFeedback');
      if (!feedback || feedback.dataset.actionPending === 'true') return;
      const owner = [state.selectedModule, state.moduleSelectionGeneration, state.apiConnectionGeneration];
      const current = () => owner[0] === state.selectedModule && owner[1] === state.moduleSelectionGeneration && owner[2] === state.apiConnectionGeneration;
      const present = (text, failed = false) => {
        if (!current()) return;
        feedback.hidden = false; feedback.textContent = text;
        feedback.setAttribute('role', failed ? 'alert' : 'status');
        feedback.classList.toggle('module-config-warning', failed);
      };
      feedback.dataset.actionPending = 'true'; save.disabled = true;
      present('Сохраняем настройки…');
      try {
        await saveSelectedModule();
        present('Настройки сохранены и перечитаны с сервера. Выполнение в игре проверяется отдельно.');
      } catch (error) {
        present(error instanceof Error ? error.message : String(error), true);
        if (current()) feedback.scrollIntoView({block:'nearest'});
      } finally {
        feedback.dataset.actionPending = 'false';
        if (save.isConnected) save.disabled = false;
      }
    }
  }
  if (add) {
    const key = add.dataset.moduleAddArray;
    const simpleProfileForAdd = simpleModuleProfile();
    if (simpleProfileForAdd && simpleModuleArrayMatch(simpleProfileForAdd, key)) {
      beginSimpleModuleCreate(key);
      return;
    }
    if (!Array.isArray(state.moduleDraft[key])) state.moduleDraft[key] = [];
    state.moduleDraft[key].push(defaultArrayItem(key, state.selectedModule));
    if (isExternalShopModule() && String(key).toLowerCase() === 'rules') state.wargmRuleEditIndex = state.moduleDraft[key].length - 1;
    if (String(key).toLowerCase() === 'jobs') {
      openSchedulerJobEditor(state.moduleDraft[key].length - 1, true);
      state.schedulerConfigTab = 'jobs';
    }
    const simpleProfile = simpleModuleProfile();
    if (simpleProfile && String(key).toLowerCase() === simpleModuleArrayKey(state.moduleDraft || {}, simpleProfile).toLowerCase()) {
      state.simpleModuleEditIndex = state.moduleDraft[key].length - 1;
      state.simpleModuleEditArrayKey = key;
      state.simpleModuleTabs[simpleProfile.key] = 'items';
    }
    if (simpleProfile && String(key).toLowerCase() === simpleModuleVipArrayKey(state.moduleDraft || {}, simpleProfile).toLowerCase()) {
      state.simpleModuleEditIndex = state.moduleDraft[key].length - 1;
      state.simpleModuleEditArrayKey = key;
      state.simpleModuleTabs[simpleProfile.key] = 'vip-items';
    }
    setModuleDraftText();
    renderModuleFields(state.moduleDraft);
  }
  if (stateBtn) {
    const key = stateBtn.dataset.moduleState || state.selectedModule || '';
    await showActionResult(els.quickResult, () => api(`/api/module-state?key=${encodeURIComponent(key)}`));
  }
  if (shopQueue) {
    const shop = String(shopQueue.dataset.shopQueue || '');
    if (!['wargm', 'gamestores'].includes(shop)) return;
    return globalThis.runWargmAction('pending', els.moduleActions, evt, shop);
  }
  if (shopAction) {
    const [shop, actionName] = String(shopAction.dataset.shopAction || '').split(':');
    if (!['wargm', 'gamestores'].includes(shop) || !['sync', 'deliver-pending', 'confirm-delivered', 'process'].includes(actionName)) return;
    return globalThis.runWargmAction(actionName, els.moduleActions, evt, shop);
  }
});
els.moduleConfig.addEventListener('change', () => {
  try {
    state.moduleDraft = JSON.parse(els.moduleConfig.value);
    renderModuleFields(state.moduleDraft);
  } catch {}
});
if (els.saveModule) els.saveModule.addEventListener('click', async () => {
  await showActionResult(els.quickResult, saveSelectedModule);
});
if (els.reloadModules) els.reloadModules.addEventListener('click', async () => {
  await showActionResult(els.quickResult, async () => {
    const data = await api('/api/status');
    await refreshModules();
    return {
      ok: true,
      message: 'Безопасное обновление выполнено: панель перечитала состояние и конфиги. Серверный процесс не перезапускался.',
      status: data.data || data
    };
  });
});
if (els.deleteModule) els.deleteModule.addEventListener('click', async () => {
  const key = state.selectedModule || '';
  await showActionResult(els.quickResult, async () => {
    const module = state.modules.find(item => item.key === key);
    if (!moduleCanDisable(module)) throw new Error('Отключение недоступно: модуль уже выключен либо его настройки не подтверждены.');
    const context = moduleReadContext();
    const legacy = moduleUsesLegacyConfig(key);
    if (!legacy) assertModuleToggleDraftClean(module);
    const expectedRevision = legacy ? null : state.moduleConfigRevisions[String(key).trim().toLowerCase()];
    const selectionGeneration = state.moduleSelectionGeneration;
    const editorFingerprint = legacy ? null : moduleSaveEditorFingerprint();
    let data;
    try {
      data = await api('/api/plugin-state', { method: 'POST', body: JSON.stringify(legacy ? { key, enabled: false } : { key, enabled: false, expectedRevision }) });
    } catch (error) {
      if (!legacy && [400, 409, 428].includes(error && error.httpStatus)) throw new Error('Сервер отклонил изменение: перечитайте настройки. Текущий черновик оставлен.');
      throw error;
    }
    if (!moduleReadContextMatches(context) || state.selectedModule !== key || (!legacy &&
      (selectionGeneration !== state.moduleSelectionGeneration || editorFingerprint !== moduleSaveEditorFingerprint()))) {
      throw new Error(`Запрос отключения «${key}» уже отправлен. Текущий редактор изменился; проверьте состояние исходного модуля.`);
    }
    if (!legacy && (!data || data.saved !== true)) throw new Error('Сервер не подтвердил сохранение переключателя. Перечитайте настройки; повторная запись автоматически не выполняется.');
    if (!legacy) {
      const reread = readModuleConfigResult(await api(moduleConfigReadRoute(key)), key);
      if (!moduleReadContextMatches(context) || state.selectedModule !== key || selectionGeneration !== state.moduleSelectionGeneration ||
        editorFingerprint !== moduleSaveEditorFingerprint()) throw new Error('Запрос отключения уже отправлен. Текущий редактор изменился и не перезаписан.');
      if (!reread.available || reread.enabled !== false || (data.configRead && data.configRead.sourceRevision !== undefined &&
        data.configRead.sourceRevision !== reread.sourceRevision)) throw new Error('Отключение в конфигурации не подтверждено повторным чтением. Черновик оставлен.');
      module.config = JSON.parse(JSON.stringify(reread.config));
      module.configDiagnostics = reread.diagnostics;
      module.configRead = moduleConfigReadState(reread, context);
      const normalized = String(key).trim().toLowerCase();
      state.moduleConfigBaselines[normalized] = moduleConfigFingerprint(reread.config);
      if (reread.writable && reread.sourceRevision) state.moduleConfigRevisions[normalized] = reread.sourceRevision;
      else delete state.moduleConfigRevisions[normalized];
      renderModules();
      renderCharacterPackCatalog();
      return { ...data, message: 'Выключено в конфигурации. Фактическая остановка модуля в игре не подтверждена.' };
    }
    await refreshModules();
    return data;
  });
});

if (els.panelAccessKey) els.panelAccessKey.focus();

const PASSIVE_REFRESH_CADENCE_MS = {
  servers: 30000,
  players: 30000,
  map: 10000,
  world: 30000,
  audit: 15000,
  tasks: 30000,
  squads: 60000,
  chat: 5000,
  kills: 15000,
  statistics: 120000
};

function runPassivePageRefresh(force = false) {
  if (!state.panelUnlocked || document.hidden || state.pageRefreshInFlight) return;
  const cadence = PASSIVE_REFRESH_CADENCE_MS[state.page];
  if (!cadence) return;
  const last = Number(state.pageLastAttemptedAt[state.page] || state.pageLastRefreshedAt[state.page] || 0);
  if (!force && Date.now() - last < cadence) return;
  refreshCurrent({ silent: true }).catch(() => {});
}

window.setInterval(() => runPassivePageRefresh(false), 5000);
document.addEventListener('visibilitychange', () => {
  renderRecentMapPoints();
  if (!document.hidden) {
    state.readSelectedModule?.();
    runPassivePageRefresh(true);
  }
});
window.addEventListener('pageshow', renderRecentMapPoints);
