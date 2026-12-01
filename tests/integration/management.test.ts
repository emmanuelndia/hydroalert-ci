import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { buildApp } from "../../src/app.js";

const app = buildApp({ logger: false });

const TEST_POLYGON = {
  type: "Polygon",
  coordinates: [
    [
      [-3.99, 5.34],
      [-3.97, 5.34],
      [-3.97, 5.35],
      [-3.99, 5.35],
      [-3.99, 5.34],
    ],
  ],
};

let createdZoneId: string | null = null;
let createdSensorId: string | null = null;
const createdAlertIds: string[] = [];

before(async () => {
  await app.ready();
});

after(async () => {
  if (createdAlertIds.length > 0) {
    await app.prisma.alert.deleteMany({ where: { id: { in: createdAlertIds } } });
  }
  if (createdSensorId) {
    await app.prisma.sensor.deleteMany({ where: { id: createdSensorId } });
  }
  if (createdZoneId) {
    await app.prisma.zone.deleteMany({ where: { id: createdZoneId } });
  }
  await app.prisma.sensor.updateMany({
    where: { code: { startsWith: "CAP-COC-" } },
    data: { status: "ACTIF" },
  });
  await app.close();
});

async function loginAs(identifier: string) {
  const res = await app.inject({
    method: "POST",
    url: "/auth/login",
    payload: { identifier, password: "HydroAlert2026!" },
  });
  assert.equal(res.statusCode, 200);
  return res.json().accessToken as string;
}

test("management routes reject unauthenticated (401) and non-supervisor (403) callers", async () => {
  const noAuth = await app.inject({
    method: "POST",
    url: "/zones",
    payload: { name: "Zone Test", geometry: TEST_POLYGON },
  });
  assert.equal(noAuth.statusCode, 401);

  const agentToken = await loginAs("agent@hydroalert.local");
  const forbiddenZone = await app.inject({
    method: "POST",
    url: "/zones",
    headers: { authorization: `Bearer ${agentToken}` },
    payload: { name: "Zone Test", geometry: TEST_POLYGON },
  });
  assert.equal(forbiddenZone.statusCode, 403);

  const forbiddenAlert = await app.inject({
    method: "POST",
    url: "/alerts",
    headers: { authorization: `Bearer ${agentToken}` },
    payload: {
      zoneId: "10000000-0000-4000-8000-000000000001",
      level: "VIGILANCE",
      message: "Test",
    },
  });
  assert.equal(forbiddenAlert.statusCode, 403);
});

test("SUPERVISEUR can create/update zones, sensors (with one-time accessKey), and detect offline sensors", async () => {
  const supervisorToken = await loginAs("superviseur@hydroalert.local");
  const zoneName = `Zone Gestion ${Date.now()}`;

  // Geometrie hors Cote d'Ivoire refusee
  const invalidZone = await app.inject({
    method: "POST",
    url: "/zones",
    headers: { authorization: `Bearer ${supervisorToken}` },
    payload: {
      name: `${zoneName} Invalide`,
      geometry: {
        type: "Polygon",
        coordinates: [[[0, 0], [0.1, 0], [0.1, 0.1], [0, 0.1], [0, 0]]],
      },
    },
  });
  assert.equal(invalidZone.statusCode, 400);

  // Creation zone valide
  const zoneRes = await app.inject({
    method: "POST",
    url: "/zones",
    headers: { authorization: `Bearer ${supervisorToken}` },
    payload: { name: zoneName, description: "Zone test lot 6", geometry: TEST_POLYGON },
  });
  assert.equal(zoneRes.statusCode, 201);
  createdZoneId = zoneRes.json().id as string;

  // Creation capteur avec rattachement automatique a la zone via ST_Covers
  const sensorCode = `CAP-TST-${String(Date.now()).slice(-4)}`;
  const sensorRes = await app.inject({
    method: "POST",
    url: "/sensors",
    headers: { authorization: `Bearer ${supervisorToken}` },
    payload: {
      code: sensorCode,
      name: "Capteur test",
      type: "NIVEAU_EAU",
      latitude: 5.345,
      longitude: -3.98,
    },
  });
  assert.equal(sensorRes.statusCode, 201);
  const sensorBody = sensorRes.json();
  createdSensorId = sensorBody.id as string;
  assert.equal(sensorBody.zoneId, createdZoneId);
  assert.ok(sensorBody.accessKey.startsWith("ha_sensor_"));

  // GET /sensors/:id ne renvoie jamais la cle
  const getSensorRes = await app.inject({
    method: "GET",
    url: `/sensors/${createdSensorId}`,
  });
  assert.equal(getSensorRes.statusCode, 200);
  assert.equal("accessKey" in getSensorRes.json(), false);
  assert.equal("accessKeyHash" in getSensorRes.json(), false);

  // Rotation de cle
  const rotateRes = await app.inject({
    method: "POST",
    url: `/sensors/${createdSensorId}/rotate-key`,
    headers: { authorization: `Bearer ${supervisorToken}` },
  });
  assert.equal(rotateRes.statusCode, 200);
  assert.notEqual(rotateRes.json().accessKey, sensorBody.accessKey);

  // Detection hors ligne : vieillir last_communication en base puis appeler check-offline
  await app.prisma.sensor.update({
    where: { id: createdSensorId },
    data: { lastCommunication: new Date(Date.now() - 120 * 60_000) },
  });
  const offlineRes = await app.inject({
    method: "POST",
    url: "/sensors/check-offline",
    headers: { authorization: `Bearer ${supervisorToken}` },
  });
  assert.equal(offlineRes.statusCode, 200);
  assert.ok(
    offlineRes.json().sensors.some((s: { id: string }) => s.id === createdSensorId),
  );
});

