/**
 * Dimmer Dark Mode - Popup Script
 * Shows and changes the settings; open pages follow storage changes on their own
 */

document.addEventListener('DOMContentLoaded', () => {
  const { DEFAULT_CONFIG, hostnameFromUrl, isSiteAllowed, isAutomationOn, listWithSite } = DimmerCommon;
  const systemDarkQuery = window.matchMedia('(prefers-color-scheme: dark)');
  const byId = (id) => document.getElementById(id);

  const THEME_DESCRIPTIONS = {
    smart: 'Turns light pages dark and keeps photos natural.',
    oled: 'Pure black background with stronger contrast.',
    night: 'Keeps the original colors, but dimmer and warmer.',
    deep: 'Recolors pages in soft dark gray without inverting.'
  };

  const masterToggle = byId('masterToggle');
  const siteDomain = byId('siteDomain');
  const siteStatus = byId('siteStatus');
  const siteToggle = byId('siteToggle');
  const themeRadios = document.querySelectorAll('input[name="themeMode"]');
  const sliders = document.querySelectorAll('input[data-setting]');
  const activationRadios = document.querySelectorAll('input[name="activationMode"]');
  const schedStart = byId('schedStart');
  const schedEnd = byId('schedEnd');
  const manualSiteInput = byId('manualSiteInput');

  let currentDomain = null;
  const store = DimmerCommon.createConfigStore(updateUI);
  const showToast = DimmerUI.createToast(byId('toast'));
  const renderSiteList = DimmerUI.createSiteList({
    list: byId('excludedList'),
    itemClass: 'excluded-item',
    emptyClass: 'empty-list-msg',
    fallbackFocus: manualSiteInput,
    onRemove: (site) => DimmerUI.removeSite(store, site, showToast)
  });

  // ==========================================
  // Rendering
  // ==========================================
  function siteStatusText(config, allowed) {
    if (!config.enabled) return 'Dimmer is off everywhere';
    if (!allowed) return 'Off for this site';
    if (isAutomationOn(config, systemDarkQuery.matches)) return 'On for this site';
    return config.activationMode === 'schedule'
      ? `Starts at ${config.scheduleStart}`
      : 'Waiting for system dark mode';
  }

  function renderSiteCard(config) {
    if (!currentDomain) {
      siteDomain.textContent = 'This page';
      siteStatus.textContent = "Chrome doesn't let extensions change it";
      siteStatus.classList.remove('is-on');
      siteToggle.checked = false;
      siteToggle.disabled = true;
      return;
    }
    const allowed = isSiteAllowed(currentDomain, config);
    siteDomain.textContent = currentDomain;
    siteDomain.title = currentDomain;
    siteStatus.textContent = siteStatusText(config, allowed);
    siteStatus.classList.toggle('is-on', config.enabled && allowed);
    siteToggle.checked = allowed;
    siteToggle.disabled = !config.enabled;
  }

  function updateUI(config) {
    masterToggle.checked = config.enabled;
    renderSiteCard(config);

    themeRadios.forEach(radio => { radio.checked = radio.value === config.mode; });
    byId('themeDescription').textContent = THEME_DESCRIPTIONS[config.mode];

    sliders.forEach((slider) => {
      const value = config[slider.dataset.setting];
      slider.value = value;
      slider.setAttribute('aria-valuetext', `${value}%`);
      slider.style.setProperty('--fill', `${(value - slider.min) / (slider.max - slider.min) * 100}%`);
      slider.nextElementSibling.textContent = `${value}%`;
    });

    activationRadios.forEach(radio => { radio.checked = radio.value === config.activationMode; });
    byId('scheduleInputs').hidden = config.activationMode !== 'schedule';
    schedStart.value = config.scheduleStart;
    schedEnd.value = config.scheduleEnd;
    byId('automationNote').textContent = {
      always: 'Always on',
      system: 'Follows system',
      schedule: `${config.scheduleStart} – ${config.scheduleEnd}`
    }[config.activationMode];

    const isWhitelist = config.siteListMode === 'whitelist';
    byId('siteListTitle').textContent = isWhitelist ? 'Included sites' : 'Excluded sites';
    byId('excludedCount').textContent = config.excludedSites.length;
    renderSiteList(config.excludedSites,
      isWhitelist ? 'Dimmer is only on for sites you add here.' : 'Dimmer stays off on sites you add here.');
  }

  // ==========================================
  // Event Listeners
  // ==========================================
  byId('openOptionsBtn').addEventListener('click', () => chrome.runtime.openOptionsPage());

  masterToggle.addEventListener('change', () => store.save({ enabled: masterToggle.checked }));

  siteToggle.addEventListener('change', () => {
    if (!currentDomain) return;
    store.save({ excludedSites: listWithSite(currentDomain, store.config, siteToggle.checked) });
  });

  themeRadios.forEach((radio) => {
    radio.addEventListener('change', () => store.save({ mode: radio.value }));
  });

  sliders.forEach((slider) => {
    slider.addEventListener('input', () => store.save({ [slider.dataset.setting]: Number(slider.value) }));
  });

  byId('resetSlidersBtn').addEventListener('click', () => {
    const { brightness, contrast, sepia, grayscale } = DEFAULT_CONFIG;
    store.save({ brightness, contrast, sepia, grayscale });
  });

  activationRadios.forEach((radio) => {
    radio.addEventListener('change', () => store.save({ activationMode: radio.value }));
  });

  schedStart.addEventListener('change', () => {
    if (schedStart.value) store.save({ scheduleStart: schedStart.value });
  });

  schedEnd.addEventListener('change', () => {
    if (schedEnd.value) store.save({ scheduleEnd: schedEnd.value });
  });

  byId('addSiteForm').addEventListener('submit', (e) => {
    e.preventDefault();
    if (DimmerUI.addSite(store, manualSiteInput.value, showToast)) manualSiteInput.value = '';
  });

  // ==========================================
  // Initialization
  // ==========================================
  DimmerUI.showShortcuts();
  chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
    if (tabs[0] && tabs[0].url) {
      currentDomain = hostnameFromUrl(tabs[0].url);
    }
    store.refresh();
  });
});
