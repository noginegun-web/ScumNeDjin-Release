// Navigation metadata only. Categories and search never change module config.
const operatorModuleCategories = {
  rewards: ['Награды и VIP', ['welcome-pack','daily-pack','battlepass','vip-system','panel-quests','character-packs','bounty-hunt']],
  travel: ['Транспорт и перемещение', ['vehicle-rental','fast-travel','home-system','sector-scan']],
  economy: ['Экономика и магазины', ['money-transfer','item-upgrade','wargm-shop','gamestores-shop']],
  community: ['Чат и сообщения', ['player-translation','help-response','info-response','private-messages','server-kill-feed','player-stats']],
  world: ['Мир и события', ['scheduled-events','zone-robot-schedule','base-loot-collector','raid-alerts','mine-protection','ai-chat-responder']],
  integrations: ['Интеграции и команды', ['discord-relay','discord-log','command-aliases','midway-menu','bridge-safety']],
  other: ['Другие модули', []]
};
function operatorModuleInfo(key) {
  const id=String(key||'').toLowerCase();
  const entry=Object.entries(operatorModuleCategories).find(([,value])=>value[1].includes(id));
  const category=entry?.[0]||'other',label=operatorModuleCategories[category][0];
  const aliases={
    'vehicle-rental':'аренда машина мотоцикл стоимость цена возврат прокат',
    'fast-travel':'телепорт поездка маршрут цена тариф координаты',
    'home-system':'дом телепорт точки возвращение',
    'welcome-pack':'стартпак новичок стартовый набор предметы',
    'daily-pack':'ежедневный бонус награда предметы',
    'vip-system':'вип привилегии срок участники',
    'scheduled-events':'автоматически расписание таймер объявление задание время интервал',
    'wargm-shop':'варгм магазин покупка товар выдача донат',
    'gamestores-shop':'геймстор магазин покупка товар выдача донат',
    'money-transfer':'перевод деньги комиссия лимит',
    'command-aliases':'переименовать команда название',
    'discord-relay':'дискорд уведомления события канал',
    'discord-log':'дискорд журнал события канал'
  };
  const guide=typeof operatorModuleGuides!=='undefined'?operatorModuleGuides[id]:null;
  return {category,label,search:[label,...(guide?guide.slice(0,2):[]),aliases[id]||''].join(' ').toLocaleLowerCase('ru')};
}

// Units follow explicit field suffixes only; no guessed radius or price units.
function operatorUnitHint(path) {
  const name=String(path||'').split('.').pop();
  if(/(?:Milliseconds|Ms)$/.test(name))return '1000 миллисекунд = 1 секунда.';
  if(/Seconds$/.test(name))return '60 секунд = 1 минута.';
  if(/Minutes$/.test(name))return '60 минут = 1 час.';
  if(/Hours$/.test(name))return 'Длительность в часах. 24 часа = 1 сутки.';
  if(/(?:Cm|Centimeters)$/.test(name))return '100 сантиметров = 1 метр.';
  if(/Meters$/.test(name))return 'Расстояние в метрах.';
  if(/Percent$/.test(name))return 'Значение в процентах.';
  return '';
}

// Presentation metadata; these functions never add defaults or rewrite config.
function operatorSettingPresentation(key, moduleKey) {
  const module = String(moduleKey || '').toLowerCase(), field = String(key || '').toLowerCase();
  const fields = {
    'fast-travel': {
      fixedfare: ['Общая фиксированная цена', 'Используется, когда цена самого маршрута равна 0. Если здесь тоже 0, стоимость считается по расстоянию.', 'general'],
      ratepermeter: ['Цена за 100 метров', 'Применяется, когда не задана фиксированная цена.', 'general'],
      transfercooldownminutes: ['Пауза между поездками, мин', 'Минимальное ожидание до следующего перемещения игрока.', 'timing'],
      teleportdelayseconds: ['Ожидание перед перемещением, с', 'Задержка между принятием поездки и попыткой перемещения. Место случайного маршрута уже выбрано для этой поездки.', 'timing'],
      cancelmovedistance: ['Допустимое движение во время ожидания, см', 'При превышении расстояния поездка отменяется. 100 см = 1 метр.', 'general'],
      successarrivaldistance: ['Допустимое отклонение при прибытии, см', 'Радиус проверки результата перемещения. Не выбирает безопасную поверхность автоматически.', 'advanced'],
      minarrivalz: ['Нижняя граница высоты прибытия Z, см', 'Игровая высота. Это ограничение координаты, а не поиск земли под игроком.', 'advanced']
    },
    'mine-protection': {
      enabled: ['Включено в конфигурации', 'Сохранённый переключатель. Исполнение требует подтверждённого источника взведённых мин, их владельцев и точных границ флагов.', 'general'],
      action: ['Действие после предупреждений', '«К своей мине» перемещает нарушителя на установленную им мину. Это не отключение взрыва и не защита от урона.', 'general', {warn:'Только предупредить',teleport_to_mine:'Переместить нарушителя к своей мине'}],
      warningsbeforeaction: ['Предупреждений до действия', 'От 0 до 10. 0 — применять выбранное действие без предварительного предупреждения.', 'general'],
      watchedtypes: ['Проверяемые мины и ловушки', 'Откройте список и отметьте нужные типы. Неотмеченные типы не входят в эту проверку.', 'general'],
      exemptsteamids: ['Исключения: SteamID64 игроков', 'По одному идентификатору из 17 цифр на строку. Ник вместо SteamID не подходит.', 'general'],
      requireonline: ['Требовать игрока онлайн', 'Дополнительное условие модуля. Выключение не делает офлайн-телепортацию возможной.', 'advanced'],
      pollseconds: ['Интервал проверки, с', 'От 2 до 120 секунд. Более частые проверки увеличивают нагрузку; это не время задержки взрыва.', 'advanced'],
      marginmeters: ['Допуск за границей флага, м', 'Неотрицательное расстояние в метрах. Граница должна поступать из подтверждённого источника; подмена примерным радиусом не используется.', 'advanced'],
      channel: ['Канал уведомлений', 'Канал сообщения модуля. Состав получателей определяется серверным маршрутом; это не скрытое личное сообщение.', 'messages', {local:'Локальный',global:'Глобальный',squad:'Отряд',admin:'Администрация',server:'Серверный'}],
      warnmessage: ['Текст предупреждения', 'Сообщение до применения действия. Само наличие текста не подтверждает его доставку.', 'messages'],
      message: ['Сообщение при действии', 'Текст уведомления при обработке нарушения.', 'messages']
    }
  };
  const value = fields[module]?.[field];
  return value ? {label:value[0],hint:value[1],group:value[2],choices:value[3],known:true} : null;
}

