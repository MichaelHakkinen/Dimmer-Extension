/**
 * Dimmer Dark Mode - Options Page Script
 * Handles settings persistence, domain lists, import/export, and shortcuts
 */

document.addEventListener('DOMContentLoaded', () => {
  const { DEFAULT_CONFIG, cleanDomain, pickValid } = DimmerCommon;

  const store = DimmerCommon.createConfigStore(renderUI);

  // UI Tabs
  const navItems = document.querySelectorAll('.nav-item');
  const tabPanels = document.querySelectorAll('.tab-panel');

  navItems.forEach(item => {
    item.addEventListener('click', () => {
      const targetTab = item.dataset.tab;
      navItems.forEach(n => n.classList.remove('active'));
      tabPanels.forEach(p => p.classList.remove('active'));

      item.classList.add('active');
      const panel = document.getElementById(`tab-${targetTab}`);
      if (panel) panel.classList.add('active');
    });
  });

  // UI Elements
  const modeRadios = document.querySelectorAll('input[name="optMode"]');
  const activationRadios = document.querySelectorAll('input[name="optActivation"]');
  const schedStart = document.getElementById('optSchedStart');
  const schedEnd = document.getElementById('optSchedEnd');
  const optScheduleRow = document.getElementById('optScheduleRow');
  const optTransition = document.getElementById('optTransition');

  const listModeRadios = document.querySelectorAll('input[name="optListMode"]');
  const optSitesCount = document.getElementById('optSitesCount');
  const optNewDomain = document.getElementById('optNewDomain');
  const optAddDomainBtn = document.getElementById('optAddDomainBtn');
  const optSearchDomain = document.getElementById('optSearchDomain');
  const optDomainList = document.getElementById('optDomainList');
  const clearAllSitesBtn = document.getElementById('clearAllSitesBtn');

  const optFontBold = document.getElementById('optFontBold');
  const optFontSmoothing = document.getElementById('optFontSmoothing');

  const openShortcutsBtn = document.getElementById('openShortcutsBtn');
  const exportBtn = document.getElementById('exportBtn');
  const importBtn = document.getElementById('importBtn');
  const importFileInput = document.getElementById('importFileInput');
  const importStatus = document.getElementById('importStatus');
  const resetAllBtn = document.getElementById('resetAllBtn');
  const toast = document.getElementById('toast');

  let toastTimeout = null;
  function showToast(msg = 'Preferences saved') {
    if (!toast) return;
    toast.textContent = msg;
    toast.classList.add('show');
    clearTimeout(toastTimeout);
    toastTimeout = setTimeout(() => {
      toast.classList.remove('show');
    }, 2200);
  }

  function renderUI() {
    const currentConfig = store.config;
    // Mode
    modeRadios.forEach(r => {
      r.checked = (r.value === currentConfig.mode);
    });

    // Activation
    activationRadios.forEach(r => {
      r.checked = (r.value === currentConfig.activationMode);
    });
    optScheduleRow.style.display = (currentConfig.activationMode === 'schedule') ? 'flex' : 'none';
    schedStart.value = currentConfig.scheduleStart;
    schedEnd.value = currentConfig.scheduleEnd;

    // Transition
    optTransition.checked = currentConfig.smoothTransition;

    // List mode
    listModeRadios.forEach(r => {
      r.checked = (r.value === currentConfig.siteListMode);
    });

    // Typography
    optFontBold.value = currentConfig.fontBold;
    optFontSmoothing.checked = currentConfig.fontSmoothing;

    // Domains
    renderDomainList();
  }

  function renderDomainList() {
    const list = store.config.excludedSites;
    optSitesCount.textContent = list.length;
    optDomainList.innerHTML = '';

    const filterText = (optSearchDomain.value || '').toLowerCase().trim();
    const filtered = list.filter(site => site.toLowerCase().includes(filterText));

    if (filtered.length === 0) {
      const empty = document.createElement('li');
      empty.className = 'domain-empty';
      empty.textContent = list.length === 0 ? 'No domains in list' : 'No matching domains found';
      optDomainList.appendChild(empty);
      return;
    }

    filtered.forEach(domain => {
      const li = document.createElement('li');
      li.className = 'domain-item';

      const span = document.createElement('span');
      span.textContent = domain;

      const removeBtn = document.createElement('button');
      removeBtn.className = 'btn-remove-domain';
      removeBtn.innerHTML = '&times;';
      removeBtn.title = `Remove ${domain}`;
      removeBtn.addEventListener('click', () => {
        removeDomain(domain);
      });

      li.appendChild(span);
      li.appendChild(removeBtn);
      optDomainList.appendChild(li);
    });
  }

  function saveConfig(updatedProps, message = 'Settings updated') {
    store.save(updatedProps, () => showToast(message));
  }

  function addDomain(domain) {
    const clean = cleanDomain(domain);
    const list = store.config.excludedSites;
    if (clean && !list.includes(clean)) saveConfig({ excludedSites: [...list, clean] });
  }

  function removeDomain(domain) {
    saveConfig({ excludedSites: store.config.excludedSites.filter(s => s !== domain) });
  }

  // Event Listeners
  modeRadios.forEach(r => {
    r.addEventListener('change', () => {
      if (r.checked) saveConfig({ mode: r.value });
    });
  });

  activationRadios.forEach(r => {
    r.addEventListener('change', () => {
      if (r.checked) saveConfig({ activationMode: r.value });
    });
  });

  schedStart.addEventListener('change', () => {
    if (schedStart.value) saveConfig({ scheduleStart: schedStart.value });
  });

  schedEnd.addEventListener('change', () => {
    if (schedEnd.value) saveConfig({ scheduleEnd: schedEnd.value });
  });

  optTransition.addEventListener('change', () => {
    saveConfig({ smoothTransition: optTransition.checked });
  });

  listModeRadios.forEach(r => {
    r.addEventListener('change', () => {
      if (r.checked) saveConfig({ siteListMode: r.value });
    });
  });

  optFontBold.addEventListener('change', () => {
    saveConfig({ fontBold: optFontBold.value });
  });

  optFontSmoothing.addEventListener('change', () => {
    saveConfig({ fontSmoothing: optFontSmoothing.checked });
  });

  optAddDomainBtn.addEventListener('click', () => {
    if (optNewDomain.value) {
      addDomain(optNewDomain.value);
      optNewDomain.value = '';
    }
  });

  optNewDomain.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && optNewDomain.value) {
      addDomain(optNewDomain.value);
      optNewDomain.value = '';
    }
  });

  optSearchDomain.addEventListener('input', () => {
    renderDomainList();
  });

  clearAllSitesBtn.addEventListener('click', () => {
    if (confirm('Are you sure you want to clear all configured domains?')) {
      saveConfig({ excludedSites: [] });
    }
  });

  // Chrome Shortcuts Manager link
  openShortcutsBtn.addEventListener('click', () => {
    chrome.tabs.create({ url: 'chrome://extensions/shortcuts' });
  });

  // Export Settings
  exportBtn.addEventListener('click', () => {
    const dataStr = 'data:text/json;charset=utf-8,' + encodeURIComponent(JSON.stringify(store.config, null, 2));
    const dlAnchor = document.createElement('a');
    dlAnchor.setAttribute('href', dataStr);
    dlAnchor.setAttribute('download', `dimmer-settings-${new Date().toISOString().slice(0, 10)}.json`);
    dlAnchor.click();
    showToast('Configuration exported');
  });

  // Import Settings
  importBtn.addEventListener('click', () => {
    importFileInput.click();
  });

  importFileInput.addEventListener('change', (e) => {
    const file = e.target.files[0];
    e.target.value = ''; // so picking the same file again still triggers a change
    if (!file) return;

    const showStatus = (text) => {
      importStatus.textContent = text;
      setTimeout(() => { importStatus.textContent = ''; }, 3000);
    };

    const reader = new FileReader();
    reader.onload = (event) => {
      let imported;
      try {
        imported = pickValid(JSON.parse(event.target.result));
      } catch (err) {
        showStatus('Invalid JSON file');
        return;
      }
      if (Object.keys(imported).length === 0) {
        showStatus('No Dimmer settings found in this file');
        return;
      }
      saveConfig(imported, 'Settings imported successfully');
      showStatus('Import successful!');
    };
    reader.readAsText(file);
  });

  // Reset to Defaults
  resetAllBtn.addEventListener('click', () => {
    if (confirm('Reset all Dimmer settings to factory defaults?')) {
      saveConfig({ ...DEFAULT_CONFIG }, 'All settings reset to default');
    }
  });

  // Initialize
  store.refresh();
});
