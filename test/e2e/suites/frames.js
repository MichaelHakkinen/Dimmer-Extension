'use strict';

/** Embedded frames follow the site in the address bar: a.test > b.test > c.test */
module.exports = async (t) => {
  const page = await t.openPage('frames');
  const targets = [page, await t.frame('b.test'), await t.frame('c.test')];
  const each = async (read) => {
    const values = [];
    for (const target of targets) values.push(await read(target));
    return values.join();
  };
  const active = () => each(async f => ((await f.classes()).includes('dimmer-active') ? 'on' : 'off'));
  const hasMode = (mode) => () => each(async f => (await f.classes()).includes(`dimmer-mode-${mode}`));
  const hasFilter = () => each(async f => await f.filter() !== 'none');

  const expectActive = async (name, settings, expected) => {
    await t.reset();
    await t.set(settings);
    await t.eventually(name, active, value => value === expected);
  };
  await expectActive('frames are on by default', {}, 'on,on,on');
  await expectActive('excluded site keeps its frames off', { excludedSites: ['a.test'] }, 'off,off,off');
  await expectActive('excluded sites are on inside another site', { excludedSites: ['b.test', 'c.test'] }, 'on,on,on');
  await expectActive('whitelisted site includes its frames',
    { siteListMode: 'whitelist', excludedSites: ['a.test'] }, 'on,on,on');
  await expectActive('whitelisted site stays off inside another site',
    { siteListMode: 'whitelist', excludedSites: ['b.test'] }, 'off,off,off');

  await expectActive('Night Shift is on in frames', { mode: 'night' }, 'on,on,on');
  await t.eventually('Night Shift filter is applied once', hasFilter, v => v === 'true,false,false');
  await t.set({ mode: 'deep' });
  await t.eventually('Charcoal recolors every frame', hasMode('deep'), v => v === 'true,true,true');
  await t.eventually('Charcoal slider filter is applied once', hasFilter, v => v === 'true,false,false');
  await t.set({ mode: 'smart' });
  await t.eventually('Smart is applied in every frame', hasMode('smart'), v => v === 'true,true,true');
};