function validateMineProtectionConfig(config) {
  const read = name => {const key=Object.keys(config||{}).find(key=>key.toLowerCase()===name.toLowerCase());return key===undefined?undefined:config[key];};
  for (const [name,min,max,integer] of [['pollSeconds',2,120,true],['warningsBeforeAction',0,10,true],['marginMeters',0,Number.MAX_VALUE,false]]) {
    const value=read(name);if(value===undefined)continue;
    if(typeof value!=='number'||!Number.isFinite(value)||value<min||value>max||(integer&&!Number.isInteger(value))) throw new Error(`Mine Protection: проверьте «${operatorSettingPresentation(name,'mine-protection').label}».`);
  }
  for (const name of ['enabled','requireOnline']) {const value=read(name);if(value!==undefined&&typeof value!=='boolean')throw new Error(`Mine Protection: ${name} должно быть переключателем true/false.`);}
  const action=read('action'),channel=read('channel'),ids=read('exemptSteamIds'),types=read('watchedTypes');
  if(action!==undefined&&!['warn','teleport_to_mine'].includes(action))throw new Error('Выберите действие для нарушителя.');
  if(channel!==undefined&&!['local','global','squad','admin','server'].includes(channel))throw new Error('Выберите канал уведомлений.');
  if(ids!==undefined&&(!Array.isArray(ids)||ids.some(id=>typeof id!=='string'||!/^\d{17}$/.test(id))))throw new Error('В исключениях нужны SteamID64 из 17 цифр, по одному на строку.');
  if(types!==undefined&&(!Array.isArray(types)||types.some(type=>typeof type!=='string'||!type.trim())))throw new Error('Список типов мин должен содержать непустые игровые ID.');
}

