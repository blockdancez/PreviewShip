/**
 * 库导出入口 — 供 previewship-mcp 等外部包调用
 */
export {
  deploy,
  buildClaimUrl,
  claimLocalGuestSessions,
  GUEST_AGENT_HINT,
  getStatus,
  getUsage,
  listDeployments,
  listProjects,
  getProject,
  deleteProject,
  redeployProject,
  getProjectAccess,
  updateProjectAccess,
  updateProjectSlug,
  listProjectVersions,
  rollbackProjectVersion,
} from './deployer.js';
export {
  loadConfig,
  saveConfig,
  saveApiKey,
  saveOAuthSession,
  clearOAuthSession,
  getApiKey,
  getOAuthConfig,
  resolveAuthCredential,
  hasAuthCredential,
  isOAuthExpired,
  getServerUrl,
  getConfigDir,
  getConfigPath,
} from './config.js';
export {
  getGuestSessionsPath,
  normalizeDeployPath,
  computeGuestSessionKey,
  getActiveGuestSession,
  listActiveGuestSessions,
  saveGuestSession,
  deleteGuestSession,
  deleteGuestSessionByKey,
} from './guest-sessions.js';
export { loginWithBrowserOAuth, revokeOAuthToken, generatePkcePair } from './oauth.js';
export { resolveWorktreeProjectName, commentOnGitHubPr, buildGhPrCommentBody, sanitizeSlugPart } from './worktree.js';
export {
  deployArena,
  buildArenaHtml,
  parseArenaEntries,
  validateArenaPreviewUrl,
  MIN_ARENA_ENTRIES,
  MAX_ARENA_ENTRIES,
} from './arena.js';
export {
  DEFAULT_PREVIEW_DOMAIN,
  SHORT_PREVIEW_DOMAIN,
  PREVIEW_DOMAINS,
  PRICING_URL,
  hasControlChars,
  normalizePreviewDomain,
  parseRequiredPreviewDomain,
  resolvePreviewDomain,
} from './preview-domain.js';
export { packDirectory, DEFAULT_EXCLUDE_PATTERNS } from './zipper.js';
export { ApiClient } from './api-client.js';
export type { ApiClientAuth } from './api-client.js';
export { ApiError } from './types.js';
export { formatApiError, formatErrorJson } from './errors.js';
export { formatUsageOutput } from './usage-format.js';
export type {
  AuthMode,
  AuthCredential,
  OAuthConfig,
  ClaimGuestProjectResponse,
  ClaimGuestSessionOutcome,
  GhPrCommentResult,
  DeployOptions,
  DeployResult,
  DeploymentDetail,
  DeploymentListItem,
  DeploymentListResponse,
  DeploymentStatus,
  ContentRiskReview,
  PreviewDomain,
  ProjectAccessResponse,
  ProjectAccessUpdate,
  ProjectItem,
  ProjectVersion,
  ProjectVersionsResponse,
  ProjectsResponse,
  ProjectVisibility,
  RedeployLatestResponse,
  RollbackProjectVersionResponse,
  UpdateProjectSlugRequest,
  UpdateProjectSlugResponse,
  UsageResponse,
  QuotaInfo,
  CreateDeploymentResponse,
  CreateGuestDeploymentResponse,
  GuestSessionRecord,
  CliConfig,
} from './types.js';
export type { ArenaResult, ParsedArenaInput, ResolvedArenaEntry } from './arena.js';
