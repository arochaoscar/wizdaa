import { Module } from '@nestjs/common';
import { HttpModule } from '@nestjs/axios';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { Employee, Location, SyncLog, TimeOffBalance } from '../entities';
import { HcmIntegrationController } from './hcm-integration.controller';
import { HcmClientService } from './hcm-client.service';
import { ReconciliationService } from './reconciliation.service';
import { BalancesModule } from '../balances/balances.module';

@Module({
  imports: [
    HttpModule.registerAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        baseURL: config.get<string>('HCM_BASE_URL', 'http://localhost:3001'),
        timeout: config.get<number>('HCM_TIMEOUT', 5000),
      }),
    }),
    TypeOrmModule.forFeature([Employee, Location, SyncLog, TimeOffBalance]),
    BalancesModule,
  ],
  controllers: [HcmIntegrationController],
  providers: [HcmClientService, ReconciliationService],
  exports: [HcmClientService, ReconciliationService],
})
export class HcmIntegrationModule {}
