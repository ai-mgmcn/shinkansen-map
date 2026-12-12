import { describe, expect, it } from 'vitest';
import { startupErrorHtml, startupLang } from '../src/startup';

describe('startupErrorHtml', () => {
  it('says the data could not be loaded, in each language, with a reload button', () => {
    expect(startupErrorHtml('ja')).toContain('読み込めませんでした');
    expect(startupErrorHtml('en')).toContain('could not be loaded');
    expect(startupErrorHtml('zh')).toContain('无法加载');
    for (const l of ['ja', 'en', 'zh'] as const) {
      const h = startupErrorHtml(l);
      expect(h).toContain('role="alert"');
      expect(h).toContain('id="startup-reload"');
    }
  });
});

describe('startupLang', () => {
  it('is the saved choice, else the browser language', () => {
    expect(startupLang('zh', ['en-US'])).toBe('zh');
    expect(startupLang(null, ['en-US'])).toBe('en');
    expect(startupLang(undefined, undefined)).toBe('ja');
  });
});
