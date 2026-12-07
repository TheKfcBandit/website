import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';
import { initSocials } from '../js/socials.js';

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');

function setup(t) {
  const dom = new JSDOM(html, { url: 'https://example.test/' });
  const doc = dom.window.document;
  const nav = doc.querySelector('nav');
  initSocials(nav);
  t.after(() => dom.window.close());
  return {
    dom, doc,
    main: nav.querySelector('.nav-main'), logs: nav.querySelector('.nav-logs'),
    more: nav.querySelector('.nav-more'), back: nav.querySelector('.nav-back'),
  };
}

test('every profile is a real https link', t => {
  const { doc } = setup(t);
  const links = [...doc.querySelectorAll('nav a')];
  assert.ok(links.length > 0);
  for (const a of links) {
    assert.equal(new URL(a.href).protocol, 'https:');
    assert.ok(a.getAttribute('aria-label'));
  }
});

test('the nested row starts inert and opens from the more button', t => {
  const { doc, main, logs, more, back } = setup(t);
  assert.ok(logs.hasAttribute('inert'));
  assert.ok(!main.hasAttribute('inert'));
  assert.equal(more.getAttribute('aria-expanded'), 'false');
  more.click();
  assert.ok(main.hasAttribute('inert'));
  assert.ok(!logs.hasAttribute('inert'));
  assert.equal(more.getAttribute('aria-expanded'), 'true');
  assert.equal(doc.activeElement, back);
});

test('back and Escape return to the main row and restore focus', t => {
  const { dom, doc, main, logs, more, back } = setup(t);
  more.click(); back.click();
  assert.ok(logs.hasAttribute('inert'));
  assert.ok(!main.hasAttribute('inert'));
  assert.equal(doc.activeElement, more);
  more.click();
  back.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  assert.ok(logs.hasAttribute('inert'));
  assert.equal(doc.activeElement, more);
});
