'use strict';

/** Popup and options page: site list, saving, import and reset */
module.exports = async (t) => {
  await t.reset();
  const popup = await t.openPopup('sub.a.test');
  const siteCard = () => popup.eval(`({
    on: siteToggle.checked, status: siteStatus.textContent, listTitle: siteListTitle.textContent
  })`);
  const savedSites = async () => (await t.get()).excludedSites.join();

  await t.eventually('popup shows an active site', siteCard, s => s.on && s.status === 'On for this site');

  await t.set({ siteListMode: 'whitelist' });
  await t.eventually('open popup follows whitelist mode', siteCard, s => !s.on && s.listTitle === 'Included sites');
  await popup.eval('siteToggle.click()');
  await t.eventually('whitelist: switching on adds the site', savedSites, s => s === 'sub.a.test');
  await popup.eval('siteToggle.click()');
  await t.eventually('whitelist: switching off removes the site', savedSites, s => s === '');
  await t.reset();

  await popup.eval('siteToggle.click()');
  await t.eventually('switching off excludes the site', savedSites, s => s === 'sub.a.test');
  await t.options.eval(`document.querySelector('[name=optMode][value=oled]').click()`);
  await t.eventually('options page keeps changes made in the popup', () => t.get(),
    c => c.mode === 'oled' && c.excludedSites.join() === 'sub.a.test');

  await popup.eval(`for (const value of [50, 60, 70, 80, 100]) {
    sliderBrightness.value = value;
    sliderBrightness.dispatchEvent(new Event('input'));
  }`);
  await t.sleep(500);
  t.check('dragging a slider saves the final value', (await t.get()).brightness === 100, await t.get());
  t.check('slider stays at the final value', await popup.eval('sliderBrightness.value') === '100');

  const importFile = async (text) => {
    await t.options.eval(`{
      const files = new DataTransfer();
      files.items.add(new File([${JSON.stringify(text)}], 'settings.json'));
      importStatus.textContent = '';
      importFileInput.files = files.files;
      importFileInput.dispatchEvent(new Event('change'));
    }`);
    return t.poll(() => t.options.eval('importStatus.textContent'), Boolean);
  };
  const mixed = { mode: 'night', brightness: 9999, excludedSites: [null, 'https://WWW.B.test/x'], junk: 1 };
  const status = await importFile(JSON.stringify(mixed));
  t.check('import reports success', status === 'Settings restored.', status);
  await t.eventually('import keeps only valid settings', () => t.get(),
    c => c.mode === 'night' && c.brightness === 100 && c.excludedSites.join() === 'b.test' && !('junk' in c));
  t.check('import rejects unrelated JSON', (await importFile('null')).includes('no Dimmer settings'));
  t.check('import rejects broken JSON', (await importFile('{oops')).includes("can't be read"));

  await t.options.eval('window.confirm = () => true; resetAllBtn.click()');
  await t.eventually('reset restores the defaults', () => t.get(), c => c.mode === 'smart' && c.brightness === 90);
};
