/** Tahta arayüzünün işaretlemesi ve stili (prototip ve uygulama ortak). */
export const BOARD_CSS = `
  :root { color-scheme: light; font-family: system-ui, sans-serif; --line: #e5e7eb; --ink: #111827; --muted: #6b7280; --accent: #2563eb; }
  * { box-sizing: border-box; }
  body { margin: 0; background: #f3f4f6; color: var(--ink); }
  header { position: sticky; top: 0; z-index: 5; background: #fff; border-bottom: 1px solid var(--line); }
  .row { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; padding: 6px 12px; font-size: 14px; }
  .pill { padding: 2px 8px; border-radius: 999px; background: #fde68a; font-size: 12px; }
  #status[data-s="bagli"], #rtc[data-s="connected"], #rtc[data-s="veri kanalı açık"] { background: #bbf7d0; }
  #status[data-s="kopuk"], #rtc[data-s="failed"], #rtc[data-s="disconnected"], #rtc[data-s="engel"], #rtc[data-s="engel-role"] { background: #fecaca; }
  button { font: inherit; font-size: 13px; padding: 6px 10px; border: 1px solid var(--line); border-radius: 8px; background: #fff; cursor: pointer; min-height: 36px; }
  button[aria-pressed="true"] { border-color: var(--accent); background: #eff6ff; color: #1e40af; }
  button:disabled { opacity: .4; cursor: not-allowed; }
  .sw { width: 28px; min-height: 28px; padding: 0; border-radius: 50%; }
  .sep { width: 1px; height: 24px; background: var(--line); margin: 0 4px; }
  #notice { color: var(--muted); font-size: 12px; }
  #locked { color: #b45309; font-size: 13px; }
  .stack { position: relative; }
  .stack canvas { position: absolute; left: 0; top: 0; display: block; }
  #ink { touch-action: none; }
  #medianotice { color: #b91c1c; font-size: 13px; font-weight: 600; }
  #medianotice:empty, #peermedia:empty { display: none; }
  #peermedia { color: #b45309; font-size: 13px; }
  #mic[data-off="true"], #cam[data-off="true"] { background: #fee2e2; border-color: #fca5a5; color: #991b1b; }
  .meter { display: inline-block; width: 40px; height: 6px; background: var(--line); border-radius: 3px; overflow: hidden; vertical-align: middle; }
  #micmeter { display: block; height: 100%; width: 0; background: #16a34a; transition: width .1s; }
  #peeraudio { font-size: 15px; opacity: .35; }
  #peeraudio[data-on="true"] { opacity: 1; }
  #sesac { position: fixed; left: 50%; bottom: 24px; transform: translateX(-50%); z-index: 20; font-size: 18px; padding: 14px 22px; border-radius: 999px; background: #2563eb; color: #fff; border: 0; box-shadow: 0 6px 20px rgba(0,0,0,.25); }
  #videos { position: fixed; left: 0; top: 0; width: 240px; aspect-ratio: 16 / 9; z-index: 6; background: #111; border-radius: 10px; overflow: hidden; box-shadow: 0 4px 16px rgba(0,0,0,.3); touch-action: none; cursor: grab; user-select: none; -webkit-user-select: none; }
  #videos.tam { left: 0 !important; top: 0 !important; width: 100vw !important; height: 100vh; height: 100dvh; aspect-ratio: auto; border-radius: 0; z-index: 30; cursor: default; }
  #videos video { position: absolute; display: block; background: #111; }
  #remote { inset: 0; width: 100%; height: 100%; object-fit: cover; }
  #videos[data-size="buyuk"] #remote, #videos.tam #remote, #videos[data-screen="true"] #remote { object-fit: contain; }
  #local { left: 6px; bottom: 6px; width: 28%; height: auto; aspect-ratio: 16 / 9; object-fit: cover; border-radius: 6px; border: 1px solid rgba(255,255,255,.6); transform: scaleX(-1); z-index: 1; }
  #local[data-screen="true"] { transform: none; object-fit: contain; }
  #videos.tam #local { width: min(22%, 240px); left: 12px; bottom: 12px; }
  #videos[data-live="false"]::after { content: 'Görüşme bekleniyor'; position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; color: #d1d5db; font-size: 13px; pointer-events: none; }
  .vbar { position: absolute; top: 4px; right: 4px; display: flex; gap: 4px; z-index: 2; }
  .vbar button { min-height: 30px; min-width: 30px; padding: 2px 8px; background: rgba(0,0,0,.55); color: #fff; border: 0; font-size: 15px; }
  #videos.tam .vbar { top: 12px; right: 12px; } #videos.tam .vbar button { min-height: 44px; min-width: 44px; font-size: 20px; }
  #vresize { position: absolute; right: 0; bottom: 0; width: 26px; height: 26px; z-index: 2; cursor: nwse-resize; touch-action: none; background: linear-gradient(135deg, transparent 0 55%, rgba(255,255,255,.75) 55% 62%, transparent 62% 72%, rgba(255,255,255,.75) 72% 79%, transparent 79%); }
  #videos.tam #vresize { display: none; }
  #lobby { position: fixed; inset: 0; z-index: 40; background: rgba(17,24,39,.72); display: flex; align-items: center; justify-content: center; padding: 12px; }
  #lobby[hidden] { display: none; }
  .lobby-card { background: #fff; border-radius: 14px; padding: 16px; width: min(440px, 100%); max-height: 100%; overflow: auto; display: grid; gap: 10px; }
  .lobby-card h2 { margin: 0; font-size: 18px; }
  #lbvideo { width: 100%; aspect-ratio: 16 / 9; background: #111; border-radius: 10px; object-fit: cover; transform: scaleX(-1); }
  .lobby-card label { display: grid; gap: 4px; font-size: 13px; color: var(--muted); }
  .lobby-card select { font: inherit; font-size: 14px; padding: 6px; border: 1px solid var(--line); border-radius: 8px; color: var(--ink); }
  .lbmeter { display: flex; align-items: center; gap: 8px; font-size: 13px; color: var(--muted); }
  .lbmeter .meter { flex: 1; height: 10px; border-radius: 5px; }
  #lbmeter { display: block; height: 100%; width: 0; background: #16a34a; transition: width .1s; }
  #lbnote { margin: 0; color: #b91c1c; font-size: 13px; } #lbnote:empty { display: none; }
  .lbbtns { display: flex; gap: 8px; justify-content: flex-end; flex-wrap: wrap; }
  #lbjoin { background: var(--accent); color: #fff; border-color: var(--accent); font-size: 15px; padding: 8px 18px; }
  @media (max-width: 500px) {
    #toolbar { flex-wrap: nowrap; overflow-x: auto; scrollbar-width: none; }
    #toolbar > * { flex: 0 0 auto; }
  }
`;

