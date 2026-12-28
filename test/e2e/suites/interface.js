'use strict';

const POPUP_MAX_HEIGHT = 600; // Chrome cuts popups off here

/** Runs in the page: text that is too small or faint, and controls that are too small to click */
function audit() {
  const parse = (text) => {
    const [r, g, b, a = 1] = text.match(/[\d.]+/g).map(Number);
    return { rgb: [r, g, b], a };
  };
  const luminance = (rgb) => {
    const [r, g, b] = rgb.map(v => ((v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const backgroundOf = (element) => {
    const layers = [];
    for (let node = element; node; node = node.parentElement) {
      layers.unshift(parse(getComputedStyle(node).backgroundColor));
      if (layers[0].a === 1) break;
    }
    return layers.reduce((below, { rgb, a }) => below.map((v, i) => rgb[i] * a + v * (1 - a)), [0, 0, 0]);
  };
  const isVisible = (e) => e.checkVisibility({ visibilityProperty: true });
  const describe = (e) => `${e.localName}#${e.id}.${e.className.baseVal ?? e.className}`;
  const problems = [];

  for (const e of document.querySelectorAll('body *')) {
    const hasText = [...e.childNodes].some(n => n.nodeType === Node.TEXT_NODE && n.data.trim());
    if (!hasText || !isVisible(e) || e.closest('.visually-hidden, script, option')) continue;
    const style = getComputedStyle(e);
    const [a, b] = [luminance(parse(style.color).rgb), luminance(backgroundOf(e))];
    const contrast = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
    if (contrast < 4.5) problems.push(`${describe(e)} contrast ${contrast.toFixed(1)}`);
    if (parseFloat(style.fontSize) < 12) problems.push(`${describe(e)} text ${style.fontSize}`);
  }
  for (const e of document.querySelectorAll('button, input, select, summary')) {
    if (!isVisible(e)) continue;
    // A label around the control is part of its click area
    const { width, height } = (e.closest('label') || e).getBoundingClientRect();
    if (width < 24 || height < 24) problems.push(`${describe(e)} size ${Math.round(width)}x${Math.round(height)}`);
  }
  return problems;
}

/** Popup and settings page: fits, readable, usable with keyboard and screen reader */
module.exports = async (t) => {
  const site = 'a-very-long-subdomain-name.internal.company-example.com';
  await t.reset();
  await t.set({ excludedSites: ['github.com', site, 'x.test', 'y.test', 'z.test'] });
  const popup = await t.openPopup('news.example.com');
  await popup.show();
  const { options } = t;

  const runAudit = async (page, name) => {
    const problems = await page.eval(`(${audit})()`);
    t.check(`${name}: text and controls are big and clear enough`, problems.length === 0, problems);
  };
  // What a screen reader gets, straight from Chrome's accessibility tree
  const checkNames = async (page, name) => {
    const { nodes } = await page.send('Accessibility.getFullAXTree');
    const unnamed = nodes.filter(node => !node.ignored && !(node.name && node.name.value) &&
      ['button', 'checkbox', 'switch', 'radio', 'slider', 'textbox', 'searchbox', 'combobox', 'DisclosureTriangle']
        .includes(node.role.value));
    t.check(`${name}: every control has a name`, unnamed.length === 0, unnamed.map(node => node.role.value));
  };
  const pressTab = async (page) => {
    const key = { key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 };
    await page.send('Input.dispatchKeyEvent', { type: 'keyDown', ...key });
    await page.send('Input.dispatchKeyEvent', { type: 'keyUp', ...key });
  };

  // --- Popup ---
  const height = () => popup.eval("document.querySelector('.popup-container').getBoundingClientRect().height");
  const fits = (value) => value > 0 && value <= POPUP_MAX_HEIGHT;
  await t.eventually('popup fits', height, fits);
  await runAudit(popup, 'popup');
  await checkNames(popup, 'popup');

  const visited = [];
  for (let i = 0; i < 9; i++) {
    await pressTab(popup);
    visited.push(await popup.eval(`(() => {
      const e = document.activeElement;
      const ringed = [e, e.closest('label')].some(n => n && getComputedStyle(n).outlineStyle === 'solid' &&
        n.getBoundingClientRect().width > 20);
      return (e.id || e.name || e.parentElement.id) + (ringed ? '' : ' (no focus ring)');
    })()`));
  }
  const expected = ['openOptionsBtn', 'masterToggle', 'siteToggle', 'themeMode', 'resetSlidersBtn',
    'sliderBrightness', 'sliderContrast', 'moreSection', 'sitesSection'];
  t.check('popup: Tab reaches every control with a visible ring', visited.join() === expected.join(), visited);

  await t.set({ activationMode: 'schedule' });
  await popup.eval("document.querySelector('#moreSection summary').click()");
  await t.sleep(300);
  await t.eventually('popup fits with More and the schedule open', height, fits);
  await runAudit(popup, 'popup More section');
  await popup.eval("document.querySelector('#sitesSection summary').click()");
  await t.sleep(300);
  t.check('only one popup section is open', !await popup.eval("document.getElementById('moreSection').open"));
  await t.eventually('popup fits with the site list open', height, fits);
  await runAudit(popup, 'popup site list');
  await checkNames(popup, 'popup site list');

  const sites = async () => (await t.get()).excludedSites.join();
  const before = await sites();
  await popup.eval(`{ const button = document.querySelector('[aria-label="Remove ${site}"]'); button.focus(); button.click(); }`);
  await t.eventually('removing a site works', sites, s => !s.includes(site));
  await t.sleep(300);
  const focused = await popup.eval("document.activeElement.getAttribute('aria-label')");
  t.check('focus moves to the next site', focused === 'Remove x.test', focused);
  await popup.eval("document.querySelector('#toast button').click()");
  await t.eventually('Undo puts the site back in place', sites, s => s === before);

  const shortcuts = await t.worker.eval('chrome.commands.getAll()');
  const wanted = shortcuts.find(c => c.name === 'toggle-site').shortcut || 'Not set';
  for (const [name, page] of [['popup', popup], ['settings', options]]) {
    await t.eventually(`${name} shows the shortcut that is really set`,
      () => page.eval(`document.querySelector('[data-shortcut="toggle-site"]').textContent`), s => s === wanted);
  }

  // --- Settings page ---
  await options.show();
  for (const width of [1200, 600, 360]) {
    await options.send('Emulation.setDeviceMetricsOverride', { width, height: 800, deviceScaleFactor: 1, mobile: false });
    const overflowing = [];
    for (const tab of ['general', 'sites', 'typography', 'shortcuts', 'backup']) {
      await options.eval(`document.querySelector('[data-tab=${tab}]').click()`);
      await t.sleep(200);
      if (await options.eval('document.documentElement.scrollWidth > innerWidth')) overflowing.push(tab);
      if (width === 1200) {
        await runAudit(options, `settings ${tab}`);
        await checkNames(options, `settings ${tab}`);
      }
    }
    t.check(`settings fit a ${width}px window`, overflowing.length === 0, overflowing);
  }

  await options.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
  const transition = await options.style('.toast', 'transitionDuration');
  t.check('reduced motion turns transitions off', transition === '0s', transition);
};
