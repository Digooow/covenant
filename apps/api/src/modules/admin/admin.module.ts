import { Module } from '@nestjs/common';
import { AdminMfaGuard } from './admin-mfa.guard';
import { AdminController } from './admin.controller';
import { AdminRepository } from './admin.repository';
import { AdminService } from './admin.service';

@Module({
  controllers: [AdminController],
  providers: [AdminRepository, AdminMfaGuard, AdminService],
  exports: [AdminRepository, AdminMfaGuard],
})
export class AdminModule {}
