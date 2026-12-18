/**
 * Görüşme arayüzü: büyütülebilir/sürüklenebilir/tam ekran kamera paneli ve derse girmeden cihaz kontrolü.
 * Tahta kodundan (board.ts) ayrı tutulur; DOM öğeleri markup.ts'te.
 */

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

// ---------- kamera paneli ----------
export interface VideoPanel {
  /** Karşı taraf ekran paylaşıyorsa panel büyür ve görüntü kırpılmadan gösterilir. */
  setRemoteScreen(on: boolean): void;
  setLive(on: boolean): void;
  toggleFull(): void;
  size(): { w: number; full: boolean };
}

export function setupVideoPanel(): VideoPanel {
  const panel = $('videos'), bigBtn = $<HTMLButtonElement>('vbig'), fullBtn = $<HTMLButtonElement>('vfull'), grip = $('vresize');
  const KEY = 'birebir.videoPanel';
  const small = () => (innerWidth < 500 ? 168 : 240);
  const large = () => Math.min(innerWidth - 16, 960, (innerHeight - 24) * 16 / 9);
  let st: { w: number; x: number | null; y: number | null } = { w: small(), x: null, y: null };
  try { const s = JSON.parse(localStorage.getItem(KEY) ?? 'null'); if (s && typeof s.w === 'number') st = s; } catch { /* yok */ }
  let full = false, sizeBeforeScreen: number | null = null;

  function apply() {
    if (full) { panel.style.left = panel.style.top = panel.style.width = ''; return; }
    const w = clamp(st.w, 120, innerWidth - 16), h = w * 9 / 16;
    const x = clamp(st.x ?? innerWidth - w - 12, 8, innerWidth - w - 8);
    const y = clamp(st.y ?? innerHeight - h - 12, 8, innerHeight - h - 8);
    panel.style.width = w + 'px'; panel.style.left = x + 'px'; panel.style.top = y + 'px';
    const isBig = w >= large() * 0.8;
    panel.dataset.size = isBig ? 'buyuk' : 'kucuk';
    bigBtn.textContent = isBig ? '⤡' : '⤢';
    bigBtn.title = bigBtn.ariaLabel = isBig ? 'Görüntüyü küçült' : 'Görüntüyü büyüt';
  }
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(st)); } catch { /* özel mod */ } };
  /** Boyut değişirken panelin sağ alt köşesi yerinde kalsın (köşeye yaslı panel köşede kalır). */
  function resizeKeepingCorner(w: number) {
    const r = panel.getBoundingClientRect();
    st.x = st.x === null ? null : r.right - w; st.y = st.y === null ? null : r.bottom - w * 9 / 16;
    st.w = w; apply(); save();
  }

  bigBtn.addEventListener('click', ev => { ev.stopPropagation(); resizeKeepingCorner(panel.dataset.size === 'buyuk' ? small() : large()); });
  fullBtn.addEventListener('click', ev => { ev.stopPropagation(); toggleFull(); });

  function toggleFull() {
    full = !full;
    panel.classList.toggle('tam', full);
    fullBtn.textContent = full ? '✕' : '⛶';
    fullBtn.title = fullBtn.ariaLabel = full ? 'Tam ekrandan çık' : 'Tam ekran';
    // Tarayıcının gerçek tam ekranı (iPhone'da yok: orada pencereyi kaplayan görünüm yeterli)
    if (full && panel.requestFullscreen && !document.fullscreenElement) panel.requestFullscreen().catch(() => {});
    if (!full && document.fullscreenElement) document.exitFullscreen().catch(() => {});
    apply();
  }
  document.addEventListener('fullscreenchange', () => { if (!document.fullscreenElement && full) toggleFull(); });
  window.addEventListener('keydown', ev => { if (ev.key === 'Escape' && full) toggleFull(); });

  // sürükleme, çift dokunuşla tam ekran
  let drag: { dx: number; dy: number; sx: number; sy: number; moved: boolean } | null = null, lastTap = 0;
  panel.addEventListener('pointerdown', ev => {
    if ((ev.target as HTMLElement).closest('button') || ev.target === grip) return;
    const r = panel.getBoundingClientRect();
    drag = { dx: ev.clientX - r.left, dy: ev.clientY - r.top, sx: ev.clientX, sy: ev.clientY, moved: false };
    panel.setPointerCapture(ev.pointerId);
  });
  panel.addEventListener('pointermove', ev => {
    if (!drag) return;
    if (Math.hypot(ev.clientX - drag.sx, ev.clientY - drag.sy) > 6) drag.moved = true;
    if (!drag.moved || full) return;
    st.x = ev.clientX - drag.dx; st.y = ev.clientY - drag.dy; apply();
  });
  const end = () => {
    if (!drag) return;
    if (drag.moved) save();
    else { const now = Date.now(); if (now - lastTap < 350) { toggleFull(); lastTap = 0; } else lastTap = now; }
    drag = null;
  };
  panel.addEventListener('pointerup', end); panel.addEventListener('pointercancel', end);

  // köşe tutamacı: genişlik (yükseklik 16:9 izler)
  let rs: { sx: number; w: number } | null = null;
  grip.addEventListener('pointerdown', ev => { ev.stopPropagation(); rs = { sx: ev.clientX, w: panel.getBoundingClientRect().width }; grip.setPointerCapture(ev.pointerId); });
  grip.addEventListener('pointermove', ev => {
    if (!rs || full) return;
    const r = panel.getBoundingClientRect();
    st.x = r.left; st.y = r.top; st.w = rs.w + (ev.clientX - rs.sx); apply();
  });
  const rsEnd = () => { if (rs) { rs = null; save(); } };
  grip.addEventListener('pointerup', rsEnd); grip.addEventListener('pointercancel', rsEnd);

  window.addEventListener('resize', apply);
  apply();

  return {
    setRemoteScreen(on) {
      panel.dataset.screen = String(on);
      if (on && panel.dataset.size !== 'buyuk' && !full) { sizeBeforeScreen = st.w; resizeKeepingCorner(large()); }
      else if (!on && sizeBeforeScreen !== null) { resizeKeepingCorner(sizeBeforeScreen); sizeBeforeScreen = null; }
    },
    setLive(on) { panel.dataset.live = String(on); },
    toggleFull,
    size: () => ({ w: panel.getBoundingClientRect().width, full }),
  };
}