const operatorModuleGuides = {
  'player-translation':['Личный перевод','Перевод чата и ответов модулей на выбранный игроком язык.','Проверьте язык и подключение провайдера перевода. Доступность внешнего сервиса и доставка сообщения — отдельные состояния.'],
  'ai-chat-responder':['Управление ИИ-персонажами','Настройки ИИ-персонажей, если модуль доступен в этой сборке.','Название внутреннего ключа связано со старым чатом, но не гарантирует чат-бота. Не включайте экспериментальные игровые действия без проверки совместимости.'],
  'discord-relay':['Очередь событий Discord','Маршруты доставки категорий событий в Discord.','Канал каждой категории задаётся отдельно. Повторная обработка очереди может переслать события; сначала проверьте статус доставки.'],
  'welcome-pack':['Стартовый набор','Награда игроку по команде приветствия.','Сначала настройте предметы и количество; отдельно проверьте повторное получение и VIP-бонусы.'],
  'daily-pack':['Ежедневная награда','Повторяемый набор с индивидуальным временем ожидания.','Часы ожидания и количество предметов независимы. VIP-набор настраивается отдельно.'],
  battlepass:['Награды за дни входа','Последовательность обычных и VIP-наград.','Номер дня определяет этап, а не календарную дату. Откройте конкретный день для состава награды.'],
  'player-stats':['Статистика игрока','Ответ команды /stats: события, игровое время и VIP.','Пауза между строками задаётся в миллисекундах. Отсутствие данных не означает нулевую статистику.'],
  'vip-system':['VIP-доступ','Игроки, сроки действия и дополнительные возможности.','Добавляйте SteamID64, затем срок в UTC и права. Выдача VIP не равнозначна оплате подписки панели.'],
  'home-system':['Точки дома','Личные сохранённые места и возврат по команде.','Проверьте лимит домов, стоимость и задержку перемещения. Координаты не подтверждают безопасное место в игре.'],
  'fast-travel':['Быстрое перемещение','Одна команда маршрута ведёт к постоянной или случайной точке.','Во вкладке «Маршруты» задайте имя команды и координаты. Цена 0 наследует общий тариф; она не всегда означает бесплатную поездку.'],
  'vehicle-rental':['Аренда транспорта','Транспорт, срок аренды, оплата и возврат.','Виды транспорта добавляются во вкладках «Транспорт» и «VIP аренда». Для каждого варианта задайте команду, разовую плату и цену за 10 минут.'],
  'money-transfer':['Переводы между игроками','Отправка денег другому игроку по команде.','Лимиты, комиссия и пауза задаются отдельно. Получатель должен быть доступен серверному маршруту.'],
  'item-upgrade':['Улучшение предметов','Правила замены предмета в руках с оплатой.','Задайте исходный и результирующий ID, стоимость и условия. Дополнительные свойства предмета доступны внутри правила.'],
  'base-loot-collector':['Сбор лута базы','Распределение лежащих предметов по сундукам своей базы.','Первое совпавшее правило имеет приоритет. Для точного отбора используйте полные ID; доступ к флагу должен быть подтверждён сервером.'],
  'raid-alerts':['Оповещения о взломе','Уведомления о событиях возле флага отряда.','Оповещение не предотвращает урон. Проверяйте источники событий и фактическую доставку отдельно от сохранения настроек.'],
  'mine-protection':['Контроль установки мин','Предупреждение или перемещение нарушителя к собственной мине вне разрешённой территории.','Исполнение пока заблокировано: чтение состояния мин и игрока, который их вооружил, ещё не подтверждено на реальных сохранениях SCUM. Включение настройки само по себе защиту не запускает.'],
  'help-response':['Справка /help','Текст ответа на команду помощи.','Редактируйте строки и языковые версии. Лимит байт отличается от числа символов, особенно для русского текста.'],
  'info-response':['Информация /info','Краткая информация игрокам через команду.','Русская и английская версии задаются отдельно. Проверяйте предварительный просмотр и ограничения строк.'],
  'command-aliases':['Названия команд','Слова, которыми игрок вызывает возможности сервера.','Меняется имя команды, а не её права или логика. Для применения этого модуля требуется перезапуск SCUM.'],
  'private-messages':['Личные сообщения','Сообщения между игроками через игровые команды.','Проверьте паузу и доступность получателя. Команда и игровой канал — разные параметры.'],
  'server-kill-feed':['Сообщения об убийствах','Публикация событий убийств в игровом чате.','Выключение публикации не отключает общую статистику. Доступные поля зависят от источника события.'],
  'bounty-hunt':['Награды за серии убийств','Объявления серий и вознаграждения.','Проверьте пороги и награды. После включения могут возобновиться ранее отложенные выдачи.'],
  'sector-scan':['Сканирование сектора','Игровая команда получения сведений о секторе.','Стоимость, пауза и VIP-условия настраиваются отдельно. Пустой ответ не доказывает отсутствие игроков.'],
  'scheduled-events':['Планировщик событий','Задания по времени или интервалу.','Точное время берётся из часового пояса серверного процесса. «Запуск при старте» может выполнить действие без ручного запуска.'],
  'zone-robot-schedule':['Роботы по зонам','Правила зонных действий и расписаний.','Проверьте зону, время и команду каждого правила. Сохранение правила не подтверждает изменение роботов в мире.'],
  'panel-quests':['Квесты и награды','Задания и награды по команде игрока.','Используйте поддерживаемый режим получения. Наличие режима в старом конфиге не подтверждает его исполнение.'],
  'wargm-shop':['Выдача покупок Wargm','Сопоставление оплаченных товаров и игровых наград.','Проверьте ID товара и состав выдачи. После неоднозначного ответа сначала проверьте журнал: повтор может выдать покупку дважды.'],
  'gamestores-shop':['Выдача покупок GameStores','Правила выдачи покупок магазина.','ID товара и ID строки корзины имеют разное назначение. Не повторяйте выдачу без проверки результата предыдущей попытки.'],
  'discord-log':['Журнал в Discord','Отправка выбранных событий в настроенный канал.','Проверьте способ доставки и категории событий. Токены и webhook относятся к расширенным настройкам подключения.'],
  'character-packs':['Пакеты персонажа','Наборы действий, навыков и атрибутов.','Выберите точные действия и ограничения получения. Результат отдельных операций может требовать игровой проверки.'],
  'midway-menu':['Игровое меню','Категории, карточки и команды клиентского меню.','Название карточки и команда разделены. Изменение панели не подтверждает обновление меню в уже открытом игровом клиенте.'],
  'bridge-safety':['Совместимость игрового моста','Технические ограничения и способы взаимодействия с игрой.','Меняйте по диагностике конкретной ошибки. Включение экспериментального обхода не является исправлением зависания.'],
};

