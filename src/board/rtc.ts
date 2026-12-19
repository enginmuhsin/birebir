/**
 * Eşten eşe WebRTC bağlantısı: ses + görüntü + tahta veri kanalı.
 * Sinyalleşme yayın kanalından ('rtc' olayı) yapılır. Öğretmen her zaman teklif (offer) veren taraftır.
 * Kopma ya da başarısızlıkta öğrenci 'merhaba' gönderir, öğretmen bağlantıyı sıfırdan kurar.
 */
import type { Status, Transport } from './transport.js';

export interface RtcOptions {
  role: 'T' | 'S';
  iceServers: RTCIceServer[];
  media: MediaStream | null;
  /** Karşı tarafın ses ve görüntü izleri tek bir akışta toplanır; her yeni iz geldiğinde çağrılır. */
  onRemoteStream: (s: MediaStream) => void;
  onState: (s: string) => void;
  /** Bant genişliği düşünce görüntü kapatıldı/açıldı bildirimi. */
  onVideoSuspended?: (suspended: boolean) => void;
}

type Handler = (payload: any) => void;

/** Öğrencinin 'merhaba' tekrarı; teklif geldikten sonra bu süre boyunca yeniden merhaba demez. */
export const HELLO_EVERY_MS = 3000;
export const OFFER_PATIENCE_MS = 15000;
/** Öğretmen, son teklifinden bu süre geçmeden gelen merhabaları yok sayar (bağlantı başarısız değilse). */
export const REOFFER_GUARD_MS = 10000;

/** Karşı taraf cevap verdiği halde bu sürede bağlanılamazsa ağ engeli uyarısı gösterilir. */
export const BLOCKED_HINT_MS = 20000;

export class RtcLink {
  pc: RTCPeerConnection | null = null;
  board: RTCDataChannel | null = null;
  laser: RTCDataChannel | null = null;
  private handlers = new Map<string, Handler[]>();
  private helloTimer: ReturnType<typeof setInterval> | null = null;
  private generation = 0;
  private remoteGen = 0;
  private videoSuspended = false;
  /** Öğrenci: son teklifin geldiği an. Öğretmen: son teklifin gönderildiği an. */
  private lastOfferAt = 0;
  /** Uzak açıklama kurulmadan gelen ICE adayları (nesil numarasıyla). */
  private pendingIce: { gen: number; c: RTCIceCandidateInit }[] = [];
  /** Sinyaller sırayla işlenir: bir teklif bitmeden gelen aday ya da yanıt beklemede kalır. */
  private chain: Promise<void> = Promise.resolve();
  private remoteStream: MediaStream | null = null;
  /** Ekran paylaşımı sürerken kameranın yerine gönderilen iz (yeniden bağlanınca da kullanılır). */
  private videoOverride: MediaStreamTrack | null = null;
  private screen = false;
  reconnects = 0;
  offersMade = 0;
  /** Üst üste kaç kez bağlantı kurulamadı (ağ engeli tanısı için). */
  failStreak = 0;
  /** Röle (TURN) sunucusu verildi mi? */
  get hasRelay() { return this.o.iceServers.some(s => [s.urls].flat().some(u => /^turns?:/.test(String(u)))); }
  /** Bağlantı kurulamıyorsa arayüze tanı bildirir: 'engel' (röle yok) ya da 'engel-role' (röleyle de olmadı). */
  private reportBlocked() { this.o.onState(this.hasRelay ? 'engel-role' : 'engel'); }
  private blockedTimer: ReturnType<typeof setTimeout> | null = null;
  /**
   * Bağlanma denemeleri (yeniden teklifler dahil) 20 sn boyunca sonuç vermezse ve karşı taraf cevap verdiyse
   * büyük olasılıkla ağ engeli vardır (mobil veri / okul ağı). Nesilden bağımsız tek bir sayaç tutulur.
   */
  private armBlockedHint(ms: number) {
    if (this.blockedTimer) return;
    this.blockedTimer = setTimeout(() => {
      this.blockedTimer = null;
      const p = this.pc;
      if (!p || p.connectionState === 'connected') return;
      if (p.remoteDescription && p.connectionState !== 'closed') this.reportBlocked();
      else this.armBlockedHint(5000); // karşı taraf henüz yok: beklemeye devam
    }, ms);
  }

