/**
 * Dimmer Dark Mode - Settings Page Script
 * Handles all settings, the website list, and backup files
 */

document.addEventListener('DOMContentLoaded', () => {
  const { DEFAULT_CONFIG, pickValid } = DimmerCommon;
  const byId = (id) => document.getElementById(id);
  const radios = (name) => document.querySelectorAll(`input[name="${name}"]`);

  const schedStart = byId('optSchedStart');
  const schedEnd = byId('optSchedEnd');
  const optTransition = byId('optTransition');
  const optNewDomain = byId('optNewDomain');
  const optSearchDomain = byId('optSearchDomain');
  const optFontBold = byId('optFontBold');
  const optFontSmoothing = byId('optFontSmoothing');
  const importFileInput = byId('importFileInput');
  const importStatus = byId('importStatus');

  const RADIO_SETTINGS = { optMode: 'mode', optActivation: 'activationMode', optListMode: 'siteListMode' };

  const store = DimmerCommon.createConfigStore(renderUI);
  const showToast = DimmerUI.createToast(byId('toast'));
  const renderSiteList = DimmerUI.createSiteList({
    list: byId('optDomainList'),
    itemClass: 'domain-item',
    emptyClass: 'domain-empty',
    fallbackFocus: optNewDomain,
    onRemove: (site) => DimmerUI.removeSite(store, site, showToast)
  });

  function saveConfig(updatedProps, message = 'Settings saved', onUndo) {
    store.save(updatedProps, () => showToast(message, onUndo));
  }

  // ==========================================
  // Rendering
  // ==========================================
  function renderUI(config) {
    for (const [name, setting] of Object.entries(RADIO_SETTINGS)) {
      radios(name).forEach(radio => { radio.checked = radio.value === config[setting]; });
    }
    byId('optScheduleRow').hidden = config.activationMode !== 'schedule';
    schedStart.value = config.scheduleStart;
    schedEnd.value = config.scheduleEnd;
    optTransition.checked = config.smoothTransition;
    optFontBold.value = config.fontBold;
    optFontSmoothing.checked = config.fontSmoothing;
    renderDomains();
  }

  function renderDomains() {
    const { excludedSites, siteListMode } = store.config;
    const isWhitelist = siteListMode === 'whitelist';
    byId('optListTitle').textContent = isWhitelist ? 'Included websites' : 'Excluded websites';
    byId('optSitesCount').textContent = excludedSites.length;
    byId('clearAllSitesBtn').hidden = excludedSites.length === 0;
    byId('optSearchBar').hidden = excludedSites.length === 0;

    const filter = excludedSites.length ? optSearchDomain.value.toLowerCase().trim() : '';
    const emptyMessage = isWhitelist
      ? 'Your list is empty, so Dimmer is off everywhere.'
      : 'Your list is empty, so Dimmer is on everywhere.';
    renderSiteList(excludedSites.filter(site => site.includes(filter)),
      filter ? 'No websites match your search.' : emptyMessage);
  }

  // ==========================================
  // Navigation
  // ==========================================
  const navItems = document.querySelectorAll('.nav-item');
  navItems.forEach((item) => {
    item.addEventListener('click', () => {
      navItems.forEach((other) => {
        const isCurrent = other === item;
        if (isCurrent) other.setAttribute('aria-current', 'page');
        else other.removeAttribute('aria-current');
        byId(`tab-${other.dataset.tab}`).hidden = !isCurrent;
      });
    });
  });

  // ==========================================
  // Settings
  // ==========================================
  for (const [name, setting] of Object.entries(RADIO_SETTINGS)) {
    radios(name).forEach((radio) => {
      radio.addEventListener('change', () => saveConfig({ [setting]: radio.value }));
    });
  }

  schedStart.addEventListener('change', () => {
    if (schedStart.value) saveConfig({ scheduleStart: schedStart.value });
  });

  schedEnd.addEventListener('change', () => {
    if (schedEnd.value) saveConfig({ scheduleEnd: schedEnd.value });
  });

  optTransition.addEventListener('change', () => saveConfig({ smoothTransition: optTransition.checked }));
  optFontBold.addEventListener('change', () => saveConfig({ fontBold: optFontBold.value }));
  optFontSmoothing.addEventListener('change', () => saveConfig({ fontSmoothing: optFontSmoothing.checked }));

  // ==========================================
  // Website list
  // ==========================================
  byId('optAddForm').addEventListener('submit', (e) => {
    e.preventDefault();
    if (DimmerUI.addSite(store, optNewDomain.value, showToast)) optNewDomain.value = '';
  });

  optSearchDomain.addEventListener('input', renderDomains);

  byId('clearAllSitesBtn').addEventListener('click', () => {
    const removed = store.config.excludedSites;
    if (!confirm(`Remove all ${removed.length} websites from your list?`)) return;
    optNewDomain.focus(); // the button disappears with the list
    saveConfig({ excludedSites: [] }, 'Removed all websites', () => {
      store.save({ excludedSites: [...new Set([...removed, ...store.config.excludedSites])] });
    });
  });

  // ==========================================
  // Shortcuts
  // ==========================================
  byId('openShortcutsBtn').addEventListener('click', () => {
    chrome.tabs.create({ url: 'chrome://extensions/shortcuts' });
  });
  DimmerUI.showShortcuts();
  window.addEventListener('focus', DimmerUI.showShortcuts); // they may have just been changed

  // ==========================================
  // Backup
  // ==========================================
  byId('exportBtn').addEventListener('click', () => {
    const dataStr = 'data:text/json;charset=utf-8,' + encodeURIComponent(JSON.stringify(store.config, null, 2));
    const dlAnchor = document.createElement('a');
    dlAnchor.setAttribute('href', dataStr);
    dlAnchor.setAttribute('download', `dimmer-settings-${new Date().toISOString().slice(0, 10)}.json`);
    dlAnchor.click();
    showToast('Backup downloaded');
  });

  byId('importBtn').addEventListener('click', () => importFileInput.click());

  importFileInput.addEventListener('change', (e) => {
    const file = e.target.files[0];
    e.target.value = ''; // so picking the same file again still triggers a change
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (event) => {
      let imported;
      try {
        imported = pickValid(JSON.parse(event.target.result));
      } catch (err) {
        importStatus.textContent = "This file can't be read. Choose a backup made by Dimmer.";
        return;
      }
      if (Object.keys(imported).length === 0) {
        importStatus.textContent = 'This file has no Dimmer settings. Choose a backup made by Dimmer.';
        return;
      }
      store.save(imported, () => { importStatus.textContent = 'Settings restored.'; });
    };
    reader.readAsText(file);
  });

  byId('resetAllBtn').addEventListener('click', () => {
    if (confirm('Reset all settings? This also empties your website list.')) {
      saveConfig({ ...DEFAULT_CONFIG }, 'All settings reset');
    }
  });

  byId('appVersion').textContent = `Version ${chrome.runtime.getManifest().version}`;
  store.refresh();
});
