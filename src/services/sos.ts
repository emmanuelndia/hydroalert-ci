import type { Prisma, PrismaClient, UserRole } from "@prisma/client";
import type { z } from "zod";
import { notFound } from "../lib/http-errors.js";
import { paginationMeta, toSkipTake } from "../schemas/common.js";
import type {
  createSosBodySchema,
  listSosQuerySchema,
  updateSosBodySchema,
} from "../schemas/reports-sos.js";
import { findCoveringActiveZoneId, resolveHybridAssignment } from "./assignment.js";

type Coordinates = { id: string; latitude: number; longitude: number };

const sosSelect = {
  id: true,
  userId: true,
  zoneId: true,
  description: true,
  status: true,
  assignedToUserId: true,
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.SosRequestSelect;

type SosRow = Prisma.SosRequestGetPayload<{ select: typeof sosSelect }>;

async function loadSosCoordinates(prisma: PrismaClient, ids: string[]) {
  if (ids.length === 0) return new Map<string, Coordinates>();
  const rows = await prisma.$queryRaw<Coordinates[]>`
    SELECT id::text AS id, ST_Y(position) AS latitude, ST_X(position) AS longitude
    FROM sos_requests WHERE id = ANY(${ids}::uuid[])`;
  return new Map(rows.map((row) => [row.id, row]));
}

function toSos(row: SosRow, coordinates: Coordinates | undefined) {
  if (!coordinates) throw new Error(`Missing position for sos ${row.id}`);
  return {
    id: row.id,
    userId: row.userId,
    zoneId: row.zoneId,
    latitude: coordinates.latitude,
    longitude: coordinates.longitude,
    description: row.description,
    status: row.status,
    assignedToUserId: row.assignedToUserId,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export async function listSosRequests(
  prisma: PrismaClient,
  query: z.infer<typeof listSosQuerySchema>,
  fixedUserId?: string,
) {
  const where: Prisma.SosRequestWhereInput = {
    ...(fixedUserId && { userId: fixedUserId }),
    ...(query.zoneId && { zoneId: query.zoneId }),
    ...(query.status && { status: query.status }),
    ...(query.assignedToUserId && { assignedToUserId: query.assignedToUserId }),
  };

  const [rows, total] = await prisma.$transaction([
    prisma.sosRequest.findMany({
      where,
      select: sosSelect,
      orderBy: [{ createdAt: "desc" }, { id: "asc" }],
      ...toSkipTake(query),
    }),
    prisma.sosRequest.count({ where }),
  ]);

  const coords = await loadSosCoordinates(prisma, rows.map((r) => r.id));
  return {
    data: rows.map((row) => toSos(row, coords.get(row.id))),
    pagination: paginationMeta(query, total),
  };
}

export async function getSosRequest(prisma: PrismaClient, id: string) {
  const row = await prisma.sosRequest.findUnique({ where: { id }, select: sosSelect });
  if (!row) throw notFound("Demande SOS");
  const coords = await loadSosCoordinates(prisma, [id]);
  return toSos(row, coords.get(id));
}

export async function createSosRequest(
  prisma: PrismaClient,
  userId: string,
  input: z.infer<typeof createSosBodySchema>,
) {
  const zoneId = await findCoveringActiveZoneId(prisma, input.latitude, input.longitude);

  const [created] = await prisma.$queryRaw<{ id: string }[]>`
    INSERT INTO sos_requests (id, user_id, zone_id, description, position, status, updated_at)
    VALUES (
      gen_random_uuid(),
      ${userId}::uuid,
      ${zoneId}::uuid,
      ${input.description ?? null},
      ST_SetSRID(ST_MakePoint(${input.longitude}, ${input.latitude}), 4326),
      'RECUE'::sos_status,
      now()
    )
    RETURNING id::text AS id`;

  return getSosRequest(prisma, created!.id);
}

export async function updateSosRequest(
  prisma: PrismaClient,
  actor: { id: string; role: UserRole },
  sosId: string,
  input: z.infer<typeof updateSosBodySchema>,
) {
  const existing = await prisma.sosRequest.findUnique({
    where: { id: sosId },
    select: { id: true, assignedToUserId: true },
  });
  if (!existing) throw notFound("Demande SOS");

  const nextAssignedTo = await resolveHybridAssignment(
    prisma,
    actor,
    existing.assignedToUserId,
    input.assignedToUserId,
  );

  await prisma.sosRequest.update({
    where: { id: sosId },
    data: {
      ...(input.status !== undefined && { status: input.status }),
      ...(nextAssignedTo !== undefined && { assignedToUserId: nextAssignedTo }),
    },
  });

  return getSosRequest(prisma, sosId);
}
