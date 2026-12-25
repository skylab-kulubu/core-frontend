import {
  DEFAULT_MAIL_ORIGIN,
  eventMailComposeHref,
  eventMailListHref,
  mailOrigin,
  openEventMail,
} from './event-mail';

describe('event mail SkyNotify links', () => {
  const original = process.env.NEXT_PUBLIC_MAIL_URL;
  const listId = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';

  afterEach(() => {
    if (original === undefined) delete process.env.NEXT_PUBLIC_MAIL_URL;
    else process.env.NEXT_PUBLIC_MAIL_URL = original;
  });

  it('defaults the SkyNotify origin when the public env is empty', () => {
    expect(mailOrigin('')).toBe(DEFAULT_MAIL_ORIGIN);
    expect(mailOrigin('   ')).toBe(DEFAULT_MAIL_ORIGIN);
    expect(mailOrigin(undefined)).toBe('https://notify.yildizskylab.com');
    process.env.NEXT_PUBLIC_MAIL_URL = '';
    expect(eventMailComposeHref(listId)).toBe(
      'https://notify.yildizskylab.com/mail-tasks/create?mail_list_id=aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
    );
  });

  it('opens SkyNotify compose with the Event mailing list', () => {
    expect(eventMailComposeHref(listId)).toBe(
      'https://notify.yildizskylab.com/mail-tasks/create?mail_list_id=aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
    );
  });

  it('opens the SkyNotify list show page for that Event', () => {
    expect(eventMailListHref(listId)).toBe(
      'https://notify.yildizskylab.com/mailing-lists/show/aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
    );
  });

  it('uses the public mail origin when set', () => {
    process.env.NEXT_PUBLIC_MAIL_URL = 'https://mail.example.test/';
    expect(eventMailComposeHref(listId)).toBe(
      'https://mail.example.test/mail-tasks/create?mail_list_id=aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
    );
  });

  describe('openEventMail', () => {
    const compose = eventMailComposeHref(listId, DEFAULT_MAIL_ORIGIN);
    const open = jest.spyOn(window, 'open');
    const tabOf = (closed = false) => ({
      closed,
      opener: window as Window | null,
      location: { href: '' },
      close: jest.fn(),
    });
    beforeEach(() => open.mockReset());
    afterAll(() => open.mockRestore());

    it('opens the tab at the click, then shows compose for the synced list in it', async () => {
      const tab = tabOf();
      open.mockReturnValue(tab as unknown as Window);
      const sync = jest.fn(async () => {
        // Still in the click: the tab is there before the list is asked for
        expect(open).toHaveBeenCalledWith('', '_blank');
        return { mailListId: listId };
      });
      await expect(openEventMail('e1', sync)).resolves.toBeNull();
      expect(sync).toHaveBeenCalledWith('e1');
      expect(tab.location.href).toBe(compose);
      expect(tab.opener).toBeNull();
      expect(open).toHaveBeenCalledTimes(1);
    });

    it('answers the address when the browser blocked the tab or it was closed', async () => {
      open.mockReturnValueOnce(null);
      await expect(openEventMail('e1', async () => ({ mailListId: listId }))).resolves.toBe(
        compose,
      );
      open.mockReturnValueOnce(tabOf(true) as unknown as Window);
      await expect(openEventMail('e1', async () => ({ mailListId: listId }))).resolves.toBe(
        compose,
      );
    });

    it('closes the empty tab when the list cannot be made', async () => {
      const tab = tabOf();
      open.mockReturnValue(tab as unknown as Window);
      const down = new Error('503');
      await expect(openEventMail('e1', () => Promise.reject(down))).rejects.toBe(down);
      expect(tab.close).toHaveBeenCalled();
    });
  });
});
