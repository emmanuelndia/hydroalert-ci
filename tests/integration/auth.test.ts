import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { buildApp } from "../../src/app.js";

const app = buildApp({ logger: false });

before(async () => {
  await app.ready();
});

after(async () => {
  await app.prisma.user.deleteMany({
    where: {
      OR: [
        { email: { endsWith: "@auth-test.local" } },
        { phone: { startsWith: "+2250999" } },
      ],
    },
  });
  await app.close();
});

async function loginAs(identifier: string, password = "HydroAlert2026!") {
  const res = await app.inject({
    method: "POST",
    url: "/auth/login",
    payload: { identifier, password },
  });
  assert.equal(res.statusCode, 200);
  return res.json().accessToken as string;
}

test("POST /auth/register creates a CITOYEN account and allows login by email, phone, or username", async () => {
  const unique = Date.now();
  const email = `citoyen.${unique}@auth-test.local`;
  const phone = `+2250999${String(unique).slice(-6)}`;
  const username = `cit_${unique}`;

  const register = await app.inject({
    method: "POST",
    url: "/auth/register",
    payload: {
      fullName: "Koffi Jean",
      username,
      email,
      phone,
      password: "Password123!",
    },
  });

  assert.equal(register.statusCode, 201);
  const regBody = register.json();
  assert.equal(regBody.user.role, "CITOYEN");
  assert.equal(regBody.user.isActive, true);
  assert.equal(regBody.user.agentRequestStatus, "NONE");
  assert.equal("passwordHash" in regBody.user, false);

  for (const identifier of [email, phone, username]) {
    const login = await app.inject({
      method: "POST",
      url: "/auth/login",
      payload: { identifier, password: "Password123!" },
    });
    assert.equal(login.statusCode, 200, `login failed for ${identifier}`);
    const loginBody = login.json();
    assert.ok(loginBody.accessToken);
    assert.equal(loginBody.tokenType, "Bearer");
    assert.equal("passwordHash" in loginBody.user, false);
  }

  // Doublon rejete avec 409 CONFLICT
  const duplicate = await app.inject({
    method: "POST",
    url: "/auth/register",
    payload: { email, password: "Password123!" },
  });
  assert.equal(duplicate.statusCode, 409);
  assert.equal(duplicate.json().error.code, "CONFLICT");
});

test("POST /auth/register requires email or phone", async () => {
  const res = await app.inject({
    method: "POST",
    url: "/auth/register",
    payload: { username: "only_user", password: "Password123!" },
  });
  assert.equal(res.statusCode, 400);
  assert.equal(res.json().error.code, "VALIDATION_ERROR");
});

test("AGENT registration stays pending until approved by ADMINISTRATEUR", async () => {
  const unique = Date.now() + 1;
  const email = `agent.${unique}@auth-test.local`;

  const register = await app.inject({
    method: "POST",
    url: "/auth/register",
    payload: {
      fullName: "Agent Candidat",
      email,
      password: "Password123!",
      accountType: "AGENT",
    },
  });
  assert.equal(register.statusCode, 201);
  const userId = register.json().user.id as string;
  assert.equal(register.json().user.role, "AGENT");
  assert.equal(register.json().user.isActive, false);
  assert.equal(register.json().user.agentRequestStatus, "PENDING");

  // Connexion refusee tant que non validee
  const pendingLogin = await app.inject({
    method: "POST",
    url: "/auth/login",
    payload: { identifier: email, password: "Password123!" },
  });
  assert.equal(pendingLogin.statusCode, 403);
  assert.equal(pendingLogin.json().error.code, "ACCOUNT_PENDING");

  // Un CITOYEN ou SUPERVISEUR ne peut pas approuver
  const citizenToken = await loginAs("citoyen@hydroalert.local");
  const forbiddenApprove = await app.inject({
    method: "POST",
    url: `/users/${userId}/approve-agent`,
    headers: { authorization: `Bearer ${citizenToken}` },
  });
  assert.equal(forbiddenApprove.statusCode, 403);

  // L'ADMINISTRATEUR approuve la demande
  const adminToken = await loginAs("admin@hydroalert.local");
  const approve = await app.inject({
    method: "POST",
    url: `/users/${userId}/approve-agent`,
    headers: { authorization: `Bearer ${adminToken}` },
  });
  assert.equal(approve.statusCode, 200);
  assert.equal(approve.json().isActive, true);
  assert.equal(approve.json().agentRequestStatus, "APPROVED");

  // L'agent peut maintenant se connecter
  const approvedLogin = await app.inject({
    method: "POST",
    url: "/auth/login",
    payload: { identifier: email, password: "Password123!" },
  });
  assert.equal(approvedLogin.statusCode, 200);
});

test("/me and /users enforce authentication and role permissions", async () => {
  const noAuth = await app.inject({ method: "GET", url: "/me" });
  assert.equal(noAuth.statusCode, 401);

  const supervisorToken = await loginAs("superviseur@hydroalert.local");
  const meRes = await app.inject({
    method: "GET",
    url: "/me",
    headers: { authorization: `Bearer ${supervisorToken}` },
  });
  assert.equal(meRes.statusCode, 200);
  assert.equal(meRes.json().role, "SUPERVISEUR");

  const usersAsSupervisor = await app.inject({
    method: "GET",
    url: "/users",
    headers: { authorization: `Bearer ${supervisorToken}` },
  });
  assert.equal(usersAsSupervisor.statusCode, 403);

  const adminToken = await loginAs("admin@hydroalert.local");
  const usersAsAdmin = await app.inject({
    method: "GET",
    url: "/users?pageSize=10",
    headers: { authorization: `Bearer ${adminToken}` },
  });
  assert.equal(usersAsAdmin.statusCode, 200);
  assert.ok(usersAsAdmin.json().data.length >= 4);
});
