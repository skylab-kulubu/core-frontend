import { render, screen } from '@testing-library/react';
import React from 'react';
import { ListBody, ListPage, ListPageFrame, ListPagesFlow } from '@/components/chrome/ListPage';
import { ObjectPage } from '@/components/chrome/object-page/ObjectPage';

function Page() {
  return (
    <ListPage title="Duyurular" toolbar={<div>araç</div>} footer={<div>alt</div>}>
      <div>liste</div>
    </ListPage>
  );
}

describe('ListPage fits the screen (SkyForms lists)', () => {
  it('takes the content panel’s height and scrolls its list inside, the footer after it', () => {
    const { container } = render(<Page />);
    const page = container.querySelector('[data-slot=app-shell-fill]');
    expect(page).toBeInTheDocument();
    const body = screen.getByText('liste').closest('[data-slot=list-body]');
    expect(body).toHaveClass('md:flex-1', 'md:min-h-48', 'md:overflow-y-auto');
    // A row reached by Tab stops below the held column header
    expect(body).toHaveClass('md:scroll-pt-10');
    expect(screen.getByRole('region', { name: 'Duyurular' })).toBe(body);
    // The count and the pages stay under the scrolling rows, outside them
    expect(body).not.toContainElement(screen.getByText('alt'));
    expect(body).not.toContainElement(screen.getByText('araç'));
  });

  it('takes the keyboard only while its rows run past it (never on a phone)', () => {
    const { unmount } = render(<Page />);
    // jsdom lays nothing out: the rows fit, as on a phone where the box grows with them
    expect(screen.getByRole('region', { name: 'Duyurular' })).not.toHaveAttribute('tabindex');
    unmount();
    const sizes = jest.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockReturnValue(900);
    const room = jest.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(300);
    try {
      render(<Page />);
      expect(screen.getByRole('region', { name: 'Duyurular' })).toHaveAttribute('tabindex', '0');
    } finally {
      sizes.mockRestore();
      room.mockRestore();
    }
  });

  it('keeps the pages at the foot on wide screens, the top pager for phones', () => {
    render(
      <ListPage title="Kişiler" paging={{ total: 120, page: 1, pageSize: 25, onPage: jest.fn() }}>
        <div>liste</div>
      </ListPage>,
    );
    const pagers = document.querySelectorAll('[data-slot=list-pager]');
    expect(pagers).toHaveLength(2);
    expect(pagers[0]).toHaveAttribute('data-placement', 'top');
    expect(pagers[0]).toHaveClass('md:hidden');
    expect(pagers[1]).not.toHaveClass('md:hidden');
  });

  it('flows with the page inside an object page’s tab', () => {
    const { container } = render(
      <ObjectPage header={<h2>Ekip</h2>}>
        <Page />
      </ObjectPage>,
    );
    expect(container.querySelector('[data-slot=app-shell-fill]')).not.toBeInTheDocument();
    const body = screen.getByText('liste').closest('[data-slot=list-body]');
    expect(body).not.toHaveClass('md:overflow-y-auto');
  });

  it('lets a page laid out by hand scroll its list the same way', () => {
    const { rerender } = render(
      <ListBody>
        <div>satırlar</div>
      </ListBody>,
    );
    expect(screen.getByText('satırlar').parentElement).toHaveClass('md:overflow-y-auto');
    rerender(
      <ListPagesFlow>
        <ListBody>
          <div>satırlar</div>
        </ListBody>
      </ListPagesFlow>,
    );
    expect(screen.getByText('satırlar').parentElement).not.toHaveClass('md:overflow-y-auto');
  });

  it('gives a list page laid out by hand the same frame, a plain column in an object page', () => {
    const { container, rerender } = render(
      <ListPageFrame>
        <div>başlık</div>
      </ListPageFrame>,
    );
    expect(container.firstElementChild).toHaveAttribute('data-slot', 'app-shell-fill');
    rerender(
      <ListPagesFlow>
        <ListPageFrame>
          <div>başlık</div>
        </ListPageFrame>
      </ListPagesFlow>,
    );
    expect(container.firstElementChild).not.toHaveAttribute('data-slot', 'app-shell-fill');
    expect(container.firstElementChild).toHaveClass('flex', 'flex-col', 'gap-4');
  });
});
