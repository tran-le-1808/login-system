export enum AIProviderType {
  GROQ = 'groq',
  GEMINI = 'gemini',
  DEEPSEEK = 'deepseek',
  OLLAMA = 'ollama',
}

export interface AIConversationMetadata {
  provider: AIProviderType;
  model: string;
  title?: string;
}
