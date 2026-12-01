import { ReportStatus, ReportType, SosStatus } from "@prisma/client";
import { z } from "zod";
import { isoDateTimeSchema, paginationQuerySchema } from "./common.js";

/* ---------- Signalements citoyens ---------- */

export const createReportBodySchema = z.object({
  type: z.enum(ReportType),
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
  description: z.string().trim().min(1).max(2000).nullable().optional(),
  photoUrl: z
    .string()
    .trim()
    .min(1)
    .max(512)
    .refine(
      (value) => /^https?:\/\//i.test(value) || value.startsWith("/"),
      "photoUrl doit etre une URL http(s) ou un chemin relatif commencant par /",
    )
    .nullable()
    .optional(),
});

export const listReportsQuerySchema = paginationQuerySchema.extend({
  zoneId: z.uuid().optional(),
  type: z.enum(ReportType).optional(),
  status: z.enum(ReportStatus).optional(),
  assignedToUserId: z.uuid().optional(),
});

export const updateReportBodySchema = z
  .object({
    status: z.enum(["EN_COURS", "RESOLU", "REJETE"]).optional(),
    assignedToUserId: z.uuid().nullable().optional(),
  })
  .refine((data) => data.status !== undefined || data.assignedToUserId !== undefined, {
    message: "Specifiez status et/ou assignedToUserId",
  });

export const reportSchema = z.object({
  id: z.uuid(),
  userId: z.uuid(),
  zoneId: z.uuid().nullable(),
  type: z.enum(ReportType),
  description: z.string().nullable(),
  latitude: z.number(),
  longitude: z.number(),
  photoUrl: z.string().nullable(),
  status: z.enum(ReportStatus),
  assignedToUserId: z.uuid().nullable(),
  confirmationsCount: z.number().int(),
  createdAt: isoDateTimeSchema,
  updatedAt: isoDateTimeSchema,
});

export const reportConfirmationResponseSchema = z.object({
  reportId: z.uuid(),
  userId: z.uuid(),
  confirmationsCount: z.number().int(),
  createdAt: isoDateTimeSchema,
});

/* ---------- Demandes SOS ---------- */

export const createSosBodySchema = z.object({
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
  description: z.string().trim().min(1).max(2000).nullable().optional(),
});

export const listSosQuerySchema = paginationQuerySchema.extend({
  zoneId: z.uuid().optional(),
  status: z.enum(SosStatus).optional(),
  assignedToUserId: z.uuid().optional(),
});

export const updateSosBodySchema = z
  .object({
    status: z.enum(["EN_COURS", "RESOLUE", "ANNULEE"]).optional(),
    assignedToUserId: z.uuid().nullable().optional(),
  })
  .refine((data) => data.status !== undefined || data.assignedToUserId !== undefined, {
    message: "Specifiez status et/ou assignedToUserId",
  });

export const sosSchema = z.object({
  id: z.uuid(),
  userId: z.uuid(),
  zoneId: z.uuid().nullable(),
  latitude: z.number(),
  longitude: z.number(),
  description: z.string().nullable(),
  status: z.enum(SosStatus),
  assignedToUserId: z.uuid().nullable(),
  createdAt: isoDateTimeSchema,
  updatedAt: isoDateTimeSchema,
});
