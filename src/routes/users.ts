import type { FastifyPluginAsync } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { requireRole } from "../plugins/auth.js";
import {
  listUsersQuerySchema,
  listUsersResponseSchema,
  messageResponseSchema,
  resetPasswordByAdminBodySchema,
  updateUserByAdminBodySchema,
  userPublicSchema,
} from "../schemas/auth.js";
import { errorResponseSchema, idParamsSchema } from "../schemas/common.js";
import {
  approveAgentRequest,
  getUserById,
  listUsers,
  rejectAgentRequest,
  resetUserPasswordByAdmin,
  updateUserByAdmin,
} from "../services/users.js";

export const usersRoutes: FastifyPluginAsync = async (fastify) => {
  const app = fastify.withTypeProvider<ZodTypeProvider>();
  const adminOnly = [app.authenticate, requireRole("ADMINISTRATEUR")];

  app.get(
    "/users",
    {
      preHandler: adminOnly,
      schema: {
        tags: ["Utilisateurs"],
        summary: "Lister les utilisateurs et demandes d'inscription agent (Administrateur)",
        security: [{ bearerAuth: [] }],
        querystring: listUsersQuerySchema,
        response: {
          200: listUsersResponseSchema,
          400: errorResponseSchema,
          401: errorResponseSchema,
          403: errorResponseSchema,
        },
      },
    },
    async (request) => listUsers(app.prisma, request.query),
  );

  app.get(
    "/users/:id",
    {
      preHandler: adminOnly,
      schema: {
        tags: ["Utilisateurs"],
        summary: "Consulter le detail d'un utilisateur (Administrateur)",
        security: [{ bearerAuth: [] }],
        params: idParamsSchema,
        response: {
          200: userPublicSchema,
          400: errorResponseSchema,
          401: errorResponseSchema,
          403: errorResponseSchema,
          404: errorResponseSchema,
        },
      },
    },
    async (request) => getUserById(app.prisma, request.params.id),
  );

  app.post(
    "/users/:id/approve-agent",
    {
      preHandler: adminOnly,
      schema: {
        tags: ["Utilisateurs"],
        summary: "Approuver une demande d'inscription AGENT (Administrateur)",
        security: [{ bearerAuth: [] }],
        params: idParamsSchema,
        response: {
          200: userPublicSchema,
          400: errorResponseSchema,
          401: errorResponseSchema,
          403: errorResponseSchema,
          404: errorResponseSchema,
        },
      },
    },
    async (request) => approveAgentRequest(app.prisma, request.params.id),
  );

  app.post(
    "/users/:id/reject-agent",
    {
      preHandler: adminOnly,
      schema: {
        tags: ["Utilisateurs"],
        summary: "Rejeter une demande d'inscription AGENT (Administrateur)",
        security: [{ bearerAuth: [] }],
        params: idParamsSchema,
        response: {
          200: userPublicSchema,
          400: errorResponseSchema,
          401: errorResponseSchema,
          403: errorResponseSchema,
          404: errorResponseSchema,
        },
      },
    },
    async (request) => rejectAgentRequest(app.prisma, request.params.id),
  );

  app.patch(
    "/users/:id",
    {
      preHandler: adminOnly,
      schema: {
        tags: ["Utilisateurs"],
        summary: "Modifier le role ou le statut actif d'un utilisateur (Administrateur)",
        security: [{ bearerAuth: [] }],
        params: idParamsSchema,
        body: updateUserByAdminBodySchema,
        response: {
          200: userPublicSchema,
          400: errorResponseSchema,
          401: errorResponseSchema,
          403: errorResponseSchema,
          404: errorResponseSchema,
        },
      },
    },
    async (request) =>
      updateUserByAdmin(app.prisma, request.currentUser!.id, request.params.id, request.body),
  );

  app.post(
    "/users/:id/reset-password",
    {
      preHandler: adminOnly,
      schema: {
        tags: ["Utilisateurs"],
        summary: "Reinitialiser le mot de passe d'un utilisateur (Administrateur)",
        security: [{ bearerAuth: [] }],
        params: idParamsSchema,
        body: resetPasswordByAdminBodySchema,
        response: {
          200: messageResponseSchema,
          400: errorResponseSchema,
          401: errorResponseSchema,
          403: errorResponseSchema,
          404: errorResponseSchema,
        },
      },
    },
    async (request) =>
      resetUserPasswordByAdmin(app.prisma, request.params.id, request.body.newPassword),
  );
};
