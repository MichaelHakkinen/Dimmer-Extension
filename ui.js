/**
 * Dimmer Dark Mode - Shared behavior of the popup and the settings page
 */

(function () {
  'use strict';

  const SVG_NS = 'http://www.w3.org/2000/svg';

  function createIcon(name) {
    const svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('class', 'icon');
    svg.setAttribute('aria-hidden', 'true');
    const use = document.createElementNS(SVG_NS, 'use');
    use.setAttribute('href', `../icons/ui.svg#${name}`);
    svg.append(use);
    return svg;
  }

  /** Returns showToast(message, onUndo). The element must be a live region. */
  function createToast(toast) {
    let timer = null;
    const hide = () => toast.classList.remove('show');

    // Don't take the Undo button away while someone is about to use it
    const isInUse = () => toast.matches(':hover') || toast.contains(document.activeElement);
    const hideAfter = (delay) => {
      clearTimeout(timer);
      timer = setTimeout(() => (isInUse() ? hideAfter(1000) : hide()), delay);
    };

    return function showToast(message, onUndo) {
      const text = document.createElement('span');
      text.textContent = message;
      toast.replaceChildren(text);
      if (onUndo) {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'btn-text';
        button.textContent = 'Undo';
        button.addEventListener('click', () => {
          hide();
          onUndo();
        });
        toast.append(button);
      }
      toast.classList.add('show');
      hideAfter(onUndo ? 6000 : 3000);
    };
  }

  /**
   * Keeps a <ul> of sites up to date. It is only rebuilt when its content changes,
   * so saving another setting doesn't take the keyboard focus away.
   */
  function createSiteList({ list, itemClass, emptyClass, fallbackFocus, onRemove }) {
    let shown = null;

    return function render(sites, emptyMessage) {
      const key = JSON.stringify([sites, emptyMessage]);
      if (key === shown) return;
      shown = key;

      const buttons = () => [...list.querySelectorAll('button')];
      const focused = buttons().indexOf(document.activeElement);

      list.replaceChildren(...sites.map((site) => {
        const item = document.createElement('li');
        item.className = itemClass;
        const name = document.createElement('span');
        name.textContent = site;
        name.title = site; // long names are shortened in the popup
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'btn-icon btn-remove';
        button.setAttribute('aria-label', `Remove ${site}`);
        button.title = 'Remove';
        button.append(createIcon('x'));
        button.addEventListener('click', () => onRemove(site));
        item.append(name, button);
        return item;
      }));
      if (!sites.length) {
        const empty = document.createElement('li');
        empty.className = emptyClass;
        empty.textContent = emptyMessage;
        list.append(empty);
      }

      if (focused >= 0) (buttons()[Math.min(focused, sites.length - 1)] || fallbackFocus).focus();
    };
  }

  /** Remove a site and offer to put it back where it was */
  function removeSite(store, site, showToast) {
    const index = store.config.excludedSites.indexOf(site);
    if (index < 0) return;
    store.save({ excludedSites: store.config.excludedSites.filter(s => s !== site) });
    showToast(`Removed ${site}`, () => {
      const list = [...store.config.excludedSites];
      if (list.includes(site)) return;
      list.splice(index, 0, site);
      store.save({ excludedSites: list });
    });
  }

  /** Add what was typed to the site list. Returns whether the field can be cleared. */
  function addSite(store, input, showToast) {
    const site = DimmerCommon.cleanDomain(input);
    if (!site) return false;
    if (store.config.excludedSites.includes(site)) {
      showToast(`${site} is already in the list`);
    } else {
      store.save({ excludedSites: [...store.config.excludedSites, site] });
      showToast(`Added ${site}`);
    }
    return true;
  }

  /** Show the shortcuts that are really set, in elements with data-shortcut="<command>" */
  function showShortcuts() {
    chrome.commands.getAll((commands) => {
      for (const element of document.querySelectorAll('[data-shortcut]')) {
        const command = commands.find(c => c.name === element.dataset.shortcut);
        const keys = command && command.shortcut ? command.shortcut.split('+') : [];
        if (!keys.length) {
          element.textContent = 'Not set';
          continue;
        }
        element.replaceChildren(...keys.flatMap((key, i) => {
          const kbd = document.createElement('kbd');
          kbd.textContent = key;
          return i ? ['+', kbd] : [kbd];
        }));
      }
    });
  }

  globalThis.DimmerUI = { createToast, createSiteList, removeSite, addSite, showShortcuts };
})();
