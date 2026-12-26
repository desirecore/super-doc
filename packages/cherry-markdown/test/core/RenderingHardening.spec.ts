import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import CherryEngine from '../../src/index.engine.core';
import { isValidScheme } from '../../src/utils/sanitize';
import UrlCache from '../../src/UrlCache';
import { drawioDialog } from '../../src/utils/dialog';

const createEngine = (options: any = {}) => new CherryEngine(options);

const parse = (html: string) => {
  const container = document.createElement('div');
  container.innerHTML = html;
  return container;
};

const findUnsafeAttributes = (html: string) =>
  [...parse(html).querySelectorAll('*')].filter((el) =>
    [...el.attributes].some((attr) => attr.name.toLowerCase().startsWith('on')),
  );

describe('rendering hardening', () => {
  beforeEach(() => {
    vi.stubGlobal('BUILD_ENV', 'production');
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('keeps the complete authority and breaks bare HTTP(S) links at Chinese sentence punctuation', () => {
    const engine = createEngine();
    for (const punctuation of '，。！？；：、（）【】《》「」『』') {
      const markdown = `查看 https://example.com/条款${punctuation}后续说明`;
      const host = parse(engine.makeHtml(markdown));
      const link = host.querySelector('a');
      expect(decodeURI(link?.getAttribute('href') ?? '')).toBe('https://example.com/条款');
      expect(host.textContent).toContain(`条款${punctuation}后续说明`);
    }
    const host = parse(
      engine.makeHtml('https://user，name@example.com:8443/terms，说明 HTTPS://münich.example/条款。说明'),
    );
    expect([...host.querySelectorAll('a')].map((link) => decodeURI(link.getAttribute('href') ?? ''))).toEqual([
      'https://user，name@example.com:8443/terms',
      'https://münich.example/条款',
    ]);
  });

  it('does not split explicit, percent-encoded, non-HTTP or existing links at Chinese punctuation', () => {
    const engine = createEngine();
    const cases = [
      ['[条款](https://example.com/甲，乙。丙)', 'https://example.com/甲，乙。丙'],
      ['<https://example.com/甲，乙。丙>', 'https://example.com/甲，乙。丙'],
      ['[条款][ref]\n\n[ref]: https://example.com/甲，乙', 'https://example.com/甲，乙'],
      ['https://example.com/甲%EF%BC%8C乙', 'https://example.com/甲，乙'],
      ['https://example.com/中文/日本語/한글/🙂?q=取消#费用', 'https://example.com/中文/日本語/한글/🙂?q=取消#费用'],
      ['https://example.com/terms?q=a,b;d&lang=en#part', 'https://example.com/terms?q=a,b;d&lang=en#part'],
      ['ftp://example.com/甲，乙', 'ftp://example.com/甲，乙'],
      ['<a href="https://example.com/甲，乙">https://example.com/甲，乙</a>', 'https://example.com/甲，乙'],
    ];
    for (const [markdown, expected] of cases) {
      const host = parse(engine.makeHtml(markdown));
      expect([...host.querySelectorAll('a')].map((link) => decodeURI(link.getAttribute('href') ?? ''))).toEqual([
        expected,
      ]);
    }
    const bareDomain = parse(engine.makeHtml('www.example.com/甲，乙'));
    expect(bareDomain.querySelectorAll('a')).toHaveLength(0);
    expect(bareDomain.textContent).toContain('www.example.com/甲，乙');
    const codes = parse(
      engine.makeHtml('`https://example.com/terms，说明`\n\n```text\nhttps://example.com/terms，说明\n```'),
    );
    expect(codes.querySelectorAll('a')).toHaveLength(0);
    const unsafe = engine.makeHtml('https://example.com/terms，<script>alert(1)</script>');
    expect(parse(unsafe).querySelector('a')?.getAttribute('href')).toBe('https://example.com/terms');
    expect(parse(unsafe).querySelector('script')).toBeNull();
  });

  it('resolves nested URL cache entries completely and leaves cyclic entries unresolved', () => {
    const url = 'https://example.com/nested?test=1';
    const inner = UrlCache.set(url);
    const outer = UrlCache.set(inner);
    expect(UrlCache.get(outer)).toBe(url);
    expect(UrlCache.restoreAll(outer)).toBe(url);

    UrlCache.replace(inner, outer);
    expect(UrlCache.get(outer)).toBeUndefined();
    expect(UrlCache.restoreAll(outer)).toBe(outer);
    UrlCache.replace(inner, url);
  });

  it('escapes fenced-code language information before cache restoration', () => {
    const html = createEngine().makeHtml('```"><img src=x onerror=alert(1)>1\nx\n```');
    expect(findUnsafeAttributes(html)).toHaveLength(0);
    expect(parse(html).querySelectorAll('img')).toHaveLength(0);
  });

  it('escapes language attributes produced with a custom highlighter', () => {
    const engine = createEngine({
      engine: {
        syntax: {
          codeBlock: { highlighter: () => 'safe text' },
        },
      },
    });
    const html = engine.makeHtml('```"><img src=x onerror=alert(1)>1\nx\n```');
    expect(findUnsafeAttributes(html)).toHaveLength(0);
    expect(parse(html).querySelectorAll('img')).toHaveLength(0);
    expect(html).toContain('&quot;');
  });

  it('preserves formulas and marks invalid characters when KaTeX throws', () => {
    const katex = {
      renderToString: vi.fn(() => {
        throw new Error('invalid formula');
      }),
    };
    const engine = createEngine({
      externals: { katex },
      engine: {
        syntax: {
          mathBlock: { engine: 'katex', selfClosing: false },
          inlineMath: { engine: 'katex', selfClosing: false },
        },
      },
    });
    const html = engine.makeHtml('$$\ninvalid <img src=x onerror=alert(1)> \x08\n$$\n\n$invalid inline$');
    const host = parse(html);
    expect(host.querySelector('img')).toBeNull();
    expect(host.querySelector('.cherry-math-error')?.textContent).toBe('\\x08');
    expect(host.textContent).toContain('$invalid inline$');
    expect(katex.renderToString).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({ strict: false }));
  });

  it('escapes cached drawio data-xml values before cache restoration', () => {
    const html = createEngine().makeHtml(
      '![a](https://example.com/a.png){data-type=drawio data-xml=x" onerror="alert(1)}',
    );
    expect(findUnsafeAttributes(html)).toHaveLength(0);
    expect(parse(html).querySelectorAll('img')).toHaveLength(1);
  });

  it('does not let restored cache content create new elements', () => {
    const html = createEngine().makeHtml(
      '![a](https://example.com/a.png){data-type=drawio data-xml=x"><img src=x onerror=alert(1)>}',
    );
    expect(findUnsafeAttributes(html)).toHaveLength(0);
    expect(parse(html).querySelectorAll('img')).toHaveLength(1);
  });

  it('rejects schemes obscured with named, numeric and control-character entities', () => {
    expect(isValidScheme('javascript:alert(1)')).toBe(false);
    expect(isValidScheme('javascript&colon;alert(1)')).toBe(false);
    expect(isValidScheme('javascript&amp;colon;alert(1)')).toBe(false);
    expect(isValidScheme('java&Tab;script:alert(1)')).toBe(false);
    expect(isValidScheme('javascript&#58;alert(1)')).toBe(false);
    expect(isValidScheme('javascript&#x3A;alert(1)')).toBe(false);
    expect(isValidScheme('https://example.com/?a=1&b=2')).toBe(true);
    expect(isValidScheme('#anchor')).toBe(true);
  });

  it('does not emit executable link schemes', () => {
    const html = createEngine().makeHtml('[Open](javascript&colon;alert(1))');
    expect(parse(html).querySelectorAll('a')).toHaveLength(0);
    expect(findUnsafeAttributes(html)).toHaveLength(0);
  });

  it('escapes restored URLs so they cannot close href attributes', () => {
    const inner = UrlCache.set('https://a.com" onerror="alert(1)');
    const html = `<a href="${UrlCache.restoreAll(inner)}">x</a>`;
    expect(findUnsafeAttributes(html)).toHaveLength(0);
  });

  it('rejects reference-style links rewritten to unsafe URLs', () => {
    const engine = createEngine({ callback: { urlProcessor: () => 'javascript:alert(1)' } });
    const html = engine.makeHtml('[Open][ref]\n\n[ref]: https://example.com');
    expect(parse(html).querySelector('a')).toBeNull();
  });

  it('invalidates cached link and image markup in nested paragraphs after an async rewrite', () => {
    vi.useFakeTimers();
    const callbacks = new Map<string, (value: string) => void>();
    const engine = createEngine({
      callback: {
        urlProcessor: (url, _type, callback) => {
          callbacks.set(url, callback);
          return url;
        },
      },
    });
    const markdown = '- [link](/old-link)\n- ![image](/old-image)\n\n> [quote](/old-quote)';
    const cherry = engine.$cherry;
    cherry.getMarkdown = () => markdown;
    cherry.previewer = { refresh: vi.fn() };
    cherry.$event = { emit: vi.fn() };
    const original = engine.makeHtml(markdown);
    expect(original).toContain('/old-link');
    expect(original).toContain('/old-image');
    expect(original).toContain('/old-quote');

    callbacks.get('/old-link')?.('/new-link');
    callbacks.get('/old-image')?.('/new-image');
    callbacks.get('/old-quote')?.('/new-quote');
    vi.advanceTimersByTime(1000);

    expect(cherry.previewer.refresh).toHaveBeenCalledTimes(1);
    const updated = cherry.previewer.refresh.mock.calls[0][0];
    expect(updated).toContain('/new-link');
    expect(updated).toContain('/new-image');
    expect(updated).toContain('/new-quote');
    expect(updated).not.toMatch(/\/old-(link|image|quote)/);
    engine.destroy();
  });

  it('keeps legitimate data URI images renderable', () => {
    const html = createEngine().makeHtml('![a](data:image/svg+xml,%3Csvg%2F%3E)');
    expect(parse(html).querySelectorAll('img')).toHaveLength(1);
  });

  it('escapes footnote keys in HTML attributes', () => {
    const key = 'a"><img src=x onerror=alert(1)>';
    const html = createEngine().makeHtml(`text[^${key}]\n\n[^${key}]: note`);
    expect(findUnsafeAttributes(html)).toHaveLength(0);
    expect(parse(html).querySelectorAll('img')).toHaveLength(0);
  });

  it('validates schemes of auto-closed links in streaming mode', () => {
    const html = createEngine({ engine: { global: { flowSessionContext: true } } }).makeHtml(
      '[x](javascript&colon;alert(1)',
    );
    expect(findUnsafeAttributes(html)).toHaveLength(0);
    expect(parse(html).querySelector('a')).toBeNull();
  });

  it('does not let host attrRender output survive as executable attributes', () => {
    const html = createEngine({
      engine: { syntax: { autoLink: { attrRender: () => 'onerror="alert(1)"' } } },
    }).makeHtml('https://example.com');
    expect(findUnsafeAttributes(html)).toHaveLength(0);
  });

  it('keeps image decoration classes derived from a fixed whitelist', () => {
    const html = createEngine().makeHtml('![a#"><img src=x onerror=alert(1)>](https://example.com/a.png)');
    expect(findUnsafeAttributes(html)).toHaveLength(0);
    expect(parse(html).querySelectorAll('img')).toHaveLength(1);
    const className = parse(html).querySelector('img')?.getAttribute('class') ?? '';
    expect(className).not.toContain('onerror');
    expect(className).not.toContain('<img');
  });

  it('escapes cached inline base64 image blobs before cache restoration', () => {
    // GHSA-ww5r-cmg5-3mpm PoC: imgBase64Reg 分支在缓存值未转义时会让 blob 内的 " 闭合 src 属性
    const html = createEngine().makeHtml('![a](data:image/png;base64,"><svg/onload=alert(1)><img/src=")');
    expect(findUnsafeAttributes(html)).toHaveLength(0);
    expect(parse(html).querySelectorAll('svg')).toHaveLength(0);
    expect(html).not.toMatch(/<svg[^>]*onload/i);
  });

  it('escapes cached raw data URI blobs before cache restoration', () => {
    // base64Reg 分支：HTML 原文中直接出现的 data URI，经缓存还原后也不得能闭合属性
    const html = createEngine().makeHtml('<img src="data:image/png;base64,abc"><svg onload=alert(1)><img src="y">');
    expect(findUnsafeAttributes(html)).toHaveLength(0);
    expect(html).not.toMatch(/<svg[^>]*onload/i);
  });

  it('escapes cached long text runs before cache restoration', () => {
    // longTextReg 分支：>=6000 非空白字符会被缓存，还原时不转义会导致 XSS
    const payload = `${'a'.repeat(6000)}"><svg/onload=alert(1)><img/src="`;
    const html = createEngine().makeHtml(payload);
    expect(findUnsafeAttributes(html)).toHaveLength(0);
    expect(parse(html).querySelectorAll('svg')).toHaveLength(0);
    expect(html).not.toMatch(/<svg[^>]*onload/i);
  });

  it('prevents cached text placeholders from being forged within and across documents', () => {
    const engine = createEngine();
    const secret = 'private'.repeat(900);
    const placeholder = `~bigDataBegin${engine.hash(secret)}bigDataEnd~`;
    const html = engine.makeHtml(`${secret} ${placeholder}`);
    expect(parse(html).textContent).toContain(placeholder);
    const nextHtml = engine.makeHtml(placeholder);
    expect(parse(nextHtml).textContent).toContain(placeholder);
    expect(nextHtml).not.toContain(secret);
  });

  it('keeps legitimate inline base64 images renderable after the cache fix', () => {
    // 正常 base64 图片：转义对合法字符集是幂等空操作，图片仍可正常渲染
    const b64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';
    const html = createEngine().makeHtml(`![pic](data:image/png;base64,${b64})`);
    const img = parse(html).querySelector('img');
    expect(img).not.toBeNull();
    expect(img?.getAttribute('src')).toBe(`data:image/png;base64,${b64}`);
  });
});

describe('drawio dialog message handling', () => {
  it('ignores messages from an unexpected origin', () => {
    const onSubmit = vi.fn();
    drawioDialog('https://draw.example.com/editor', '', '<xml/>', onSubmit);
    window.dispatchEvent(
      new MessageEvent('message', {
        data: { eventName: 'getData:success', value: { xmlData: '<xml/>', base64: 'abc' } },
        origin: 'https://evil.example',
      }),
    );
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('compares the configured iframe URL literally when reopening the dialog', () => {
    const onSubmit = vi.fn();
    drawioDialog('/editor/v1-release.html', '', '<xml/>', onSubmit);
    drawioDialog('/editor/v1.release.html', '', '<xml/>', onSubmit);
    expect(document.querySelector<HTMLIFrameElement>('.cherry-dialog-iframe')?.src).toBe(
      new URL('/editor/v1.release.html', window.location.href).href,
    );
  });
});
