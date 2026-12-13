import { toNodeHandler } from 'better-auth/node';
import { AuthFactory, type Auth } from './auth/AuthFactory.ts';
import { AuthMiddleware } from './auth/AuthMiddleware.ts';
import { ConsentGate } from './auth/ConsentGate.ts';
import { ConsentTokenSigner } from './auth/ConsentTokenSigner.ts';
import { PrincipalResolver } from './auth/PrincipalResolver.ts';
import type { AppConfig } from './config/AppConfig.ts';
import { ApiKeyRepository } from './db/ApiKeyRepository.ts';
import { Database } from './db/Database.ts';
import { MigrationRunner } from './db/MigrationRunner.ts';
import { OAuthRepository } from './db/OAuthRepository.ts';
import { PaymentSourceRepository } from './db/PaymentSourceRepository.ts';
import { PreferencesRepository } from './db/PreferencesRepository.ts';
import { SubscriptionRepository } from './db/SubscriptionRepository.ts';
import { CorsPolicy } from './http/CorsPolicy.ts';
import { HttpServer } from './http/HttpServer.ts';
import { ApiKeyController } from './http/controllers/ApiKeyController.ts';
import { DevLoginController } from './http/controllers/DevLoginController.ts';
import { DiscoveryController } from './http/controllers/DiscoveryController.ts';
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
import { PaymentSourceService } from './services/PaymentSourceService.ts';
import { PreferencesService } from './services/PreferencesService.ts';
import { RatesService } from './services/RatesService.ts';
import { SubscriptionService } from './services/SubscriptionService.ts';

/**
 * The composition root: builds every object once and wires them together.
 * Scripts use it too, for the same services the API serves.
 */
export class Application {
  readonly config: AppConfig;
  readonly database: Database;
  readonly auth: Auth;
  readonly subscriptions: SubscriptionService;
  readonly paymentSources: PaymentSourceService;
  readonly preferences: PreferencesService;
  readonly apiKeys: ApiKeyService;
  readonly rates: RatesService;

  constructor(config: AppConfig) {
    this.config = config;
    this.database = new Database(config.database);
    this.auth = new AuthFactory(config).create();

    const pool = this.database.pool;
    const sourceRepository = new PaymentSourceRepository(pool);
    const preferencesRepository = new PreferencesRepository(pool);
    this.rates = new RatesService();
    this.subscriptions = new SubscriptionService(
      new SubscriptionRepository(pool),
      sourceRepository,
      preferencesRepository,
      this.rates,
    );
    this.paymentSources = new PaymentSourceService(sourceRepository);
    this.preferences = new PreferencesService(preferencesRepository);
    this.apiKeys = new ApiKeyService(new ApiKeyRepository(pool));
  }

  /** Applies pending SQL migrations, then serves HTTP on the configured port. */
  async start(): Promise<void> {
    console.log('Initializing database...');
    await this.migrate();
    console.log('Database migrations completed');
    await this.#httpServer().listen(this.config.port);
    console.log(`Backend API listening on port ${this.config.port}`);
  }

  migrate(): Promise<void> {
    return new MigrationRunner(this.database.pool).run();
  }

  #httpServer(): HttpServer {
    const { config, auth } = this;
    const principals = new PrincipalResolver(auth, this.apiKeys);
    const guard = new AuthMiddleware(principals);
    const signer = new ConsentTokenSigner(() => config.authSecret);
    const cors = new CorsPolicy(config.webOrigins);

    return new HttpServer({
      cors,
      mcp: new McpController(
        principals,
        new McpServerFactory(this.subscriptions, this.paymentSources),
        config.apiUrl,
      ).router,
      discovery: new DiscoveryController(auth, config.apiUrl, cors.open).router,
      openApi: new OpenApiController().router,
      consentGate: new ConsentGate(auth, signer, config.authorizePage).handle,
      devLogin: config.devAuthEnabled ? new DevLoginController(auth).router : null,
      betterAuth: toNodeHandler(auth),
      api: {
        '/api/recurring-payments': new SubscriptionController(this.subscriptions, guard).router,
        '/api/payment-sources': new PaymentSourceController(this.paymentSources, guard).router,
        '/api/rates': new RatesController(this.rates).router,
        '/api/preferences': new PreferencesController(this.preferences, guard).router,
        '/api/api-keys': new ApiKeyController(this.apiKeys, guard).router,
        '/api/oauth': new OAuthController(new OAuthRepository(this.database.pool), signer, guard).router,
      },
      health: new HealthController().router,
    });
  }
}
