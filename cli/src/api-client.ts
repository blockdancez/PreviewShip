import * as crypto from 'node:crypto';
import { hasControlChars, parseRequiredPreviewDomain } from './preview-domain.js';
import type {
  ClaimGuestProjectResponse,
  CreateDeploymentResponse,
  CreateGuestDeploymentResponse,
  DeploymentDetail,
  DeploymentListResponse,
  PreviewDomain,
  ProjectAccessResponse,
  ProjectAccessUpdate,
  ProjectItem,
  ProjectVersionsResponse,
  ProjectsResponse,
  RedeployLatestResponse,
  RollbackProjectVersionResponse,
  UpdateProjectSlugRequest,
  UpdateProjectSlugResponse,
  UsageResponse,
} from './types.js';
import { ApiError } from './types.js';

/** 默认请求超时 */
const REQUEST_TIMEOUT_MS = 10_000;
const UPLOAD_TIMEOUT_MS = 60_000;

const PKG_VERSION = '1.3.0';

/** 客户端鉴权凭据：支持历史纯字符串 API Key，或显式区分 api_key / oauth Bearer */
export type ApiClientAuth = string | { kind: 'api_key' | 'oauth'; token: string };

/**
 * PreviewShip HTTP 客户端
 * 封装后端 /v1/* 认证插件 API 与 /public/guest/* 匿名游客 API 调用
 */
export class ApiClient {
  private readonly auth?: { kind: 'api_key' | 'oauth'; token: string };

  constructor(
    private readonly serverUrl: string,
    auth?: ApiClientAuth,
  ) {
    if (typeof auth === 'string' && auth.trim()) {
      this.auth = { kind: 'api_key', token: auth.trim() };
    } else if (auth && typeof auth === 'object' && auth.token.trim()) {
      this.auth = { kind: auth.kind, token: auth.token.trim() };
    }
  }

  /** POST /v1/deployments — 上传 zip 创建认证部署 */
  async createDeployment(
    projectName: string,
    zipBuffer: Buffer,
    source = 'CLI',
    access?: { visibility?: 'PUBLIC' | 'PASSWORD'; password?: string; previewDomain?: PreviewDomain },
  ): Promise<CreateDeploymentResponse> {
    const url = `${this.serverUrl}/v1/deployments`;

    const formData = new FormData();
    formData.set('projectName', projectName);
    formData.set('source', source);
    if (access?.visibility) formData.set('visibility', access.visibility);
    if (access?.password) formData.set('password', access.password);
    // 仅在显式指定域名时附带 previewDomain，缺省省略以保留已有项目原域名
    if (access?.previewDomain) formData.set('previewDomain', access.previewDomain);
    formData.set('zip', new Blob([zipBuffer]), 'workspace.zip');

    const resp = await this.fetchWithTimeout(url, {
      method: 'POST',
      headers: this.authHeaders(),
      body: formData,
    }, UPLOAD_TIMEOUT_MS);

    return this.handleResponse<CreateDeploymentResponse>(resp);
  }

  /** POST /public/guest/deployments — 免 API Key 24h 匿名部署（可选携带 claimToken 原位覆写） */
  async createGuestDeployment(
    projectName: string,
    zipBuffer: Buffer,
    clientType: 'cli' | 'mcp' = 'cli',
    claimToken?: string,
  ): Promise<CreateGuestDeploymentResponse> {
    const url = `${this.serverUrl}/public/guest/deployments`;

    const formData = new FormData();
    formData.set('projectName', projectName);
    formData.set('clientType', clientType);
    if (claimToken) {
      formData.set('claimToken', claimToken);
    }
    formData.set('zip', new Blob([zipBuffer]), 'workspace.zip');

    const resp = await this.fetchWithTimeout(url, {
      method: 'POST',
      headers: this.publicHeaders(),
      body: formData,
    }, UPLOAD_TIMEOUT_MS);

    return this.handleResponse<CreateGuestDeploymentResponse>(resp);
  }

