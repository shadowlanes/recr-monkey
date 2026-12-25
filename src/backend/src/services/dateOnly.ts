import { z } from 'zod';

/** A real calendar date as YYYY-MM-DD. */
export const dateOnly = z.iso
  .date('is not a real date, use YYYY-MM-DD')
  .refine((value) => value >= '0100', 'is not a real date, use YYYY-MM-DD');
