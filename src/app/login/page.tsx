'use client';

import {
  Button,
  SessionExpiredScenePage,
  SkylabLoader,
  SkylabMark,
} from '@skylab-kulubu/skylcn-ui';
import { useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useRef, type ReactNode } from 'react';
import { performClientLogout } from '@/lib/auth/client-logout';
import { withReturnTo } from '@/lib/auth/return-to';
import { accountCenterUrl } from '@/lib/club-switcher';
import { TEXT_SECONDARY } from '@/lib/ui/type-scale';
import { loginErrorMessage } from './login-errors';

/** Null in the sandbox image, which has no account center of its own (club-switcher.ts). */
const accountUrl = accountCenterUrl();

const LOGIN_START = '/api/auth/login';
const STALE_AUTHENTICATION = 'stale_authentication';

/** The page around every state: the mark and the product's name over a card, as in the sign-in. */
function LoginShell({ children }: { children: ReactNode }) {
  return (
    <main className="bg-background flex min-h-dvh flex-col items-center justify-center gap-6 px-4 py-10">
      <div className="flex flex-col items-center gap-3">
        <SkylabMark size={48} />
        <p className="text-foreground-strong text-lg font-semibold tracking-tight">
          SKY LAB <span className="text-muted-foreground font-normal">Yönetim</span>
        </p>
      </div>
      <div className="border-border-subtle bg-card w-full max-w-sm rounded-xl border p-6 shadow-sm">
        {children}
      </div>
    </main>
  );
}

/** Starts the sign-in, which then opens `returnTo` (checked again by the server). */
function startLogin(returnTo: string | null) {
  window.location.href = withReturnTo(LOGIN_START, returnTo);
}

/** One title, one line, then "Tekrar giriş yap" and the account center beside it. */
function LoginState({
  title,
  message,
  action,
  onAction,
}: {
  title: string;
  message?: string;
  action: string;
  onAction: () => void;
}) {
  return (
    <div className="flex flex-col gap-4 text-center">
      <div className="space-y-1.5">
        <h1 className="text-foreground-strong text-base font-semibold">{title}</h1>
        {message ? (
          <p className={`text-secondary-foreground ${TEXT_SECONDARY}`}>{message}</p>
        ) : null}
      </div>
      <div className="flex flex-col gap-2">
        <Button variant="primary" className="w-full" onClick={onAction}>
          {action}
        </Button>
        {accountUrl ? (
          <Button variant="ghost" className="w-full" render={<a href={accountUrl} />}>
            Hesap merkezi
          </Button>
        ) : null}
      </div>
    </div>
  );
}

function Redirecting() {
  return (
    <div role="status" className="flex flex-col items-center gap-3 py-2">
      <SkylabLoader size={40} variant="pulse" />
      <p className={`text-secondary-foreground ${TEXT_SECONDARY}`}>Giriş sayfası açılıyor</p>
    </div>
  );
}

function LoginContent() {
  const searchParams = useSearchParams();
  const error = searchParams.get('error');
  const logout = searchParams.get('logout');
  const returnTo = searchParams.get('returnTo');
  const started = useRef(false);

  useEffect(() => {
    if (error || logout || started.current) return;
    started.current = true;
    startLogin(returnTo);
  }, [error, logout, returnTo]);

  // The sign-in is older than the panel accepts (12 hours, auth-age.ts): the session scene's B
  // ("Oturumlar bir süre sonra kendiliğinden kapanır"); A and C tell of a computer left unlocked.
  if (error === STALE_AUTHENTICATION) {
    return (
      <SessionExpiredScenePage variant="B" onAction={() => startLogin(returnTo)}>
        {accountUrl ? (
          <Button variant="ghost" render={<a href={accountUrl} />}>
            Hesap merkezi
          </Button>
        ) : null}
      </SessionExpiredScenePage>
    );
  }

  if (error) {
    return (
      <LoginShell>
        <LoginState
          title="Giriş yapılamadı"
          message={loginErrorMessage(error)}
          action="Tekrar giriş yap"
          onAction={() => startLogin(returnTo)}
        />
      </LoginShell>
    );
  }

  if (logout === 'failed') {
    return (
      <LoginShell>
        <LoginState
          title="Çıkış yapılamadı"
          message="Oturum açık kaldı. Yeniden dene."
          action="Yeniden dene"
          onAction={() => void performClientLogout()}
        />
      </LoginShell>
    );
  }

  if (logout) {
    const signInAgain = async () => {
      localStorage.removeItem('auth_token');
      sessionStorage.removeItem('auth_user');
      await fetch('/api/auth/logout', {
        method: 'POST',
        credentials: 'include',
      }).catch(() => undefined);
      await new Promise((resolve) => setTimeout(resolve, 300));
      // Whoever signs in next starts at the front page
      startLogin(null);
    };

    return (
      <LoginShell>
        <LoginState title="Çıkış yapıldı" action="Giriş yap" onAction={() => void signInAgain()} />
      </LoginShell>
    );
  }

  return (
    <LoginShell>
      <Redirecting />
    </LoginShell>
  );
}

export default function LoginPage() {
  return (
    <Suspense
      fallback={
        <LoginShell>
          <Redirecting />
        </LoginShell>
      }
    >
      <LoginContent />
    </Suspense>
  );
}
