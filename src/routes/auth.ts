import type { FastifyPluginAsync } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { loadConfig } from "../config.js";
import {
  loginBodySchema,
  loginResponseSchema,
  registerBodySchema,
  registerResponseSchema,
} from "../schemas/auth.js";
import { errorResponseSchema } from "../schemas/common.js";
import { authenticateUser, registerUser } from "../services/auth.js";

export const authRoutes: FastifyPluginAsync = async (fastify) => {
  const app = fastify.withTypeProvider<ZodTypeProvider>();
  const { jwtExpiresIn } = loadConfig();

  app.post(
    "/auth/register",
    {
      schema: {
        tags: ["Authentification"],
        summary: "Creer un compte citoyen ou soumettre une demande d'inscription agent",
        body: registerBodySchema,
        response: {
          201: registerResponseSchema,
          400: errorResponseSchema,
          409: errorResponseSchema,
        },
      },
    },
    async (request, reply) => {
      const result = await registerUser(app.prisma, request.body);
      return reply.code(201).send(result);
    },
  );

  app.post(
    "/auth/login",
    {
      schema: {
        tags: ["Authentification"],
        summary: "Se connecter par e-mail, identifiant ou telephone",
        body: loginBodySchema,
        response: {
          200: loginResponseSchema,
          400: errorResponseSchema,
          401: errorResponseSchema,
          403: errorResponseSchema,
        },
      },
    },
    async (request) => {
      return authenticateUser(
        app.prisma,
        (payload) => app.jwt.sign(payload),
        jwtExpiresIn,
        request.body,
      );
    },
  );
};
