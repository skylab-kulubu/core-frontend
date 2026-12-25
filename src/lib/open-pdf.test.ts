import { openPdf, samplePdfName } from '@/lib/open-pdf';

const pdf = new Blob(['%PDF-1.7'], { type: 'application/pdf' });

describe('openPdf', () => {
  const saved: string[] = [];
  let click: jest.SpyInstance;
  let open: jest.SpyInstance;
  beforeEach(() => {
    saved.length = 0;
    URL.createObjectURL = jest.fn(() => 'blob:ornek');
    URL.revokeObjectURL = jest.fn();
    open = jest.spyOn(window, 'open');
    click = jest.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      saved.push(this.download);
    });
  });
  afterEach(() => {
    click.mockRestore();
    open.mockRestore();
  });

  it('opens a tab that cannot reach the panel, and downloads nothing', () => {
    const tab = { opener: window };
    open.mockReturnValue(tab as unknown as Window);
    openPdf(pdf, 'ornek.pdf');
    // No features: with `noopener` an open tab would answer null, as a blocked one does
    expect(open.mock.calls).toEqual([['blob:ornek', '_blank']]);
    expect(tab.opener).toBeNull();
    expect(saved).toEqual([]);
  });

  it('downloads the PDF under its name when the browser blocks the tab', () => {
    open.mockReturnValue(null);
    openPdf(pdf, 'ornek.pdf');
    expect(saved).toEqual(['ornek.pdf']);
  });
});

it('names a sample after what it was drawn for', () => {
  expect(samplePdfName('sertifika', 'Yıldız Hackathon 2027')).toBe(
    'ornek-sertifika-yildiz-hackathon-2027.pdf',
  );
});