(() => {
  'use strict';
  const sections = {
    servers:['Обзор сервера','Проверьте состояние подключения и время обновления. Карточки ниже ведут к игрокам, модулям, чату и расписанию.','Запуск и остановка находятся в раскрывающемся блоке «Управление сервером». Эти действия влияют на всех игроков.'],
    players:['Игроки и действия','Найдите игрока и откройте его профиль. Перед выдачей, перемещением или изменением персонажа проверьте выбранную цель.','SteamID64 — постоянный идентификатор из 17 цифр. Старая запись не подтверждает, что игрок сейчас онлайн.'],
    map:['Карта и слои','Включите нужные слои, затем выберите метку. Колёсико приближает карту, перетаскивание перемещает её. На телефоне включите «Двигать карту» для жестов; масштаб также меняется кнопками.','Координаты SCUM заданы в сантиметрах: 100 см = 1 м. Z — высота. Отсутствие метки может означать отсутствие свежих данных.'],
    squads:['Отряды','Выберите отряд для состава и связанных сведений. Сравнивайте записи с временем обновления.','Названия и участники могут меняться. Для административных действий проверяйте идентификатор игрока.'],
    world:['Мир сервера','Выберите вкладку: базы, транспорт, сундуки или владельцы. Найдите нужный объект и откройте его сведения.','Здесь собраны объекты мира. Баланс отдельного игрока смотрите в его профиле; цены у торговцев — в «Экономике торговцев».'],
    chat:['Чат и объявления','Сначала выберите доставку и получателя, затем канал и текст. Проверьте подпись и число частей перед отправкой.','Объявление получает весь сервер. Вкладка «Отряд» или «Локальный» сама по себе не ограничивает аудиторию административной рассылки.'],
    kills:['События убийств','Используйте поиск и фильтры, затем откройте событие с нужным временем и участниками.','Неизвестные оружие, расстояние или координаты не заменяются подтверждёнными значениями.'],
    audit:['Журнал событий','Найдите событие по времени, типу или игроку. При повторе действия сначала проверьте результат предыдущей попытки.','Запись «запрос отправлен» отличается от подтверждённого результата и от наблюдения в игре.'],
    statistics:['Статистика','Найдите игрока или выберите показатель в поле «Сортировка». Нажмите на игрока, чтобы открыть подробности.','Проценты взломов рассчитаны по доступной истории. Если данных недостаточно, панель показывает это отдельно.'],
    tasks:['Расписание','Откройте редактор задания, задайте время или интервал, действие и сохраните. Проверяйте историю запусков.','Время расписания относится к серверному процессу. Ручной запуск выполняет действие сейчас, не просто проверяет его настройки.'],
    modules:['Игровые модули','1. Выберите категорию или найдите задачу. 2. Откройте модуль. 3. Измените параметры и нажмите «Сохранить изменения».','После сохранения дождитесь сообщения о результате. «Обновить с сервера» заново загружает настройки; сервер при этом не перезапускается.'],
    settings:['Настройки SCUM','1. Выберите файл. 2. Измените нужные строки. 3. Нажмите «Сохранить файл». Аренда, награды и игровые команды настраиваются в разделе «Модули».','Сохранение файла не перезапускает SCUM. Для применения части настроек потребуется отдельный перезапуск сервера.'],
    console:['Серверная консоль','Выберите частую команду и нажмите «Вставить» или введите свою. Проверьте текст перед выполнением. Действия с конкретным игроком доступны в его профиле.','Отправленная команда может изменить игровой мир. Дождитесь результата; сообщение об отправке ещё не означает выполнение.'],
    diagnostics:['Диагностика','Сначала проверьте свежесть журналов и состояние моста. Для поддержки скачайте логи и передайте их вручную.','Архив может содержать имена игроков, SteamID и пути сервера. Панель не отправляет его автоматически.'],
    downloads:['Файлы и загрузки','Выберите нужный доступный файл и проверьте его назначение перед использованием.','Скачанный комплект и установленная на сервере версия — разные состояния.'],
    economy:['Экономика','Выберите игрока и вид валюты, затем проверьте сумму и направление изменения.','Деньги, золото и слава — отдельные значения. Внимательно проверяйте получателя.'],
    services:['Действия для игрока','Сначала выберите онлайн-игрока, затем действие и его параметры.','Стоимость по маршруту может рассчитываться сервером. Не повторяйте действие с неизвестным результатом без проверки.']
  };
  for(const [key,info] of Object.entries(sections)) {
    const page=document.getElementById('page-'+key);if(!page)continue;
    const help=document.createElement('details');help.className='operator-section-help';
    const summary=document.createElement('summary');summary.textContent='Как пользоваться: '+info[0];
    const steps=document.createElement('p');steps.textContent=info[1];
    const note=document.createElement('p');note.className='operator-help-note';note.textContent=info[2];help.append(summary,steps,note);
    const head=page.querySelector(':scope > .page-head, :scope > .page-header');if(head)head.after(help);else page.prepend(help);
  }
  const navigation = {
    players:['Профиль, баланс, имущество и действия с игроком','баланс деньги золото слава бан кик инвентарь персонаж'],
    map:['Игроки и объекты на карте, треки перемещений','координаты найти местоположение маршрут следить'],
    world:['Базы, транспорт, сундуки и владельцы','флаги машина сундук база владелец имущество'],
    modules:['Правила аренды, наград, VIP и игровых команд','настройки аренда награды вип маршруты магазин правила'],
    settings:['Файлы настроек SCUM: лут, урон и другие параметры','настройки scum файл ServerSettings.ini лут урон'],
    tasks:['Задания по времени и история запусков','таймер автоматически планировщик время интервал'],
    chat:['История чата и сообщения игрокам','объявление сообщение написать отправить'],
    audit:['История событий и результаты действий','ошибка журнал лог результат действия'],
    'trader-economy':['Цены и товары у игровых торговцев','цены торговцы ассортимент экономика торговцев']
  };
  for(const [page,[purpose,keywords]] of Object.entries(navigation)) {
    const button=document.querySelector(`.nav-item[data-page="${page}"]`);
    if(button){button.dataset.purpose=purpose;button.dataset.keywords=(button.dataset.keywords||'')+' '+keywords;button.title=purpose;}
  }
  const overview=document.getElementById('page-servers');
  if(overview){
    const help=document.createElement('details');help.className='operator-section-help operator-settings-directory';
    help.innerHTML='<summary>Где менять настройки?</summary><div class="operator-settings-routes"><button class="btn" type="button" data-page-link="modules"><strong>Модули</strong><span>Аренда, награды, VIP, маршруты и команды игроков</span></button><button class="btn" type="button" data-page-link="settings"><strong>Настройки SCUM</strong><span>Игровые параметры и файлы конфигурации сервера</span></button><button class="btn" type="button" data-open-panel-settings><strong>Настройки панели</strong><span>Адрес сервера, ключ доступа и язык интерфейса</span></button></div><p>Для быстрого перехода нажмите «Поиск по панели» или Ctrl+K и введите задачу, например «аренда» или «баланс».</p>';
    (overview.querySelector('.workspace-shortcuts')||overview.querySelector('.operator-section-help')).after(help);
    help.querySelectorAll('[data-page-link]').forEach(button=>button.addEventListener('click',()=>setPage(button.dataset.pageLink)));
    help.querySelector('[data-open-panel-settings]').addEventListener('click',()=>{
      const connection=document.getElementById('connectionPanel');if(!connection)return;
      if(window.matchMedia('(max-width:1180px)').matches){const toggle=document.getElementById('mobileNavToggle');if(toggle?.getAttribute('aria-expanded')!=='true')toggle?.click();}
      connection.open=true;connection.querySelector('summary')?.focus();connection.scrollIntoView({block:'nearest'});
    });
  }
  const moduleTools=document.querySelector('.module-list-tools');
  if(moduleTools){
    const label=document.createElement('label');label.className='module-category-filter';label.textContent='Категория';
    const select=document.createElement('select');select.id='moduleCategoryFilter';
    select.add(new Option('Все категории','all'));
    for(const [key,[name]] of Object.entries(operatorModuleCategories))select.add(new Option(name,key));
    label.append(select);moduleTools.querySelector('.module-state-filter')?.before(label);
    select.addEventListener('change',updateModuleListFilter);
    const reset=document.createElement('button');reset.id='moduleFilterReset';reset.type='button';reset.className='btn';reset.textContent='Сбросить фильтры';reset.hidden=true;moduleTools.append(reset);
    reset.addEventListener('click',()=>{document.getElementById('moduleSearch').value='';select.value='all';document.getElementById('moduleStateFilter').value='all';document.getElementById('moduleFavoritesOnly').checked=false;updateModuleListFilter();document.getElementById('moduleSearch').focus();});
  }
  const fields=document.getElementById('moduleFields');if(!fields)return;
  const guide=document.createElement('aside');guide.className='operator-module-guide';guide.setAttribute('aria-label','Назначение модуля');
  const title=document.createElement('strong'),purpose=document.createElement('p'),hint=document.createElement('p');hint.className='operator-help-note';guide.append(title,purpose,hint);fields.before(guide);
  const toolbar=document.createElement('div');toolbar.className='operator-settings-tools';
  const searchLabel=document.createElement('label');searchLabel.textContent='Найти параметр';const search=document.createElement('input');search.type='search';search.placeholder='Название, единицы или ключ…';search.autocomplete='off';searchLabel.append(search);
  const mode=document.createElement('button');mode.type='button';mode.className='btn';mode.setAttribute('aria-pressed','false');mode.textContent='Показать расширенные параметры';
  const clear=document.createElement('button');clear.type='button';clear.className='btn';clear.textContent='Сбросить поиск';clear.hidden=true;
  const count=document.createElement('span');count.className='module-settings-help';count.setAttribute('role','status');toolbar.append(searchLabel,mode,clear,count);fields.before(toolbar);
  let advanced=false,lastModule='',scheduled=false;
  function refresh() {
    scheduled=false;const key=typeof state!=='undefined'?String(state.selectedModule||''):'';
    if(lastModule!==key){lastModule=key;search.value='';advanced=false;mode.setAttribute('aria-pressed','false');mode.textContent='Показать расширенные параметры';}
    const info=operatorModuleGuides[key];guide.hidden=!key;toolbar.hidden=!fields.querySelector('input,select,textarea');
    title.textContent=info?.[0]||'Настройки выбранного модуля';purpose.textContent=info?.[1]||'Редактируйте полученную с сервера конфигурацию. Неизвестные параметры остаются доступными в расширенном редакторе.';hint.textContent=info?.[2]||'Сохранение настроек и подтверждение работы в игре — отдельные проверки.';guide.classList.toggle('operator-runtime-blocked',key==='mine-protection');
    const query=search.value.trim().toLocaleLowerCase('ru');let visible=0,total=0;
    fields.querySelectorAll('.module-setting-row,.simple-setting-card').forEach(row=>{
      if(row.parentElement?.closest('.module-setting-row,.simple-setting-card'))return;
      for(let parent=row.parentElement;parent&&parent!==fields;parent=parent.parentElement){if(parent.hidden)return;}
      const controls=[...row.querySelectorAll('[data-config-key],[data-simple-setting-path]')];
      const keys=controls.map(control=>control.dataset.configKey||control.dataset.simpleSettingPath).filter(Boolean);
      const label=row.querySelector('.setting-label,.simple-setting-card-main');
      const match=!query||((label?.textContent||row.textContent)+' '+keys.join(' ')).toLocaleLowerCase('ru').includes(query);
      row.classList.toggle('operator-search-hidden',!match);total++;if(match)visible++;
      let technical=row.querySelector('[data-operator-setting-key]');
      if(keys.length&&label&&!technical){technical=document.createElement('code');technical.dataset.operatorSettingKey='true';technical.className='operator-setting-key';label.append(technical);}
      if(technical){technical.textContent=[...new Set(keys)].join(', ');technical.hidden=!advanced;}
    });
    fields.querySelectorAll('details.module-advanced-settings,details.module-item-advanced').forEach(section=>{if(advanced||query)section.open=true;});
    clear.hidden=!query;
    count.textContent=query?(visible?`Параметров найдено: ${visible} из ${total}`:'В этой вкладке параметр не найден. Сбросьте поиск или откройте другую вкладку модуля.'):'Поиск работает в открытой вкладке модуля. Расширенные параметры доступны по кнопке справа.';
  }
  function schedule(){if(scheduled)return;scheduled=true;requestAnimationFrame(refresh);}
  search.addEventListener('input',refresh);
  clear.addEventListener('click',()=>{search.value='';refresh();search.focus();});
  mode.addEventListener('click',()=>{advanced=!advanced;mode.setAttribute('aria-pressed',String(advanced));mode.textContent=advanced?'Свернуть расширенные параметры':'Показать расширенные параметры';fields.querySelectorAll('details.module-advanced-settings,details.module-item-advanced').forEach(section=>section.open=advanced);refresh();});
  new MutationObserver(records=>{if(records.some(record=>[...record.addedNodes,...record.removedNodes].some(node=>node.nodeType===1&&!node.hasAttribute?.('data-operator-setting-key'))))schedule();}).observe(fields,{childList:true,subtree:true});
  refresh();
})();

