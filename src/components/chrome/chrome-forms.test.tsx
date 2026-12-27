import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import { Inbox } from 'lucide-react';
import { FilterPills } from '@/components/chrome/ListToolbar';
import { ListPanel } from '@/components/chrome/ListPanel';
import { MixChart } from '@/components/chrome/PanelChart';
import { StateCard } from '@/components/chrome/StateCard';
import { StatusChip } from '@/components/chrome/StatusChip';
import { Drawer } from '@/components/chrome/Drawer';
import { slowClosing } from '@/test/slow-closing';

describe('Forms chrome primitives', () => {
  it('renders a status chip with the domain label', () => {
    render(<StatusChip kind="guest" />);
    expect(screen.getByText('Misafir')).toBeInTheDocument();
  });

  it('names an empty list with a title instead of a one-line dump', () => {
    render(
      <ListPanel
        status={{ kind: 'empty', message: 'Etkinlik yok' }}
        emptyIcon={Inbox}
        emptyDescription="Yeni etkinlik ekle."
      />,
    );
    expect(screen.getByText('Etkinlik yok')).toBeInTheDocument();
    expect(screen.getByText('Yeni etkinlik ekle.')).toBeInTheDocument();
  });

  it('lets a filter pill change the selected slice', async () => {
    const user = userEvent.setup();
    function Harness() {
      const [value, setValue] = React.useState<'all' | 'upcoming'>('all');
      return (
        <FilterPills
          ariaLabel="Etkinlik dilimi"
          value={value}
          onChange={setValue}
          options={[
            { value: 'all', label: 'Tümü' },
            { value: 'upcoming', label: 'Yaklaşan' },
          ]}
        />
      );
    }
    render(<Harness />);
    expect(screen.getByRole('button', { name: 'Yaklaşan' })).toHaveAttribute(
      'aria-pressed',
      'false',
    );
    await user.click(screen.getByRole('button', { name: 'Yaklaşan' }));
    expect(screen.getByRole('button', { name: 'Yaklaşan' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
  });

  it('shows mix percents for guest vs member', async () => {
    const pointer = userEvent.setup();
    render(
      <MixChart
        title="Başvuru türü"
        empty="Başvuru yok"
        data={[
          { label: 'Misafir', count: 2 },
          { label: 'Üye', count: 1 },
        ]}
      />,
    );
    expect(await screen.findByText('Başvuru türü')).toBeInTheDocument();
    // The chart's table view carries every count and share
    await pointer.click(screen.getByRole('button', { name: 'Tablo olarak göster' }));
    const guests = screen.getByRole('row', { name: /Misafir/ });
    expect(within(guests).getByText('2')).toBeInTheDocument();
    expect(within(guests).getByText(/66[,.]7/)).toBeInTheDocument();
    expect(
      within(screen.getByRole('row', { name: /Üye/ })).getByText(/33[,.]3/),
    ).toBeInTheDocument();
  });

  it('shows a denied-state card', () => {
    render(
      <StateCard
        title="Bu özet paneli yetkili üyelere açık."
        description="YK veya ekip lideri rolü gerekir."
        tone="warning"
      />,
    );
    expect(screen.getByText('Bu özet paneli yetkili üyelere açık.')).toBeInTheDocument();
  });

  it('uses the SKY LAB mark for loading states', () => {
    render(<StateCard title="Yükleniyor…" isLoading />);

    expect(screen.getByRole('status')).toHaveTextContent('Yükleniyor…');
    expect(document.querySelector('[data-slot="skylab-loader"]')).toBeInTheDocument();
  });

  it('returns focus to the trigger when a drawer closes', async () => {
    const user = userEvent.setup();
    function Harness() {
      const [open, setOpen] = React.useState(false);
      return (
        <>
          <button type="button" onClick={() => setOpen(true)}>
            Paneli aç
          </button>
          <Drawer open={open} onClose={() => setOpen(false)} title="Ayarlar">
            <input aria-label="İlk alan" />
          </Drawer>
        </>
      );
    }
    render(<Harness />);
    const trigger = screen.getByRole('button', { name: 'Paneli aç' });
    await user.click(trigger);
    expect(screen.getByRole('dialog', { name: 'Ayarlar' })).toBeInTheDocument();
    // Base UI moves the initial focus on the next animation frame, not during the click
    await waitFor(() => expect(screen.getByRole('textbox', { name: 'İlk alan' })).toHaveFocus());
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog', { name: 'Ayarlar' })).not.toBeInTheDocument();
    await waitFor(() => expect(trigger).toHaveFocus());
  });

  it('a drawer’s form is sent once when Enter comes again as it slides out', async () => {
    const user = userEvent.setup();
    const sent = jest.fn();
    function Harness() {
      const [open, setOpen] = React.useState(false);
      return (
        <>
          <button onClick={() => setOpen(true)}>Ekle</button>
          <Drawer open={open} onClose={() => setOpen(false)} title="Toplantı ekle">
            <form
              onSubmit={(event) => {
                event.preventDefault();
                sent();
                setOpen(false);
              }}
            >
              <input aria-label="Başlık" />
              <button type="submit">Kaydet</button>
            </form>
          </Drawer>
        </>
      );
    }
    const { finish } = slowClosing();
    try {
      render(<Harness />);
      await user.click(screen.getByRole('button', { name: 'Ekle' }));
      const drawer = await screen.findByRole('dialog');
      const save = within(drawer).getByRole('button', { name: 'Kaydet' });
      save.focus();
      await user.keyboard('{Enter}');
      await waitFor(() => expect(drawer).toHaveAttribute('data-ending-style'));
      // Base UI takes the pointer from a closing drawer, not the keyboard
      expect(save).toHaveFocus();
      await user.keyboard('{Enter}');
      within(drawer).getByLabelText('Başlık').focus();
      await user.keyboard('{Enter}');
      expect(sent).toHaveBeenCalledTimes(1);
    } finally {
      await finish();
    }
    // Opened again, it sends again
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    await user.click(screen.getByRole('button', { name: 'Ekle' }));
    await user.click(await screen.findByRole('button', { name: 'Kaydet' }));
    expect(sent).toHaveBeenCalledTimes(2);
  });
});
