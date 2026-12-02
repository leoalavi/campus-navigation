/**
 * Worker entrypoint for the PRIVATE University review web build of Campus
 * Navigation (`wrangler --env review`, Worker `campus-navigation-review`).
 *
 * The web build is not a public product. Every request, including every
 * static file, is checked by the Cloudflare Access guard before the asset is
 * served (run_worker_first), and every response carries X-Robots-Tag:
 * noindex. There is no application server: assets only, with the
 * single-page-application fallback handled by the ASSETS binding.
 */
import { createReviewHandler } from './review-worker-handler.js';

const reviewWorker = {
  fetch: createReviewHandler(null),
};

export default reviewWorker;
