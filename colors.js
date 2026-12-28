/**
 * Dimmer Dark Mode - Color engine for Charcoal mode
 * Reads the colors a page really uses and replaces light surfaces with dark ones,
 * then adjusts text wherever it would be hard to read on the result.
 *
 * Replacement colors live in one shared stylesheet. Elements are linked to them with
 * a data attribute, so the page's own classes and inline styles are never touched.
 */

(function () {
  'use strict';

  const PAGE_BG = { r: 22, g: 24, b: 26, a: 1 };        // same as Mode 4 in content.css
  const TEXT = { r: 226, g: 232, b: 240, a: 1 };
  const LIGHT_SURFACE = 0.35;   // luminance above which a background is replaced
  const COLOR_ATTR = 'data-dimmer-c';
  const MEASURE_ATTR = 'data-dimmer-m';
  const SKIP_TAGS = new Set(['HTML', 'HEAD', 'SCRIPT', 'STYLE', 'LINK', 'META', 'TITLE', 'BR',
    'IMG', 'VIDEO', 'CANVAS', 'PICTURE', 'SOURCE', 'IFRAME', 'EMBED', 'OBJECT']);
  const SVG_SHAPES = new Set(['path', 'circle', 'rect', 'polygon', 'polyline', 'line', 'ellipse', 'text', 'tspan']);
  const SVG_ICON_MAX_SIZE = 64;
  const SIDES = ['top', 'right', 'bottom', 'left'];

  // --- Color helpers -------------------------------------------------------

  // Let the browser convert formats like oklch(), lab() or color() to plain RGB
  let colorContext = null;
  function convertColor(str) {
    if (!colorContext) {
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = 1;
      colorContext = canvas.getContext('2d', { willReadFrequently: true });
      if (!colorContext) return null;
    }
    colorContext.clearRect(0, 0, 1, 1);
    colorContext.fillStyle = 'transparent'; // stays in place if str can't be parsed
    colorContext.fillStyle = str;
    colorContext.fillRect(0, 0, 1, 1);
    const [r, g, b, a] = colorContext.getImageData(0, 0, 1, 1).data;
    return { r, g, b, a: a / 255 };
  }

  const converted = new Map();
  function parseColor(str) {
    if (!str) return null;
    const m = str.match(/^rgba?\(([^)]+)\)/);
    if (!m) {
      if (converted.size > 2000) converted.clear();
      if (!converted.has(str)) converted.set(str, convertColor(str));
      return converted.get(str);
    }
    const parts = m[1].split(/[\s,/]+/).filter(Boolean).map(Number);
    return { r: parts[0], g: parts[1], b: parts[2], a: parts.length > 3 ? parts[3] : 1 };
  }

  function luminance({ r, g, b }) {
    const lin = (c) => {
      c /= 255;
      return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
    };
    return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
  }

  function contrast(a, b) {
    const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
    return (hi + 0.05) / (lo + 0.05);
  }

  function blend(top, below) {
    const mix = (k) => top[k] * top.a + below[k] * (1 - top.a);
    return { r: mix('r'), g: mix('g'), b: mix('b'), a: 1 };
  }

  function toHsl({ r, g, b }) {
    r /= 255; g /= 255; b /= 255;
    const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
    const l = (max + min) / 2;
    if (!d) return { h: 0, s: 0, l };
    const s = d / (1 - Math.abs(2 * l - 1));
    const h = max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
    return { h: h * 60, s, l };
  }

  function fromHsl({ h, s, l }, a) {
    const f = (n) => {
      const k = (n + h / 30) % 12;
      return Math.round(255 * (l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1))));
    };
    return { r: f(0), g: f(8), b: f(4), a };
  }

  const css = (c) => `rgba(${Math.round(c.r)},${Math.round(c.g)},${Math.round(c.b)},${+c.a.toFixed(3)})`;

  /** Dark version of a light color: keeps the hue, whites and grays become slate */
  function darken(color, base) {
    const { h, s, l } = toHsl(color);
    const isGray = s < 0.12 || l > 0.97;
    return fromHsl({ h: isGray ? 210 : h, s: isGray ? 0.08 : Math.min(s, 0.5), l: base + (1 - l) * 0.35 }, color.a);
  }

  const isLight = (c) => c.a >= 0.4 && luminance(c) > LIGHT_SURFACE;
  const mapSurface = (c) => (isLight(c) ? darken(c, 0.13) : c);

  /** Return a readable version of a text color, or the same object if it is fine */
  function mapText(color, bg) {
    if (color.a < 0.1) return color; // hidden on purpose
    const current = contrast(blend(color, bg), bg);
    const onDark = luminance(bg) < 0.18;
    // Brand buttons often have modest contrast by design (white on orange), so a
    // colored surface that was kept only gets fixed when text is really unreadable
    if (current >= (onDark ? 4.5 : 2.5)) return color;
    const hsl = toHsl(color);
    // Mirror black and gray text, so the darkest text becomes the brightest and
    // headings keep standing out. Colored text is only shifted as far as needed.
    if (onDark && (hsl.s < 0.15 || hsl.l < 0.15)) hsl.l = Math.max(hsl.l, 0.92 - hsl.l * 0.8);
    for (let step = 0; step <= 20; step++) {
      const l = onDark ? hsl.l + (1 - hsl.l) * step / 20 : hsl.l * (1 - step / 20);
      const candidate = fromHsl({ ...hsl, l }, 1);
      if (contrast(candidate, bg) >= 4.5) return candidate;
    }
    return onDark ? TEXT : { r: 0, g: 0, b: 0, a: 1 };
  }

  // --- Shared stylesheet ---------------------------------------------------

  let sheet = null;
  let enabled = false;
  const ruleIds = new Map(); // declarations -> value of the data attribute

  function getSheet() {
    if (!sheet) {
      sheet = new CSSStyleSheet({ media: 'screen' }); // printing keeps the site's colors
      sheet.insertRule(`[${MEASURE_ATTR}]:not(#_):not(#_) { transition: none !important; }`);
      sheet.disabled = !enabled;
    }
    return sheet;
  }

  function ruleFor(declarations) {
    let id = ruleIds.get(declarations);
    if (id === undefined) {
      id = String(ruleIds.size);
      ruleIds.set(declarations, id);
      // :not(#_) raises priority above the site's own !important rules
      getSheet().insertRule(`[${COLOR_ATTR}="${id}"]:not(#_):not(#_) { ${declarations} }`, sheet.cssRules.length);
    }
    return id;
  }

  function adopt(root) {
    const own = getSheet();
    if (!root.adoptedStyleSheets.includes(own)) root.adoptedStyleSheets = [...root.adoptedStyleSheets, own];
  }

  function setEnabled(value) {
    enabled = value;
    if (sheet) sheet.disabled = !value;
    if (value) adopt(document);
  }

  // --- Elements ------------------------------------------------------------

  // The color visible behind each element's text; null when it is a picture
  const surfaces = new WeakMap();

  function surfaceBehind(el) {
    let node = el;
    while ((node = node.parentElement || node.getRootNode().host)) {
      if (surfaces.has(node)) return surfaces.get(node);
    }
    return PAGE_BG;
  }

  function addText(out, property, value, surface) {
    const color = parseColor(value);
    if (!color || !surface) return;
    const mapped = mapText(color, surface);
    if (mapped !== color) out.push(`${property}: ${css(mapped)} !important;`);
  }

  function computeSvg(el, style, out) {
    if (!SVG_SHAPES.has(el.localName)) return;
    const surface = surfaceBehind(el);
    const svg = el.ownerSVGElement;
    if (!svg || !surface) return;
    const isText = el.localName === 'text' || el.localName === 'tspan';
    const isIcon = svg.getBoundingClientRect().width <= SVG_ICON_MAX_SIZE;
    // Icon and label colors only change when they would vanish; artwork keeps its fills
    const vanishes = (value) => {
      const c = parseColor(value);
      return c && c.a >= 0.1 && contrast(blend(c, surface), surface) < 2;
    };
    if ((isIcon || isText) && vanishes(style.fill)) addText(out, 'fill', style.fill, surface);
    if (vanishes(style.stroke)) addText(out, 'stroke', style.stroke, surface);
  }

  function computeHtml(el, style, out) {
    const behind = surfaceBehind(el);
    const image = style.backgroundImage;
    const clipsText = /text/.test(style.webkitBackgroundClip || style.backgroundClip);
    const bg = parseColor(style.backgroundColor) || { ...PAGE_BG, a: 0 };
    let surface = behind;

    const mask = style.maskImage || style.webkitMaskImage;
    if (mask && mask.includes('url(')) {
      // Icon drawn as a colored box behind a mask: its background is the glyph color
      if (bg.a > 0) addText(out, 'background-color', style.backgroundColor, surface);
      return surface;
    }

    if (!clipsText) {
      const mapped = mapSurface(bg);
      if (mapped !== bg) out.push(`background-color: ${css(mapped)} !important;`);
      if (mapped.a > 0.02) surface = blend(mapped, behind || PAGE_BG);

      if (image.includes('url(')) {
        if (el === document.body) {
          out.push('background-image: none !important;'); // page texture
        } else if (mapped.a < 0.5) {
          const rect = el.getBoundingClientRect();
          if (rect.width > 200 && rect.height > 60) surface = null;
        }
      } else if (image.includes('gradient(')) {
        let first = null;
        const darkImage = image.replace(/(?:rgba?|hsla?|oklch|oklab|lab|lch|color)\([^()]*\)/g, (text) => {
          const color = parseColor(text);
          if (!color) return text;
          const result = mapSurface(color);
          if (!first && result.a > 0.5) first = result;
          return result === color ? text : css(result);
        });
        if (darkImage !== image) out.push(`background-image: ${darkImage} !important;`);
        if (first) surface = blend(first, surface || PAGE_BG);
      }
      addText(out, 'color', style.color, surface);
    }

    for (const side of SIDES) {
      if (style.getPropertyValue(`border-${side}-style`) === 'none' ||
          style.getPropertyValue(`border-${side}-width`) === '0px') continue;
      const color = parseColor(style.getPropertyValue(`border-${side}-color`));
      if (color && isLight(color)) out.push(`border-${side}-color: ${css(darken(color, 0.24))} !important;`);
    }
    return surface;
  }

  const sameSurface = (a, b) => a === b || (!!a && !!b && css(a) === css(b));

  /**
   * Recolor a batch of elements (parents before children). Our own colors are lifted
   * for the whole batch at once, so the browser recalculates styles only twice.
   * Returns elements whose surface changed: their contents need another look.
   */
  function process(elements) {
    const batch = elements.filter(el => !SKIP_TAGS.has(el.tagName));
    if (!batch.length || !enabled) return [];
    for (const el of batch) {
      el.setAttribute(MEASURE_ATTR, '');
      el.removeAttribute(COLOR_ATTR);
    }

    const changed = [];
    const results = batch.map((el) => {
      const style = getComputedStyle(el);
      const out = [];
      if (el instanceof SVGElement) {
        computeSvg(el, style, out);
      } else {
        const surface = computeHtml(el, style, out);
        if (surfaces.has(el) && !sameSurface(surfaces.get(el), surface)) changed.push(el);
        surfaces.set(el, surface);
      }
      return out.join(' ');
    });

    batch.forEach((el, i) => { if (results[i]) el.setAttribute(COLOR_ATTR, ruleFor(results[i])); });
    // Apply the new colors while transitions are still off, so nothing fades from light
    for (const el of batch) void getComputedStyle(el).color;
    for (const el of batch) el.removeAttribute(MEASURE_ATTR);
    return changed;
  }

  globalThis.DimmerColors = {
    parseColor,
    luminance,
    adopt,
    setEnabled,
    process,
    get enabled() { return enabled; }
  };
})();
