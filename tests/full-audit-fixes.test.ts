import assert from 'node:assert/strict';
import test from 'node:test';
import type { SupabaseClient } from '@supabase/supabase-js';
import { AUTH_COOKIE_NAME } from '../app/lib/supabase/cookie-name';
import { mapConcurrent } from '../app/lib/map-concurrent';
import { variantSalePrice } from '../app/features/checkout/pricing.server';
import { childrenFromLoader, childrenPayload } from '../app/features/products/components/wizard/children';
import { loadWizardTags } from '../app/features/products/wizard-loader.server';
import { fileUsage } from '../app/features/media/server-api';
import { checkPhoneCode, sendPhoneCode } from '../app/lib/messaging/otp.server';
import { getViewer } from '../app/lib/auth/guards';
import { proxyMedia, warmMedia } from '../app/lib/media-cache.server';
import { tick } from '../app/lib/email/notify-worker.server';
import { uploadMedia } from '../app/features/media/server-api';
import { DEFAULT_MEDIA_SETTINGS } from '../app/lib/media.shared';
import { createServer } from 'node:net';
import sharp from 'sharp';
import { forgetRouting } from '../app/lib/messaging/dispatch.server';
import { forgetRasvioSecrets } from '../app/lib/messaging/rasvio.server';

test('H-10 variant-first sale windows: expired/future/end-exclusive, fallback dates and lower price', () => {
  const now = Date.parse('2026-11-30T12:00:00Z');
  const product = { sale_starts_at: '2026-11-01', sale_ends_at: '2026-12-01' };
  const variant = { price_piastres: 10000, sale_price_piastres: 7000, sale_starts_at: null, sale_ends_at: null };
  assert.equal(variantSalePrice(variant, product, now), 7000);
  assert.equal(variantSalePrice({ ...variant, sale_ends_at: '2026-11-29' }, product, now), 10000);
  assert.equal(variantSalePrice({ ...variant, sale_starts_at: '2026-12-01' }, product, now), 10000);
  assert.equal(variantSalePrice({ ...variant, sale_ends_at: new Date(now).toISOString() }, product, now), 10000);
  assert.equal(variantSalePrice({ ...variant, sale_starts_at: '2026-11-29' }, { sale_starts_at: null, sale_ends_at: null }, now), 7000);
  assert.equal(variantSalePrice({ ...variant, sale_price_piastres: 12000 }, product, now), 10000);
});

test('H-09 loaded stock baseline survives a descriptive edit and accompanies intentional stock changes', () => {
  const draft = childrenFromLoader([{ id: 'group', color_option_id: null, price_piastres: 10000, sale_price_piastres: null, sale_starts_at: null, sale_ends_at: null, images: [], sizes: [{ size_option_id: null, stock: 10, sku: 'SKU' }] }], false);
  draft[0]!.price = '110';
  assert.equal(childrenPayload(draft)[0]!.sizes[0]!.original_stock, 10);
  draft[0]!.sizes[0]!.stock = '12';
  const payload = childrenPayload(draft)[0]!.sizes[0]!;
  assert.equal(payload.stock, 12); assert.equal(payload.original_stock, 10);
});

test('M-01 wizard tags use stable existing columns and surface query errors', async () => {
  const ordered: string[] = [];
  const db = (error: unknown) => ({ from: () => ({ select() { return this; }, is() { return this; }, order(column: string) { ordered.push(column); return column === 'id' ? Promise.resolve({ data: [{ id: 'tag' }], error }) : this; } }) }) as unknown as SupabaseClient;
  assert.equal((await loadWizardTags(db(null))).length, 1); assert.deepEqual(ordered, ['name_ar', 'id']);
  await assert.rejects(loadWizardTags(db({ message: 'Catalogue unavailable' })), /Catalogue unavailable/);
});

test('H-06 media usage uses the caller client and propagates a refused lookup', async () => {
  const db = { rpc: async (name: string, args: unknown) => { assert.equal(name, 'fn_media_usage'); assert.deepEqual(args, { p_path: 'private.webp' }); return { data: [], error: null }; } } as unknown as SupabaseClient;
  assert.deepEqual(await fileUsage(db, 'private.webp'), []);
  await assert.rejects(fileUsage({ rpc: async () => ({ error: { message: 'Forbidden' } }) } as unknown as SupabaseClient, 'private.webp'), /Forbidden/);
});

