import { afterEach, describe, expect, it, vi } from 'vitest';
import Cherry from '../../src/Cherry';
import CherryStream from '../../src/CherryStream';
import Editor from '../../src/Editor';
import CherryEvent from '../../src/Event';
import Previewer from '../../src/Previewer';
import MenuBase from '../../src/toolbars/MenuBase';
import PreviewerBubble from '../../src/toolbars/PreviewerBubble';
import Toc from '../../src/toolbars/Toc';
import TableHandler from '../../src/utils/tableContentHandler';
import LazyLoadImg from '../../src/utils/lazyLoadImg';
import createPasteHelper from '../../src/utils/pasteHelper';

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('editor upstream regressions', () => {
  it('unsubscribes formatted change events using the original callback', () => {
    const cherry = Object.create(Cherry.prototype);
    cherry.$event = new CherryEvent('test');
    cherry.formattedEventHandlers = new WeakMap();
    const callback = vi.fn();
    cherry.on('afterChange', callback);
    cherry.$event.emit('afterChange', { markdownText: 'old', html: '<p>old</p>' });
    cherry.off('afterChange', callback);
    cherry.$event.emit('afterChange', { markdownText: 'new', html: '<p>new</p>' });
    expect(callback).toHaveBeenCalledExactlyOnceWith('old', '<p>old</p>');
  });

  it('unsubscribes formatted events and preserves linked headings in the streaming editor', () => {
    const stream = Object.create(CherryStream.prototype);
    stream.$event = new CherryEvent('stream');
    stream.formattedEventHandlers = new WeakMap();
    stream.getHtml = () => '<h1 id="heading"><a class="anchor" href="#heading"></a><a href="/doc">Text</a></h1>';
    const callback = vi.fn();
    stream.on('afterChange', callback);
    stream.$event.emit('afterChange', { markdownText: 'old', html: '<p>old</p>' });
    stream.off('afterChange', callback);
    stream.$event.emit('afterChange', { markdownText: 'new', html: '<p>new</p>' });
    expect(callback).toHaveBeenCalledExactlyOnceWith('old', '<p>old</p>');
    expect(stream.getToc()[0]).toMatchObject({ id: 'heading', text: '<a href="/doc">Text</a>' });
  });

  it('cancels streaming hash navigation and ignores new renders after destruction', () => {
    vi.useFakeTimers();
    const stream = Object.create(CherryStream.prototype);
    const scroll = vi.fn();
    const engine = { destroy: vi.fn(), makeHtml: vi.fn() };
    const previewer = { destroy: vi.fn(), update: vi.fn(), refresh: vi.fn() };
    Object.assign(stream, {
      $event: new CherryEvent('stream'),
      autoScrollByHashTimer: setTimeout(scroll),
      engine,
      previewer,
    });

    stream.destroy();
    stream.destroy();
    stream.setValue('late update');
    stream.refreshPreviewer();
    vi.runAllTimers();
    expect(scroll).not.toHaveBeenCalled();
    expect(engine.destroy).toHaveBeenCalledTimes(1);
    expect(previewer.destroy).toHaveBeenCalledTimes(1);
    expect(engine.makeHtml).not.toHaveBeenCalled();
  });

  it('preserves the text of linked headings in the table of contents', () => {
    const cherry = Object.create(Cherry.prototype);
    cherry.getHtml = () => '<h1 id="heading"><a class="anchor" href="#heading"></a><a href="/doc">Text</a></h1>';
    expect(cherry.getToc()[0]).toMatchObject({ id: 'heading', text: '<a href="/doc">Text</a>' });
  });

  it('uses literal text for TOC labels and keeps the contents of heading links', () => {
    const toc = Object.create(Toc.prototype);
    const title = 'Read "the guide"';
    const tocListDom = document.createElement('div');
    Object.assign(toc, {
      tocListDom,
      $cherry: {
        status: { previewer: 'hide' },
        engine: { hash: (value: string) => value },
        getToc: () => [{ id: 'guide', level: 1, text: `<a href="/docs">${title}</a>`, isInBlockquote: false }],
      },
    });
    toc.updateTocList();
    const anchor = tocListDom.querySelector('a')!;
    expect(anchor.title).toBe(title);
    expect(anchor.textContent?.trim()).toBe(title);
    expect(anchor.dataset.id).toBe('#guide');
    expect(tocListDom.querySelectorAll('a')).toHaveLength(1);
  });

  it('counts blank lines but excludes markdown markers from English words', () => {
    const editor = Object.create(Editor.prototype);
    editor.$cherry = { getMarkdown: () => '- hello-world\n\n  \n---\n| --- |' };
    expect(editor.wordCount(1)).toMatchObject({ words: 1, lines: 5 });
    expect(editor.wordCount(3)).toMatchObject({ englishWords: 1 });
  });

  it('keeps the paste state local to each editor', () => {
    const first = createPasteHelper();
    const second = createPasteHelper();
    first.init({}, {}, 'hello', '*hello*');
    second.init({}, {}, 'world', '**world**');
    expect(first.html).toBe('hello');
    expect(first.md).toBe('*hello*');
    expect(second.md).toBe('**world**');
  });

  it('does not overwrite a newly selected string when an async menu has no replacement', async () => {
    let resolve: (result?: string) => void;
    const result = new Promise<string | undefined>((done) => {
      resolve = done;
    });
    const getSelections = vi.fn(() => ['old']);
    const replaceSelections = vi.fn();
    const menu = Object.create(MenuBase.prototype);
    Object.assign(menu, {
      $cherry: { status: {} },
      editor: { editor: { getSelections, replaceSelections, focus: vi.fn() } },
      onClick: () => result,
      updateMarkdown: true,
    });
    menu.fire(undefined);
    getSelections.mockReturnValue(['new']);
    resolve!(undefined);
    await result;
    await Promise.resolve();
    expect(replaceSelections).not.toHaveBeenCalled();
  });

  it('releases the CodeMirror editor and observers exactly once', () => {
    const editor = Object.create(Editor.prototype);
    const disconnect = vi.fn();
    const toTextArea = vi.fn();
    Object.assign(editor, { resizeObserver: { disconnect }, animation: {}, editor: { toTextArea } });
    editor.destroy();
    editor.destroy();
    expect(disconnect).toHaveBeenCalledTimes(1);
    expect(toTextArea).toHaveBeenCalledTimes(1);
  });

  it('does not queue a new document render after Cherry destruction', () => {
    const cherry = Object.create(Cherry.prototype);
    cherry.isDestroyed = true;
    const getValue = vi.fn();
    cherry.editText(undefined, { getValue });
    expect(getValue).not.toHaveBeenCalled();
  });

  it('maps table cells to their real source offsets including escaped pipes', () => {
    const handler = Object.create(TableHandler.prototype);
    const source = 'one \\| two | target';
    const offset = handler.$getTdOffset(source, true, 0, 1);
    expect(offset.currentTd).toBe('target');
    expect(source.slice(offset.preCh, offset.preCh + offset.plusCh)).toBe('target');
  });

  it('maps the last quoted table row without shifting the line number', () => {
    const handler = Object.create(TableHandler.prototype);
    const source = '> | Heading | More |\n> | --- | --- |\n> | abc | target |';
    const offset = handler.$getBlockquoteTdOffset(source, false, 0, 1);
    expect(offset.preLine).toBe(2);
    expect(source.split('\n')[offset.preLine].slice(offset.preCh, offset.preCh + offset.plusCh)).toBe('target');
  });
});

