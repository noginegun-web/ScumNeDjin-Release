/* Shared keyboard navigation for existing section tabs. No routes or actions added. */
(() => {
  'use strict';
  const selectors = ['[data-world-tab]', '[data-audit-tab]', '[data-task-tab]', '[data-economy-tab]', '[data-service-tab]', '[data-player-tab]'];
  for (const selector of selectors) {
    const groups = new Map();
    document.querySelectorAll(selector).forEach(tab => {
      const parent = tab.parentElement;
      if (!groups.has(parent)) groups.set(parent, []);
      groups.get(parent).push(tab);
    });
    for (const [group, tabs] of groups) {
      if (tabs.length < 2) continue;
      group.setAttribute('role', 'tablist');
      const sync = () => {
        const available = tabs.filter(tab => !tab.hidden && !tab.disabled);
        const selected = available.find(tab => tab.classList.contains('active')) || available[0];
        for (const tab of tabs) {
          tab.setAttribute('role', 'tab');
          tab.setAttribute('aria-selected', String(tab === selected));
          tab.tabIndex = tab === selected ? 0 : -1;
        }
      };
      group.addEventListener('keydown', event => {
        const current = event.target.closest(selector);
        if (!current || !tabs.includes(current) || !['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
        const available = tabs.filter(tab => !tab.hidden && !tab.disabled && tab.getClientRects().length);
        if (!available.length) return;
        const index = available.indexOf(current);
        const next = event.key === 'Home' ? 0 : event.key === 'End' ? available.length - 1 :
          (index + (event.key === 'ArrowRight' ? 1 : -1) + available.length) % available.length;
        event.preventDefault();
        available[next].focus();
        available[next].click();
        sync();
      });
      new MutationObserver(sync).observe(group, {attributes:true, subtree:true, attributeFilter:['class','hidden','disabled']});
      sync();
    }
  }
})();
