import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { User, UserDocument } from 'src/users/entities/user.entity';
import { ChatGateway } from 'src/chat/chat.gateway';
import { FriendRequest, FriendRequestDocument } from './friend-request.entity';

const PUBLIC_FIELDS = '_id name avatar';
const MAX_FRIENDS = 1000;

export type FriendStatus =
  | 'self'
  | 'friends'
  | 'outgoing'
  | 'incoming'
  | 'none';

const oid = (id: string) => {
  if (!Types.ObjectId.isValid(id))
    throw new BadRequestException('ID không hợp lệ');
  return new Types.ObjectId(id);
};

type PublicUser = { _id: Types.ObjectId; name: string; avatar?: string };

@Injectable()
export class FriendsService {
  constructor(
    @InjectModel(User.name) private readonly userModel: Model<UserDocument>,
    @InjectModel(FriendRequest.name)
    private readonly requestModel: Model<FriendRequestDocument>,
    private readonly gateway: ChatGateway,
  ) {}

  private async publicUser(id: Types.ObjectId | string) {
    return this.userModel.findById(id).select(PUBLIC_FIELDS).lean<PublicUser>();
  }

  async listFriends(userId: string) {
    const me = await this.userModel
      .findById(oid(userId))
      .select('friends')
      .populate<{ friends: PublicUser[] }>('friends', PUBLIC_FIELDS)
      .lean();
    const friends = me?.friends ?? [];
    return friends
      .map((f) => ({
        _id: String(f._id),
        name: f.name,
        avatar: f.avatar,
        online: this.gateway.isUserOnline(String(f._id)),
      }))
      .sort(
        (a, b) =>
          Number(b.online) - Number(a.online) ||
          a.name.localeCompare(b.name, 'vi'),
      );
  }

  async listRequests(userId: string) {
    const me = oid(userId);
    const [incoming, outgoing] = await Promise.all([
      this.requestModel
        .find({ to: me })
        .sort({ createdAt: -1 })
        .populate<{ from: PublicUser }>('from', PUBLIC_FIELDS)
        .lean(),
      this.requestModel
        .find({ from: me })
        .sort({ createdAt: -1 })
        .populate<{ to: PublicUser }>('to', PUBLIC_FIELDS)
        .lean(),
    ]);
    return {
      incoming: incoming
        .filter((r) => r.from)
        .map((r) => ({
          _id: String(r._id),
          user: r.from,
          createdAt: (r as { createdAt?: Date }).createdAt,
        })),
      outgoing: outgoing
        .filter((r) => r.to)
        .map((r) => ({
          _id: String(r._id),
          user: r.to,
          createdAt: (r as { createdAt?: Date }).createdAt,
        })),
    };
  }

  async status(
    userId: string,
    otherId: string,
  ): Promise<{ status: FriendStatus; requestId?: string }> {
    if (userId === otherId) return { status: 'self' };
    const me = oid(userId);
    const other = oid(otherId);
    const isFriend = await this.userModel.exists({ _id: me, friends: other });
    if (isFriend) return { status: 'friends' };
    const req = await this.requestModel
      .findOne({
        $or: [
          { from: me, to: other },
          { from: other, to: me },
        ],
      })
      .lean();
    if (!req) return { status: 'none' };
    return {
      status: String(req.from) === userId ? 'outgoing' : 'incoming',
      requestId: String(req._id),
    };
  }

  /** Gửi lời mời. Nếu người kia đã mời mình trước thì thành bạn luôn. */
  async sendRequest(userId: string, targetId: string) {
    if (userId === targetId)
      throw new BadRequestException('Không thể kết bạn với chính mình');
    const me = oid(userId);
    const target = oid(targetId);

    const targetUser = await this.publicUser(target);
    if (!targetUser) throw new NotFoundException('Không tìm thấy người dùng');

    if (await this.userModel.exists({ _id: me, friends: target })) {
      return { status: 'friends' as FriendStatus };
    }

    const reverse = await this.requestModel.findOne({ from: target, to: me });
    if (reverse) return this.accept(userId, String(reverse._id));

    const pending = await this.requestModel.countDocuments({ from: me });
    if (pending >= 100)
      throw new BadRequestException('Bạn đang có quá nhiều lời mời chờ duyệt');

    try {
      const req = await this.requestModel.create({ from: me, to: target });
      const fromUser = await this.publicUser(me);
      this.gateway.emitToUser(targetId, 'friend:request', {
        _id: String(req._id),
        user: fromUser,
      });
      return { status: 'outgoing' as FriendStatus, requestId: String(req._id) };
    } catch (e) {
      // trùng index unique (bấm 2 lần)
      if ((e as { code?: number }).code === 11000)
        return { status: 'outgoing' as FriendStatus };
      throw e;
    }
  }

  async accept(userId: string, requestId: string) {
    const req = await this.requestModel.findById(oid(requestId));
    if (!req) throw new NotFoundException('Lời mời không còn tồn tại');
    if (String(req.to) !== userId) throw new ForbiddenException();

    const count = await this.userModel
      .findById(req.to)
      .select('friends')
      .lean();
    if ((count?.friends?.length ?? 0) >= MAX_FRIENDS) {
      throw new BadRequestException(`Tối đa ${MAX_FRIENDS} bạn bè`);
    }

    await Promise.all([
      this.userModel.updateOne(
        { _id: req.to },
        { $addToSet: { friends: req.from } },
      ),
      this.userModel.updateOne(
        { _id: req.from },
        { $addToSet: { friends: req.to } },
      ),
      this.requestModel.deleteOne({ _id: req._id }),
    ]);

    const [toUser, fromUser] = await Promise.all([
      this.publicUser(req.to),
      this.publicUser(req.from),
    ]);
    const fromId = String(req.from);
    this.gateway.emitToUser(fromId, 'friend:accepted', {
      requestId,
      user: { ...toUser, online: this.gateway.isUserOnline(userId) },
    });
    return {
      status: 'friends' as FriendStatus,
      user: { ...fromUser, online: this.gateway.isUserOnline(fromId) },
    };
  }

  /** Người nhận từ chối, hoặc người gửi huỷ lời mời */
  async removeRequest(userId: string, requestId: string) {
    const req = await this.requestModel.findById(oid(requestId));
    if (!req) return { status: 'none' as FriendStatus };
    const from = String(req.from);
    const to = String(req.to);
    if (from !== userId && to !== userId) throw new ForbiddenException();
    await this.requestModel.deleteOne({ _id: req._id });
    const other = from === userId ? to : from;
    this.gateway.emitToUser(other, 'friend:requestRemoved', { requestId });
    return { status: 'none' as FriendStatus };
  }

  async unfriend(userId: string, otherId: string) {
    const me = oid(userId);
    const other = oid(otherId);
    await Promise.all([
      this.userModel.updateOne({ _id: me }, { $pull: { friends: other } }),
      this.userModel.updateOne({ _id: other }, { $pull: { friends: me } }),
    ]);
    this.gateway.emitToUser(otherId, 'friend:removed', { userId });
    return { status: 'none' as FriendStatus };
  }
}
