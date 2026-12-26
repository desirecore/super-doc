import { describe, expect, it, vi } from 'vitest';
import type { TextEditor } from 'vscode';

vi.mock('vscode', () => ({}));

import { isPreviewEditEnabled } from '../src/extension';

function createEditor(uri: string, languageId = 'markdown', isClosed = false): TextEditor {
  return { document: { uri: { toString: () => uri }, languageId, isClosed } } as unknown as TextEditor;
}

describe('Webview edit focus', () => {
  const editor = createEditor('file:///workspace/note.md');

  it('allows edits when the preview is focused beside the same Markdown source', () => {
    expect(isPreviewEditEnabled(editor, undefined, true, [editor])).toBe(true);
    expect(isPreviewEditEnabled(editor, editor, false, [editor])).toBe(true);
  });

  it('does not permit edits after the source document is hidden or focus changes', () => {
    const other = createEditor('file:///workspace/other.md');
    const text = createEditor('file:///workspace/note.txt', 'plaintext');
    const closed = createEditor('file:///workspace/note.md', 'markdown', true);
    expect(isPreviewEditEnabled(editor, undefined, false, [editor])).toBe(false);
    expect(isPreviewEditEnabled(editor, undefined, true, [other])).toBe(false);
    expect(isPreviewEditEnabled(editor, text, true, [editor, text])).toBe(false);
    expect(isPreviewEditEnabled(editor, other, true, [editor, other])).toBe(false);
    expect(isPreviewEditEnabled(closed, undefined, true, [closed])).toBe(false);
  });
});
