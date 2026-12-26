import { describe, expect, it } from 'vitest';
import { canApplyUploadResult, shouldPreserveLocalEdit } from '../web-resources/scripts/editor-state';

const state = { documentUri: 'file:///workspace/note.md', documentVersion: 4 };

describe('Webview editor state refresh', () => {
  it('keeps an unacknowledged edit during same-version refreshes', () => {
    expect(
      shouldPreserveLocalEdit(
        state,
        { ...state, text: 'host value' },
        { requestId: 3, markdown: 'local value' },
        undefined,
      ),
    ).toBe(true);
    expect(shouldPreserveLocalEdit(state, { ...state, text: 'host value' }, undefined, 'local value')).toBe(true);
  });

  it('replaces state for a document or version change', () => {
    expect(shouldPreserveLocalEdit(state, { ...state, documentVersion: 5 }, { requestId: 3 }, undefined)).toBe(false);
    expect(
      shouldPreserveLocalEdit(state, { ...state, documentUri: 'file:///workspace/other.md' }, undefined, 'local'),
    ).toBe(false);
  });
});

describe('Deferred upload insertion', () => {
  const pending = { ...state, markdown: 'original', selection: 'original-selection' };

  it('inserts only at the original document, content and selection', () => {
    expect(canApplyUploadResult(pending, state, 'original', 'original-selection')).toBe(true);
    // Acknowledging the original local edit does not change the insertion point.
    expect(canApplyUploadResult(pending, { ...state, documentVersion: 5 }, 'original', 'original-selection')).toBe(
      true,
    );
    expect(
      canApplyUploadResult(pending, { ...state, documentUri: 'file:///other.md' }, 'original', 'original-selection'),
    ).toBe(false);
    expect(canApplyUploadResult(pending, state, 'edited', 'original-selection')).toBe(false);
    expect(canApplyUploadResult(pending, state, 'original', 'moved-selection')).toBe(false);
  });
});
