import {
  CanActivate,
  createParamDecorator,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { FastifyRequest } from 'fastify';

export interface AuthenticatedAiRequest extends FastifyRequest {
  aiUser?: { id: string; email: string };
}

@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(private readonly jwtService: JwtService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<AuthenticatedAiRequest>();
    const authorization = request.headers.authorization;
    const token =
      typeof authorization === 'string' && authorization.startsWith('Bearer ')
        ? authorization.slice(7)
        : '';
    if (!token) throw new UnauthorizedException('Entre na sua conta para usar o assistente de IA.');

    try {
      const payload = await this.jwtService.verifyAsync<{ sub?: string; email?: string }>(token);
      if (!payload.sub || !payload.email) throw new Error('Invalid JWT payload');
      request.aiUser = { id: payload.sub, email: payload.email };
      return true;
    } catch {
      throw new UnauthorizedException('Sua sessão expirou. Entre novamente.');
    }
  }
}

export const AiUser = createParamDecorator(
  (_: unknown, context: ExecutionContext): NonNullable<AuthenticatedAiRequest['aiUser']> => {
    const request = context.switchToHttp().getRequest<AuthenticatedAiRequest>();
    if (!request.aiUser) throw new UnauthorizedException('Sessão inválida.');
    return request.aiUser;
  },
);