export const BOARD_HTML = `<header>
  <div class="row">
    <strong id="who"></strong>
    <span class="pill" id="status">bağlanıyor</span>
    <span class="pill" id="rtc">görüşme bekleniyor</span>
    <span id="peeraudio" hidden aria-label="Karşı tarafın sesi">🔊</span>
    <span id="notice"></span>
    <span id="peermedia"></span>
    <span id="medianotice" role="alert"></span>
    <span id="locked" hidden>Öğretmen kalemini kapattı; lazerle gösterebilirsin.</span>
  </div>
  <div class="row" id="toolbar" role="toolbar" aria-label="Tahta araçları">
    <button data-tool="kalem">Kalem</button>
    <button data-tool="vurgu">Vurgu</button>
    <button data-tool="cizgi">Düz çizgi</button>
    <button data-tool="cember">Çember</button>
    <button data-tool="silgi">Silgi</button>
    <button data-tool="silgi_alan">Alan silgisi</button>
    <button data-tool="lazer">Lazer</button>
    <span class="sep"></span>
    <button class="sw" data-color="#1f2937" aria-label="Siyah" style="background:#1f2937"></button>
    <button class="sw" data-color="#1d4ed8" aria-label="Mavi" style="background:#1d4ed8"></button>
    <button class="sw" data-color="#dc2626" aria-label="Kırmızı" style="background:#dc2626"></button>
    <button class="sw" data-color="#16a34a" aria-label="Yeşil" style="background:#16a34a"></button>
    <span class="sep"></span>
    <button id="undo" aria-label="Geri al">↶</button>
    <button id="redo" aria-label="İleri al">↷</button>
    <span class="sep"></span>
    <button id="prev" class="t-only" aria-label="Önceki sayfa">‹</button>
    <span id="pageno">1 / 1</span>
    <button id="next" class="t-only" aria-label="Sonraki sayfa">›</button>
    <button id="add" class="t-only">Sayfa ekle</button>
    <button id="pdfbtn" class="t-only">PDF ekle</button>
    <input id="pdf" type="file" accept="application/pdf" hidden>
    <button id="pen" class="t-only"></button>
    <button id="mic">Mikrofon</button><span class="meter" aria-hidden="true"><span id="micmeter"></span></span>
    <button id="cam">Kamera</button>
    <button id="share" hidden>Ekran paylaş</button>
    <button id="devices" hidden>Cihazlar</button>
    <button id="leave">Dersten çık</button>
  </div>
</header>
<main><div class="stack" id="wrap"><canvas id="bg"></canvas><canvas id="ink"></canvas></div></main>
<div id="videos" data-live="false" data-size="kucuk">
  <video id="remote" autoplay playsinline muted></video>
  <video id="local" autoplay playsinline muted></video>
  <div class="vbar"><button id="vbig" aria-label="Görüntüyü büyüt">⤢</button><button id="vfull" aria-label="Tam ekran">⛶</button></div>
  <div id="vresize" aria-hidden="true" title="Boyutu değiştirmek için sürükleyin"></div>
</div>
<div id="lobby" hidden><div class="lobby-card" role="dialog" aria-labelledby="lbtitle">
  <h2 id="lbtitle">Derse girmeden önce</h2>
  <video id="lbvideo" autoplay playsinline muted></video>
  <div class="lbmeter">Mikrofon <span class="meter"><span id="lbmeter"></span></span></div>
  <label>Kamera <select id="lbcam"></select></label>
  <label>Mikrofon <select id="lbmic"></select></label>
  <label id="lbspkrow">Hoparlör <select id="lbspk"></select></label>
  <p id="lbnote" role="alert"></p>
  <div class="lbbtns"><button id="lbtest">🔊 Hoparlörü dene</button><button id="lbcancel" hidden>Vazgeç</button><button id="lbjoin">Derse katıl</button></div>
</div></div>
<audio id="remoteAudio" autoplay playsinline></audio>
<button id="sesac" hidden>🔊 Sesi açmak için dokunun</button>`;

let injected = false;
export function injectStyle() {
  if (injected) return;
  injected = true;
  const st = document.createElement('style');
  st.textContent = BOARD_CSS;
  document.head.appendChild(st);
  // tuval yığınının yüksekliği mürekkep tuvalini izler (tuvaller mutlak konumlu)
  new MutationObserver(() => {
    const c = document.getElementById('ink'), w = document.getElementById('wrap');
    if (c && w && w.style.height !== c.style.height) w.style.height = c.style.height;
  }).observe(document.body, { subtree: true, attributes: true, attributeFilter: ['style'] });
}
