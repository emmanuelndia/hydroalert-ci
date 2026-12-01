import type { Alert, Prisma, PrismaClient } from "@prisma/client";
import type { z } from "zod";
import { conflict, HttpError, notFound } from "../lib/http-errors.js";
import { paginationMeta, toSkipTake } from "../schemas/common.js";
import type {
  createAlertBodySchema,
  listAlertsQuerySchema,
  updateAlertBodySchema,
} from "../schemas/domain.js";
import { alertContent, alertNumber, OPEN_ALERT_STATUSES } from "./alerting.js";

function toAlert(alert: Alert) {
  return {
    id: alert.id,
    number: alert.number,
    zoneId: alert.zoneId,
    predictionId: alert.predictionId,
    level: alert.level,
    title: alert.title,
    message: alert.message,
    status: alert.status,
    requiresValidation: alert.requiresValidation,
    validatedAt: alert.validatedAt?.toISOString() ?? null,
    startsAt: alert.startsAt.toISOString(),
    endsAt: alert.endsAt?.toISOString() ?? null,
    createdAt: alert.createdAt.toISOString(),
    updatedAt: alert.updatedAt.toISOString(),
  };
}

export async function listAlerts(
  prisma: PrismaClient,
  query: z.infer<typeof listAlertsQuerySchema>,
) {
  const where: Prisma.AlertWhereInput = {
    ...(query.zoneId && { zoneId: query.zoneId }),
    ...(query.status && { status: query.status }),
    ...(query.level && { level: query.level }),
  };
  const [alerts, total] = await prisma.$transaction([
    prisma.alert.findMany({ where, orderBy: { startsAt: "desc" }, ...toSkipTake(query) }),
    prisma.alert.count({ where }),
  ]);

  return { data: alerts.map(toAlert), pagination: paginationMeta(query, total) };
}

export async function getAlert(prisma: PrismaClient, id: string) {
  const alert = await prisma.alert.findUnique({ where: { id } });
  if (!alert) throw notFound("Alerte");
  return toAlert(alert);
}

export async function createManualAlert(
  prisma: PrismaClient,
  userId: string,
  input: z.infer<typeof createAlertBodySchema>,
) {
  const now = new Date();
  const created = await prisma.$transaction(async (tx) => {
    const [zone] = await tx.$queryRaw<{ id: string; name: string; isActive: boolean }[]>`
      SELECT id::text AS id, name, is_active AS "isActive"
      FROM zones WHERE id = ${input.zoneId}::uuid FOR UPDATE`;

    if (!zone) throw notFound("Zone");
    if (!zone.isActive) {
      throw new HttpError(400, "INVALID_STATE", "Impossible de creer une alerte sur une zone inactive");
    }

    const open = await tx.alert.findFirst({
      where: { zoneId: input.zoneId, status: { in: OPEN_ALERT_STATUSES } },
      select: { id: true },
    });
    if (open) {
      throw conflict("Une alerte est deja ouverte pour cette zone ; modifiez-la ou cloturez-la d'abord");
    }

    return tx.alert.create({
      data: {
        number: alertNumber(now),
        zoneId: input.zoneId,
        createdByUserId: userId,
        level: input.level,
        title: input.title ?? alertContent(input.level, zone.name).title,
        message: input.message,
        status: "ACTIVE",
        requiresValidation: false,
        startsAt: input.startsAt ?? now,
      },
    });
  });

  return toAlert(created);
}

export async function validateAlert(prisma: PrismaClient, alertId: string, userId: string) {
  const existing = await prisma.alert.findUnique({ where: { id: alertId } });
  if (!existing) throw notFound("Alerte");
  if (existing.status !== "EN_ATTENTE_VALIDATION") {
    throw new HttpError(400, "INVALID_STATE", "Seule une alerte en attente de validation peut etre validee");
  }

  const updated = await prisma.alert.update({
    where: { id: alertId },
    data: {
      status: "ACTIVE",
      validatedByUserId: userId,
      validatedAt: new Date(),
    },
  });
  return toAlert(updated);
}

export async function updateAlert(
  prisma: PrismaClient,
  alertId: string,
  input: z.infer<typeof updateAlertBodySchema>,
) {
  const existing = await prisma.alert.findUnique({ where: { id: alertId } });
  if (!existing) throw notFound("Alerte");
  if (!OPEN_ALERT_STATUSES.includes(existing.status)) {
    throw new HttpError(400, "INVALID_STATE", "Une alerte resolue ou annulee ne peut plus etre modifiee");
  }

  const updated = await prisma.alert.update({
    where: { id: alertId },
    data: {
      ...(input.level !== undefined && { level: input.level }),
      ...(input.title !== undefined && { title: input.title }),
      ...(input.message !== undefined && { message: input.message }),
    },
  });
  return toAlert(updated);
}

export async function resolveAlert(prisma: PrismaClient, alertId: string) {
  const existing = await prisma.alert.findUnique({ where: { id: alertId } });
  if (!existing) throw notFound("Alerte");
  if (existing.status !== "ACTIVE") {
    throw new HttpError(400, "INVALID_STATE", "Seule une alerte active peut etre resolue");
  }

  const now = new Date();
  const endsAt = existing.startsAt > now ? existing.startsAt : now;
  const updated = await prisma.alert.update({
    where: { id: alertId },
    data: { status: "RESOLUE", endsAt },
  });
  return toAlert(updated);
}

export async function cancelAlert(prisma: PrismaClient, alertId: string) {
  const existing = await prisma.alert.findUnique({ where: { id: alertId } });
  if (!existing) throw notFound("Alerte");
  if (!OPEN_ALERT_STATUSES.includes(existing.status)) {
    throw new HttpError(400, "INVALID_STATE", "Seule une alerte ouverte peut etre annulee");
  }

  const now = new Date();
  const endsAt = existing.startsAt > now ? existing.startsAt : now;
  const updated = await prisma.alert.update({
    where: { id: alertId },
    data: { status: "ANNULEE", endsAt },
  });
  return toAlert(updated);
}
