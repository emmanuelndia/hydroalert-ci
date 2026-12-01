import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { requireRole } from "../plugins/auth.js";
import { errorResponseSchema, idParamsSchema, paginatedSchema } from "../schemas/common.js";
import {
  createSosBodySchema,
  listSosQuerySchema,
  sosSchema,
  updateSosBodySchema,
} from "../schemas/reports-sos.js";
import {
  createSosRequest,
  getSosRequest,
  listSosRequests,
  updateSosRequest,
} from "../services/sos.js";

export const sosRoutes: FastifyPluginAsyncZod = async (app) => {
  const responders = [app.authenticate, requireRole("AGENT", "SUPERVISEUR", "ADMINISTRATEUR")];

  app.post(
    "/sos",
    {
      preHandler: [app.authenticate],
      schema: {
        tags: ["SOS"],
        summary: "Envoyer une demande d'urgence SOS geolocalisee",
        security: [{ bearerAuth: [] }],
        body: createSosBodySchema,
        response: {
          201: sosSchema,
          400: errorResponseSchema,
          401: errorResponseSchema,
        },
      },
    },
    async (request, reply) => {
      const sos = await createSosRequest(app.prisma, request.currentUser!.id, request.body);
      return reply.code(201).send(sos);
    },
  );

  app.get(
    "/sos/me",
    {
      preHandler: [app.authenticate],
      schema: {
        tags: ["SOS"],
        summary: "Consulter mes demandes SOS",
        security: [{ bearerAuth: [] }],
        querystring: listSosQuerySchema,
        response: {
          200: paginatedSchema(sosSchema),
          400: errorResponseSchema,
          401: errorResponseSchema,
        },
      },
    },
    async (request) => listSosRequests(app.prisma, request.query, request.currentUser!.id),
  );

  app.get(
    "/sos",
    {
      preHandler: responders,
      schema: {
        tags: ["SOS"],
        summary: "Lister toutes les demandes SOS (Agent / Superviseur / Administrateur)",
        security: [{ bearerAuth: [] }],
        querystring: listSosQuerySchema,
        response: {
          200: paginatedSchema(sosSchema),
          400: errorResponseSchema,
          401: errorResponseSchema,
          403: errorResponseSchema,
        },
      },
    },
    async (request) => listSosRequests(app.prisma, request.query),
  );

  app.get(
    "/sos/:id",
    {
      preHandler: responders,
      schema: {
        tags: ["SOS"],
        summary: "Consulter le detail d'une demande SOS (Agent / Superviseur / Administrateur)",
        security: [{ bearerAuth: [] }],
        params: idParamsSchema,
        response: {
          200: sosSchema,
          400: errorResponseSchema,
          401: errorResponseSchema,
          403: errorResponseSchema,
          404: errorResponseSchema,
        },
      },
    },
    async (request) => getSosRequest(app.prisma, request.params.id),
  );

  app.patch(
    "/sos/:id",
    {
      preHandler: responders,
      schema: {
        tags: ["SOS"],
        summary: "Traiter ou assigner une demande SOS (Agent / Superviseur / Administrateur)",
        security: [{ bearerAuth: [] }],
        params: idParamsSchema,
        body: updateSosBodySchema,
        response: {
          200: sosSchema,
          400: errorResponseSchema,
          401: errorResponseSchema,
          403: errorResponseSchema,
          404: errorResponseSchema,
        },
      },
    },
    async (request) => {
      const actor = { id: request.currentUser!.id, role: request.currentUser!.role };
      return updateSosRequest(app.prisma, actor, request.params.id, request.body);
    },
  );
};
