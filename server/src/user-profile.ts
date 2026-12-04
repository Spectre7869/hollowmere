import {
  err,
  ok,
  validateAvatarConfig,
  validateDisplayName,
  type AvatarConfig,
  type PartCatalog,
  type Result,
} from '@hollowmere/shared';

export interface ProfileInput {
  /** Trimmed display name (Req 3.6). */
  displayName: string;
  /** The validated Avatar_Config, in canonical part order. */
  avatarConfig: AvatarConfig;
}

/**
 * Validates a `{ name, avatarConfig }` request body (Req 3.4, 3.6, 3.10), reporting the
 * first failing field. `avatarConfig` must be an object with exactly the six parts, each
 * an id listed in the part catalog; missing, unknown, and extra parts are rejected.
 */
export function validateProfileInput(body: unknown, catalog: PartCatalog): Result<ProfileInput> {
  if (body === null || typeof body !== 'object' || Array.isArray(body)) {
    return err('body', 'Request body must be a JSON object');
  }
  const { name, avatarConfig } = body as Record<string, unknown>;
  const displayName = validateDisplayName(name as string);
  if (!displayName.ok) return displayName;
  const config = validateAvatarConfig(avatarConfig, catalog);
  if (!config.ok) return config;
  return ok({ displayName: displayName.value, avatarConfig: config.value });
}
