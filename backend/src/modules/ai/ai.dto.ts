import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsIn,
  IsNotEmpty,
  IsObject,
  IsOptional,
  IsString,
  MaxLength,
  ValidateNested,
} from 'class-validator';

export const AI_PROVIDERS = [
  'ollama',
  'openai',
  'gemini',
  'anthropic',
  'groq',
  'openrouter',
  'kafox',
  'openai-compatible',
] as const;
export type AiProvider = (typeof AI_PROVIDERS)[number];
export type AiTask = 'session' | 'scenario' | 'character-sheet' | 'rig-map';

export class SaveAiProviderDto {
  @IsIn(AI_PROVIDERS)
  provider: AiProvider;

  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  model: string;

  @IsOptional()
  @IsString()
  @MaxLength(4096)
  apiKey?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  baseUrl?: string;
}

export class AiChatMessageDto {
  @IsIn(['user', 'assistant'])
  role: 'user' | 'assistant';

  @IsString()
  @IsNotEmpty()
  @MaxLength(24000)
  content: string;

  @IsOptional()
  @IsString()
  @MaxLength(8000000)
  imageDataUrl?: string;
}

export class GenerateAiResponseDto {
  @IsIn(AI_PROVIDERS)
  provider: AiProvider;

  @IsIn(['session', 'scenario', 'character-sheet', 'rig-map'])
  task: AiTask;

  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(12)
  @ValidateNested({ each: true })
  @Type(() => AiChatMessageDto)
  messages: AiChatMessageDto[];

  @IsOptional()
  @IsObject()
  context?: Record<string, unknown>;
}
