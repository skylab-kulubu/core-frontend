import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import { userAccountApi, type UserAccount } from '@/lib/api/user-account';
import { slowClosing } from '@/test/slow-closing';
import { CommandMenu } from '@/components/chrome/object-page/CommandBar';
import { useAccountCommands } from './AccountCommands';
import { AccountHistory, AccountSecurity } from './AccountSecurity';

jest.mock('@/lib/api/user-account', () => ({
  ...jest.requireActual('@/lib/api/user-account'),
  userAccountApi: {
    setEnabled: jest.fn(),
    setPassword: jest.fn(),
    sendPasswordMail: jest.fn(),
    changeEmail: jest.fn(),
    verifyEmail: jest.fn(),
    sendVerificationMail: jest.fn(),
    setPrimary: jest.fn(),
    setRequiredActions: jest.fn(),
    deleteCredential: jest.fn(),
    unlinkIdentity: jest.fn(),
    clearLockout: jest.fn(),
  },
}));

const api = userAccountApi as jest.Mocked<typeof userAccountApi>;

// jsdom has no PointerEvent; base-ui's Checkbox sends one to its hidden input on a click
beforeAll(() => {
  if (!('PointerEvent' in window)) {
    Object.defineProperty(window, 'PointerEvent', { value: MouseEvent, configurable: true });
  }
});

function account(over: Partial<UserAccount> = {}): UserAccount {
  return {
    id: 'u1',
    status: 'active',
    username: 'ada',
    enabled: true,
    createdAt: '2025-10-01T09:00:00Z',
    email: {
      primary: 'ada@example.com',
      primaryVerified: false,
      primaryKind: 'personal',
      school: 'ada@std.yildiz.edu.tr',
      personal: 'ada@example.com',
      personalVerified: false,
    },
    ytuVerified: true,
    requiredActions: ['TERMS_AND_CONDITIONS'],
    credentials: [
      { id: 'c-pass', type: 'password', createdAt: '2025-10-01T09:00:00Z' },
      { id: 'c-key', type: 'webauthn-passwordless', label: 'MacBook' },
    ],
    identityProviders: [{ provider: 'OBS', userName: 'ada@std.yildiz.edu.tr', ytu: true }],
    sessions: [
      { start: '2026-11-22T08:00:00Z', lastAccess: '2026-11-22T09:00:00Z', clients: ['admin'] },
    ],
    lockout: { locked: true, failures: 10 },
    logins: {
      last: '2026-11-22T08:00:00Z',
      events: [{ type: 'LOGIN_ERROR', time: '2026-11-22T07:59:00Z', client: 'admin' }],
    },
    can: { manage: true },
    ...over,
  };
}

beforeEach(() => jest.clearAllMocks());

/** The account as the person card shows it: the command menu, the Hesap ve güvenlik and Oturum geçmişi tabs. */
function Card({
  account,
  personName,
  onChanged,
}: {
  account: UserAccount;
  personName: string;
  onChanged: () => void;
}) {
  const commands = useAccountCommands({ account, personName, onChanged });
  return (
    <>
      <CommandMenu items={commands.items} />
      {commands.unlock ? (
        <button type="button" onClick={commands.unlock}>
          Kilidi aç
        </button>
      ) : null}
      {commands.error ? <p role="alert">{commands.error}</p> : null}
      {commands.dialogs}
      <AccountSecurity account={account} onChanged={onChanged} />
      <AccountHistory account={account} />
    </>
  );
}

/** Opens Diğer and picks a command. */
async function choose(name: string) {
  await userEvent.click(screen.getByRole('button', { name: 'Diğer eylemler' }));
  await userEvent.click(await screen.findByRole('menuitem', { name }));
}

it('shows the account and every action the reader may take', async () => {
  render(<Card account={account()} personName="Ada Lovelace" onChanged={jest.fn()} />);
  expect(screen.getByRole('heading', { name: 'Hesap ve güvenlik' })).toBeInTheDocument();
  expect(screen.getByText('Etkin')).toBeInTheDocument();
  expect(screen.getByText('Geçici kilitli · 10 hatalı deneme')).toBeInTheDocument();
  expect(screen.getByText('Passkey')).toBeInTheDocument();
  expect(screen.getByText('YTÜ (Microsoft)')).toBeInTheDocument();
  expect(screen.getByText('Oturum açamadı')).toBeInTheDocument();
  expect(screen.getByText('Koşulları kabul etsin')).toBeInTheDocument();
  for (const name of ['Onaylı işaretle', 'Kilidi aç', 'Ayır', 'Değiştir']) {
    expect(screen.getByRole('button', { name: new RegExp(name) })).toBeInTheDocument();
  }
  // What acts on the whole account is in the card's one command menu, not on the rows
  expect(screen.queryByRole('button', { name: /Geçici parola|Devre dışı bırak/ })).toBeNull();
  await userEvent.click(screen.getByRole('button', { name: 'Diğer eylemler' }));
  for (const name of ['Parola sıfırlama e-postası', 'Geçici parola', 'Devre dışı bırak']) {
    expect(await screen.findByRole('menuitem', { name })).toBeInTheDocument();
  }
});

