import { Module } from '@nestjs/common'
import { APP_FILTER, APP_GUARD } from '@nestjs/core'
import { JwtModule } from '@nestjs/jwt'
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler'
import { AuthGuard } from './common/auth'
import { AllExceptionsFilter } from './common/errors'
import { CONFIG, loadConfig, type AppConfig } from './config'
import { AdminController } from './modules/admin/admin.controller'
import { AuthController } from './modules/auth/auth.controller'
import { CasesController } from './modules/cases/cases.controller'
import { CaseQualityController } from './modules/cases/quality.controller'
import { CaseRepairController } from './modules/cases/repair.controller'
import { CaseWarrantyController } from './modules/cases/warranty.controller'
import { WorkspaceController } from './modules/workspace/workspace.controller'
import { HealthController } from './modules/health/health.controller'
import { AlertsController } from './modules/alerts/alerts.controller'
import { ApprovalsController } from './modules/approvals/approvals.controller'
import { ComplaintsController } from './modules/complaints/complaints.controller'
import { InventoryController } from './modules/inventory/inventory.controller'
import { WorkOrdersController } from './modules/work-orders/work-orders.controller'
import { PublicController } from './modules/public/public.controller'
import { OutboxWorker } from './jobs/outbox.worker'
import { PrismaService } from './database/prisma.service'
import { StateStore } from './database/state-store'

const config = loadConfig()

@Module({
  imports: [
    JwtModule.register({
      secret: config.JWT_SECRET,
      signOptions: { expiresIn: `${config.JWT_TTL_HOURS}h`, issuer: 'woms-api', audience: 'woms-staff' },
      verifyOptions: { issuer: 'woms-api', audience: 'woms-staff' },
    }),
    ThrottlerModule.forRoot({ throttlers: [{ name: 'default', ttl: 60_000, limit: 600 }], skipIf: () => process.env.THROTTLE_DISABLED === '1' }),
  ],
  controllers: [
    HealthController,
    AuthController,
    WorkspaceController,
    CasesController,
    CaseWarrantyController,
    CaseRepairController,
    CaseQualityController,
    WorkOrdersController,
    InventoryController,
    ApprovalsController,
    ComplaintsController,
    AlertsController,
    AdminController,
    PublicController,
  ],
  providers: [
    { provide: CONFIG, useFactory: (): AppConfig => loadConfig() },
    PrismaService,
    StateStore,
    OutboxWorker,
    { provide: APP_GUARD, useClass: ThrottlerGuard },
    { provide: APP_GUARD, useClass: AuthGuard },
    { provide: APP_FILTER, useClass: AllExceptionsFilter },
  ],
})
export class AppModule {}
