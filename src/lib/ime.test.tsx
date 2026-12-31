import { describe, it, expect, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { isImeComposing } from './ime';

vi.mock('@/hooks/queries', () => ({
  useTags: () => ({ data: [] }),
}));

import { TagPicker } from '@/components/bookmark/TagPicker';

function native(patch: Partial<KeyboardEvent>): { nativeEvent: KeyboardEvent } {
  return { nativeEvent: patch as KeyboardEvent };
}

describe('isImeComposing', () => {
  it('is true while a composition is active', () => {
    expect(isImeComposing(native({ isComposing: true }))).toBe(true);
  });

  it('treats the legacy keyCode 229 as composing even after isComposing clears', () => {
    expect(isImeComposing(native({ isComposing: false, keyCode: 229 }))).toBe(true);
  });

  it('is false for an ordinary Enter keydown', () => {
    expect(isImeComposing(native({ isComposing: false, keyCode: 13 }))).toBe(false);
  });
});

describe('TagPicker IME guard', () => {
  it('does not add a tag when Enter only confirms an IME candidate', () => {
    const onChange = vi.fn();
    render(<TagPicker value={[]} onChange={onChange} />);
    const input = screen.getByPlaceholderText('添加标签…');

    fireEvent.change(input, { target: { value: 'shu' } });
    fireEvent.keyDown(input, { key: 'Enter', isComposing: true });
    expect(onChange).not.toHaveBeenCalled();

    // A real (non-composing) Enter still adds the tag.
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(onChange).toHaveBeenCalledWith(['shu']);
  });
});
