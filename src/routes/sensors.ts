import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { loadConfig } from "../config.js";
import { requireRole } from "../plugins/auth.js";
import { errorResponseSchema, idParamsSchema, paginatedSchema } from "../schemas/common.js";
import {
  checkOfflineResponseSchema,
  createSensorBodySchema,
  listMeasurementsQuerySchema,
  listSensorsQuerySchema,
  measurementSchema,
  rotateSensorKeyResponseSchema,
  sensorCreatedResponseSchema,
  sensorSchema,
  updateSensorBodySchema,
} from "../schemas/domain.js";
import {
  createSensor,
  getSensor,
  listSensorMeasurements,
  listSensors,
  markOfflineSensors,
  rotateSensorKey,
  updateSensor,
} from "../services/sensors.js";

export const sensorRoutes: FastifyPluginAsyncZod = async (app) => {
  const supervisorOrAdmin = [app.authenticate, requireRole("SUPERVISEUR", "ADMINISTRATEUR")];
  const { sensorOfflineMinutes } = loadConfig();

  app.get(
    "/sensors",
    {
      schema: {
        tags: ["Capteurs"],
        summary: "Lister les capteurs",
        querystring: listSensorsQuerySchema,
        response: { 200: paginatedSchema(sensorSchema), 400: errorResponseSchema },
      },
    },
    async (request) => listSensors(app.prisma, request.query),
  );

  app.get(
    "/sensors/:id",
    {
      schema: {
        tags: ["Capteurs"],
        summary: "Detail d'un capteur",
        params: idParamsSchema,
        response: { 200: sensorSchema, 400: errorResponseSchema, 404: errorResponseSchema },
      },
    },
    async (request) => getSensor(app.prisma, request.params.id),
  );

  app.get(
    "/sensors/:id/measurements",
    {
      schema: {
        tags: ["Mesures"],
        summary: "Historique des mesures d'un capteur (plus recentes d'abord)",
        params: idParamsSchema,
        querystring: listMeasurementsQuerySchema,
        response: {
          200: paginatedSchema(measurementSchema),
          400: errorResponseSchema,
          404: errorResponseSchema,
        },
      },
    },
    async (request) => listSensorMeasurements(app.prisma, request.params.id, request.query),
  );

  app.post(
    "/sensors",
    {
      preHandler: supervisorOrAdmin,
      schema: {
        tags: ["Capteurs"],
        summary: "Enregistrer un capteur et generer sa cle d'acces (Superviseur / Administrateur)",
        security: [{ bearerAuth: [] }],
        body: createSensorBodySchema,
        response: {
          201: sensorCreatedResponseSchema,
          400: errorResponseSchema,
          401: errorResponseSchema,
          403: errorResponseSchema,
          404: errorResponseSchema,
          409: errorResponseSchema,
        },
      },
    },
    async (request, reply) => {
      const sensor = await createSensor(app.prisma, request.body);
      return reply.code(201).send(sensor);
    },
  );

  app.post(
    "/sensors/check-offline",
    {
      preHandler: supervisorOrAdmin,
      schema: {
        tags: ["Capteurs"],
        summary: "Marquer HORS_LIGNE les capteurs actifs silencieux (Superviseur / Administrateur)",
        security: [{ bearerAuth: [] }],
        response: {
          200: checkOfflineResponseSchema,
          401: errorResponseSchema,
          403: errorResponseSchema,
        },
      },
    },
    async () => markOfflineSensors(app.prisma, sensorOfflineMinutes),
  );

  app.patch(
    "/sensors/:id",
    {
      preHandler: supervisorOrAdmin,
      schema: {
        tags: ["Capteurs"],
        summary: "Modifier un capteur (Superviseur / Administrateur)",
        security: [{ bearerAuth: [] }],
        params: idParamsSchema,
        body: updateSensorBodySchema,
        response: {
          200: sensorSchema,
          400: errorResponseSchema,
          401: errorResponseSchema,
          403: errorResponseSchema,
          404: errorResponseSchema,
        },
      },
    },
    async (request) => updateSensor(app.prisma, request.params.id, request.body),
  );

  app.post(
    "/sensors/:id/rotate-key",
    {
      preHandler: supervisorOrAdmin,
      schema: {
        tags: ["Capteurs"],
        summary: "Renouveler la cle d'acces d'un capteur (Superviseur / Administrateur)",
        security: [{ bearerAuth: [] }],
        params: idParamsSchema,
        response: {
          200: rotateSensorKeyResponseSchema,
          400: errorResponseSchema,
          401: errorResponseSchema,
          403: errorResponseSchema,
          404: errorResponseSchema,
        },
      },
    },
    async (request) => rotateSensorKey(app.prisma, request.params.id),
  );
};
