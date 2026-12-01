import type { Prisma, PrismaClient } from "@prisma/client";
import type { z } from "zod";
import { conflict, HttpError, notFound } from "../lib/http-errors.js";
import { generateSensorAccessKey } from "../lib/sensor-key.js";
import { paginationMeta, toSkipTake } from "../schemas/common.js";
import type {
  createSensorBodySchema,
  listMeasurementsQuerySchema,
  listSensorsQuerySchema,
  updateSensorBodySchema,
} from "../schemas/domain.js";

// accessKeyHash n'est jamais selectionne : il ne doit pas sortir de la base.
const sensorSelect = {
  id: true,
  code: true,
  name: true,
  zoneId: true,
  type: true,
  status: true,
  batteryPct: true,
  lastCommunication: true,
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.SensorSelect;

type SensorRow = Prisma.SensorGetPayload<{ select: typeof sensorSelect }>;
type Coordinates = { id: string; latitude: number; longitude: number };

async function loadCoordinates(prisma: PrismaClient, ids: string[]) {
  if (ids.length === 0) return new Map<string, Coordinates>();
  const rows = await prisma.$queryRaw<Coordinates[]>`
    SELECT id::text AS id, ST_Y(position) AS latitude, ST_X(position) AS longitude
    FROM sensors WHERE id = ANY(${ids}::uuid[])`;
  return new Map(rows.map((row) => [row.id, row]));
}

function toSensor(sensor: SensorRow, coordinates: Coordinates | undefined) {
  if (!coordinates) throw new Error(`Missing position for sensor ${sensor.id}`);
  return {
    ...sensor,
    lastCommunication: sensor.lastCommunication?.toISOString() ?? null,
    latitude: coordinates.latitude,
    longitude: coordinates.longitude,
    createdAt: sensor.createdAt.toISOString(),
    updatedAt: sensor.updatedAt.toISOString(),
  };
}

export async function listSensors(
  prisma: PrismaClient,
  query: z.infer<typeof listSensorsQuerySchema>,
) {
  const where: Prisma.SensorWhereInput = {
    ...(query.zoneId && { zoneId: query.zoneId }),
    ...(query.status && { status: query.status }),
    ...(query.type && { type: query.type }),
  };
  const [sensors, total] = await prisma.$transaction([
    prisma.sensor.findMany({
      where,
      select: sensorSelect,
      orderBy: { code: "asc" },
      ...toSkipTake(query),
    }),
    prisma.sensor.count({ where }),
  ]);
  const coordinates = await loadCoordinates(prisma, sensors.map((s) => s.id));

  return {
    data: sensors.map((s) => toSensor(s, coordinates.get(s.id))),
    pagination: paginationMeta(query, total),
  };
}

export async function getSensor(prisma: PrismaClient, id: string) {
  const sensor = await prisma.sensor.findUnique({ where: { id }, select: sensorSelect });
  if (!sensor) throw notFound("Capteur");
  const coordinates = await loadCoordinates(prisma, [id]);
  return toSensor(sensor, coordinates.get(id));
}

export async function listSensorMeasurements(
  prisma: PrismaClient,
  sensorId: string,
  query: z.infer<typeof listMeasurementsQuerySchema>,
) {
  const sensor = await prisma.sensor.findUnique({ where: { id: sensorId }, select: { id: true } });
  if (!sensor) throw notFound("Capteur");

  const where: Prisma.MeasurementWhereInput = {
    sensorId,
    ...((query.from || query.to) && {
      measuredAt: {
        ...(query.from && { gte: query.from }),
        ...(query.to && { lte: query.to }),
      },
    }),
  };
  const [measurements, total] = await prisma.$transaction([
    prisma.measurement.findMany({
      where,
      orderBy: { measuredAt: "desc" },
      ...toSkipTake(query),
    }),
    prisma.measurement.count({ where }),
  ]);

  return {
    data: measurements.map((m) => ({
      id: m.id,
      sensorId: m.sensorId,
      measuredAt: m.measuredAt.toISOString(),
      receivedAt: m.receivedAt.toISOString(),
      waterLevelCm: m.waterLevelCm?.toNumber() ?? null,
      rainMm: m.rainMm?.toNumber() ?? null,
      flowRate: m.flowRate?.toNumber() ?? null,
      batteryPct: m.batteryPct,
    })),
    pagination: paginationMeta(query, total),
  };
}

export async function createSensor(
  prisma: PrismaClient,
  input: z.infer<typeof createSensorBodySchema>,
) {
  const existingCode = await prisma.sensor.findUnique({
    where: { code: input.code },
    select: { id: true },
  });
  if (existingCode) {
    throw conflict("Un capteur utilise deja ce code");
  }

  let resolvedZoneId = input.zoneId;
  if (resolvedZoneId) {
    const zone = await prisma.zone.findUnique({
      where: { id: resolvedZoneId },
      select: { id: true },
    });
    if (!zone) throw notFound("Zone");
  } else {
    const [coveringZone] = await prisma.$queryRaw<{ id: string }[]>`
      SELECT id::text AS id
      FROM zones
      WHERE is_active AND ST_Covers(geometry, ST_SetSRID(ST_MakePoint(${input.longitude}, ${input.latitude}), 4326))
      ORDER BY ST_Area(geometry) ASC
      LIMIT 1`;
    if (!coveringZone) {
      throw new HttpError(
        400,
        "VALIDATION_ERROR",
        "Aucune zone active ne couvre cette position ; renseignez zoneId ou verifiez les coordonnees",
      );
    }
    resolvedZoneId = coveringZone.id;
  }

  const { plainKey, hash } = generateSensorAccessKey();

  const [created] = await prisma.$queryRaw<{ id: string }[]>`
    INSERT INTO sensors (id, code, name, zone_id, position, type, access_key_hash, status, updated_at)
    VALUES (
      gen_random_uuid(),
      ${input.code},
      ${input.name ?? null},
      ${resolvedZoneId}::uuid,
      ST_SetSRID(ST_MakePoint(${input.longitude}, ${input.latitude}), 4326),
      ${input.type}::sensor_type,
      ${hash},
      ${input.status}::sensor_status,
      now()
    )
    RETURNING id::text AS id`;

  const sensor = await getSensor(prisma, created!.id);
  return { ...sensor, accessKey: plainKey };
}

export async function updateSensor(
  prisma: PrismaClient,
  id: string,
  input: z.infer<typeof updateSensorBodySchema>,
) {
  const existing = await prisma.sensor.findUnique({
    where: { id },
    select: { id: true },
  });
  if (!existing) throw notFound("Capteur");

  if (input.zoneId !== undefined) {
    const zone = await prisma.zone.findUnique({
      where: { id: input.zoneId },
      select: { id: true },
    });
    if (!zone) throw notFound("Zone");
  }

  if (
    input.name !== undefined ||
    input.zoneId !== undefined ||
    input.type !== undefined ||
    input.status !== undefined
  ) {
    await prisma.sensor.update({
      where: { id },
      data: {
        ...(input.name !== undefined && { name: input.name }),
        ...(input.zoneId !== undefined && { zoneId: input.zoneId }),
        ...(input.type !== undefined && { type: input.type }),
        ...(input.status !== undefined && { status: input.status }),
      },
    });
  }

  if (input.latitude !== undefined && input.longitude !== undefined) {
    await prisma.$executeRaw`
      UPDATE sensors
      SET position = ST_SetSRID(ST_MakePoint(${input.longitude}, ${input.latitude}), 4326),
          updated_at = now()
      WHERE id = ${id}::uuid`;
  }

  return getSensor(prisma, id);
}

export async function rotateSensorKey(prisma: PrismaClient, id: string) {
  const existing = await prisma.sensor.findUnique({
    where: { id },
    select: { id: true, code: true },
  });
  if (!existing) throw notFound("Capteur");

  const { plainKey, hash } = generateSensorAccessKey();
  await prisma.sensor.update({
    where: { id },
    data: { accessKeyHash: hash },
  });

  return {
    sensorId: existing.id,
    code: existing.code,
    accessKey: plainKey,
  };
}

export async function markOfflineSensors(
  prisma: PrismaClient,
  thresholdMinutes: number,
  now = new Date(),
) {
  const cutoff = new Date(now.getTime() - thresholdMinutes * 60_000);
  const rows = await prisma.$queryRaw<{ id: string; code: string }[]>`
    UPDATE sensors
    SET status = 'HORS_LIGNE'::sensor_status,
        updated_at = now()
    WHERE status = 'ACTIF'::sensor_status
      AND COALESCE(last_communication, created_at) < ${cutoff}
    RETURNING id::text AS id, code`;

  return {
    thresholdMinutes,
    markedOfflineCount: rows.length,
    sensors: rows,
  };
}
