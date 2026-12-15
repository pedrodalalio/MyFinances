import { FastifyInstance } from "fastify";
import { register } from './register'
import { authenticate } from './authenticate'
import { profile } from "./profile";
import { verifyJWT } from "@/http/middlewares/verify-jwt";
import { refresh } from "./refresh";
import { logout } from "./logout";

export async function usersRoutes(app: FastifyInstance) {
  // Auth routes - matching frontend expectations
  // 10 tentativas a cada 15 min por IP: suficiente para uso normal,
  // inviável para adivinhar senha
  const authRateLimit = {
    config: { rateLimit: { max: 10, timeWindow: "15 minutes" } },
  }

  app.post("/auth/register", authRateLimit, register)
  app.post("/auth/login", authRateLimit, authenticate)
  app.post("/auth/logout", logout)
  app.get("/auth/profile", { onRequest: [verifyJWT] }, profile)
  app.patch("/token/refresh", refresh)
}