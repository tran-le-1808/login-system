import { ConfigService } from '@nestjs/config';
import {
  DeepSeekProvider,
  readOpenAIStream,
} from './providers/deepseek.provider';
import { AI_BOTS, botOf, isAIBotProvider } from './schemas/ai-message.schema';

/** Luồng byte giả, cắt ngẫu nhiên giữa các dòng như mạng thật */
function streamOf(parts: string[]) {
  const enc = new TextEncoder();
  return new ReadableStream<Uint8Array>({
    start(c) {
      for (const p of parts) c.enqueue(enc.encode(p));
      c.close();
    },
  });
}
const sse = (obj: unknown) => `data: ${JSON.stringify(obj)}\n\n`;
const delta = (content: string | null, reasoning?: string) => ({
  choices: [{ delta: { content, reasoning_content: reasoning ?? null } }],
});

function provider(env: Record<string, string>) {
  const cfg = { get: (k: string) => env[k] } as unknown as ConfigService;
  return new DeepSeekProvider(cfg);
}

describe('đọc luồng DeepSeek (chuẩn OpenAI)', () => {
  it('ghép đúng chữ dù gói tin bị cắt giữa dòng, bỏ phần suy nghĩ, dừng ở [DONE]', async () => {
    const raw =
      sse(delta(null, 'để xem nào…')) +
      sse(delta('Xin ')) +
      sse(delta('chào 👋')) +
      'data: [DONE]\n\n' +
      sse(delta('không được đọc'));
    const parts = [raw.slice(0, 17), raw.slice(17, 60), raw.slice(60)];
    const out: string[] = [];
    await readOpenAIStream(streamOf(parts), (c) => out.push(c));
    expect(out.join('')).toBe('Xin chào 👋');
  });

  it('bỏ qua dòng hỏng và dòng chú thích', async () => {
    const out: string[] = [];
    await readOpenAIStream(
      streamOf([': keep-alive\n\n', 'data: {hỏng\n\n', sse(delta('ok'))]),
      (c) => out.push(c),
    );
    expect(out).toEqual(['ok']);
  });
});

describe('DeepSeekProvider', () => {
  const realFetch = global.fetch;
  afterEach(() => {
    global.fetch = realFetch;
  });

  it('thiếu khoá thì báo rõ, không gọi mạng', async () => {
    const spy = jest.fn();
    global.fetch = spy;
    await expect(
      provider({}).chat([{ role: 'user', content: 'hi' }]),
    ).rejects.toThrow('DEEPSEEK_API_KEY');
    expect(spy).not.toHaveBeenCalled();
  });

  it('gửi đúng địa chỉ, khoá, mô hình mặc định và giữ vai trò system', async () => {
    const spy = jest
      .fn()
      .mockResolvedValue(
        new Response(
          JSON.stringify({ choices: [{ message: { content: 'chào bạn' } }] }),
          { status: 200 },
        ),
      );
    global.fetch = spy;
    const text = await provider({ DEEPSEEK_API_KEY: 'k' }).chat([
      { role: 'system', content: 'sys' },
      { role: 'user', content: 'hi' },
    ]);
    expect(text).toBe('chào bạn');
    const [url, init] = spy.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('https://api.deepseek.com/chat/completions');
    expect((init.headers as Record<string, string>).Authorization).toBe(
      'Bearer k',
    );
    const body = JSON.parse(init.body as string) as {
      model: string;
      stream: boolean;
      messages: { role: string }[];
    };
    expect(body.model).toBe('deepseek-flash');
    expect(body.stream).toBe(false);
    expect(body.messages.map((m) => m.role)).toEqual(['system', 'user']);
  });

  it('stream: trả từng đoạn chữ', async () => {
    global.fetch = jest
      .fn()
      .mockResolvedValue(
        new Response(
          streamOf([sse(delta('Một ')), sse(delta('hai')), 'data: [DONE]\n\n']),
          { status: 200 },
        ),
      );
    const out: string[] = [];
    await provider({
      DEEPSEEK_API_KEY: 'k',
      DEEPSEEK_MODEL: 'deepseek-v4-pro',
    }).stream([{ role: 'user', content: 'đếm' }], (c) => out.push(c));
    expect(out.join('')).toBe('Một hai');
    const [, init] = (global.fetch as jest.Mock).mock.calls[0] as [
      string,
      RequestInit,
    ];
    const body = JSON.parse(init.body as string) as {
      model: string;
      stream: boolean;
    };
    expect(body).toMatchObject({ model: 'deepseek-v4-pro', stream: true });
  });

  it('sai khoá (401) báo lỗi ngay, không thử lại', async () => {
    const spy = jest
      .fn()
      .mockResolvedValue(new Response('{"error":"bad key"}', { status: 401 }));
    global.fetch = spy;
    await expect(
      provider({ DEEPSEEK_API_KEY: 'k' }).chat([
        { role: 'user', content: 'x' },
      ]),
    ).rejects.toThrow('401');
    expect(spy).toHaveBeenCalledTimes(1);
  });
});

describe('bot AI', () => {
  it('mỗi nhà cung cấp một bot riêng, nhận ra bot trong hội thoại', () => {
    expect(AI_BOTS.gemini).toBe('AI_ASSISTANT');
    expect(botOf(['u1', 'AI_DEEPSEEK'])).toBe('deepseek');
    expect(botOf(['u1', 'AI_ASSISTANT'])).toBe('gemini');
    expect(botOf(['u1', 'u2'])).toBeNull();
    expect(isAIBotProvider('deepseek')).toBe(true);
    expect(isAIBotProvider('openai')).toBe(false);
  });
});
