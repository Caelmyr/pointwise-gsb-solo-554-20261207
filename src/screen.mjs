// Independent display re-verification sessions and reopenable sealed tickets.
//
// A screen session owns the display end's REAL local direct-mapped cache
// (see receiver.mjs).  Probes are diagnostic and non-allocating.  Every
// document (A-only separate slip or full A+B ticket) embeds the whole
// producer archive and therefore carries the same physical replay seal.
// Tampering with the producer bus/layout/values or with local probe labels
// and values is rejected on reopen.
import { checksum, pack, reopen } from './archive.mjs';
import { probeCache, displayCache } from './receiver.mjs';
import { targets } from './stock.mjs';
import { VERDICT_TEXT } from './labels.mjs';

export const SCREENS = Object.freeze([
  { id: 'clear', code: 'accepted', expectB: 7, expectBSource: 'RAM read', title: 'Clear · 双端冷读' },
  { id: 'retained', code: 'stale-rejected', expectB: 3, expectBSource: 'local hit', title: 'Retained · 旧驻 B=3' },
  { id: 'masked', code: 'masked-pending', expectB: null, expectBSource: 'covered', title: 'Masked · B 遮挡' },
]);

export const DOC_KIND = Object.freeze({
  slip: 'tile-relay/probe-slip/1',
  ticket: 'tile-relay/screen-ticket/1',
});

export function screenSpec(screen){
  const spec = SCREENS.find(item => item.id === screen);
  if(!spec) throw new RangeError(`Unknown display screen: ${screen}`);
  return spec;
}

export function createSession(screen, state){
  const spec = screenSpec(screen);
  if(!state?.memory || !Array.isArray(state.log)) throw new Error('Open a real producer archive first.');
  return {
    screen: spec.id,
    spec,
    state,
    seal: pack(state).checksum,
    cache: displayCache(state.memory.layout, spec.id),
    probes: [],
    slip: null,
  };
}

export function probeTile(session, tile){
  if(!session) throw new Error('No display screen session.');
  if(session.probes.some(record => record.tile === tile)){
    throw new Error(`Tile ${tile} has already been really probed on this screen; reopen its ticket instead of replaying.`);
  }
  const record = probeCache(session.cache, session.state, tile);
  record.order = session.probes.length + 1;
  session.probes.push(record);
  return record;
}

export function adoptSlip(session, slip){
  const verified = verifyDocument(slip);
  if(verified.screen !== session.screen) throw new Error('A-slip belongs to a different display screen.');
  if(verified.seal !== session.seal) throw new Error('A-slip seal does not match the opened producer archive.');
  const a = verified.probes.find(record => record.tile === 'A');
  if(!a) throw new Error('The separate A-slip contains no real A probe.');
  session.probes = structuredClone(verified.probes);
  session.slip = structuredClone(slip);
  return a;
}

export function verdictFor(screen, probes){
  const spec = screenSpec(screen);
  const byTile = Object.fromEntries(probes.map(record => [record.tile, record]));
  const a = byTile.A;
  const b = byTile.B;
  if(!a) return { code: 'waiting-A', label: VERDICT_TEXT['waiting-A'], seen: { A: null, B: null }, accepted: null };
  if(a.value !== targets.A || a.source !== 'RAM read'){
    return { code: 'A-mismatch', label: VERDICT_TEXT['A-mismatch'], seen: { A: a.value, B: b?.value ?? null }, accepted: false };
  }
  if(!b) return { code: 'waiting-B', label: VERDICT_TEXT['waiting-B'], seen: { A: 5, B: null }, accepted: null };
  if(screen === 'masked'){
    if(b.source === 'covered' && b.value === null){
      return { code: 'masked-pending', label: VERDICT_TEXT['masked-pending'], seen: { A: 5, B: null }, accepted: 'pending' };
    }
    return { code: 'masked-unexpected', label: VERDICT_TEXT['masked-unexpected'], seen: { A: 5, B: b.value }, accepted: false };
  }
  if(screen === 'clear'){
    if(b.value === 7 && b.source === 'RAM read'){
      return { code: 'accepted', label: VERDICT_TEXT.accepted, seen: { A: 5, B: 7 }, accepted: true };
    }
    return { code: 'clear-mismatch', label: VERDICT_TEXT['clear-mismatch'], seen: { A: 5, B: b.value }, accepted: false };
  }
  if(screen === 'retained'){
    if(b.value === 3 && b.source === 'local hit' && b.hit === true){
      return { code: 'stale-rejected', label: VERDICT_TEXT['stale-rejected'], seen: { A: 5, B: 3 }, accepted: false };
    }
    return { code: 'retained-mismatch', label: VERDICT_TEXT['retained-mismatch'], seen: { A: 5, B: b.value }, accepted: false };
  }
  return { code: 'unknown', label: 'Unknown screen verdict.', seen: { A: a.value, B: b?.value ?? null }, accepted: null };
}

function cacheSnapshot(cache){
  return {
    screen: cache.screen,
    layout: cache.layout,
    slots: cache.slots.map(line => line ? { address: line.address, cells: [...line.cells] } : null),
  };
}

