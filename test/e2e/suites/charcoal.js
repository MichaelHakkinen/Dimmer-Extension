'use strict';

const WHITE = 'rgb(255, 255, 255)';

/** Runs in the page: luminance behind an element's text, and the text's contrast with it */
function measure(element) {
  const parse = (text) => {
    const [r, g, b, a = 1] = text.match(/[\d.]+/g).map(Number);
    return { rgb: [r, g, b], a };
  };
  const luminance = (rgb) => {
    const [r, g, b] = rgb.map(v => ((v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  let background = [255, 255, 255];
  for (let node = element; node; node = node.parentElement || node.getRootNode().host) {
    const style = getComputedStyle(node);
    const gradient = style.backgroundImage.match(/gradient\(.*?(rgba?\([^)]+\))/);
    const color = parse(gradient ? gradient[1] : style.backgroundColor);
    if (color.a > 0.5) { background = color.rgb; break; }
  }
  const text = luminance(parse(getComputedStyle(element).color).rgb);
  const behind = luminance(background);
  return { behind, contrast: (Math.max(text, behind) + 0.05) / (Math.min(text, behind) + 0.05) };
}

/** Charcoal mode recolors the page and keeps text readable */
module.exports = async (t) => {
  const find = (selector) => `document.querySelector(${JSON.stringify(selector)})`;
  const isReadable = (m) => m.behind < 0.18 && m.contrast >= 4.5;

  await t.set({ mode: 'deep' });
  const page = await t.openPage('colors');
  const read = (expression) => page.eval(`(${measure})(${expression})`);

  await t.options.show();
  await t.poll(() => page.eval('document.hidden'), Boolean);
  await page.goto(t.url('colors'), 1500);
  t.check('test page is in the background', await page.eval('document.hidden'));
  await t.eventually('background tabs are recolored', () => page.style('#card', 'backgroundColor'), c => c !== WHITE);
  await page.show();
  await page.goto(t.url('colors'), 2600); // includes the late rescan after loading

  for (const id of ['text', 'link', 'card', 'heading', 'card-text', 'card-link', 'fade', 'gradient', 'important',
    'input', 'yellow', 'cell', 'font', 'dynamic', 'dynamic-text']) {
    await t.eventually(`#${id} is readable on dark`, () => read(find(`#${id}`)), isReadable);
  }
  await t.eventually('shadow DOM is readable on dark',
    () => read(`${find('#widget')}.shadowRoot.querySelector('div')`), isReadable);
  await t.eventually('black headings become bright', () => read(find('#heading')), m => m.contrast > 9);

  const colors = async (selector) => `${await page.style(selector, 'color')} on ${await page.style(selector, 'backgroundColor')}`;
  t.check('blue button is unchanged', await colors('#button') === `${WHITE} on rgb(26, 115, 232)`, await colors('#button'));
  t.check('orange button is unchanged', await colors('#orange') === `${WHITE} on rgb(249, 115, 22)`, await colors('#orange'));
  t.check('gradient text is unchanged', await page.style('#clipped', 'color') === 'rgba(0, 0, 0, 0)' &&
    (await page.style('#clipped', 'backgroundImage')).includes('rgb(255, 0, 0)'));
  const maskColor = await page.style('#mask', 'backgroundColor');
  t.check('masked icon is bright', Number(maskColor.match(/\d+/)[0]) > 180, maskColor);
  t.check('SVG icon is visible', await page.style('#icon', 'fill') !== 'rgb(0, 0, 0)');

  await t.set({ brightness: 70, contrast: 120, sepia: 30, grayscale: 40 });
  await t.eventually('sliders work', () => page.filter(),
    f => f === 'brightness(0.7) contrast(1.2) sepia(0.3) grayscale(0.4)');

  await page.eval(`${find('#dynamic')}.className = 'lite'`);
  await t.sleep(300);
  await t.eventually('class changes are followed', () => read(find('#dynamic-text')), isReadable);
  await page.eval(`${find('#dynamic')}.insertAdjacentHTML('beforeend', '<div class="card"><h3 id="added">new</h3></div>')`);
  await t.eventually('added content is recolored', () => read(find('#added')), isReadable);
  await page.eval(`document.head.insertAdjacentHTML('beforeend', '<style>#text { background: #fff; color: #000 }</style>')`);
  await t.eventually('late stylesheets are followed', () => read(find('#text')), isReadable);

  await t.sleep(500);
  const leftovers = await page.eval("document.querySelectorAll('[data-dimmer-m], .dimmer-measuring').length");
  t.check('no measuring markers are left behind', leftovers === 0, leftovers);
  const mutations = await page.eval(`new Promise((resolve) => {
    let count = 0;
    new MutationObserver(list => { count += list.length; }).observe(document, { subtree: true, attributes: true });
    setTimeout(() => resolve(count), 1000);
  })`);
  t.check('idle while the page does not change', mutations === 0, mutations);

  const cardIsWhite = () => page.style('#card', 'backgroundColor');
  await page.emulateMedia('print');
  await t.eventually('printing keeps the original colors', cardIsWhite, c => c === WHITE);
  await page.emulateMedia('');
  await t.set({ mode: 'smart' });
  await t.eventually('Smart gets the original colors back', cardIsWhite, c => c === WHITE);
  await t.eventually('Smart inverts the page again', () => page.filter(), f => f.startsWith('invert'));
  await t.set({ mode: 'deep' });
  await t.eventually('switching back recolors the page', () => read(find('#heading')), isReadable);
  await t.set({ enabled: false });
  await t.eventually('turning Dimmer off restores the colors', cardIsWhite, c => c === WHITE);
  await t.set({ enabled: true });

  for (const name of ['dark-oklch', 'dark-wrapper']) {
    await page.goto(t.url(name), 2600);
    const recolored = await page.eval("document.querySelectorAll('[data-dimmer-c]').length");
    await t.eventually(`${name} is left alone`, () => page.classes(), c => !c.includes('dimmer-mode-deep'));
    t.check(`${name} has no recolored elements`, recolored === 0, recolored);
  }
};