// Read-only feedback about the current draft. The existing save handler owns
// permissions, revision checks and button disabled state.
(() => {
  let scheduled=false;
  function refresh(){
    scheduled=false;
    const status=document.getElementById('moduleEditState');if(!status)return;
    const module=state.modules.find(item=>item.key===state.selectedModule);
    let text='',kind='neutral';
    if(document.getElementById('moduleEditorFeedback')?.dataset.actionPending==='true')text='Сохранение выполняется. Дождитесь результата.';
    else if(!moduleConfigIsVerified(module))text='Настройки не загружены. Нажмите «Обновить с сервера».';
    else if(!moduleConfigIsWritable(module))text='Только просмотр. Сервер не разрешил изменение настроек.';
    else {
      const baseline=state.moduleConfigBaselines[String(module.key).toLowerCase()];
      try {
        const raw=JSON.parse(els.moduleConfig.value);
        const dirty=moduleConfigFingerprint(state.moduleDraft)!==baseline||moduleConfigFingerprint(raw)!==baseline;
        text=dirty?'Есть изменения. Нажмите «Сохранить изменения».':'Настройки загружены. Изменения сохраняются по кнопке.';
        if(dirty)kind='dirty';
        if(state.simpleModuleEditDraft||document.querySelector('[data-simple-setting-portal="true"], [data-scheduler-job-portal="true"]'))text='Открыта форма редактирования. Завершите её перед переходом к другому модулю.';
      } catch(_){text='В JSON есть ошибка. Исправьте её перед сохранением.';kind='error';}
    }
    if(status.textContent!==text)status.textContent=text;
    if(status.dataset.state!==kind)status.dataset.state=kind;
  }
  function schedule(){if(!scheduled){scheduled=true;requestAnimationFrame(refresh);}}
  document.addEventListener('input',event=>{if(event.target.closest?.('#moduleFields,#moduleConfig,.simple-setting-modal-card,.simple-module-modal-card,.scheduler-job-modal-card'))schedule();});
  document.addEventListener('change',schedule);
  const observer=new MutationObserver(schedule);
  for(const id of ['moduleActions','moduleFields','moduleEditorFeedback']){
    const element=document.getElementById(id);
    if(element){
      const options={childList:true,subtree:true};
      if(id==='moduleEditorFeedback'){options.attributes=true;options.attributeFilter=['data-action-pending'];}
      observer.observe(element,options);
    }
  }
  schedule();
})();