describe('preview lifecycle upstream regressions', () => {
  const createPreviewer = () => {
    const previewerDom = document.createElement('div');
    const $cherry = {
      getInstanceId: () => 'test',
      wrapperDom: document.createElement('div'),
      $event: new CherryEvent('test'),
    };
    return new Previewer({ $cherry, previewerDom } as any);
  };

  const mockScrollRange = (previewer: Previewer, maxTop: number) => {
    const container = previewer.getDom();
    Object.defineProperties(container, {
      scrollHeight: { value: maxTop + 100, configurable: true },
      clientHeight: { value: 100, configurable: true },
    });
    const scroll = vi.fn((options: ScrollToOptions) => {
      container.scrollTop = Math.min(maxTop, Math.max(0, options.top ?? 0));
    });
    container.scrollTo = scroll;
    return { container, scroll };
  };

  it('preserves actual DOM nodes through repeated mobile preview toggles', () => {
    const previewer = createPreviewer();
    const node = document.createElement('p');
    const click = vi.fn();
    node.addEventListener('click', click);
    previewer.getDom().append(node);
    previewer.changePreviewToMobile(true);
    previewer.changePreviewToMobile(true);
    expect(previewer.getDomContainer().firstChild).toBe(node);
    previewer.changePreviewToMobile(false);
    previewer.changePreviewToMobile(false);
    expect(previewer.getDom().firstChild).toBe(node);
    node.click();
    expect(click).toHaveBeenCalledTimes(1);
  });

  it('cancels queued layout work on teardown', () => {
    vi.useFakeTimers();
    const previewer = createPreviewer();
    const task = vi.fn();
    previewer.scheduleLayoutTask(task);
    previewer.destroy();
    vi.runAllTimers();
    expect(task).not.toHaveBeenCalled();
  });

  it('bounds synchronized preview scrolling at the top and bottom', () => {
    vi.useFakeTimers();
    const previewer = createPreviewer();
    const { container, scroll } = mockScrollRange(previewer, 400);
    previewer.$scrollAnimation(-62);
    vi.advanceTimersByTime(500);
    expect(container.scrollTop).toBe(0);
    expect(scroll).not.toHaveBeenCalled();
    expect(previewer.animation.timer).toBe(0);

    previewer.$scrollAnimation(800);
    vi.advanceTimersByTime(1000);
    expect(container.scrollTop).toBe(400);
    expect(previewer.animation.timer).toBe(0);

    previewer.$scrollAnimation(128);
    vi.advanceTimersByTime(1000);
    expect(container.scrollTop).toBe(128);
    expect(previewer.animation.timer).toBe(0);
    previewer.destroy();
  });

  it('stops synchronized scrolling if the preview cannot move', () => {
    vi.useFakeTimers();
    const previewer = createPreviewer();
    const { scroll } = mockScrollRange(previewer, 400);
    scroll.mockImplementation(() => {});
    previewer.$scrollAnimation(200);
    vi.advanceTimersByTime(500);
    expect(scroll).toHaveBeenCalledTimes(1);
    expect(previewer.animation.timer).toBe(0);
    expect(previewer.disableScrollListener).toBe(false);
    previewer.destroy();
  });

  it('lets a directory jump supersede a pending synchronized preview animation', () => {
    vi.useFakeTimers();
    const previewer = createPreviewer();
    const { container, scroll } = mockScrollRange(previewer, 400);
    const anchor = document.createElement('h2');
    anchor.id = 'target';
    container.append(anchor);
    vi.spyOn(previewer, 'getDomCanScroll').mockReturnValue(container);
    vi.spyOn(anchor, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 250, 20, 20));
    previewer.$scrollAnimation(120);
    expect(previewer.animation.timer).toBeTruthy();

    expect(previewer.scrollToId('target')).toBe(true);
    expect(previewer.animation.timer).toBe(0);
    expect(scroll).toHaveBeenCalledExactlyOnceWith({ top: 240, left: 0, behavior: 'smooth' });
    expect(container.scrollTop).toBe(240);
    vi.advanceTimersByTime(100);
    expect(scroll).toHaveBeenCalledTimes(1);
    previewer.destroy();
  });

  it('cancels delayed anchor correction and removes its scroll listener on teardown', () => {
    vi.useFakeTimers();
    const previewer = createPreviewer();
    const container = previewer.getDom();
    const anchor = document.createElement('h2');
    anchor.id = 'target';
    container.append(anchor);
    const scrollTo = vi.fn();
    container.scrollTo = scrollTo;
    vi.spyOn(previewer, 'getDomCanScroll').mockReturnValue(container);
    const removeListener = vi.spyOn(container, 'removeEventListener');

    expect(previewer.scrollToId('target')).toBe(true);
    previewer.destroy();
    container.dispatchEvent(new Event('scrollend'));
    vi.runAllTimers();
    expect(scrollTo).toHaveBeenCalledTimes(1);
    expect(removeListener).toHaveBeenCalledWith('scrollend', expect.any(Function));
  });

  it('stops preview bubble listeners for just the destroyed previewer', () => {
    const first = createPreviewer();
    const second = createPreviewer();
    const firstBubble = new PreviewerBubble(first);
    const secondBubble = new PreviewerBubble(second);
    const firstHandler = vi.fn();
    const secondHandler = vi.fn();
    firstBubble.bubbleHandler.click = { emit: firstHandler };
    secondBubble.bubbleHandler.click = { emit: secondHandler };
    firstBubble.destroy();
    firstHandler.mockClear();
    document.dispatchEvent(new MouseEvent('mousedown'));
    expect(firstHandler).not.toHaveBeenCalled();
    expect(secondHandler).toHaveBeenCalledTimes(1);
    secondBubble.destroy();
  });

  it('ignores late image completion and stops polling when the preview is destroyed', () => {
    vi.useFakeTimers();
    const previewer = createPreviewer();
    const image = document.createElement('img');
    image.setAttribute('data-src', 'image.png');
    previewer.getDom().append(image);
    const afterLoadOneImgCallback = vi.fn();
    const loader = new LazyLoadImg({ afterLoadOneImgCallback }, previewer);
    let complete: () => void;
    vi.spyOn(loader, 'tryLoadOneImg').mockImplementation((_src, callback) => {
      complete = callback;
    });
    loader.doLazyLoad();
    expect(complete!).toBeDefined();
    loader.destroy();
    complete!();
    vi.runAllTimers();
    expect(image.getAttribute('data-src')).toBe('image.png');
    expect(afterLoadOneImgCallback).not.toHaveBeenCalled();
  });
});
