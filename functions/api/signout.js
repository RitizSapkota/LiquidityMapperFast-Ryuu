// GET /api/signout: forget the member cookie in this browser.
import { clearCookie } from '../_lib/member.js';

export function onRequestGet({ request }) {
  return new Response(null, { status: 302, headers: { Location: `${new URL(request.url).origin}/`, 'Set-Cookie': clearCookie, 'Cache-Control': 'no-store' } });
}
