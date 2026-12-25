import type { Server } from 'node:http';
import { toNodeHandler } from 'better-auth/node';
import type { Logger } from 'pino';
import { AuthFactory, type Auth } from './auth/AuthFactory.ts';
import { AuthMiddleware } from './auth/AuthMiddleware.ts';
import { OAuthTokenVerifier } from './auth/OAuthTokenVerifier.ts';
import { PrincipalResolver } from './auth/PrincipalResolver.ts';
import type { AppConfig } from './config/AppConfig.ts';
import { ApiKeyRepository } from './db/ApiKeyRepository.ts';
import { ChargeRepository } from './db/ChargeRepository.ts';
import { Database } from './db/Database.ts';
import { GoogleTasksRepository } from './db/GoogleTasksRepository.ts';
import { MigrationRunner } from './db/MigrationRunner.ts';
import { OAuthRepository } from './db/OAuthRepository.ts';
import { PaymentSourceRepository } from './db/PaymentSourceRepository.ts';
import { PreferencesRepository } from './db/PreferencesRepository.ts';
import { SubscriptionRepository } from './db/SubscriptionRepository.ts';
import { GoogleTasksClient } from './google/GoogleTasksClient.ts';
import { TokenCipher } from './google/TokenCipher.ts';
import { CorsPolicy } from './http/CorsPolicy.ts';
import { HttpServer } from './http/HttpServer.ts';
import { ApiKeyController } from './http/controllers/ApiKeyController.ts';
import { BillController } from './http/controllers/BillController.ts';
import { DevLoginController } from './http/controllers/DevLoginController.ts';
import { DiscoveryController } from './http/controllers/DiscoveryController.ts';
import { GoogleTasksController } from './http/controllers/GoogleTasksController.ts';
import { HealthController } from './http/controllers/HealthController.ts';
import { OAuthController } from './http/controllers/OAuthController.ts';
import { OpenApiController } from './http/controllers/OpenApiController.ts';
import { PaymentSourceController } from './http/controllers/PaymentSourceController.ts';
import { PreferencesController } from './http/controllers/PreferencesController.ts';
import { RatesController } from './http/controllers/RatesController.ts';
import { SubscriptionController } from './http/controllers/SubscriptionController.ts';
import { McpController } from './mcp/McpController.ts';
import { McpServerFactory } from './mcp/McpServerFactory.ts';
import { ApiKeyService } from './services/ApiKeyService.ts';
import { BillService } from './services/BillService.ts';
import { GoogleTasksService } from './services/GoogleTasksService.ts';
import { PaymentSourceService } from './services/PaymentSourceService.ts';
import { PreferencesService } from './services/PreferencesService.ts';
import { RatesService } from './services/RatesService.ts';
import { SubscriptionService } from './services/SubscriptionService.ts';
import { TaskSync } from './services/TaskSync.ts';

/** How often to look for users whose Google Tasks are due a sync. */
const SYNC_CHECK_MS = 5 * 60 * 1000;

/**
 * The composition root: builds every object once and wires them together.
 * Scripts use it too, for the same services the API serves.
 */
export class Application {
  readonly config: AppConfig;
  readonly database: Database;
  readonly auth: Auth;
  readonly subscriptions: SubscriptionService;
  readonly bills: BillService;
  readonly paymentSources: PaymentSourceService;
  readonly preferences: PreferencesService;
  readonly apiKeys: ApiKeyService;
  readonly rates: RatesService;
  readonly googleTasks: GoogleTasksService;

  readonly #logger: Logger;
  #server: Server | null = null;

