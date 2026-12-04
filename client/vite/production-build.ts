import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { Plugin } from 'vite';
import {
  buildFailureMessage,
  contentSecurityPolicy,
  validateClientDeployEnv,
  type ClientEnv,
} from './production-env';

/** The `<meta>` CSP in `index.html` that a production build replaces with the full policy. */
const META_CSP = /<meta\s+http-equiv="Content-Security-Policy"\s+content="[^"]*"\s*\/?>/;

/**
 * Production-build checks and outputs (Req 34.9). On `vite build` it validates the
 * deployment URLs and stops the build with a clear message when one is missing or not
 * https/wss. It then writes the full CSP into the built `index.html` (so any static host
 * enforces it) and writes the header form to `<deployDir>/content-security-policy.txt`
 * for the CDN's response headers policy. `deployDir` is outside the web root, so the file
 * is not uploaded.
 */
export function productionBuild(env: ClientEnv, deployDir: string): Plugin {
  const result = validateClientDeployEnv(env);
  return {
    name: 'hollowmere-production-build',
    apply: 'build',
    config() {
      if (!result.ok) throw new Error(buildFailureMessage(result.error));
    },
    transformIndexHtml(html) {
      if (!result.ok) return html;
      if (!META_CSP.test(html)) {
        throw new Error('index.html must contain the Content-Security-Policy <meta> tag.');
      }
      const policy = contentSecurityPolicy(result.value, 'meta');
      return html.replace(
        META_CSP,
        `<meta http-equiv="Content-Security-Policy" content="${policy}" />`,
      );
    },
    async closeBundle() {
      if (!result.ok) return;
      await mkdir(deployDir, { recursive: true });
      await writeFile(
        path.join(deployDir, 'content-security-policy.txt'),
        `${contentSecurityPolicy(result.value, 'header')}\n`,
      );
    },
  };
}
