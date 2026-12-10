// Stands in for an AI assistant's OAuth redirect URI during the e2e suite:
// answers every path with a plain page, so the browser really lands there
// and tests can read the code/state/error from the URL. Started by
// playwright.config.ts (webServer).
import { createServer } from 'node:http';

const port = Number(process.env.CALLBACK_PORT || 5999);

createServer((_req, res) => {
  res.writeHead(200, { 'Content-Type': 'text/html' });
  res.end('<!doctype html><title>assistant callback</title><p>assistant callback</p>');
}).listen(port, '127.0.0.1', () => console.log(`e2e OAuth callback server on :${port}`));
