/**
 * Dimmer Dark Mode - Background Service Worker
 * Manages defaults, context menus, keyboard shortcuts, and badge state
 */

importScripts('common.js');

const {
  DEFAULT_CONFIG, hostnameFromUrl, normalizeConfig, isSiteAllowed, listWithSite, shouldBeActive
} = DimmerCommon;

const SCHEDULE_ALARMS = { 'dimmer-schedule-start': 'scheduleStart', 'dimmer-schedule-end': 'scheduleEnd' };

function getConfig(callback) {
  chrome.storage.local.get(DEFAULT_CONFIG, (items) => callback(normalizeConfig(items)));
}

// Defaults are filled in whenever settings are read, so nothing is stored on install:
// writing them here could overwrite a change made at the same moment
chrome.runtime.onInstalled.addListener(() => {
  updateAllTabsBadge();
  syncScheduleAlarms();

  // Create context menus
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({
      id: 'dimmer-toggle-site',
      title: 'Dimmer: Toggle dark mode for this site',
      contexts: ['page', 'action']
    });
    chrome.contextMenus.create({
      id: 'dimmer-toggle-global',
      title: 'Dimmer: Toggle global dark mode',
      contexts: ['action']
    });
  });
});

chrome.runtime.onStartup.addListener(() => {
  syncScheduleAlarms();
  updateAllTabsBadge();
});

/**
 * Wake up when the schedule starts and ends so the badge changes on time.
 * (Pages watch the clock themselves, see content.js.)
 */
function syncScheduleAlarms() {
  getConfig((config) => {
    for (const [name, key] of Object.entries(SCHEDULE_ALARMS)) {
      if (config.activationMode !== 'schedule') {
        chrome.alarms.clear(name);
        continue;
      }
      const [hours, minutes] = config[key].split(':').map(Number);
      const next = new Date();
      next.setHours(hours, minutes, 0, 0);
      if (next <= new Date()) next.setDate(next.getDate() + 1);
      chrome.alarms.create(name, { when: next.getTime() });
    }
  });
}

chrome.alarms.onAlarm.addListener((alarm) => {
  if (!(alarm.name in SCHEDULE_ALARMS)) return;
  updateAllTabsBadge();
  syncScheduleAlarms();
});

/**
 * Service workers can't read the OS theme, so ask the page
 */
function getSystemIsDark(tabId, callback) {
  chrome.tabs.sendMessage(tabId, { action: 'GET_STATUS' }, { frameId: 0 }, (response) => {
    // No content script in this tab: assume dark rather than showing a wrong OFF
    callback(chrome.runtime.lastError || !response ? true : response.systemIsDark);
  });
}

/**
 * Update the extension badge for a specific tab
 */
function updateTabBadge(tabId, url) {
  const domain = hostnameFromUrl(url);
  const setBadge = (text, color) => {
    // The tab may have been closed in the meantime
    chrome.action.setBadgeText({ tabId, text }).catch(() => {});
    if (color) chrome.action.setBadgeBackgroundColor({ tabId, color }).catch(() => {});
  };

  getConfig((config) => {
    if (!config.enabled) return setBadge('OFF', '#64748b');
    if (!domain) return setBadge('');
    if (!isSiteAllowed(domain, config)) return setBadge('OFF', '#ef4444');

    const show = (systemIsDark) => {
      if (shouldBeActive(domain, config, systemIsDark)) setBadge('ON', '#0ea5e9');
      else setBadge('OFF', '#64748b'); // allowed here, but waiting for the schedule or OS theme
    };
    if (config.activationMode === 'system') getSystemIsDark(tabId, show);
    else show(false);
  });
}

/**
 * Update badges on all current active tabs
 */
function updateAllTabsBadge() {
  chrome.tabs.query({ active: true }, (tabs) => {
    if (!tabs) return;
    tabs.forEach(tab => {
      if (tab.id && tab.url) {
        updateTabBadge(tab.id, tab.url);
      }
    });
  });
}

// Watch tab switching and navigation
chrome.tabs.onActivated.addListener((activeInfo) => {
  chrome.tabs.get(activeInfo.tabId, (tab) => {
    if (chrome.runtime.lastError || !tab || !tab.url) return;
    updateTabBadge(tab.id, tab.url);
  });
});

chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
  if (changeInfo.status === 'complete' && tab.url) {
    updateTabBadge(tabId, tab.url);
  }
});

// Watch storage updates to refresh badges
chrome.storage.onChanged.addListener((changes, areaName) => {
  if (areaName !== 'local') return;
  updateAllTabsBadge();
  if (changes.activationMode || changes.scheduleStart || changes.scheduleEnd) syncScheduleAlarms();
});

// A page noticed that the OS switched between light and dark
chrome.runtime.onMessage.addListener((message) => {
  if (message.action === 'SYSTEM_THEME_CHANGED') updateAllTabsBadge();
});

/**
 * Turn Dimmer on or off for a site (same rules as the popup toggle)
 */
function toggleSite(url) {
  const domain = hostnameFromUrl(url);
  if (!domain) return;

  getConfig((config) => {
    const allowed = !isSiteAllowed(domain, config);
    chrome.storage.local.set({ excludedSites: listWithSite(domain, config, allowed) });
  });
}

/**
 * Toggle global dark mode state
 */
function toggleGlobal() {
  getConfig((config) => chrome.storage.local.set({ enabled: !config.enabled }));
}

// Handle Context Menu clicks
chrome.contextMenus.onClicked.addListener((info, tab) => {
  if (info.menuItemId === 'dimmer-toggle-site' && tab && tab.url) {
    toggleSite(tab.url);
  } else if (info.menuItemId === 'dimmer-toggle-global') {
    toggleGlobal();
  }
});

// Handle Keyboard Shortcuts
chrome.commands.onCommand.addListener((command) => {
  if (command === 'toggle-global') {
    toggleGlobal();
  } else if (command === 'toggle-site') {
    chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
      if (tabs[0] && tabs[0].url) {
        toggleSite(tabs[0].url);
      }
    });
  }
});
