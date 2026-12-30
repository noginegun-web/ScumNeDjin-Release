/* The picker writes the original field. Its owner still validates, saves or grants. */
(() => {
  'use strict';
  if (window.MidwayGameCatalog || !window.HTMLDialogElement) return;
  const fields = new WeakMap();
  const lists = { itemCatalog:'item', vehicleCatalog:'vehicle', skillCatalog:'skill', characterPackCatalog:'pack' };
  const candidates = [
    'input[list]', 'input[data-module-item-id]', 'input[data-rule-item-field="ItemId"]',
    'input[data-array-field]', 'textarea[data-array-field]', 'input[data-simple-setting-path]',
    'input[data-config-path]', 'select#rentalVehicle', 'select[data-ah-key="Animal"]',
    'select[data-array-field="WorldEventClass" i]'
  ].join(',');
  const excluded = [
    '#page-economy', '[data-player-pane="economy"]', '[data-world-pane="economy"]',
    '[data-world-panel="economy"]', '[id*="economy" i]', '[class*="economy" i]',
    '[data-module-key="economy"]', '.vehicle-tax', '#mw-game-catalog'
  ].join(',');
  const languages = ['ru', 'en', 'de', 'es', 'fr', 'pt'];
  const words = {
    extra:'Скрытые игрой|Game-hidden items|Im Spiel verborgen|Ocultos en el juego|Masqués par le jeu|Ocultos no jogo',
    restricted:'Скрыто от админ-команд|Hidden from admin commands|Für Adminbefehle verborgen|Oculto para comandos de admin|Masqué des commandes admin|Oculto para comandos de admin',
    removed:'Этого ID нет в списке выдачи. Уточните название или ID.|This ID is not in the grant list. Check the name or ID.|Diese ID ist nicht in der Ausgabeliste.|Este ID no figura en la lista de entrega.|Cet ID ne figure pas dans la liste de distribution.|Este ID não está na lista de entrega.',
    open:'Каталог|Catalog|Katalog|Catálogo|Catalogue|Catálogo',
    recipe:'Рецепт постройки|Building recipe|Bauplan|Receta de construcción|Plan de construction|Receita de construção',
    ingredient:'Ингредиент|Ingredient|Zutat|Ingrediente|Ingrédient|Ingrediente',
    product:'Результат крафта|Crafting result|Herstellungsergebnis|Resultado de fabricación|Résultat de fabrication|Resultado da fabricação',
    disassemble:'Оружие для разборки|Weapon to disassemble|Waffe zum Zerlegen|Arma para desmontar|Arme à démonter|Arma para desmontar',
    round:'Боеприпас для снаряда|Associated ammunition|Zugehörige Munition|Munición asociada|Munition associée|Munição associada',
    socket:'Совместимые предметы|Compatible items|Kompatible Gegenstände|Objetos compatibles|Objets compatibles|Itens compatíveis',
    variants:'Вариантов|Variants|Varianten|Variantes|Variantes|Variantes',
    item:'Предметы|Items|Gegenstände|Objetos|Objets|Itens',
    vehicle:'Транспорт|Vehicles|Fahrzeuge|Vehículos|Véhicules|Veículos',
    skill:'Навыки|Skills|Fertigkeiten|Habilidades|Compétences|Habilidades',
    pack:'Наборы персонажа|Character packs|Charakterpakete|Paquetes de personaje|Packs de personnage|Pacotes de personagem',
    set:'Наборы предметов|Item sets|Gegenstandssets|Conjuntos|Lots|Conjuntos',
    point:'Группы точек|Point groups|Punktgruppen|Grupos de puntos|Groupes de points|Grupos de pontos',
    animal:'Животные|Animals|Tiere|Animales|Animaux|Animais',
    event:'События|Events|Ereignisse|Eventos|Événements|Eventos',
    all:'Все категории|All categories|Alle Kategorien|Todas las categorías|Toutes les catégories|Todas as categorias',
    search:'Поиск по названию или ID|Search by name or ID|Name oder ID suchen|Buscar por nombre o ID|Rechercher par nom ou ID|Buscar por nome ou ID',
    close:'Закрыть|Close|Schließen|Cerrar|Fermer|Fechar',
    back:'Назад|Previous|Zurück|Anterior|Précédent|Anterior',
    more:'Далее|Next|Weiter|Siguiente|Suivant|Próxima',
    reset:'Сбросить фильтры|Reset filters|Filter zurücksetzen|Borrar filtros|Réinitialiser|Limpar filtros',
    wait:'Загрузка…|Loading…|Lädt…|Cargando…|Chargement…|Carregando…',
    empty:'Ничего не найдено|No matches|Keine Treffer|Sin resultados|Aucun résultat|Nenhum resultado',
    unavailable:'Список пуст или недоступен|List empty or unavailable|Liste leer oder nicht verfügbar|Lista vacía o no disponible|Liste vide ou indisponible|Lista vazia ou indisponível',
    missing:'Нет иконки|No icon|Kein Symbol|Sin icono|Sans icône|Sem ícone',
    found:'Найдено|Results|Ergebnisse|Resultados|Résultats|Resultados',
  };
  function lang() {
    return Math.max(0, languages.indexOf((window.SCUMNEDI18n?.language || document.documentElement.lang || 'ru').split('-')[0]));
  }
  const t = key => words[key].split('|')[lang()];
  const categories = {
    'Weapons':'Оружие', 'Ammo':'Боеприпасы', 'Ammunition':'Боеприпасы', 'Magazines':'Магазины',
    'Weapon Attachments':'Обвесы', 'Weapon Blueprints':'Чертежи оружия', 'Explosives':'Взрывчатка',
    'Medical':'Медицина', 'Food':'Еда и напитки', 'Food & Drinks':'Еда и напитки',
    'Clothing':'Одежда и экипировка', 'Clothing & Gear':'Одежда и экипировка', 'Equipment':'Снаряжение',
    'Tools & Crafting':'Инструменты и крафт', 'Vehicle Parts':'Детали транспорта',
    'Crafting Ingredients':'Ингредиенты', 'Crafting Recipes':'Рецепты', 'Farming & Fishing':'Земледелие и рыбалка',
    'Base Building':'Строительство', 'Buildables':'Строительство', 'Building':'Строительство',
    'Storage & Locks':'Хранение и замки', 'Admin Helper Items':'Прочие предметы', 'Other Assets':'Другие объекты',
    'Other Verified Spawn':'Другие предметы', 'Pak Dump':'Игровые классы',
    'Cars':'Автомобили', 'Quads & ATVs':'Квадроциклы', 'Motorcycles':'Мотоциклы', 'Bicycles':'Велосипеды',
    'Boats':'Водный транспорт', 'Aircraft':'Авиация', 'Utility':'Спецтехника', 'Combat':'Боевые навыки',
    'Physical':'Физические навыки', 'Support':'Вспомогательные навыки', 'Repair':'Ремонт', 'Holidays':'Праздники'
  };
  const keywords = [
    [/apple\b/i,'яблоко'], [/bandage/i,'бинт повязка'], [/medkit|first aid/i,'аптечка'],
    [/backpack/i,'рюкзак'], [/jacket/i,'куртка'], [/helmet/i,'шлем'], [/vest/i,'жилет'],
    [/water/i,'вода'], [/goulash/i,'гуляш консервы'], [/ammo|cal |gauge/i,'патроны'],
    [/rifle/i,'винтовка'], [/weapon ak/i,'автомат ак калашников'], [/knife/i,'нож'],
    [/repair kit/i,'ремкомплект набор ремонта'], [/car repair/i,'автомобиль машина'],
    [/aeroplane|kinglet/i,'самолёт'], [/rager/i,'рейджер пикап'], [/laika/i,'лайка'],
    [/christmas/i,'рождество новый год'], [/ball /i,'шар']
  ];
  const clean = s => String(s ?? '').toLowerCase().replace(/ё/g,'е').replace(/[\s_./-]+/g,' ').trim();
  const prefix = '/panel-assets/';
  const resources = new Map();
  async function asset(file) {
    if (!resources.has(file)) {
      const url = prefix + file + '.json';
      const loading = typeof fetchCachedJsonAsset === 'function' ? fetchCachedJsonAsset(url)
        : fetch(url).then(r => r.ok ? r.json() : null);
      resources.set(file, loading.catch(() => null));
    }
    const result = await resources.get(file);
    if (!result) resources.delete(file);
    return result;
  }

  // Filter options only. Never rewrite a saved ID or the source catalogs.
  let visibility;
  async function loadVisibility() {
    if (visibility) return true;
    const file = 'game-catalog-visibility';
    const data = await asset(file);
    const sets = ['items','vehicles','hidden'];
    if (data?.hiddenVehicles !== undefined) sets.push('hiddenVehicles');
    if (data?.version !== 1 || !sets.every(k =>
      Array.isArray(data[k]) && data[k].every(id => typeof id === 'string' && id.length))) {
      resources.delete(file);
      return false;
    }
    visibility = {item:new Set(data.items), vehicle:new Set(data.vehicles),
      hidden:{item:new Set(data.hidden), vehicle:new Set(data.hiddenVehicles || [])}};
    return true;
  }
  function selectable(kind, rows, includeHidden = false) {
    if (!['item','vehicle'].includes(kind)) return rows;
    if (!visibility) return [];
    const seen = new Set();
    return rows.filter(row => {
      const id = String(typeof row === 'string' ? row :
        row.itemId || row.vehicleId || row.assetName || row.AssetName || row.id || '').toLowerCase();
      if (!id || seen.has(id) || visibility[kind].has(id)) return false;
      if (!includeHidden && visibility.hidden[kind].has(id)) return false;
      seen.add(id);
      return true;
    });
  }
  // Match inventory texture references and explicit aliases. Never guess shapes from a name.
  const thumbnail = (index, id) => {
    const hash = index?.[id.toLowerCase()];
    return /^[a-f0-9]{64}$/.test(hash) ? '/assets/island/market-icons/' + hash + '.png' : '';
  };
  // Old icon aliases pointed six string tables at clothing and these
  // two sidecar parts at a sportbike body. A genuine pack link wins.
  const incorrectAliases = new Set([
    'st_crafting', 'st_jeans', 'st_raincoat', 'st_vo_danny_trejo', 'st_vo_luis_moncada',
    'st_vo_trader_doctor', 'sidecarbike_sidecar_chassis_item', 'sidecarbike_sidecar_shell_item'
  ]);
  // Only accept content hashes. Pack paths and rendered HTML never come from the index.
  function nativeArt(index, id) {
    const record = index?.[id.toLowerCase()];
    if (!Array.isArray(record) || record.length < 3 || record.length > 6) return null;
    const [role, count, ...digests] = record;
    if (!Number.isInteger(count) || count < 1 ||
        !digests.every(hash => /^(site-)?[0-9a-f]{64}$/.test(hash))) return null;
    const urls = digests.map(hash => hash.startsWith('site-') ?
      '/assets/island/market-icons/' + hash.slice(5) + '.png' :
      prefix + 'assets/catalog-native/' + hash + '.png');
    return { urls, role, count };
  }
  async function vehicleLookup() {
    const [existing, native] = await Promise.all([asset('game-catalog-icons'), asset('game-catalog-native')]);
    return id => nativeArt(native, id) || thumbnail(existing, id) || vehicleArt(id);
  }
  let iconFor;
  async function itemArt() {
    if (iconFor) return iconFor;
    const [manifest, grid, overrides, index, native] = await Promise.all(
      ['item-icons-manifest', 'item-grid-metadata', 'item-icon-overrides', 'game-catalog-icons', 'game-catalog-native'].map(asset));
    const lowerMap = obj => new Map(Object.entries(obj || {}).map(([k,v]) => [k.toLowerCase(),v]));
    const icons = lowerMap(manifest?.icons);
    const aliases = lowerMap(manifest?.aliases);
    const inventory = lowerMap(grid?.items);
    const extras = new Map();
    for (const [id, info] of Object.entries(overrides?.icons || {})) {
      for (const name of [id, ...(info.aliases || [])]) extras.set(name.toLowerCase(), info.url);
    }
    function lookup(id) {
      const key = id.toLowerCase();
      const original = nativeArt(native, id);
      if (original) return original;
      if (incorrectAliases.has(key)) return '';
      const existing = thumbnail(index, id);
      if (existing) return existing;
      const ref = inventory.get(key)?.icon?.toLowerCase() || '';
      const url = icons.get(ref) || icons.get(ref.split('.').pop()) ||
        icons.get(aliases.get(key)?.toLowerCase()) || icons.get(key) || extras.get(key);
      return /^\/assets\/scum-items\/[\w/-]+\.(png|webp|jpg)$/i.test(url) ? '/panel-assets' + url : '';
    }
    if (manifest && grid && overrides && index && native) iconFor = lookup;
    return lookup;
  }
  function vehicleArt(id) {
    const model = window.ScumVehicleIcons?.resolve(id);
    return model && (model.gameCrop || (model.image && !model.illustrated)) ? model : null;
  }
  const make = (tag, cls, text) => {
    const el = document.createElement(tag);
    if (cls) el.className = cls;
    if (text != null) el.textContent = text;
    return el;
  };
  function picture(row) {
    const box = make('span','mgc-art');
    const missing = () => box.replaceChildren(make('small','',t('missing')));
    if (!row.art) missing();
    else if (row.art.urls) {
      if (row.art.urls.length > 1) box.classList.add('mgc-variants');
      for (const url of row.art.urls) {
        const img = make('img');
        img.alt = '';
        img.decoding = 'async';
        img.addEventListener('error', () => {
          img.remove();
          if (!box.childElementCount) missing();
        }, {once:true});
        img.src = url;
        box.append(img);
      }
    }
    else if (row.art.gameCrop) {
      const template = document.createElement('template');
      template.innerHTML = window.ScumVehicleIcons.html(row.id);
      const thumb = template.content.querySelector('svg.vehicle-thumbnail');
      const image = thumb.querySelector('image');
      image.setAttribute('href', prefix + 'assets/vehicle-game/midway-shop-transport.webp');
      image.addEventListener('error', missing, { once:true });
      box.append(thumb);
    } else {
      const image = make('img');
      image.alt = '';
      image.decoding = 'async';
      image.addEventListener('error', missing, { once:true });
      image.src = typeof row.art === 'string' ? row.art :
        prefix + 'assets/' + (row.art.gameAsset ? 'vehicle-game/' : 'scum-items/adminhelper/') + row.art.image;
      box.append(image);
    }
    return box;
  }
  function gameRow(entry, kind, art) {
    const id = String(entry.itemId || entry.vehicleId || entry.assetName || entry.AssetName || entry.runtimeId || entry.id || '');
    let category = entry.category || '';
    if (/^christmas_/i.test(id)) category = 'Holidays';
    if (/_repair_kit$/i.test(id)) category = 'Repair';
    let name = entry.name || entry.displayName || entry.DisplayName || id.replaceAll('_',' ');
    if (/^ci_group_/i.test(id) && typeof name === 'string') {
      name = name.replace(/^Group\s+([а-яёa-z])/i, (_, first) => first.toUpperCase());
    }
    const midwayVehicle = kind === 'vehicle' && Array.isArray(entry.tags) && entry.tags.includes('MIDWAY');
    return { id, name, category, midwayVehicle, art: art(id),
      aliases: [entry.runtimeId,entry.alias,entry.aliases,entry.tags,entry.searchText].join(' ') };
  }
  const panelState = () => typeof state === 'object' ? state : {};
  function options(field) {
    return Array.from(field.options).filter(opt => opt.value && !opt.matches(':disabled'))
      .map(opt => ({id:opt.value,name:opt.label,category:opt.closest('optgroup')?.label}));
  }
  async function choices(field, info) {
    const { kind, allowed } = info;
    const current = panelState();
    if (field.tagName === 'SELECT' && kind !== 'vehicle') {
      return options(field);
    }
    if (kind === 'skill') {
      const skills = typeof mergeSkillCatalog === 'function' ? mergeSkillCatalog(current.skillCatalog) : current.skillCatalog || [];
      const all = field.id === 'wargmSkill' || field.closest('[data-array-key="Rules" i]') ? 'AllSkills' : 'allskills';
      return [{id:all, name:document.querySelector('#skillCatalog option[value="'+all+'"]')?.label || all},
        ...skills.map(s => ({id:s.key || s.skill || s.name,name:s.name,category:s.category}))];
    }
    if (kind === 'pack') return characterPackOptions().map(p => ({id:p.value,name:p.label}));
    if (kind === 'point' || kind === 'set') {
      const draft = current.moduleDraft || {};
      const rows = kind === 'set' ? draft.ItemSets || draft.itemSets : draft.Points || draft.points;
      return (rows || []).map(x => ({ id:kind === 'set' ? x.Name || x.name : x.Group || x.group }));
    }
    const key = kind === 'item' ? 'items' : 'vehicles';
    const file = kind === 'item' ? 'spawnable-items-lite' : 'spawnable-vehicles';
    const [data, art] = await Promise.all([
      current[key]?.length ? current[key] : asset(file), kind === 'item' ? itemArt() : vehicleLookup()
    ]);
    let raw = Array.isArray(data) ? data : data?.[key];
    if (!raw?.length && kind === 'item') raw = (await asset('spawnable-items'))?.items;
    const rows = (raw || []).map(x => gameRow(x, kind, art));
    if (info.append === 'ids' && typeof lootExactItemId === 'function') return rows.filter(r => lootExactItemId(r.id));
    if (!allowed && field.tagName !== 'SELECT') return rows;
    const byId = new Map(rows.map(x => [x.id.toLowerCase(),x]));
    const restricted = allowed ? allowed.map(id => ({id})) : options(field);
    return restricted.map(r => {
      const match = byId.get(r.id.toLowerCase()) || gameRow({id:r.id}, kind, art);
      return {...match,id:r.id,name:r.name || match.name,category:r.category || match.category};
    });
  }

  const glyph = '<svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.5"><rect x="1.5" y="1.5" width="5" height="5" rx="1"/><rect x="9.5" y="1.5" width="5" height="5" rx="1"/><rect x="1.5" y="9.5" width="5" height="5" rx="1"/><rect x="9.5" y="9.5" width="5" height="5" rx="1"/></svg>';
  const modal = make('dialog');
  modal.id = 'mw-game-catalog';
  modal.dataset.i18nSkip = '';
  modal.setAttribute('aria-labelledby','mgc-title');
  modal.innerHTML = `<div class="mgc-shell">
    <div class="mgc-top">${glyph}<h2 id="mgc-title"></h2><button type="button" class="mgc-close">×</button></div>
    <div class="mgc-tools">
      <div class="mgc-query"><svg width="18" height="18" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><circle cx="8" cy="8" r="6"/><path d="m13 13 5 5"/></svg>
        <input type="search" autocomplete="off" spellcheck="false" autofocus></div>
      <select></select>
    </div>
    <div class="mgc-status"><span role="status"></span><button type="button" class="mgc-reset"></button></div>
    <div class="mgc-list"></div>
    <div class="mgc-bottom"><label><input type="checkbox"><span></span></label>
      <div class="mgc-pager"><button type="button">‹</button><span></span><button type="button">›</button></div>
    </div></div>`;
  const get = selector => modal.querySelector(selector);
  const query = get('input[type="search"]'), category = get('select'), grid = get('.mgc-list');
  const extra = get('input[type="checkbox"]'), count = get('[role=status]');
  const back = get('.mgc-pager button'), more = get('.mgc-pager button:last-child');
  const pageSize = 36;
  let active;
  function showPage(offset) {
    const { rows, field, info } = active;
    if (active.includeHidden !== extra.checked) {
      active.includeHidden = extra.checked;
      for (const opt of category.options) {
        if (!opt.value) continue;
        const group = active.groups.get(opt.value);
        opt.textContent = opt.value + ' (' + (extra.checked ? group.all : group.visible) + ')';
      }
    }
    const tokens = clean(query.value).split(' ').filter(Boolean);
    const exact = query.value.trim().toLowerCase();
    const removed = visibility?.[info.kind]?.has(exact);
    const matches = removed ? [] : rows.filter(r => (!category.value || r.filters.includes(category.value)) &&
      (extra.checked || !r.additional) && tokens.every(term => r.search.includes(term)));
    if (exact) {
      const first = matches.findIndex(r => r.id.toLowerCase() === exact);
      if (first > 0) matches.unshift(matches.splice(first,1)[0]);
    }
    const last = Math.max(0, Math.ceil(matches.length/pageSize) - 1);
    const page = active.page = Math.min(Math.max(0, offset),last);
    back.disabled = page === 0;
    more.disabled = page === last;
    get('.mgc-pager span').textContent = (page + 1) + ' / ' + (last + 1);
    get('.mgc-reset').hidden = !(query.value || category.value || extra.checked);
    count.textContent = t('found') + ' · ' + matches.length.toLocaleString();
    const frag = document.createDocumentFragment();
    if (!matches.length) frag.append(make('p','mgc-empty', t(removed ? 'removed' : rows.length ? 'empty' : 'unavailable')));
    for (const row of matches.slice(page*pageSize, (page+1)*pageSize)) {
      const card = make('button','mgc-card');
      card.type = 'button';
      card.dataset.gameId = row.id;
      card.title = [row.name, row.id, row.group].filter(Boolean).join('\n');
      if (field.value === row.id) card.setAttribute('aria-current','true');
      if (info.kind === 'item' || info.kind === 'vehicle') card.append(picture(row));
      const text = make('span','mgc-text');
      text.append(make('strong','',row.name || row.id));
      // Some launcher classes have long sorting prefixes. Preserve the exact value and title.
      if (row.id !== row.name) text.append(make('code','',row.id.replace(/^(?:z{12,}|[\uFFFE\uFFFD]+)/,'…')));
      if (row.group || row.additional) {
        const detail = row.art?.count > 1 ? ' · ' + t('variants') + ' ' + row.art.count : '';
        text.append(make('small','',[row.group, row.additional && t('restricted')].filter(Boolean).join(' · ') + detail));
      }
      card.append(text);
      frag.append(card);
    }
    grid.replaceChildren(frag);
    grid.scrollTop = 0;
  }
  function prepare(raw, info) {
    const ids = new Set(), rows = [], groups = new Map();
    for (const r of raw) {
      if (!r.id || ids.has(r.id)) continue;
      ids.add(r.id);
      r.group = (!lang() && categories[r.category]) || r.category || '';
      // These classes reference another object. Name the relationship in
      // the picker so a projectile or a mount isn't presented as a weapon.
      if (['recipe','ingredient','product','disassemble','round','socket'].includes(r.art?.role))
        r.group = t(r.art.role);
      const base = clean([r.id, r.name, r.aliases, r.category, r.group].join(' '));
      const terms = keywords.filter(([pattern]) => pattern.test(base)).map(([,s]) => s);
      r.search = base + ' ' + clean(terms.join(' '));
      r.additional = visibility?.hidden[info.kind]?.has(r.id.toLowerCase()) || false;
      // Keep the specific label on the card. The MIDWAY filter also covers its item subgroups.
      r.filters = r.group ? [r.group] : [];
      const midwayItem = info.kind === 'item' && (r.category === 'MIDWAY' || r.category?.startsWith('MIDWAY · '));
      if ((midwayItem || r.midwayVehicle) && r.group !== 'MIDWAY') r.filters.push('MIDWAY');
      for (const group of r.filters) {
        if (!groups.has(group)) groups.set(group, {visible:0, all:0});
        groups.get(group).all++;
        if (!r.additional) groups.get(group).visible++;
      }
      rows.push(r);
    }
    rows.sort((a,b) => Number(a.additional) - Number(b.additional) || Number(Boolean(b.art)) - Number(Boolean(a.art)));
    active.groups = groups;
    active.includeHidden = extra.checked;
    category.replaceChildren(new Option(t('all'), ''));
    for (const group of [...groups.keys()].sort((a,b) => a.localeCompare(b))) {
      category.add(new Option(group + ' (' + groups.get(group).visible + ')',group));
    }
    category.hidden = !groups.size;
    extra.closest('label').hidden = !rows.some(r => r.additional);
    return rows;
  }
  function available(field) {
    return field.isConnected && !field.matches(':disabled') && !field.readOnly && !field.closest(excluded);
  }
  function valid(task) {
    return active === task && available(task.field) &&
      (task.player === undefined || task.player === panelState().playerCardIdentity) &&
      (!task.context || moduleReadContextMatches(task.context)) && task.field.value === task.original;
  }
  function dismiss() {
    active = null;
    modal.close();
    grid.replaceChildren();
  }
  async function open(field, info, search) {
    if (!available(field) || modal.open) return;
    const task = active = { field, info, original:field.value, page:0, rows:[],
      player:field.closest('#playerActionCard') ? panelState().playerCardIdentity : undefined,
      context:typeof moduleReadContext === 'function' ? moduleReadContext() : null };
    get('#mgc-title').textContent = t(info.kind);
    get('.mgc-close').setAttribute('aria-label',t('close'));
    get('.mgc-reset').textContent = t('reset');
    get('.mgc-reset').hidden = true;
    back.setAttribute('aria-label',t('back'));
    more.setAttribute('aria-label',t('more'));
    get('.mgc-pager span').textContent = '';
    back.disabled = more.disabled = true;
    get('.mgc-bottom label span').textContent = t('extra');
    extra.closest('label').hidden = true;
    extra.checked = false;
    category.setAttribute('aria-label',t('all'));
    category.replaceChildren(new Option(t('all'),''));
    category.hidden = false;
    count.textContent = t('wait');
    query.setAttribute('aria-label',t('search'));
    query.placeholder = t('search');
    query.value = search;
    if (!modal.isConnected) document.body.append(modal);
    modal.showModal();
    query.focus();
    query.select();
    const needsPolicy = ['item','vehicle'].includes(info.kind);
    const [raw, loaded] = await Promise.all([
      choices(field, info).catch(() => []), needsPolicy ? loadVisibility() : true
    ]);
    if (active !== task) return;
    if (!valid(task)) return dismiss();
    const rows = loaded ? selectable(info.kind, raw, true) : [];
    task.rows = prepare(rows, info);
    showPage(0);
  }
  function choose(id) {
    const task = active;
    if (!task || !valid(task)) return dismiss();
    const { field, info } = task;
    const row = task.rows.find(r => r.id === id);
    if (!row || (field.tagName === 'SELECT' && !options(field).some(r => r.id === id))) return dismiss();
    let value = row.id;
    if (info.append) {
      const original = field.value.trimEnd();
      if (info.append === 'ids') {
        const ids = new Set(original.split(/[,;\r\n]+/).map(x => x.trim().toLowerCase()).filter(Boolean));
        if (ids.size >= 256 || ids.has(value.toLowerCase())) return dismiss();
        value = original ? original + '\n' + value : value;
        if (value.length > 32768) return dismiss();
      } else {
        value = original + (original && !original.endsWith(';') ? ';' : '') + value + '|1';
      }
    }
    dismiss();
    if (!available(field)) return;
    field.value = value;
    field.dispatchEvent(new Event('input',{bubbles:true}));
    if (field.isConnected) field.dispatchEvent(new Event('change',{bubbles:true}));
    if (field.isConnected) field.focus({preventScroll:true});
  }
  modal.addEventListener('cancel', e => { e.preventDefault(); dismiss(); });
  modal.addEventListener('click', e => {
    e.stopPropagation();
    if (e.target === modal || e.target.closest('.mgc-close')) return dismiss();
    const button = e.target.closest('[data-game-id]');
    if (button) choose(button.dataset.gameId);
  });
  modal.addEventListener('keydown', e => {
    e.stopPropagation();
    if (e.key === 'Escape') { e.preventDefault(); dismiss(); return; }
    if (e.isComposing) return;
    const first = grid.querySelector('button');
    if (e.target === query && first && ['Enter','ArrowDown'].includes(e.key)) {
      e.preventDefault();
      if (e.key === 'Enter') first.click();
      else first.focus();
    }
    if (e.target.closest('.mgc-card') && e.key.startsWith('Arrow')) {
      e.preventDefault();
      const columns = getComputedStyle(grid).gridTemplateColumns.split(' ').length;
      const delta = {ArrowLeft:-1,ArrowRight:1,ArrowUp:-columns,ArrowDown:columns}[e.key];
      const index = Array.prototype.indexOf.call(grid.children,e.target) + delta;
      if (index < 0) query.focus();
      else grid.children[index]?.focus();
    }
  });
  for (const event of ['input','change']) modal.addEventListener(event,e => e.stopPropagation());
  query.addEventListener('input', () => {
    showPage(0);
  });
  category.addEventListener('change', () => showPage(0));
  extra.addEventListener('change', () => showPage(0));
  get('.mgc-reset').addEventListener('click', () => {
    query.value = category.value = '';
    extra.checked = false;
    showPage(0);
    query.focus();
  });
  back.addEventListener('click', () => showPage(active.page-1));
  more.addEventListener('click', () => showPage(active.page+1));

  function detect(field) {
    if (field.type === 'hidden' || field.type === 'number' || field.type === 'checkbox') return;
    if (field.matches('#rentalVehicle')) return {kind:'vehicle'};
    if (field.matches('[data-ah-key="Animal"]')) return {kind:'animal'};
    if (field.hasAttribute('data-module-item-id')) {
      const picker = field.closest('[data-module-item-picker]');
      return { kind:picker?.dataset.moduleItemPicker === 'vehicle' ? 'vehicle' : 'item' };
    }
    const list = field.getAttribute('list');
    if (Object.hasOwn(lists,list)) return {kind:lists[list]};
    const name = (field.dataset.arrayField || field.dataset.ruleItemField || field.dataset.simpleSettingPath ||
      field.dataset.configPath || '').split('.').pop().toLowerCase();
    if (field.tagName === 'TEXTAREA') {
      if (name === 'itemidstext') return {kind:'item',append:'ids'};
      if (name === 'itemstext' && /^itemsets$/i.test(field.dataset.arrayKey)) return {kind:'item',append:'stacks'};
      return;
    }
    if (/^(target|source|result|requiredcost)?itemid$/.test(name)) return {kind:'item'};
    if (/^(assetname|vehicleasset|vehicleassetname)$/.test(name)) return {kind:'vehicle'};
    if (/^skill(name)?$/.test(name)) return {kind:'skill'};
    if (name === 'itemset') return {kind:'set'};
    if (name === 'pointgroup') return {kind:'point'};
    if (name === 'worldeventclass' && field.tagName === 'SELECT') return {kind:'event'};
  }
  function bind(field, info) {
    if (field.closest(excluded)) return;
    const previous = fields.get(field);
    if (previous) {
      if (field.parentNode !== previous.container && field.isConnected) {
        field.before(previous.container);
        previous.container.insertBefore(field, previous.trigger);
      }
      return;
    }
    if (!info) return;
    const container = make('div','mgc-bind');
    const trigger = make('button','mgc-trigger');
    trigger.type = 'button';
    trigger.innerHTML = glyph;
    trigger.append(make('span','',t('open')));
    trigger.title = t('open') + ' · ' + t(info.kind);
    trigger.setAttribute('aria-label',trigger.title);
    trigger.setAttribute('aria-haspopup','dialog');
    const preview = make('span','mgc-preview');
    preview.dataset.i18nSkip = '';
    preview.hidden = true;
    fields.set(field, {container, trigger, info});
    field.removeAttribute('list');
    if (field.tagName === 'INPUT') field.autocomplete = 'off';
    field.before(container);
    container.append(preview, field, trigger);
    field.closest('[data-module-item-picker]')?.classList.add('mgc-ready');
    const hasArt = !info.append && ['item','vehicle'].includes(info.kind);
    async function update() {
      if (!hasArt) return;
      const id = field.value.trim();
      preview.hidden = true;
      if (!id) return;
      const art = (await (info.kind === 'vehicle' ? vehicleLookup() : itemArt()))(id);
      if (!art || !field.isConnected || field.value.trim() !== id) return;
      preview.replaceChildren(picture({id,art}));
      preview.hidden = false;
    }
    const launch = () => open(field, info, '');
    trigger.addEventListener('click', e => { e.preventDefault(); launch(); });
    field.addEventListener('keydown', e => {
      if (field.tagName === 'SELECT' || e.key !== 'ArrowDown' || (info.append && !e.altKey)) return;
      e.preventDefault();
      open(field,info, info.append ? '' : field.value);
    });
    if (field.tagName === 'INPUT') field.addEventListener('click', () => {
      if (!field.value && !modal.open) launch();
    });
    field.addEventListener('input',update);
    field.addEventListener('change',update);
    field.addEventListener('focus',update);
    if (hasArt && field.value) update();
  }
  function scan(node) {
    if (node.nodeType !== 1 || node.matches('option,svg,path,img,button,script,style,datalist') ||
        node.closest('#mw-game-catalog,.mgc-preview')) return;
    if (fields.has(node) || node.matches(candidates)) bind(node, detect(node));
    if (node.childElementCount) {
      for (const field of node.querySelectorAll(candidates)) bind(field,detect(field));
    }
  }
  window.MidwayGameCatalog = Object.freeze({
    loadVisibility, selectable,
  });
  window.addEventListener('scumned:languagechange', () => {
    if (active) dismiss();
    for (const field of document.querySelectorAll('.mgc-bind > :is(input,textarea,select)')) {
      const data = fields.get(field);
      if (!data) continue;
      data.trigger.querySelector('span').textContent = t('open');
      data.trigger.title = t('open') + ' · ' + t(data.info.kind);
      data.trigger.setAttribute('aria-label', data.trigger.title);
    }
  });
  scan(document.body);
  new MutationObserver(changes => {
    for (const change of changes) for (const node of change.addedNodes) scan(node);
    if (active && !active.field.isConnected) dismiss();
  }).observe(document.body,{childList:true,subtree:true});
})();