document.addEventListener('click',event=>{
  const button=event.target.closest?.('[data-travel-add],[data-travel-remove]');
  if(!button||typeof state==='undefined'||state.selectedModule!=='fast-travel'||!state.simpleModuleEditDraft||!button.closest('[data-simple-item-portal="true"]'))return;
  event.preventDefault();const row=state.simpleModuleEditDraft,points=fastTravelVisiblePositions(row);
  if(!Array.isArray(points))return;
  if(button.hasAttribute('data-travel-add')){if(points.length>=64)return;points.push({X:null,Y:null,Z:null});}
  else{const index=Number(button.dataset.travelRemove);if(points.length>1&&Number.isInteger(index)&&index>=0&&index<points.length)points.splice(index,1);}
  setFastTravelPositions(row,points);
  renderSimpleModuleItemPortal(state.moduleDraft);
});

// Use the in-game command route; a hosting-console receipt is not game execution.
async function sendOperatorChatRequest(body) {
  if (body.delivery === 'announce') {
    return api('/api/plugin-command', { method: 'POST', body: JSON.stringify({
      command: 'admin_exec', args: { commandText: '#Announce ' + body.message, waitForExecution: true }
    }) });
  }
  return api('/api/chat', { method: 'POST', body: JSON.stringify(body) });
}

