import { MiddlewareConsumer, Module, NestModule } from '@nestjs/common';
import { ThrottlerModule } from '@nestjs/throttler';
import { DatabaseModule } from './db/dbModule.js';
import { UserModule } from './userModule.js';
import { AuthModule } from './auth/authModule.js';
import { SanitizeMiddleware } from './middleware/sanitizeMiddleware.js';
import { KycModule } from './kyc/kycModule.js';
import { StorageModule } from './storage/storageModule.js';
import { PropertyModule } from './property/propertyModule.js';
import { RentableUnitsModule } from './rentable-units/rentableUnitsModule.js';
import { MediaModule } from './media/mediaModule.js';
import { BookingsModule } from './bookings/bookingsModule.js';
import { AgreementsModule } from './agreements/agreementsModule.js';
import { InvoicesModule } from './invoices/invoicesModule.js';
import { PaymentsModule } from './payments/paymentsModule.js';
import { PropertyVisitsModule } from './property-visits/propertyVisitsModule.js';
import { InquiriesModule } from './inquiries/inquiriesModule.js';
import { FavoritesModule } from './favorites/favoritesModule.js';
import { AccountModule } from './account/accountModule.js';
import { ModerationModule } from './moderation/moderationModule.js';
import { AdminUsersModule } from './admin-users/adminUsersModule.js';
import { ComplaintsModule } from './complaints/complaintsModule.js';
import { AdminOverviewModule } from './admin-overview/adminOverviewModule.js';
import { ToursModule } from './tours/toursModule.js';

@Module({
  imports: [
    ThrottlerModule.forRoot([
      {
        ttl: 60000,
        limit: 100,
      },
    ]),
    DatabaseModule,
    AuthModule,
    UserModule,
    KycModule,
    StorageModule,
    PropertyModule,
    RentableUnitsModule,
    MediaModule,
    BookingsModule,
    AgreementsModule,
    InvoicesModule,
    PaymentsModule,
    PropertyVisitsModule,
    InquiriesModule,
    FavoritesModule,
    AccountModule,
    ModerationModule,
    AdminUsersModule,
    ComplaintsModule,
    AdminOverviewModule,
    ToursModule,
  ],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer) {
    consumer.apply(SanitizeMiddleware).forRoutes('*');
  }
}
