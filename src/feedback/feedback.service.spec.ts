import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { Types } from 'mongoose';
import { FeedbackService, toView } from './feedback.service';

const ME = new Types.ObjectId().toHexString();
const OTHER = new Types.ObjectId().toHexString();

/** Chuỗi truy vấn mongoose giả -> value */
const chain = <T>(value: T) => {
  const c: Record<string, jest.Mock> = {};
  for (const k of ['select', 'sort', 'limit', 'skip', 'lean', 'populate'])
    c[k] = jest.fn(() => c);
  c.exec = jest.fn(() => Promise.resolve(value));
  return c;
};

function setup(last: { createdAt?: Date } | null = null) {
  const model = {
    find: jest.fn(() => chain([])),
    countDocuments: jest.fn(() => chain(0)),
    findOne: jest.fn(() => chain(last)),
    create: jest.fn((doc: Record<string, unknown>) =>
      Promise.resolve({ _id: 'f1', ...doc }),
    ),
    findById: jest.fn(() =>
      chain({
        _id: 'f1',
        author: { _id: OTHER, name: 'B' },
        content: 'hay',
        category: 'idea',
        likes: [],
      }),
    ),
    findByIdAndUpdate: jest.fn<
      ReturnType<typeof chain>,
      [string, Record<string, unknown>, unknown?]
    >(() => chain<unknown>(null)),
    deleteOne: jest.fn(() => chain({})),
  };
  return { svc: new FeedbackService(model as never), model };
}

describe('FeedbackService', () => {
  it('toView: đếm like, likedByMe, mine', () => {
    const v = toView(
      {
        _id: 'x',
        author: { _id: ME, name: 'A' },
        content: 'c',
        category: 'bug',
        likes: [OTHER, ME],
      },
      ME,
    );
    expect(v).toMatchObject({ likeCount: 2, likedByMe: true, mine: true });
  });

  it('tạo góp ý khi chưa gửi gần đây', async () => {
    const { svc, model } = setup(null);
    await svc.create(ME, { content: 'Thêm game mới', category: 'game' });
    expect(model.create).toHaveBeenCalledWith(
      expect.objectContaining({ content: 'Thêm game mới', category: 'game' }),
    );
  });

  it('chặn gửi liên tục trong thời gian chờ', async () => {
    const { svc } = setup({ createdAt: new Date() });
    await expect(svc.create(ME, { content: 'x' })).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });

  it('không cho xoá góp ý của người khác', async () => {
    const { svc, model } = setup();
    model.findById.mockReturnValue(chain({ _id: 'f1', author: OTHER }));
    await expect(
      svc.remove(ME, new Types.ObjectId().toHexString()),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('like rồi bỏ like dùng $addToSet / $pull', async () => {
    const { svc, model } = setup();
    const id = new Types.ObjectId().toHexString();
    const doc = {
      _id: id,
      author: { _id: OTHER },
      content: 'c',
      category: 'idea',
      likes: [] as string[],
    };
    model.findById.mockReturnValue(chain(doc));
    model.findByIdAndUpdate.mockReturnValue(chain({ ...doc, likes: [ME] }));
    const v = await svc.toggleLike(ME, id);
    expect(v.likedByMe).toBe(true);
    expect(model.findByIdAndUpdate.mock.calls[0][1]).toHaveProperty(
      '$addToSet',
    );
    model.findById.mockReturnValue(chain({ ...doc, likes: [ME] }));
    model.findByIdAndUpdate.mockReturnValue(chain(doc));
    await svc.toggleLike(ME, id);
    expect(model.findByIdAndUpdate.mock.calls[1][1]).toHaveProperty('$pull');
  });
});
