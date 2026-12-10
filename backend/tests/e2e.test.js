const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');

const TEST_PORT = 5099;
const BASE_URL = `http://127.0.0.1:${TEST_PORT}`;
const TEMP_DIR = path.join(__dirname, '.tmp-e2e');

async function waitForHealth(retries = 25) {
  for (let i = 0; i < retries; i++) {
    try {
      const res = await fetch(`${BASE_URL}/api/health`);
      if (res.ok) return;
    } catch {}
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error('Server failed to start within timeout');
}

async function run() {
  fs.rmSync(TEMP_DIR, { recursive: true, force: true });
  fs.mkdirSync(TEMP_DIR, { recursive: true });

  const serverProc = spawn(process.execPath, ['src/server.js'], {
    cwd: path.resolve(__dirname, '..'),
    env: {
      ...process.env,
      PORT: String(TEST_PORT),
      DB_PATH: path.join(TEMP_DIR, 'test.db'),
      UPLOADS_DIR: path.join(TEMP_DIR, 'uploads'),
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  try {
    await waitForHealth();

    // 1. Verify Admin Web Portal is served
    const htmlRes = await fetch(`${BASE_URL}/`);
    assert.equal(htmlRes.status, 200);
    const html = await htmlRes.text();
    assert.ok(html.includes('RecoverTrack CRM'), 'Admin web index.html should be served');

    // 2. Admin login
    const adminLogin = await fetch(`${BASE_URL}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'admin', password: 'Admin@123' }),
    }).then((r) => r.json());
    assert.ok(adminLogin.token, 'Admin token returned');
    const adminAuth = { Authorization: `Bearer ${adminLogin.token}` };

    // 3. Create Agent ID
    const createAgentRes = await fetch(`${BASE_URL}/api/agents`, {
      method: 'POST',
      headers: { ...adminAuth, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        agent_code: 'AG901',
        username: 'arjun.field',
        password: 'Password@123',
        full_name: 'Arjun Mehta',
        phone: '9876543210',
        assigned_zone: 'West Zone',
      }),
    });
    assert.equal(createAgentRes.status, 201);
    const { agent } = await createAgentRes.json();
    assert.equal(agent.agent_code, 'AG901');

    // 4. Create 2 cases: 1 in West Zone, 1 in East Zone
    const c1 = await fetch(`${BASE_URL}/api/cases`, {
      method: 'POST',
      headers: { ...adminAuth, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        loan_account_no: 'LN-TEST-001',
        borrower_name: 'Borrower One',
        phone: '9999900001',
        area_zone: 'West Zone',
        bank_nbfc: 'HDFC Bank',
        dpd_days: 45,
        overdue_amount: 15000,
      }),
    }).then((r) => r.json());

    const c2 = await fetch(`${BASE_URL}/api/cases`, {
      method: 'POST',
      headers: { ...adminAuth, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        loan_account_no: 'LN-TEST-002',
        borrower_name: 'Borrower Two',
        phone: '9999900002',
        area_zone: 'East Zone',
        bank_nbfc: 'Bajaj Finance',
        dpd_days: 80,
        overdue_amount: 25000,
      }),
    }).then((r) => r.json());

    // 5. Auto-assign by zone -> should assign ONLY West Zone case to Arjun
    const assignRes = await fetch(`${BASE_URL}/api/cases/bulk-assign`, {
      method: 'POST',
      headers: { ...adminAuth, 'Content-Type': 'application/json' },
      body: JSON.stringify({ auto_assign_by_zone: true }),
    }).then((r) => r.json());
    assert.equal(assignRes.assignedCount, 1);

    // 6. Test Segregation filter (bank_nbfc=HDFC Bank)
    const filtered = await fetch(`${BASE_URL}/api/cases?bank_nbfc=HDFC+Bank`, {
      headers: adminAuth,
    }).then((r) => r.json());
    assert.equal(filtered.cases.length, 1);
    assert.equal(filtered.cases[0].loan_account_no, 'LN-TEST-001');

    // 7. Agent login & data isolation check
    const agentLogin = await fetch(`${BASE_URL}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'AG901', password: 'Password@123' }),
    }).then((r) => r.json());
    assert.ok(agentLogin.token);
    const agentAuth = { Authorization: `Bearer ${agentLogin.token}` };

    const agentCases = await fetch(`${BASE_URL}/api/cases`, { headers: agentAuth }).then((r) => r.json());
    assert.equal(agentCases.cases.length, 1);
    assert.equal(agentCases.cases[0].id, c1.case.id);

    // Agent must be blocked from unassigned East Zone case
    const forbiddenRes = await fetch(`${BASE_URL}/api/cases/${c2.case.id}`, { headers: agentAuth });
    assert.equal(forbiddenRes.status, 403);

    // 8. Agent sends Live GPS Ping
    const pingRes = await fetch(`${BASE_URL}/api/locations/ping`, {
      method: 'POST',
      headers: { ...agentAuth, 'Content-Type': 'application/json' },
      body: JSON.stringify({ latitude: 28.5821, longitude: 77.0501, accuracy: 10, battery_level: 88, is_on_duty: true }),
    });
    assert.equal(pingRes.status, 200);

    // 9. Agent submits Field Visit with Photo + GPS + Collection
    const fd = new FormData();
    fd.append('case_id', String(c1.case.id));
    fd.append('visit_status', 'Collected');
    fd.append('latitude', '28.5825');
    fd.append('longitude', '77.0505');
    fd.append('collected_amount', '5000');
    fd.append('payment_mode', 'UPI');
    fd.append('remarks', 'Collected partial overdue at borrower residence');
    fd.append('photo', new Blob([Buffer.from('fake-jpeg-bytes')], { type: 'image/jpeg' }), 'proof.jpg');

    const visitRes = await fetch(`${BASE_URL}/api/visits`, {
      method: 'POST',
      headers: agentAuth,
      body: fd,
    });
    assert.equal(visitRes.status, 201);
    const { visit } = await visitRes.json();
    assert.ok(visit.photo_path.startsWith('/uploads/visits/'));

    // Verify uploaded photo is reachable
    const photoRes = await fetch(`${BASE_URL}${visit.photo_path}`);
    assert.equal(photoRes.status, 200);

    // 10. Admin checks live map & dashboard KPIs
    const live = await fetch(`${BASE_URL}/api/locations/live`, { headers: adminAuth }).then((r) => r.json());
    assert.equal(live.agents.length, 1);
    assert.equal(live.agents[0].latitude, 28.5825);

    const summary = await fetch(`${BASE_URL}/api/dashboard/summary`, { headers: adminAuth }).then((r) => r.json());
    assert.equal(summary.kpis.total_cases, 2);
    assert.equal(summary.kpis.total_collected, 5000);
    assert.equal(summary.kpis.visits_today, 1);

    console.log('ALL E2E TESTS PASSED!');
  } finally {
    serverProc.kill();
    await new Promise((r) => setTimeout(r, 300));
    fs.rmSync(TEMP_DIR, { recursive: true, force: true });
  }
}

run().catch((err) => {
  console.error('E2E TEST FAILED:', err);
  process.exit(1);
});
