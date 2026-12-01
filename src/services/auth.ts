import { Prisma, type PrismaClient, type UserRole } from "@prisma/client";
import type { z } from "zod";
import { conflict, forbidden, HttpError, notFound, unauthorized } from "../lib/http-errors.js";
import { hashPassword, verifyPassword } from "../lib/password.js";
import type {
  changePasswordBodySchema,
  loginBodySchema,
  registerBodySchema,
  registerDeviceBodySchema,
  updateProfileBodySchema,
} from "../schemas/auth.js";

export const USER_PUBLIC_SELECT = {
  id: true,
  fullName: true,
  username: true,
  email: true,
  phone: true,
  role: true,
  agentRequestStatus: true,
  preferredLanguage: true,
  isActive: true,
  createdAt: true,
  updatedAt: true,
} as const;

type SelectedUser = Prisma.UserGetPayload<{ select: typeof USER_PUBLIC_SELECT }>;

export function serializeUser(user: SelectedUser) {
  return {
    ...user,
    createdAt: user.createdAt.toISOString(),
    updatedAt: user.updatedAt.toISOString(),
  };
}

function handleUniqueConflict(error: unknown): never {
  if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
    throw conflict("Un compte utilise deja cet e-mail, ce telephone ou cet identifiant");
  }
  throw error;
}

export async function registerUser(
  prisma: PrismaClient,
  input: z.infer<typeof registerBodySchema>,
) {
  const isAgentRequest = input.accountType === "AGENT";
  const passwordHash = await hashPassword(input.password);

  try {
    const user = await prisma.user.create({
      data: {
        fullName: input.fullName ?? null,
        username: input.username ?? null,
        email: input.email ?? null,
        phone: input.phone ?? null,
        passwordHash,
        role: isAgentRequest ? "AGENT" : "CITOYEN",
        agentRequestStatus: isAgentRequest ? "PENDING" : "NONE",
        preferredLanguage: input.preferredLanguage,
        isActive: !isAgentRequest,
      },
      select: USER_PUBLIC_SELECT,
    });

    return {
      user: serializeUser(user),
      message: isAgentRequest
        ? "Demande d'inscription AGENT enregistree. Votre compte sera active apres validation par un administrateur."
        : "Compte citoyen cree avec succes.",
    };
  } catch (error) {
    handleUniqueConflict(error);
  }
}

export async function authenticateUser(
  prisma: PrismaClient,
  signToken: (payload: { sub: string; role: UserRole }) => string,
  expiresIn: string,
  input: z.infer<typeof loginBodySchema>,
) {
  const rawIdentifier = input.identifier.trim();
  const normalizedEmail = rawIdentifier.toLowerCase();
  const normalizedPhone = rawIdentifier.replace(/[\s()-]/g, "");

  const user = await prisma.user.findFirst({
    where: {
      OR: [
        { email: normalizedEmail },
        { phone: normalizedPhone },
        { username: rawIdentifier },
      ],
    },
    select: {
      ...USER_PUBLIC_SELECT,
      passwordHash: true,
    },
  });

  if (!user || !(await verifyPassword(input.password, user.passwordHash))) {
    throw unauthorized("Identifiants invalides");
  }

  if (user.agentRequestStatus === "PENDING") {
    throw forbidden(
      "Votre demande d'inscription AGENT est en attente de validation par un administrateur",
      "ACCOUNT_PENDING",
    );
  }

  if (!user.isActive) {
    throw forbidden("Ce compte est desactive", "ACCOUNT_DISABLED");
  }

  const { passwordHash: _, ...publicUser } = user;
  const accessToken = signToken({ sub: user.id, role: user.role });

  return {
    accessToken,
    tokenType: "Bearer" as const,
    expiresIn,
    user: serializeUser(publicUser),
  };
}

export async function getProfile(prisma: PrismaClient, userId: string) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: USER_PUBLIC_SELECT,
  });
  if (!user) throw notFound("Utilisateur");
  return serializeUser(user);
}

export async function updateProfile(
  prisma: PrismaClient,
  userId: string,
  input: z.infer<typeof updateProfileBodySchema>,
) {
  const current = await prisma.user.findUnique({
    where: { id: userId },
    select: { email: true, phone: true },
  });
  if (!current) throw notFound("Utilisateur");

  const nextEmail = input.email === undefined ? current.email : input.email;
  const nextPhone = input.phone === undefined ? current.phone : input.phone;
  if (!nextEmail && !nextPhone) {
    throw new HttpError(
      400,
      "VALIDATION_ERROR",
      "Le compte doit conserver au moins une adresse e-mail ou un numero de telephone",
    );
  }

  try {
    const updated = await prisma.user.update({
      where: { id: userId },
      data: {
        ...(input.fullName !== undefined && { fullName: input.fullName }),
        ...(input.username !== undefined && { username: input.username }),
        ...(input.email !== undefined && { email: input.email }),
        ...(input.phone !== undefined && { phone: input.phone }),
        ...(input.preferredLanguage !== undefined && { preferredLanguage: input.preferredLanguage }),
      },
      select: USER_PUBLIC_SELECT,
    });
    return serializeUser(updated);
  } catch (error) {
    handleUniqueConflict(error);
  }
}

export async function changePassword(
  prisma: PrismaClient,
  userId: string,
  input: z.infer<typeof changePasswordBodySchema>,
) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { passwordHash: true },
  });
  if (!user) throw notFound("Utilisateur");

  const valid = await verifyPassword(input.currentPassword, user.passwordHash);
  if (!valid) {
    throw unauthorized("Mot de passe actuel incorrect");
  }

  const passwordHash = await hashPassword(input.newPassword);
  await prisma.user.update({
    where: { id: userId },
    data: { passwordHash },
  });

  return { message: "Mot de passe mis a jour avec succes." };
}

export async function registerDeviceToken(
  prisma: PrismaClient,
  userId: string,
  input: z.infer<typeof registerDeviceBodySchema>,
) {
  const now = new Date();
  const device = await prisma.deviceToken.upsert({
    where: { token: input.token },
    create: {
      userId,
      token: input.token,
      platform: input.platform,
      isActive: true,
      lastSeenAt: now,
    },
    update: {
      userId,
      platform: input.platform,
      isActive: true,
      lastSeenAt: now,
    },
  });

  return {
    id: device.id,
    token: device.token,
    platform: device.platform,
    isActive: device.isActive,
    lastSeenAt: device.lastSeenAt ? device.lastSeenAt.toISOString() : null,
    createdAt: device.createdAt.toISOString(),
  };
}

export async function removeDeviceToken(prisma: PrismaClient, userId: string, token: string) {
  const existing = await prisma.deviceToken.findUnique({
    where: { token },
    select: { id: true, userId: true },
  });
  if (!existing || existing.userId !== userId) {
    throw notFound("Appareil");
  }
  await prisma.deviceToken.delete({ where: { id: existing.id } });
  return { message: "Appareil supprime." };
}