  constructor(config: AppConfig, logger: Logger) {
    this.config = config;
    this.#logger = logger;
    this.database = new Database(config.database, logger);
    this.auth = new AuthFactory(config, logger).create();

    const pool = this.database.pool;
    const sourceRepository = new PaymentSourceRepository(pool);
    const preferencesRepository = new PreferencesRepository(pool);
    const subscriptionRepository = new SubscriptionRepository(pool);
    this.rates = new RatesService(logger);
    const chargeRepository = new ChargeRepository(pool);
    const googleRepository = new GoogleTasksRepository(pool);
    this.googleTasks = new GoogleTasksService(
      googleRepository,
      new GoogleTasksClient(config.google, config.googleTasksCallback),
      // A BillService of its own: what a sync changes must not start another.
      new TaskSync(
        googleRepository,
        subscriptionRepository,
        chargeRepository,
        new BillService(chargeRepository, subscriptionRepository),
        config.webUrl,
        logger,
      ),
      new TokenCipher(config.authSecret, 'google-refresh-token'),
      new TokenCipher(config.authSecret, 'google-consent-state'),
      logger,
    );
    const changed = (userId: string) => this.googleTasks.changed(userId);
    this.bills = new BillService(chargeRepository, subscriptionRepository, changed);
    this.subscriptions = new SubscriptionService(
      subscriptionRepository,
      sourceRepository,
      preferencesRepository,
      this.rates,
      this.bills,
      changed,
    );
    this.paymentSources = new PaymentSourceService(sourceRepository);
    this.preferences = new PreferencesService(preferencesRepository, this.rates);
    this.apiKeys = new ApiKeyService(new ApiKeyRepository(pool));
  }

  /** Applies pending SQL migrations, then serves HTTP on the configured port. */
  async start(): Promise<void> {
    await this.migrate();
    this.#server = await this.#httpServer().listen(this.config.port);
    this.#logger.info({ port: this.config.port }, 'Backend API listening');
    this.#syncGoogleTasks();
  }

  /** Lets the requests being served finish, and takes no more. */
  async stop(): Promise<void> {
    await new Promise((resolve) => (this.#server ? this.#server.close(resolve) : resolve(null)));
    await this.database.close();
  }

  /** better-auth's tables, then the app's SQL migrations. */
  migrate(): Promise<void> {
    return new MigrationRunner(this.database.pool, this.auth.options, this.#logger).run();
  }

  /** Every user is synced every 6 hours; the last time is in the database, so restarts don't matter. */
  #syncGoogleTasks(): void {
    const check = () => {
      this.googleTasks
        .syncDue()
        .catch((error) => this.#logger.error({ err: error }, 'Google Tasks check failed'))
        .finally(() => setTimeout(check, SYNC_CHECK_MS).unref());
    };
    check();
  }

  #httpServer(): HttpServer {
    const { config, auth } = this;
    const oauth = new OAuthRepository(this.database.pool);
    const principals = new PrincipalResolver(
      auth,
      this.apiKeys,
      new OAuthTokenVerifier(auth, config.mcpResource),
      oauth,
    );
    const guard = new AuthMiddleware(principals);
    const cors = new CorsPolicy(config.webOrigins);

    return new HttpServer({
      cors,
      mcp: new McpController(
        principals,
        new McpServerFactory(this.subscriptions, this.paymentSources, this.bills, this.#logger),
        config.apiUrl,
      ).router,
      discovery: new DiscoveryController(auth, config.apiUrl, cors.open).router,
      openApi: new OpenApiController(config.apiUrl).router,
      devLogin: config.devAuthEnabled ? new DevLoginController(auth).router : null,
      betterAuth: toNodeHandler(auth),
      api: {
        '/api/recurring-payments': new SubscriptionController(this.subscriptions, guard).router,
        '/api/bills': new BillController(this.bills, guard).router,
        '/api/payment-sources': new PaymentSourceController(this.paymentSources, guard).router,
        '/api/rates': new RatesController(this.rates).router,
        '/api/preferences': new PreferencesController(this.preferences, guard).router,
        '/api/api-keys': new ApiKeyController(this.apiKeys, guard).router,
        '/api/google-tasks': new GoogleTasksController(this.googleTasks, guard, config.webUrl).router,
        '/api/oauth': new OAuthController(oauth, guard).router,
      },
      health: new HealthController().router,
    }, this.#logger);
  }
}
