import { Module } from '@nestjs/common';
import { ENV, Env } from '../../config/env';
import { MAILER, smtpMailer } from '../../infra/mail';
import { NotificationsController } from './controllers/notifications.controller';
import { ExpiryDigestService } from './services/expiry-digest.service';
import { NotificationsService } from './services/notifications.service';

@Module({
  controllers: [NotificationsController],
  providers: [
    NotificationsService,
    ExpiryDigestService,
    { provide: MAILER, inject: [ENV], useFactory: (env: Env) => smtpMailer(env.SMTP_URL, env.MAIL_FROM) },
  ],
  exports: [ExpiryDigestService],
})
export class NotificationsModule {}
