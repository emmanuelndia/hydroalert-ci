import type { Prisma, PrismaClient } from "@prisma/client";
import type { z } from "zod";
import { HttpError, notFound } from "../lib/http-errors.js";
import { hashPassword } from "../lib/password.js";
import type { listUsersQuerySchema, updateUserByAdminBodySchema } from "../schemas/auth.js";
import { paginationMeta, toSkipTake } from "../schemas/common.js";
import { serializeUser, USER_PUBLIC_SELECT } from "./auth.js";

export async function listUsers(
  prisma: PrismaClient,
  query: z.infer<typeof listUsersQuerySchema>,
) {
  const where: Prisma.UserWhereInput = {
    ...(query.role !== undefined && { role: query.role }),
    ...(query.isActive !== undefined && { isActive: query.isActive }),
    ...(query.agentRequestStatus !== undefined && { agentRequestStatus: query.agentRequestStatus }),
    ...(query.search !== undefined && {
      OR: [
        { fullName: { contains: query.search, mode: "insensitive" } },
        { username: { contains: query.search, mode: "insensitive" } },
        { email: { contains: query.search, mode: "insensitive" } },
        { phone: { contains: query.search, mode: "insensitive" } },
      ],
    }),
  };

  const [rows, total] = await Promise.all([
    prisma.user.findMany({
      where,
      select: USER_PUBLIC_SELECT,
      orderBy: [{ createdAt: "desc" }, { id: "asc" }],
      ...toSkipTake(query),
    }),
    prisma.user.count({ where }),
  ]);

  return {
    data: rows.map(serializeUser),
    pagination: paginationMeta(query, total),
  };
}

export async function getUserById(prisma: PrismaClient, id: string) {
  const user = await prisma.user.findUnique({
    where: { id },
    select: USER_PUBLIC_SELECT,
  });
  if (!user) throw notFound("Utilisateur");
  return serializeUser(user);
}

export async function approveAgentRequest(prisma: PrismaClient, id: string) {
  const existing = await prisma.user.findUnique({
    where: { id },
    select: { id: true, agentRequestStatus: true },
  });
  if (!existing) throw notFound("Utilisateur");
  if (existing.agentRequestStatus !== "PENDING") {
    throw new HttpError(
      400,
      "INVALID_STATE",
      "Cet utilisateur n'a pas de demande AGENT en attente de validation",
    );
  }

  const updated = await prisma.user.update({
    where: { id },
    data: {
      role: "AGENT",
      agentRequestStatus: "APPROVED",
      isActive: true,
    },
    select: USER_PUBLIC_SELECT,
  });

  return serializeUser(updated);
}

export async function rejectAgentRequest(prisma: PrismaClient, id: string) {
  const existing = await prisma.user.findUnique({
    where: { id },
    select: { id: true, agentRequestStatus: true },
  });
  if (!existing) throw notFound("Utilisateur");
  if (existing.agentRequestStatus !== "PENDING") {
    throw new HttpError(
      400,
      "INVALID_STATE",
      "Cet utilisateur n'a pas de demande AGENT en attente de validation",
    );
  }

  const updated = await prisma.user.update({
    where: { id },
    data: {
      agentRequestStatus: "REJECTED",
      isActive: false,
    },
    select: USER_PUBLIC_SELECT,
  });

  return serializeUser(updated);
}

export async function updateUserByAdmin(
  prisma: PrismaClient,
  actorId: string,
  targetId: string,
  input: z.infer<typeof updateUserByAdminBodySchema>,
) {
  const existing = await prisma.user.findUnique({
    where: { id: targetId },
    select: { id: true, role: true, isActive: true },
  });
  if (!existing) throw notFound("Utilisateur");

  if (actorId === targetId) {
    if (input.isActive === false) {
      throw new HttpError(400, "INVALID_OPERATION", "Un administrateur ne peut pas desactiver son propre compte");
    }
    if (input.role !== undefined && input.role !== "ADMINISTRATEUR") {
      throw new HttpError(400, "INVALID_OPERATION", "Un administrateur ne peut pas retirer son propre role");
    }
  }

  const updated = await prisma.user.update({
    where: { id: targetId },
    data: {
      ...(input.role !== undefined && { role: input.role }),
      ...(input.isActive !== undefined && { isActive: input.isActive }),
    },
    select: USER_PUBLIC_SELECT,
  });

  return serializeUser(updated);
}

export async function resetUserPasswordByAdmin(
  prisma: PrismaClient,
  targetId: string,
  newPassword: string,
) {
  const existing = await prisma.user.findUnique({
    where: { id: targetId },
    select: { id: true },
  });
  if (!existing) throw notFound("Utilisateur");

  const passwordHash = await hashPassword(newPassword);
  await prisma.user.update({
    where: { id: targetId },
    data: { passwordHash },
  });

  return { message: "Mot de passe reinitialise avec succes." };
}
