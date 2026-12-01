import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { requireRole } from "../plugins/auth.js";
import { errorResponseSchema, idParamsSchema, paginatedSchema } from "../schemas/common.js";
import {
  alertSchema,
  createAlertBodySchema,
  listAlertsQuerySchema,
  updateAlertBodySchema,
} from "../schemas/domain.js";
import {
  cancelAlert,
  createManualAlert,
  getAlert,
  listAlerts,
  resolveAlert,
  updateAlert,
  validateAlert,
} from "../services/alerts.js";

export const alertRoutes: FastifyPluginAsyncZod = async (app) => {
  const supervisorOrAdmin = [app.authenticate, requireRole("SUPERVISEUR", "ADMINISTRATEUR")];

  app.get(
    "/alerts",
    {
      schema: {
        tags: ["Alertes"],
        summary: "Lister les alertes (plus recentes d'abord)",
        querystring: listAlertsQuerySchema,
        response: { 200: paginatedSchema(alertSchema), 400: errorResponseSchema },
      },
    },
    async (request) => listAlerts(app.prisma, request.query),
  );

  app.get(
    "/alerts/:id",
    {
      schema: {
        tags: ["Alertes"],
        summary: "Detail d'une alerte",
        params: idParamsSchema,
        response: { 200: alertSchema, 400: errorResponseSchema, 404: errorResponseSchema },
      },
    },
    async (request) => getAlert(app.prisma, request.params.id),
  );

  app.post(
    "/alerts",
    {
      preHandler: supervisorOrAdmin,
      schema: {
        tags: ["Alertes"],
        summary: "Creer une alerte manuelle (Superviseur / Administrateur)",
        security: [{ bearerAuth: [] }],
        body: createAlertBodySchema,
        response: {
          201: alertSchema,
          400: errorResponseSchema,
          401: errorResponseSchema,
          403: errorResponseSchema,
          404: errorResponseSchema,
          409: errorResponseSchema,
        },
      },
    },
    async (request, reply) => {
      const alert = await createManualAlert(app.prisma, request.currentUser!.id, request.body);
      return reply.code(201).send(alert);
    },
  );

  app.post(
    "/alerts/:id/validate",
    {
      preHandler: supervisorOrAdmin,
      schema: {
        tags: ["Alertes"],
        summary: "Valider une alerte en attente (Superviseur / Administrateur)",
        security: [{ bearerAuth: [] }],
        params: idParamsSchema,
        response: {
          200: alertSchema,
          400: errorResponseSchema,
          401: errorResponseSchema,
          403: errorResponseSchema,
          404: errorResponseSchema,
        },
      },
    },
    async (request) => validateAlert(app.prisma, request.params.id, request.currentUser!.id),
  );

  app.patch(
    "/alerts/:id",
    {
      preHandler: supervisorOrAdmin,
      schema: {
        tags: ["Alertes"],
        summary: "Modifier une alerte ouverte (Superviseur / Administrateur)",
        security: [{ bearerAuth: [] }],
        params: idParamsSchema,
        body: updateAlertBodySchema,
        response: {
          200: alertSchema,
          400: errorResponseSchema,
          401: errorResponseSchema,
          403: errorResponseSchema,
          404: errorResponseSchema,
        },
      },
    },
    async (request) => updateAlert(app.prisma, request.params.id, request.body),
  );

  app.post(
    "/alerts/:id/resolve",
    {
      preHandler: supervisorOrAdmin,
      schema: {
        tags: ["Alertes"],
        summary: "Resoudre une alerte active (Superviseur / Administrateur)",
        security: [{ bearerAuth: [] }],
        params: idParamsSchema,
        response: {
          200: alertSchema,
          400: errorResponseSchema,
          401: errorResponseSchema,
          403: errorResponseSchema,
          404: errorResponseSchema,
        },
      },
    },
    async (request) => resolveAlert(app.prisma, request.params.id),
  );

  app.post(
    "/alerts/:id/cancel",
    {
      preHandler: supervisorOrAdmin,
      schema: {
        tags: ["Alertes"],
        summary: "Annuler une alerte ouverte (Superviseur / Administrateur)",
        security: [{ bearerAuth: [] }],
        params: idParamsSchema,
        response: {
          200: alertSchema,
          400: errorResponseSchema,
          401: errorResponseSchema,
          403: errorResponseSchema,
          404: errorResponseSchema,
        },
      },
    },
    async (request) => cancelAlert(app.prisma, request.params.id),
  );
};
