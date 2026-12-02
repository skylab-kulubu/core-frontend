import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ProblemError } from '@/lib/api/core';
import { undoFailureReason, useNotify } from '@/lib/ui/use-notify';

function Saver() {
  const notify = useNotify();
  return (
    <button type="button" onClick={() => notify.success('Sezon kaydedildi')}>
      Kaydet
    </button>
  );
}

describe('useNotify', () => {
  it('says a write went through in a polite live region', async () => {
    const user = userEvent.setup();
    render(<Saver />);

    await user.click(screen.getByRole('button', { name: 'Kaydet' }));

    const note = await screen.findByText('Sezon kaydedildi');
    expect(note.closest('[aria-live="polite"]')).not.toBeNull();
  });
});

describe('undoFailureReason', () => {
  it('reads an Event’s refused Geri al as a restore', () => {
    expect(undoFailureReason(new ProblemError(409, 'Conflict', { code: 'event_not_draft' }))).toBe(
      'Yayımlanmış ya da iptal edilmiş etkinliği yalnız YK geri getirir.',
    );
  });
});
