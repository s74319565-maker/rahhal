// Supplier simulator for load tests: answers like Travelpayouts and LiteAPI after a fixed latency.
import http from 'node:http';
const LAT = Number(process.env.LATENCY_MS || 300);
const ymd = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  setTimeout(() => {
    res.setHeader('content-type', 'application/json');
    if (u.pathname.includes('prices_for_dates')) {
      const dep = u.searchParams.get('departure_at') || ymd(20); const ret = u.searchParams.get('return_at');
      const data = Array.from({ length: 30 }, (_, i) => ({ origin: u.searchParams.get('origin'), destination: u.searchParams.get('destination'), price: 500 + i * 13, airline: 'XY', flight_number: String(i), departure_at: `${dep}T0${i % 10}:00:00+03:00`, return_at: ret ? `${ret}T1${i % 10}:00:00+03:00` : undefined, transfers: i % 2, duration_to: 120 + i, duration_back: ret ? 125 : undefined, link: '/search/X?t=' + i }));
      return res.end(JSON.stringify({ success: true, currency: 'sar', data }));
    }
    if (u.pathname.includes('grouped_prices')) return res.end(JSON.stringify({ success: true, data: {} }));
    if (u.pathname.includes('rates')) return res.end(JSON.stringify({ data: Array.from({ length: 20 }, (_, i) => ({ hotelId: 'h' + i, roomTypes: [{ offerId: 'o' + i, offerRetailRate: { amount: 400 + i * 20, currency: 'SAR' }, rates: [{ name: 'Std' }] }] })), hotels: [] }));
    res.end('{}');
  }, LAT);
}).listen(9100, () => console.log('supplier mock on :9100, latency', LAT, 'ms'));
