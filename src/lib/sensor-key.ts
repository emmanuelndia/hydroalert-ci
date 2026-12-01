import { createHash, randomBytes } from "node:crypto";

const SENSOR_KEY_PREFIX = "ha_sensor_";

export function hashSensorAccessKey(plainKey: string): string {
  return createHash("sha256").update(plainKey, "utf8").digest("hex");
}

/**
 * Genere une cle d'acces aleatoire pour un capteur et son empreinte SHA-256.
 * La cle en clair n'est retournee qu'a la creation ou lors d'une rotation.
 */
export function generateSensorAccessKey(): { plainKey: string; hash: string } {
  const plainKey = `${SENSOR_KEY_PREFIX}${randomBytes(24).toString("hex")}`;
  return {
    plainKey,
    hash: hashSensorAccessKey(plainKey),
  };
}
