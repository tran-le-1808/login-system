import { MessageType } from 'src/chat/entities/message.entity';

/** Bot Gemini (giữ id cũ để các hội thoại cũ vẫn dùng được) */
export const AI_BOT_ID = 'AI_ASSISTANT';

/** Mỗi nhà cung cấp AI là một "người" riêng trong hội thoại -> lịch sử chat tách biệt */
export const AI_BOTS = {
  gemini: AI_BOT_ID,
  deepseek: 'AI_DEEPSEEK',
} as const;
export type AIBotProvider = keyof typeof AI_BOTS;
export const AI_BOT_IDS: string[] = Object.values(AI_BOTS);

export function isAIBotProvider(v: unknown): v is AIBotProvider {
  return typeof v === 'string' && v in AI_BOTS;
}
/** Bot nào trong danh sách người tham gia (null nếu không phải hội thoại AI) */
export function botOf(participants: string[]): AIBotProvider | null {
  for (const [provider, id] of Object.entries(AI_BOTS))
    if (participants.includes(id)) return provider as AIBotProvider;
  return null;
}

export const AI_MESSAGE_TYPE = MessageType.TEXT;

export type AIMessageSender = 'user' | 'assistant';

export interface AIMessageMetadata {
  sender: AIMessageSender;
  model?: string;
  provider?: string;
}
