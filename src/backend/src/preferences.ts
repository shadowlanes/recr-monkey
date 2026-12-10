import { Router, Request, Response } from 'express';
import { requireAuth } from './middleware';
import { sendError } from './http';
import { getPreferences, updatePreferences } from './services/preferences';

const router = Router();

router.use(requireAuth);

router.get('/', async (req: Request, res: Response) => {
  try {
    res.json({ data: await getPreferences(req.user!.id), error: null });
  } catch (error) {
    sendError(res, error, 'Failed to get preferences');
  }
});

router.put('/', async (req: Request, res: Response) => {
  try {
    res.json({ data: await updatePreferences(req.user!.id, req.body), error: null });
  } catch (error) {
    sendError(res, error, 'Failed to update preferences');
  }
});

export default router;
