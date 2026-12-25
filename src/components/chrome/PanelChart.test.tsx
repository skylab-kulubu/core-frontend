import { render, screen } from '@testing-library/react';

jest.mock('@skylab-kulubu/skylcn-ui/charts', () => {
  throw new Error('chunk load failed');
});

import { BarChart, ChartBoundary, HorizontalBars, MixChart } from '@/components/chrome/PanelChart';

describe('PanelChart when the chart code cannot be fetched', () => {
  beforeEach(() => jest.spyOn(console, 'error').mockImplementation(() => {}));
  afterEach(() => jest.restoreAllMocks());

  it('shows one line in the chart’s place and keeps the page', async () => {
    render(
      <div>
        <h1>Katılımcılar</h1>
        <MixChart title="Başvuru türü" empty="Başvuru yok" data={[{ label: 'Üye', count: 1 }]} />
        <BarChart title="Aylara göre" empty="Etkinlik yok" data={[{ label: 'Eyl', count: 2 }]} />
      </div>,
    );

    expect(await screen.findAllByText('Grafik yüklenemedi.')).toHaveLength(2);
    expect(screen.getByRole('heading', { name: 'Katılımcılar' })).toBeInTheDocument();
  });

  it('keeps the page when the chart throws while it draws', () => {
    function Broken(): never {
      throw new Error('chunk load failed');
    }
    render(
      <div>
        <h1>Katılımcılar</h1>
        <ChartBoundary title="Başvuru türü">
          <Broken />
        </ChartBoundary>
      </div>,
    );

    expect(screen.getByRole('alert')).toHaveTextContent('Grafik yüklenemedi.');
    expect(screen.getByText('Başvuru türü')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Katılımcılar' })).toBeInTheDocument();
  });
});

describe('HorizontalBars', () => {
  const channels = [
    { label: 'Instagram', count: 1190 },
    { label: 'WhatsApp', count: 120 },
    { label: 'Diğer', count: 30 },
  ];
  const share = (row: HTMLElement) =>
    parseFloat(row.querySelector<HTMLElement>('[style*="width"]')?.style.width ?? '');

  it('writes and draws each row as its share of the whole, not of the longest', () => {
    render(<HorizontalBars title="Kanal" empty="Kanal yok" data={channels} />);
    const rows = screen.getAllByRole('listitem');
    expect(rows[0]).toHaveTextContent(/1\.190 · %88,8$/);
    expect(rows[2]).toHaveTextContent(/30 · %2,2$/);
    expect(share(rows[0])).toBeCloseTo((1190 / 1340) * 100, 3);
  });

  it('does not write a share that is not none as none', () => {
    const rare = [
      { label: 'Instagram', count: 2999 },
      { label: 'QR', count: 1 },
      { label: 'X', count: 0 },
    ];
    render(<HorizontalBars title="Kanal" empty="Kanal yok" data={rare} />);
    const rows = screen.getAllByRole('listitem');
    expect(rows[1]).toHaveTextContent(/1 · %1'den az$/);
    expect(rows[2]).toHaveTextContent(/0 · %0$/);
  });

  it('takes the whole as given where the list is cut short', () => {
    render(<HorizontalBars title="Kanal" empty="Kanal yok" data={channels} total={2380} />);
    const [first] = screen.getAllByRole('listitem');
    expect(first).toHaveTextContent(/1\.190 · %50$/);
    expect(share(first)).toBe(50);
  });
});
