const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');
const Jimp = require('jimp');

const TEST_PORT = 5099;
const BASE_URL = `http://127.0.0.1:${TEST_PORT}`;
const TEMP_DIR = path.join(__dirname, '.tmp-e2e');

async function waitForHealth(retries = 50) {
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

    // 1. Verify Admin Web Portal & /download page are served
    const htmlRes = await fetch(`${BASE_URL}/`);
    assert.equal(htmlRes.status, 200);
    const html = await htmlRes.text();
    assert.ok(html.includes('RecoverTrack CRM'), 'Admin web index.html should be served');

    const dlRes = await fetch(`${BASE_URL}/download`);
    assert.equal(dlRes.status, 200);
    const dlHtml = await dlRes.text();
    assert.ok(dlHtml.includes('Download Android App (.apk)'), 'Download page should render APK button');

    // 2. Owner login
    const ownerLogin = await fetch(`${BASE_URL}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'admin', password: 'Admin@123' }),
    }).then((r) => r.json());
    assert.ok(ownerLogin.token, 'Owner token returned');
    const ownerAuth = { Authorization: `Bearer ${ownerLogin.token}` };

    // 3. Owner creates two Team Leaders (TL1, TL2)
    const tl1Res = await fetch(`${BASE_URL}/api/agents`, {
      method: 'POST',
      headers: { ...ownerAuth, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        role: 'tl',
        agent_code: 'TL101',
        username: 'tl.west',
        password: 'Password@123',
        full_name: 'Rohan TL West',
        assigned_zone: 'West Zone',
        monthly_target: 300000,
      }),
    });
    assert.equal(tl1Res.status, 201);
    const { agent: tl1 } = await tl1Res.json();

    const tl2Res = await fetch(`${BASE_URL}/api/agents`, {
      method: 'POST',
      headers: { ...ownerAuth, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        role: 'tl',
        agent_code: 'TL102',
        username: 'tl.east',
        password: 'Password@123',
        full_name: 'Neha TL East',
        assigned_zone: 'East Zone',
        monthly_target: 250000,
      }),
    });
    assert.equal(tl2Res.status, 201);
    const { agent: tl2 } = await tl2Res.json();

    // 4. TL1 logs in & creates Agent1 under TL1 (and cannot create a TL!)
    const tl1Login = await fetch(`${BASE_URL}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'TL101', password: 'Password@123' }),
    }).then((r) => r.json());
    assert.equal(tl1Login.user.role, 'tl');
    const tl1Auth = { Authorization: `Bearer ${tl1Login.token}` };

    const tlCreateTlAttempt = await fetch(`${BASE_URL}/api/agents`, {
      method: 'POST',
      headers: { ...tl1Auth, 'Content-Type': 'application/json' },
      body: JSON.stringify({ role: 'tl', agent_code: 'TL999', username: 'badtl', password: 'Password@123', full_name: 'Bad TL' }),
    });
    assert.equal(tlCreateTlAttempt.status, 403);

    const ag1Res = await fetch(`${BASE_URL}/api/agents`, {
      method: 'POST',
      headers: { ...tl1Auth, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        agent_code: 'AG901',
        username: 'arjun.field',
        password: 'Password@123',
        full_name: 'Arjun Mehta',
        assigned_zone: 'West Zone',
        monthly_target: 150000,
      }),
    });
    assert.equal(ag1Res.status, 201);
    const { agent: ag1 } = await ag1Res.json();
    assert.equal(ag1.tl_id, tl1.id);

    // Owner creates Agent2 under TL2
    const ag2Res = await fetch(`${BASE_URL}/api/agents`, {
      method: 'POST',
      headers: { ...ownerAuth, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        role: 'agent',
        tl_id: tl2.id,
        agent_code: 'AG902',
        username: 'karan.field',
        password: 'Password@123',
        full_name: 'Karan East',
        assigned_zone: 'East Zone',
      }),
    });
    assert.equal(ag2Res.status, 201);
    const { agent: ag2 } = await ag2Res.json();

    // TL1 must ONLY see Agent1 in /api/agents
    const tl1Team = await fetch(`${BASE_URL}/api/agents`, { headers: tl1Auth }).then((r) => r.json());
    assert.equal(tl1Team.agents.length, 1);
    assert.equal(tl1Team.agents[0].id, ag1.id);
    assert.equal(tl1Team.tls.length, 0);

    // 5. Owner creates 2 cases: Case 1 assigned to TL1, Case 2 assigned to TL2
    const c1 = await fetch(`${BASE_URL}/api/cases`, {
      method: 'POST',
      headers: { ...ownerAuth, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        loan_account_no: 'LN-TEST-001',
        borrower_name: 'Borrower One',
        phone: '9999900001',
        area_zone: 'West Zone',
        bank_nbfc: 'HDFC Bank',
        dpd_days: 45,
        overdue_amount: 15000,
        assigned_tl_id: tl1.id,
      }),
    }).then((r) => r.json());

    const c2 = await fetch(`${BASE_URL}/api/cases`, {
      method: 'POST',
      headers: { ...ownerAuth, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        loan_account_no: 'LN-TEST-002',
        borrower_name: 'Borrower Two',
        phone: '9999900002',
        area_zone: 'East Zone',
        bank_nbfc: 'Bajaj Finance',
        dpd_days: 80,
        overdue_amount: 25000,
        assigned_tl_id: tl2.id,
        assigned_agent_id: ag2.id,
      }),
    }).then((r) => r.json());

    // TL1 sees ONLY Case 1, and gets 403 on Case 2
    const tl1Cases = await fetch(`${BASE_URL}/api/cases`, { headers: tl1Auth }).then((r) => r.json());
    assert.equal(tl1Cases.cases.length, 1);
    assert.equal(tl1Cases.cases[0].id, c1.case.id);

    const tl1ForbiddenCase = await fetch(`${BASE_URL}/api/cases/${c2.case.id}`, { headers: tl1Auth });
    assert.equal(tl1ForbiddenCase.status, 403);

    // TL1 cannot assign Case 1 to TL2's agent (ag2)
    const tl1CrossAssign = await fetch(`${BASE_URL}/api/cases/bulk-assign`, {
      method: 'POST',
      headers: { ...tl1Auth, 'Content-Type': 'application/json' },
      body: JSON.stringify({ case_ids: [c1.case.id], agent_id: ag2.id }),
    });
    assert.equal(tl1CrossAssign.status, 403);

    // TL1 auto-assigns Case 1 to Agent 1 by zone
    const tl1Auto = await fetch(`${BASE_URL}/api/cases/bulk-assign`, {
      method: 'POST',
      headers: { ...tl1Auth, 'Content-Type': 'application/json' },
      body: JSON.stringify({ auto_assign_by_zone: true }),
    }).then((r) => r.json());
    assert.equal(tl1Auto.assignedCount, 1);

    // TL1 can propose settlement, but cannot approve it (only Owner can)
    const tlApproveAttempt = await fetch(`${BASE_URL}/api/cases/${c1.case.id}`, {
      method: 'PATCH',
      headers: { ...tl1Auth, 'Content-Type': 'application/json' },
      body: JSON.stringify({ settlement_amount: 12000, settlement_status: 'Approved' }),
    });
    assert.equal(tlApproveAttempt.status, 403);

    const tlPropose = await fetch(`${BASE_URL}/api/cases/${c1.case.id}`, {
      method: 'PATCH',
      headers: { ...tl1Auth, 'Content-Type': 'application/json' },
      body: JSON.stringify({ settlement_amount: 12000, settlement_status: 'Proposed' }),
    });
    assert.equal(tlPropose.status, 200);

    // 6. Agent1 logs in & sees ONLY Case 1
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

    // Generate a real JPEG buffer so Jimp watermark burning runs end-to-end
    const sampleImg = await new Jimp(320, 120, 0x334155ff);
    const sampleJpeg = await sampleImg.getBufferAsync(Jimp.MIME_JPEG);

    // 7a. Agent1 Selfie Attendance Punch-In + GPS trail for KM calculation
    const punchInFd = new FormData();
    punchInFd.append('latitude', '28.5825');
    punchInFd.append('longitude', '77.0505');
    punchInFd.append('photo', new Blob([sampleJpeg], { type: 'image/jpeg' }), 'selfie-in.jpg');
    const punchInRes = await fetch(`${BASE_URL}/api/attendance/punch-in`, {
      method: 'POST',
      headers: agentAuth,
      body: punchInFd,
    });
    assert.equal(punchInRes.status, 201);
    const punchInData = await punchInRes.json();
    assert.equal(punchInData.attendance.status, 'Present');
    assert.ok(punchInData.attendance.punch_in_photo.startsWith('/uploads/visits/'));

    // Second GPS ping ~1.0 km north for daily KM calculation
    const ping2Res = await fetch(`${BASE_URL}/api/locations/ping`, {
      method: 'POST',
      headers: { ...agentAuth, 'Content-Type': 'application/json' },
      body: JSON.stringify({ latitude: 28.5915, longitude: 77.0505, is_on_duty: true }),
    });
    assert.equal(ping2Res.status, 200);

    // 7b. Agent1 submits first 'Door Locked' live-camera visit on Case 1 (pins case coordinates!)
    const fd1 = new FormData();
    fd1.append('case_id', String(c1.case.id));
    fd1.append('visit_status', 'Door Locked');
    fd1.append('capture_source', 'camera');
    fd1.append('latitude', '28.5825');
    fd1.append('longitude', '77.0505');
    fd1.append('remarks', 'First door-locked check');
    fd1.append('photo', new Blob([sampleJpeg], { type: 'image/jpeg' }), 'door.jpg');

    const v1Res = await fetch(`${BASE_URL}/api/visits`, {
      method: 'POST',
      headers: agentAuth,
      body: fd1,
    });
    assert.equal(v1Res.status, 201);
    const v1Data = await v1Res.json();
    assert.equal(v1Data.visit.capture_source, 'camera');

    // Nearby Cases + Multi-Stop Route Planner check (finds c1 within 5km + generates route_url)
    const nearbyRes = await fetch(`${BASE_URL}/api/cases/nearby?lat=28.5825&lng=77.0505&radius_km=5`, {
      headers: agentAuth,
    });
    assert.equal(nearbyRes.status, 200);
    const nearbyData = await nearbyRes.json();
    assert.ok(nearbyData.located_count >= 1);
    assert.equal(nearbyData.cases[0].id, c1.case.id);
    assert.equal(nearbyData.cases[0].distance_km, 0);
    assert.ok(nearbyData.route_url && nearbyData.route_url.includes('google.com/maps/dir/'));

    // 7c. Agent1 submits Field Visit with Watermarked Photo + GPS + Collection (auto-receipt + site distance check!)
    const fd = new FormData();
    fd.append('case_id', String(c1.case.id));
    fd.append('visit_status', 'Collected');
    fd.append('capture_source', 'camera');
    fd.append('latitude', '28.5825');
    fd.append('longitude', '77.0505');
    fd.append('collected_amount', '5000');
    fd.append('payment_mode', 'UPI');
    fd.append('remarks', 'Collected partial overdue at borrower residence');
    fd.append('photo', new Blob([sampleJpeg], { type: 'image/jpeg' }), 'proof.jpg');

    const visitRes = await fetch(`${BASE_URL}/api/visits`, {
      method: 'POST',
      headers: agentAuth,
      body: fd,
    });
    assert.equal(visitRes.status, 201);
    const { visit } = await visitRes.json();
    assert.ok(visit.photo_path.startsWith('/uploads/visits/'));
    assert.ok(visit.receipt_no.startsWith('RCP-'));
    assert.equal(visit.capture_source, 'camera');
    assert.equal(visit.distance_from_case_m, 0);

    // TL1 checks Attendance & Daily KM (sees Agent1 with >=0.8 km, not Agent2)
    const tlAtt = await fetch(`${BASE_URL}/api/attendance`, { headers: tl1Auth }).then((r) => r.json());
    assert.equal(tlAtt.attendance.length, 1);
    assert.ok(tlAtt.attendance[0].distance_km >= 0.8);
    assert.ok(tlAtt.attendance[0].visits_count >= 2);

    // Agent1 punches out
    const punchOutRes = await fetch(`${BASE_URL}/api/attendance/punch-out`, {
      method: 'POST',
      headers: agentAuth,
      body: new FormData(),
    });
    assert.equal(punchOutRes.status, 200);
    assert.equal((await punchOutRes.json()).attendance.status, 'Completed');

    // TL1 sees ONLY Agent1 on live map, and gets 403 for Agent2 history
    const tl1Live = await fetch(`${BASE_URL}/api/locations/live`, { headers: tl1Auth }).then((r) => r.json());
    assert.equal(tl1Live.agents.length, 1);
    assert.equal(tl1Live.agents[0].id, ag1.id);

    const tl1HistoryForbidden = await fetch(`${BASE_URL}/api/locations/history/${ag2.id}`, { headers: tl1Auth });
    assert.equal(tl1HistoryForbidden.status, 403);

    // Owner approves settlement and sees full TL performance on dashboard
    const ownerApprove = await fetch(`${BASE_URL}/api/cases/${c1.case.id}`, {
      method: 'PATCH',
      headers: { ...ownerAuth, 'Content-Type': 'application/json' },
      body: JSON.stringify({ settlement_status: 'Approved' }),
    });
    assert.equal(ownerApprove.status, 200);

    const ownerSummary = await fetch(`${BASE_URL}/api/dashboard/summary`, { headers: ownerAuth }).then((r) => r.json());
    assert.equal(ownerSummary.kpis.total_cases, 2);
    assert.equal(ownerSummary.kpis.total_collected, 5000);
    assert.equal(ownerSummary.teamPerformance.length, 2);

    const tl1Summary = await fetch(`${BASE_URL}/api/dashboard/summary`, { headers: tl1Auth }).then((r) => r.json());
    assert.equal(tl1Summary.kpis.total_cases, 1);
    assert.equal(tl1Summary.teamPerformance.length, 1);

    // Broken PTP Alert & Escalation check on Case 2 (8 days overdue -> Critical (Owner))
    const eightDaysAgo = new Date(Date.now() - 8 * 86400000).toISOString().slice(0, 10);
    const ptpPatch = await fetch(`${BASE_URL}/api/cases/${c2.case.id}`, {
      method: 'PATCH',
      headers: { ...ownerAuth, 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: 'PTP', ptp_date: eightDaysAgo }),
    });
    assert.equal(ptpPatch.status, 200);

    const brokenRes = await fetch(`${BASE_URL}/api/cases?ptp_filter=overdue`, { headers: ownerAuth }).then((r) => r.json());
    assert.equal(brokenRes.cases.length, 1);
    assert.ok(brokenRes.cases[0].broken_ptp_days >= 7);
    assert.equal(brokenRes.cases[0].escalation_level, 'Critical (Owner)');

    // HRMS 360 Profile checks: TL1 views Agent1 full profile, blocked from Agent2; Owner views TL1 profile
    const ag1Prof = await fetch(`${BASE_URL}/api/agents/${ag1.id}/profile`, { headers: tl1Auth }).then((r) => r.json());
    assert.equal(ag1Prof.member.id, ag1.id);
    assert.ok(ag1Prof.attendance.length >= 1);
    assert.ok(ag1Prof.visits.length >= 2);

    const tl1ForbiddenProf = await fetch(`${BASE_URL}/api/agents/${ag2.id}/profile`, { headers: tl1Auth });
    assert.equal(tl1ForbiddenProf.status, 403);

    const tl1Prof = await fetch(`${BASE_URL}/api/agents/${tl1.id}/profile`, { headers: ownerAuth }).then((r) => r.json());
    assert.equal(tl1Prof.member.role, 'tl');
    assert.equal(tl1Prof.team_members.length, 1);

    // 8. Delete RBAC checks: TL cannot delete cases or agents, Owner can delete Loan IDs, Agent IDs, and TL IDs
    const tlDelCaseAttempt = await fetch(`${BASE_URL}/api/cases/${c1.case.id}`, { method: 'DELETE', headers: tl1Auth });
    assert.equal(tlDelCaseAttempt.status, 403);

    const tlDelAgentAttempt = await fetch(`${BASE_URL}/api/agents/${ag1.id}`, { method: 'DELETE', headers: tl1Auth });
    assert.equal(tlDelAgentAttempt.status, 403);

    const ownerDelCase = await fetch(`${BASE_URL}/api/cases/${c2.case.id}`, { method: 'DELETE', headers: ownerAuth });
    assert.equal(ownerDelCase.status, 200);

    const ownerBulkDel = await fetch(`${BASE_URL}/api/cases/bulk-delete`, {
      method: 'POST',
      headers: { ...ownerAuth, 'Content-Type': 'application/json' },
      body: JSON.stringify({ case_ids: [c1.case.id] }),
    });
    assert.equal(ownerBulkDel.status, 200);
    assert.equal((await ownerBulkDel.json()).deletedCount, 1);

    const ownerDelAgent = await fetch(`${BASE_URL}/api/agents/${ag1.id}`, { method: 'DELETE', headers: ownerAuth });
    assert.equal(ownerDelAgent.status, 200);

    const ownerDelTl = await fetch(`${BASE_URL}/api/agents/${tl1.id}`, { method: 'DELETE', headers: ownerAuth });
    assert.equal(ownerDelTl.status, 200);

    console.log('ALL OWNER-TL-AGENT RBAC & E2E TESTS PASSED!');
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