/* Operator UI. Network mutation only on an explicit Send click; no polling. */
function splitOperatorChatMessage(text, sender = '', maxBytes = 220) {
  const size = value => new TextEncoder().encode(value).length;
  const budget = maxBytes - (sender ? size(sender) + 4 : 0);
  if (budget < 4) throw new Error('Имя отправителя слишком длинное.');
  const remaining = Array.from(text), parts = [];
  let start = 0;
  while (start < remaining.length) {
    let end = start, used = 0, wordBreak = -1;
    while (end < remaining.length && used + size(remaining[end]) <= budget) {
      used += size(remaining[end]);
      if (/\s/u.test(remaining[end])) wordBreak = end + 1;
      end++;
    }
    if (end < remaining.length && wordBreak > start) end = wordBreak;
    const part = remaining.slice(start, end).join('').trim();
    if (part) parts.push(part);
    start = end;
  }
  return parts;
}
(() => {
  'use strict';
  const get = id => document.getElementById(id);
  const send = get('sendChat'), delivery=get('chatDelivery'), audience=get('chatAudience');
  if (!send || !delivery || !audience) return;
  const destination=get('chatDestination'), sender=get('chatSender'), target=get('chatTarget'), message=get('chatMessage');
  const bytes = value => new TextEncoder().encode(value).length;
  const clean = value => value.replace(/[\r\n\t]/g,' ').trim();
  let pending=false;
  function sync() {
    const announce=delivery.value==='announce';
    if (announce) audience.value='all';
    audience.disabled=announce;
    get('chatDestinationField').hidden=announce;
    get('chatSenderField').hidden=announce;
    get('chatTargetField').hidden=audience.value!=='player';
    const privateOption=destination.querySelector('option[value="private"]');
    privateOption.disabled=audience.value!=='player';
    if(privateOption.disabled && destination.value==='private') destination.value='server';
    const text=clean(message.value), nick=announce?'':sender.value.trim();
    const length=Array.from(text).length;
    const count=bytes(nick)<=48 ? splitOperatorChatMessage(text,nick).length : 0;
    get('chatByteCount').textContent=`${length} / 2000 символов` + (count>1 ? ` · Будет отправлено частями: ${count}. Текст сохранится целиком.` : '');
    get('chatByteCount').classList.toggle('chat-over-limit',length>2000);
    send.disabled=pending || length>2000 || !text || bytes(nick)>48;
    get('chatDeliveryBadge').textContent=announce?'Объявление':audience.value==='player'?'Лично игроку':'Всем игрокам';
    get('chatDeliveryHint').textContent=announce ? '#Announce — объявление всем игрокам.' :
      audience.value==='player' ? 'Сообщение получит только выбранный онлайн-игрок. Имя отправителя — подпись перед текстом.' :
      'Сообщение получат все игроки в выбранной вкладке чата, включая «Локальный» и «Отряд». Имя — подпись перед текстом.';
  }
  for(const el of [delivery,audience,destination,sender,target,message]) {
    el.addEventListener('input',sync);el.addEventListener('change',sync);
  }
  // Capture replaces the legacy handler that always forced the server channel.
  send.addEventListener('click',async event=>{
    event.preventDefault();event.stopImmediatePropagation();
    if(pending) return;
    const result=get('chatResult');
    const announce=delivery.value==='announce', text=clean(message.value), nick=announce?'':sender.value.trim();
    const rawTarget=!announce && audience.value==='player' ? target.value.trim() : '';
    if(!text){result.textContent='Введите сообщение.';return;}
    if(/[\x00-\x1f\x7f]/.test(text+nick) || Array.from(text).length>2000 || bytes(nick)>48){result.textContent='Текст: до 2000 символов. Проверьте также имя отправителя.';return;}
    const body={delivery:delivery.value,channel:announce?'server':destination.value,message:text,senderName:nick};
    if(!announce && audience.value==='player' && !rawTarget){result.textContent='Выберите онлайн-игрока по SteamID или точному нику.';target.focus();return;}
    pending=true;sync();
    try {
      await showActionResult(result,async()=>{
        const dispatchBody={...body};
        if(rawTarget) {
          const identity=await refreshPlayerTargetForMutation(rawTarget);
          Object.assign(dispatchBody,{targetSteamId:identity.steamId||null,targetName:identity.name||null,targetRuntimeKey:identity.runtimeKey||null});
        }
        const capability=await api('/api/chat-capabilities');
        if (!(capability?.data?.explicitDelivery === true || capability?.explicitDelivery === true))
          throw new Error('Обновлённый серверный маршрут ещё не активен. Сообщение не отправлено.');
        const parts=splitOperatorChatMessage(text,nick);
        let confirmed=0;
        for (const part of parts) {
          result.textContent=`Отправка части ${confirmed+1} из ${parts.length}…`;
          try {
            const response=await sendOperatorChatRequest({...dispatchBody,message:part});
            if (response?.ok!==true || response?.data?.ok===false || response?.data?.data?.ok===false)
              throw new Error('Сервер не подтвердил отправку.');
          } catch (error) {
            throw new Error(`Подтверждено частей: ${confirmed} из ${parts.length}. Отправка остановлена на части ${confirmed+1}; её результат может быть неизвестен. Автоповтора нет. Проверьте чат перед повторной отправкой. ${error.message||''}`);
          }
          confirmed++;
          if (confirmed<parts.length) await new Promise(resolve=>setTimeout(resolve,500));
        }
        if (clean(message.value)===text) message.value='';
        return {ok:true,message:`Сервер подтвердил отправку: ${confirmed} из ${parts.length}.`};
      });
    } finally {pending=false;sync();}
  },true);
  sync();
})();

