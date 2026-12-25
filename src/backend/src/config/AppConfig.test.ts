import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { AppConfig } from './AppConfig.ts';

describe('AppConfig', () => {
  it('defaults to local development', () => {
    const config = new AppConfig({});
    assert.equal(config.port, 3001);
    assert.equal(config.webUrl, 'http://localhost:3000');
    assert.equal(config.apiUrl, 'http://localhost:3001');
    assert.deepEqual(config.webOrigins, ['http://localhost:3000']);
    assert.equal(config.authorizePage, 'http://localhost:3000/authorize');
    assert.equal(
      config.database.connectionString,
      'postgresql://user:password@localhost:5432/recr_monkey_db',
    );
    assert.equal(config.disableSignUp, false);
    assert.equal(config.devAuthEnabled, false);
  });

  it('connects to the database named by DATABASE_URL', () => {
    const url = 'postgresql://recr:s3cret@postgres.internal:6543/recr_prod';
    const config = new AppConfig({ DATABASE_URL: url, DB_HOST: 'ignored' });
    assert.deepEqual(config.database, { connectionString: url });
  });

  it('reads deployed URLs without a trailing slash and keeps localhost allowed', () => {
    const config = new AppConfig({
      FRONTEND_URL: 'https://recr.example.com/',
      BETTER_AUTH_URL: 'https://api.recr.example.com/',
    });
    assert.equal(config.webUrl, 'https://recr.example.com');
    assert.equal(config.apiUrl, 'https://api.recr.example.com');
    assert.deepEqual(config.webOrigins, ['https://recr.example.com', 'http://localhost:3000']);
  });

  it('never enables dev login in production', () => {
    assert.equal(new AppConfig({ DEV_AUTH_BYPASS: 'true' }).devAuthEnabled, true);
    assert.equal(
      new AppConfig({ DEV_AUTH_BYPASS: 'true', NODE_ENV: 'production', BETTER_AUTH_SECRET: 's' }).devAuthEnabled,
      false,
    );
  });

  it('names the MCP endpoint as the OAuth resource', () => {
    assert.equal(new AppConfig({}).mcpResource, 'http://localhost:3001/mcp');
    assert.equal(
      new AppConfig({ BETTER_AUTH_URL: 'https://api.recr.example.com/' }).mcpResource,
      'https://api.recr.example.com/mcp',
    );
  });

  it('never talks to a fake Google in production', () => {
    const FAKE_GOOGLE_URL = 'http://127.0.0.1:5998';
    assert.equal(new AppConfig({ FAKE_GOOGLE_URL }).google.origins.tasks, FAKE_GOOGLE_URL);
    const config = new AppConfig({ FAKE_GOOGLE_URL, NODE_ENV: 'production', BETTER_AUTH_SECRET: 's' });
    assert.equal(config.google.origins.tasks, 'https://tasks.googleapis.com');
  });

  it('refuses to run in production without a secret', () => {
    for (const BETTER_AUTH_SECRET of [undefined, '']) {
      assert.throws(() => new AppConfig({ NODE_ENV: 'production', BETTER_AUTH_SECRET }), /BETTER_AUTH_SECRET/);
    }
  });
});
