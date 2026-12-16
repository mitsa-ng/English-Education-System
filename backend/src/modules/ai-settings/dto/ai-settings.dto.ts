import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsBoolean, IsIn, IsOptional, IsString, MaxLength, MinLength } from 'class-validator';
import type { LlmProviderType } from '../../../infrastructure/analyzer-client/analysis-engine.interface';

export const AI_PROVIDERS: LlmProviderType[] = [
  'chatgpt_oauth',
  'web_subscription',
  'ollama',
  'openai',
  'anthropic',
  'gemini',
  'openrouter',
  'custom',
];

export const AI_AUTH_METHODS = ['oauth_chatgpt', 'web_subscription', 'api_key', 'oauth_openrouter', 'none'] as const;
export type AiAuthMethod = (typeof AI_AUTH_METHODS)[number];

export class SaveAiSettingsDto {
  @ApiProperty({ enum: AI_PROVIDERS })
  @IsIn(AI_PROVIDERS)
  provider!: LlmProviderType;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(100)
  displayName?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(500)
  baseUrl?: string;

  @ApiPropertyOptional({ description: '留空代表沿用已儲存的金鑰' })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  apiKey?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  clearApiKey?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(120)
  model?: string;

  @ApiPropertyOptional({ enum: AI_AUTH_METHODS })
  @IsOptional()
  @IsIn(AI_AUTH_METHODS)
  authMethod?: AiAuthMethod;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isEnabled?: boolean;
}

export class TestAiConnectionDto {
  @ApiPropertyOptional({ enum: AI_PROVIDERS })
  @IsOptional()
  @IsIn(AI_PROVIDERS)
  provider?: LlmProviderType;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(500)
  baseUrl?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(500)
  apiKey?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(120)
  model?: string;
}

export class OpenRouterExchangeDto {
  @ApiProperty()
  @IsString()
  @MinLength(1)
  @MaxLength(512)
  code!: string;

  @ApiProperty()
  @IsString()
  @MinLength(1)
  @MaxLength(512)
  codeVerifier!: string;
}

export class ChatGptOAuthStartDto {
  @ApiProperty()
  @IsString()
  @MinLength(1)
  @MaxLength(500)
  redirectUri!: string;

  @ApiProperty()
  @IsString()
  @MinLength(1)
  @MaxLength(512)
  codeChallenge!: string;

  @ApiProperty()
  @IsString()
  @MinLength(1)
  @MaxLength(512)
  state!: string;
}

export class ChatGptOAuthExchangeDto {
  @ApiProperty()
  @IsString()
  @MinLength(1)
  @MaxLength(512)
  code!: string;

  @ApiProperty()
  @IsString()
  @MinLength(1)
  @MaxLength(512)
  codeVerifier!: string;

  @ApiProperty()
  @IsString()
  @MinLength(1)
  @MaxLength(500)
  redirectUri!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(256)
  clientId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(128)
  extAgentHostId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(120)
  model?: string;
}

export class FetchAiModelsDto {
  @ApiPropertyOptional({ enum: AI_PROVIDERS })
  @IsOptional()
  @IsIn(AI_PROVIDERS)
  provider?: LlmProviderType;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(500)
  baseUrl?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(500)
  apiKey?: string;

  @ApiPropertyOptional({ description: '僅回傳免費可用模型（如 OpenRouter :free、Ollama、Gemini 免費層）' })
  @IsOptional()
  @IsBoolean()
  freeOnly?: boolean;
}
