import { execSync } from 'node:child_process';
const EGRESS = execSync('curl -s --max-time 5 https://api.ipify.org').toString().trim();
const TOKEN = execSync(`npx tsx scripts/qa/mint-validation-token.ts --ip ${EGRESS} 2>/dev/null`).toString().trim();
console.log('egress=', EGRESS, 'tokenIdPrefix=', TOKEN.slice(0,8));

class Jar {
  constructor() { this.cookies = {}; }
  ingest(setCookie) {
    if (!setCookie) return;
    const arr = Array.isArray(setCookie) ? setCookie : [setCookie];
    for (const sc of arr) {
      const m = /^([^=]+)=([^;]+)/.exec(sc);
      if (m) this.cookies[m[1].trim()] = m[2].trim();
    }
  }
  toHeader() { return Object.entries(this.cookies).map(([k,v])=>`${k}=${v}`).join('; '); }
  get(name) { return this.cookies[name]; }
}

async function req(jar, method, path, body) {
  const headers = {
    'content-type': 'application/json',
    'origin': 'https://urbanwolfprotocol.com',
    'referer': 'https://urbanwolfprotocol.com/',
    'user-agent': 'BypassHealth/1.0',
    'x-validation-bypass': TOKEN,
  };
  const cookie = jar.toHeader(); if (cookie) headers.cookie = cookie;
  const csrf = jar.get('resonance_csrf'); if (csrf) headers['x-csrf-token'] = csrf;
  const r = await fetch('https://urbanwolfprotocol.com'+path, {
    method, headers, body: body ? JSON.stringify(body) : undefined,
  });
  jar.ingest(r.headers.getSetCookie ? r.headers.getSetCookie() : r.headers.raw?.()['set-cookie']);
  const text = await r.text();
  return { status: r.status, body: text.slice(0, 200) };
}

const results = [];
for (let i = 0; i < 12; i++) {
  const jar = new Jar();
  await req(jar, 'GET', '/api/health');
  // probe redeem with a dummy code; we just want to see if the gate path or post-bypass path is hit
  const r = await req(jar, 'POST', '/api/public/invite/redeem', { code: 'NONEXISTENT_PROBE_'+i, termsAccepted: true });
  results.push({ i, status: r.status, body: r.body });
  console.log(`probe#${i}: HTTP ${r.status} ${r.body}`);
  await new Promise(res=>setTimeout(res, 250));
}

const banCount = results.filter(r => r.status === 403 && r.body.includes('permanently banned')).length;
const postBypassCount = results.filter(r => r.status === 404 && r.body.includes('Invalid invite code')).length;
const otherCount = results.length - banCount - postBypassCount;
console.log('\n=== summary ===');
console.log(`pre-bypass (403 banned): ${banCount}`);
console.log(`post-bypass (404 invalid invite): ${postBypassCount}`);
console.log(`other: ${otherCount}`);
