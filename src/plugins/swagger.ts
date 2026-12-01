import swagger from "@fastify/swagger";
import swaggerUi from "@fastify/swagger-ui";
import type { FastifyPluginAsync } from "fastify";
import fp from "fastify-plugin";
import { jsonSchemaTransform } from "fastify-type-provider-zod";

/** Documentation OpenAPI generee a partir des schemas Zod ; interface sur /docs. */
const swaggerPluginImplementation: FastifyPluginAsync<{ publicUrl: string }> = async (
  app,
  { publicUrl },
) => {
  await app.register(swagger, {
    openapi: {
      openapi: "3.0.3",
      servers: [{ url: publicUrl, description: "Adresse configuree par API_PUBLIC_URL" }],
      info: {
        title: "HydrO'Alerte CI - API backend",
        description:
          "API de consultation des zones, capteurs, mesures, predictions et alertes. Les donnees de developpement sont fictives.",
        version: "0.6.0",
      },
      components: {
        securitySchemes: {
          bearerAuth: {
            type: "http",
            scheme: "bearer",
            bearerFormat: "JWT",
            description: "Jeton obtenu via POST /auth/login",
          },
        },
      },
      tags: [
        { name: "Sante", description: "Disponibilite de l'API et de la base" },
        { name: "Authentification", description: "Inscription et connexion par mot de passe" },
        { name: "Profil", description: "Compte connecte et appareils de notification" },
        { name: "Utilisateurs", description: "Administration des comptes et validation des agents" },
        { name: "Zones" },
        { name: "Capteurs" },
        { name: "Mesures" },
        { name: "Alertes" },
        { name: "Predictions", description: "Historique des evaluations du risque par zone" },
        { name: "Cartographie", description: "Donnees GeoJSON et recherches geographiques (WGS 84)" },
        { name: "Signalements", description: "Signalements citoyens geolocalises et confirmations" },
        { name: "SOS", description: "Demandes d'urgence SOS et coordination des secours" },
      ],
    },
    transform: jsonSchemaTransform,
  });

  await app.register(swaggerUi, { routePrefix: "/docs" });
};

export const swaggerPlugin = fp(swaggerPluginImplementation, { name: "swagger" });
