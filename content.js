/**
 * Dimmer Dark Mode - Content Script
 * Executes at document_start for instant zero-flicker dark mode application
 */

(function () {
  'use strict';

  // Prevent multiple executions in the same frame
  if (window.__DIMMER_INITIALIZED__) return;
  window.__DIMMER_INITIALIZED__ = true;

  const { DEFAULT_CONFIG, cleanDomain, normalizeConfig } = DimmerCommon;
  const { parseColor, luminance } = DimmerColors;

  let currentConfig = normalizeConfig({});
  const isFrame = window !== window.top;
  // Embedded frames follow the rules of the site in the address bar, not their own domain
  const currentHostname = getSiteHostname();
  const systemDarkQuery = window.matchMedia('(prefers-color-scheme: dark)');

  function getSiteHostname() {
    if (!isFrame) return cleanDomain(window.location.hostname);
    const ancestors = window.location.ancestorOrigins; // nearest parent first, top page last
    try {
      return cleanDomain(new URL(ancestors[ancestors.length - 1]).hostname);
    } catch (e) {
      return ''; // the top page has no domain (e.g. a local file)
    }
  }

  // Invert-based modes would turn an already-dark site light, so they are skipped there
  const INVERT_MODES = ['smart', 'oled'];
  const DIMMER_CLASSES = [
    'dimmer-preloading',
    'dimmer-active',
    'dimmer-mode-smart',
    'dimmer-mode-oled',
    'dimmer-mode-night',
    'dimmer-mode-deep',
    'dimmer-frame',
    'dimmer-font-smoothing',
    'dimmer-font-bold-medium',
    'dimmer-font-bold-high'
  ];
  let pageIsNativelyDark = false;
  // Classes applyTheme last put on <html>; used to restore them if the site wipes them
  let expectedClasses = [];
  let configLoaded = false;
  let themeActive = false;

  /**
   * Many apps paint their background on a full-page wrapper (#root, #app) instead
   * of <body>. Follow page-sized elements down and return the innermost solid color.
   */
  function findWrapperBackground() {
    const pageWidth = window.innerWidth;
    const pageHeight = Math.max(window.innerHeight, document.documentElement.scrollHeight);
    if (!pageWidth || !pageHeight) return null;

    let bg = null;
    let el = document.body;
    for (let depth = 0; el && depth < 8; depth++) {
      let wrapper = null;
      for (const child of el.children) {
        const rect = child.getBoundingClientRect();
        if (rect.width < pageWidth * 0.9 || rect.height < pageHeight * 0.9) continue;
        const style = getComputedStyle(child);
        if (style.visibility === 'hidden' || parseFloat(style.opacity) < 0.5) continue;
        // Prefer normal content; a fixed element may just be an overlay
        if (!wrapper || style.position !== 'fixed') wrapper = { child, style };
        if (style.position !== 'fixed') break;
      }
      if (!wrapper) break;
      const c = parseColor(wrapper.style.backgroundColor);
      if (c && c.a > 0.5) bg = c;
      el = wrapper.child;
    }
    return bg;
  }

  /**
   * Detect whether the site already renders a dark theme on its own.
   * Dimmer's classes are removed for the measurement so our own overrides
   * don't skew the result, then restored synchronously (no repaint happens).
   */
  function detectNativeDark() {
    const root = document.documentElement;
    const body = document.body;
    if (!root || !body) return false;

    const recoloring = DimmerColors.enabled;
    if (recoloring) {
      root.classList.add('dimmer-measuring');
      DimmerColors.setEnabled(false);
    }
    const saved = DIMMER_CLASSES.filter(c => root.classList.contains(c));
    root.classList.remove(...saved);

    let bg = findWrapperBackground();
    for (const el of [body, root]) {
      if (bg) break;
      const c = parseColor(getComputedStyle(el).backgroundColor);
      if (c && c.a > 0.5) bg = c;
    }
    const textColor = parseColor(getComputedStyle(body).color);
    const scheme = getComputedStyle(root).colorScheme || '';

    root.classList.add(...saved);
    if (recoloring) {
      DimmerColors.setEnabled(true);
      void body.offsetWidth; // settle on our colors before transitions are allowed again
      root.classList.remove('dimmer-measuring');
    }

    if (bg) return luminance(bg) < 0.2;
    // Transparent page: the canvas is dark only if the page opted into a dark color-scheme
    // and its text is light
    return /dark/.test(scheme) && !!textColor && luminance(textColor) > 0.5;
  }

  function refreshNativeDark() {
    // While Dimmer is off here there is nothing to decide; applyTheme checks when it turns on
    if (!configLoaded || !themeActive) return;
    const isDark = detectNativeDark();
    if (isDark !== pageIsNativelyDark) {
      pageIsNativelyDark = isDark;
      applyTheme(currentConfig);
    }
  }

  // Settings load asynchronously, so remember per tab that Dimmer is off on this
  // site. Otherwise the guard below would flash a dark background there on each load.
  const OFF_HINT_KEY = '__dimmer_off__';
  function readOffHint() {
    try { return sessionStorage.getItem(OFF_HINT_KEY) === '1'; } catch (e) { return false; }
  }
  function writeOffHint(isOff) {
    try {
      if (isOff) sessionStorage.setItem(OFF_HINT_KEY, '1');
      else sessionStorage.removeItem(OFF_HINT_KEY);
    } catch (e) { /* storage is blocked, e.g. in sandboxed frames */ }
  }

  // Fast anti-flicker guard before settings load
  if (document.documentElement && !readOffHint()) {
    document.documentElement.classList.add('dimmer-preloading');
  }

  /**
   * Apply Dark Mode styles and classes to the DOM
   */
  function applyTheme(config) {
    const root = document.documentElement;
    if (!root) return;

    const isActive = DimmerCommon.shouldBeActive(currentHostname, config, systemDarkQuery.matches);
    if (isActive && !themeActive) pageIsNativelyDark = detectNativeDark();
    themeActive = isActive;
    writeOffHint(!isActive);
    const wanted = [];

    if (isActive) {
      const mode = config.mode;
      wanted.push('dimmer-active');
      if (isFrame) wanted.push('dimmer-frame');
      // Site is already dark: inverting would make it light again and recoloring isn't needed
      const alreadyDark = pageIsNativelyDark && mode !== 'night';
      // The top page's Night Shift filter already covers its frames; don't dim them twice
      const skipNight = isFrame && mode === 'night';
      if (!alreadyDark && !skipNight) {
        wanted.push(`dimmer-mode-${mode}`);
      }
      if (config.fontSmoothing) wanted.push('dimmer-font-smoothing');
      if (config.fontBold === 'medium') wanted.push('dimmer-font-bold-medium');
      else if (config.fontBold === 'high') wanted.push('dimmer-font-bold-high');
    }

    // Only touch classes that actually change, so nothing is removed and re-added in between
    expectedClasses = wanted;
    syncRootClasses();

    if (isActive) {
      // Set CSS variables for custom adjustments
      root.style.setProperty('--dimmer-brightness', `${config.brightness}%`);
      root.style.setProperty('--dimmer-contrast', `${config.contrast}%`);
      root.style.setProperty('--dimmer-sepia', `${config.sepia}%`);
      root.style.setProperty('--dimmer-grayscale', `${config.grayscale}%`);
    } else {
      root.style.removeProperty('--dimmer-brightness');
      root.style.removeProperty('--dimmer-contrast');
      root.style.removeProperty('--dimmer-sepia');
      root.style.removeProperty('--dimmer-grayscale');
    }

    // Pictures only need flipping back while the page is inverted
    if (INVERT_MODES.some(mode => wanted.includes(`dimmer-mode-${mode}`))) setPageWork('media');
    else setPageWork(wanted.includes('dimmer-mode-deep') ? 'colors' : null);
  }

  function syncRootClasses() {
    const root = document.documentElement;
    if (!root) return;
    for (const c of DIMMER_CLASSES) {
      const want = expectedClasses.includes(c);
      if (want !== root.classList.contains(c)) root.classList.toggle(c, want);
    }
  }

  // Some sites (React/Vue apps, theme scripts) overwrite <html class> while loading,
  // which switched dark mode off and on again. Put our classes straight back.
  if (document.documentElement) {
    new MutationObserver(() => {
      if (configLoaded) syncRootClasses();
    }).observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
  }

  /**
   * Fade only for changes the user makes (popup, shortcut, options).
   * Never on page load, where the fade showed up as a white flash.
   */
  let animateTimer = null;
  function applyThemeAnimated(config) {
    const root = document.documentElement;
    // Hidden tabs pause the fade halfway, so the old look would flash on return
    if (root && config.smoothTransition && !document.hidden) {
      root.classList.add('dimmer-animate');
      clearTimeout(animateTimer);
      animateTimer = setTimeout(() => root.classList.remove('dimmer-animate'), 300);
    }
    applyTheme(config);
  }

  /**
   * Load configuration from chrome storage
   */
  function loadConfigAndApply() {
    chrome.storage.local.get(DEFAULT_CONFIG, (items) => {
      if (chrome.runtime.lastError) {
        console.warn('[Dimmer] Storage error:', chrome.runtime.lastError);
        document.documentElement?.classList.remove('dimmer-preloading');
        return;
      }
      currentConfig = normalizeConfig(items);
      configLoaded = true;
      applyTheme(currentConfig);
    });
  }

  /**
   * Transparent diagrams/screenshots are usually drawn for a white page: their
   * edges are smoothed against white and look like jagged halos on dark.
   * Large images get a white backing (via CSS class) so they look as intended.
   * Small images (icons, short logos) stay transparent.
   */
  const SOLID_BG_MIN_SIZE = 120;

  const ICON_MAX_SIZE = 48;

  function markImage(img) {
    if (!(img instanceof HTMLImageElement)) return;
    const rect = img.getBoundingClientRect();
    const w = rect.width || img.naturalWidth;
    const h = rect.height || img.naturalHeight;

    // Small SVG images are icons (usually black glyphs). Flipping them back like photos
    // left black-on-dark icons nobody could see, so they now invert along with the text.
    const src = img.currentSrc || img.src || '';
    const isIcon = /(\.svg(\?|#|$)|^data:image\/svg)/i.test(src) &&
      w > 0 && h > 0 && w <= ICON_MAX_SIZE && h <= ICON_MAX_SIZE;
    if (isIcon !== img.classList.contains('dimmer-icon')) img.classList.toggle('dimmer-icon', isIcon);

    if (!img.complete || !img.naturalWidth) return;
    // Square or rounded images are avatars/logos: a white backing showed up as
    // white corners around round profile pictures
    const ratio = h ? w / h : 0;
    const isAvatarLike = (ratio > 0.85 && ratio < 1.18) ||
      parseFloat(getComputedStyle(img).borderTopLeftRadius) > 0;
    const solid = !isIcon && !isAvatarLike && w >= SOLID_BG_MIN_SIZE && h >= SOLID_BG_MIN_SIZE;
    if (solid !== img.classList.contains('dimmer-solid-bg')) img.classList.toggle('dimmer-solid-bg', solid);
  }

  // Image load events don't bubble, so listen in the capture phase (covers lazy-loaded images)
  document.addEventListener('load', (e) => {
    if (pageWork === 'media') markImage(e.target);
    else if (pageWork === 'colors' && e.target instanceof HTMLLinkElement) scheduleRescan();
  }, true);

  /**
   * Many sites draw avatars and thumbnails as CSS background images set in a
   * stylesheet, which CSS selectors can't see. Find them via computed style
   * and tag them so the stylesheet flips them back like regular images.
   */
  const BG_IMAGE_CLASS = 'dimmer-bg-image';
  const BG_MIN_SIZE = 12;          // smaller than this is decoration, not a picture
  const BG_MAX_DESCENDANTS = 40;   // more than this is a page/section wrapper with a texture
  const SKIP_TAGS = new Set(['HTML', 'BODY', 'HEAD', 'SCRIPT', 'STYLE', 'LINK', 'META',
    'IMG', 'VIDEO', 'CANVAS', 'PICTURE', 'IFRAME', 'EMBED', 'OBJECT', 'SVG', 'svg']);

  function hasPictureBackground(el) {
    const bg = getComputedStyle(el).backgroundImage;
    if (!bg || bg === 'none' || !bg.includes('url(')) return false;
    // SVG backgrounds are almost always icons, which should stay inverted to match the text
    const urls = bg.match(/url\([^)]*\)/g) || [];
    return urls.some(u => !/(data:image\/svg|\.svg)/i.test(u));
  }

  function markBackground(el) {
    if (!(el instanceof Element) || SKIP_TAGS.has(el.tagName)) return;
    let isPicture = false;
    if (hasPictureBackground(el)) {
      const rect = el.getBoundingClientRect();
      isPicture = rect.width >= BG_MIN_SIZE && rect.height >= BG_MIN_SIZE &&
        el.getElementsByTagName('*').length <= BG_MAX_DESCENDANTS;
    }
    if (isPicture !== el.classList.contains(BG_IMAGE_CLASS)) {
      el.classList.toggle(BG_IMAGE_CLASS, isPicture);
    }
  }

  const OBSERVE_OPTIONS = {
    childList: true,
    subtree: true,
    attributes: true,
    attributeOldValue: true,
    attributeFilter: ['class', 'style', 'src']
  };

  // Our own class toggles must not re-queue the element (that would loop)
  function onlyDimmerClassChanged(m) {
    const strip = (v) => (v || '').split(/\s+/).filter(c => c && !c.startsWith('dimmer-')).join(' ');
    return strip(m.oldValue) === strip(m.target.getAttribute('class'));
  }

  const bgObserver = new MutationObserver((mutations) => {
    for (const m of mutations) {
      if (m.type === 'childList') {
        m.addedNodes.forEach(queueSubtree);
        if (pageWork === 'colors' && [...m.addedNodes].some(n => n instanceof HTMLStyleElement)) scheduleRescan();
        continue;
      }
      if (m.attributeName === 'class' && onlyDimmerClassChanged(m)) continue;
      if (pageWork === 'colors') queueRestyled(m.target);
      else if (m.target !== document.documentElement) queueElement(m.target);
    }
  });

  /**
   * Shadow DOM (web components, e.g. Reddit, YouTube) is out of reach of the
   * content stylesheet, so pictures inside it stayed inverted. Each open shadow
   * root gets a small stylesheet that reads the flip filter from an inherited
   * CSS variable set in content.css.
   */
  const SHADOW_CSS = `
    :is(img:not(.dimmer-icon), video, canvas, picture, embed, object, iframe, svg:has(image),
        .dimmer-bg-image, [style*="background-image"]:not([style*="gradient"])) {
      filter: var(--dimmer-media-filter, none) !important;
    }
    :is(picture, video, object, embed, svg:has(image), .dimmer-bg-image,
        [style*="background-image"]:not([style*="gradient"])) * {
      --dimmer-media-filter: none !important;
    }`;
  const styledShadowRoots = new WeakSet();
  let observedShadowRoots = new WeakSet();

  function attachShadowStyles(shadow) {
    if (observedShadowRoots.has(shadow)) return;
    observedShadowRoots.add(shadow);
    if (!styledShadowRoots.has(shadow)) {
      styledShadowRoots.add(shadow);
      const style = document.createElement('style');
      style.textContent = SHADOW_CSS;
      shadow.appendChild(style);
    }
    if (pageWork === 'colors') DimmerColors.adopt(shadow);
    bgObserver.observe(shadow, OBSERVE_OPTIONS);
    for (const el of shadow.querySelectorAll('*')) queueElement(el);
  }

  // Elements are checked in small per-frame batches. Running right before paint
  // means avatars are already flipped back the first time they are shown; the
  // time budget keeps big pages from stalling.
  const bgQueue = new Set();
  let bgScheduled = false;
  const FRAME_BUDGET_MS = 6;
  const HIDDEN_BUDGET_MS = 30; // nothing on screen to keep smooth

  function scheduleQueue() {
    if (bgScheduled) return;
    bgScheduled = true;
    // Hidden tabs get no animation frames; use timers so a tab opened in the
    // background is ready by the time it is looked at
    if (document.hidden) setTimeout(processBackgroundQueue);
    else requestAnimationFrame(processBackgroundQueue);
  }

  function queueElement(el) {
    if (!(el instanceof Element)) return;
    bgQueue.add(el);
    scheduleQueue();
  }

  const COLOR_BATCH_SIZE = 150;

  function processColorQueue(end) {
    while (bgQueue.size && performance.now() < end) {
      const batch = [];
      for (const el of bgQueue) {
        bgQueue.delete(el);
        if (!el.isConnected) continue;
        if (el.shadowRoot) attachShadowStyles(el.shadowRoot);
        batch.push(el);
        if (batch.length >= COLOR_BATCH_SIZE) break;
      }
      DimmerColors.process(batch).forEach(queueSubtree);
    }
  }

  // A new class or style can also change the colors of everything inside the element
  const RESTYLE_MAX_DESCENDANTS = 400;
  function queueRestyled(el) {
    if (el === document.documentElement || el === document.body) scheduleRescan();
    else if (el.getElementsByTagName('*').length <= RESTYLE_MAX_DESCENDANTS) queueSubtree(el);
    else queueElement(el);
  }

  let rescanTimer = null;
  function scheduleRescan() {
    clearTimeout(rescanTimer);
    rescanTimer = setTimeout(rescanPage, 100);
  }

  function processBackgroundQueue() {
    bgScheduled = false;
    const end = performance.now() + (document.hidden ? HIDDEN_BUDGET_MS : FRAME_BUDGET_MS);
    if (pageWork === 'colors') {
      processColorQueue(end);
      if (bgQueue.size) scheduleQueue();
      return;
    }
    const it = bgQueue.values();
    while (bgQueue.size && performance.now() < end) {
      const el = it.next().value;
      bgQueue.delete(el);
      if (!el.isConnected) continue;
      if (el.shadowRoot) attachShadowStyles(el.shadowRoot);
      if (el instanceof HTMLImageElement) markImage(el);
      else markBackground(el);
    }
    if (bgQueue.size) scheduleQueue();
  }

  function queueSubtree(node) {
    if (!(node instanceof Element)) return;
    queueElement(node);
    for (const el of node.getElementsByTagName('*')) queueElement(el);
  }

  /**
   * Scanning and watching the page is only done in modes that need it: 'media' flips
   * pictures back in the invert modes, 'colors' recolors the page in Charcoal mode.
   * Leftover markers are harmless: the stylesheets ignore them in other modes.
   */
  let pageWork = null;
  let pageWorkRunning = false;

  function setPageWork(work) {
    if (work !== pageWork) {
      pageWork = work;
      pageWorkRunning = false;
      bgObserver.disconnect();
      bgQueue.clear();
      observedShadowRoots = new WeakSet();
      DimmerColors.setEnabled(work === 'colors');
    }
    // Colors start right away, so light boxes are dark the first time they are painted
    if (!work || pageWorkRunning || (work === 'media' && document.readyState === 'loading')) return;
    pageWorkRunning = true;
    if (work === 'media') document.querySelectorAll('img').forEach(markImage);
    rescanPage();
    bgObserver.observe(document.documentElement, OBSERVE_OPTIONS);
  }

  function rescanPage() {
    if (pageWorkRunning && document.body) queueSubtree(document.body);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => setPageWork(pageWork), { once: true });
  }
  // Stylesheets that finish loading late can add background images after the first pass
  // Custom elements can also attach shadow roots late, so rescan once more after that
  window.addEventListener('load', () => {
    rescanPage();
    setTimeout(rescanPage, 1500);
  }, { once: true });

  // Check for native dark themes once the page has styled itself
  // (again on load and shortly after, for sites that switch theme via JS).
  // The first check runs in the first animation frame after <body> exists: frames
  // wait for render-blocking stylesheets and run before anything is painted, so an
  // already-dark site is no longer shown inverted (light) for a moment first.
  function checkBeforeFirstPaint() {
    requestAnimationFrame(refreshNativeDark);
  }
  if (document.body) {
    checkBeforeFirstPaint();
  } else if (document.documentElement) {
    const bodyWatcher = new MutationObserver(() => {
      if (document.body) {
        bodyWatcher.disconnect();
        checkBeforeFirstPaint();
      }
    });
    bodyWatcher.observe(document.documentElement, { childList: true });
  }
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', refreshNativeDark, { once: true });
  } else {
    refreshNativeDark();
  }
  window.addEventListener('load', () => {
    refreshNativeDark();
    setTimeout(refreshNativeDark, 1500);
  }, { once: true });

  // Initial load
  loadConfigAndApply();

  // Follow the schedule on pages that stay open. The clock is checked regularly
  // instead of using one long timer, because timers pause while a computer sleeps.
  function followSchedule() {
    if (!configLoaded || currentConfig.activationMode !== 'schedule') return;
    const isActive = DimmerCommon.shouldBeActive(currentHostname, currentConfig, systemDarkQuery.matches);
    if (isActive !== themeActive) applyThemeAnimated(currentConfig);
  }
  setInterval(followSchedule, 20000);
  document.addEventListener('visibilitychange', followSchedule);

  // Listen for storage changes in real-time
  chrome.storage.onChanged.addListener((changes, areaName) => {
    if (areaName !== 'local') return;
    if (!configLoaded) {
      loadConfigAndApply();
      return;
    }
    const updated = { ...currentConfig };
    for (const key in changes) updated[key] = changes[key].newValue;
    currentConfig = normalizeConfig(updated);
    applyThemeAnimated(currentConfig);
  });

  // Listen for direct messages from the background service worker
  chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (message.action === 'PING') {
      sendResponse({ status: 'OK', active: document.documentElement.classList.contains('dimmer-active') });
    } else if (message.action === 'GET_STATUS') {
      sendResponse({
        hostname: currentHostname,
        isActive: document.documentElement.classList.contains('dimmer-active'),
        systemIsDark: systemDarkQuery.matches,
        config: currentConfig
      });
    }
  });

  // System color scheme change listener
  systemDarkQuery.addEventListener('change', () => {
    if (!configLoaded) return;
    applyTheme(currentConfig);
    refreshNativeDark(); // the site may switch its own theme with the OS
    if (window === window.top && currentConfig.activationMode === 'system') {
      try {
        chrome.runtime.sendMessage({ action: 'SYSTEM_THEME_CHANGED' }).catch(() => {});
      } catch (e) { /* the extension was reloaded; this copy of the script is orphaned */ }
    }
  });
})();

