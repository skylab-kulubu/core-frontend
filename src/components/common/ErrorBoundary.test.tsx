import { render, screen } from '@testing-library/react';
import { ErrorBoundary } from '@/components/common/ErrorBoundary';
import { reloadPage } from '@/lib/reload-page';

jest.mock('@/lib/reload-page', () => ({ reloadPage: jest.fn() }));

function Broken({ error }: { error: Error }): never {
  throw error;
}

const chunk = (path: string) =>
  Object.assign(new Error(`Failed to load chunk ${path}`), { name: 'ChunkLoadError' });

describe('ErrorBoundary', () => {
  let log: jest.SpyInstance;
  beforeEach(() => {
    window.sessionStorage.clear();
    jest.mocked(reloadPage).mockClear();
    log = jest.spyOn(console, 'error').mockImplementation(() => undefined);
  });
  afterEach(() => log.mockRestore());

  const draw = (error: Error) =>
    render(
      <ErrorBoundary>
        <Broken error={error} />
      </ErrorBoundary>,
    );

  it('loads a page of an older version again once, then shows the error', () => {
    draw(chunk('/_next/static/chunks/0a1b.js')).unmount();
    expect(reloadPage).toHaveBeenCalledTimes(1);
    draw(chunk('/_next/static/chunks/0a1b.js'));
    expect(reloadPage).toHaveBeenCalledTimes(1);
    expect(screen.getByText('Beklenmeyen bir hata oluştu')).toBeInTheDocument();
  });

  it.each([
    ["a product module's file", chunk('/_mf/notify/sha-1b2c3d4/static/js/1.js')],
    ['any other error', new Error('boom')],
  ])('does not load the panel again for %s', (_what, error) => {
    draw(error);
    expect(reloadPage).not.toHaveBeenCalled();
    expect(screen.getByText('Beklenmeyen bir hata oluştu')).toBeInTheDocument();
  });
});
