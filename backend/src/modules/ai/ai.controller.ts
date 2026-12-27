import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Post,
  Put,
  UseGuards,
} from '@nestjs/common';
import { AiProvider, GenerateAiResponseDto, SaveAiProviderDto } from './ai.dto';
import { AiService } from './ai.service';
import { AiUser, JwtAuthGuard } from './jwt-auth.guard';

@Controller('ai')
@UseGuards(JwtAuthGuard)
export class AiController {
  constructor(private readonly aiService: AiService) {}

  @Get('settings')
  getSettings(@AiUser() user: { id: string }) {
    return this.aiService.getSettings(user.id);
  }

  @Get('ollama/status')
  getOllamaStatus() {
    return this.aiService.getLocalOllamaStatus();
  }

  @Put('settings')
  saveSettings(@AiUser() user: { id: string }, @Body() dto: SaveAiProviderDto) {
    return this.aiService.saveSettings(user.id, dto);
  }

  @Delete('settings/:provider')
  deleteSettings(
    @AiUser() user: { id: string },
    @Param('provider') provider: AiProvider
  ) {
    return this.aiService.deleteSettings(user.id, provider);
  }

  @Post('chat')
  chat(@AiUser() user: { id: string }, @Body() dto: GenerateAiResponseDto) {
    return this.aiService.chat(user.id, dto);
  }
}
