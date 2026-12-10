// Stress and spike profile (local Workers runtime on one CI machine, not Cloudflare's edge):
// spike 0 -> 1500 users in 10 s, hold, then push to 2500 to find where errors start.
import http from 'k6/http';
import { check } from 'k6';

const BASE = __ENV.BASE || 'http://127.0.0.1:8787';
const day = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
const ROUTES = ['DXB', 'JED', 'CAI', 'IST', 'DOH', 'BAH', 'KWI', 'AMM', 'BEY', 'MCT'];
export const options = {
  scenarios: {
    spike_then_stress: { executor: 'ramping-vus', startVUs: 0, stages: [{ duration: '10s', target: 1500 }, { duration: '30s', target: 1500 }, { duration: '30s', target: 2500 }, { duration: '30s', target: 2500 }, { duration: '10s', target: 0 }], gracefulRampDown: '10s' },
  },
  summaryTrendStats: ['avg', 'med', 'p(90)', 'p(95)', 'p(99)', 'max'],
};
export default function () {
  const to = ROUTES[Math.floor(Math.random() * ROUTES.length)];
  const res = http.get(`${BASE}/api/flights?trip=rt&from=RUH&to=${to}&date=${day(20)}&ret=${day(27)}&adt=1`, { timeout: '30s' });
  check(res, { 'status 200': (x) => x.status === 200 });
}
