import { FastifyReply, FastifyRequest } from "fastify";

// Só aceita o access token do header Authorization. Sem `onlyCookie: false`
// explícito, o @fastify/jwt cairia no cookie do refresh token quando não há
// header: aí qualquer site poderia disparar requisições autenticadas com o
// cookie (CSRF) e o refresh token valeria como access token por 7 dias.
export async function verifyJWT(request: FastifyRequest, reply: FastifyReply) {
  const header = request.headers.authorization;
  if (!header || !/^Bearer\s+\S+$/i.test(header)) {
    return reply.status(401).send({ message: "Unauthorized." });
  }

  try {
    await request.jwtVerify();
  } catch {
    return reply.status(401).send({ message: "Unauthorized." });
  }

  // Refresh token (tem jti) não serve como access token
  if (request.user.jti) {
    return reply.status(401).send({ message: "Unauthorized." });
  }
}