// ---------- cihazlar ----------
/**
 * Kamera adına bakarak puan verir. Windows'un "bağlı kamera" (Phone Link) özelliği telefonu sanal kamera olarak
 * ekler ve sistem bazen onu varsayılan yapar; ilk açılışta bilgisayarın kendi kamerası tercih edilir.
 */
export function cameraScore(label: string): number {
  const l = label.toLowerCase();
  if (/virtual|sanal|phone|telefon|link|mobil|galaxy|iphone|pixel|redmi|xiaomi|huawei|oppo|android|droidcam|iriun|epoccam|camo\b|obs|manycam|xsplit|snap camera|broadcast/.test(l)) return -10;
  if (/integrated|built-?in|dahili|tümleşik|tumlesik|webcam|facetime|usb|lifecam|logitech|hd camera|hd kamera/.test(l)) return 5;
  return 0;
}
/** Seçim yapılmamışken kullanılacak kamera: puanı en yüksek olan (eşitlikte sistemdeki sıra korunur). */
export function bestCamera(devs: Pick<MediaDeviceInfo, 'kind' | 'deviceId' | 'label'>[]): string | undefined {
  let best: { id: string; score: number } | undefined;
  for (const d of devs) {
    if (d.kind !== 'videoinput' || !d.deviceId) continue;
    const score = cameraScore(d.label);
    if (!best || score > best.score) best = { id: d.deviceId, score };
  }
  return best?.id;
}

export interface DeviceChoice { mic?: string; cam?: string; speaker?: string }
const DEV_KEY = 'birebir.cihazlar';
export function savedDevices(): DeviceChoice {
  try { return JSON.parse(localStorage.getItem(DEV_KEY) ?? '{}') ?? {}; } catch { return {}; }
}
function saveDevices(d: DeviceChoice) { try { localStorage.setItem(DEV_KEY, JSON.stringify(d)); } catch { /* özel mod */ } }
export const canPickSpeaker = () => typeof HTMLMediaElement !== 'undefined' && 'setSinkId' in HTMLMediaElement.prototype;

