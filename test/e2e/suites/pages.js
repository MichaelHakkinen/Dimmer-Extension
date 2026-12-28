'use strict';

/** How ordinary pages are themed, and that Dimmer stays out of the way when off */
module.exports = async (t) => {
  const page = await t.openPage('light');
  const isInverted = (filter) => filter.startsWith('invert');
  const mediaMarks = () => page.eval(`[
    document.getElementById('picture').className,
    document.querySelector('x-widget').shadowRoot.querySelectorAll('style').length
  ].join()`);

  await t.eventually('Smart inverts a light page', () => page.filter(), isInverted);
  await t.eventually('background pictures and shadow DOM are handled', mediaMarks, m => m === 'dimmer-bg-image,1');

  await page.emulateMedia('print');
  t.check('printing uses no page filter', await page.filter() === 'none');
  t.check('printing uses no media filter', await page.style('canvas', 'filter') === 'none');
  await page.emulateMedia('');

  await t.set({ fontBold: 'high', fontSmoothing: false });
  await page.goto(t.url('light'));
  await t.eventually('font settings survive a reload', () => page.classes(),
    c => c.includes('dimmer-font-bold-high') && !c.includes('dimmer-font-smoothing'));
  await t.reset();

  await t.set({ mode: 'night' });
  await t.eventually('Night Shift is warm by default', () => page.filter(), f => f.includes('sepia(0.4)'));
  await t.set({ sepia: 100 });
  await t.eventually('Night Shift warmth reaches the maximum', () => page.filter(), f => f.includes('sepia(1)'));
  await t.reset();

  for (const name of ['dark-oklch', 'dark-wrapper']) {
    await page.goto(t.url(name), 900);
    await t.eventually(`${name} is left alone`, () => page.filter(), f => f === 'none');
  }
  for (const name of ['dark-hero', 'light-wrapper']) {
    await page.goto(t.url(name), 900);
    await t.eventually(`${name} is inverted`, () => page.filter(), isInverted);
  }

  await t.set({ enabled: false });
  await page.goto(t.url('light'), 2500);
  t.check('no classes while disabled', await page.classes() === '', await page.classes());
  t.check('no page scan while disabled', await mediaMarks() === ',0', await mediaMarks());
  await t.set({ enabled: true });
  await t.eventually('page scan starts when enabled', mediaMarks, m => m === 'dimmer-bg-image,1');

  await t.set({ excludedSites: [null, 5, 'x.test'] });
  await page.goto(t.url('light'));
  await t.eventually('damaged settings are tolerated', () => page.filter(), isInverted);
  await t.reset();

  // The class is only present for 300ms, so record it instead of trying to catch it
  const fadesOn = async (settings) => {
    await page.eval(`window.faded = false; window.fadeWatcher?.disconnect();
      window.fadeWatcher = new MutationObserver(() => {
        if (document.documentElement.classList.contains('dimmer-animate')) window.faded = true;
      });
      window.fadeWatcher.observe(document.documentElement, { attributes: true });`);
    await t.set(settings);
    return page.eval('window.faded');
  };
  t.check('changes fade in a visible tab', await fadesOn({ brightness: 80 }));
  await t.set({ smoothTransition: false });
  t.check('no fade when switched off', !await fadesOn({ brightness: 85 }));
  await t.set({ smoothTransition: true });
  await t.options.show();
  await t.poll(() => page.eval('document.hidden'), Boolean);
  t.check('no fade in a hidden tab', await page.eval('document.hidden') && !await fadesOn({ brightness: 80 }));
};
