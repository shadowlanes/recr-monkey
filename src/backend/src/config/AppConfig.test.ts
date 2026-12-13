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
      NEXT_PUBLIC_URL: 'https://recr.example.com/',
      BETTER_AUTH_URL: 'https://api.recr.example.com/',
    });
    assert.equal(config.webUrl, 'https://recr.example.com');
    assert.equal(config.apiUrl, 'https://api.recr.example.com');
    assert.deepEqual(config.webOrigins, ['https://recr.example.com', 'http://localhost:3000']);
  });

  it('never enables dev login in production', () => {
    assert.equal(new AppConfig({ DEV_AUTH_BYPASS: 'true' }).devAuthEnabled, true);
    assert.equal(
      new AppConfig({ DEV_AUTH_BYPASS: 'true', NODE_ENV: 'production' }).devAuthEnabled,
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
});
