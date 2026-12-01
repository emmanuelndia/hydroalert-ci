/** Erreur metier convertie en reponse HTTP par le gestionnaire d'erreurs global. */
export class HttpError extends Error {
  constructor(
    public readonly statusCode: number,
    public readonly code: string,
    message: string,
    public readonly details?: unknown,
  ) {
    super(message);
    this.name = "HttpError";
  }
}

export function notFound(resource: string) {
  return new HttpError(404, "NOT_FOUND", `${resource} introuvable`);
}

export function unauthorized(message = "Authentification requise") {
  return new HttpError(401, "UNAUTHORIZED", message);
}

export function forbidden(message = "Acces refuse pour ce role", code = "FORBIDDEN") {
  return new HttpError(403, code, message);
}

export function conflict(message: string) {
  return new HttpError(409, "CONFLICT", message);
}
