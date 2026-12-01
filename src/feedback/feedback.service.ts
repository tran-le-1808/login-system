import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { isValidObjectId, Model, Types } from 'mongoose';
import { Feedback, FeedbackDocument } from './feedback.entity';
import { CreateFeedbackDto } from './dto/create-feedback.dto';

/** Khoảng cách tối thiểu giữa hai góp ý của cùng một người (chống spam) */
export const FEEDBACK_COOLDOWN_MS = 30_000;
const MAX_LIMIT = 50;

interface Author {
  _id: Types.ObjectId | string;
  name?: string;
  avatar?: string;
}
interface FeedbackLean {
  _id: Types.ObjectId | string;
  author: Author | null;
  content: string;
  category: string;
  likes: (Types.ObjectId | string)[];
  createdAt?: Date;
}

export interface FeedbackView {
  _id: string;
  author: { _id: string; name: string; avatar?: string };
  content: string;
  category: string;
  likeCount: number;
  likedByMe: boolean;
  mine: boolean;
  createdAt?: Date;
}

export function toView(f: FeedbackLean, me: string): FeedbackView {
  const authorId = f.author ? String(f.author._id) : '';
  return {
    _id: String(f._id),
    author: {
      _id: authorId,
      name: f.author?.name ?? 'Người dùng đã xoá',
      avatar: f.author?.avatar,
    },
    content: f.content,
    category: f.category,
    likeCount: f.likes.length,
    likedByMe: f.likes.some((id) => String(id) === me),
    mine: authorId === me,
    createdAt: f.createdAt,
  };
}

@Injectable()
export class FeedbackService {
  constructor(
    @InjectModel(Feedback.name)
    private readonly model: Model<FeedbackDocument>,
  ) {}

  async list(me: string, page = 1, limit = 20) {
    const p = Math.max(1, Math.floor(page) || 1);
    const l = Math.min(MAX_LIMIT, Math.max(1, Math.floor(limit) || 20));
    const [rows, total] = await Promise.all([
      this.model
        .find()
        .sort({ createdAt: -1 })
        .skip((p - 1) * l)
        .limit(l)
        .populate('author', 'name avatar')
        .lean<FeedbackLean[]>()
        .exec(),
      this.model.countDocuments().exec(),
    ]);
    return { items: rows.map((r) => toView(r, me)), total, page: p, limit: l };
  }

  async create(me: string, dto: CreateFeedbackDto) {
    const last = await this.model
      .findOne({ author: me })
      .sort({ createdAt: -1 })
      .select('createdAt')
      .lean<{ createdAt?: Date }>()
      .exec();
    if (
      last?.createdAt &&
      Date.now() - new Date(last.createdAt).getTime() < FEEDBACK_COOLDOWN_MS
    )
      throw new BadRequestException(
        'Bạn vừa gửi góp ý, đợi chút rồi gửi tiếp nhé',
      );
    const doc = await this.model.create({
      author: new Types.ObjectId(me),
      content: dto.content,
      category: dto.category ?? 'idea',
    });
    const full = await this.model
      .findById(doc._id)
      .populate('author', 'name avatar')
      .lean<FeedbackLean>()
      .exec();
    return toView(full!, me);
  }

  async toggleLike(me: string, id: string) {
    if (!isValidObjectId(id)) throw new NotFoundException('Không có góp ý này');
    const f = await this.model.findById(id).select('likes').lean().exec();
    if (!f) throw new NotFoundException('Không có góp ý này');
    const liked = f.likes.some((x) => String(x) === me);
    const updated = await this.model
      .findByIdAndUpdate(
        id,
        liked
          ? { $pull: { likes: new Types.ObjectId(me) } }
          : { $addToSet: { likes: new Types.ObjectId(me) } },
        { new: true },
      )
      .populate('author', 'name avatar')
      .lean<FeedbackLean>()
      .exec();
    if (!updated) throw new NotFoundException('Không có góp ý này');
    return toView(updated, me);
  }

  async remove(me: string, id: string) {
    if (!isValidObjectId(id)) throw new NotFoundException('Không có góp ý này');
    const f = await this.model.findById(id).select('author').lean().exec();
    if (!f) throw new NotFoundException('Không có góp ý này');
    if (String(f.author) !== me)
      throw new ForbiddenException('Chỉ người viết mới xoá được góp ý này');
    await this.model.deleteOne({ _id: id }).exec();
    return { ok: true };
  }
}
