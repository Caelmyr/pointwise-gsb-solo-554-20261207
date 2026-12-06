import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mount, move, published } from '../src/journal.mjs';
import { checksum, pack } from '../src/archive.mjs';
import {
  SCREENS, createSession, probeTile, adoptSlip, makeSlip, makeTicket,
  verifyDocument, verdictFor, screenCsv,
} from '../src/screen.mjs';

const first = () => move(mount('conflict'), 'test-A');
const low = () => move(move(move(first(), 'cached-A'), 'cached-B'), 'fence');
const fast = () => move(move(first(), 'direct-A'), 'direct-B');

function fullChain(screen, state = low()){
  const main = createSession(screen, state);
  const a = probeTile(main, 'A');
  const slip = makeSlip(main);
  const page = createSession(screen, state);
  adoptSlip(page, slip);
  const b = probeTile(page, 'B');
  const ticket = makeTicket(page);
  return { main, a, slip, page, b, ticket };
}

test('screen / the fixed low-traffic artifact is published and sealed', () => {
  assert.equal(published(low()), true);
  assert.equal(published(fast()), true);
  assert.equal(pack(low()).checksum, pack(low()).checksum);
});

test('screen / Clear reads A=5 and B=7 from public RAM with cold display slots', () => {
  const { a, b, ticket } = fullChain('clear');
  assert.deepEqual([a.value, a.source, a.slot, a.address], [5, 'RAM read', 0, 0]);
  assert.deepEqual([b.value, b.source, b.slot, b.address], [7, 'RAM read', 0, 2]);
  assert.equal(ticket.verdict.code, 'accepted');
  assert.equal(ticket.verdict.accepted, true);
});

test('screen / Retained A cold diagnostic read never replaces the resident B-3 line', () => {
  const session = createSession('retained', low());
  const before = JSON.stringify(session.cache.slots);
  const a = probeTile(session, 'A');
  assert.equal(a.source, 'RAM read');
  assert.equal(a.value, 5);
  assert.equal(a.hit, false);
  assert.equal(JSON.stringify(session.cache.slots), before, 'A probe must be non-allocating');
  const b = probeTile(session, 'B');
  assert.deepEqual([b.value, b.source, b.hit, b.slot, b.address], [3, 'local hit', true, 0, 2]);
  assert.deepEqual(session.cache.slots[0].cells, [0, 0, 3, 0]);
  assert.equal(verdictFor('retained', session.probes).code, 'stale-rejected');
});

test('screen / Masked really reads A=5 and records B as covered pending', () => {
  const { a, b, ticket } = fullChain('masked');
  assert.equal(a.value, 5);
  assert.equal(b.source, 'covered');
  assert.equal(b.value, null);
  assert.equal(b.data, null);
  assert.equal(ticket.verdict.code, 'masked-pending');
  assert.equal(ticket.verdict.accepted, 'pending');
});

test('screen / A slips are separate reopenable documents and adoption binds the same seal', () => {
  const { slip } = fullChain('clear');
  const verified = verifyDocument(slip);
  assert.equal(verified.kind, 'tile-relay/probe-slip/1');
  assert.equal(verified.seal, pack(low()).checksum);
  assert.deepEqual(verified.probes.map(p => [p.tile, p.value]), [['A', 5]]);
  assert.equal(verified.verdict.code, 'waiting-B');
  const other = createSession('retained', low());
  assert.throws(() => adoptSlip(other, slip), /different display screen/);
});

test('screen / full tickets reopen with identical seal, cache positions and probe values', () => {
  const chain = {};
  const tickets = [];
  for(const spec of SCREENS){
    const made = fullChain(spec.id);
    chain[spec.id] = made;
    const verified = verifyDocument(made.ticket);
    assert.equal(verified.seal, pack(low()).checksum);
    assert.equal(verified.screen, spec.id);
    assert.equal(verified.probes.length, 2);
    tickets.push(made.ticket);
  }
  assert.deepEqual(tickets.map(t => t.verdict.code),
    ['accepted', 'stale-rejected', 'masked-pending']);
  const csv = screenCsv(tickets);
  const lines = csv.trim().split('\n');
  assert.equal(lines.length, 7); // header + 6 probes
  const seal = pack(low()).checksum;
  assert.ok(lines.slice(1).every(line => line.startsWith(seal + ',')));
  assert.ok(lines.some(line => line.includes('retained,2,B,2,0,hit,local hit,2,3,7')));
  assert.ok(lines.some(line => line.includes('masked,2,B,2,0,miss,covered,2,,7')));
});

test('screen / CSV from live sessions carries the same seal as the producer archive', () => {
  const sessions = SCREENS.map(spec => {
    const session = createSession(spec.id, low());
    probeTile(session, 'A');
    return session;
  });
  const csv = screenCsv(sessions);
  const lines = csv.trim().split('\n');
  assert.equal(lines.length, 4); // header + three A probes
  assert.ok(lines.slice(1).every(line => line.startsWith(pack(low()).checksum + ',')));
});

test('screen / tampered local probe value is rejected even with a recomputed ticket checksum', () => {
  const { ticket } = fullChain('clear');
  const { documentChecksum, ...payload } = ticket;
  payload.probes[1].value = 99;
  const forged = { ...payload, documentChecksum: checksum(payload) };
  assert.throws(() => verifyDocument(forged), /cannot be replayed|Probe B/);
});

test('screen / tampered local cache cell is rejected on cache replay', () => {
  const { ticket } = fullChain('retained');
  const { documentChecksum, ...payload } = ticket;
  payload.cache.slots[0].cells[2] = 5;
  const forged = { ...payload, documentChecksum: checksum(payload) };
  assert.throws(() => verifyDocument(forged), /Display-local cache/);
});

test('screen / tampered producer bus data fails physical replay even with a recalculated source seal', () => {
  const { ticket } = fullChain('clear');
  const { documentChecksum, ...payload } = ticket;
  const source = payload.source;
  const { checksum: sourceStamp, ...sourceData } = source;
  assert.equal(sourceStamp, checksum(sourceData));
  sourceData.log[2].traffic[0].value = 9; // cached-B eviction row really sent A=5
  payload.source = { ...sourceData, checksum: checksum(sourceData) };
  const forged = { ...payload, documentChecksum: checksum(payload) };
  assert.throws(() => verifyDocument(forged), /physical replay/);
});

test('screen / tampered verdict is rejected', () => {
  const { ticket } = fullChain('clear');
  const { documentChecksum, ...payload } = ticket;
  payload.verdict.code = 'stale-rejected';
  payload.verdict.label = 'forged';
  const forged = { ...payload, documentChecksum: checksum(payload) };
  assert.throws(() => verifyDocument(forged), /Recorded verdict/i);
});

test('screen / a ticket built from the fast direct route keeps the same public seal values', () => {
  const { ticket } = fullChain('clear', fast());
  const verified = verifyDocument(ticket);
  assert.equal(verified.verdict.code, 'accepted');
  assert.deepEqual(verified.probes.map(p => p.value), [5, 7]);
});
