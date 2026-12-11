import "server-only";

import {
  createCipheriv,
  createDecipheriv,
  randomBytes,
  scryptSync,
} from "crypto";

function deriveVaultKey(): Buffer {
  const rawMaterial =
    process.env.MK_ERP_VAULT_SECRET ||
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    "";
  if (!rawMaterial || rawMaterial.length < 16) {
    throw new Error(
      "Missing server-side vault key material (MK_ERP_VAULT_SECRET or SUPABASE_SERVICE_ROLE_KEY)."
    );
  }
  return scryptSync(rawMaterial, "mk-erp-eta-vault-v1", 32);
}

export function encryptVaultSecret(plaintext: string): string {
  const key = deriveVaultKey();
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const encrypted = Buffer.concat([
    cipher.update(plaintext, "utf8"),
    cipher.final(),
  ]);
  const tag = cipher.getAuthTag();
  return `${iv.toString("hex")}:${tag.toString("hex")}:${encrypted.toString("hex")}`;
}

export function decryptVaultSecret(payload: string): string {
  const parts = payload.split(":");
  if (parts.length !== 3) {
    throw new Error("Invalid encrypted vault payload format.");
  }
  const [ivHex, tagHex, dataHex] = parts;
  const key = deriveVaultKey();
  const decipher = createDecipheriv(
    "aes-256-gcm",
    key,
    Buffer.from(ivHex, "hex")
  );
  decipher.setAuthTag(Buffer.from(tagHex, "hex"));
  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(dataHex, "hex")),
    decipher.final(),
  ]);
  return decrypted.toString("utf8");
}

export function maskCredentialId(value: string): string {
  const trimmed = value.trim();
  if (trimmed.length <= 6) {
    return trimmed ? `${trimmed.slice(0, 2)}****` : "";
  }
  return `${trimmed.slice(0, 4)}••••${trimmed.slice(-4)}`;
}