function buildPayload(kind, session, stage){
  return {
    kind,
    version: 'Tile Relay/1',
    stage,
    screen: session.screen,
    seal: session.seal,
    source: pack(session.state),
    cache: cacheSnapshot(session.cache),
    probes: structuredClone(session.probes),
    verdict: verdictFor(session.screen, session.probes),
  };
}

export function makeSlip(session){
  if(!session.probes.some(record => record.tile === 'A')) throw new Error('Really probe A before storing the separate A-slip.');
  const payload = buildPayload(DOC_KIND.slip, session, 'A-separate');
  return { ...payload, documentChecksum: checksum(payload) };
}

export function makeTicket(session){
  const tilesProbed = new Set(session.probes.map(record => record.tile));
  if(!tilesProbed.has('A') || !tilesProbed.has('B')){
    throw new Error('The independent ticket needs the real A then B probes.');
  }
  const payload = buildPayload(DOC_KIND.ticket, session, 'A+B');
  return { ...payload, documentChecksum: checksum(payload) };
}

function sameProbe(recomputed, stored){
  const keys = ['tile','display','screen','tag','address','slot','offset','hit','source','value'];
  return keys.every(key => recomputed[key] === stored[key]) &&
    JSON.stringify(recomputed.data) === JSON.stringify(stored.data ?? null);
}

function sameCache(actual, stored){
  if(actual.screen !== stored.screen || actual.layout !== stored.layout) return false;
  if(!Array.isArray(stored.slots) || actual.slots.length !== stored.slots.length) return false;
  return actual.slots.every((line,i) => {
    const saved = stored.slots[i];
    if(!line) return saved === null;
    return saved && saved.address === line.address && JSON.stringify(saved.cells) === JSON.stringify(line.cells);
  });
}

// Reopen and fully re-verify an A-slip or a full screen ticket.  Returns the
// reopened producer state plus the trusted records.  Throws on any tampering
// with the seal, producer bus replay, local cache snapshot or probe values.
export function verifyDocument(document){
  if(!document || typeof document !== 'object') throw new Error('Choose a valid Tile Relay screen document.');
  const { documentChecksum, ...payload } = document;
  if(document.version !== 'Tile Relay/1' ||
     (document.kind !== DOC_KIND.slip && document.kind !== DOC_KIND.ticket)){
    throw new Error('Not a Tile Relay A-slip or independent screen ticket.');
  }
  if(typeof documentChecksum !== 'string' || documentChecksum !== checksum(payload)){
    throw new Error('Screen document seal mismatch: local labels or values were altered.');
  }
  let state;
  try{
    state = reopen(payload.source);
  }catch(error){
    throw new Error(`Producer archive inside the screen document fails physical replay: ${error.message}`);
  }
  if(payload.seal !== payload.source?.checksum || payload.seal !== pack(state).checksum){
    throw new Error('Screen document seal is not the producer archive seal.');
  }
  const cache = displayCache(state.memory.layout, payload.screen);
  if(!sameCache(cache, payload.cache)){
    throw new Error('Display-local cache/probe positions do not match the real screen bench.');
  }
  if(!Array.isArray(payload.probes) || payload.probes.length === 0) throw new Error('Screen document has no real probes.');
  const rebuilt = [];
  for(const stored of payload.probes){
    const recomputed = probeCache(cache, state, stored.tile);
    if(!sameProbe(recomputed, stored)){
      throw new Error(`Probe ${stored.tile} cannot be replayed from the real local cache and public RAM.`);
    }
    rebuilt.push({ ...recomputed, order: rebuilt.length + 1 });
  }
  const verdict = verdictFor(payload.screen, payload.probes);
  if(JSON.stringify(verdict) !== JSON.stringify(payload.verdict)){
    throw new Error('Recorded verdict does not match the real A/B probes.');
  }
  return {
    kind: payload.kind,
    stage: payload.stage,
    screen: payload.screen,
    seal: payload.seal,
    state,
    cache: cacheSnapshot(cache),
    probes: rebuilt,
    verdict,
  };
}

// 接屏 CSV: every probe row carries the SAME producer seal so the screen
// connection can be joined back to the original real bus archive.
export function screenCsv(documentsOrSessions){
  const items = documentsOrSessions.map(item =>
    item && item.probes && item.seal && !item.kind ? { seal: item.seal, screen: item.screen, probes: item.probes } : item);
  const header = ['seal','screen','order','tile','address','slot','hit','source','offset','seen_value','public_target','verdict_code','verdict_label'];
  const rows = [header];
  for(const item of items){
    const seal = item.seal ?? item?.source?.checksum;
    const screen = item.screen;
    const verdict = item.verdict ?? verdictFor(screen, item.probes);
    for(const record of item.probes){
      rows.push([
        seal,
        screen,
        record.order ?? '',
        record.tile,
        record.address,
        record.slot,
        record.hit ? 'hit' : 'miss',
        record.source,
        record.offset,
        record.value === null ? '' : record.value,
        targets[record.tile],
        verdict.code,
        verdict.label,
      ]);
    }
  }
  return rows.map(row => row.map(value => {
    const text = String(value ?? '');
    return /[",\n]/.test(text) ? `"${text.replaceAll('"','""')}"` : text;
  }).join(',')).join('\n') + '\n';
}

export function downloadName(documentOrSession, suffix){
  const screen = documentOrSession.screen;
  return `tile-relay-${screen}-${suffix}.json`;
}
