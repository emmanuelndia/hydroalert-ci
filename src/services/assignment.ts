import type { PrismaClient, UserRole } from "@prisma/client";
import { forbidden, HttpError, notFound } from "../lib/http-errors.js";

/**
 * Trouve la plus petite zone active contenant le point (WGS 84), ou null s'il est hors zone.
 */
export async function findCoveringActiveZoneId(
  prisma: PrismaClient,
  latitude: number,
  longitude: number,
): Promise<string | null> {
  const [zone] = await prisma.$queryRaw<{ id: string }[]>`
    SELECT id::text AS id
    FROM zones
    WHERE is_active AND ST_Covers(geometry, ST_SetSRID(ST_MakePoint(${longitude}, ${latitude}), 4326))
    ORDER BY ST_Area(geometry) ASC
    LIMIT 1`;
  return zone?.id ?? null;
}

/**
 * Applique la regle d'assignation hybride (validee le 28/11/2026) :
 * - AGENT : peut s'auto-assigner un element libre ou mettre a jour un element qui lui est deja assigne.
 * - SUPERVISEUR / ADMINISTRATEUR : peut assigner ou reassigner a n'importe quel AGENT actif (ou desassigner).
 */
export async function resolveHybridAssignment(
  prisma: PrismaClient,
  actor: { id: string; role: UserRole },
  currentAssignedToUserId: string | null,
  requestedAssignedToUserId: string | null | undefined,
): Promise<string | null | undefined> {
  if (actor.role === "AGENT") {
    if (currentAssignedToUserId !== null && currentAssignedToUserId !== actor.id) {
      throw forbidden("Cet element est deja assigne a un autre agent");
    }
    if (requestedAssignedToUserId !== undefined && requestedAssignedToUserId !== actor.id) {
      throw forbidden("Un agent ne peut s'auto-assigner qu'a lui-meme");
    }
    return currentAssignedToUserId === null ? actor.id : undefined;
  }

  if (requestedAssignedToUserId === undefined) {
    return undefined;
  }
  if (requestedAssignedToUserId === null) {
    return null;
  }

  const target = await prisma.user.findUnique({
    where: { id: requestedAssignedToUserId },
    select: { id: true, role: true, isActive: true },
  });
  if (!target) throw notFound("Agent");
  if (target.role !== "AGENT" || !target.isActive) {
    throw new HttpError(400, "VALIDATION_ERROR", "La personne assignee doit etre un AGENT actif");
  }

  return target.id;
}
