import { AWARD_TEMPLATE_ID } from '@/lib/certificate-layout';
import { coreFetch, ProblemError } from './core';

/**
 * Whether core takes the layers of an Award certificate in a template. Its own template of them is
 * there (200, or 403 for who may not read the club's); an older core, which refuses the layers,
 * has none (404).
 */
export async function knowsAwardLayers(): Promise<boolean> {
  try {
    await coreFetch(`/v1/certificate-templates/${AWARD_TEMPLATE_ID}`);
    return true;
  } catch (err) {
    return err instanceof ProblemError && err.status === 403;
  }
}
