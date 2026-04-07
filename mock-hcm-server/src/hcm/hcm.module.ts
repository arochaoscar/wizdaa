import { Module } from '@nestjs/common';
import { HcmController } from './hcm.controller';
import { HcmStore } from './hcm.store';

@Module({
  controllers: [HcmController],
  providers: [HcmStore],
})
export class HcmModule {}