  constructor(private signal: Transport, private o: RtcOptions, private now: () => number = () => Date.now()) {
    signal.on('rtc', m => { this.chain = this.chain.then(() => this.onSignal(m)); });
    setInterval(() => this.watchBandwidth(), 2000);
  }

  get open() { return this.board?.readyState === 'open'; }

  on(event: string, cb: Handler) { this.handlers.set(event, [...(this.handlers.get(event) ?? []), cb]); }
  private emit(event: string, payload: any) { for (const h of this.handlers.get(event) ?? []) h(payload); }

  /** Sinyal kanalı bağlanınca çağrılır. */
  signalUp() {
    if (this.o.role === 'S') this.sayHello();
    // Öğretmen sayfası yeni açıldıysa öğrenci eski bağlantıyı beklemeden yeniden merhaba desin
    else if (!this.open) this.signal.send('rtc', { k: 'restart' });
  }

  /** Test ve tanı: sıradaki sinyallerin işlenmesini bekle. */
  settled() { return this.chain; }

  private sayHello() {
    if (this.helloTimer) return;
    const hello = () => {
      if (this.open) { clearInterval(this.helloTimer!); this.helloTimer = null; return; }
      // Teklif yeni geldiyse kurulmasına fırsat ver; her merhaba öğretmene bağlantıyı baştan kurdurur.
      if (this.now() - this.lastOfferAt < OFFER_PATIENCE_MS) return;
      this.signal.send('rtc', { k: 'hello' });
    };
    hello();
    this.helloTimer = setInterval(hello, HELLO_EVERY_MS);
  }

  private newPc(): RTCPeerConnection {
    this.pc?.close();
    const gen = ++this.generation;
    this.pendingIce = [];
    const pc = new RTCPeerConnection({ iceServers: this.o.iceServers });
    this.pc = pc;
    const remote = this.remoteStream = new MediaStream();
    // Adaylar her zaman öğretmenin nesil numarasıyla gider (öğrenci sayfayı yenileyince kendi sayacı sıfırlanır).
    const sigGen = this.o.role === 'T' ? gen : this.remoteGen;
    pc.onicecandidate = e => { if (e.candidate && gen === this.generation) this.signal.send('rtc', { k: 'ice', gen: sigGen, c: e.candidate.toJSON() }); };
    pc.ontrack = e => {
      if (gen !== this.generation) return;
      // Ses ve görüntü her zaman aynı akışta toplansın (msid'siz izler de dahil)
      for (const t of remote.getTracks()) if (t.kind === e.track.kind && t !== e.track) remote.removeTrack(t);
      if (!remote.getTracks().includes(e.track)) remote.addTrack(e.track);
      this.o.onRemoteStream(remote);
    };
    pc.onconnectionstatechange = () => {
      if (gen !== this.generation) return;
      this.o.onState(pc.connectionState);
      if (pc.connectionState === 'connected') {
        this.failStreak = 0;
        if (this.blockedTimer) { clearTimeout(this.blockedTimer); this.blockedTimer = null; }
        void this.tuneSenders(pc);
      }
      if (pc.connectionState === 'failed') { this.failStreak++; if (this.failStreak >= 2) this.reportBlocked(); }
      if (pc.connectionState === 'failed' || pc.connectionState === 'disconnected') {
        // kendiliğinden düzelmezse sıfırdan kur (failed hemen, disconnected 3 sn sonra)
        const wait = pc.connectionState === 'failed' ? 0 : 3000;
        setTimeout(() => {
          if (gen === this.generation && pc.connectionState !== 'connected') {
            this.reconnects++;
            this.lastOfferAt = 0;
            if (this.o.role === 'S') this.sayHello(); else this.signal.send('rtc', { k: 'restart' });
          }
        }, wait);
      }
    };
    pc.ondatachannel = e => this.attach(e.channel);
    this.armBlockedHint(BLOCKED_HINT_MS);
    return pc;
  }

