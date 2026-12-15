import { z } from "zod"
import { FastifyRequest, FastifyReply } from "fastify"
import { InvalidCredentialsError } from "@/services/errors/invalid-credentials-error"
import { makeAuthenticateService } from "@/services/factories/make-authenticate-service"
import { issueAuthTokens } from "@/http/utils/issue-auth-tokens"
import { PrismaRefreshTokensRepository } from "@/repositories/prisma/prisma-refresh-tokens-repository"
import { isEmailAllowed } from "@/http/utils/allowed-emails"

export async function authenticate(request: FastifyRequest, reply: FastifyReply) {
  const authenticateBodySchema = z.object({
    email: z.string().email(),
    password: z.string().min(6),
  })

  const { email, password } = authenticateBodySchema.parse(request.body)

  // Mesma resposta de credencial errada: não revela quais e-mails existem
  if (!isEmailAllowed(email)) {
    return reply.status(400).send({ message: new InvalidCredentialsError().message })
  }

  try {
    const authenticateService = makeAuthenticateService()

    const { user } = await authenticateService.execute({
      email,
      password
    })

    const { token, refreshToken } = await issueAuthTokens(
      reply,
      new PrismaRefreshTokensRepository(),
      user,
    )

    return reply
      .setRefreshTokenCookie(refreshToken)
      .status(200)
      .send({
        user: {
          id: user.id,
          name: user.name,
          email: user.email,
          avatar: user.avatar
        },
        token
      })
  } catch (error) {
    if(error instanceof InvalidCredentialsError){
      return reply.status(400).send({ message: error.message})
    }
    
    throw error
  }
}