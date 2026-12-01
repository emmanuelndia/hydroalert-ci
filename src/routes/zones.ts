import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { requireRole } from "../plugins/auth.js";
import { errorResponseSchema, idParamsSchema, paginatedSchema } from "../schemas/common.js";
import {
  createZoneBodySchema,
  listZonesQuerySchema,
  updateZoneBodySchema,
  zoneDetailSchema,
  zoneSummarySchema,
} from "../schemas/domain.js";
import { createZone, getZone, listZones, updateZone } from "../services/zones.js";

export const zoneRoutes: FastifyPluginAsyncZod = async (app) => {
  const supervisorOrAdmin = [app.authenticate, requireRole("SUPERVISEUR", "ADMINISTRATEUR")];

  app.get(
    "/zones",
    {
      schema: {
        tags: ["Zones"],
        summary: "Lister les zones (sans geometrie)",
        querystring: listZonesQuerySchema,
        response: { 200: paginatedSchema(zoneSummarySchema), 400: errorResponseSchema },
      },
    },
    async (request) => listZones(app.prisma, request.query),
  );

  app.get(
    "/zones/:id",
    {
      schema: {
        tags: ["Zones"],
        summary: "Detail d'une zone avec sa geometrie GeoJSON",
        params: idParamsSchema,
        response: { 200: zoneDetailSchema, 400: errorResponseSchema, 404: errorResponseSchema },
      },
    },
    async (request) => getZone(app.prisma, request.params.id),
  );

  app.post(
    "/zones",
    {
      preHandler: supervisorOrAdmin,
      schema: {
        tags: ["Zones"],
        summary: "Creer une zone avec sa geometrie GeoJSON (Superviseur / Administrateur)",
        security: [{ bearerAuth: [] }],
        body: createZoneBodySchema,
        response: {
          201: zoneDetailSchema,
          400: errorResponseSchema,
          401: errorResponseSchema,
          403: errorResponseSchema,
          409: errorResponseSchema,
        },
      },
    },
    async (request, reply) => {
      const zone = await createZone(app.prisma, request.body);
      return reply.code(201).send(zone);
    },
  );

  app.patch(
    "/zones/:id",
    {
      preHandler: supervisorOrAdmin,
      schema: {
        tags: ["Zones"],
        summary: "Modifier une zone ou sa geometrie GeoJSON (Superviseur / Administrateur)",
        security: [{ bearerAuth: [] }],
        params: idParamsSchema,
        body: updateZoneBodySchema,
        response: {
          200: zoneDetailSchema,
          400: errorResponseSchema,
          401: errorResponseSchema,
          403: errorResponseSchema,
          404: errorResponseSchema,
          409: errorResponseSchema,
        },
      },
    },
    async (request) => updateZone(app.prisma, request.params.id, request.body),
  );
};
