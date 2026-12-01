import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Types } from 'mongoose';

export type FeedbackDocument = HydratedDocument<Feedback>;

export const FEEDBACK_CATEGORIES = ['idea', 'bug', 'game', 'other'] as const;
export type FeedbackCategory = (typeof FEEDBACK_CATEGORIES)[number];
export const FEEDBACK_MAX_LEN = 1000;

/** Một góp ý của người dùng (collection "feedbacks") */
@Schema({ timestamps: true })
export class Feedback {
  @Prop({ type: Types.ObjectId, ref: 'User', required: true, index: true })
  author!: Types.ObjectId;

  @Prop({ required: true, trim: true, maxlength: FEEDBACK_MAX_LEN })
  content!: string;

  @Prop({ type: String, enum: FEEDBACK_CATEGORIES, default: 'idea' })
  category!: FeedbackCategory;

  /** Những người đã bấm "đồng ý" */
  @Prop({ type: [{ type: Types.ObjectId, ref: 'User' }], default: [] })
  likes!: Types.ObjectId[];

  createdAt?: Date;
}

export const FeedbackSchema = SchemaFactory.createForClass(Feedback);
FeedbackSchema.index({ createdAt: -1 });
