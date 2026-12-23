import {
  dispositionName,
  downloadBlob,
  exportFileName,
  exportSlug,
  exportsApi,
  saveBlob,
} from './exports';

const mockFetch = jest.fn();
jest.mock('./core', () => ({
  coreFetchResponse: (...args: unknown[]) => mockFetch(...args),
  coreFetchBlob: (...args: unknown[]) => mockFetch(...args),
}));

describe('export file names', () => {
  it('folds the event name as core does', () => {
    expect(exportSlug('ARTLAB · Yıldız Çağı & İş Günü')).toBe('artlab-yildiz-cagi-is-gunu');
    expect(exportSlug('!!!')).toBe('etkinlik');
  });

  it('names the file by event, report and Istanbul time', () => {
    const now = new Date('2026-11-26T21:05:00Z');
    expect(exportFileName('ARTLAB Günü 2026', 'matrix', 'xlsx', now)).toBe(
      'artlab-gunu-2026-katilim-matrisi-20261127-0005.xlsx',
    );
  });

  it('reads the name core gives', () => {
    expect(dispositionName('attachment; filename=a-b.csv')).toBe('a-b.csv');
    expect(dispositionName('attachment; filename="a b.xlsx"')).toBe('a b.xlsx');
    expect(dispositionName("attachment; filename*=UTF-8''%C3%A7.csv")).toBe('ç.csv');
    expect(dispositionName(null)).toBeNull();
  });
});

describe('exportsApi.download', () => {
  beforeEach(() => {
    mockFetch.mockReset();
    URL.createObjectURL = jest.fn(() => 'blob:x');
    URL.revokeObjectURL = jest.fn();
  });

  it('posts the request and saves the file under the name core gives, else its own', async () => {
    const click = jest.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    mockFetch.mockResolvedValueOnce({
      headers: new Headers({ 'Content-Disposition': 'attachment; filename=core.xlsx' }),
      blob: async () => new Blob(['x']),
    });
    await expect(
      exportsApi.download('e 1', 'ARTLAB', {
        report: 'attendees',
        format: 'xlsx',
        ticketIds: ['t2', 't1'],
      }),
    ).resolves.toBe('core.xlsx');
    expect(mockFetch).toHaveBeenCalledWith('/v1/events/e%201/exports', {
      method: 'POST',
      body: JSON.stringify({ report: 'attendees', format: 'xlsx', ticketIds: ['t2', 't1'] }),
    });
    mockFetch.mockResolvedValueOnce({ headers: new Headers(), blob: async () => new Blob(['x']) });
    const name = await exportsApi.download('e1', 'ARTLAB', { report: 'entries', format: 'csv' });
    expect(name).toMatch(/^artlab-alana-giris-\d{8}-\d{4}\.csv$/);
    expect(click).toHaveBeenCalledTimes(2);
    click.mockRestore();
  });
});

describe('saveBlob', () => {
  it('saves a file read from core the same way, its address still good after the click', async () => {
    URL.createObjectURL = jest.fn(() => 'blob:qr');
    URL.revokeObjectURL = jest.fn();
    const names: string[] = [];
    const click = jest.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      names.push(this.download);
    });
    mockFetch.mockReset().mockResolvedValue(new Blob(['x']));
    await downloadBlob('/v1/go/hack/qr', 'skylapp-hack.png');
    expect(mockFetch).toHaveBeenCalledWith('/v1/go/hack/qr');
    expect(names).toEqual(['skylapp-hack.png']);
    expect(URL.revokeObjectURL).not.toHaveBeenCalled();
    click.mockRestore();
  });

  it('keeps the address for a minute, for a browser that asks before it downloads', () => {
    jest.useFakeTimers();
    URL.createObjectURL = jest.fn(() => 'blob:x');
    URL.revokeObjectURL = jest.fn();
    const click = jest.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    saveBlob(new Blob(['x']), 'x.pdf');
    jest.advanceTimersByTime(59_999);
    expect(URL.revokeObjectURL).not.toHaveBeenCalled();
    jest.advanceTimersByTime(1);
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:x');
    click.mockRestore();
    jest.useRealTimers();
  });
});
