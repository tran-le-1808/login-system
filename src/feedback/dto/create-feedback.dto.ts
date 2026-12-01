import {
  IsIn,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';
import { Transform } from 'class-transformer';
import {
  FEEDBACK_CATEGORIES,
  FEEDBACK_MAX_LEN,
  type FeedbackCategory,
} from '../feedback.entity';

export class CreateFeedbackDto {
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString()
  @IsNotEmpty({ message: 'Nội dung góp ý không được để trống' })
  @MaxLength(FEEDBACK_MAX_LEN, {
    message: `Góp ý tối đa ${FEEDBACK_MAX_LEN} ký tự`,
  })
  content!: string;

  @IsOptional()
  @IsIn(FEEDBACK_CATEGORIES)
  category?: FeedbackCategory;
}
