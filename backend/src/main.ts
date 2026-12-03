import { NestFactory } from '@nestjs/core';
import { FastifyAdapter, NestFastifyApplication } from '@nestjs/platform-fastify';
import { ValidationPipe } from '@nestjs/common';
import { WsAdapter } from '@nestjs/platform-ws';
import fastifyStatic from '@fastify/static';
import * as path from 'path';
import * as fs from 'fs';
import { AppModule } from './app.module';

async function bootstrap() {
  const app = await NestFactory.create<NestFastifyApplication>(
    AppModule,
    new FastifyAdapter({
      logger: true,
      bodyLimit: 500 * 1024 * 1024, // 500MB para modelos 3D grandes (.OBJ/.STL/.GLB) e mapas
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

  app.enableCors({
    origin: '*',
    credentials: true,
    methods: ['GET', 'HEAD', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
  });

  const uploadDir = path.resolve(process.cwd(), 'uploads');
  if (!fs.existsSync(uploadDir)) {
    fs.mkdirSync(uploadDir, { recursive: true });
  }

  await app.register(fastifyStatic, {
    root: uploadDir,
    prefix: '/uploads/',
  });

  const catalogDir = path.resolve(process.cwd(), 'catalog-assets');
  if (fs.existsSync(catalogDir)) {
    await app.register(fastifyStatic, {
      root: catalogDir,
      prefix: '/catalog-assets/',
      decorateReply: false,
    });
  }

  app.useWebSocketAdapter(new WsAdapter(app));

  const port = process.env.PORT || 3001;
  await app.listen(port, '0.0.0.0');
  console.log(`🚀 RPG Action NestJS Backend running on http://0.0.0.0:${port}`);
}

bootstrap();
