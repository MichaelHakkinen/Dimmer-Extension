/**
 * Dimmer Dark Mode - Popup Script
 * Coordinates UI with storage and updates the active tab in real time
 */

document.addEventListener('DOMContentLoaded', () => {
  const { DEFAULT_CONFIG, cleanDomain, hostnameFromUrl, isSiteAllowed, isAutomationOn, listWithSite } = DimmerCommon;
  const systemDarkQuery = window.matchMedia('(prefers-color-scheme: dark)');

  const store = DimmerCommon.createConfigStore(updateUI);
  let currentDomain = null;

  // UI Elements
  const masterToggle = document.getElementById('masterToggle');
  const siteCard = document.getElementById('siteCard');
  const siteDomain = document.getElementById('siteDomain');
  const siteStatus = document.getElementById('siteStatus');
  const siteToggle = document.getElementById('siteToggle');
  const siteToggleLabel = document.getElementById('siteToggleLabel');

  const themeBtns = document.querySelectorAll('.theme-btn');
  const resetSlidersBtn = document.getElementById('resetSlidersBtn');

  const sliderBrightness = document.getElementById('sliderBrightness');
  const valBrightness = document.getElementById('valBrightness');
  const sliderContrast = document.getElementById('sliderContrast');
  const valContrast = document.getElementById('valContrast');
  const sliderSepia = document.getElementById('sliderSepia');
  const valSepia = document.getElementById('valSepia');
  const sliderGrayscale = document.getElementById('sliderGrayscale');
  const valGrayscale = document.getElementById('valGrayscale');

  const activationRadios = document.querySelectorAll('input[name="activationMode"]');
  const scheduleInputs = document.getElementById('scheduleInputs');
  const schedStart = document.getElementById('schedStart');
  const schedEnd = document.getElementById('schedEnd');

  const siteListTitle = document.getElementById('siteListTitle');
  const excludedCount = document.getElementById('excludedCount');
  const excludedList = document.getElementById('excludedList');
  const manualSiteInput = document.getElementById('manualSiteInput');
  const manualAddSiteBtn = document.getElementById('manualAddSiteBtn');

  /**
   * Update UI state to reflect currentConfig
   */
  function updateUI() {
    const currentConfig = store.config;
    masterToggle.checked = currentConfig.enabled;

    // Active theme mode
    themeBtns.forEach(btn => {
      if (btn.dataset.mode === currentConfig.mode) {
        btn.classList.add('active');
      } else {
        btn.classList.remove('active');
      }
    });

    // Sliders
    sliderBrightness.value = currentConfig.brightness;
    valBrightness.textContent = `${sliderBrightness.value}%`;

    sliderContrast.value = currentConfig.contrast;
    valContrast.textContent = `${sliderContrast.value}%`;

    sliderSepia.value = currentConfig.sepia;
    valSepia.textContent = `${sliderSepia.value}%`;

    sliderGrayscale.value = currentConfig.grayscale;
    valGrayscale.textContent = `${sliderGrayscale.value}%`;

    // Activation mode
    activationRadios.forEach(r => {
      r.checked = (r.value === currentConfig.activationMode);
    });
    scheduleInputs.style.display = (currentConfig.activationMode === 'schedule') ? 'flex' : 'none';
    schedStart.value = currentConfig.scheduleStart;
    schedEnd.value = currentConfig.scheduleEnd;

    // Current Site Card
    if (currentDomain) {
      siteDomain.textContent = currentDomain;
      const allowed = isSiteAllowed(currentDomain, currentConfig);

      siteToggle.checked = allowed;
      siteToggle.disabled = !currentConfig.enabled;

      if (!currentConfig.enabled) {
        siteStatus.textContent = 'Dimmer is paused globally';
        siteStatus.className = 'site-status disabled';
        siteToggleLabel.textContent = 'Paused';
        siteCard.classList.add('site-disabled');
      } else if (allowed) {
        if (isAutomationOn(currentConfig, systemDarkQuery.matches)) siteStatus.textContent = 'Dark Mode Active';
        else if (currentConfig.activationMode === 'schedule') siteStatus.textContent = `Starts at ${currentConfig.scheduleStart}`;
        else siteStatus.textContent = 'Waiting for system dark mode';
        siteStatus.className = 'site-status';
        siteToggleLabel.textContent = 'Active';
        siteCard.classList.remove('site-disabled');
      } else {
        siteStatus.textContent = currentConfig.siteListMode === 'whitelist'
          ? 'Not in your included sites' : 'Excluded on this site';
        siteStatus.className = 'site-status disabled';
        siteToggleLabel.textContent = 'Disabled';
        siteCard.classList.add('site-disabled');
      }
    } else {
      siteDomain.textContent = 'System / Restricted Page';
      siteStatus.textContent = 'Cannot modify internal browser tabs';
      siteStatus.className = 'site-status disabled';
      siteToggle.checked = false;
      siteToggle.disabled = true;
      siteToggleLabel.textContent = 'N/A';
      siteCard.classList.add('site-disabled');
    }

    // Excluded sites list
    renderExcludedList();
  }

  /**
   * Render the site list in accordion
   */
  function renderExcludedList() {
    const list = store.config.excludedSites;
    const isWhitelist = store.config.siteListMode === 'whitelist';
    siteListTitle.textContent = isWhitelist ? 'Included Sites' : 'Excluded Sites';
    excludedCount.textContent = list.length;
    excludedList.innerHTML = '';

    if (list.length === 0) {
      const emptyMsg = document.createElement('li');
      emptyMsg.className = 'empty-list-msg';
      emptyMsg.textContent = isWhitelist ? 'No included websites yet' : 'No excluded websites yet';
      excludedList.appendChild(emptyMsg);
      return;
    }

    list.forEach(site => {
      const li = document.createElement('li');
      li.className = 'excluded-item';

      const span = document.createElement('span');
      span.textContent = site;

      const removeBtn = document.createElement('button');
      removeBtn.className = 'btn-remove-site';
      removeBtn.innerHTML = '&times;';
      removeBtn.title = `Remove ${site} from the list`;
      removeBtn.addEventListener('click', () => {
        removeExcludedSite(site);
      });

      li.appendChild(span);
      li.appendChild(removeBtn);
      excludedList.appendChild(li);
    });
  }

  /**
   * Remove a site from the site list
   */
  function removeExcludedSite(site) {
    store.save({ excludedSites: store.config.excludedSites.filter(s => s !== site) });
  }

  /**
   * Add a site to the site list
   */
  function addExcludedSite(site) {
    const clean = cleanDomain(site);
    const list = store.config.excludedSites;
    if (clean && !list.includes(clean)) store.save({ excludedSites: [...list, clean] });
  }

  // ==========================================
  // Event Listeners
  // ==========================================

  // Settings page shortcut
  const openOptionsBtn = document.getElementById('openOptionsBtn');
  if (openOptionsBtn) {
    openOptionsBtn.addEventListener('click', () => {
      chrome.runtime.openOptionsPage();
    });
  }

  // Master switch
  masterToggle.addEventListener('change', () => {
    store.save({ enabled: masterToggle.checked });
  });

  // Current Site Switch
  siteToggle.addEventListener('change', () => {
    if (!currentDomain) return;
    store.save({ excludedSites: listWithSite(currentDomain, store.config, siteToggle.checked) });
  });

  // Theme modes
  themeBtns.forEach(btn => {
    btn.addEventListener('click', () => {
      const mode = btn.dataset.mode;
      store.save({ mode });
    });
  });

  // Sliders
  sliderBrightness.addEventListener('input', (e) => {
    valBrightness.textContent = `${e.target.value}%`;
    store.save({ brightness: Number(e.target.value) });
  });

  sliderContrast.addEventListener('input', (e) => {
    valContrast.textContent = `${e.target.value}%`;
    store.save({ contrast: Number(e.target.value) });
  });

  sliderSepia.addEventListener('input', (e) => {
    valSepia.textContent = `${e.target.value}%`;
    store.save({ sepia: Number(e.target.value) });
  });

  sliderGrayscale.addEventListener('input', (e) => {
    valGrayscale.textContent = `${e.target.value}%`;
    store.save({ grayscale: Number(e.target.value) });
  });

  // Reset sliders
  resetSlidersBtn.addEventListener('click', () => {
    store.save({
      brightness: DEFAULT_CONFIG.brightness,
      contrast: DEFAULT_CONFIG.contrast,
      sepia: DEFAULT_CONFIG.sepia,
      grayscale: DEFAULT_CONFIG.grayscale
    });
  });

  // Automation radio buttons
  activationRadios.forEach(radio => {
    radio.addEventListener('change', () => {
      if (radio.checked) {
        store.save({ activationMode: radio.value });
      }
    });
  });

  schedStart.addEventListener('change', () => {
    if (schedStart.value) store.save({ scheduleStart: schedStart.value });
  });

  schedEnd.addEventListener('change', () => {
    if (schedEnd.value) store.save({ scheduleEnd: schedEnd.value });
  });

  // Add site manually
  manualAddSiteBtn.addEventListener('click', () => {
    if (manualSiteInput.value) {
      addExcludedSite(manualSiteInput.value);
      manualSiteInput.value = '';
    }
  });

  manualSiteInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && manualSiteInput.value) {
      addExcludedSite(manualSiteInput.value);
      manualSiteInput.value = '';
    }
  });

  // ==========================================
  // Initialization
  // ==========================================
  chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
    if (tabs[0] && tabs[0].url) {
      currentDomain = hostnameFromUrl(tabs[0].url);
    }
    store.refresh();
  });
});

