// Stands in for Google during the e2e suite (the backend's FAKE_GOOGLE_URL):
// consent page, tokens and the Tasks API, in memory, one account per email.
// Tests look at and change an account through /test/<email>. Started by
// playwright.config.ts (webServer).
import { createServer } from 'node:http';

const port = Number(process.env.GOOGLE_PORT || 5998);
const TASKS_SCOPE = 'https://www.googleapis.com/auth/tasks';
const accounts = new Map(); // email -> { blocked, lists: [{ id, title, tasks }] }
let nextId = 1;

const account = (email) => {
  if (!accounts.has(email)) accounts.set(email, { blocked: false, lists: [] });
  return accounts.get(email);
};

const readBody = async (req) => {
  let body = '';
  for await (const chunk of req) body += chunk;
  return body;
};

const consentPage = (query) => `<!doctype html><title>Fake Google</title>
<form action="/allow"><input type="hidden" name="to" value="${encodeURIComponent(query.toString())}">
<label>Google account <input name="email"></label>
<label><input type="checkbox" name="tasks" checked> Manage your tasks</label>
<button name="answer" value="allow">Allow</button><button name="answer" value="cancel">Cancel</button></form>`;

createServer(async (req, res) => {
  const url = new URL(req.url, `http://127.0.0.1:${port}`);
  const json = (status, body) => {
    res.writeHead(status, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(body));
  };
  const text = await readBody(req);

  if (url.pathname === '/o/oauth2/v2/auth') {
    res.writeHead(200, { 'Content-Type': 'text/html' });
    return res.end(consentPage(url.searchParams));
  }
  if (url.pathname === '/allow') {
    const asked = new URLSearchParams(decodeURIComponent(url.searchParams.get('to')));
    const back = new URL(asked.get('redirect_uri'));
    back.searchParams.set('state', asked.get('state'));
    if (url.searchParams.get('answer') === 'cancel') back.searchParams.set('error', 'access_denied');
    else {
      const email = url.searchParams.get('email');
      account(email).blocked = false;
      back.searchParams.set('code', JSON.stringify({ email, tasks: url.searchParams.has('tasks') }));
    }
    res.writeHead(302, { Location: back.href });
    return res.end();
  }
  if (url.pathname === '/token') {
    const form = new URLSearchParams(text);
    if (form.get('grant_type') === 'refresh_token') {
      const email = form.get('refresh_token');
      return account(email).blocked ? json(400, { error: 'invalid_grant' }) : json(200, { access_token: email });
    }
    const { email, tasks } = JSON.parse(form.get('code'));
    const claims = Buffer.from(JSON.stringify({ sub: email, email })).toString('base64url');
    return json(200, {
      access_token: email,
      refresh_token: email,
      id_token: `x.${claims}.x`,
      scope: tasks ? `openid email ${TASKS_SCOPE}` : 'openid email',
    });
  }
  if (url.pathname === '/revoke') {
    account(new URLSearchParams(text).get('token')).blocked = true;
    return json(200, {});
  }

  if (url.pathname.startsWith('/test/')) {
    const target = account(decodeURIComponent(url.pathname.slice('/test/'.length)));
    const { block, title, change } = text ? JSON.parse(text) : {};
    if (block) target.blocked = true;
    const tasks = target.lists.flatMap((list) => list.tasks);
    if (title) Object.assign(tasks.find((task) => task.title.startsWith(title)), change);
    return json(200, { blocked: target.blocked, tasks: tasks.filter((task) => !task.deleted) });
  }

  // The Tasks API
  const [, path] = url.pathname.split('/tasks/v1');
  const { lists, blocked } = account((req.headers.authorization ?? '').replace('Bearer ', ''));
  if (!path || blocked) return json(path ? 401 : 200, {});
  if (path === '/users/@me/lists') {
    if (req.method === 'GET') return json(200, { items: lists });
    lists.push({ id: `list-${nextId++}`, title: JSON.parse(text).title, tasks: [] });
    return json(200, lists.at(-1));
  }
  const [, , listId, , taskId] = path.split('/');
  const list = lists.find(({ id }) => id === listId);
  const task = list?.tasks.find(({ id }) => id === taskId);
  if (!list || (taskId && !task)) return json(404, {});
  if (req.method === 'GET') return json(200, { items: list.tasks });
  if (req.method === 'DELETE') {
    list.tasks = list.tasks.filter((other) => other !== task);
    res.writeHead(204);
    return res.end();
  }
  if (task) return json(200, Object.assign(task, JSON.parse(text)));
  const id = `task-${nextId++}`;
  list.tasks.push({ id, status: 'needsAction', webViewLink: `http://127.0.0.1:${port}/task/${id}`, ...JSON.parse(text) });
  return json(200, list.tasks.at(-1));
}).listen(port, '127.0.0.1', () => console.log(`e2e fake Google on :${port}`));
