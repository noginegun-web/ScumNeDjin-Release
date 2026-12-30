/* MIDWAY presentation enhancement. No fetch, timers, storage or credential access.
   Original app.js owns navigation, data rendering and all game actions. */
(() => {
  'use strict';
  const root = document.documentElement;
  if (!root.hasAttribute('data-midway-theme')) return;
  document.addEventListener('click', (event) => {
    const target = event.target instanceof Element ? event.target.closest('[data-midway-page]') : null;
    if (!target || root.classList.contains('panel-access-locked')) return;
    const page = target.getAttribute('data-midway-page');
    // Fixed allowlist and existing navigation click, not direct calls into the API.
    if (!['players','modules','console'].includes(page)) return;
    document.querySelector(`.nav-item[data-page="${page}"]`)?.click();
    document.getElementById('pageTitle')?.scrollIntoView({ block:'nearest' });
  });
  const icons = [
    '<circle cx="9" cy="8" r="3"/><path d="M3 21v-3a6 6 0 0 1 12 0v3m2-16a3 3 0 0 1 0 6m1 4a5 5 0 0 1 3 5"/>',
    '<rect x="3" y="3" width="18" height="7" rx="1"/><rect x="3" y="14" width="18" height="7" rx="1"/><path d="M7 6h.1M7 17h.1m4-11h6m-6 11h6"/>',
    '<path d="M2 12h5l3-8 4 16 3-8h5"/>',
    '<ellipse cx="12" cy="5" rx="8" ry="3"/><path d="M4 5v14c0 4 16 4 16 0V5M4 12c0 4 16 4 16 0"/>'
  ];
  const grid = document.getElementById('statusGrid');
  if (grid) {
    const decorateMetrics = () => {
      grid.querySelectorAll('.metric').forEach((card, index) => {
        if (card.querySelector('.mw-metric-icon')) return;
        const icon = document.createElement('i');
        icon.className = 'mw-metric-icon';
        icon.setAttribute('aria-hidden','true');
        icon.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">' + icons[index % icons.length] + '</svg>';
        card.append(icon);
      });
    };
    // Only direct child replacement is observed; no whole-document polling.
    new MutationObserver(decorateMetrics).observe(grid, { childList:true });
    decorateMetrics();
  }
  const updateTitle = () => {
    document.title = root.classList.contains('panel-access-locked')
      ? 'MIDWAY — Вход в панель'
      : `MIDWAY — ${document.getElementById('pageTitle')?.textContent || 'Панель управления'}`;
  };
  const title = document.getElementById('pageTitle');
  if (title) new MutationObserver(updateTitle).observe(title, { childList:true });
  new MutationObserver(updateTitle).observe(root, { attributes:true, attributeFilter:['class'] });
  updateTitle();
})();

/* Presentation only: module picker, accessible focus and product heading. */
(() => {
  'use strict';
  const root = document.documentElement;
  if (!root.hasAttribute('data-midway-theme')) return;
  const picker = document.getElementById('mwModulePickerToggle');
  const browser = picker?.closest('.module-browser');
  const moduleTitle = document.getElementById('moduleTitle');
  const list = document.getElementById('moduleList');
  const updatePicker = () => {
    if (!picker || !moduleTitle) return;
    const name = Array.from(moduleTitle.childNodes).filter(n => n.nodeType === Node.TEXT_NODE).map(n => n.textContent).join('').trim();
    picker.querySelector('[data-mw-current-module]').textContent = name || 'Выбрать модуль';
  };
  picker?.addEventListener('click', () => {
    const open = browser.classList.toggle('mw-browser-expanded');
    picker.setAttribute('aria-expanded', String(open));
    if (open) document.getElementById('moduleSearch')?.focus({preventScroll:true});
  });
  list?.addEventListener('click', event => {
    if (!(event.target instanceof Element) || !event.target.closest('[data-module]') || !matchMedia('(max-width:1023px)').matches) return;
    browser.classList.remove('mw-browser-expanded');
    picker.setAttribute('aria-expanded','false');
    picker.focus({preventScroll:true});
  });
  if (moduleTitle) new MutationObserver(updatePicker).observe(moduleTitle,{childList:true});
  updatePicker();
  const fields = document.getElementById('moduleFields');
  const decorateProduct = () => {
    const dialog = fields?.querySelector('[data-wargm-rule-overlay="true"]');
    if (!dialog) return;
    const title = dialog.querySelector('.wargm-rule-modal-head h3');
    const name = dialog.querySelector('[data-array-field="MatchTitleContains"]');
    const kicker = dialog.querySelector('.wargm-modal-kicker');
    if (!title || !name || !kicker || title.dataset.mwProductTitle) return;
    const original = title.textContent;
    title.dataset.mwProductTitle = 'true';
    const store = document.body.dataset.selectedModule === 'gamestores-shop' ? 'GameStores' : 'Wargm';
    kicker.textContent = 'Товар ' + store + ' · ' + original;
    title.textContent = name.value.trim() || original;
    name.addEventListener('input', () => {title.textContent = name.value.trim() || original;});
  };
  if (fields) new MutationObserver(decorateProduct).observe(fields,{childList:true});
  decorateProduct();
})();

/* Workspace 2.0: reset only the visual editor scroll on a genuine navigation.
   No timers, API, credentials or changes to module data and event delegation. */
(() => {
  'use strict';
  const root = document.documentElement;
  if (root.dataset.midwayTheme !== 'workspace-v2') return;
  const scroller = document.querySelector('.mw-module-scroll');
  const list = document.getElementById('moduleList');
  const fields = document.getElementById('moduleFields');
  if (!scroller || !list || !fields) return;
  let selected = document.body.dataset.selectedModule || '';
  const reset = () => { scroller.scrollTop = 0; };
  new MutationObserver(() => {
    const next = document.body.dataset.selectedModule || '';
    if (next !== selected) { selected = next; reset(); }
  }).observe(document.body, {attributes:true,attributeFilter:['data-selected-module']});
  fields.addEventListener('click', event => {
    const target = event.target instanceof Element ? event.target.closest(
      '[data-simple-config-tab],[data-wargm-config-tab],[data-scheduler-config-tab]') : null;
    if (target && !target.disabled) requestAnimationFrame(reset);
  });
})();