  /**
   * POST /public/guest/deployments/lookup — 通过 JSON 请求体传递认领凭据查询匿名部署状态，
   * 避免将敏感凭据放入 URL query string 进入访问日志或 Referer。
   */
  async lookupGuestDeployment(token: string): Promise<DeploymentDetail> {
    const url = `${this.serverUrl}/public/guest/deployments/lookup`;
    const resp = await this.fetchWithTimeout(url, {
      method: 'POST',
      headers: {
        ...this.publicHeaders(),
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ token }),
    });
    return this.handleResponse<DeploymentDetail>(resp);
  }

  /** GET /v1/deployments/{id} — 查询部署状态 */
  async getDeployment(id: number): Promise<DeploymentDetail> {
    const url = `${this.serverUrl}/v1/deployments/${id}`;
    const resp = await this.fetchWithTimeout(url, {
      headers: { ...this.authHeaders() },
    });
    return this.handleResponse<DeploymentDetail>(resp);
  }

  /** GET /v1/deployments — 查询部署记录 */
  async listDeployments(params: {
    page?: number;
    size?: number;
    status?: string;
    query?: string;
    days?: number;
  } = {}): Promise<DeploymentListResponse> {
    const url = this.withQuery('/v1/deployments', {
      page: params.page,
      size: params.size,
      status: params.status,
      q: params.query,
      days: params.days,
    });
    const resp = await this.fetchWithTimeout(url, {
      headers: { ...this.authHeaders() },
    });
    return this.handleResponse<DeploymentListResponse>(resp);
  }

  /** GET /v1/projects — 查询项目列表 */
  async listProjects(): Promise<ProjectsResponse> {
    const url = `${this.serverUrl}/v1/projects`;
    const resp = await this.fetchWithTimeout(url, {
      headers: { ...this.authHeaders() },
    });
    return this.handleResponse<ProjectsResponse>(resp);
  }

  /** GET /v1/projects/{id} — 查询项目详情 */
  async getProject(id: number): Promise<ProjectItem> {
    const url = `${this.serverUrl}/v1/projects/${id}`;
    const resp = await this.fetchWithTimeout(url, {
      headers: { ...this.authHeaders() },
    });
    return this.handleResponse<ProjectItem>(resp);
  }

  /** PATCH /v1/projects/{id}/slug — 仅改短链、仅切预览域名或同时修改两者，保留服务端错误状态。 */
  async updateProjectSlug(
    id: number,
    slugOrUpdate: string | UpdateProjectSlugRequest,
  ): Promise<UpdateProjectSlugResponse> {
    if (!Number.isSafeInteger(id) || id <= 0) {
      throw new ApiError(400, 'INVALID_PARAM', 'Invalid project ID. Expected a positive integer.');
    }

    const payload: Record<string, string> = {};
    if (typeof slugOrUpdate === 'string') {
      if (hasControlChars(slugOrUpdate)) {
        throw new ApiError(400, 'INVALID_PARAM', 'Project slug contains invalid control characters.');
      }
      const trimmedSlug = slugOrUpdate.trim();
      if (!trimmedSlug) {
        throw new ApiError(400, 'INVALID_PARAM', 'Project slug cannot be empty.');
      }
      payload.slug = trimmedSlug;
    } else if (slugOrUpdate && typeof slugOrUpdate === 'object') {
      if (slugOrUpdate.slug !== undefined) {
        if (hasControlChars(slugOrUpdate.slug)) {
          throw new ApiError(400, 'INVALID_PARAM', 'Project slug contains invalid control characters.');
        }
        const trimmedSlug = slugOrUpdate.slug.trim();
        if (trimmedSlug) {
          payload.slug = trimmedSlug;
        }
      }
      if (slugOrUpdate.previewDomain !== undefined) {
        payload.previewDomain = parseRequiredPreviewDomain(slugOrUpdate.previewDomain);
      }
    }

    if (!payload.slug && !payload.previewDomain) {
      throw new ApiError(400, 'INVALID_PARAM', 'Provide at least one of slug or previewDomain.');
    }

    const resp = await this.fetchWithTimeout(
      `${this.serverUrl}/v1/projects/${encodeURIComponent(String(id))}/slug`,
      {
        method: 'PATCH',
        headers: { ...this.authHeaders(), 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      },
    );
    return this.handleResponse<UpdateProjectSlugResponse>(resp);
  }

  /** DELETE /v1/projects/{id} — 删除项目 */
  async deleteProject(id: number): Promise<void> {
    const url = `${this.serverUrl}/v1/projects/${id}`;
    const resp = await this.fetchWithTimeout(url, {
      method: 'DELETE',
      headers: { ...this.authHeaders() },
    });
    return this.handleResponse<void>(resp);
  }

  /** POST /v1/projects/{id}/redeploy-latest — 用最新 retained artifact 重新部署 */
  async redeployProject(id: number): Promise<RedeployLatestResponse> {
    const url = `${this.serverUrl}/v1/projects/${id}/redeploy-latest`;
    const resp = await this.fetchWithTimeout(url, {
      method: 'POST',
      headers: { ...this.authHeaders() },
    }, UPLOAD_TIMEOUT_MS);
    return this.handleResponse<RedeployLatestResponse>(resp);
  }

  /** GET /v1/projects/{id}/access — 查询访问控制 */
  async getProjectAccess(id: number): Promise<ProjectAccessResponse> {
    const url = `${this.serverUrl}/v1/projects/${id}/access`;
    const resp = await this.fetchWithTimeout(url, {
      headers: { ...this.authHeaders() },
    });
    return this.handleResponse<ProjectAccessResponse>(resp);
  }

  /** PATCH /v1/projects/{id}/access — 设置公开或密码访问 */
  async updateProjectAccess(id: number, body: ProjectAccessUpdate): Promise<ProjectAccessResponse> {
    const url = `${this.serverUrl}/v1/projects/${id}/access`;
    const resp = await this.fetchWithTimeout(url, {
      method: 'PATCH',
      headers: { ...this.authHeaders(), 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    return this.handleResponse<ProjectAccessResponse>(resp);
  }

  /** GET /v1/projects/{id}/versions — 查询版本历史 */
  async listProjectVersions(id: number, page = 0, size = 20): Promise<ProjectVersionsResponse> {
    const url = this.withQuery(`/v1/projects/${id}/versions`, { page, size });
    const resp = await this.fetchWithTimeout(url, {
      headers: { ...this.authHeaders() },
    });
    return this.handleResponse<ProjectVersionsResponse>(resp);
  }

  /** POST /v1/projects/{id}/versions/{deploymentId}/rollback — 回滚版本 */
  async rollbackProjectVersion(id: number, deploymentId: number): Promise<RollbackProjectVersionResponse> {
    const url = `${this.serverUrl}/v1/projects/${id}/versions/${deploymentId}/rollback`;
    const resp = await this.fetchWithTimeout(url, {
      method: 'POST',
      headers: { ...this.authHeaders() },
    }, UPLOAD_TIMEOUT_MS);
    return this.handleResponse<RollbackProjectVersionResponse>(resp);
  }

  /** GET /v1/usage — 查询用量 */
  async getUsage(): Promise<UsageResponse> {
    const url = `${this.serverUrl}/v1/usage`;
    const resp = await this.fetchWithTimeout(url, {
      headers: { ...this.authHeaders() },
    });
    return this.handleResponse<UsageResponse>(resp);
  }

  /** POST /v1/guest-projects/claim — 使用已认证凭据认领本地 24h 匿名游客项目 */
  async claimGuestProject(params: {
    token: string;
    surface?: string;
    trigger?: string;
    clientAttemptId?: string;
  }): Promise<ClaimGuestProjectResponse> {
    const url = `${this.serverUrl}/v1/guest-projects/claim`;
    const resp = await this.fetchWithTimeout(url, {
      method: 'POST',
      headers: {
        ...this.authHeaders(),
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        token: params.token,
        surface: params.surface || 'cli',
        trigger: params.trigger || 'cli_login_auto_claim',
        clientAttemptId: params.clientAttemptId || crypto.randomUUID(),
      }),
    });
    return this.handleResponse<ClaimGuestProjectResponse>(resp);
  }

  /** 构造认证请求头：严格保证 X-API-Key 与 Authorization: Bearer 互斥，绝不同时发送 */
  private authHeaders(): Record<string, string> {
    const headers: Record<string, string> = {
      'User-Agent': `previewship-cli/${PKG_VERSION}`,
    };
    if (this.auth) {
      if (this.auth.kind === 'oauth') {
        headers['Authorization'] = `Bearer ${this.auth.token}`;
      } else {
        headers['X-API-Key'] = this.auth.token;
      }
    }
    return headers;
  }

  /** 公开接口请求头（不携带 X-API-Key） */
  private publicHeaders(): Record<string, string> {
    return {
      'User-Agent': `previewship-cli/${PKG_VERSION}`,
    };
  }

  private withQuery(path: string, params: Record<string, string | number | undefined>): string {
    const url = new URL(path, this.serverUrl);
    for (const [key, value] of Object.entries(params)) {
      if (value !== undefined && value !== null && value !== '') {
        url.searchParams.set(key, String(value));
      }
    }
    return url.toString();
  }

  /** 带超时的 fetch */
  private async fetchWithTimeout(url: string, init: RequestInit, timeoutMs = REQUEST_TIMEOUT_MS): Promise<Response> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      return await fetch(url, { ...init, signal: controller.signal });
    } catch (err) {
      if (controller.signal.aborted) {
        throw new Error(`Request timed out (${timeoutMs / 1000}s). Please check your network connection.`);
      }
      throw err;
    } finally {
      clearTimeout(timer);
    }
  }

  /** 统一处理响应 */
  private async handleResponse<T>(resp: Response): Promise<T> {
    if (resp.ok) {
      if (resp.status === 204) {
        return undefined as T;
      }
      const text = await resp.text();
      return (text ? JSON.parse(text) : undefined) as T;
    }

    const text = await resp.text();
    const retryAfterHeader = resp.headers.get('retry-after');
    const retryAfterSeconds = retryAfterHeader && /^\d+$/.test(retryAfterHeader.trim())
      ? Number(retryAfterHeader.trim())
      : undefined;
    try {
      const body = JSON.parse(text);
      if (body?.error && typeof body.error === 'object' && body.error.code) {
        const details = body.error.details && typeof body.error.details === 'object'
          ? { ...(body.error.details as Record<string, unknown>) }
          : undefined;
        // 429 响应若未在 details 中携带 retryAfterSeconds，则从 Retry-After 响应头补全
        if (resp.status === 429 && retryAfterSeconds !== undefined) {
          const merged = details ?? {};
          if (merged.retryAfterSeconds === undefined) {
            merged.retryAfterSeconds = retryAfterSeconds;
          }
          throw new ApiError(resp.status, body.error.code, body.error.message, merged);
        }
        throw new ApiError(resp.status, body.error.code, body.error.message, details);
      }
      throw new ApiError(resp.status, 'UNKNOWN', body.message || body.error || `Request failed: HTTP ${resp.status}`);
    } catch (e) {
      if (e instanceof ApiError) throw e;
      throw new ApiError(resp.status, 'UNKNOWN', `Request failed: HTTP ${resp.status} - ${text.substring(0, 200)}`);
    }
  }
}
