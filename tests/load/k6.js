// k6 load profile against a local Workers runtime (wrangler dev). Ramps 100 -> 500 -> 1000 virtual users.
// 70% flight searches over 20 popular routes (cache hits after the first call), 20% hotels, 10% health.
import http from 'k6/http';
import { check } from 'k6';

const BASE = __ENV.BASE || 'http://127.0.0.1:8787';
const day = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
const ROUTES = ['DXB', 'JED', 'CAI', 'IST', 'DOH', 'BAH', 'KWI', 'AMM', 'BEY', 'MCT', 'LHR', 'CDG', 'KUL', 'BKK', 'MLE', 'TBS', 'SSH', 'HRG', 'BCN', 'SIN'];
export const options = {
  scenarios: {
    ramp: { executor: 'ramping-vus', startVUs: 0, stages: [{ duration: '30s', target: 100 }, { duration: '30s', target: 500 }, { duration: '45s', target: 1000 }, { duration: '30s', target: 1000 }, { duration: '15s', target: 0 }], gracefulRampDown: '10s' },
  },
  summaryTrendStats: ['avg', 'med', 'p(90)', 'p(95)', 'p(99)', 'max'],
};
export default function () {
  const r = Math.random();
  let res;
  if (r < 0.7) {
    const to = ROUTES[Math.floor(Math.random() * ROUTES.length)];
    res = http.get(`${BASE}/api/flights?trip=rt&from=RUH&to=${to}&date=${day(20)}&ret=${day(27)}&adt=1`, { tags: { ep: 'flights' } });
  } else if (r < 0.9) {
    res = http.get(`${BASE}/api/hotels?city=DXB&in=${day(20)}&out=${day(22)}&rooms=1&adt=2`, { tags: { ep: 'hotels' } });
  } else {
    res = http.get(`${BASE}/api/health`, { tags: { ep: 'health' } });
  }
  check(res, { 'status 200': (x) => x.status === 200 });
}
