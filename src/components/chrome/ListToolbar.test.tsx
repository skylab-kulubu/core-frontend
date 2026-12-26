import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React, { useState } from 'react';
import { ListToolbar } from '@/components/chrome/ListToolbar';

function Kept({ onQuery }: { onQuery: (q: string) => void }) {
  const [query, setQuery] = useState('');
  return (
    <>
      <ListToolbar
        query={query}
        onQuery={(q) => {
          setQuery(q);
          onQuery(q);
        }}
        commitDelay={250}
        placeholder="Ara"
        searchLabel="Duyuru ara"
      />
      <button type="button" onClick={() => setQuery('')}>
        temizle
      </button>
    </>
  );
}

describe('ListToolbar', () => {
  afterEach(() => jest.useRealTimers());

  it('answers each key in the box and hands the search on after a pause', async () => {
    jest.useFakeTimers();
    const pointer = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
    const onQuery = jest.fn();
    render(<Kept onQuery={onQuery} />);
    await pointer.type(screen.getByRole('searchbox', { name: 'Duyuru ara' }), 'bahar');
    expect(screen.getByRole('searchbox', { name: 'Duyuru ara' })).toHaveValue('bahar');
    expect(onQuery).not.toHaveBeenCalled();
    act(() => jest.advanceTimersByTime(260));
    expect(onQuery).toHaveBeenCalledTimes(1);
    expect(onQuery).toHaveBeenLastCalledWith('bahar');
  });

  it('takes a search cleared from outside', async () => {
    const pointer = userEvent.setup();
    render(<Kept onQuery={jest.fn()} />);
    const box = screen.getByRole('searchbox', { name: 'Duyuru ara' });
    await pointer.type(box, 'x');
    await screen.findByDisplayValue('x');
    await act(() => new Promise((resolve) => setTimeout(resolve, 300)));
    await pointer.click(screen.getByRole('button', { name: 'temizle' }));
    expect(box).toHaveValue('');
  });

  it('keeps the search box inside its own cell on a phone', () => {
    render(<Kept onQuery={jest.fn()} />);
    expect(
      screen.getByRole('searchbox', { name: 'Duyuru ara' }).closest('[data-slot="search-input"]'),
    ).toHaveClass('max-w-full');
  });

  it('shows the views with their counts and the sort', async () => {
    const pointer = userEvent.setup();
    const onView = jest.fn();
    const onSort = jest.fn();
    render(
      <ListToolbar
        query=""
        onQuery={jest.fn()}
        placeholder="Ara"
        searchLabel="Ara"
        views={[
          { value: 'all', label: 'Hepsi', count: 42 },
          { value: 'no', label: 'Gelmedi', count: 21 },
        ]}
        view="all"
        onView={onView}
        sort={{
          value: 'new',
          onChange: onSort,
          options: [
            { value: 'new', label: 'Yeni önce' },
            { value: 'name', label: 'Ada göre' },
          ],
        }}
      />,
    );
    await pointer.click(screen.getByRole('button', { name: /Gelmedi/ }));
    expect(onView).toHaveBeenCalledWith('no');
    await pointer.selectOptions(screen.getByRole('combobox', { name: 'Sıralama' }), 'name');
    expect(onSort).toHaveBeenCalledWith('name');
  });

  it('brings the chosen view into sight where the pills scroll', () => {
    // A phone: the row ends at 300 px, "İptal edilen" from 320 to 400
    const at: Record<string, [number, number]> = {
      row: [0, 300],
      Üyeler: [0, 80],
      'İptal edilen': [320, 400],
    };
    const row = (el: Element) => el.closest<HTMLElement>('.overflow-x-auto');
    jest.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (
      this: Element,
    ) {
      const moved = this.tagName === 'BUTTON' ? (row(this)?.scrollLeft ?? 0) : 0;
      const [left, right] = at[this.tagName === 'BUTTON' ? (this.textContent ?? '') : 'row'];
      return { left: left - moved, right: right - moved, top: 0, bottom: 20 } as DOMRect;
    });
    const toolbar = (view: 'active' | 'cancelled') => (
      <ListToolbar
        query=""
        onQuery={jest.fn()}
        placeholder="Ara"
        searchLabel="Ara"
        views={[
          { value: 'active', label: 'Üyeler' },
          { value: 'cancelled', label: 'İptal edilen' },
        ]}
        view={view}
        onView={jest.fn()}
      />
    );
    const watched = new Map<Element, () => void>();
    global.ResizeObserver = class {
      constructor(private readonly told: () => void) {}
      observe(el: Element) {
        watched.set(el, this.told);
      }
      disconnect() {}
    } as unknown as typeof ResizeObserver;
    const { rerender } = render(toolbar('cancelled'));
    const pills = row(screen.getByRole('button', { name: 'İptal edilen' }))!;
    expect(pills.scrollLeft).toBe(124);
    // Scrolled by hand, it stays so until another view is chosen
    pills.scrollLeft = 90;
    rerender(toolbar('cancelled'));
    expect(pills.scrollLeft).toBe(90);
    // The phone is turned and the row gets narrower, the pills as wide as before
    at.row = [0, 250];
    watched.get(pills)!();
    expect(pills.scrollLeft).toBe(174);
    rerender(toolbar('active'));
    expect(pills.scrollLeft).toBeLessThanOrEqual(0);
    jest.restoreAllMocks();
    delete (global as { ResizeObserver?: unknown }).ResizeObserver;
  });
});