  /**
   * Yerel izleri ekler. Öğretmen (teklif veren) yerel izi olmasa bile ses ve görüntü için birer alıcı açar;
   * yoksa teklifte o tür için satır olmaz ve öğrencinin sesi hiç gönderilemez.
   */
  private addLocalMedia(pc: RTCPeerConnection) {
    const m = this.o.media;
    for (const kind of ['audio', 'video'] as const) {
      const track = kind === 'video' && this.videoOverride ? this.videoOverride : m?.getTracks().find(t => t.kind === kind);
      if (track) pc.addTrack(track, ...(m ? [m] : []));
      else if (this.o.role === 'T') pc.addTransceiver(kind, { direction: kind === 'video' ? 'sendrecv' : 'recvonly' });
      else if (kind === 'video') {
        // Kamerası olmayan öğrenci de sonradan ekran paylaşabilsin: görüntü satırı gönder-al olarak açık kalır
        const tr = this.transceiver(pc, 'video'); if (tr) tr.direction = 'sendrecv';
      }
    }
  }

  private transceiver(pc: RTCPeerConnection, kind: 'audio' | 'video'): RTCRtpTransceiver | undefined {
    return pc.getTransceivers?.().find(t => t.currentDirection !== 'stopped' && t.receiver.track?.kind === kind);
  }

  /** Ekran paylaşımını başlatır (iz verilirse) ya da kameraya döner (null). Bağlantıyı yeniden kurmaz. */
  async setVideoTrack(track: MediaStreamTrack | null, screen: boolean) {
    this.videoOverride = track; this.screen = screen;
    const pc = this.pc; if (!pc) return;
    const tr = this.transceiver(pc, 'video'); if (!tr) return;
    await tr.sender.replaceTrack(track ?? this.o.media?.getVideoTracks()[0] ?? null).catch(e => console.warn('rtc paylaşım', e));
    await this.tuneSenders(pc);
  }

  /** Ders sırasında kamera/mikrofon değişti: izler yeniden bağlanmadan değiştirilir. */
  async setLocalMedia(m: MediaStream | null) {
    this.o.media = m;
    const pc = this.pc; if (!pc) return;
    let renegotiate = false;
    for (const kind of ['audio', 'video'] as const) {
      if (kind === 'video' && this.videoOverride) continue;
      const tr = this.transceiver(pc, kind), t = m?.getTracks().find(x => x.kind === kind) ?? null;
      if (!tr) { if (t) renegotiate = true; continue; }
      if (t && (tr.currentDirection === 'recvonly' || tr.currentDirection === 'inactive')) renegotiate = true;
      await tr.sender.replaceTrack(t).catch(e => console.warn('rtc cihaz', e));
    }
    if (renegotiate) { // önceden hiç olmayan bir aygıt eklendi: bağlantıyı bu izlerle yeniden kur
      this.lastOfferAt = 0;
      if (this.o.role === 'T') await this.offer(); else this.signal.send('rtc', { k: 'hello' });
    }
  }

  /** Ses öncelikli; görüntü 360p / 500 kbps sınırında. Bağlantıdan önce bazı tarayıcılar reddettiği için bağlanınca da uygulanır. */
  private async tuneSenders(pc: RTCPeerConnection) {
    for (const sender of pc.getSenders()) {
      const t = sender.track; if (!t) continue;
      try {
        const p = sender.getParameters();
        if (!p.encodings?.length) continue;
        if (t.kind === 'audio') { p.encodings[0].priority = 'high'; p.encodings[0].networkPriority = 'high'; }
        else if (this.screen) { p.encodings[0].maxBitrate = 1_200_000; p.encodings[0].priority = 'low'; (p as any).degradationPreference = 'maintain-resolution'; }
        else { p.encodings[0].maxBitrate = 500_000; p.encodings[0].priority = 'low'; (p as any).degradationPreference = 'maintain-framerate'; }
        await sender.setParameters(p);
      } catch { /* desteklemeyen tarayıcı: varsayılanla devam */ }
    }
  }