(() => {
  'use strict';
  const frame = document.getElementById('mapFrame');
  const markers = document.getElementById('mapMarkers');
  const ids = ['layerPlayers', 'layerVehicles', 'layerChests', 'layerFlags', 'layerTrails'];
  const storageKey = 'nedjin.map.layers.v1';
  let stored = {};
  try { stored = JSON.parse(localStorage.getItem(storageKey) || '{}') || {}; } catch (_) {}
  for (const id of ids) {
    const checkbox = document.getElementById(id);
    if (!checkbox) continue;
    checkbox.checked = typeof stored[id] === 'boolean' ? stored[id] : id === 'layerPlayers';
    checkbox.addEventListener('change', () => {
      const values = Object.fromEntries(ids.map(key => [key, !!document.getElementById(key)?.checked]));
      try { localStorage.setItem(storageKey, JSON.stringify(values)); } catch (_) {}
    });
  }
  if (typeof renderMap === 'function') renderMap();
  if (!frame || !markers) return;
  // Prefer the existing 4x4 pyramid on retina displays and normal zoom too.
  if (typeof MAP_TILE_LEVELS !== 'undefined') {
    MAP_TILE_LEVELS[0] = {minZoom:0,level:4,columns:4};
    if (typeof renderMapTiles === 'function') renderMapTiles();
  } else {
    // Older packaged panel: same tile source/projection, base image on failure.
    const image = document.getElementById('mapImage');
    const layer = document.createElement('div');
    layer.className = 'operator-map-tiles';layer.hidden=true;
    image?.after(layer);
    let requested = false;
    function syncTiles() {
      if (!image) return;
      layer.style.transform=image.style.transform;
      if (requested || !frame.clientWidth) return;
      let source;
      try {source=new URL(image.src);} catch (_) {return;}
      if (!['scum-map.com','www.scum-map.com'].includes(source.hostname) || source.protocol!=='https:') return;
      requested=true;
      let loaded=0,failed=false;
      const timer=setTimeout(() => {failed=true;layer.hidden=true;},10000);
      for(let y=0;y<4;y++) for(let x=0;x<4;x++) {
        const tile=document.createElement('img');tile.alt='';tile.draggable=false;tile.decoding='async';
        tile.onload=()=>{loaded++;if(loaded===16){clearTimeout(timer);if(!failed)layer.hidden=false;}};
        tile.onerror=()=>{failed=true;clearTimeout(timer);layer.hidden=true;};
        tile.src=`https://cdn.scum-map.com/tiles/scum/island/v50.0.2025.06.17-scum-1.0/regular/4/${x}_${y}.webp`;
        layer.append(tile);
      }
    }
    if(image)new MutationObserver(syncTiles).observe(image,{attributes:true,attributeFilter:['src','style']});
    if(typeof ResizeObserver!=='undefined')new ResizeObserver(syncTiles).observe(frame);
    syncTiles();
  }

  const touchButton = document.createElement('button');
  touchButton.type = 'button';
  touchButton.id = 'mapTouchMode';
  touchButton.className = 'btn map-touch-mode';
  touchButton.textContent = 'Двигать карту';
  touchButton.setAttribute('aria-pressed', 'false');
  document.getElementById('mapReset')?.parentElement.append(touchButton);
  touchButton.addEventListener('click', () => {
    const enabled = frame.classList.toggle('touch-map-active');
    touchButton.setAttribute('aria-pressed', String(enabled));
    touchButton.textContent = enabled ? 'Прокручивать страницу' : 'Двигать карту';
  });
  // Let the browser own one-finger page scrolling until map interaction is selected.
  // stopImmediatePropagation prevents the legacy map handler from capturing it;
  // no preventDefault, so normal touch scrolling and taps are preserved.
  for (const type of ['pointerdown', 'pointermove']) frame.addEventListener(type, event => {
    if (event.pointerType === 'touch' && !frame.classList.contains('touch-map-active') && document.fullscreenElement !== frame) {
      event.stopImmediatePropagation();
    }
  }, {capture: true, passive: true});
  const hint = document.querySelector('#page-map .page-head p');
  if (hint) hint.textContent = 'Игроки видны сразу. Остальные слои включаются справа. На телефоне: «Двигать карту» для перемещения.';

  // Current workspace owns marker presentation; legacy collision layout is
  // needed only by older app bundles without the anchored selection card.
  if (typeof positionMapSelection === 'function') {
    if (hint) hint.textContent = 'Колёсико — приблизить, перетаскивание — переместить. Наведите на метку, чтобы увидеть имя; нажмите, чтобы открыть карточку.';
    return;
  }

  const palette = ['#77e6ff', '#ffd477', '#d6adff', '#89efb4', '#ffacc9', '#a9c5ff', '#ffb88a', '#e8ed8c'];
  let scheduled = false;
  function arrange() {
    scheduled = false;
    if (!frame.clientWidth || !frame.clientHeight) return;
    let scale = 1;
    try { scale = new DOMMatrixReadOnly(getComputedStyle(markers).transform).a || 1; } catch (_) {}
    markers.style.setProperty('--map-marker-scale', String(1 / Math.max(.1, Math.abs(scale))));
    const used = [];
    const bounds = frame.getBoundingClientRect();
    const players = [...markers.querySelectorAll('.map-marker-wrap.player')].slice(0, 128);
    for (const wrap of players) {
      const label = wrap.querySelector('.map-marker-label');
      if (!label) continue;
      const identity = wrap.dataset.steam || wrap.dataset.name || label.textContent;
      let hash = 0;
      for (const char of identity) hash = ((hash * 31) + char.charCodeAt(0)) >>> 0;
      wrap.style.setProperty('--player-color', palette[hash % palette.length]);
      label.style.setProperty('--label-dx', '0px');
      label.style.setProperty('--label-dy', '0px');
      const rect = label.getBoundingClientRect();
      if (rect.right < bounds.left || rect.left > bounds.right || rect.bottom < bounds.top || rect.top > bounds.bottom) continue;
      const offsets = [[0,0],[0,-27],[0,44],[0,-54],[0,71],[110,0],[-110,0],[110,-27],[-110,-27]];
      let selected = null, best = Infinity;
      for (const [dx, dy] of offsets) {
        const r = {left:rect.left+dx,right:rect.right+dx,top:rect.top+dy,bottom:rect.bottom+dy};
        const outside = Math.max(0,bounds.left-r.left)+Math.max(0,r.right-bounds.right)+Math.max(0,bounds.top-r.top)+Math.max(0,r.bottom-bounds.bottom);
        let overlap = 0;
        for (const prior of used) overlap += Math.max(0,Math.min(r.right,prior.right)-Math.max(r.left,prior.left)+4) * Math.max(0,Math.min(r.bottom,prior.bottom)-Math.max(r.top,prior.top)+3);
        const score = outside * 1000 + overlap;
        if (score < best) {best=score;selected={dx,dy,r};}
        if (score === 0) break;
      }
      label.style.setProperty('--label-dx', `${selected.dx}px`);
      label.style.setProperty('--label-dy', `${selected.dy}px`);
      let link=wrap.querySelector('.map-label-link');
      if(!link){link=document.createElement('span');link.className='map-label-link';link.setAttribute('aria-hidden','true');wrap.prepend(link);}
      const point=wrap.querySelector('.marker')?.getBoundingClientRect();
      if(point){
        const dx=(selected.r.left+selected.r.right-point.left-point.right)/2;
        const dy=(selected.r.top+selected.r.bottom-point.top-point.bottom)/2;
        link.style.width=`${Math.max(0,Math.hypot(dx,dy)-12)}px`;
        link.style.transform=`rotate(${Math.atan2(dy,dx)}rad)`;
      }
      used.push(selected.r);
    }
  }
  function schedule() { if (!scheduled) {scheduled=true;requestAnimationFrame(arrange);} }
  new MutationObserver(schedule).observe(markers, {childList:true});
  // Only transform changes matter; our own CSS variable write must not loop.
  let lastTransform = '';
  new MutationObserver(() => {if(markers.style.transform !== lastTransform){lastTransform=markers.style.transform;schedule();}})
    .observe(markers, {attributes:true,attributeFilter:['style']});
  if (typeof ResizeObserver !== 'undefined') new ResizeObserver(schedule).observe(frame);
  schedule();
})();
