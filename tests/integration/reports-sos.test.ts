import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { buildApp } from "../../src/app.js";

const app = buildApp({ logger: false });

const createdReportIds: string[] = [];
const createdSosIds: string[] = [];

before(async () => {
  await app.ready();
});

after(async () => {
  if (createdReportIds.length > 0) {
    await app.prisma.report.deleteMany({ where: { id: { in: createdReportIds } } });
  }
  if (createdSosIds.length > 0) {
    await app.prisma.sosRequest.deleteMany({ where: { id: { in: createdSosIds } } });
  }
  await app.close();
});

async function loginAs(identifier: string) {
  const res = await app.inject({
    method: "POST",
    url: "/auth/login",
    payload: { identifier, password: "HydroAlert2026!" },
  });
  assert.equal(res.statusCode, 200);
  return {
    token: res.json().accessToken as string,
    userId: res.json().user.id as string,
  };
}

test("citizen can create a report (auto-linked to PostGIS zone) and confirm it once", async () => {
  const citizen = await loginAs("citoyen@hydroalert.local");
  const supervisor = await loginAs("superviseur@hydroalert.local");

  const unauth = await app.inject({
    method: "POST",
    url: "/reports",
    payload: { type: "CANIVEAU_BOUCHE", latitude: 5.362, longitude: -3.952 },
  });
  assert.equal(unauth.statusCode, 401);

  const createRes = await app.inject({
    method: "POST",
    url: "/reports",
    headers: { authorization: `Bearer ${citizen.token}` },
    payload: {
      type: "ROUTE_INONDEE",
      latitude: 5.362,
      longitude: -3.952,
      description: "Eau sur la chaussee",
      photoUrl: "/uploads/test-inondation.jpg",
    },
  });
  assert.equal(createRes.statusCode, 201);
  const report = createRes.json();
  createdReportIds.push(report.id);
  assert.equal(report.status, "RECU");
  assert.equal(report.zoneId, "10000000-0000-4000-8000-000000000001");
  assert.equal(report.confirmationsCount, 0);

  // Confirmation citoyenne
  const confirm1 = await app.inject({
    method: "POST",
    url: `/reports/${report.id}/confirmations`,
    headers: { authorization: `Bearer ${supervisor.token}` },
  });
  assert.equal(confirm1.statusCode, 201);
  assert.equal(confirm1.json().confirmationsCount, 1);

  // Doublon refuse avec 409
  const confirmDup = await app.inject({
    method: "POST",
    url: `/reports/${report.id}/confirmations`,
    headers: { authorization: `Bearer ${supervisor.token}` },
  });
  assert.equal(confirmDup.statusCode, 409);
});

test("hybrid assignment works for reports (AGENT self-assigns, SUPERVISEUR reassigns)", async () => {
  const citizen = await loginAs("citoyen@hydroalert.local");
  const agent = await loginAs("agent@hydroalert.local");
  const supervisor = await loginAs("superviseur@hydroalert.local");

  const createRes = await app.inject({
    method: "POST",
    url: "/reports",
    headers: { authorization: `Bearer ${citizen.token}` },
    payload: { type: "CANIVEAU_BOUCHE", latitude: 5.362, longitude: -3.952 },
  });
  assert.equal(createRes.statusCode, 201);
  const reportId = createRes.json().id as string;
  createdReportIds.push(reportId);

  // Un CITOYEN ne peut pas traiter un signalement
  const citizenPatch = await app.inject({
    method: "PATCH",
    url: `/reports/${reportId}`,
    headers: { authorization: `Bearer ${citizen.token}` },
    payload: { status: "EN_COURS" },
  });
  assert.equal(citizenPatch.statusCode, 403);

  // Un AGENT ne peut pas assigner quelqu'un d'autre
  const invalidAgentAssign = await app.inject({
    method: "PATCH",
    url: `/reports/${reportId}`,
    headers: { authorization: `Bearer ${agent.token}` },
    payload: { assignedToUserId: supervisor.userId },
  });
  assert.equal(invalidAgentAssign.statusCode, 403);

  // L'AGENT s'auto-assigne en passant EN_COURS
  const selfAssign = await app.inject({
    method: "PATCH",
    url: `/reports/${reportId}`,
    headers: { authorization: `Bearer ${agent.token}` },
    payload: { status: "EN_COURS" },
  });
  assert.equal(selfAssign.statusCode, 200);
  assert.equal(selfAssign.json().assignedToUserId, agent.userId);
  assert.equal(selfAssign.json().status, "EN_COURS");

  // Le SUPERVISEUR peut desassigner et cloturer RESOLU
  const supervisorResolve = await app.inject({
    method: "PATCH",
    url: `/reports/${reportId}`,
    headers: { authorization: `Bearer ${supervisor.token}` },
    payload: { status: "RESOLU", assignedToUserId: agent.userId },
  });
  assert.equal(supervisorResolve.statusCode, 200);
  assert.equal(supervisorResolve.json().status, "RESOLU");
});

test("SOS requests protect positions from citizens while allowing /sos/me and responder processing", async () => {
  const citizen = await loginAs("citoyen@hydroalert.local");
  const agent = await loginAs("agent@hydroalert.local");

  const createSos = await app.inject({
    method: "POST",
    url: "/sos",
    headers: { authorization: `Bearer ${citizen.token}` },
    payload: {
      latitude: 5.361,
      longitude: -3.953,
      description: "Eau dans la maison",
    },
  });
  assert.equal(createSos.statusCode, 201);
  const sosId = createSos.json().id as string;
  createdSosIds.push(sosId);
  assert.equal(createSos.json().status, "RECUE");

  // Le citoyen peut consulter ses propres SOS
  const mySos = await app.inject({
    method: "GET",
    url: "/sos/me",
    headers: { authorization: `Bearer ${citizen.token}` },
  });
  assert.equal(mySos.statusCode, 200);
  assert.ok(mySos.json().data.some((s: { id: string }) => s.id === sosId));

  // Le citoyen NE PEUT PAS consulter la liste globale ni le detail global
  const globalAsCitizen = await app.inject({
    method: "GET",
    url: "/sos",
    headers: { authorization: `Bearer ${citizen.token}` },
  });
  assert.equal(globalAsCitizen.statusCode, 403);

  // L'AGENT peut consulter et prendre en charge le SOS
  const globalAsAgent = await app.inject({
    method: "GET",
    url: `/sos/${sosId}`,
    headers: { authorization: `Bearer ${agent.token}` },
  });
  assert.equal(globalAsAgent.statusCode, 200);

  const takeSos = await app.inject({
    method: "PATCH",
    url: `/sos/${sosId}`,
    headers: { authorization: `Bearer ${agent.token}` },
    payload: { status: "RESOLUE" },
  });
  assert.equal(takeSos.statusCode, 200);
  assert.equal(takeSos.json().assignedToUserId, agent.userId);
  assert.equal(takeSos.json().status, "RESOLUE");
});
