import { act, render, screen } from '@testing-library/react';
import React, { useState } from 'react';
import { NewsAttachmentsField, SCAN_POLL_MS } from '@/components/news/NewsMediaFields';
import { mediaApi, type Media } from '@/lib/api/media';

jest.mock('@/context/AuthContext', () => ({ useAuth: () => ({ user: { id: 'u1' } }) }));
jest.mock('@/lib/api/media', () => ({
  mediaApi: { upload: jest.fn(), get: jest.fn(), list: jest.fn() },
}));

const file = (over: Partial<Media>): Media => ({
  id: 'f1',
  name: 'program.pdf',
  type: 'application/pdf',
  url: '',
  size: 2048,
  uploadedBy: 'u1',
  kind: 'file',
  purpose: 'news_file',
  status: 'scanning',
  createdAt: '',
  updatedAt: '',
  ...over,
});

function Files({ start, more = [] }: { start: Media; more?: Media[] }) {
  const [info, setInfo] = useState(() => new Map([[start.id, start]]));
  const all = [start, ...more];
  const shown = new Map(info);
  for (const media of more) if (!shown.has(media.id)) shown.set(media.id, media);
  return (
    <NewsAttachmentsField
      value={all.map((media) => ({ mediaId: media.id, label: media.name }))}
      onChange={() => undefined}
      info={shown}
      onUploaded={(media) => setInfo((current) => new Map(current).set(media.id, media))}
    />
  );
}

beforeEach(() => {
  jest.useFakeTimers();
  jest.clearAllMocks();
});
afterEach(() => jest.useRealTimers());

describe('News attachments', () => {
  it('reads a file being scanned again until the scan ends, and says why it was refused', async () => {
    (mediaApi.get as jest.Mock)
      .mockResolvedValueOnce(file({}))
      .mockResolvedValueOnce(file({ status: 'rejected', scanResult: 'infected' }));
    render(<Files start={file({})} />);
    expect(screen.getByText('Taranıyor')).toBeInTheDocument();
    await act(async () => {
      jest.advanceTimersByTime(SCAN_POLL_MS);
    });
    // Past the read the page keeps a moment: the scan's end must show
    expect(mediaApi.get).toHaveBeenCalledWith('f1', true);
    expect(screen.getByText('Taranıyor')).toBeInTheDocument();
    await act(async () => {
      jest.advanceTimersByTime(SCAN_POLL_MS);
    });
    expect(screen.getByText('Reddedildi')).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent('Dosyada zararlı içerik bulundu');
    // The scan ended: no more reads
    await act(async () => {
      jest.advanceTimersByTime(SCAN_POLL_MS * 3);
    });
    expect(mediaApi.get).toHaveBeenCalledTimes(2);
  });

  it('reads nothing again for a file that is clean', async () => {
    render(<Files start={file({ status: 'attached' })} />);
    await act(async () => {
      jest.advanceTimersByTime(SCAN_POLL_MS * 2);
    });
    expect(mediaApi.get).not.toHaveBeenCalled();
    expect(screen.queryByText('Taranıyor')).not.toBeInTheDocument();
  });

  it('reads again for a new file once the reads for the earlier ones ran out', async () => {
    (mediaApi.get as jest.Mock).mockImplementation(async (id: string) => file({ id }));
    const { rerender } = render(<Files start={file({})} />);
    await act(async () => {
      jest.advanceTimersByTime(SCAN_POLL_MS * 70);
    });
    const spent = (mediaApi.get as jest.Mock).mock.calls.length;
    expect(spent).toBe(60);
    rerender(<Files start={file({})} more={[file({ id: 'f2', name: 'ek.pdf' })]} />);
    await act(async () => {
      jest.advanceTimersByTime(SCAN_POLL_MS);
    });
    expect((mediaApi.get as jest.Mock).mock.calls.slice(spent).map(([id]) => id)).toEqual([
      'f1',
      'f2',
    ]);
  });
});
