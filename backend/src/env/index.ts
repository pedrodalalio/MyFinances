import "dotenv/config";
import { z } from "zod";

const envSchema = z
  .object({
    NODE_ENV: z.enum(["dev", "test", "production"]).default("dev"),
    JWT_SECRET: z.string(),
    PORT: z.coerce.number().default(3333),
    FRONTEND_URL: z.string().url().optional(),
    BRAPI_TOKEN: z.string().optional(),
    // E-mails autorizados a criar conta e entrar, separados por vírgula ou ";".
    // Em produção, sem esta variável ninguém consegue se cadastrar.
    ALLOWED_EMAILS: z
      .string()
      .optional()
      .transform((value) =>
        (value ?? "")
          .split(/[,;\s]+/)
          .map((email) => email.trim().toLowerCase())
          .filter(Boolean),
      ),
  })
  .refine((env) => env.NODE_ENV !== "production" || !!env.FRONTEND_URL, {
    message:
      "FRONTEND_URL is required in production (CORS would block every origin without it)",
    path: ["FRONTEND_URL"],
  })
  .refine((env) => env.NODE_ENV !== "production" || env.JWT_SECRET.length >= 32, {
    message:
      "JWT_SECRET must have at least 32 characters in production (a weak secret lets anyone forge logins)",
    path: ["JWT_SECRET"],
  });

const _env = envSchema.safeParse(process.env);

if (_env.success === false) {
  console.error("❌ Invalid environment variables", _env.error.format());

  throw new Error("Invalid environment variables.");
}

export const env = _env.data;
