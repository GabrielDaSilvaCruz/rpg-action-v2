import { NestFactory } from '@nestjs/core';
import { FastifyAdapter, NestFastifyApplication } from '@nestjs/platform-fastify';
import { ValidationPipe } from '@nestjs/common';
import { WsAdapter } from '@nestjs/platform-ws';
import fastifyStatic from '@fastify/static';
import * as path from 'path';
import * as fs from 'fs';
import { AppModule } from './app.module';

async function bootstrap() {
  const bodyLimitMb = Number(process.env.BODY_LIMIT_MB) || 500;
  const app = await NestFactory.create<NestFastifyApplication>(
    AppModule,
    new FastifyAdapter({
      logger: true,
      bodyLimit: bodyLimitMb * 1024 * 1024, // Padrão 500MB para modelos 3D grandes (.OBJ/.STL/.GLB) e mapas
    })
  );

  app.setGlobalPrefix('api');

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      transform: true,
      forbidNonWhitelisted: true,
    })
  );

  const rawAllowedOrigins = (process.env.ALLOWED_ORIGINS || '*').trim();
  const corsOrigin: string | string[] =
    !rawAllowedOrigins || rawAllowedOrigins === '*'
      ? '*'
      : rawAllowedOrigins
          .split(',')
          .map((item) => item.trim())
          .filter(Boolean);

  app.enableCors({
    origin: corsOrigin,
    credentials: true,
    methods: ['GET', 'HEAD', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
  });

  const uploadDir = path.resolve(process.env.UPLOAD_DIR || path.join(process.cwd(), 'uploads'));
  if (!fs.existsSync(uploadDir)) {
    fs.mkdirSync(uploadDir, { recursive: true });
  }

  // @fastify/static e o adaptador Nest podem resolver cópias distintas dos
  // tipos do Fastify; em runtime usam a mesma API de plugin.
  await app.register(fastifyStatic as any, {
    root: uploadDir,
    prefix: '/uploads/',
  });

  app.useWebSocketAdapter(new WsAdapter(app));

  const host = process.env.HOST || '0.0.0.0';
  const port = Number(process.env.PORT) || 3001;
  await app.listen(port, host);
  console.log(`🚀 RPG Action NestJS Backend running on http://${host}:${port}`);
}

bootstrap();
