import { screen } from '@testing-library/react';
import type { UserEvent } from '@testing-library/user-event';

/** Picks a command of the competition's "Diğer" menu: "Geçmiş", "Yenile". */
export async function pickCommand(user: UserEvent, name: string) {
  await user.click(await screen.findByRole('button', { name: 'Diğer eylemler' }));
  await user.click(await screen.findByRole('menuitem', { name }));
}
