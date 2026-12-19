/**
 * Görüşme sinyalleşmesi (src/board/rtc.ts) için tarayıcısız test.
 * Sahte RTCPeerConnection gerçek tarayıcının kurallarını taklit eder: uzak açıklama kurulmadan gelen ICE adayı
 * reddedilir, başka bağlantının adayı işe yaramaz, bağlantı iki tarafın da adayı ulaşınca ICE_MS sonra kurulur.
 */
import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import { RtcLink } from '../src/board/rtc.ts';

let ICE_MS = 500;
let nextId = 1;
const pcs = new Map<number, FakePc>();

class FakeStream { tracks: any[]; constructor(t: any[] = []) { this.tracks = [...t]; } getTracks() { return this.tracks; } getAudioTracks() { return this.tracks.filter(t => t.kind === 'audio'); } getVideoTracks() { return this.tracks.filter(t => t.kind === 'video'); } addTrack(t: any) { this.tracks.push(t); } removeTrack(t: any) { this.tracks = this.tracks.filter(x => x !== t); } }
class FakeDc { readyState = 'connecting'; onopen: any; onclose: any; onmessage: any; peer: FakeDc | null = null;
  constructor(public label: string) {}
  send(d: string) { if (this.readyState !== 'open') throw new Error('kapalı'); const p = this.peer; setTimeout(() => p?.onmessage?.({ data: d }), 5); }
  close() { if (this.readyState === 'closed') return; this.readyState = 'closed'; this.onclose?.(); const p = this.peer; if (p && p.readyState !== 'closed') { p.readyState = 'closed'; p.onclose?.(); } }
  open() { this.readyState = 'open'; this.onopen?.(); } }

class FakePc {
  id = nextId++;
  localDescription: any = null; remoteDescription: any = null;
  signalingState = 'stable'; connectionState = 'new';
  onicecandidate: any; ontrack: any; onconnectionstatechange: any; ondatachannel: any;
  kinds: { kind: string; dir: string; track?: any }[] = [];
  channels: FakeDc[] = [];
  recv: FakeDc[] = [];
  offerer = false;
  gotCandFrom = new Set<number>();
  constructor(public cfg: any) { pcs.set(this.id, this); }
  addTrack(t: any) {
    const free = this.kinds.find(k => k.kind === t.kind && !k.track && k.dir === 'recvonly-remote');
    if (free) { free.track = t; free.dir = 'sendrecv'; } else this.kinds.push({ kind: t.kind, dir: 'sendrecv', track: t });
    return { track: t, getParameters: () => ({ encodings: [{}] }), setParameters: async () => {} };
  }
  addTransceiver(kind: string, o: any) { this.kinds.push({ kind, dir: o.direction }); }
  getSenders() { return []; }
  getTransceivers() {
    return this.kinds.map(k => ({
      get currentDirection() { return k.dir; }, set direction(d: string) { k.dir = d; },
      receiver: { track: { kind: k.kind } },
      sender: { get track() { return k.track ?? null; }, replaceTrack: async (t: any) => { k.track = t; } },
    }));
  }
  createDataChannel(label: string) { const d = new FakeDc(label); this.channels.push(d); this.offerer = true; return d; }
  async createOffer() { return { type: 'offer', sdp: JSON.stringify({ id: this.id, m: this.kinds.map(k => ({ kind: k.kind, send: !!k.track })), dc: this.channels.map(c => c.label) }) }; }
  async createAnswer() { const r = JSON.parse(this.remoteDescription.sdp); return { type: 'answer', sdp: JSON.stringify({ id: this.id, m: r.m.map((m: any) => ({ kind: m.kind, send: !!this.kinds.find(k => k.kind === m.kind && k.track) })), dc: [] }) }; }
  async setLocalDescription(d: any) {
    this.localDescription = d; this.signalingState = d.type === 'offer' ? 'have-local-offer' : 'stable';
    for (let i = 0; i < 2; i++) setTimeout(() => this.connectionState !== 'closed' && this.onicecandidate?.({ candidate: { toJSON: () => ({ candidate: `cand:${this.id}:${i}` }) } }), 20 + i * 30);
    this.check();
  }
  async setRemoteDescription(d: any) {
    this.remoteDescription = d; this.signalingState = d.type === 'offer' ? 'have-remote-offer' : 'stable';
    if (d.type === 'offer') for (const m of JSON.parse(d.sdp).m) this.kinds.push({ kind: m.kind, dir: 'recvonly-remote' });
    this.check();
  }
  async addIceCandidate(c: any) {
    if (!this.remoteDescription) { const e = new Error('uzak açıklama yok'); e.name = 'InvalidStateError'; throw e; }
    const from = Number(c.candidate.split(':')[1]);
    if (from !== JSON.parse(this.remoteDescription.sdp).id) { const e = new Error('başka bağlantının adayı'); e.name = 'OperationError'; throw e; }
    this.gotCandFrom.add(from); this.check();
  }
  peer(): FakePc | undefined { return this.remoteDescription ? pcs.get(JSON.parse(this.remoteDescription.sdp).id) : undefined; }
  private check() {
    const p = this.peer();
    if (!p || p.connectionState === 'closed' || this.connectionState !== 'new') return;
    if (p.peer() !== this || !this.localDescription || !p.localDescription) return;
    if (!this.gotCandFrom.has(p.id) && !p.gotCandFrom.has(this.id)) return; // en az bir yönde aday gerekli
    this.setState('connecting'); p.setState('connecting');
    setTimeout(() => {
      if (this.connectionState !== 'connecting' || p.connectionState !== 'connecting') return;
      this.setState('connected'); p.setState('connected');
      const [off, ans] = this.channels.length ? [this, p] : [p, this];
      for (const c of off.channels) { const d = new FakeDc(c.label); d.peer = c; c.peer = d; ans.recv.push(d); ans.ondatachannel?.({ channel: d }); c.open(); d.open(); }
      // her iki tarafa gelen izler: karşı tarafın gönderdiği türler
      for (const [a, b] of [[this, p], [p, this]] as const) for (const m of JSON.parse(b.localDescription.sdp).m) if (m.send) a.ontrack?.({ track: { kind: m.kind, id: `${b.id}-${m.kind}` }, streams: [] });
    }, ICE_MS);
  }
  setState(s: string) { this.connectionState = s; this.onconnectionstatechange?.(); }
  close() { if (this.connectionState === 'closed') return; const p = this.peer(); this.connectionState = 'closed'; for (const c of [...this.channels, ...this.recv]) c.close(); if (p && p.peer() === this && p.connectionState === 'connected') setTimeout(() => p.connectionState !== 'closed' && p.setState('disconnected'), 200); }
  async getStats() { return new Map(); }
}
(globalThis as any).RTCPeerConnection = FakePc;
(globalThis as any).MediaStream = FakeStream;

