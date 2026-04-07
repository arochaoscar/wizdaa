import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';
import { BalancesModule } from './balances/balances.module';
import { TimeOffRequestsModule } from './time-off-requests/time-off-requests.module';
import { HcmIntegrationModule } from './hcm-integration/hcm-integration.module';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    TypeOrmModule.forRootAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        type: 'better-sqlite3',
        database: config.get<string>('DATABASE_PATH', './data/timeoff.db'),
        entities: [__dirname + '/entities/*.entity{.ts,.js}'],
        synchronize:
          config.get<string>('TYPEORM_SYNCHRONIZE') === 'true' ||
          config.get<string>('NODE_ENV', 'development') !== 'production',
      }),
    }),
    BalancesModule,
    TimeOffRequestsModule,
    HcmIntegrationModule,
  ],
})
export class AppModule {}
