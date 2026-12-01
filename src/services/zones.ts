import type { PrismaClient } from "@prisma/client";
import type { z } from "zod";
import { conflict, HttpError, notFound } from "../lib/http-errors.js";
import { paginationMeta, toSkipTake } from "../schemas/common.js";
import type {
  createZoneBodySchema,
  listZonesQuerySchema,
  updateZoneBodySchema,
} from "../schemas/domain.js";
import {
  extractZoneGeometry,
  reassignSensorZones,
  validateZoneGeometry,
  ZoneGeometryError,
} from "./geo.js";

const zoneSelect = {
  id: true,
  name: true,
  description: true,
  isActive: true,
  createdAt: true,
  updatedAt: true,
} as const;

type ZoneRow = {
  id: string;
  name: string;
  description: string | null;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
};

function toZoneSummary(zone: ZoneRow) {
  return {
    ...zone,
    createdAt: zone.createdAt.toISOString(),
    updatedAt: zone.updatedAt.toISOString(),
  };
}

async function parseAndValidateGeometry(prisma: PrismaClient, rawGeometry: unknown) {
  try {
    const geometry = extractZoneGeometry(rawGeometry);
    await validateZoneGeometry(prisma, geometry);
    return geometry;
  } catch (error) {
    if (error instanceof ZoneGeometryError) {
      throw new HttpError(400, "VALIDATION_ERROR", error.message, { reason: error.code });
    }
    throw error;
  }
}

export async function listZones(
  prisma: PrismaClient,
  query: z.infer<typeof listZonesQuerySchema>,
) {
  const where = query.isActive === undefined ? {} : { isActive: query.isActive };
  const [zones, total] = await prisma.$transaction([
    prisma.zone.findMany({
      where,
      select: zoneSelect,
      orderBy: { name: "asc" },
      ...toSkipTake(query),
    }),
    prisma.zone.count({ where }),
  ]);

  return { data: zones.map(toZoneSummary), pagination: paginationMeta(query, total) };
}

export async function getZone(prisma: PrismaClient, id: string) {
  const zone = await prisma.zone.findUnique({
    where: { id },
    select: { ...zoneSelect, _count: { select: { sensors: true } } },
  });
  if (!zone) throw notFound("Zone");

  const [row] = await prisma.$queryRaw<{ geometry: string }[]>`
    SELECT ST_AsGeoJSON(geometry)::text AS geometry FROM zones WHERE id = ${id}::uuid`;
  if (!row) throw notFound("Zone");

  const { _count, ...rest } = zone;
  return {
    ...toZoneSummary(rest),
    geometry: JSON.parse(row.geometry) as { type: string; coordinates: unknown[] },
    sensorCount: _count.sensors,
  };
}

export async function createZone(
  prisma: PrismaClient,
  input: z.infer<typeof createZoneBodySchema>,
) {
  const existing = await prisma.zone.findFirst({
    where: { name: input.name },
    select: { id: true },
  });
  if (existing) {
    throw conflict("Une zone porte deja ce nom");
  }

  const geometry = await parseAndValidateGeometry(prisma, input.geometry);
  const geojson = JSON.stringify(geometry);

  const [created] = await prisma.$queryRaw<{ id: string }[]>`
    INSERT INTO zones (id, name, description, geometry, is_active, updated_at)
    VALUES (
      gen_random_uuid(),
      ${input.name},
      ${input.description ?? null},
      ST_Multi(ST_SetSRID(ST_GeomFromGeoJSON(${geojson}), 4326)),
      ${input.isActive},
      now()
    )
    RETURNING id::text AS id`;

  if (input.isActive) {
    await reassignSensorZones(prisma);
  }

  return getZone(prisma, created!.id);
}

export async function updateZone(
  prisma: PrismaClient,
  id: string,
  input: z.infer<typeof updateZoneBodySchema>,
) {
  const existing = await prisma.zone.findUnique({
    where: { id },
    select: { id: true, name: true },
  });
  if (!existing) throw notFound("Zone");

  if (input.name !== undefined && input.name !== existing.name) {
    const duplicate = await prisma.zone.findFirst({
      where: { name: input.name, NOT: { id } },
      select: { id: true },
    });
    if (duplicate) {
      throw conflict("Une zone porte deja ce nom");
    }
  }

  let geojson: string | null = null;
  if (input.geometry !== undefined) {
    const geometry = await parseAndValidateGeometry(prisma, input.geometry);
    geojson = JSON.stringify(geometry);
  }

  if (
    input.name !== undefined ||
    input.description !== undefined ||
    input.isActive !== undefined
  ) {
    await prisma.zone.update({
      where: { id },
      data: {
        ...(input.name !== undefined && { name: input.name }),
        ...(input.description !== undefined && { description: input.description }),
        ...(input.isActive !== undefined && { isActive: input.isActive }),
      },
    });
  }

  if (geojson !== null) {
    await prisma.$executeRaw`
      UPDATE zones
      SET geometry = ST_Multi(ST_SetSRID(ST_GeomFromGeoJSON(${geojson}), 4326)),
          updated_at = now()
      WHERE id = ${id}::uuid`;
  }

  if (geojson !== null || input.isActive !== undefined) {
    await reassignSensorZones(prisma);
  }

  return getZone(prisma, id);
}
