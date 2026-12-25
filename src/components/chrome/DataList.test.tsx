import type { DataListColumn } from '@skylab-kulubu/skylcn-ui';
import { act, render, screen, within } from '@testing-library/react';
import { DataList, stepThatFits } from './DataList';

type Row = { id: string; name: string; when: string; size: number | null };

const COLUMNS: DataListColumn<Row>[] = [
  { id: 'name', width: 'minmax(0,1fr)', header: 'Ad', cell: (row) => row.name },
  { id: 'when', width: '13rem', from: 'md', header: 'Zaman', cell: (row) => row.when },
  {
    id: 'size',
    width: { base: 'auto', sm: '6rem' },
    from: 'sm',
    header: 'Boyut',
    cell: (row) => <span>{row.size ?? '—'}</span>,
  },
  { id: 'state', width: '7rem', header: 'Durum', cell: () => 'Açık' },
];
const ROWS: Row[] = [
  { id: 'a', name: 'Toplantı', when: 'Salı 18:00', size: 24 },
  { id: 'b', name: 'Atölye', when: 'Cuma 12:00', size: null },
];

describe('stepThatFits', () => {
  // The name's 10rem, the others' tracks, 0.75rem between two and 1.5rem beside the row
  it('leaves out the last columns to come while the name lacks room', () => {
    expect(stepThatFits(COLUMNS, 2, 10 + 13 + 6 + 7 + 3 * 0.75 + 1.5).fits).toBe(2);
    expect(stepThatFits(COLUMNS, 2, 39.7).fits).toBe(1);
    expect(stepThatFits(COLUMNS, 2, 10 + 6 + 7 + 2 * 0.75 + 1.5).fits).toBe(1);
    expect(stepThatFits(COLUMNS, 2, 25.9).fits).toBe(0);
  });

  it('never brings a column before the window is wide enough for it', () => {
    expect(stepThatFits(COLUMNS, 1, 200).fits).toBe(1);
  });
});

describe('DataList', () => {
  const matchMedia = window.matchMedia;
  let width = 0;
  let resized: () => void = () => {};

  beforeEach(() => {
    jest.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(() => width);
    // A window 768px wide: Tailwind's md
    window.matchMedia = ((query: string) => ({
      matches: Number(/([\d.]+)rem/.exec(query)?.[1]) <= 48,
      addEventListener() {},
      removeEventListener() {},
    })) as unknown as typeof window.matchMedia;
    global.ResizeObserver = class {
      constructor(callback: () => void) {
        resized = callback;
      }
      observe() {}
      unobserve() {}
      disconnect() {}
    } as unknown as typeof ResizeObserver;
  });
  afterEach(() => {
    jest.restoreAllMocks();
    window.matchMedia = matchMedia;
    delete (global as { ResizeObserver?: unknown }).ResizeObserver;
  });

  const headers = () => screen.getAllByRole('columnheader').map((cell) => cell.textContent);

  it('writes a column it has no room for under the name, with its header', () => {
    width = 447;
    render(<DataList columns={COLUMNS} rows={ROWS} getRowId={(row) => row.id} />);
    expect(headers()).toEqual(['Ad', 'Boyut', 'Durum']);
    const [name] = within(screen.getAllByRole('row')[1]).getAllByRole('cell');
    expect(name).toHaveTextContent('ToplantıZamanSalı 18:00');
  });

  it('leaves out an empty value and brings the columns back with the room', () => {
    width = 300;
    render(<DataList columns={COLUMNS} rows={ROWS} getRowId={(row) => row.id} />);
    expect(headers()).toEqual(['Ad', 'Durum']);
    const second = screen.getAllByRole('row')[2];
    expect(second).toHaveTextContent('AtölyeZamanCuma 12:00Açık');

    width = 900;
    act(() => resized());
    expect(headers()).toEqual(['Ad', 'Zaman', 'Boyut', 'Durum']);
    expect(screen.getAllByRole('row')[2]).toHaveTextContent('AtölyeCuma 12:00—Açık');
  });

  it('keeps the box of a row in a tight list, where the other columns narrow', () => {
    const box = (label: string) => <input type="checkbox" aria-label={label} />;
    const columns: DataListColumn<Row>[] = [
      {
        id: 'select',
        width: '1.75rem',
        from: 'sm',
        header: box('Hepsi'),
        cell: (r) => box(r.name),
      },
      { id: 'name', width: 'minmax(0,1fr)', header: 'Ad', cell: (row) => row.name },
      { id: 'type', width: '6rem', from: 'md', header: 'Tür', cell: () => 'Üye' },
      {
        id: 'state',
        width: { base: '6.75rem', sm: '10.5rem' },
        header: 'Durum',
        cell: () => 'Açık',
      },
      { id: 'menu', width: '2.5rem', label: 'Eylemler', cell: () => 'Menü' },
    ];
    width = 446;
    render(<DataList columns={columns} rows={ROWS} getRowId={(row) => row.id} />);
    expect(screen.getAllByRole('checkbox', { name: 'Hepsi' })).toHaveLength(1);
    expect(screen.getByRole('checkbox', { name: 'Atölye' })).toBeInTheDocument();
    expect(screen.getAllByRole('row')[2]).toHaveTextContent('AtölyeTürÜyeAçıkMenü');
    expect(screen.getByRole('table').style.getPropertyValue('--dl-md')).toBe(
      '1.75rem minmax(10rem,1fr) minmax(6.75rem,10.5rem) 2.5rem',
    );
  });
});