test('H-07 verification and issuance use atomic RPCs and fail closed on database errors/budgets', async () => {
  const calls: Array<[string, unknown]> = [];
  const db = { rpc: async (name: string, args: unknown) => { calls.push([name, args]); return name === 'fn_check_phone_code' ? { data: { ok: true, userId: 'buyer' }, error: null } : { data: { ok: false, reason: 'too_soon', resendIn: 60 }, error: null }; } } as unknown as SupabaseClient;
  assert.deepEqual(await checkPhoneCode(db, { phone: '+201012345678', purpose: 'reset', code: '123456' }), { ok: true, userId: 'buyer' });
  assert.deepEqual(await sendPhoneCode(db, { phone: '+201012345678', purpose: 'verify', locale: 'en' }), { ok: false, reason: 'too_soon', resendIn: 60 });
  assert.deepEqual(calls.map(([name]) => name), ['fn_check_phone_code', 'fn_issue_phone_code']);
  assert.deepEqual(await checkPhoneCode({ rpc: async () => ({ error: new Error('DB unavailable') }) } as unknown as SupabaseClient, { phone: '+201012345678', purpose: 'reset', code: '123456' }), { ok: false, reason: 'expired' });
});

test('H-03 getViewer returns an active viewer and rejects a blocked profile with an outstanding session', async () => {
  const db = (status: string) => ({ auth: { getSession: async () => ({ data: { session: { access_token: 'local-invalid-jwt' } } }), getUser: async () => ({ data: { user: { id: 'buyer' } }, error: null }) }, rpc: async () => ({ data: { profile: { id: 'buyer', role: 'customer', status }, permissions: [] }, error: null }) }) as unknown as SupabaseClient;
  assert.equal((await getViewer(db('active')))?.viewer?.user.id, 'buyer');
  assert.equal((await getViewer(db('blocked')))?.viewer, null);
});

test('M-05 bounded parallel map preserves order, caps in-flight renders and rejects failures', async () => {
  let active = 0, max = 0;
  const result = await mapConcurrent([5, 4, 3, 2, 1], 2, async n => { active++; max = Math.max(max, active); await new Promise(r => setTimeout(r, n)); active--; return n * 2; });
  assert.deepEqual(result, [10, 8, 6, 4, 2]); assert.equal(max, 2);
  await assert.rejects(mapConcurrent([1, 2], 1, async () => { throw new Error('Forbidden order'); }), /Forbidden order/);
  await assert.rejects(mapConcurrent([1], 0, async n => n), /Invalid concurrency/);
});

test('M-06 video Range proxy streams without buffering and forwards cancellation, If-Range, 206 and 416', async () => {
  const original = globalThis.fetch;
  process.env.SUPABASE_URL = 'http://127.0.0.1:55463'; process.env.SUPABASE_ANON_KEY = 'audit-placeholder';
  try {
    const request = new Request('http://localhost/api/media', { headers: { Range: 'bytes=0-2', 'If-Range': 'etag' } });
    globalThis.fetch = async (_input, init) => {
      assert.equal(new Headers(init?.headers).get('range'), 'bytes=0-2'); assert.equal(new Headers(init?.headers).get('if-range'), 'etag'); assert.equal(init?.signal, request.signal);
      const response = new Response(new Uint8Array([1, 2, 3]), { status: 206, headers: { 'content-type': 'video/mp4', 'content-length': '3', 'content-range': 'bytes 0-2/999999999', 'accept-ranges': 'bytes' } });
      response.arrayBuffer = async () => { throw new Error('Must stream'); }; return response;
    };
    const response = await proxyMedia('brands/range.mp4', request); assert.equal(response?.status, 206); assert.equal(response?.headers.get('content-range'), 'bytes 0-2/999999999'); assert.equal((await response!.arrayBuffer()).byteLength, 3);
    globalThis.fetch = async () => new Response(null, { status: 416, headers: { 'content-range': 'bytes */12' } });
    assert.equal((await proxyMedia('brands/range.mp4', request))?.status, 416);
    globalThis.fetch = async () => new Response('private', { status: 403 }); assert.equal(await proxyMedia('brands/private.mp4', request), null);
  } finally { globalThis.fetch = original; }
});

