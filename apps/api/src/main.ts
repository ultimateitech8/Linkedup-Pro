import 'reflect-metadata';
import { Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { toNodeHandler } from 'better-auth/node';
import type { NextFunction, Request, Response } from 'express';
import { PlatformController } from './platform.js';
import { GroupsController } from './groups-controller.js';
import { startGroupDigests } from './groups.js';
import { EventsController } from './events-controller.js';
import { PublicationsController } from './publications-controller.js';
import { CompaniesController } from './companies-controller.js';
import { LearningController } from './learning-controller.js';
import { ServicesController } from './services-controller.js';
import { SalesController } from './sales-controller.js';
import { AdvertisingController } from './advertising-controller.js';
import { AnalyticsController } from './analytics-controller.js';
import { AiController } from './ai-controller.js';
import { BillingController } from './billing-controller.js';
import { PublicController } from './public-controller.js';
import { GamesController } from './games-controller.js';
import { FeedController } from './feed-controller.js';
import { ProfileDetailsController } from './profile-details-controller.js';
import { InboxController } from './inbox-controller.js';
import { HiringController } from './hiring-controller.js';
import { OnboardingController } from './onboarding.js';
import { RegistrationController } from './registration-controller.js';
import { DiscoveryController } from './discovery-controller.js';
import { NetworkController } from './network-controller.js';
import { IntegrationsController } from './integrations-controller.js';
import { PlatformAdminController } from './platform-admin-controller.js';
import { importLegacyMessages, startInboxReminders } from './inbox.js';
import { auth, demoMode, migrate } from './database.js';
import { backfillSubscriptionPlans } from './entitlements.js';
import { startEventReminders } from './events.js';
import { installConfiguredLaunchTracks } from './learning-seed.js';
import { startLearningReminders } from './learning-progress.js';
import { attachRealtime } from './realtime.js';
import { startSalesAlerts } from './sales-alerts.js';
import { startScheduledPosts } from './feed-publishing.js';
import { seed } from './seed.js';

@Module({
  controllers: [PlatformController, GroupsController, EventsController, PublicationsController, CompaniesController,
    LearningController, ServicesController, SalesController, AdvertisingController, AnalyticsController, AiController,
    BillingController, PublicController, GamesController, FeedController, ProfileDetailsController, InboxController, HiringController,
    IntegrationsController, PlatformAdminController, OnboardingController, RegistrationController, DiscoveryController, NetworkController]
})
class PlatformModule {}

async function main() {
  await migrate();
  await backfillSubscriptionPlans();
  if (demoMode) await seed();
  else await installConfiguredLaunchTracks();
  await importLegacyMessages();
  const app = await NestFactory.create(PlatformModule, { rawBody: true });
  const express = app.getHttpAdapter().getInstance();
  express.disable('x-powered-by');
  express.use('/api', (_request: Request, response: Response, next: NextFunction) => {
    response.setHeader('Cache-Control', 'private, no-store');
    next();
  });
  express.all('/api/auth/{*path}', toNodeHandler(auth));
  attachRealtime(app.getHttpServer());
  await app.listen(Number(process.env.API_PORT ?? 4000), '0.0.0.0');
  startEventReminders();
  startLearningReminders();
  startInboxReminders();
  startSalesAlerts();
  startScheduledPosts();
  startGroupDigests();
}
main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
