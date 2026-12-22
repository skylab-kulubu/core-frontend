'use client';

import { Component, type ReactNode } from 'react';
import { moduleJustClosed } from '@/lib/modules/closing';

type State = { passOn: { error: unknown } | null };

/**
 * Around the chrome's page. React gives an error thrown while a page is taken down (an effect's
 * cleanup) to the nearest boundary that stays, which would be the whole panel's. When the page
 * taken down was a module's, this one catches it and draws the page the person went to; every
 * other error goes on up as if it were not here.
 */
export class ModuleLeftovers extends Component<{ children: ReactNode }, State> {
  state: State = { passOn: null };

  static getDerivedStateFromError(error: unknown): State {
    return { passOn: moduleJustClosed() ? null : { error } };
  }

  componentDidCatch(error: unknown) {
    if (moduleJustClosed()) console.error('panel module: failed while closing', error);
  }

  render() {
    if (this.state.passOn) throw this.state.passOn.error;
    return this.props.children;
  }
}
