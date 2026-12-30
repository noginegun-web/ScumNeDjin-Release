/* Navigation only: never persist credentials, player records, editor values or commands. */
(() => {
  'use strict';
  const key = 'midway.panel-view.v1:' + location.pathname.replace(/\/+$/, '');
  const validKey = value => typeof value === 'string' && /^[a-z0-9][a-z0-9_-]{0,79}$/.test(value) && !['constructor', 'prototype'].includes(value);
  const tabs = {
    world: ['worldTab', ['bases', 'vehicles', 'containers', 'economy', 'owners']],
    audit: ['auditTab', ['actions', 'commands', 'background']],
    tasks: ['taskTab', ['jobs', 'runs']],
    services: ['serviceTab', ['player', 'travel', 'vehicle', 'wargm', 'discord']]
  };
  const componentTabs = { 'vehicle-tax': ['settings', 'base', 'schedule', 'preview', 'history'] };
  const filterIds = ['moduleSearch', 'moduleStateFilter', 'playersSort', 'auditLimit', 'operationsStatsSort'];
  let enabled = false, applying = false, queued = false, replaceNext = true, appliedHref = '';
  let moduleTabs = Object.create(null);
  const pageExists = page => validKey(page) && page !== 'economy' && !!document.getElementById('page-' + page);
  const allowedModuleTabs = module => {
    if (componentTabs[module]) return componentTabs[module];
    if (module === 'scheduled-events') return ['settings', 'jobs', 'resources'];
    if (isExternalShopModule(module)) return ['settings', 'products'];
    const profile = simpleModuleProfile(module);
    return profile ? simpleModuleAllowedTabs(profile) : ['settings'];
  };
  const cleanModuleTab = (module, tab) => { const allowed = allowedModuleTabs(module); return allowed.includes(tab) ? tab : allowed[0]; };
  function read() {
    try {
      const raw = localStorage.getItem(key);
      if (!raw || raw.length > 20000) return {};
      const saved = JSON.parse(raw);
      return saved && saved.schema === 1 ? saved : {};
    } catch (_) { return {}; }
  }
  function selectedTab() {
    const module = state.selectedModule;
    if (componentTabs[module]) return cleanModuleTab(module, moduleTabs[module]);
    if (module === 'scheduled-events') return cleanModuleTab(module, state.schedulerConfigTab);
    if (isExternalShopModule(module)) return cleanModuleTab(module, state.wargmConfigTab);
    return cleanModuleTab(module, state.simpleModuleTabs[module]);
  }
  function applyModuleTab() {
    const module = state.selectedModule;
    if (!validKey(module)) return;
    const tab = cleanModuleTab(module, moduleTabs[module]);
    moduleTabs[module] = tab;
    if (module === 'scheduled-events') state.schedulerConfigTab = tab;
    else if (isExternalShopModule(module)) state.wargmConfigTab = tab;
    else state.simpleModuleTabs[module] = tab;
  }
  function routeFromHash(saved) {
    if (!location.hash) return { page: pageExists(saved.page) ? saved.page : 'servers', module: validKey(saved.module) ? saved.module : null };
    const [page, query = ''] = location.hash.slice(1).split('?');
    if (!pageExists(page)) return { page: 'servers', module: null };
    const params = new URLSearchParams(query);
    return { page, module: validKey(params.get('module')) ? params.get('module') : (validKey(saved.module) ? saved.module : null), tab: params.get('tab'), explicit: true };
  }
  function applyRoute(route) {
    state.page = route.page;
    if (route.module) state.selectedModule = route.module;
    if (tabs[route.page] && route.explicit) {
      const [property, allowed] = tabs[route.page];
      state[property] = allowed.includes(route.tab) ? route.tab : allowed[0];
    }
    if (route.page === 'modules' && route.explicit && validKey(state.selectedModule)) {
      moduleTabs[state.selectedModule] = cleanModuleTab(state.selectedModule, route.tab);
    }
    applyModuleTab();
  }
  function snapshot() {
    if (validKey(state.selectedModule)) moduleTabs[state.selectedModule] = selectedTab();
    const saved = { schema: 1, page: state.page, module: validKey(state.selectedModule) ? state.selectedModule : null, tabs: {}, moduleTabs: {}, filters: {} };
    for (const [page, [property, allowed]] of Object.entries(tabs)) saved.tabs[page] = allowed.includes(state[property]) ? state[property] : allowed[0];
    for (const [module, tab] of Object.entries(moduleTabs).slice(-80)) if (validKey(module)) saved.moduleTabs[module] = cleanModuleTab(module, tab);
    for (const id of filterIds) {
      const control = document.getElementById(id);
      if (control) saved.filters[id] = String(control.value || '').slice(0, 100);
    }
    return saved;
  }
  function hash(saved) {
    const params = new URLSearchParams();
    if (saved.page === 'modules' && saved.module) {
      params.set('module', saved.module);
      const tab = saved.moduleTabs[saved.module];
      if (tab && tab !== 'settings') params.set('tab', tab);
    } else if (tabs[saved.page]) {
      const tab = saved.tabs[saved.page];
      if (tab !== tabs[saved.page][1][0]) params.set('tab', tab);
    }
    return '#' + saved.page + (params.size ? '?' + params : '');
  }
  function commit() {
    queued = false;
    if (!enabled || applying || !state.panelUnlocked) return;
    const saved = snapshot(), next = hash(saved);
    try { localStorage.setItem(key, JSON.stringify(saved)); } catch (_) {}
    if (location.hash !== next) {
      try { history[replaceNext ? 'replaceState' : 'pushState'](null, '', location.pathname + location.search + next); } catch (_) {}
    }
    replaceNext = false;
    appliedHref = location.href;
  }
  function changed(options = {}) {
    if (!enabled || applying) return;
    if (options.replaceHistory) replaceNext = true;
    if (!queued) { queued = true; queueMicrotask(commit); }
  }
  function restore() {
    if (enabled) return;
    const saved = read();
    for (const [module, tab] of Object.entries(saved.moduleTabs || {}).slice(-80)) {
      if (validKey(module)) moduleTabs[module] = cleanModuleTab(module, tab);
    }
    for (const [page, [property, allowed]] of Object.entries(tabs)) {
      const value = saved.tabs?.[page];
      if (allowed.includes(value)) state[property] = value;
    }
    for (const id of filterIds) {
      const control = document.getElementById(id), value = saved.filters?.[id];
      if (!control || typeof value !== 'string' || value.length > 100) continue;
      if (control.tagName === 'SELECT' && !Array.from(control.options).some(option => option.value === value)) continue;
      control.value = value;
    }
    applyRoute(routeFromHash(saved));
    enabled = true;
  }
  function restoreHistory() {
    if (!enabled || applying || appliedHref === location.href) return;
    applying = true;
    try {
      const route = routeFromHash(read()), previousModule = state.selectedModule;
      applyRoute(route);
      if (route.page === 'modules' && state.modules.length && !state.modules.some(module => module.key === state.selectedModule)) {
        state.selectedModule = state.modules.find(module => module.advertised || moduleConfigIsVerified(module))?.key || null;
        applyModuleTab();
      }
      if (previousModule !== state.selectedModule) state.moduleSelectionGeneration++;
      setWorldTab(state.worldTab); setAuditTab(state.auditTab); setTaskTab(state.taskTab); setServiceTab(state.serviceTab);
      if (route.page === 'modules' && typeof renderModules === 'function') renderModules();
      setPage(route.page);
    } finally { applying = false; }
    replaceNext = true;
    commit();
  }
  window.MidwayPanelViewState = {
    restore, changed,
    moduleSelected(options) { if (!enabled) return; applyModuleTab(); changed(options); },
    moduleTab(module) { return cleanModuleTab(module, moduleTabs[module]); },
    setModuleTab(module, tab) {
      if (!enabled || state.selectedModule !== module) return;
      moduleTabs[module] = cleanModuleTab(module, tab);
      changed();
    }
  };
  const tabSelector = '[data-world-tab],[data-audit-tab],[data-task-tab],[data-service-tab],[data-wargm-config-tab],[data-scheduler-config-tab],[data-simple-config-tab]';
  // Capture also sees handlers that stop propagation. Defer until the entire
  // native event dispatch is finished, not a microtask between its listeners.
  document.addEventListener('click', event => { if (event.target.closest?.(tabSelector)) setTimeout(() => changed(), 0); }, true);
  for (const type of ['input', 'change']) document.addEventListener(type, event => { if (filterIds.includes(event.target.id)) changed(); });
  window.addEventListener('popstate', restoreHistory);
  window.addEventListener('hashchange', restoreHistory);
  window.addEventListener('pagehide', commit);
})();
