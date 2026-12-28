'use strict';

/** Service worker: site shortcut and toolbar badge */
module.exports = async (t) => {
  const page = await t.openPage('light');
  const savedSites = async () => (await t.get()).excludedSites.join();

  await t.set({ excludedSites: ['a.test'] });
  await t.worker.eval("toggleSite('http://sub.a.test/')");
  await t.eventually('shortcut re-enables a subdomain of an excluded site', savedSites, s => s === '');
  await t.worker.eval("toggleSite('http://sub.a.test/')");
  await t.eventually('shortcut excludes a site', savedSites, s => s === 'sub.a.test');
  await t.reset();

  const badge = () => t.worker.eval(`chrome.tabs.query({ url: 'http://a.test/*' }).then(async ([tab]) => {
    updateTabBadge(tab.id, tab.url);
    await new Promise(resolve => setTimeout(resolve, 200));
    return chrome.action.getBadgeText({ tabId: tab.id });
  })`);
  await t.eventually('badge is ON for an active site', badge, text => text === 'ON');
  await t.set({ excludedSites: ['a.test'] });
  await t.eventually('badge is OFF for an excluded site', badge, text => text === 'OFF');
  await t.reset();

  await t.set({ activationMode: 'system' });
  const systemIsDark = await page.eval("matchMedia('(prefers-color-scheme: dark)').matches");
  await t.eventually('badge follows the system theme', badge, text => text === (systemIsDark ? 'ON' : 'OFF'));
};
