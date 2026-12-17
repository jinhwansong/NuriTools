import { test } from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  AccessibilityToolbar,
  AppShell,
  StatusBadge,
  PlatformBadge,
  FileDropZone,
  JobProgressPanel,
  DesktopBridgeBanner,
  QualityParityNotice,
  LicenseNoticeCard,
} from '../dist/index.js';

test('Korean labels, colorblind symbols, data-status attributes, file picker, live progress', () => {
  const html = renderToStaticMarkup(
    React.createElement(
      AppShell,
      {
        settings: { fontScale: 115, highContrast: true, reduceMotion: true },
      },
      React.createElement(AccessibilityToolbar, {
        value: { fontScale: 115, highContrast: true, reduceMotion: true },
        onChange() {},
      }),
      React.createElement(StatusBadge, { status: 'released' }),
      React.createElement(StatusBadge, { status: 'beta' }),
      React.createElement(StatusBadge, { status: 'planned' }),
      React.createElement(PlatformBadge, { platform: 'hybrid' }),
      React.createElement(FileDropZone, { onFiles() {} }),
      React.createElement(JobProgressPanel, {
        percent: 40,
        message: '처리 중',
        onCancel() {},
      }),
      React.createElement(DesktopBridgeBanner, {
        href: '/launcher/',
        feature: '폴더 일괄 정화',
      }),
      React.createElement(QualityParityNotice, null, '100% 바이트 일치'),
      React.createElement(LicenseNoticeCard, {
        codeLicense: 'MIT',
        modelLicenses: [],
      }),
    ),
  );

  assert.match(html, /본문 바로가기/);
  assert.match(html, /data-contrast="true"/);
  assert.match(html, /data-status="released"/);
  assert.match(html, /●/);
  assert.match(html, /출시됨/);
  assert.match(html, /data-status="beta"/);
  assert.match(html, /◐/);
  assert.match(html, /베타/);
  assert.match(html, /data-status="planned"/);
  assert.match(html, /○/);
  assert.match(html, /개발 예정/);
  assert.match(html, /data-platform="hybrid"/);
  assert.match(html, /type="file"/);
  assert.match(html, /aria-live="polite"/);
});

test('JobProgressPanel renders role="alert" on error and renders result slot', () => {
  const html = renderToStaticMarkup(
    React.createElement(
      JobProgressPanel,
      {
        percent: 100,
        message: '작업 실패',
        error: '지원하지 않는 형식입니다.',
        status: 'failed',
      },
      React.createElement('span', null, '복구 안내 슬롯'),
    ),
  );

  assert.match(html, /role="alert"/);
  assert.match(html, /지원하지 않는 형식입니다\./);
  assert.match(html, /복구 안내 슬롯/);
});