/** Sinyal kanalı: iki uç, her yönde gecikme (ms); reorder=true ise ICE adayları cevaptan önce varabilir. */
function link(delay: number, opts: { reorderIce?: boolean } = {}) {
  const mk = () => ({ hs: new Map<string, ((p: any) => void)[]>(), other: null as any, sent: [] as any[] });
  const a = mk(), b = mk(); a.other = b; b.other = a;
  const ep = (me: any) => ({
    connect() {}, onStatus() {},
    on(ev: string, cb: any) { me.hs.set(ev, [...(me.hs.get(ev) ?? []), cb]); },
    send(ev: string, p: any) {
      me.sent.push(p);
      const d = opts.reorderIce && p?.k === 'ice' ? delay / 4 : delay;
      const copy = JSON.parse(JSON.stringify(p));
      setTimeout(() => { for (const h of me.other.hs.get(ev) ?? []) h(copy); }, d);
      return true;
    },
  });
  return { T: ep(a), S: ep(b), sentT: a.sent, sentS: b.sent, resetS: () => { b.hs = new Map(); } };
}

const media = (kinds: string[]) => new FakeStream(kinds.map(k => ({ kind: k, id: k, enabled: true }))) as any;

async function run(ms: number) { for (let t = 0; t < ms; t += 25) { mock.timers.tick(25); for (let i = 0; i < 5; i++) await new Promise(r => setImmediate(r)); } }
function mkLink(transport: any, role: 'T' | 'S', m: any, streams: any[]) {
  return new RtcLink(transport, { role, iceServers: [], media: m, onRemoteStream: s => streams.push(s), onState: () => {} }, () => Date.now());
}

