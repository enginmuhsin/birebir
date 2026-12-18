// Supabase Edge Function (Deno): oturum açmış öğretmen/öğrenciye kısa ömürlü TURN (röle) bilgisi verir.
// Farklı ağlardaki (ör. biri mobil veride) cihazlar doğrudan bağlanamadığında görüşme Cloudflare TURN üzerinden akar.
// Dağıtım: JWT doğrulaması AÇIK (yalnız giriş yapmış kullanıcı çağırabilir).
// Gizli ayarlar (Supabase > Edge Functions > Secrets): TURN_KEY_ID, TURN_KEY_API_TOKEN (Cloudflare > Realtime > TURN Server).
// Anahtar tanımlı değilse 204 döner; site yalnız STUN ile devam eder.
const KEY_ID = Deno.env.get('TURN_KEY_ID');
const TOKEN = Deno.env.get('TURN_KEY_API_TOKEN');
const KOKENLER = ['https://ders.muhsinengin.com', 'https://birebir.pages.dev', 'http://localhost:8787', 'http://localhost:5173'];

function cors(origin: string | null): Record<string, string> {
  const o = origin && KOKENLER.includes(origin) ? origin : KOKENLER[0];
  return { 'access-control-allow-origin': o, 'access-control-allow-headers': 'authorization, apikey, content-type', 'access-control-allow-methods': 'POST, OPTIONS', vary: 'origin' };
}

Deno.serve(async req => {
  const h = cors(req.headers.get('origin'));
  if (req.method === 'OPTIONS') return new Response(null, { headers: h });
  if (req.method !== 'POST') return new Response('yalnız POST', { status: 405, headers: h });
  if (!KEY_ID || !TOKEN) return new Response(null, { status: 204, headers: h });
  const r = await fetch(`https://rtc.live.cloudflare.com/v1/turn/keys/${KEY_ID}/credentials/generate-ice-servers`, {
    method: 'POST',
    headers: { authorization: `Bearer ${TOKEN}`, 'content-type': 'application/json' },
    body: JSON.stringify({ ttl: 4 * 3600 }), // bir ders için yeterli; süresi dolan bilgi işe yaramaz
  });
  if (!r.ok) return new Response(JSON.stringify({ hata: 'turn alınamadı', durum: r.status }), { status: 502, headers: { ...h, 'content-type': 'application/json' } });
  const { iceServers } = await r.json();
  return new Response(JSON.stringify({ iceServers }), { headers: { ...h, 'content-type': 'application/json', 'cache-control': 'no-store' } });
});
