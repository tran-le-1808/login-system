// src/ai/providers/deepseek.provider.ts

import { Injectable, InternalServerErrorException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

import { AIChatOptions, AIMessage, AIProvider } from './ai.provider';

/** API DeepSeek theo chuẩn OpenAI Chat Completions (https://api-docs.deepseek.com) */
const DEFAULT_BASE_URL = 'https://api.deepseek.com';
const DEFAULT_MODEL = 'deepseek-flash';

interface DeepSeekChoice {
  message?: { content?: string | null };
  delta?: { content?: string | null; reasoning_content?: string | null };
}
interface DeepSeekResponse {
  choices?: DeepSeekChoice[];
}

/** Đọc luồng SSE "data: {...}" / "data: [DONE]", trả từng đoạn chữ trả lời (bỏ phần suy nghĩ) */
export async function readOpenAIStream(
  body: ReadableStream<Uint8Array>,
  onChunk: (chunk: string) => void,
): Promise<void> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  const handle = (line: string): boolean => {
    const trimmed = line.trim();
    if (!trimmed.startsWith('data:')) return false;
    const data = trimmed.slice(5).trim();
    if (data === '[DONE]') return true;
    if (!data) return false;
    try {
      const parsed = JSON.parse(data) as DeepSeekResponse;
      const content = parsed.choices?.[0]?.delta?.content;
      if (content) onChunk(content);
    } catch {
      // bỏ qua đoạn SSE hỏng
    }
    return false;
  };

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split('\n');
    buffer = lines.pop() ?? '';
    for (const line of lines) {
      if (handle(line)) {
        await reader.cancel().catch(() => undefined);
        return;
      }
    }
  }
  if (buffer) handle(buffer);
}

@Injectable()
export class DeepSeekProvider implements AIProvider {
  private readonly apiKey: string;
  private readonly model: string;
  private readonly baseUrl: string;

  constructor(private readonly configService: ConfigService) {
    this.apiKey = this.configService.get<string>('DEEPSEEK_API_KEY') || '';
    this.model =
      this.configService.get<string>('DEEPSEEK_MODEL') || DEFAULT_MODEL;
    this.baseUrl = (
      this.configService.get<string>('DEEPSEEK_BASE_URL') || DEFAULT_BASE_URL
    ).replace(/\/+$/, '');
  }

  get modelName() {
    return this.model;
  }

  private sleep(ms: number) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  private async request(body: Record<string, unknown>, maxRetries = 2) {
    if (!this.apiKey) {
      throw new InternalServerErrorException(
        'DeepSeek chưa được cấu hình (thiếu DEEPSEEK_API_KEY)',
      );
    }
    for (let attempt = 0; ; attempt++) {
      const response = await fetch(`${this.baseUrl}/chat/completions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${this.apiKey}`,
        },
        body: JSON.stringify(body),
      });
      if (response.ok) return response;

      const errorText = await response.text();
      // 429 quá tải / 5xx máy chủ bận: thử lại; 401 sai khoá, 402 hết số dư, 400 sai yêu cầu: báo luôn
      const retryable = response.status === 429 || response.status >= 500;
      if (!retryable || attempt >= maxRetries) {
        throw new InternalServerErrorException(
          `DeepSeek API error ${response.status}: ${errorText.slice(0, 300)}`,
        );
      }
      const delay = 1000 * 2 ** attempt;
      console.warn(
        `[DeepSeek] ${response.status}, retry ${attempt + 1}/${maxRetries} after ${delay}ms`,
      );
      await this.sleep(delay);
    }
  }

  private body(messages: AIMessage[], options?: AIChatOptions, stream = false) {
    return {
      model: this.model,
      messages: messages.map((m) => ({ role: m.role, content: m.content })),
      temperature: options?.temperature ?? 0.7,
      max_tokens: options?.maxTokens ?? 2048,
      stream,
    };
  }

  async chat(messages: AIMessage[], options?: AIChatOptions): Promise<string> {
    const response = await this.request(this.body(messages, options));
    const data = (await response.json()) as DeepSeekResponse;
    return data.choices?.[0]?.message?.content ?? '';
  }

  async stream(
    messages: AIMessage[],
    onChunk: (chunk: string) => void,
    options?: AIChatOptions,
  ): Promise<void> {
    const response = await this.request(this.body(messages, options, true));
    if (!response.body) {
      throw new InternalServerErrorException('DeepSeek response body is empty');
    }
    await readOpenAIStream(response.body, onChunk);
  }
}
