// Entry point for the better-auth CLI (`npm run migrate:better-auth`), which
// imports this file and reads its `auth` export to create auth tables.
import { AppConfig } from '../config/AppConfig.ts';
import { AuthFactory } from './AuthFactory.ts';

export const auth = new AuthFactory(new AppConfig(process.env)).create();
