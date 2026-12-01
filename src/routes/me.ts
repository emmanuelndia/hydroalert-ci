import type { FastifyPluginAsync } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import {
  changePasswordBodySchema,
  deviceTokenResponseSchema,
  messageResponseSchema,
  registerDeviceBodySchema,
  updateProfileBodySchema,
  userPublicSchema,
} from "../schemas/auth.js";
import { errorResponseSchema } from "../schemas/common.js";
import {
  changePassword,
  getProfile,
  registerDeviceToken,
  removeDeviceToken,
  updateProfile,
} from "../services/auth.js";

export const meRoutes: FastifyPluginAsync = async (fastify) => {
  const app = fastify.withTypeProvider<ZodTypeProvider>();

  app.get(
    "/me",
    {
      preHandler: [app.authenticate],
      schema: {
        tags: ["Profil"],
        summary: "Consulter le profil de l'utilisateur connecte",
        security: [{ bearerAuth: [] }],
        response: {
          200: userPublicSchema,
          401: errorResponseSchema,
          403: errorResponseSchema,
        },
      },
    },
    async (request) => getProfile(app.prisma, request.currentUser!.id),
  );

  app.patch(
    "/me",
    {
      preHandler: [app.authenticate],
      schema: {
        tags: ["Profil"],
        summary: "Modifier les informations du profil connecte",
        security: [{ bearerAuth: [] }],
        body: updateProfileBodySchema,
        response: {
          200: userPublicSchema,
          400: errorResponseSchema,
          401: errorResponseSchema,
          409: errorResponseSchema,
        },
      },
    },
    async (request) => updateProfile(app.prisma, request.currentUser!.id, request.body),
  );

  app.post(
    "/me/password",
    {
      preHandler: [app.authenticate],
      schema: {
        tags: ["Profil"],
        summary: "Changer le mot de passe du compte connecte",
        security: [{ bearerAuth: [] }],
        body: changePasswordBodySchema,
        response: {
          200: messageResponseSchema,
          400: errorResponseSchema,
          401: errorResponseSchema,
        },
      },
    },
    async (request) => changePassword(app.prisma, request.currentUser!.id, request.body),
  );

  app.post(
    "/me/devices",
    {
      preHandler: [app.authenticate],
      schema: {
        tags: ["Profil"],
        summary: "Enregistrer le jeton Firebase d'un appareil pour les notifications push",
        security: [{ bearerAuth: [] }],
        body: registerDeviceBodySchema,
        response: {
          201: deviceTokenResponseSchema,
          400: errorResponseSchema,
          401: errorResponseSchema,
        },
      },
    },
    async (request, reply) => {
      const device = await registerDeviceToken(app.prisma, request.currentUser!.id, request.body);
      return reply.code(201).send(device);
    },
  );

  app.delete(
    "/me/devices/:token",
    {
      preHandler: [app.authenticate],
      schema: {
        tags: ["Profil"],
        summary: "Supprimer un jeton d'appareil associe au compte",
        security: [{ bearerAuth: [] }],
        params: z.object({ token: z.string().min(10).max(512) }),
        response: {
          200: messageResponseSchema,
          401: errorResponseSchema,
          404: errorResponseSchema,
        },
      },
    },
    async (request) => removeDeviceToken(app.prisma, request.currentUser!.id, request.params.token),
  );
};