  private attach(ch: RTCDataChannel) {
    if (ch.label === 'board') this.board = ch; else this.laser = ch;
    ch.onopen = () => { if (ch.label === 'board' && ch === this.board) { this.emit('__open', null); this.o.onState('veri kanalı açık'); } };
    ch.onclose = () => { if (ch.label === 'board' && ch === this.board) { this.emit('__close', null); if (this.o.role === 'S') { this.lastOfferAt = 0; this.sayHello(); } } };
    ch.onmessage = ev => { const m = JSON.parse(ev.data); this.emit(m.e, m.p); };
  }

  private async offer() {
    const pc = this.newPc();
    this.offersMade++;
    this.lastOfferAt = this.now();
    this.addLocalMedia(pc);
    this.attach(pc.createDataChannel('board', { ordered: true }));
    this.attach(pc.createDataChannel('laser', { ordered: false, maxRetransmits: 0 }));
    await pc.setLocalDescription(await pc.createOffer());
    this.signal.send('rtc', { k: 'offer', gen: this.generation, sdp: pc.localDescription });
  }

  /** Öğretmen: gelen merhabaya yeni teklifle mi cevap verilmeli? */
  private shouldOffer(): boolean {
    const pc = this.pc;
    if (!pc) return true;
    const st = pc.connectionState;
    if (st === 'failed' || st === 'closed' || st === 'disconnected') return true;
    // Öğrenci merhaba diyorsa veri kanalı onda açık değildir: sayfayı yenilemiş ya da bağlantı kopmuştur.
    // Ama az önce teklif yaptıysak (kurulum sürüyor) her merhabada baştan başlamayalım.
    return this.now() - this.lastOfferAt >= REOFFER_GUARD_MS;
  }

  private async flushIce(gen: number) {
    const pc = this.pc; if (!pc?.remoteDescription) return;
    const ready = this.pendingIce.filter(x => x.gen === gen);
    this.pendingIce = this.pendingIce.filter(x => x.gen > gen);
    for (const x of ready) await pc.addIceCandidate(x.c).catch(e => console.warn('rtc ice', e));
  }

  private async onSignal(m: any) {
    try {
      if (m.k === 'hello' && this.o.role === 'T') { if (this.shouldOffer()) await this.offer(); }
      else if (m.k === 'restart' && this.o.role === 'S') { if (!this.open) { this.lastOfferAt = 0; this.sayHello(); } }
      else if (m.k === 'offer' && this.o.role === 'S') {
        if (m.gen === this.remoteGen && this.pc && this.pc.connectionState !== 'failed') return; // aynı teklif ikinci kez
        this.lastOfferAt = this.now();
        this.remoteGen = m.gen;
        const keep = this.pendingIce.filter(x => x.gen === m.gen);
        const pc = this.newPc();
        this.pendingIce = keep;
        await pc.setRemoteDescription(m.sdp);
        this.addLocalMedia(pc); // teklifin satırlarını yeniden kullanır (sendrecv olur)
        await pc.setLocalDescription(await pc.createAnswer());
        this.signal.send('rtc', { k: 'answer', gen: m.gen, sdp: pc.localDescription });
        await this.flushIce(m.gen);
      } else if (m.k === 'answer' && this.o.role === 'T' && m.gen === this.generation && this.pc?.signalingState === 'have-local-offer') {
        await this.pc.setRemoteDescription(m.sdp);
        await this.flushIce(m.gen);
      } else if (m.k === 'ice') {
        const mine = this.o.role === 'T' ? this.generation : this.remoteGen;
        if (m.gen < mine) return; // eski bağlantının adayı
        if (m.gen === mine && this.pc?.remoteDescription) await this.pc.addIceCandidate(m.c);
        else this.pendingIce.push({ gen: m.gen, c: m.c }); // teklif/yanıt henüz işlenmedi: sakla
      }
    } catch (e) { console.warn('rtc', e); }
  }

