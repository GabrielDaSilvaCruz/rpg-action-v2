import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { PrismaService } from '../../infra/database/prisma.service';
import { AiController } from './ai.controller';
import { AiService } from './ai.service';
import { JwtAuthGuard } from './jwt-auth.guard';

@Module({
  imports: [AuthModule],
  controllers: [AiController],
  providers: [AiService, JwtAuthGuard, PrismaService],
  exports: [AiService],
})
export class AiModule {}