test("SUPERVISEUR manages the full alert lifecycle (create, update, resolve, validate, cancel)", async () => {
  assert.ok(createdZoneId);
  const supervisorToken = await loginAs("superviseur@hydroalert.local");

  // Creation manuelle
  const createRes = await app.inject({
    method: "POST",
    url: "/alerts",
    headers: { authorization: `Bearer ${supervisorToken}` },
    payload: {
      zoneId: createdZoneId,
      level: "DANGER",
      message: "Montee des eaux signalee sur le secteur.",
    },
  });
  assert.equal(createRes.statusCode, 201);
  const alertId = createRes.json().id as string;
  createdAlertIds.push(alertId);
  assert.equal(createRes.json().status, "ACTIVE");

  // Conflit si une alerte ouverte existe deja sur la zone
  const duplicateRes = await app.inject({
    method: "POST",
    url: "/alerts",
    headers: { authorization: `Bearer ${supervisorToken}` },
    payload: {
      zoneId: createdZoneId,
      level: "EVACUATION",
      message: "Doublon",
    },
  });
  assert.equal(duplicateRes.statusCode, 409);

  // Modification
  const patchRes = await app.inject({
    method: "PATCH",
    url: `/alerts/${alertId}`,
    headers: { authorization: `Bearer ${supervisorToken}` },
    payload: { level: "EVACUATION", message: "Evacuation immediate." },
  });
  assert.equal(patchRes.statusCode, 200);
  assert.equal(patchRes.json().level, "EVACUATION");

  // Resolution
  const resolveRes = await app.inject({
    method: "POST",
    url: `/alerts/${alertId}/resolve`,
    headers: { authorization: `Bearer ${supervisorToken}` },
  });
  assert.equal(resolveRes.statusCode, 200);
  assert.equal(resolveRes.json().status, "RESOLUE");
  assert.ok(resolveRes.json().endsAt);

  // Modification refusee apres resolution
  const patchClosedRes = await app.inject({
    method: "PATCH",
    url: `/alerts/${alertId}`,
    headers: { authorization: `Bearer ${supervisorToken}` },
    payload: { message: "Trop tard" },
  });
  assert.equal(patchClosedRes.statusCode, 400);

  // Validation d'une alerte EN_ATTENTE_VALIDATION puis annulation
  const pendingAlert = await app.prisma.alert.create({
    data: {
      number: `ALR-TST-${Date.now()}`,
      zoneId: createdZoneId,
      level: "VIGILANCE",
      title: "Vigilance test",
      message: "En attente de validation",
      status: "EN_ATTENTE_VALIDATION",
      requiresValidation: true,
    },
  });
  createdAlertIds.push(pendingAlert.id);

  const validateRes = await app.inject({
    method: "POST",
    url: `/alerts/${pendingAlert.id}/validate`,
    headers: { authorization: `Bearer ${supervisorToken}` },
  });
  assert.equal(validateRes.statusCode, 200);
  assert.equal(validateRes.json().status, "ACTIVE");
  assert.ok(validateRes.json().validatedAt);

  const cancelRes = await app.inject({
    method: "POST",
    url: `/alerts/${pendingAlert.id}/cancel`,
    headers: { authorization: `Bearer ${supervisorToken}` },
  });
  assert.equal(cancelRes.statusCode, 200);
  assert.equal(cancelRes.json().status, "ANNULEE");
});
