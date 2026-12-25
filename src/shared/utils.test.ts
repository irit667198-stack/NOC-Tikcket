import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeSlaDueAt,
  escapeCsvCell,
  generateTicketCode,
  isTicketOverdue,
  isValidIranMobile,
  isValidTargetHost,
  normalizeDigits,
  normalizeIranMobile,
  renderSmsTemplate,
} from './utils';

test('normalizeDigits converts Persian and Arabic digits to ASCII', () => {
  assert.equal(normalizeDigits('۰۹۱۲۳۴۵۶۷۸۹'), '09123456789');
  assert.equal(normalizeDigits('٠٩١٢٣٤٥٦٧٨٩'), '09123456789');
  assert.equal(normalizeDigits('NOC-۰۴۱۲'), 'NOC-0412');
});

test('normalizeIranMobile normalizes country code and Persian digits', () => {
  assert.equal(normalizeIranMobile('۰۹۱۲ ۳۴۵ ۶۷۸۹'), '09123456789');
  assert.equal(normalizeIranMobile('+98 912 345 6789'), '09123456789');
  assert.equal(normalizeIranMobile('00989123456789'), '09123456789');
  assert.equal(normalizeIranMobile('9123456789'), '09123456789');
  assert.equal(isValidIranMobile('۰۹۱۲۳۴۵۶۷۸۹'), true);
  assert.equal(isValidIranMobile('12345'), false);
});

test('generateTicketCode pads sequence deterministically', () => {
  const code = generateTicketCode(42, new Date('2026-12-25T12:00:00Z'));
  assert.equal(code, 'NOC-2612-0042');
});

test('computeSlaDueAt applies priority multiplier accurately', () => {
  const base = '2026-12-25T10:00:00.000Z';
  const p1 = new Date(computeSlaDueAt(base, 'P1', 60)).getTime();
  const p3 = new Date(computeSlaDueAt(base, 'P3', 60)).getTime();
  const p4 = new Date(computeSlaDueAt(base, 'P4', 60)).getTime();
  assert.equal((p1 - new Date(base).getTime()) / 60_000, 15);
  assert.equal((p3 - new Date(base).getTime()) / 60_000, 60);
  assert.equal((p4 - new Date(base).getTime()) / 60_000, 120);
});

test('isTicketOverdue checks open unanswered tickets past SLA', () => {
  const past = new Date(Date.now() - 3600_000).toISOString();
  const future = new Date(Date.now() + 3600_000).toISOString();
  assert.equal(isTicketOverdue({ status: 'new', slaDueAt: past, firstResponseAt: null }), true);
  assert.equal(isTicketOverdue({ status: 'new', slaDueAt: future, firstResponseAt: null }), false);
  assert.equal(isTicketOverdue({ status: 'answered', slaDueAt: past, firstResponseAt: null }), false);
  assert.equal(isTicketOverdue({ status: 'in_progress', slaDueAt: past, firstResponseAt: past }), false);
});

test('renderSmsTemplate replaces template placeholders safely', () => {
  const out = renderSmsTemplate('{customerName} گرامی، تیکت {ticketCode} ثبت شد.', {
    customerName: 'فرهاد رضایی',
    ticketCode: 'NOC-2612-1001',
  });
  assert.equal(out, 'فرهاد رضایی گرامی، تیکت NOC-2612-1001 ثبت شد.');
});

test('escapeCsvCell guards against CSV formula injection and quotes commas', () => {
  assert.equal(escapeCsvCell('=SUM(A1:A2)'), "'=SUM(A1:A2)");
  assert.equal(escapeCsvCell('تهران, شعبه ۱'), '"تهران, شعبه ۱"');
});

test('isValidTargetHost blocks shell injection payloads', () => {
  assert.equal(isValidTargetHost('192.168.1.1'), true);
  assert.equal(isValidTargetHost('router.ariagostar.ir'), true);
  assert.equal(isValidTargetHost('8.8.8.8; rm -rf /'), false);
  assert.equal(isValidTargetHost('$(whoami)'), false);
});
