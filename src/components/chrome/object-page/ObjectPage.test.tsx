import { render, screen } from '@testing-library/react';
import React from 'react';
import { ListPage } from '@/components/chrome/ListPage';
import { ObjectPage, ObjectPageHeader } from '@/components/chrome/object-page/ObjectPage';

const menu = {
  label: 'Etkinlik',
  sections: [{ items: [{ href: '/events/e1/participants', label: 'Katılımcılar' }] }],
  activeHref: '/events/e1/participants',
};

function band(line: boolean) {
  return (
    <ObjectPageHeader
      line={line}
      eyebrow="Etkinlik · GECEKODU"
      title="Yıldız Hackathon"
      section="Katılımcılar"
      badges={<span>Sürüyor</span>}
      meta="Davutpaşa · 1 Aralık"
      cover={{ initials: 'YH' }}
    />
  );
}

describe('ObjectPage on a page that is one list (SkyForms’ answers page)', () => {
  it('draws the band as one line: picture, name, open page and badges, not the kind and facts', () => {
    render(band(true));
    expect(screen.getByRole('heading', { name: 'Yıldız Hackathon' })).toBeInTheDocument();
    expect(screen.getByText('| Katılımcılar')).toBeInTheDocument();
    expect(screen.getByText('Sürüyor')).toBeInTheDocument();
    expect(screen.queryByText('Etkinlik · GECEKODU')).not.toBeInTheDocument();
    expect(screen.queryByText('Davutpaşa · 1 Aralık')).not.toBeInTheDocument();
  });

  it('keeps the full band elsewhere', () => {
    render(band(false));
    expect(screen.getByText('Etkinlik · GECEKODU')).toBeInTheDocument();
    expect(screen.getByText('Davutpaşa · 1 Aralık')).toBeInTheDocument();
  });

  it('fits the screen and lets the list page in it fit too', () => {
    const { container } = render(
      <ObjectPage fit header={band(true)} menu={menu}>
        <ListPage title="Katılımcılar">
          <div>liste</div>
        </ListPage>
      </ObjectPage>,
    );
    expect(container.firstElementChild).toHaveAttribute('data-slot', 'app-shell-fill');
    expect(screen.getByText('liste').closest('[data-slot=list-body]')).toHaveClass(
      'md:overflow-y-auto',
    );
  });

  it('flows with the page on its other pages', () => {
    const { container } = render(
      <ObjectPage header={band(false)} menu={menu}>
        <ListPage title="Katılımcılar">
          <div>liste</div>
        </ListPage>
      </ObjectPage>,
    );
    expect(container.firstElementChild).toHaveAttribute('data-slot', 'object-page');
    expect(screen.getByText('liste').closest('[data-slot=list-body]')).not.toHaveClass(
      'md:overflow-y-auto',
    );
  });

  it('keeps the band, the commands and the menu when a tab that fits opens (the focus stays)', () => {
    const page = (fit: boolean) => (
      <ObjectPage
        fit={fit}
        header={band(fit)}
        commands={<button type="button">Kapı</button>}
        menu={menu}
      >
        <div>sekme</div>
      </ObjectPage>
    );
    const { rerender } = render(page(false));
    const command = screen.getByRole('button', { name: 'Kapı' });
    command.focus();
    rerender(page(true));
    expect(screen.getByRole('button', { name: 'Kapı' })).toBe(command);
    expect(document.activeElement).toBe(command);
    rerender(page(false));
    expect(document.activeElement).toBe(command);
  });
});
