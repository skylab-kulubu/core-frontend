import {
  forgetNotedTokenTag,
  noteTokenTag,
  SESSION_RENEWED_EVENT,
} from '@/lib/auth/session-renewal';

describe('noteTokenTag', () => {
  const renewed = jest.fn();

  beforeEach(() => {
    forgetNotedTokenTag();
    renewed.mockClear();
    window.addEventListener(SESSION_RENEWED_EVENT, renewed);
  });

  afterEach(() => {
    window.removeEventListener(SESSION_RENEWED_EVENT, renewed);
  });

  it('says nothing for the first token of the page, nor for the same one again', () => {
    noteTokenTag('tag-1');
    noteTokenTag('tag-1');
    expect(renewed).not.toHaveBeenCalled();
  });

  it('says so once the calls go out with a new token', () => {
    noteTokenTag('tag-1');
    noteTokenTag('tag-2');
    noteTokenTag('tag-2');
    expect(renewed).toHaveBeenCalledTimes(1);
  });

  it('says nothing for a late answer that left with the old token', () => {
    noteTokenTag('tag-1');
    noteTokenTag('tag-2');
    noteTokenTag('tag-1');
    noteTokenTag('tag-2');
    expect(renewed).toHaveBeenCalledTimes(1);
    noteTokenTag('tag-3');
    expect(renewed).toHaveBeenCalledTimes(2);
  });

  it('ignores an answer that names no token', () => {
    noteTokenTag('tag-1');
    noteTokenTag(null);
    noteTokenTag('tag-1');
    expect(renewed).not.toHaveBeenCalled();
  });
});
