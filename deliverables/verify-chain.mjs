// Re-verify the persisted real-button evidence chain in ./deliverables using
// the repository's own archive/screen modules.  Run:  node deliverables/verify-chain.mjs
//
// Every JSON/CSV/PNG here was produced by driving the actual served pages with
// Chromium (Playwright): real Mount / Execute / probe / Save / Open / ticket
// buttons at desktop and 390px widths.  This script does not trust the files;
// it replays their seals and physical histories.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { reopen, pack } from '../src/archive.mjs';
import { verifyDocument } from '../src/screen.mjs';

const root = path.dirname(fileURLToPath(import.meta.url));
const readJson = rel => JSON.parse(fs.readFileSync(path.join(root, rel), 'utf8'));
const readText = rel => fs.readFileSync(path.join(root, rel), 'utf8');
let failures = 0;
function check(name, cond, extra = '') {
  if (cond) console.log(`  PASS  ${name}`);
  else { failures++; console.log(`  FAIL  ${name} ${extra}`); }
}
function pngSize(buf) {
  if (buf.slice(0, 8).toString('hex') !== '89504e470d0a1a0a') return null;
  return { w: buf.readUInt32BE(16), h: buf.readUInt32BE(20) };
}

console.log('1) Baseline A2+B3 exports (both layouts)');
for (const [layout, ramPair] of [['conflict', '[2,0]'], ['parallel', '[0,0]']]) {
  const state = reopen(readJson(`baseline/${layout}/tile-bench.json`));
  const last = state.log.at(-1);
  check(`${layout}: two paint rows`, state.log.length === 2, `rows=${state.log.length}`);
  check(`${layout}: CPU dot pair [2,3]`, JSON.stringify(last.cpu) === '[2,3]', JSON.stringify(last.cpu));
  check(`${layout}: real RAM dot pair ${ramPair}`, JSON.stringify(last.ram) === ramPair, JSON.stringify(last.ram));
  for (const png of ['old-composition.png', 'public-frame.png']) {
    const size = pngSize(fs.readFileSync(path.join(root, `baseline/${layout}/${png}`)));
    check(`${layout}: ${png} is a real 320x179 PNG`, size?.w === 320 && size?.h === 179, JSON.stringify(size));
  }
}

console.log('2) Two production flows and their 390-page continuations');
const lowStep1 = reopen(readJson('flows/low/low-step1-after-main-cached-A.json'));
check('low step1 = test-A + cached-A (A5 merged, zero bus)',
  lowStep1.log.length === 2 && lowStep1.log[1].action === 'cached-A' &&
  lowStep1.memory.slots[0].cells[0] === 5 && lowStep1.log[1].traffic.length === 0);
const lowDone = reopen(readJson('flows/low/low-done-tile-bench.json'));
check('low done published RAM A=[5,0,0,0] B=[0,0,7,0]',
  JSON.stringify(lowDone.memory.ram.A) === '[5,0,0,0]' && JSON.stringify(lowDone.memory.ram.B) === '[0,0,7,0]');
check('low whole chain sent exactly 2 data cells',
  lowDone.log.reduce((s, r) => s + r.traffic.length, 0) === 2);
check('low key rows: eviction A=5 then fence B=7',
  lowDone.log[2].traffic[0].reason === 'eviction' && lowDone.log[2].traffic[0].value === 5 &&
  lowDone.log[3].traffic[0].reason === 'fence' && lowDone.log[3].traffic[0].tile === 'B' && lowDone.log[3].traffic[0].value === 7);
const fastStep1 = reopen(readJson('flows/fast/fast-step1-after-main-direct-A.json'));
check('fast step1 direct-A sent 4 cells and invalidated slot 0',
  fastStep1.log[1].traffic.length === 4 && fastStep1.memory.slots[0] === null &&
  JSON.stringify(fastStep1.memory.ram.A) === '[5,0,0,0]');
const fastDone = reopen(readJson('flows/fast/fast-done-tile-bench.json'));
check('fast done RAM equals low done RAM', JSON.stringify(fastDone.memory.ram) === JSON.stringify(lowDone.memory.ram));
check('fast whole chain sent exactly 8 data cells (two direct blocks x4)',
  fastDone.log.reduce((s, r) => s + r.traffic.length, 0) === 8);
const seal = readJson('flows/low/low-done-tile-bench.json').checksum;
check('low-done file seal matches a fresh pack of its physical replay', pack(lowDone).checksum === seal);
check('fast done reaches the same public RAM by the other route',
  JSON.stringify(fastDone.memory.ram) === JSON.stringify(lowDone.memory.ram));

console.log('3) Separate A slips and reopenable screen tickets');
const expectedVerdict = { clear: 'accepted', retained: 'stale-rejected', masked: 'masked-pending' };
for (const mode of ['clear', 'retained', 'masked']) {
  const slip = readJson(`display/slips/relay-A-${mode}-slip.json`);
  const slipVerified = verifyDocument(slip);
  check(`${mode} A-slip verifies, seal bound, A=5`,
    slipVerified.seal === seal && slipVerified.probes.length === 1 &&
    slipVerified.probes[0].tile === 'A' && slipVerified.probes[0].value === 5);
  const ticket = readJson(`display/tickets/tile-relay-${mode}-screen-ticket.json`);
  const verified = verifyDocument(ticket);
  check(`${mode} ticket verifies with A+B and verdict ${expectedVerdict[mode]}`,
    verified.seal === seal && verified.probes.length === 2 && verified.verdict.code === expectedVerdict[mode],
    verified.verdict.code);
  const b = verified.probes[1];
  if (mode === 'clear') check(`${mode} B=7 RAM read`, b.value === 7 && b.source === 'RAM read');
  if (mode === 'retained') check(`${mode} B=3 local hit on retained slot [0,0,3,0]`,
    b.value === 3 && b.source === 'local hit' &&
    JSON.stringify(verified.cache.slots[0].cells) === '[0,0,3,0]');
  if (mode === 'masked') check(`${mode} B covered pending`, b.source === 'covered' && b.value === null);
  const csv = readText(`display/csv/tile-relay-${mode}-connect.csv`).trim().split('\n');
  check(`${mode} CSV header + 2 rows all carrying seal`,
    csv.length === 3 && csv.slice(1).every(l => l.startsWith(seal + ',')));
  const tampered = readJson(`display/tampered/tampered-${mode}.json`);
  let rejected = false;
  try { verifyDocument(tampered); } catch { rejected = true; }
  check(`${mode} tampered ticket is refused`, rejected);
}
const allCsv = readText('display/csv/screen-connect-all-six-probes.csv').trim().split('\n');
check('merged hub CSV has header + 6 rows under one seal',
  allCsv.length === 7 && allCsv.slice(1).every(l => l.startsWith(seal + ',')));
const aCsv = readText('display/csv/screen-connect-A.csv').trim().split('\n');
check('A-only CSV has header + 3 A rows', aCsv.length === 4 && aCsv.slice(1).every(l => l.startsWith(seal + ',')));

console.log(`\n${failures === 0 ? 'DELIVERABLE CHAIN VERIFIED' : `${failures} CHECK(S) FAILED`}`);
process.exit(failures === 0 ? 0 : 1);
