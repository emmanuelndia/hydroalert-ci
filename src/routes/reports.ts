import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { requireRole } from "../plugins/auth.js";
import { errorResponseSchema, idParamsSchema, paginatedSchema } from "../schemas/common.js";
import {
  createReportBodySchema,
  listReportsQuerySchema,
  reportConfirmationResponseSchema,
  reportSchema,
  updateReportBodySchema,
} from "../schemas/reports-sos.js";
import {
  confirmReport,
  createReport,
  getReport,
  listReports,
  updateReport,
} from "../services/reports.js";

export const reportRoutes: FastifyPluginAsyncZod = async (app) => {
  const responders = [app.authenticate, requireRole("AGENT", "SUPERVISEUR", "ADMINISTRATEUR")];

  app.get(
    "/reports",
    {
      schema: {
        tags: ["Signalements"],
        summary: "Lister les signalements citoyens (plus recents d'abord)",
        querystring: listReportsQuerySchema,
        response: { 200: paginatedSchema(reportSchema), 400: errorResponseSchema },
      },
    },
    async (request) => listReports(app.prisma, request.query),
  );

  app.get(
    "/reports/:id",
    {
      schema: {
        tags: ["Signalements"],
        summary: "Detail d'un signalement citoyen",
        params: idParamsSchema,
        response: { 200: reportSchema, 400: errorResponseSchema, 404: errorResponseSchema },
      },
    },
    async (request) => getReport(app.prisma, request.params.id),
  );

  app.post(
    "/reports",
    {
      preHandler: [app.authenticate],
      schema: {
        tags: ["Signalements"],
        summary: "Creer un signalement citoyen geolocalise",
        security: [{ bearerAuth: [] }],
        body: createReportBodySchema,
        response: {
          201: reportSchema,
          400: errorResponseSchema,
          401: errorResponseSchema,
        },
      },
    },
    async (request, reply) => {
      const report = await createReport(app.prisma, request.currentUser!.id, request.body);
      return reply.code(201).send(report);
    },
  );

  app.patch(
    "/reports/:id",
    {
      preHandler: responders,
      schema: {
        tags: ["Signalements"],
        summary: "Traiter ou assigner un signalement (Agent / Superviseur / Administrateur)",
        security: [{ bearerAuth: [] }],
        params: idParamsSchema,
        body: updateReportBodySchema,
        response: {
          200: reportSchema,
          400: errorResponseSchema,
          401: errorResponseSchema,
          403: errorResponseSchema,
          404: errorResponseSchema,
        },
      },
    },
    async (request) => {
      const actor = { id: request.currentUser!.id, role: request.currentUser!.role };
      return updateReport(app.prisma, actor, request.params.id, request.body);
    },
  );

  app.post(
    "/reports/:id/confirmations",
    {
      preHandler: [app.authenticate],
      schema: {
        tags: ["Signalements"],
        summary: "Confirmer un signalement existant (une seule confirmation par utilisateur)",
        security: [{ bearerAuth: [] }],
        params: idParamsSchema,
        response: {
          201: reportConfirmationResponseSchema,
          400: errorResponseSchema,
          401: errorResponseSchema,
          404: errorResponseSchema,
          409: errorResponseSchema,
        },
      },
    },
    async (request, reply) => {
      const confirmation = await confirmReport(
        app.prisma,
        request.params.id,
        request.currentUser!.id,
      );
      return reply.code(201).send(confirmation);
    },
  );
};
