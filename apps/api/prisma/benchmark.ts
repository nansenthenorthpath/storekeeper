const base = process.env.BENCH_URL ?? 'http://localhost:3100';
const RUNS = 100;

async function main() {
  const login = await fetch(`${base}/api/auth/demo-login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: 'manager@storekeeper.local' }) });
  if (!login.ok) throw new Error(`login ${login.status}`);
  const headers = { authorization: `Bearer ${((await login.json()) as { accessToken: string }).accessToken}` };
  const day = 864e5;
  const iso = (d: number) => new Date(d).toISOString();
  const cases: Array<[string, () => string]> = [
    ['Stock as of a random moment in the past year', () => `stock-at?at=${iso(Date.now() - Math.random() * 364 * day)}`],
    ['Turnover, trailing 365 days, all warehouses', () => `turnover?from=${iso(Date.now() - 365 * day).slice(0, 10)}&to=${iso(Date.now()).slice(0, 10)}`],
  ];
  for (const [name, path] of cases) {
    const times: number[] = [];
    for (let i = -5; i < RUNS; i++) {
      const t = performance.now();
      const res = await fetch(`${base}/api/reports/${path()}`, { headers });
      if (!res.ok) throw new Error(`${name}: ${res.status} ${await res.text()}`);
      await res.arrayBuffer();
      if (i >= 0) times.push(performance.now() - t);
    }
    times.sort((a, b) => a - b);
    const at = (q: number) => Math.round(times[Math.floor(RUNS * q)]!);
    console.log(`${name}: p50 ${at(0.5)} ms, p95 ${at(0.95)} ms, max ${Math.round(times[RUNS - 1]!)} ms (${RUNS} runs)`);
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
