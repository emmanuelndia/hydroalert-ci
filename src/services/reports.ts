import { Prisma, type PrismaClient, type UserRole } from "@prisma/client";
import type { z } from "zod";
import { conflict, notFound } from "../lib/http-errors.js";
import { paginationMeta, toSkipTake } from "../schemas/common.js";
import type {
  createReportBodySchema,
  listReportsQuerySchema,
  updateReportBodySchema,
} from "../schemas/reports-sos.js";
import { findCoveringActiveZoneId, resolveHybridAssignment } from "./assignment.js";

type Coordinates = { id: string; latitude: number; longitude: number };

const reportSelect = {
  id: true,
  userId: true,
  zoneId: true,
  type: true,
  description: true,
  photoUrl: true,
  status: true,
  assignedToUserId: true,
  createdAt: true,
  updatedAt: true,
  _count: { select: { confirmations: true } },
} satisfies Prisma.ReportSelect;

type ReportRow = Prisma.ReportGetPayload<{ select: typeof reportSelect }>;

async function loadReportCoordinates(prisma: PrismaClient, ids: string[]) {
  if (ids.length === 0) return new Map<string, Coordinates>();
  const rows = await prisma.$queryRaw<Coordinates[]>`
    SELECT id::text AS id, ST_Y(position) AS latitude, ST_X(position) AS longitude
    FROM reports WHERE id = ANY(${ids}::uuid[])`;
  return new Map(rows.map((row) => [row.id, row]));
}

function toReport(row: ReportRow, coordinates: Coordinates | undefined) {
  if (!coordinates) throw new Error(`Missing position for report ${row.id}`);
  return {
    id: row.id,
    userId: row.userId,
    zoneId: row.zoneId,
    type: row.type,
    description: row.description,
    latitude: coordinates.latitude,
    longitude: coordinates.longitude,
    photoUrl: row.photoUrl,
    status: row.status,
    assignedToUserId: row.assignedToUserId,
    confirmationsCount: row._count.confirmations,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export async function listReports(
  prisma: PrismaClient,
  query: z.infer<typeof listReportsQuerySchema>,
) {
  const where: Prisma.ReportWhereInput = {
    ...(query.zoneId && { zoneId: query.zoneId }),
    ...(query.type && { type: query.type }),
    ...(query.status && { status: query.status }),
    ...(query.assignedToUserId && { assignedToUserId: query.assignedToUserId }),
  };

  const [rows, total] = await prisma.$transaction([
    prisma.report.findMany({
      where,
      select: reportSelect,
      orderBy: [{ createdAt: "desc" }, { id: "asc" }],
      ...toSkipTake(query),
    }),
    prisma.report.count({ where }),
  ]);

  const coords = await loadReportCoordinates(prisma, rows.map((r) => r.id));
  return {
    data: rows.map((row) => toReport(row, coords.get(row.id))),
    pagination: paginationMeta(query, total),
  };
}

export async function getReport(prisma: PrismaClient, id: string) {
  const row = await prisma.report.findUnique({ where: { id }, select: reportSelect });
  if (!row) throw notFound("Signalement");
  const coords = await loadReportCoordinates(prisma, [id]);
  return toReport(row, coords.get(id));
}

export async function createReport(
  prisma: PrismaClient,
  userId: string,
  input: z.infer<typeof createReportBodySchema>,
) {
  const zoneId = await findCoveringActiveZoneId(prisma, input.latitude, input.longitude);

  const [created] = await prisma.$queryRaw<{ id: string }[]>`
    INSERT INTO reports (id, user_id, zone_id, type, description, position, photo_url, status, updated_at)
    VALUES (
      gen_random_uuid(),
      ${userId}::uuid,
      ${zoneId}::uuid,
      ${input.type}::report_type,
      ${input.description ?? null},
      ST_SetSRID(ST_MakePoint(${input.longitude}, ${input.latitude}), 4326),
      ${input.photoUrl ?? null},
      'RECU'::report_status,
      now()
    )
    RETURNING id::text AS id`;

  return getReport(prisma, created!.id);
}

export async function updateReport(
  prisma: PrismaClient,
  actor: { id: string; role: UserRole },
  reportId: string,
  input: z.infer<typeof updateReportBodySchema>,
) {
  const existing = await prisma.report.findUnique({
    where: { id: reportId },
    select: { id: true, assignedToUserId: true },
  });
  if (!existing) throw notFound("Signalement");

  const nextAssignedTo = await resolveHybridAssignment(
    prisma,
    actor,
    existing.assignedToUserId,
    input.assignedToUserId,
  );

  await prisma.report.update({
    where: { id: reportId },
    data: {
      ...(input.status !== undefined && { status: input.status }),
      ...(nextAssignedTo !== undefined && { assignedToUserId: nextAssignedTo }),
    },
  });

  return getReport(prisma, reportId);
}

export async function confirmReport(prisma: PrismaClient, reportId: string, userId: string) {
  const existing = await prisma.report.findUnique({
    where: { id: reportId },
    select: { id: true },
  });
  if (!existing) throw notFound("Signalement");

  try {
    const confirmation = await prisma.reportConfirmation.create({
      data: { reportId, userId },
    });
    const confirmationsCount = await prisma.reportConfirmation.count({
      where: { reportId },
    });

    return {
      reportId,
      userId,
      confirmationsCount,
      createdAt: confirmation.createdAt.toISOString(),
    };
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      throw conflict("Vous avez deja confirme ce signalement");
    }
    throw error;
  }
}
