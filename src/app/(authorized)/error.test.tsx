import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import AuthorizedError from '@/app/(authorized)/error';
import { reloadPage } from '@/lib/reload-page';
import { sceneAction, sceneTitle } from '@/test/error-scenes';

const refresh = jest.fn();
jest.mock('next/navigation', () => ({ useRouter: () => ({ refresh }) }));
jest.mock('@/lib/reload-page', () => ({ reloadPage: jest.fn() }));

const realFetch = global.fetch;
beforeEach(() => {
  window.sessionStorage.clear();
  global.fetch = jest.fn().mockResolvedValue({ ok: true });
});
afterEach(() => {
  global.fetch = realFetch;
});

describe('route error', () => {
  it('logs the error and retries from the server', async () => {
    const pointer = userEvent.setup();
    const log = jest.spyOn(console, 'error').mockImplementation(() => undefined);
    const reset = jest.fn();
    const error = new Error('boom');
    render(<AuthorizedError error={error} reset={reset} />);
    expect(screen.getByRole('heading', { name: sceneTitle('error') })).toBeInTheDocument();
    expect(log).toHaveBeenCalledWith(error);
    await pointer.click(screen.getByRole('button', { name: sceneAction('error') }));
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(reset).toHaveBeenCalledTimes(1);
    expect(reloadPage).not.toHaveBeenCalled();
    log.mockRestore();
  });

  it('loads a page of an older version again once; the second failure keeps the scene', async () => {
    const pointer = userEvent.setup();
    const log = jest.spyOn(console, 'error').mockImplementation(() => undefined);
    const reset = jest.fn();
    const gone = Object.assign(new Error('Failed to load chunk /_next/static/chunks/0a1b.js'), {
      name: 'ChunkLoadError',
    });
    const first = render(<AuthorizedError error={gone} reset={reset} />);
    await waitFor(() => expect(reloadPage).toHaveBeenCalledTimes(1));
    first.unmount();

    render(<AuthorizedError error={gone} reset={reset} />);
    await act(async () => undefined);
    expect(reloadPage).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('heading', { name: sceneTitle('error') })).toBeInTheDocument();
    // Drawing the same old page again cures nothing: the button loads it whole
    await pointer.click(screen.getByRole('button', { name: sceneAction('error') }));
    expect(reloadPage).toHaveBeenCalledTimes(2);
    expect(reset).not.toHaveBeenCalled();
    log.mockRestore();
  });
});
