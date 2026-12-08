import { forgetSessionEnded, noteSessionEnded } from '@/lib/auth/session-ended';

let visibility: DocumentVisibilityState = 'visible';

function show(state: DocumentVisibilityState) {
  visibility = state;
  document.dispatchEvent(new Event('visibilitychange'));
}

describe('noteSessionEnded', () => {
  beforeEach(() => {
    visibility = 'visible';
    jest.spyOn(document, 'visibilityState', 'get').mockImplementation(() => visibility);
  });

  afterEach(() => {
    forgetSessionEnded();
    jest.restoreAllMocks();
  });

  it('sends a visible page to the login once, however many calls found the session over', () => {
    const leave = jest.fn();
    noteSessionEnded(leave);
    noteSessionEnded(leave);
    noteSessionEnded(leave);
    expect(leave).toHaveBeenCalledTimes(1);
  });

  it('lets a hidden tab wait until it is shown', () => {
    const leave = jest.fn();
    visibility = 'hidden';
    noteSessionEnded(leave);
    expect(leave).not.toHaveBeenCalled();
    show('hidden');
    expect(leave).not.toHaveBeenCalled();
    show('visible');
    expect(leave).toHaveBeenCalledTimes(1);
    show('hidden');
    show('visible');
    expect(leave).toHaveBeenCalledTimes(1);
  });
});