  send(event: string, payload: unknown, lossy = false): boolean {
    const ch = lossy ? this.laser : this.board;
    if (!ch || ch.readyState !== 'open') return false;
    ch.send(JSON.stringify({ e: event, p: payload }));
    return true;
  }

  /** Test kancası: veri kanalını kapat (yedeğe düşme testi). */
  breakChannel() { this.board?.close(); this.laser?.close(); }

  private async watchBandwidth() {
    const pc = this.pc;
    if (!pc || pc.connectionState !== 'connected') return;
    const stats = await pc.getStats();
    let avail: number | undefined;
    stats.forEach(r => { if (r.type === 'candidate-pair' && r.nominated && r.availableOutgoingBitrate) avail = r.availableOutgoingBitrate; });
    if (avail === undefined) return;
    const suspend = avail < 150_000, resume = avail > 400_000;
    if ((suspend && !this.videoSuspended) || (resume && this.videoSuspended)) {
      this.videoSuspended = suspend;
      for (const s of pc.getSenders()) if (s.track?.kind === 'video') {
        const p = s.getParameters(); if (p.encodings?.[0]) { p.encodings[0].active = !suspend; await s.setParameters(p).catch(() => {}); }
      }
      this.o.onVideoSuspended?.(suspend);
    }
  }

  async stats() {
    const out = { audioIn: 0, audioLevel: 0, videoIn: 0, framesDecoded: 0, audioOut: 0, rtt: 0, relay: false };
    if (!this.pc) return out;
    const st = await this.pc.getStats();
    let pairLocal = '';
    st.forEach(r => {
      if (r.type === 'inbound-rtp' && r.kind === 'audio') { out.audioIn = r.bytesReceived; out.audioLevel = r.audioLevel ?? 0; }
      if (r.type === 'inbound-rtp' && r.kind === 'video') { out.videoIn = r.bytesReceived; out.framesDecoded = r.framesDecoded ?? 0; }
      if (r.type === 'outbound-rtp' && r.kind === 'audio') out.audioOut = r.bytesSent;
      if (r.type === 'candidate-pair' && r.nominated && r.state === 'succeeded') { out.rtt = r.currentRoundTripTime ?? 0; pairLocal = r.localCandidateId; }
    });
    st.forEach(r => { if (r.id === pairLocal && r.candidateType === 'relay') out.relay = true; });
    return out;
  }
}

/**
 * Tahta taşıyıcısı: veri kanalı açıksa oradan, değilse yayın kanalından gönderir; ikisinden de dinler.
 * Aynı olay iki yoldan gelirse tahta durumu seq ile tekrarı ayıklar.
 */
export class HybridTransport implements Transport {
  viaDc = 0; viaBc = 0;
  constructor(private bc: Transport, private rtc: RtcLink | null, public force: 'auto' | 'bc' = 'auto') {}
  connect() { this.bc.connect(); }
  send(event: string, payload: unknown, lossy = false): boolean {
    if (this.force === 'auto' && this.rtc?.send(event, payload, lossy)) { this.viaDc++; return true; }
    this.viaBc++;
    return this.bc.send(event, payload);
  }
  on(event: string, cb: (p: any) => void) { this.bc.on(event, cb); this.rtc?.on(event, cb); }
  onStatus(cb: (s: Status) => void) { this.bc.onStatus(cb); }
  drop(ms: number) { this.bc.drop?.(ms); }
}
