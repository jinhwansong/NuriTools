import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateManifest } from '@nuritools/core-sdk';
import { SHARED_AI_MODELS, CATALOG_PRODUCTS, validateAllCatalogManifests, getProductById } from '../dist/index.js';

test('all catalog products conform to ProductManifest schema and exclude STT/OCR', () => {
  const check = validateAllCatalogManifests();
  assert.equal(check.valid, true, `Invalid manifests: ${check.invalidIds.join(', ')}`);
  assert.ok(CATALOG_PRODUCTS.length >= 12);
  const mvp1 = getProductById('meta-cleaner');
  assert.ok(mvp1);
  assert.equal(mvp1.devStatus, 'beta');
  assert.equal(mvp1.platformMode, 'hybrid');
  for (const product of CATALOG_PRODUCTS) {
    const combined = `${product.name} ${product.tagline} ${product.summary}`;
    assert.equal(/\b(STT|OCR|회의록|화자\s*분리|자동\s*자막)\b/i.test(combined), false, `Forbidden overlap in ${product.id}`);
  }
});

test('only working web previews are advertised and no installers or models ship', () => {
  assert.deepEqual(SHARED_AI_MODELS, []);
  assert.equal(getProductById('openmodel-hub').devStatus, 'planned');
  assert.deepEqual(CATALOG_PRODUCTS.filter(p => p.webSupport.available).map(p => p.id),
    [
      'meta-cleaner',
      'document-cleaner',
      'safe-pdf',
      'color-access-guard',
      'faceshield-local',
      'safe-qr-linkcheck',
      'clean-archive',
      'cleanspace-finder',
      'easyread-companion',
    ]);
  for (const p of CATALOG_PRODUCTS) {
    assert.deepEqual(p.artifacts, []);
    assert.equal(p.desktopSupport.available, false);
    assert.equal(p.desktopSupport.standaloneInstaller, false);
    assert.equal(p.instantWebPath, p.devStatus === 'planned' ? undefined : '/tools/' + p.slug + '/');
  }
  const hub = getProductById('openmodel-hub');
  assert.equal(validateManifest({...hub, desktopSupport: {...hub.desktopSupport, available:true}}), false);
  assert.equal(validateManifest({...hub, artifacts:[{os:'windows', url:'https://example.org/app',sha256:'0'.repeat(64)}]}), false);
});
