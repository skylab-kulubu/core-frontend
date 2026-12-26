import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ProblemError } from '@/lib/api/core';
import { CONFIRM_STALL_MS, useConfirm, type ConfirmRequest } from '@/lib/ui/use-confirm';
import { useNotify } from '@/lib/ui/use-notify';

function Remover({
  onConfirm,
  failure,
}: {
  onConfirm: ConfirmRequest['onConfirm'];
  failure?: ConfirmRequest['failure'];
}) {
  const [ask, dialog] = useConfirm();
  return (
    <>
      <button
        type="button"
        onClick={() =>
          ask({
            title: '"Açılış" oturumu silinsin mi?',
            description: 'Hemen ardından Geri al ile geri getirebilirsin.',
            actionLabel: 'Oturumu sil',
            onConfirm,
            failure,
          })
        }
      >
        Sil
      </button>
      {dialog}
    </>
  );
}

describe('useConfirm', () => {
  it('names the action and its target, starts on the safe button and runs only when confirmed', async () => {
    const user = userEvent.setup();
    const onConfirm = jest.fn();
    render(<Remover onConfirm={onConfirm} />);

    await user.click(screen.getByRole('button', { name: 'Sil' }));
    const dialog = await screen.findByRole('alertdialog', {
      name: '"Açılış" oturumu silinsin mi?',
    });
    expect(dialog).toHaveTextContent('Hemen ardından Geri al ile geri getirebilirsin.');
    await waitFor(() =>
      expect(within(dialog).getByRole('button', { name: 'Vazgeç' })).toHaveFocus(),
    );

    await user.click(within(dialog).getByRole('button', { name: 'Vazgeç' }));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
    expect(onConfirm).not.toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: 'Sil' }));
    const again = await screen.findByRole('alertdialog');
    await user.click(within(again).getByRole('button', { name: 'Oturumu sil' }));
    expect(onConfirm).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
  });

  it('blocks the action when the answer leaves nothing to do, and puts the keyboard on Vazgeç', async () => {
    const user = userEvent.setup();
    const onConfirm = jest.fn().mockRejectedValue(new ProblemError(422, 'x'));
    function Sender() {
      const [ask, dialog] = useConfirm();
      return (
        <>
          <button
            type="button"
            onClick={() =>
              ask({
                title: '2 kişiye gönderilsin mi?',
                content: <p>İki kişi</p>,
                actionLabel: 'Gönder',
                onConfirm,
                afterFailure: () => ({
                  title: 'Gidecek kimse yok',
                  content: <p>Kimse</p>,
                  blocked: true,
                }),
              })
            }
          >
            Aç
          </button>
          {dialog}
        </>
      );
    }
    render(<Sender />);
    await user.click(screen.getByRole('button', { name: 'Aç' }));
    const dialog = await screen.findByRole('alertdialog');
    const action = within(dialog).getByRole('button', { name: 'Gönder' });
    await user.click(action);
    await waitFor(() => expect(dialog).toHaveAccessibleName('Gidecek kimse yok'));
    expect(dialog).toHaveTextContent('Kimse');
    expect(action).toBeDisabled();
    const leave = within(dialog).getByRole('button', { name: 'Vazgeç' });
    await waitFor(() => expect(leave).toHaveFocus());
    fireEvent.click(action);
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });

  it('stays open with its button pending until the action finishes, then closes', async () => {
    const user = userEvent.setup();
    let finish: () => void = () => {};
    const onConfirm = jest.fn(
      () =>
        new Promise<void>((resolve) => {
          finish = resolve;
        }),
    );
    render(<Remover onConfirm={onConfirm} />);

    await user.click(screen.getByRole('button', { name: 'Sil' }));
    const dialog = await screen.findByRole('alertdialog');
    await user.click(within(dialog).getByRole('button', { name: 'Oturumu sil' }));

    expect(onConfirm).toHaveBeenCalledTimes(1);
    const action = within(dialog).getByRole('button', { name: 'Oturumu sil' });
    expect(action).toBeDisabled();
    // skylcn-ui's pending look: aria-busy once the wait is long enough to show
    await waitFor(() => expect(action).toHaveAttribute('aria-busy', 'true'));
    // Vazgeç cannot drop a running action, and says so: disabled, not silently inert
    const cancel = within(dialog).getByRole('button', { name: 'Vazgeç' });
    expect(cancel).toBeDisabled();
    expect(cancel).toHaveAttribute('aria-disabled', 'true');
    await user.keyboard('{Escape}');
    expect(screen.getByRole('alertdialog')).toBeInTheDocument();

    finish();
    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
  });

  it('says a refusal inside the dialog in Turkish, never core’s English, and stays open', async () => {
    const user = userEvent.setup();
    const onConfirm = jest.fn().mockRejectedValue(
      new ProblemError(409, 'Conflict', {
        detail: 'session is referenced by 3 check-ins and cannot be deleted',
      }),
    );
    render(<Remover onConfirm={onConfirm} failure="Oturum silinemedi" />);

    await user.click(screen.getByRole('button', { name: 'Sil' }));
    const dialog = await screen.findByRole('alertdialog');
    await user.click(within(dialog).getByRole('button', { name: 'Oturumu sil' }));

    const alert = await within(dialog).findByRole('alert');
    expect(alert).toHaveTextContent('Kayıt şu anki durumunda buna uygun değil');
    expect(dialog).not.toHaveTextContent('Conflict');
    expect(dialog).not.toHaveTextContent('referenced');
    expect(within(dialog).getByRole('button', { name: 'Oturumu sil' })).toBeEnabled();
    // Not a toast: the only alert on the page is the dialog's
    expect(screen.getAllByRole('alert')).toHaveLength(1);

    // Asked again, the dialog starts clean
    await user.click(within(dialog).getByRole('button', { name: 'Vazgeç' }));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
    await user.click(screen.getByRole('button', { name: 'Sil' }));
    expect(within(await screen.findByRole('alertdialog')).queryByRole('alert')).toBeNull();
  });

  it('puts the keyboard back in the dialog when a refusal finds it nowhere', async () => {
    const user = userEvent.setup();
    let refuse!: (cause: unknown) => void;
    render(<Remover onConfirm={() => new Promise((_, reject) => (refuse = reject))} />);
    await user.click(screen.getByRole('button', { name: 'Sil' }));
    const dialog = await screen.findByRole('alertdialog');
    await user.click(within(dialog).getByRole('button', { name: 'Oturumu sil' }));
    // As a browser does once the button goes off
    act(() => (document.activeElement as HTMLElement).blur());
    await act(async () => refuse(new ProblemError(409, 'Conflict')));
    expect(within(dialog).getByRole('button', { name: 'Vazgeç' })).toHaveFocus();
  });

  it('uses the request’s fallback when the failure is not core’s', async () => {
    const user = userEvent.setup();
    render(
      <Remover
        onConfirm={jest.fn().mockRejectedValue(new Error('boom'))}
        failure="Oturum silinemedi"
      />,
    );
    await user.click(screen.getByRole('button', { name: 'Sil' }));
    const dialog = await screen.findByRole('alertdialog');
    await user.click(within(dialog).getByRole('button', { name: 'Oturumu sil' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('Oturum silinemedi');
    expect(dialog).not.toHaveTextContent('boom');
  });

  it('says what the request asks after a refusal, in the same open dialog', async () => {
    const user = userEvent.setup();
    function Batch() {
      const [ask, dialog] = useConfirm();
      return (
        <>
          <button
            type="button"
            onClick={() =>
              ask({
                title: '2 kişi eklensin mi?',
                description: 'Ada ve Cem',
                actionLabel: 'Ekle',
                destructive: false,
                onConfirm: jest.fn().mockRejectedValue(new Error('boom')),
                failure: 'Cem eklenemedi',
                afterFailure: () => ({ title: 'Cem eklensin mi?', description: undefined }),
              })
            }
          >
            Ekle
          </button>
          {dialog}
        </>
      );
    }
    render(<Batch />);
    await user.click(screen.getByRole('button', { name: 'Ekle' }));
    const dialog = await screen.findByRole('alertdialog', { name: '2 kişi eklensin mi?' });
    await user.click(within(dialog).getByRole('button', { name: 'Ekle' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('Cem eklenemedi');
    expect(screen.getByRole('alertdialog', { name: 'Cem eklensin mi?' })).toBe(dialog);
    expect(dialog).not.toHaveTextContent('Ada ve Cem');
  });

  it('closes on success and then shows the toast the action raised', async () => {
    const user = userEvent.setup();
    function Saver() {
      const notify = useNotify();
      return <Remover onConfirm={async () => notify.success('Oturum silindi')} />;
    }
    render(<Saver />);
    await user.click(screen.getByRole('button', { name: 'Sil' }));
    await user.click(
      within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Oturumu sil' }),
    );
    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
    expect(await screen.findByText('Oturum silindi')).toBeInTheDocument();
  });

  it('runs the action once when two clicks land in the same batch', async () => {
    const user = userEvent.setup();
    const onConfirm = jest.fn(() => new Promise<void>(() => {}));
    render(<Remover onConfirm={onConfirm} />);
    await user.click(screen.getByRole('button', { name: 'Sil' }));
    const action = within(await screen.findByRole('alertdialog')).getByRole('button', {
      name: 'Oturumu sil',
    });
    act(() => {
      action.click();
      action.click();
    });
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });

  it('a question its action asks at once opens with its button ready', async () => {
    const user = userEvent.setup();
    const second = jest.fn(async () => {});
    function Asker() {
      const [confirm, dialog] = useConfirm();
      const first = () =>
        confirm({
          title: 'İlk soru',
          actionLabel: 'Devam et',
          onConfirm: async () => {
            confirm({ title: 'İkinci soru', actionLabel: 'Bitir', onConfirm: second });
          },
        });
      return (
        <>
          <button onClick={first}>Sor</button>
          {dialog}
        </>
      );
    }
    render(<Asker />);
    await user.click(screen.getByRole('button', { name: 'Sor' }));
    await user.click(await screen.findByRole('button', { name: 'Devam et' }));
    const finish = await screen.findByRole('button', { name: 'Bitir' });
    expect(finish).toBeEnabled();
    await user.click(finish);
    expect(second).toHaveBeenCalledTimes(1);
  });

  describe('while the dialog closes', () => {
    // jsdom animates nothing, so a dialog is gone at once: here its closing lasts until `gone`
    let end: () => void = () => {};
    const slowClosing = () => {
      const finished = new Promise<void>((resolve) => {
        end = resolve;
      });
      Element.prototype.getAnimations = function getAnimations() {
        return this.hasAttribute('data-ending-style') ? [{ finished } as unknown as Animation] : [];
      };
    };
    const gone = async () => {
      await act(async () => end());
      await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
    };
    beforeEach(slowClosing);
    afterEach(async () => {
      await act(async () => end());
      delete (Element.prototype as Partial<Element>).getAnimations;
    });

    type User = ReturnType<typeof userEvent.setup>;
    async function question(user: User) {
      await user.click(screen.getByRole('button', { name: 'Sil' }));
      const dialog = await screen.findByRole('alertdialog');
      const [cancel, action] = ['Vazgeç', 'Oturumu sil'].map((name) =>
        within(dialog).getByRole('button', { name }),
      );
      return { dialog, cancel, action };
    }
    const closing = (dialog: HTMLElement) =>
      waitFor(() => expect(dialog).toHaveAttribute('data-ending-style'));

    it.each([
      ['answered fast', () => Promise.resolve()],
      ['done at once', () => undefined],
    ])('does not run the action again on a second click, %s', async (_, work) => {
      const user = userEvent.setup();
      const onConfirm = jest.fn(work);
      render(<Remover onConfirm={onConfirm} />);
      const first = await question(user);
      await user.click(first.action);
      await closing(first.dialog);
      fireEvent.click(first.action);
      await act(async () => {});
      expect(onConfirm).toHaveBeenCalledTimes(1);

      // Asked again, it runs again
      await gone();
      await user.click((await question(user)).action);
      expect(onConfirm).toHaveBeenCalledTimes(2);
    });

    it('does not run the action once the reader chose Vazgeç', async () => {
      const user = userEvent.setup();
      const onConfirm = jest.fn();
      render(<Remover onConfirm={onConfirm} />);
      const { dialog, cancel, action } = await question(user);
      await user.click(cancel);
      await closing(dialog);
      fireEvent.click(action);
      expect(onConfirm).not.toHaveBeenCalled();
    });

    it('runs again after a refusal, then not while it closes', async () => {
      const user = userEvent.setup();
      const onConfirm = jest.fn().mockRejectedValueOnce(new Error('boom')).mockResolvedValue(null);
      render(<Remover onConfirm={onConfirm} failure="Oturum silinemedi" />);
      const { dialog, action } = await question(user);
      await user.click(action);
      await within(dialog).findByRole('alert');
      await user.click(action);
      await closing(dialog);
      fireEvent.click(action);
      await act(async () => {});
      expect(onConfirm).toHaveBeenCalledTimes(2);
    });

    it('keeps the look its buttons had when the answer came', async () => {
      const user = userEvent.setup();
      let finish: () => void = () => {};
      const answer = () => act(async () => finish());
      render(<Remover onConfirm={() => new Promise<void>((resolve) => (finish = resolve))} />);
      const look = (...buttons: HTMLElement[]) =>
        buttons.map((button) => [button.hasAttribute('disabled'), button.ariaBusy]);
      // Longer than the wait before a loader shows, and than the shortest time it stays
      const loaderTime = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 600)));

      // Answered before the loader showed: none starts now
      const fast = await question(user);
      await user.click(fast.action);
      await answer();
      await closing(fast.dialog);
      await loaderTime();
      expect(look(fast.cancel, fast.action)).toEqual([
        [true, null],
        [true, null],
      ]);
      await gone();

      // Answered under the loader: it stays
      slowClosing();
      const slow = await question(user);
      await user.click(slow.action);
      await waitFor(() => expect(slow.action).toHaveAttribute('aria-busy', 'true'));
      await answer();
      await closing(slow.dialog);
      await loaderTime();
      expect(look(slow.cancel, slow.action)).toEqual([
        [true, null],
        [true, 'true'],
      ]);
    });

    it.each(['Oturumu sil', 'Vazgeç'])('leaves focus where it went meanwhile, %s', async (name) => {
      const user = userEvent.setup();
      render(
        <>
          <Remover onConfirm={async () => {}} />
          <input aria-label="Puan" />
        </>,
      );
      const { dialog } = await question(user);
      await user.click(within(dialog).getByRole('button', { name }));
      await closing(dialog);
      const field = screen.getByLabelText('Puan');
      act(() => field.focus());
      await gone();
      expect(field).toHaveFocus();
    });

    it.each(['the page', 'the drawer around it'])(
      'gives focus back to the button that asked when %s has it',
      async (holder) => {
        const user = userEvent.setup();
        render(
          <div role="group" tabIndex={-1}>
            <Remover onConfirm={async () => {}} />
          </div>,
        );
        const { dialog, action } = await question(user);
        await user.click(action);
        await closing(dialog);
        // As a drawer does when its focused control goes away
        if (holder !== 'the page') act(() => screen.getByRole('group').focus());
        await gone();
        expect(screen.getByRole('button', { name: 'Sil' })).toHaveFocus();
      },
    );
  });

  describe('when core does not answer', () => {
    beforeEach(() => jest.useFakeTimers());
    afterEach(() => jest.useRealTimers());

    async function askAndHang(onConfirm: ConfirmRequest['onConfirm']) {
      const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
      render(<Remover onConfirm={onConfirm} failure="Oturum silinemedi" />);
      await user.click(screen.getByRole('button', { name: 'Sil' }));
      const dialog = await screen.findByRole('alertdialog');
      await user.click(within(dialog).getByRole('button', { name: 'Oturumu sil' }));
      return { user, dialog };
    }

    it('holds the reader until the wait runs out, then says so and lets them leave', async () => {
      const { dialog } = await askAndHang(() => new Promise<void>(() => {}));

      await act(async () => {
        jest.advanceTimersByTime(CONFIRM_STALL_MS - 1_000);
      });
      fireEvent.keyDown(dialog, { key: 'Escape' });
      expect(screen.getByRole('alertdialog')).toBeInTheDocument();
      expect(within(dialog).queryByRole('alert')).toBeNull();

      await act(async () => {
        jest.advanceTimersByTime(1_000);
      });
      expect(within(dialog).getByRole('alert')).toHaveTextContent(
        'Sunucu yanıt vermedi; sonucu listeden denetle.',
      );
      const cancel = within(dialog).getByRole('button', { name: 'Vazgeç' });
      expect(cancel).toBeEnabled();
      // The keyboard lands on the way out
      expect(cancel).toHaveFocus();
      // The request still runs: the action cannot be sent a second time
      expect(within(dialog).getByRole('button', { name: 'Oturumu sil' })).toBeDisabled();

      fireEvent.keyDown(dialog, { key: 'Escape' });
      await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
    });

    it('starts the wait over each time a request of the action answers', async () => {
      let answered: () => void = () => {};
      const { dialog } = await askAndHang(
        (step) =>
          new Promise<void>(() => {
            answered = step;
          }),
      );
      for (let request = 0; request < 3; request += 1) {
        await act(async () => {
          jest.advanceTimersByTime(CONFIRM_STALL_MS - 1_000);
        });
        await act(async () => answered());
      }
      expect(within(dialog).queryByRole('alert')).toBeNull();
      expect(within(dialog).getByRole('button', { name: 'Vazgeç' })).toBeDisabled();

      await act(async () => {
        jest.advanceTimersByTime(CONFIRM_STALL_MS);
      });
      expect(within(dialog).getByRole('alert')).toHaveTextContent('Sunucu yanıt vermedi');
    });

    it('says a late refusal as an error toast once the reader has left', async () => {
      let refuse: (err: unknown) => void = () => {};
      const { user, dialog } = await askAndHang(
        () =>
          new Promise<void>((_, reject) => {
            refuse = reject;
          }),
      );
      await act(async () => {
        jest.advanceTimersByTime(CONFIRM_STALL_MS);
      });
      await user.click(within(dialog).getByRole('button', { name: 'Vazgeç' }));
      await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());

      await act(async () => refuse(new ProblemError(403, 'Forbidden')));
      const alert = await screen.findByRole('alert');
      expect(alert).toHaveTextContent('İşlem tamamlanamadı');
      expect(alert).toHaveTextContent('Bu işlem için yetkin yok.');
    });

    it('still says a late refusal when another question has opened meanwhile', async () => {
      let refuse: (err: unknown) => void = () => {};
      const { user, dialog } = await askAndHang(
        () =>
          new Promise<void>((_, reject) => {
            refuse = reject;
          }),
      );
      await act(async () => {
        jest.advanceTimersByTime(CONFIRM_STALL_MS);
      });
      await user.click(within(dialog).getByRole('button', { name: 'Vazgeç' }));
      await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
      await user.click(screen.getByRole('button', { name: 'Sil' }));
      const next = await screen.findByRole('alertdialog');

      await act(async () => refuse(new ProblemError(403, 'Forbidden')));
      // Not in the new question, which is about something else, but as an error toast
      expect(within(next).queryByRole('alert')).toBeNull();
      const said = await screen.findAllByText('İşlem tamamlanamadı');
      expect(said.some((node) => node.closest('[data-slot="toast-viewport"]'))).toBe(true);
    });
  });
});
