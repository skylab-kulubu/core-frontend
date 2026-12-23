'use client';

import { Component, type ReactNode } from 'react';
import type { PanelModule } from '@/lib/modules/registry';
import { reportModuleError } from '@/lib/modules/report';

type Props = {
  module: PanelModule;
  /** Another value draws the module afresh, such as another page of it. */
  resetKey?: string;
  /** Drawn in the module's place; `reset` draws the module again. */
  fallback: (reset: () => void) => ReactNode;
  children: ReactNode;
};

type State = { failed: boolean; resetKey?: string };

/** Keeps a module that throws while drawing to its own place: the rest of the panel goes on. */
export class ModuleBoundary extends Component<Props, State> {
  state: State = { failed: false, resetKey: this.props.resetKey };

  static getDerivedStateFromError(): Partial<State> {
    return { failed: true };
  }

  static getDerivedStateFromProps({ resetKey }: Props, state: State): State | null {
    return resetKey === state.resetKey ? null : { failed: false, resetKey };
  }

  componentDidCatch(error: unknown) {
    reportModuleError(this.props.module, error, { stage: 'draw' });
  }

  reset = () => this.setState({ failed: false });

  render() {
    return this.state.failed ? this.props.fallback(this.reset) : this.props.children;
  }
}