function withTimers(fn: () => Promise<void>) {
  return async () => { mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'], now: 1_000_000 }); pcs.clear(); try { await fn(); } finally { mock.timers.reset(); } };
}

test('yavaş ağ: bağlantı 5 sn sürse de öğretmen her merhabada baştan kurmaz, görüşme kurulur', withTimers(async () => {
  ICE_MS = 5000;
  const n = link(1500);
  const rs: any[] = [], rt: any[] = [];
  const T = mkLink(n.T, 'T', media(['audio', 'video']), rt), S = mkLink(n.S, 'S', media(['audio', 'video']), rs);
  T.signalUp(); S.signalUp();
  await run(15000);
  assert.equal(T.open, true); assert.equal(S.open, true);
  assert.equal(T.offersMade, 1, 'tek teklif yeterli olmalı');
  assert.deepEqual(rs.at(-1).getTracks().map((t: any) => t.kind).sort(), ['audio', 'video']);
  assert.deepEqual(rt.at(-1).getTracks().map((t: any) => t.kind).sort(), ['audio', 'video'], 'öğretmen öğrencinin sesini almalı');
}));

test('ICE adayları cevaptan önce gelirse saklanır ve sonra eklenir', withTimers(async () => {
  ICE_MS = 300;
  const n = link(800, { reorderIce: true });
  const T = mkLink(n.T, 'T', media(['audio', 'video']), []), S = mkLink(n.S, 'S', media(['audio', 'video']), []);
  T.signalUp(); S.signalUp();
  await run(6000);
  assert.equal(T.open, true);
  const tpc = [...pcs.values()].find(p => p.offerer && p.connectionState === 'connected')!;
  const spc = tpc.peer()!;
  assert.ok(tpc.gotCandFrom.has(spc.id), 'öğretmen öğrencinin adaylarını kullanmalı');
  assert.ok(spc.gotCandFrom.has(tpc.id), 'öğrenci öğretmenin adaylarını kullanmalı');
}));

test('öğretmenin kamerası/mikrofonu yoksa da öğrencinin sesi ve görüntüsü gelir', withTimers(async () => {
  ICE_MS = 300;
  const n = link(100);
  const rt: any[] = [];
  const T = mkLink(n.T, 'T', null, rt), S = mkLink(n.S, 'S', media(['audio', 'video']), []);
  T.signalUp(); S.signalUp();
  await run(4000);
  assert.equal(T.open, true);
  assert.deepEqual(rt.at(-1).getTracks().map((t: any) => t.kind).sort(), ['audio', 'video']);
}));

test('öğrenci sayfayı yenileyince adayları öğretmenin nesliyle gider, yeniden bağlanır', withTimers(async () => {
  ICE_MS = 300;
  const n = link(100);
  const T = mkLink(n.T, 'T', media(['audio', 'video']), []);
  const S1 = mkLink(n.S, 'S', media(['audio']), []);
  T.signalUp(); S1.signalUp();
  await run(3000);
  assert.equal(T.open, true);
  // bağlantı iki kez kopsun: öğretmenin nesil sayacı ilerler
  for (let i = 0; i < 2; i++) {
    const spc = [...pcs.values()].find(p => !p.offerer && p.connectionState === 'connected')!;
    spc.close();
    await run(12000);
    assert.equal(T.open, true, 'kopmadan sonra yeniden bağlanmalı');
  }
  const genBefore = JSON.parse(JSON.stringify(n.sentT.filter((m: any) => m.k === 'offer').at(-1).gen));
  assert.ok(genBefore >= 3);
  // sayfa yenileme: eski öğrenci susar ve bağlantısı kapanır, yeni öğrenci sayacı sıfırdan başlar
  n.resetS();
  for (const p of pcs.values()) if (!p.offerer) p.close();
  const S2 = mkLink(n.S, 'S', media(['audio', 'video']), []);
  S2.signalUp();
  await run(20000);
  assert.equal(S2.open, true, 'yenilenen öğrenci bağlanmalı');
  assert.equal(T.open, true);
  const lastOffer = n.sentT.filter((m: any) => m.k === 'offer').at(-1).gen;
  const sIce = n.sentS.filter((m: any) => m.k === 'ice').at(-1);
  assert.equal(sIce.gen, lastOffer, 'öğrencinin adayları öğretmenin nesil numarasını taşımalı');
}));

test('öğretmen sayfası yeni açılınca öğrenci hemen yeniden merhaba der', withTimers(async () => {
  ICE_MS = 300;
  const n = link(100);
  const S = mkLink(n.S, 'S', media(['audio']), []);
  S.signalUp(); // öğretmen henüz yok: merhabalar boşa gider
  await run(20000);
  const T = mkLink(n.T, 'T', media(['audio']), []);
  T.signalUp();
  await run(3000);
  assert.equal(T.open, true); assert.equal(S.open, true);
}));

test('ekran paylaşımı kameranın yerine geçer, yeniden bağlanınca da sürer, bitince kameraya döner', withTimers(async () => {
  ICE_MS = 300;
  const n = link(100);
  const tm = media(['audio', 'video']);
  const T = mkLink(n.T, 'T', tm, []), S = mkLink(n.S, 'S', media(['audio']), []);
  T.signalUp(); S.signalUp();
  await run(3000);
  assert.equal(T.open, true);
  const screen = { kind: 'video', id: 'ekran', enabled: true };
  await T.setVideoTrack(screen as any, true);
  const vid = (pc: any) => pc.kinds.find((k: any) => k.kind === 'video')?.track;
  assert.equal(vid(T.pc), screen, 'gönderilen görüntü ekran olmalı');
  // bağlantı kopsun: yeni bağlantıda da ekran gitmeli
  const spc = [...pcs.values()].find(p => !p.offerer && p.connectionState === 'connected')!;
  spc.close();
  await run(12000);
  assert.equal(T.open, true);
  assert.equal(vid(T.pc), screen, 'yeniden bağlanınca da ekran gitmeli');
  await T.setVideoTrack(null, false);
  assert.equal(vid(T.pc)?.id, 'video', 'paylaşım bitince kamera');
}));

test('kamerası olmayan öğrencinin görüntü satırı da açık kalır (sonradan ekran paylaşabilsin)', withTimers(async () => {
  ICE_MS = 300;
  const n = link(100);
  const T = mkLink(n.T, 'T', media(['audio', 'video']), []), S = mkLink(n.S, 'S', media(['audio']), []);
  T.signalUp(); S.signalUp();
  await run(3000);
  assert.equal(S.open, true);
  const v = (S.pc as any).kinds.find((k: any) => k.kind === 'video');
  assert.equal(v.dir, 'sendrecv');
  const screen = { kind: 'video', id: 'ekran' };
  await S.setVideoTrack(screen as any, true);
  assert.equal(v.track, screen);
}));

test('karşı taraf cevap verdiği halde bağlantı kurulamazsa ağ engeli bildirilir (röle varsa ayrı uyarı)', withTimers(async () => {
  ICE_MS = 10_000_000; // ağ engeli: ICE hiç tamamlanmaz
  for (const [ice, want] of [[[], 'engel'], [[{ urls: 'turn:turn.example:3478', username: 'u', credential: 'p' }], 'engel-role']] as const) {
    pcs.clear();
    const n = link(200);
    const st: string[] = [];
    const T = new RtcLink(n.T, { role: 'T', iceServers: [...ice], media: media(['audio', 'video']), onRemoteStream: () => {}, onState: s => st.push(s) }, () => Date.now());
    const S = mkLink(n.S, 'S', media(['audio', 'video']), []);
    T.signalUp(); S.signalUp();
    await run(25000);
    assert.equal(T.open, false);
    assert.ok(st.includes(want), `${want} bekleniyordu: ${st.join(',')}`);
  }
}));

test('normal bağlantıda ağ engeli uyarısı çıkmaz', withTimers(async () => {
  ICE_MS = 500;
  const n = link(100);
  const st: string[] = [];
  const T = new RtcLink(n.T, { role: 'T', iceServers: [], media: media(['audio', 'video']), onRemoteStream: () => {}, onState: s => st.push(s) }, () => Date.now());
  const S = mkLink(n.S, 'S', media(['audio', 'video']), []);
  T.signalUp(); S.signalUp();
  await run(30000);
  assert.equal(T.open, true);
  assert.ok(!st.some(s => s.startsWith('engel')), st.join(','));
}));

test('kamera seçilmemişse Phone Link gibi sanal kamera yerine bilgisayarın kendi kamerası seçilir', async () => {
  const { bestCamera, cameraScore } = await import('../src/board/call-ui.ts');
  const devs = [
    { kind: 'videoinput', deviceId: 'tel', label: 'Windows Virtual Camera' },
    { kind: 'audioinput', deviceId: 'mic', label: 'Mikrofon' },
    { kind: 'videoinput', deviceId: 'dahili', label: 'Integrated Webcam (0c45:6a1b)' },
  ] as any;
  assert.equal(bestCamera(devs), 'dahili');
  assert.ok(cameraScore('Galaxy A54 Arka Kamera') < 0);
  assert.equal(bestCamera([{ kind: 'videoinput', deviceId: 'a', label: 'Kamera 1' }, { kind: 'videoinput', deviceId: 'b', label: 'Kamera 2' }] as any), 'a', 'eşitlikte sistem sırası');
});
