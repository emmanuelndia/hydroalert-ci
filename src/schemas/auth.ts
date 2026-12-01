import type { AgentRequestStatus, DevicePlatform, UserRole } from "@prisma/client";
import { z } from "zod";
import { isoDateTimeSchema, paginatedSchema, paginationQuerySchema } from "./common.js";

const USER_ROLES = ["CITOYEN", "AGENT", "SUPERVISEUR", "ADMINISTRATEUR"] as const satisfies readonly UserRole[];
const AGENT_REQUEST_STATUSES = ["NONE", "PENDING", "APPROVED", "REJECTED"] as const satisfies readonly AgentRequestStatus[];
const DEVICE_PLATFORMS = ["ANDROID", "IOS", "AUTRE"] as const satisfies readonly DevicePlatform[];

const usernameSchema = z
  .string()
  .trim()
  .min(3, "L'identifiant doit contenir au moins 3 caracteres")
  .max(64, "L'identifiant ne peut pas depasser 64 caracteres")
  .regex(/^[a-zA-Z0-9._-]+$/, "L'identifiant ne peut contenir que lettres, chiffres, points, tirets et underscores");

const phoneSchema = z
  .string()
  .trim()
  .transform((value) => value.replace(/[\s()-]/g, ""))
  .refine((value) => /^\+?[0-9]{8,15}$/.test(value), "Numero de telephone invalide (8 a 15 chiffres)");

const emailSchema = z.email("Adresse e-mail invalide").trim().toLowerCase().max(255);

const passwordSchema = z
  .string()
  .min(8, "Le mot de passe doit contenir au moins 8 caracteres")
  .max(128, "Le mot de passe ne peut pas depasser 128 caracteres");

export const userRoleSchema = z.enum(USER_ROLES);
export const agentRequestStatusSchema = z.enum(AGENT_REQUEST_STATUSES);
export const devicePlatformSchema = z.enum(DEVICE_PLATFORMS);

export const userPublicSchema = z.object({
  id: z.uuid(),
  fullName: z.string().nullable(),
  username: z.string().nullable(),
  email: z.string().nullable(),
  phone: z.string().nullable(),
  role: userRoleSchema,
  agentRequestStatus: agentRequestStatusSchema,
  preferredLanguage: z.string(),
  isActive: z.boolean(),
  createdAt: isoDateTimeSchema,
  updatedAt: isoDateTimeSchema,
});

export const registerBodySchema = z
  .object({
    fullName: z.string().trim().min(2).max(150).optional(),
    username: usernameSchema.optional(),
    email: emailSchema.optional(),
    phone: phoneSchema.optional(),
    password: passwordSchema,
    preferredLanguage: z.string().trim().min(2).max(10).default("fr"),
    accountType: z.enum(["CITOYEN", "AGENT"]).default("CITOYEN"),
  })
  .refine((data) => data.email !== undefined || data.phone !== undefined, {
    message: "Une adresse e-mail ou un numero de telephone est obligatoire",
    path: ["email"],
  });

export const registerResponseSchema = z.object({
  user: userPublicSchema,
  message: z.string(),
});

export const loginBodySchema = z.object({
  identifier: z.string().trim().min(1, "E-mail, identifiant ou telephone requis").max(255),
  password: z.string().min(1, "Mot de passe requis").max(128),
});

export const loginResponseSchema = z.object({
  accessToken: z.string(),
  tokenType: z.literal("Bearer"),
  expiresIn: z.string(),
  user: userPublicSchema,
});

export const updateProfileBodySchema = z
  .object({
    fullName: z.string().trim().min(2).max(150).nullable().optional(),
    username: usernameSchema.nullable().optional(),
    email: emailSchema.nullable().optional(),
    phone: phoneSchema.nullable().optional(),
    preferredLanguage: z.string().trim().min(2).max(10).optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: "Au moins un champ a modifier doit etre fourni",
  });

export const changePasswordBodySchema = z.object({
  currentPassword: z.string().min(1).max(128),
  newPassword: passwordSchema,
});

export const registerDeviceBodySchema = z.object({
  token: z.string().trim().min(10).max(512),
  platform: devicePlatformSchema.default("AUTRE"),
});

export const deviceTokenResponseSchema = z.object({
  id: z.uuid(),
  token: z.string(),
  platform: devicePlatformSchema,
  isActive: z.boolean(),
  lastSeenAt: isoDateTimeSchema.nullable(),
  createdAt: isoDateTimeSchema,
});

export const listUsersQuerySchema = paginationQuerySchema.extend({
  role: userRoleSchema.optional(),
  isActive: z.enum(["true", "false"]).transform((v) => v === "true").optional(),
  agentRequestStatus: agentRequestStatusSchema.optional(),
  search: z.string().trim().min(1).max(100).optional(),
});

export const listUsersResponseSchema = paginatedSchema(userPublicSchema);

export const updateUserByAdminBodySchema = z
  .object({
    role: userRoleSchema.optional(),
    isActive: z.boolean().optional(),
  })
  .refine((data) => data.role !== undefined || data.isActive !== undefined, {
    message: "Specifiez role et/ou isActive",
  });

export const resetPasswordByAdminBodySchema = z.object({
  newPassword: passwordSchema,
});

export const messageResponseSchema = z.object({
  message: z.string(),
});
