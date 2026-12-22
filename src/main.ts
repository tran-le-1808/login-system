import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { BadRequestException, ValidationPipe } from '@nestjs/common';
import { ValidationError } from 'class-validator';
import { map } from 'lodash';
import helmet from 'helmet';
import compression from 'compression';
import { NestExpressApplication } from '@nestjs/platform-express';

async function bootstrap() {
  console.log('Application is building......');
  const app = await NestFactory.create<NestExpressApplication>(AppModule);
  // Số proxy đứng trước server (Render/Railway/Nginx = 1) để lấy đúng IP người dùng cho rate-limit.
  // Chạy thẳng không qua proxy thì đặt TRUST_PROXY=0.
  app.set('trust proxy', Number(process.env.TRUST_PROXY ?? 1));
  app.use(
    helmet({
      // ảnh /uploads được web ở domain khác nhúng vào
      crossOriginResourcePolicy: { policy: 'cross-origin' },
    }),
  );
  app.use(compression());
  app.useGlobalPipes(
    new ValidationPipe({
      transform: true,
      whitelist: true,
      exceptionFactory: (validationErrors: ValidationError[] = []) => {
        return new BadRequestException(
          map(validationErrors, (error) => ({
            [error.property]: error?.constraints
              ? Object.values(error.constraints)[0]
              : 'Invalid Input',
          })),
        );
      },
    }),
  );
  app.enableCors({
    origin: true,
    credentials: true,
  });
  await app.listen(process.env.PORT ?? 3000, '0.0.0.0');
  console.log(`Application is running on: ${await app.getUrl()}`);
}
void bootstrap();
