import fastify from "fastify";
import fastifyCookie from "@fastify/cookie";
import fastifyCors from "@fastify/cors";
import fastifyMultipart from "@fastify/multipart";
import fastifyRateLimit from "@fastify/rate-limit";
import { usersRoutes } from "./http/controllers/users/routes";
import { financialDataRoutes } from "./http/controllers/financial-data/routes";
import { transactionsRoutes } from "./http/controllers/transactions/routes";
import { creditCardRoutes } from "./http/controllers/credit-card/routes";
import { salaryRoutes } from "./http/controllers/salary/routes";
import { expensesRoutes } from "./http/controllers/expenses/routes";
import { recurringExpensesRoutes } from "./http/controllers/recurring-expenses/routes";
import { incomesRoutes } from "./http/controllers/incomes/routes";
import { monthlyInvestmentsRoutes } from "./http/controllers/monthly-investments/routes";
import { taxesRoutes } from "./http/controllers/taxes/routes";
import { importsRoutes } from "./http/controllers/imports/routes";
import { dashboardRoutes } from "./http/controllers/dashboard/routes";
import { paymentChecksRoutes } from "./http/controllers/payment-checks/routes";
import { ZodError } from "zod";
import { env } from "./env";
import fastifyJwt from "@fastify/jwt";

export const app = fastify({
  logger: env.NODE_ENV === "test" ? false : { level: "info" },
  // Atrás do proxy do Render: o IP real do cliente vem no X-Forwarded-For
  trustProxy: true,
});

// Limite só nas rotas marcadas (login/cadastro), contra tentativa de senha
app.register(fastifyRateLimit, { global: false });

app.register(fastifyCors, {
  origin:
    env.NODE_ENV === "production"
      ? env.FRONTEND_URL
        ? [env.FRONTEND_URL]
        : []
      : ["http://localhost:5173", "http://localhost:3000"],
  credentials: true,
  methods: ["GET", "POST", "PUT", "DELETE", "PATCH", "OPTIONS"],
});

app.register(fastifyJwt, {
  secret: env.JWT_SECRET,
  cookie: {
    cookieName: "refreshToken",
    signed: false,
  },
  sign: {
    expiresIn: "1h",
  },
});

app.register(fastifyCookie);

app.decorateReply("setRefreshTokenCookie", function (token: string) {
  return this.setCookie("refreshToken", token, {
    path: "/",
    secure: true,
    sameSite: "none",
    httpOnly: true,
  });
});

app.register(fastifyMultipart, {
  limits: {
    fileSize: 5 * 1024 * 1024, // 5MB
  },
});

app.register(usersRoutes);
app.register(financialDataRoutes);
app.register(transactionsRoutes);
app.register(creditCardRoutes);
app.register(salaryRoutes);
app.register(expensesRoutes);
app.register(recurringExpensesRoutes);
app.register(incomesRoutes);
app.register(monthlyInvestmentsRoutes);
app.register(taxesRoutes);
app.register(importsRoutes);
app.register(dashboardRoutes);
app.register(paymentChecksRoutes);

app.setErrorHandler((error, request, reply) => {
  if (error instanceof ZodError) {
    return reply
      .status(400)
      .send({ message: "Validation error", issues: error.format() });
  }

  request.log.error(error);

  return reply.status(500).send({ message: "Internal server error." });
});
