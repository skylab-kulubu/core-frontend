import { NextResponse } from 'next/server';
import { getOAuth2AuthUrl } from '@/lib/auth/oauth2';
import { createOAuthTransaction, writeOAuthTransactionCookies } from '@/lib/auth/oauth-transaction';
import { safeReturnTo } from '@/lib/auth/return-to';

export async function GET(request: Request) {
  const transaction = createOAuthTransaction();
  const authUrl = getOAuth2AuthUrl(transaction.state, transaction.codeChallenge);
  const response = NextResponse.redirect(new URL(authUrl, request.url));

  if (!authUrl.startsWith('/')) {
    const returnTo = safeReturnTo(new URL(request.url).searchParams.get('returnTo'));
    writeOAuthTransactionCookies(response.cookies, { ...transaction, returnTo });
  }

  return response;
}