test('M-06 warmup cancels video/unknown-size objects instead of reading whole bodies', async () => {
  const original = globalThis.fetch; let cancelled = 0;
  try {
    globalThis.fetch = async () => { const r = new Response(new ReadableStream({ cancel() { cancelled++; } }), { headers: { 'content-type': 'video/mp4', 'content-length': '900000000' } }); r.arrayBuffer = async () => { throw new Error('Must not buffer warmup'); }; return r; };
    warmMedia('brands/warm.mp4'); await new Promise(r => setTimeout(r, 20)); assert.equal(cancelled, 1);
  } finally { globalThis.fetch = original; }
});

test('M-04 overlapping notification ticks share one running guard and recover it after rejection', async () => {
  const original = globalThis.fetch; let settings = 0;
  process.env.SUPABASE_URL = 'http://127.0.0.1:55463'; process.env.SUPABASE_SERVICE_ROLE_KEY = 'audit-placeholder';
  try {
    globalThis.fetch = async input => {
      const url = String(input);
      if (url.includes('fn_claim_notification_emails')) return new Response('[]', { headers: { 'content-type': 'application/json' } });
      if (url.includes('key=eq.notifications')) { settings++; await new Promise(r => setTimeout(r, 15)); }
      return new Response('null', { headers: { 'content-type': 'application/json' } });
    };
    await Promise.all([tick(), tick(), tick()]); assert.equal(settings, 1);
    await tick(); assert.equal(settings, 2);
  } finally { globalThis.fetch = original; }
});

test('M-04 retrying failed email preserves the single text-message attempt', async () => {
  const original = globalThis.fetch; let attempt = 0, texts = 0, emails = 0;
  forgetRouting(); forgetRasvioSecrets();
  const json = (value: unknown) => new Response(JSON.stringify(value), { headers: { 'content-type': 'application/json' } });
  process.env.SMTP_NOTIFY_USER = ''; process.env.SMTP_NOTIFY_PASS = '';
  try {
    globalThis.fetch = async (input, init) => {
      const url = new URL(String(input)); const method = init?.method ?? 'GET';
      if (url.pathname.endsWith('/rpc/fn_claim_notification_emails')) return json([{ id: 'notification', user_id: 'seller', type: 'product.approved', payload: {}, created_at: new Date().toISOString(), email_claim: 'claim', email_attempts: ++attempt }]);
      if (url.pathname.endsWith('/rpc/fn_finish_notification_email')) return json(true);
      if (url.pathname.endsWith('/rpc/fn_messaging_secret')) return json(null);
      if (url.pathname.endsWith('/settings')) return json({ value: {} });
      if (url.pathname.endsWith('/profiles')) return json([{ id: 'seller', role: 'vendor', full_name: 'Local seller', email: 'seller@audit.invalid', locale: 'en', phone: '+201012345678' }]);
      if (url.pathname.endsWith('/email_templates')) return json([{ key: 'event:product.approved', is_active: true }]);
      if (url.pathname.endsWith('/message_routes')) return json([{ event_key: 'product.approved', audience: 'vendor', enabled: true, email: true, sms: true, whatsapp: false, wa_sender_id: null }]);
      if (url.pathname.endsWith('/message_texts') || url.pathname.endsWith('/wa_senders')) return json([]);
      if (url.pathname.endsWith('/email_logs')) { emails++; return json({}); }
      if (url.pathname.endsWith('/message_deliveries')) { if (method === 'POST') texts++; return json({ id: 'delivery' }); }
      throw new Error(`Unexpected local worker request: ${url.pathname}`);
    };
    await tick(); await tick();
    assert.equal(emails, 2); assert.equal(texts, 1);
  } finally { globalThis.fetch = original; forgetRouting(); forgetRasvioSecrets(); }
});

