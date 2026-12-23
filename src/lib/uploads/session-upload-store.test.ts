import { interruptedUploads, sessionUploadStore, uploadKey } from '@/lib/uploads/direct-upload';

describe('sessionUploadStore', () => {
  beforeEach(() => window.sessionStorage.clear());

  it('continues only the person’s own uploads, and drops the ones kept without a person', () => {
    const file = new File(['x'], 'acilis.mp4');
    window.sessionStorage.setItem(uploadKey('video', file), 'whose?');
    const first = sessionUploadStore('u1');
    expect(interruptedUploads('video', first)).toEqual([]);
    expect(window.sessionStorage).toHaveLength(0);

    first.set(uploadKey('video', file), 'up1');
    expect(interruptedUploads('video', first)).toEqual(['acilis.mp4']);
    expect(first.get(uploadKey('video', file))).toBe('up1');
    expect(interruptedUploads('video', sessionUploadStore('u2'))).toEqual([]);
  });

  it('remembers nothing without a person', () => {
    const store = sessionUploadStore(undefined);
    store.set('skylab.upload:video:1:1:a.mp4', 'up1');
    expect(store.keys()).toEqual([]);
    expect(window.sessionStorage).toHaveLength(0);
  });
});