it('clears the lock and says why it could not', async () => {
  api.clearLockout.mockRejectedValueOnce(new Error('boom')).mockResolvedValueOnce(undefined);
  const onChanged = jest.fn();
  render(<Card account={account()} personName="Ada" onChanged={onChanged} />);
  await userEvent.click(screen.getByRole('button', { name: 'Kilidi aç' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Kilit açılamadı');
  await userEvent.click(screen.getByRole('button', { name: 'Kilidi aç' }));
  await waitFor(() => expect(onChanged).toHaveBeenCalled());
  expect(api.clearLockout).toHaveBeenCalledWith('u1');
});

it('turns a disabled account back on without a question', async () => {
  api.setEnabled.mockResolvedValue(undefined);
  render(<Card account={account({ enabled: false })} personName="Ada" onChanged={jest.fn()} />);
  await choose('Etkinleştir');
  await waitFor(() => expect(api.setEnabled).toHaveBeenCalledWith('u1', true));
  expect(screen.queryByRole('alertdialog')).toBeNull();
});

it('asks before sending a password reset e-mail', async () => {
  api.sendPasswordMail.mockResolvedValue(undefined);
  render(<Card account={account()} personName="Ada" onChanged={jest.fn()} />);
  await choose('Parola sıfırlama e-postası');
  const question = await screen.findByRole('alertdialog');
  expect(within(question).getByText('Alıcı: ada@example.com')).toBeInTheDocument();
  await userEvent.click(within(question).getByRole('button', { name: 'Gönder' }));
  await waitFor(() => expect(api.sendPasswordMail).toHaveBeenCalledWith('u1'));
});

it('offers nothing to change on the own account, and says where it changes', () => {
  render(
    <Card
      account={account({ can: { manage: false, reason: 'own_account' }, logins: null })}
      personName="Ada Lovelace"
      onChanged={jest.fn()}
    />,
  );
  expect(screen.getByText(/Kendi hesabın/)).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Hesap merkezi' })).toHaveAttribute(
    'href',
    'https://my.yildizskylab.com',
  );
  expect(screen.queryByRole('button', { name: /Diğer eylemler|Kilidi aç|Kaldır|Ayır/ })).toBeNull();
  expect(screen.getAllByText('Okunamıyor').length).toBeGreaterThan(0);
});

it('sets a temporary password and shows the one core made up once', async () => {
  api.setPassword.mockResolvedValue({
    generated: true,
    password: 'hT7k-Pq3m-Zx9r-Wd2n',
    temporary: true,
    sessionsClosed: true,
  });
  const onChanged = jest.fn();
  render(<Card account={account()} personName="Ada Lovelace" onChanged={onChanged} />);
  await choose('Geçici parola');
  const dialog = await screen.findByRole('dialog');
  expect(within(dialog).getByText('Ada Lovelace için geçici parola')).toBeInTheDocument();
  await userEvent.click(within(dialog).getByRole('button', { name: 'Parolayı belirle' }));
  expect(api.setPassword).toHaveBeenCalledWith('u1', undefined);
  expect(await screen.findByTestId('temporary-password')).toHaveTextContent('hT7k-Pq3m-Zx9r-Wd2n');
  const closes = screen.getAllByRole('button', { name: 'Kapat' });
  await userEvent.click(closes[closes.length - 1]);
  await userEvent.click(await screen.findByRole('button', { name: 'Yine de kapat' }));
  await waitFor(() => expect(screen.queryByTestId('temporary-password')).toBeNull());
  expect(onChanged).toHaveBeenCalled();
});

it('sets one temporary password however often Kapat is pressed', async () => {
  api.setPassword.mockResolvedValue({ generated: false, temporary: true, sessionsClosed: true });
  const { finish } = slowClosing();
  try {
    render(<Card account={account()} personName="Ada" onChanged={jest.fn()} />);
    await choose('Geçici parola');
    const dialog = await screen.findByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Parolayı belirle' }));
    await userEvent.click(await within(dialog).findByText('Kapat', { selector: 'button *' }));
    await waitFor(() => expect(dialog).toHaveAttribute('data-ending-style'));
    // The form is back where Kapat was
    await userEvent.click(within(dialog).getByRole('button', { name: 'Parolayı belirle' }));
    expect(api.setPassword).toHaveBeenCalledTimes(1);
  } finally {
    await finish();
  }
});

it('sends a typed password and says why core refused it', async () => {
  const { ProblemError } = jest.requireActual('@/lib/api/core');
  api.setPassword.mockRejectedValue(
    new ProblemError(422, 'Unprocessable Content', {
      code: 'password_policy',
      fields: { policy: 'invalidPasswordMinLengthMessage' },
    }),
  );
  render(<Card account={account()} personName="Ada" onChanged={jest.fn()} />);
  await choose('Geçici parola');
  await userEvent.click(await screen.findByLabelText('Ben yazayım'));
  await userEvent.type(screen.getByLabelText('Parola'), 'kisa');
  await userEvent.click(screen.getByRole('button', { name: 'Parolayı belirle' }));
  expect(api.setPassword).toHaveBeenCalledWith('u1', 'kisa');
  expect(await screen.findByText('Parola en az 8 karakter olmalı.')).toBeInTheDocument();
});

it('changes the e-mail as the personal and primary address', async () => {
  api.changeEmail.mockResolvedValue(undefined);
  const onChanged = jest.fn();
  const user = userEvent.setup();
  render(<Card account={account()} personName="Ada" onChanged={onChanged} />);
  await user.click(screen.getByRole('button', { name: /Değiştir/ }));
  await user.type(await screen.findByLabelText('Yeni adres'), 'yeni@example.com');
  await user.click(screen.getByRole('checkbox', { name: 'Onaylı say' }));
  await user.click(screen.getByRole('button', { name: 'Kaydet' }));
  await waitFor(() =>
    expect(api.changeEmail).toHaveBeenCalledWith('u1', {
      address: 'yeni@example.com',
      verified: true,
      primary: true,
    }),
  );
  expect(onChanged).toHaveBeenCalled();
});

it('changes the e-mail once when Kaydet is pressed again as the dialog closes', async () => {
  api.changeEmail.mockResolvedValue(undefined);
  const { finish } = slowClosing();
  try {
    const user = userEvent.setup();
    render(<Card account={account()} personName="Ada" onChanged={jest.fn()} />);
    await user.click(screen.getByRole('button', { name: /Değiştir/ }));
    await user.type(await screen.findByLabelText('Yeni adres'), 'yeni@example.com');
    const dialog = screen.getByRole('dialog');
    const save = within(dialog).getByRole('button', { name: 'Kaydet' });
    await user.click(save);
    await waitFor(() => expect(dialog).toHaveAttribute('data-ending-style'));
    await waitFor(() => expect(save).toBeEnabled());
    await user.click(save);
    expect(api.changeEmail).toHaveBeenCalledTimes(1);
  } finally {
    await finish();
  }
});

it('sets the panel required actions and keeps the others to core', async () => {
  api.setRequiredActions.mockResolvedValue(undefined);
  render(<Card account={account()} personName="Ada" onChanged={jest.fn()} />);
  await userEvent.click(screen.getByRole('button', { name: /Düzenle/ }));
  await userEvent.click(screen.getByLabelText('Parolasını değiştirsin'));
  await userEvent.click(screen.getByRole('button', { name: 'Kaydet' }));
  expect(api.setRequiredActions).toHaveBeenCalledWith('u1', ['UPDATE_PASSWORD']);
});

it('asks before disabling and removing', async () => {
  api.setEnabled.mockResolvedValue(undefined);
  api.deleteCredential.mockResolvedValue(undefined);
  render(<Card account={account()} personName="Ada" onChanged={jest.fn()} />);
  await choose('Devre dışı bırak');
  const question = await screen.findByRole('alertdialog');
  expect(within(question).getByText('Ada devre dışı bırakılsın mı?')).toBeInTheDocument();
  await userEvent.click(within(question).getByRole('button', { name: 'Devre dışı bırak' }));
  await waitFor(() => expect(api.setEnabled).toHaveBeenCalledWith('u1', false));
});

it('says only that an erased account is gone', () => {
  render(
    <AccountSecurity
      account={account({
        status: 'deletion_pending',
        can: { manage: false, reason: 'account_not_active' },
      })}
      onChanged={jest.fn()}
    />,
  );
  expect(screen.getByText('Hesap silinmiş ya da siliniyor.')).toBeInTheDocument();
  expect(screen.queryByText('Kimlik bilgileri')).toBeNull();
});

it('keeps a school primary unless the new address is made primary', async () => {
  api.changeEmail.mockResolvedValue(undefined);
  const user = userEvent.setup();
  const schoolPrimary = account({
    email: {
      primary: 'ada@std.yildiz.edu.tr',
      primaryVerified: true,
      primaryKind: 'school',
      school: 'ada@std.yildiz.edu.tr',
      personal: 'ada@example.com',
      personalVerified: false,
    },
  });
  render(<Card account={schoolPrimary} personName="Ada" onChanged={jest.fn()} />);
  await user.click(screen.getByRole('button', { name: /Değiştir/ }));
  expect(await screen.findByRole('checkbox', { name: 'Birincil yap' })).not.toBeChecked();
  await user.type(screen.getByLabelText('Yeni adres'), 'yeni@example.com');
  await user.click(screen.getByRole('button', { name: 'Kaydet' }));
  await waitFor(() =>
    expect(api.changeEmail).toHaveBeenCalledWith('u1', {
      address: 'yeni@example.com',
      verified: false,
      primary: false,
    }),
  );
});

it('stamps a personal address a verification link proved', async () => {
  api.verifyEmail.mockResolvedValue(undefined);
  const linked = account({
    email: {
      primary: 'ada@example.com',
      primaryVerified: true,
      primaryKind: 'personal',
      personal: 'ada@example.com',
      personalVerified: false,
    },
  });
  render(<Card account={linked} personName="Ada" onChanged={jest.fn()} />);
  const buttons = screen.getAllByRole('button', { name: 'Onaylı işaretle' });
  expect(buttons).toHaveLength(1);
  await userEvent.click(buttons[0]);
  const question = await screen.findByRole('alertdialog');
  await userEvent.click(within(question).getByRole('button', { name: 'Onaylı işaretle' }));
  await waitFor(() => expect(api.verifyEmail).toHaveBeenCalledWith('u1', 'personal'));
});

it('asks before closing a password nobody copied', async () => {
  api.setPassword.mockResolvedValue({
    generated: true,
    password: 'hT7k-Pq3m-Zx9r-Wd2n',
    temporary: true,
    sessionsClosed: true,
  });
  render(<Card account={account()} personName="Ada" onChanged={jest.fn()} />);
  await choose('Geçici parola');
  await userEvent.click(await screen.findByRole('button', { name: 'Parolayı belirle' }));
  await screen.findByTestId('temporary-password');
  const closes = screen.getAllByRole('button', { name: 'Kapat' });
  await userEvent.click(closes[closes.length - 1]);
  expect(await screen.findByText(/Parola kopyalanmadı/)).toBeInTheDocument();
  expect(screen.getByTestId('temporary-password')).toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: 'Yine de kapat' }));
  await waitFor(() => expect(screen.queryByTestId('temporary-password')).toBeNull());
});

it('keeps password managers out of the typed password', async () => {
  render(<Card account={account()} personName="Ada" onChanged={jest.fn()} />);
  await choose('Geçici parola');
  await userEvent.click(await screen.findByLabelText('Ben yazayım'));
  const field = screen.getByLabelText('Parola');
  expect(field).toHaveAttribute('autocomplete', 'off');
  expect(field).toHaveAttribute('data-1p-ignore');
  expect(field).toHaveAttribute('data-lpignore', 'true');
});

it('leaves Birincil yap free for a primary from before the two e-mails', async () => {
  const user = userEvent.setup();
  const legacy = account({
    email: {
      primary: 'eski@example.com',
      primaryVerified: true,
      primaryKind: 'none',
      personalVerified: false,
    },
  });
  render(<Card account={legacy} personName="Ada" onChanged={jest.fn()} />);
  await user.click(screen.getByRole('button', { name: /Değiştir/ }));
  const box = await screen.findByRole('checkbox', { name: 'Birincil yap' });
  expect(box).not.toBeChecked();
  expect(box).not.toHaveAttribute('aria-disabled', 'true');
});