test('H-04 scanned library uploads use server storage for image/video/document; infected uploads never reach storage', async () => {
  const original = globalThis.fetch;
  const before = { host: process.env.CLAMAV_HOST, port: process.env.CLAMAV_PORT, scan: process.env.MEDIA_SCAN };
  let verdict = 'stream: OK\0', scans = 0, stored = 0;
  const scanner = createServer(socket => {
    let buffer = Buffer.alloc(0), offset = 10;
    socket.on('data', chunk => {
      buffer = Buffer.concat([buffer, chunk]);
      while (buffer.length >= offset + 4) {
        const length = buffer.readUInt32BE(offset);
        if (buffer.length < offset + 4 + length) return;
        offset += 4 + length;
        if (length === 0) { scans++; socket.end(verdict); return; }
      }
    });
  });
  await new Promise<void>(resolve => scanner.listen(0, '127.0.0.1', resolve));
  process.env.CLAMAV_HOST = '127.0.0.1'; process.env.CLAMAV_PORT = String((scanner.address() as { port: number }).port); delete process.env.MEDIA_SCAN;
  process.env.SUPABASE_URL = 'http://127.0.0.1:55463'; process.env.SUPABASE_SERVICE_ROLE_KEY = 'audit-placeholder';
  const db = { from: () => ({ insert(row: unknown) { return { select: () => ({ single: async () => ({ data: row, error: null }) }) }; } }), storage: { from() { throw new Error('Caller storage must not receive uploads'); } } } as unknown as SupabaseClient;
  try {
    globalThis.fetch = async (input, init) => {
      assert.ok(String(input).includes('/storage/v1/object/'));
      assert.equal(new Headers(init?.headers).get('authorization'), 'Bearer audit-placeholder');
      assert.ok(scans > stored, 'scan must complete before the storage write'); stored++;
      return new Response('{"Key":"local"}', { headers: { 'content-type': 'application/json' } });
    };
    const png = await sharp({ create: { width: 2, height: 2, channels: 3, background: 'red' } }).png().toBuffer();
    const policy = { ...DEFAULT_MEDIA_SETTINGS, allow_video: true, allow_pdf: true, allowed_mimes: [...DEFAULT_MEDIA_SETTINGS.allowed_mimes, "application/pdf"] };
    for (const [bucket, file] of [
      ['media', new File([new Uint8Array(png)], 'logo.png', { type: 'image/png' })],
      ['media', new File(['local-video'], 'product.mp4', { type: 'video/mp4' })],
      ['documents', new File(['%PDF-local'], 'document.pdf', { type: 'application/pdf' })],
    ] as const) await uploadMedia(db, '00000000-0000-0000-0000-000000000002', bucket, file, null, policy);
    assert.equal(stored, 3); assert.equal(scans, 3);
    verdict = 'stream: Eicar-Test-Signature FOUND\0';
    await assert.rejects(uploadMedia(db, 'buyer', 'media', new File([new Uint8Array(png)], 'infected.png', { type: 'image/png' }), null, policy), /infected/);
    assert.equal(stored, 3);

    // Exercise the actual HTTP actions as well as the shared library path.
    verdict = 'stream: OK\0';
    const uid = '00000000-0000-0000-0000-000000000002';
    const user = { id: uid, aud: 'authenticated', role: 'authenticated', email: 'buyer@audit.invalid', user_metadata: {}, app_metadata: {} };
    const exp = Math.floor(Date.now() / 1000) + 3600;
    const jwt = [Buffer.from('{"alg":"HS256"}').toString('base64url'), Buffer.from(JSON.stringify({ sub: uid, aud: 'authenticated', role: 'authenticated', exp })).toString('base64url'), 'local'].join('.');
    const cookie = `${AUTH_COOKIE_NAME}=base64-${Buffer.from(JSON.stringify({ access_token: jwt, refresh_token: 'local-refresh', token_type: 'bearer', expires_at: exp, expires_in: 3600, user })).toString('base64url')}`;
    let messages = 0;
    const finalPaths: string[] = [];
    const json = (value: unknown) => new Response(JSON.stringify(value), { headers: { 'content-type': 'application/json' } });
    globalThis.fetch = async (input, init) => {
      const url = new URL(String(input)); const method = init?.method ?? 'GET';
      if (url.pathname.endsWith('/auth/v1/user')) return json(user);
      if (url.pathname.endsWith('/rpc/fn_viewer_context')) return json({ profile: { id: uid, role: 'vendor', status: 'active' }, vendor: { id: '00000000-0000-0000-0000-000000000011', status: 'active' }, permissions: [] });
      if (url.pathname.endsWith('/rpc/fn_vendor_config')) return json({});
      if (url.pathname.endsWith('/vendors')) return json({ id: '00000000-0000-0000-0000-000000000011', owner_id: uid, status: 'active' });
      if (url.pathname.endsWith('/settings')) return json(url.searchParams.get('key') === 'eq.media' ? { value: policy } : []);
      if (url.pathname.endsWith('/vendor_documents')) return json(method === 'POST' ? { id: '00000000-0000-0000-0000-000000000051' } : []);
      if (url.pathname.includes('/storage/v1/object/info/')) return json({ size: 11, contentType: 'video/mp4' });
      if (url.pathname.includes('/storage/v1/object/contact/quarantine/') && method === 'GET') return new Response('local-video');
      if (url.pathname.includes('/storage/v1/object/') && method === 'POST') {
        assert.equal(new Headers(init?.headers).get('authorization'), 'Bearer audit-placeholder');
        assert.ok(scans > stored); stored++; finalPaths.push(url.pathname); return json({ Key: 'local' });
      }
      if (url.pathname.includes('/storage/v1/object/') && method === 'DELETE') return json([]);
      if (url.pathname.endsWith('/contact_messages')) { if (method === 'POST') messages++; return json({ id: '00000000-0000-0000-0000-000000000061' }); }
      if (url.pathname.endsWith('/email_templates')) return json(null);
      if (url.pathname.endsWith('/email_logs') || url.pathname.endsWith('/health')) return json({});
      throw new Error(`Unexpected local upload request: ${method} ${url.pathname}`);
    };
    const args = (request: Request, params: Record<string, string> = {}) => ({ request, params, context: {}, url: new URL(request.url), pattern: new URL(request.url).pathname });
    const { action: upload } = await import('../app/routes/api/upload');
    const bodyOf = (result: unknown) => (result as { data?: { ok: boolean; path?: string } }).data ?? result as { ok: boolean; path?: string };
    for (const fields of [{ op: 'image', bucket: 'media' }, { op: 'image', bucket: 'documents' }, { op: 'reviewMedia' }, { op: 'vendorDocument', docType: 'national_id' }]) {
      const form = new FormData(); for (const [key, value] of Object.entries(fields)) form.set(key, value);
      form.set('file', new File([new Uint8Array(png)], 'image.png', { type: 'image/png' }));
      const result = bodyOf(await upload(args(new Request('http://localhost/api/upload', { method: 'POST', headers: { Cookie: cookie }, body: form }))));
      assert.equal(result.ok, true, JSON.stringify(result)); assert.match(result.path!, /^u\//);
    }
    const { action: contact } = await import('../app/routes/contact');
    const contactRequest = () => {
      const form = new FormData();
      for (const [key, value] of Object.entries({ name: 'Local buyer', email: 'buyer@audit.invalid', subject: 'Local subject', message: 'A local contact message', topic: 'other', attachments: JSON.stringify([{ path: 'quarantine/2026-11/00000000-0000-0000-0000-000000000071.mp4', name: 'video.mp4', type: 'video/mp4' }]) })) form.set(key, value);
      return new Request('http://localhost/en/contact', { method: 'POST', body: form });
    };
    const result = bodyOf(await contact(args(contactRequest(), { lang: 'en' })));
    assert.equal(result.ok, true, JSON.stringify(result)); assert.equal(messages, 1);
    assert.ok(finalPaths.some(path => path.includes('/contact/inbox/'))); assert.ok(finalPaths.every(path => !path.includes('/quarantine/')));
    verdict = 'stream: Eicar-Test-Signature FOUND\0'; const beforeRefusal = stored;
    const rejected = bodyOf(await contact(args(contactRequest(), { lang: 'en' })));
    assert.equal(rejected.ok, false); assert.equal(messages, 1); assert.equal(stored, beforeRefusal);
  } finally {
    globalThis.fetch = original;
    for (const [key, value] of Object.entries({ CLAMAV_HOST: before.host, CLAMAV_PORT: before.port, MEDIA_SCAN: before.scan })) { if (value === undefined) delete process.env[key]; else process.env[key] = value; }
    await new Promise<void>(resolve => scanner.close(() => resolve()));
  }
});
