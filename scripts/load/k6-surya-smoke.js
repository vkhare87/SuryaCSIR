/* global __ENV */
// Phase 4 k6 load & latency verification harness targeting 200 concurrent institutional users.
// Usage:
//   k6 run -e SURYA_URL=https://surya.example.org -e SURYA_ANON_KEY=... -e SURYA_JWT=... scripts/load/k6-surya-smoke.js
import http from 'k6/http';
import { check, sleep } from 'k6';

export const options = {
  stages: [
    { duration: '30s', target: 50 },
    { duration: '1m', target: 200 },
    { duration: '30s', target: 0 },
  ],
  thresholds: {
    http_req_duration: ['p(95)<300'],
    'http_req_duration{rpc:institute_dashboard_summary}': ['p(95)<300'],
    'http_req_duration{rpc:division_metrics_snapshot}': ['p(95)<300'],
    'http_req_duration{rpc:portfolio_health_snapshot}': ['p(95)<300'],
    'http_req_duration{rpc:my_decisions}': ['p(95)<300'],
    http_req_failed: ['rate<0.01'],
  },
};

const BASE_URL = (__ENV.SURYA_URL || '').replace(/\/+$/, '');
const ANON_KEY = __ENV.SURYA_ANON_KEY || '';
const USER_JWT = __ENV.SURYA_JWT || '';

export function setup() {
  if (!BASE_URL || !ANON_KEY || !USER_JWT) {
    throw new Error('Set SURYA_URL, SURYA_ANON_KEY, and SURYA_JWT environment variables before running k6.');
  }
}

export default function () {
  const headers = {
    apikey: ANON_KEY,
    Authorization: `Bearer ${USER_JWT}`,
    'Content-Type': 'application/json',
  };

  const rpcEndpoints = [
    'institute_dashboard_summary',
    'division_metrics_snapshot',
    'portfolio_health_snapshot',
    'my_decisions',
  ];

  for (const rpc of rpcEndpoints) {
    const res = http.post(`${BASE_URL}/rest/v1/rpc/${rpc}`, '{}', {
      headers,
      tags: { rpc },
    });
    check(res, {
      [`${rpc} HTTP 200`]: (r) => r.status === 200,
      [`${rpc} valid JSON`]: (r) => {
        if (!r.body || r.body.length === 0) return false;
        try {
          JSON.parse(r.body);
          return true;
        } catch {
          return false;
        }
      },
    });
  }

  sleep(1);
}
