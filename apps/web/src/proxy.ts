import { NextResponse, type NextRequest } from 'next/server';

export function proxy(request: NextRequest) {
  const requestId = request.headers.get('x-request-id') || crypto.randomUUID();
  const pathname = request.nextUrl.pathname;

  // Fast UX redirect for unauthenticated browser visits to /dashboard.
  // NOTE: Never treated as an authorization boundary — every API route verifies
  // the hashed session token and organization membership server-side.
  if (pathname.startsWith('/dashboard')) {
    const hasSessionCookie = Boolean(request.cookies.get('sg_session')?.value);
    if (!hasSessionCookie) {
      const loginUrl = new URL('/login', request.url);
      loginUrl.searchParams.set('next', pathname);
      return NextResponse.redirect(loginUrl);
    }
  }

  const requestHeaders = new Headers(request.headers);
  requestHeaders.set('x-request-id', requestId);

  const response = NextResponse.next({
    request: { headers: requestHeaders },
  });
  response.headers.set('X-Request-Id', requestId);
  return response;
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico).*)'],
};