/** Kısa bir "bip" (WAV) üretir: hoparlör denemesi için, seçilen çıkış aygıtından çalınabilsin diye <audio> ile. */
function beepUrl(): string {
  const rate = 8000, n = Math.round(rate * 0.7), buf = new Uint8Array(44 + n), v = new DataView(buf.buffer);
  const w = (o: number, s: string) => { for (let i = 0; i < s.length; i++) buf[o + i] = s.charCodeAt(i); };
  w(0, 'RIFF'); v.setUint32(4, 36 + n, true); w(8, 'WAVEfmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, rate, true); v.setUint32(28, rate, true); v.setUint16(32, 1, true); v.setUint16(34, 8, true); w(36, 'data'); v.setUint32(40, n, true);
  for (let i = 0; i < n; i++) { const env = Math.min(1, i / 400, (n - i) / 400); buf[44 + i] = 128 + Math.round(60 * env * Math.sin(2 * Math.PI * (i < n / 2 ? 660 : 880) * i / rate)); }
  let s = ''; for (const b of buf) s += String.fromCharCode(b);
  return 'data:audio/wav;base64,' + btoa(s);
}

export interface LobbyOptions {
  /** Seçilen aygıtlarla kamera/mikrofonu açar; uyarıyı (varsa) döndürür. */
  getMedia: (d: DeviceChoice) => Promise<{ media: MediaStream | null; note: string }>;
  /** Düğmeye basıldığı anda (kullanıcı dokunuşu sürerken) çağrılır: sesi açmak için. */
  onGesture: () => void;
  /** Ders sırasında "Cihazlar" ile açıldıysa şu anki akış (yeniden açılmaz, değiştirilmedikçe). */
  current?: MediaStream | null;
  applySpeaker: (id: string) => void;
}

/** Ders öncesi (ya da ders sırasında ayar olarak) cihaz kontrolü. Seçilen akışı döndürür. */
export function runLobby(o: LobbyOptions): Promise<MediaStream | null> {
  const box = $('lobby'), video = $<HTMLVideoElement>('lbvideo'), note = $('lbnote'), meter = $('lbmeter');
  const camSel = $<HTMLSelectElement>('lbcam'), micSel = $<HTMLSelectElement>('lbmic'), spkSel = $<HTMLSelectElement>('lbspk');
  const join = $<HTMLButtonElement>('lbjoin'), cancel = $<HTMLButtonElement>('lbcancel'), test = $<HTMLButtonElement>('lbtest');
  const settings = o.current !== undefined;
  const choice = savedDevices();
  let media: MediaStream | null = settings ? o.current ?? null : null;
  let actx: AudioContext | null = null, meterTimer: ReturnType<typeof setInterval> | null = null;

  $('lbtitle').textContent = settings ? 'Kamera, mikrofon ve hoparlör' : 'Derse girmeden önce';
  join.textContent = settings ? 'Uygula' : 'Derse katıl';
  cancel.hidden = !settings;
  $('lbspkrow').hidden = !canPickSpeaker();
  box.hidden = false;

  function meterOn(m: MediaStream | null) {
    if (meterTimer) clearInterval(meterTimer); meterTimer = null;
    void actx?.close().catch(() => {}); actx = null; meter.style.width = '0';
    const AC = (window as any).AudioContext ?? (window as any).webkitAudioContext;
    if (!AC || !m?.getAudioTracks().length) return;
    try {
      actx = new AC() as AudioContext;
      const an = actx.createAnalyser(); an.fftSize = 512;
      actx.createMediaStreamSource(m).connect(an);
      const b = new Uint8Array(an.fftSize);
      meterTimer = setInterval(() => {
        an.getByteTimeDomainData(b);
        let peak = 0; for (const v of b) peak = Math.max(peak, Math.abs(v - 128));
        meter.style.width = Math.min(100, peak * 1.6) + '%';
      }, 100);
    } catch { /* gösterge yok */ }
  }
  async function fill() {
    if (!navigator.mediaDevices?.enumerateDevices) return;
    const devs = await navigator.mediaDevices.enumerateDevices().catch(() => [] as MediaDeviceInfo[]);
    const cur = (k: 'audio' | 'video') => media?.getTracks().find(t => t.kind === k)?.getSettings().deviceId;
    const put = (sel: HTMLSelectElement, kind: MediaDeviceKind, chosen?: string, label = 'Aygıt') => {
      const list = devs.filter(d => d.kind === kind && d.deviceId);
      sel.innerHTML = list.map((d, i) => `<option value="${d.deviceId.replace(/"/g, '')}">${(d.label || `${label} ${i + 1}`).replace(/[<&]/g, '')}</option>`).join('') || '<option value="">Bulunamadı</option>';
      if (chosen && list.some(d => d.deviceId === chosen)) sel.value = chosen;
      sel.disabled = list.length < 2;
    };
    put(camSel, 'videoinput', cur('video') ?? choice.cam, 'Kamera');
    put(micSel, 'audioinput', cur('audio') ?? choice.mic, 'Mikrofon');
    put(spkSel, 'audiooutput', choice.speaker, 'Hoparlör');
  }
  async function open(d: DeviceChoice) {
    join.disabled = true;
    const keep = settings ? o.current : null;
    if (media && media !== keep) media.getTracks().forEach(t => t.stop());
    const r = await o.getMedia(d);
    media = r.media;
    note.textContent = r.note || (media ? '' : 'Kamera ve mikrofon olmadan da derse girebilirsiniz; karşı taraf sizi göremez ve duyamaz.');
    video.srcObject = media; video.hidden = !media?.getVideoTracks().length;
    meterOn(media);
    await fill();
    join.disabled = false;
  }
  const onChange = () => { choice.cam = camSel.value || undefined; choice.mic = micSel.value || undefined; void open(choice); };
  camSel.onchange = micSel.onchange = onChange;
  spkSel.onchange = () => { choice.speaker = spkSel.value || undefined; };
  let beep: HTMLAudioElement | null = null;
  test.onclick = () => {
    beep ??= new Audio(beepUrl());
    if (choice.speaker && (beep as any).setSinkId) void (beep as any).setSinkId(choice.speaker).catch(() => {});
    beep.currentTime = 0; void beep.play().catch(() => {});
    o.onGesture();
  };

  if (settings) { video.srcObject = media; video.hidden = !media?.getVideoTracks().length; meterOn(media); note.textContent = ''; void fill(); }
  else void open(choice);

  return new Promise(resolve => {
    const close = (result: MediaStream | null) => {
      box.hidden = true; meterOn(null); video.srcObject = null;
      join.onclick = cancel.onclick = null;
      resolve(result);
    };
    join.onclick = () => {
      o.onGesture();
      saveDevices(choice);
      if (choice.speaker) o.applySpeaker(choice.speaker);
      close(media);
    };
    cancel.onclick = () => {
      if (media && media !== o.current) media.getTracks().forEach(t => t.stop());
      close(o.current ?? null);
    };
  });
}
