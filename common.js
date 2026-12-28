/**
 * Dimmer Dark Mode - Shared settings and site rules
 * Loaded by the content script, service worker, popup and options page, so the
 * defaults and the "is this site on?" logic exist in exactly one place.
 */

(function () {
  'use strict';

  const DEFAULT_CONFIG = Object.freeze({
    enabled: true,
    mode: 'smart', // 'smart', 'oled', 'night', 'deep'
    brightness: 90,
    contrast: 95,
    sepia: 0,
    grayscale: 0,
    activationMode: 'always', // 'always', 'system', 'schedule'
    scheduleStart: '19:00',
    scheduleEnd: '07:00',
    siteListMode: 'blacklist', // 'blacklist' (all except listed), 'whitelist' (only listed)
    excludedSites: Object.freeze([]), // the site list, whichever list mode is used
    fontBold: 'none', // 'none', 'medium', 'high'
    fontSmoothing: true,
    smoothTransition: true
  });

  const isBool = (v) => typeof v === 'boolean';
  const isTime = (v) => typeof v === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(v);
  const oneOf = (...options) => (v) => options.includes(v);
  const inRange = (min, max) => (v) => Number.isFinite(v) && v >= min && v <= max;

  const VALIDATORS = {
    enabled: isBool,
    mode: oneOf('smart', 'oled', 'night', 'deep'),
    brightness: inRange(50, 120),
    contrast: inRange(60, 140),
    sepia: inRange(0, 100),
    grayscale: inRange(0, 100),
    activationMode: oneOf('always', 'system', 'schedule'),
    scheduleStart: isTime,
    scheduleEnd: isTime,
    siteListMode: oneOf('blacklist', 'whitelist'),
    excludedSites: Array.isArray,
    fontBold: oneOf('none', 'medium', 'high'),
    fontSmoothing: isBool,
    smoothTransition: isBool
  };

  /** Reduce user input or a hostname to a bare domain ('' if there is none) */
  function cleanDomain(value) {
    if (typeof value !== 'string') return '';
    return value.toLowerCase().trim()
      .replace(/^https?:\/\//, '')
      .split(/[/?#]/)[0]
      .replace(/:\d+$/, '')
      .replace(/^www\./, '');
  }

  function hostnameFromUrl(url) {
    try {
      const parsed = new URL(url);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
      return cleanDomain(parsed.hostname);
    } catch (e) {
      return null;
    }
  }

  /** Keep only known settings with valid values */
  function pickValid(raw) {
    const result = {};
    if (!raw || typeof raw !== 'object') return result;
    for (const key of Object.keys(DEFAULT_CONFIG)) {
      if (Object.hasOwn(raw, key) && VALIDATORS[key](raw[key])) result[key] = raw[key];
    }
    if (result.excludedSites) {
      result.excludedSites = [...new Set(result.excludedSites.map(cleanDomain).filter(Boolean))];
    }
    return result;
  }

  function normalizeConfig(raw) {
    return { ...DEFAULT_CONFIG, ...pickValid(raw) };
  }

  /** An entry covers the domain itself and all of its subdomains */
  function entryCovers(entry, domain) {
    return domain === entry || domain.endsWith('.' + entry);
  }

  /** Do the site list rules allow Dimmer on this domain? */
  function isSiteAllowed(domain, config) {
    const listed = config.excludedSites.some(entry => entryCovers(entry, domain));
    return config.siteListMode === 'whitelist' ? listed : !listed;
  }

  /** Return the site list that turns Dimmer on or off for a domain */
  function listWithSite(domain, config, allowed) {
    const shouldBeListed = allowed === (config.siteListMode === 'whitelist');
    const list = config.excludedSites;
    if (!shouldBeListed) return list.filter(entry => !entryCovers(entry, domain));
    return list.some(entry => entryCovers(entry, domain)) ? list : [...list, domain];
  }

  function isInSchedule(config, now = new Date()) {
    const toMinutes = (time) => {
      const [h, m] = time.split(':').map(Number);
      return h * 60 + m;
    };
    const current = now.getHours() * 60 + now.getMinutes();
    const start = toMinutes(config.scheduleStart);
    const end = toMinutes(config.scheduleEnd);
    // start > end is an overnight schedule, e.g. 19:00 to 07:00
    return start > end ? (current >= start || current < end) : (current >= start && current < end);
  }

  /** Does the automation setting want dark mode right now? */
  function isAutomationOn(config, systemIsDark) {
    if (config.activationMode === 'system') return systemIsDark;
    if (config.activationMode === 'schedule') return isInSchedule(config);
    return true;
  }

  function shouldBeActive(domain, config, systemIsDark) {
    return config.enabled && isAutomationOn(config, systemIsDark) && isSiteAllowed(domain, config);
  }

  /**
   * Settings for a UI page. Writes only the settings that changed and follows
   * changes made elsewhere, so an open page never saves stale values.
   */
  function createConfigStore(onChange) {
    let config = normalizeConfig({});
    let pendingWrites = 0;

    function refresh() {
      chrome.storage.local.get(DEFAULT_CONFIG, (items) => {
        // A newer local edit (e.g. a slider being dragged) wins over what was read
        if (chrome.runtime.lastError || pendingWrites) return;
        config = normalizeConfig(items);
        onChange(config);
      });
    }

    chrome.storage.onChanged.addListener((changes, areaName) => {
      if (areaName === 'local' && !pendingWrites) refresh();
    });

    return {
      get config() { return config; },
      refresh,
      save(props, onSaved) {
        config = normalizeConfig({ ...config, ...props });
        pendingWrites++;
        onChange(config);
        chrome.storage.local.set(props, () => {
          const error = chrome.runtime.lastError;
          pendingWrites--;
          if (error) console.warn('[Dimmer] Could not save settings:', error);
          else if (onSaved) onSaved();
          if (!pendingWrites) refresh();
        });
      }
    };
  }

  globalThis.DimmerCommon = {
    DEFAULT_CONFIG,
    cleanDomain,
    hostnameFromUrl,
    pickValid,
    normalizeConfig,
    isSiteAllowed,
    listWithSite,
    isAutomationOn,
    shouldBeActive,
    createConfigStore
  };
})();
