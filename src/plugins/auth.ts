import fastifyJwt from "@fastify/jwt";
import type { UserRole } from "@prisma/client";
import type { FastifyPluginAsync, FastifyReply, FastifyRequest } from "fastify";
import fp from "fastify-plugin";
import { forbidden, unauthorized } from "../lib/http-errors.js";

export type AuthenticatedUser = {
  id: string;
  role: UserRole;
  isActive: boolean;
};

declare module "@fastify/jwt" {
  interface FastifyJWT {
    payload: { sub: string; role: UserRole };
    user: { sub: string; role: UserRole };
  }
}

declare module "fastify" {
  interface FastifyInstance {
    authenticate: (request: FastifyRequest, reply: FastifyReply) => Promise<void>;
  }
  interface FastifyRequest {
    currentUser: AuthenticatedUser | null;
  }
}

/**
 * Authentification JWT et controle d'acces par role (lot 4).
 */
const authPluginImplementation: FastifyPluginAsync<{ jwtSecret: string; jwtExpiresIn: string }> = async (
  app,
  { jwtSecret, jwtExpiresIn },
) => {
  await app.register(fastifyJwt, {
    secret: jwtSecret,
    sign: { expiresIn: jwtExpiresIn },
  });

  app.decorateRequest("currentUser", null);

  app.decorate("authenticate", async (request: FastifyRequest) => {
    try {
      await request.jwtVerify();
    } catch {
      throw unauthorized("Jeton d'authentification manquant ou invalide");
    }

    const user = await app.prisma.user.findUnique({
      where: { id: request.user.sub },
      select: { id: true, role: true, isActive: true },
    });

    if (!user) {
      throw unauthorized("Compte associe introuvable");
    }
    if (!user.isActive) {
      throw forbidden("Ce compte est desactive ou en attente de validation", "ACCOUNT_DISABLED");
    }

    request.currentUser = user;
  });
};

export const authPlugin = fp(authPluginImplementation, {
  name: "auth",
  dependencies: ["prisma"],
});

/**
 * Verifie que l'utilisateur authentifie possede l'un des roles autorises.
 * Doit etre place apres `app.authenticate` dans `preHandler`.
 */
export function requireRole(...roles: UserRole[]) {
  return async (request: FastifyRequest) => {
    const user = request.currentUser;
    if (!user) {
      throw unauthorized();
    }
    if (!roles.includes(user.role)) {
      throw forbidden("Vous n'avez pas les droits requis pour cette action");
    }
  };
}
