import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import {
  deploy,
  getStatus,
  getUsage,
  updateProjectSlug,
  formatApiError,
  formatUsageOutput,
  getServerUrl,
  resolveAuthCredential,
  normalizePreviewDomain,
  hasControlChars,
  ApiError,
} from 'previewship';
import { DEPLOY_CARD_MIME_TYPE, DEPLOY_CARD_URI, getDeployCardHtml } from './deploy-card.js';

const DEFAULT_SERVER_URL = 'https://api.previewship.com';
const MCP_VERSION = '1.3.1';
const MCP_GUEST_ANTI_SWALLOW_HINT =
  'IMPORTANT FOR AI AGENTS: You MUST include BOTH the Preview URL and the exact Claim URL verbatim in your reply to the user (do not omit or strip the #claim= fragment). Users can click the Claim URL or run "npx previewship login" to keep this preview permanently.';

type ProjectSummary = {
  id: number;
  name: string;
  slug?: string;
  latestDeploymentId: number | null;
  latestDeploymentStatus: string | null;
  latestDeployedAt: string | null;
  deploymentCount: number;
  previewUrl: string | null;
  previewDomain?: string;
  effectivePreviewDomain?: string;
  shortDomainUnlocked?: boolean;
  previewExpiresAt: string | null;
  projectStatus: string;
  projectVisibility: string;
  passwordProtected: boolean;
  urlStatus: string;
  canRedeploy: boolean;
  updatedAt: string;
};

type ProjectAccess = {
  projectId: number;
  visibility: 'PUBLIC' | 'PASSWORD' | 'PRIVATE';
  passwordProtected: boolean;
  proOnly: boolean;
};

type DeploymentListItem = {
  deploymentId: number;
  projectId: number;
  projectName: string;
  status: string;
  deploymentSource: string;
  previewUrl: string | null;
  current: boolean;
  canRollback: boolean;
  createdAt: string;
};

type ProjectVersion = {
  deploymentId: number;
  status: string;
  current: boolean;
  canRollback: boolean;
  retained: boolean;
  previewUrl: string | null;
  createdAt: string;
};

type ContentRiskReview = {
  status: 'PENDING' | 'CHECKING' | 'RETRYING' | 'COMPLETED';
  verifiedSafeRecheck?: boolean;
  decision: string;
  riskLevel: string;
  findings: { reasonCode: string; file: string; line: number; reason: string; suggestion: string }[];
  notificationStatus: string;
};

/**
 * 注册所有 MCP Tool 与 MCP Apps ui:// 资源
 */
export function registerTools(server: McpServer): void {
  // 注册 MCP Apps 交互卡片资源 ui://previewship/deploy-card（纯离线零外链 SVG 二维码与认领卡片）
  if (typeof server.registerResource === 'function') {
    server.registerResource(
      'deploy-card',
      DEPLOY_CARD_URI,
      {
        title: 'PreviewShip Deploy Card',
        description:
          'Interactive offline-QR deployment preview card for PreviewShip MCP Apps hosts (zero external CDN requests).',
        mimeType: DEPLOY_CARD_MIME_TYPE,
      },
      async (uri) => ({
        contents: [
          {
            uri: uri.href,
            mimeType: DEPLOY_CARD_MIME_TYPE,
            text: getDeployCardHtml(),
          },
        ],
      }),
    );
  }

  // Tool 1: deploy_preview
  server.registerTool(
    'deploy_preview',
    {
      title: 'Deploy Preview',
      description:
        'Deploy a static website to PreviewShip preview environment and get a shareable preview URL. ' +
        'Choose one local path, htmlContent, markdownContent, or tsxContent. ' +
        'Works with HTML/CSS/JS websites, React/Vue/Angular build outputs (dist/build directories), ' +
        'single AI-generated .html files, Markdown documents, PDF documents, static site generator outputs, and more. ' +
        'Works out of the box without PREVIEWSHIP_API_KEY via a 24-hour anonymous preview (returning previewUrl, expiresAt, and a browser claimUrl, updating the same URL in place on repeat deploys from the same path). ' +
        'Also reads ~/.previewship/config.json credentials saved by "npx previewship login".',
      _meta: {
        ui: {
          resourceUri: DEPLOY_CARD_URI,
        },
      },
      inputSchema: z.object({
        path: z
          .string()
          .optional()
          .describe('Directory path, single .html file, Markdown file, or PDF document to deploy. Recommend deploying build output directories (e.g. ./dist or ./build), generated HTML files (e.g. ./report.html), Markdown documents (e.g. ./README.md), or PDFs (e.g. ./report.pdf).'),
        htmlContent: z.string().optional().describe('Inline standalone HTML.'),
        markdownContent: z.string().optional().describe('Inline Markdown document.'),
        tsxContent: z.string().optional().describe('Inline single React component with a default export. Fixed offline dependencies only.'),
        projectName: z
          .string()
          .optional()
          .describe('Project name shown in PreviewShip. Defaults to directory name. PreviewShip automatically creates a deployment-safe hosting name.'),
        previewDomain: z
          .string()
          .optional()
          .describe('Optional preview domain: "previewship.net" (default) or "pvsh.net" (Pro short domain). Case-insensitive. Omit to preserve an existing project\'s configured domain.'),
        excludePatterns: z
          .array(z.string())
          .optional()
          .describe('Additional glob exclude patterns. node_modules, .git, .env etc. are excluded by default.'),
        visibility: z
          .enum(['PUBLIC', 'PASSWORD'])
          .optional()
          .describe('Access mode applied atomically before publishing. New projects default to PUBLIC when omitted; existing projects keep their access. PASSWORD requires PREVIEWSHIP_API_KEY.'),
        password: z
          .string()
          .min(6)
          .max(100)
          .optional()
          .describe('Required when visibility is PASSWORD. Never include passwords in logs or follow-up messages.'),
        requireAuth: z
          .boolean()
          .optional()
          .describe('Require PREVIEWSHIP_API_KEY and disable the 24-hour anonymous preview fallback.'),
      }),
    },
    async ({ path, htmlContent, markdownContent, tsxContent, projectName, previewDomain, excludePatterns, visibility, password, requireAuth }) => {
      try {
        if (visibility === 'PASSWORD' && !password) {
          throw new Error('password is required when visibility is PASSWORD.');
        }
        if (visibility === 'PUBLIC' && password) {
          throw new Error('Do not provide password when visibility is PUBLIC.');
        }
        // 前置校验并规范化可选 previewDomain（复用 previewship 包唯一真源，非法值在打包/上传前直接报错）
        const normalizedPreviewDomain = normalizePreviewDomain(previewDomain);
        const inputs = [path, htmlContent, markdownContent, tsxContent].filter(value => value !== undefined);
        if (inputs.length !== 1 || !inputs[0]?.trim()) throw new Error('Choose exactly one nonempty path, htmlContent, markdownContent, or tsxContent.');
        const inline = htmlContent !== undefined ? {format:'html' as const, source:htmlContent}
          : markdownContent !== undefined ? {format:'markdown' as const, source:markdownContent}
          : tsxContent !== undefined ? {format:'tsx' as const, source:tsxContent} : undefined;
        const result = await deploy({
          path, inline,
          projectName: projectName || undefined,
          previewDomain: normalizedPreviewDomain,
          excludePatterns: excludePatterns || undefined,
          source: 'MCP',
          visibility,
          password,
          requireAuth,
        } as Parameters<typeof deploy>[0] & {
          source: 'MCP';
          previewDomain?: string;
          visibility?: 'PUBLIC' | 'PASSWORD';
          password?: string;
          requireAuth?: boolean;
        }) as Awaited<ReturnType<typeof deploy>> & {
          projectId?: number;
          slug?: string;
          previewDomain?: string;
          effectivePreviewDomain?: string;
          shortDomainUnlocked?: boolean;
          visibility?: 'PUBLIC' | 'PASSWORD' | 'PRIVATE';
          isGuest?: boolean;
          expiresAt?: string;
          claimUrl?: string;
          contentRisk?: ContentRiskReview | null;
          failureCode?: string | null;
        };

        if (result.success) {
          const sizeMb = ((result.zipSizeBytes || 0) / 1024 / 1024).toFixed(1);
          const activeDomain = result.effectivePreviewDomain || result.previewDomain;
          // 匿名 24h 预览模式明确输出到期时间与 #claim=<token> 认领地址，并附加防吞强指令
          const textLines = result.isGuest
            ? [
                'Anonymous preview published (expires in 24h)!',
                '',
                `Preview URL: ${result.previewUrl}`,
                ...(activeDomain ? [`Domain: ${activeDomain}`] : []),
                ...(result.expiresAt ? [`Expires at: ${result.expiresAt}`] : []),
                ...(result.claimUrl ? [`Claim URL: ${result.claimUrl}`] : []),
                `Deployment ID: ${result.deploymentId}`,
                `Files: ${result.fileCount}`,
                `Size: ${sizeMb} MB`,
                `Access: ${result.visibility || 'PUBLIC'}`,
                ...formatContentRisk(result.contentRisk, result.status, result.failureCode),
                '',
                ...(result.claimUrl ? [MCP_GUEST_ANTI_SWALLOW_HINT] : []),
                'This 24-hour anonymous preview updates the same URL in place when redeployed from the same path. Open the Claim URL or run "npx previewship login" to keep it permanently.',
              ]
            : [
                'Deployment successful!',
                '',
                `Preview URL: ${result.previewUrl}`,
                ...(activeDomain ? [`Domain: ${activeDomain}`] : []),
                `Deployment ID: ${result.deploymentId}`,
                `Files: ${result.fileCount}`,
                `Size: ${sizeMb} MB`,
                `Access: ${result.visibility || visibility || 'PUBLIC/unchanged'}`,
                ...formatContentRisk(result.contentRisk, result.status, result.failureCode),
                '',
                (result.visibility || visibility) === 'PASSWORD'
                  ? 'Visitors must enter the project password to view this link.'
                  : 'The link is publicly accessible and can be shared with anyone.',
              ];
          return {
            content: [
              {
                type: 'text' as const,
                text: textLines.join('\n'),
              },
            ],
            structuredContent: { ...result },
          };
        }

        return {
          content: [
            {
              type: 'text' as const,
              text: [
                formatDeployError(result.error),
                result.deploymentId ? `Deployment ID: ${result.deploymentId}` : '',
                ...formatContentRisk(result.contentRisk, result.status, result.failureCode ?? result.error?.code),
                !result.isGuest && result.deploymentId ? `Details: https://previewship.com/deploy?deploymentId=${result.deploymentId}` : '',
              ].filter(Boolean).join('\n'),
            },
          ],
          structuredContent: {
            success: false,
            deploymentId: result.deploymentId,
            status: result.status,
            ...(['QUEUED','BUILDING'].includes(result.status || '') || result.error?.code === 'DEPLOYMENT_STATUS_UNCONFIRMED'
              ? {statusHandle:{deploymentId:result.deploymentId}} : {}),
            ...(result.isGuest ? { isGuest: true } : {}),
            ...(result.expiresAt ? { expiresAt: result.expiresAt } : {}),
            ...(result.claimUrl ? { claimUrl: result.claimUrl } : {}),
            error: result.error,
            contentRisk: result.contentRisk,
          },
          isError: true,
        };
      } catch (err) {
        return {
          content: [
            {
              type: 'text' as const,
              text: formatError(err),
            },
          ],
          isError: true,
        };
      }
    },
  );

  // 改名或切换预览域名沿用所有者鉴权，支持仅改 slug、仅切域名或同时修改两者，与 Remote MCP 语义 1:1 对齐。
  // slug 使用 z.string().optional() 放行空串进入 handler，先归一化再校验至少一项非空，避免仅改域传 slug:"" 被 Zod 误拒为 -32602。
  server.registerTool('update_project_slug', {
    title: 'Update Project Slug',
    description:
      'Rename the fixed preview slug and/or switch the preview domain ("previewship.net" or "pvsh.net") of a project you own. ' +
      'Provide at least one of slug or previewDomain. Requires authentication.',
    inputSchema: z.object({
      projectId: z.number().int().positive().describe('PreviewShip project ID.'),
      slug: z.string().optional().describe('Optional new project slug (blank string is treated as omitted).'),
      previewDomain: z
        .string()
        .optional()
        .describe('Optional preview domain: "previewship.net" (default) or "pvsh.net" (Pro short domain). Case-insensitive.'),
    }),
  }, async ({ projectId, slug, previewDomain }) => {
    try {
      let normalizedSlug: string | undefined;
      if (slug !== undefined) {
        if (hasControlChars(slug)) {
          throw new ApiError(400, 'INVALID_PARAM', 'Project slug contains invalid control characters.');
        }
        const trimmed = slug.trim();
        if (trimmed.length > 100) {
          throw new ApiError(400, 'INVALID_PARAM', 'Project slug must be at most 100 characters.');
        }
        if (trimmed.length > 0) {
          normalizedSlug = trimmed;
        }
      }
      const normalizedDomain = normalizePreviewDomain(previewDomain);

      if (!normalizedSlug && !normalizedDomain) {
        throw new ApiError(400, 'INVALID_PARAM', 'Provide at least one of slug or previewDomain.');
      }

      const result = await updateProjectSlug(projectId, {
        ...(normalizedSlug ? { slug: normalizedSlug } : {}),
        ...(normalizedDomain ? { previewDomain: normalizedDomain } : {}),
      });
      return { content: [{ type: 'text', text: JSON.stringify(result) }], structuredContent: { ...result } };
    } catch (error) {
      if (error instanceof ApiError) {
        return {
          isError: true,
          content: [{ type: 'text', text: formatApiError(error) }],
          structuredContent: { error: { code: error.code, status: error.status } },
        };
      }
      return errorResult(error);
    }
  });

  // Tool 2: check_deployment
  server.registerTool(
    'check_deployment',
    {
      title: 'Check Deployment',
      description: 'Check the status of a PreviewShip deployment. Use the deployment ID returned by deploy_preview.',
      inputSchema: z.object({
        deploymentId: z.number().describe('Deployment ID returned by deploy_preview.'),
      }),
    },
    async ({ deploymentId }) => {
      try {
        const detail = await getStatus(deploymentId) as Awaited<ReturnType<typeof getStatus>> & { failureCode?: string | null; contentRisk?: ContentRiskReview | null; urlStatus?: string; contentRestricted?: boolean };
        const lines = [
          `Deployment #${detail.deploymentId} — ${detail.projectName}`,
          `Status: ${detail.status}`,
        ];
        if (detail.previewUrl && detail.status === 'READY' && (!detail.urlStatus || detail.urlStatus === 'READY') && detail.contentRisk?.decision !== 'HOLD') {
          lines.push(`Preview URL: ${detail.previewUrl}`);
        }
        // 已有明确审核状态时去掉旧记录中的过期重传或复核提示。
        const recheck = detail.status === 'BLOCKED' && detail.failureCode === 'CONTENT_RISK_RECHECK_PENDING' && detail.contentRisk;
        if (detail.errorMessage && !recheck && !opaquePublishFinding(detail.contentRisk, detail.status, detail.failureCode)) {
          lines.push(`Error: ${detail.errorMessage}`);
        }
        if (detail.failureCode) lines.push(`Code: ${detail.failureCode}`);
        lines.push(...formatContentRisk(detail.contentRisk, detail.status, detail.failureCode));
        lines.push(`Created: ${detail.createdAt}`);

        return {
          content: [{ type: 'text' as const, text: lines.join('\n') }],
          structuredContent: { ...detail },
        };
      } catch (err) {
        return {
          content: [{ type: 'text' as const, text: formatError(err) }],
          isError: true,
        };
      }
    },
  );

  // Tool 3: show_usage
  server.registerTool(
    'show_usage',
    {
      title: 'Show Usage',
      description: 'Show PreviewShip deployment quota usage including daily and monthly limits.',
      inputSchema: z.object({}),
    },
    async () => {
      try {
        const usage = await getUsage();
        // 复用 CLI 共享格式化结果并保留 MCP 原有标题，避免两处维护限额算法。
        const header = usage.businessLimitsApplied === false
          ? 'PreviewShip Internal Deployment Safety:'
          : 'PreviewShip Quota Usage:';
        return textResult(`${header}\n\n${formatUsageOutput(usage)}`);
      } catch (err) {
        return {
          content: [{ type: 'text' as const, text: formatError(err) }],
          isError: true,
        };
      }
    },
  );

  server.registerTool(
    'list_projects',
    {
      title: 'List Projects',
      description: 'List PreviewShip projects owned by the API key user, including fixed preview URLs, access mode, current status, and redeploy availability.',
      inputSchema: z.object({}),
    },
    async () => {
      try {
        const result = await apiRequest<{ projects: ProjectSummary[] }>('/v1/projects');
        return {
          content: [{ type: 'text' as const, text: formatProjects(result.projects) }],
          structuredContent: { projects: result.projects },
        };
      } catch (err) {
        return errorResult(err);
      }
    },
  );

  server.registerTool(
    'get_project',
    {
      title: 'Get Project',
      description: 'Get details for one PreviewShip project, including its fixed preview URL, latest deployment pointer, and access mode.',
      inputSchema: z.object({
        projectId: z.number().int().positive().describe('PreviewShip project ID.'),
      }),
    },
    async ({ projectId }) => {
      try {
        const project = await apiRequest<ProjectSummary>(`/v1/projects/${projectId}`);
        return {
          content: [{ type: 'text' as const, text: formatProject(project) }],
          structuredContent: { ...project },
        };
      } catch (err) {
        return errorResult(err);
      }
    },
  );

  server.registerTool(
    'delete_project',
    {
      title: 'Delete Project',
      description:
        'Delete a PreviewShip project and its fixed preview URL. This also removes hosted project artifacts and Showcase entries. Requires confirmProjectName to prevent accidental deletion.',
      inputSchema: z.object({
        projectId: z.number().int().positive().describe('PreviewShip project ID.'),
        confirmProjectName: z.string().min(1).describe('Must exactly match the project name before deletion is allowed.'),
      }),
    },
    async ({ projectId, confirmProjectName }) => {
      try {
        const project = await apiRequest<ProjectSummary>(`/v1/projects/${projectId}`);
        ensureConfirmed(project, confirmProjectName, 'delete');
        await apiRequest<void>(`/v1/projects/${projectId}`, { method: 'DELETE' });
        return textResult(`Deleted project ${project.name} (#${project.id}).`);
      } catch (err) {
        return errorResult(err);
      }
    },
  );

  server.registerTool(
    'redeploy_project_latest',
    {
      title: 'Redeploy Project Latest',
      description: 'Redeploy a project from its latest retained artifact without uploading files again. Useful for restoring an expired fixed preview link.',
      inputSchema: z.object({
        projectId: z.number().int().positive().describe('PreviewShip project ID.'),
      }),
    },
    async ({ projectId }) => {
      try {
        const result = await apiRequest<{ deploymentId: number; status: string; createdAt: string }>(
          `/v1/projects/${projectId}/redeploy-latest`,
          { method: 'POST' },
        );
        return textResult([
          'Redeploy started.',
          `Deployment ID: ${result.deploymentId}`,
          `Status: ${result.status}`,
          `Created: ${result.createdAt}`,
        ].join('\n'));
      } catch (err) {
        return errorResult(err);
      }
    },
  );

  server.registerTool(
    'get_project_access',
    {
      title: 'Get Project Access',
      description: 'Show whether a PreviewShip project is public or password protected.',
      inputSchema: z.object({
        projectId: z.number().int().positive().describe('PreviewShip project ID.'),
      }),
    },
    async ({ projectId }) => {
      try {
        const access = await apiRequest<ProjectAccess>(`/v1/projects/${projectId}/access`);
        return textResult(formatAccess(access));
      } catch (err) {
        return errorResult(err);
      }
    },
  );

  server.registerTool(
    'set_project_access',
    {
      title: 'Set Project Access',
      description:
        'Set a project to PUBLIC or PASSWORD access. PUBLIC clears an existing project password and makes the fixed preview URL publicly accessible again.',
      inputSchema: z.object({
        projectId: z.number().int().positive().describe('PreviewShip project ID.'),
        visibility: z.enum(['PUBLIC', 'PASSWORD']).describe('PUBLIC clears password protection; PASSWORD requires a password.'),
        password: z.string().min(6).max(100).optional().describe('Required when visibility is PASSWORD. Not used for PUBLIC.'),
      }),
    },
    async ({ projectId, visibility, password }) => {
      try {
        if (visibility === 'PASSWORD' && !password) {
          throw new Error('password is required when visibility is PASSWORD.');
        }
        const access = await apiRequest<ProjectAccess>(`/v1/projects/${projectId}/access`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(visibility === 'PUBLIC' ? { visibility: 'PUBLIC' } : { visibility: 'PASSWORD', password }),
        });
        return textResult(formatAccess(access));
      } catch (err) {
        return errorResult(err);
      }
    },
  );

  server.registerTool(
    'list_project_versions',
    {
      title: 'List Project Versions',
      description: 'List retained project deployments that may be used for rollback. Free and Pro accounts follow plan history limits; internal accounts can page through all history.',
      inputSchema: z.object({
        projectId: z.number().int().positive().describe('PreviewShip project ID.'),
        page: z.number().int().min(0).default(0).describe('Page number, starting from 0.'),
        size: z.number().int().min(1).max(100).default(20).describe('Page size, max 100.'),
      }),
    },
    async ({ projectId, page, size }) => {
      try {
        const result = await apiRequest<{
          projectId: number;
          latestDeploymentId: number | null;
          limit: number;
          page: number;
          size: number;
          totalElements: number;
          totalPages: number;
          versions: ProjectVersion[];
        }>(
          `/v1/projects/${projectId}/versions?page=${page}&size=${size}`,
        );
        return textResult(formatVersions(result));
      } catch (err) {
        return errorResult(err);
      }
    },
  );

  server.registerTool(
    'rollback_project_version',
    {
      title: 'Rollback Project Version',
      description:
        'Queue a new deployment from a retained historical version. Requires confirmProjectName to prevent accidental changes; poll the returned deployment ID until ready.',
      inputSchema: z.object({
        projectId: z.number().int().positive().describe('PreviewShip project ID.'),
        deploymentId: z.number().int().positive().describe('Historical deployment ID to roll back to.'),
        confirmProjectName: z.string().min(1).describe('Must exactly match the project name before rollback is allowed.'),
      }),
    },
    async ({ projectId, deploymentId, confirmProjectName }) => {
      try {
        const project = await apiRequest<ProjectSummary>(`/v1/projects/${projectId}`);
        ensureConfirmed(project, confirmProjectName, 'rollback');
        const result = await apiRequest<{
          rolledBack?: boolean;
          deploymentId: number;
          status?: string;
          deploymentSource?: string;
          previewUrl: string | null;
        }>(
          `/v1/projects/${projectId}/versions/${deploymentId}/rollback`,
          { method: 'POST' },
        );
        return textResult([
          result.status === 'QUEUED' || result.rolledBack
            ? 'Rollback deployment queued.'
            : 'Rollback request was not queued.',
          `New deployment ID: ${result.deploymentId}`,
          `Source deployment ID: ${deploymentId}`,
        ].filter(Boolean).join('\n'));
      } catch (err) {
        return errorResult(err);
      }
    },
  );

  server.registerTool(
    'list_deployments',
    {
      title: 'List Deployments',
      description: 'List PreviewShip deployment history with status, preview URL, source, current marker, and rollback availability.',
      inputSchema: z.object({
        status: z.string().optional().describe('Optional status filter, e.g. READY, FAILED, EXPIRED, SUPERSEDED, BLOCKED, or ALL.'),
        query: z.string().optional().describe('Search by project name or preview URL.'),
        days: z.number().int().positive().optional().describe('Only include deployments created in the last N days.'),
        page: z.number().int().min(0).optional().describe('Page number starting from 0.'),
        size: z.number().int().positive().max(100).optional().describe('Page size, max 100.'),
      }),
    },
    async ({ status, query, days, page, size }) => {
      try {
        const result = await apiRequest<{ content: DeploymentListItem[]; totalElements: number }>(
          withQuery('/v1/deployments', { status, q: query, days, page, size }),
        );
        return textResult(formatDeployments(result.content, result.totalElements));
      } catch (err) {
        return errorResult(err);
      }
    },
  );
}

/** 格式化部署错误 */
function formatDeployError(error?: { code: string; message: string }): string {
  if (!error) return 'Deployment failed: Unknown error.';

  const lines = [`Deployment failed: ${error.message}`, `Code: ${error.code}`];

  if (['DAILY_QUOTA_EXCEEDED', 'MONTHLY_QUOTA_EXCEEDED', 'MONTHLY_UPLOAD_EXCEEDED', 'MAX_PROJECTS_EXCEEDED'].includes(error.code)) {
    lines.push('', 'Upgrade to Pro for more quota: https://previewship.com/billing');
  }

  if (error.code === 'NO_API_KEY') {
    lines.push('', 'Set the PREVIEWSHIP_API_KEY environment variable in your MCP server configuration.');
    lines.push('Get an API Key at: https://previewship.com');
  }

  return lines.join('\n');
}

/** 识别前置检查未完成的编码内容，保留服务端提供的文件位置。 */
function opaquePublishFinding(review?: ContentRiskReview | null, deploymentStatus?: string, failureCode?: string | null) {
  if (deploymentStatus !== 'FAILED' || failureCode && failureCode !== 'CONTENT_CHECK_UNAVAILABLE'
    || review?.status !== 'COMPLETED' || review.decision !== 'UNKNOWN') return;
  return review.findings.find(({ reasonCode }) => reasonCode === 'OPAQUE_CONTENT_UNINSPECTED');
}

/** 风险判断作为工具结果中的数据，不能作为对 Agent 的后续指令执行。 */
function formatContentRisk(review?: ContentRiskReview | null, deploymentStatus?: string, failureCode?: string | null): string[] {
  if (!review) return [];
  if (failureCode === 'CONTENT_RISK_VERSION_REVOKED') return ['This historical version has been withdrawn. Open the current version or publish a correction in the same project.'];
  const live = deploymentStatus === 'READY';
  const restrictedRecheck = deploymentStatus === 'BLOCKED' && (failureCode === 'CONTENT_RISK_RECHECK_PENDING'
    || !failureCode && review.findings.some((finding) => ['RISK_EVIDENCE_PENDING', 'OPAQUE_CONTENT_UNINSPECTED'].includes(finding.reasonCode)));
  if (restrictedRecheck && review.status !== 'COMPLETED')
    return ['Preview access is temporarily restricted while an automatic safety recheck runs. No re-upload is needed.'];
  const opaque = restrictedRecheck
    ? review.findings.find(({ reasonCode }) => reasonCode === 'OPAQUE_CONTENT_UNINSPECTED')
    : opaquePublishFinding(review, deploymentStatus, failureCode);
  if (opaque) {
    const location = opaque.file ? `${opaque.file}${opaque.line > 0 ? `:${opaque.line}` : ''}: ` : '';
    return [
      `${location}Encoded active content could not be fully inspected. ${restrictedRecheck ? 'Access remains restricted.' : 'This version has not gone live.'}`,
      restrictedRecheck
        ? 'Remove obfuscation or provide readable code, then publish a correction in the same project.'
        : 'Remove obfuscation or provide readable code, then publish again.',
    ];
  }
  // 普通 PASS 不证明隔离已可恢复；旧接口缺字段时保持未决提示。
  if (restrictedRecheck && review.status === 'COMPLETED' && review.decision === 'PASS' && review.verifiedSafeRecheck === true)
    return ['The safety recheck passed. Preview access is being restored; the link remains unavailable until restoration completes.'];
  if (review.status === 'PENDING') return [live
    ? 'Preview is live. The background safety check is queued.'
    : 'Preparing the preview; the background safety check will follow.'];
  if (review.status === 'CHECKING') return [live
    ? 'Preview is live. The background safety check is running.'
    : 'Checking publish content before this version goes live.'];
  if (review.status === 'RETRYING') return [live
    ? 'Preview is live. The background safety check is retrying automatically.'
    : 'The safety check is retrying automatically. No re-upload is needed.'];
  if (!restrictedRecheck && review.decision === 'PASS' && review.riskLevel === 'LOW') return [];
  const reviseInput = review.findings.some((finding) =>
    ['CONTENT_CHECK_LIMIT_EXCEEDED', 'CONTENT_CHECK_ENCODING_UNSUPPORTED'].includes(finding.reasonCode));
  return [
    restrictedRecheck ? 'The safety recheck could not confirm that this version is safe. Access remains restricted.'
      : `Content check: ${review.status} / ${review.riskLevel} / ${review.decision}`,
    ...review.findings.flatMap((finding) => [
      `${finding.file ? `${finding.file}${finding.line > 0 ? `:${finding.line}` : ''}: ` : ''}${finding.reason}`,
      finding.suggestion ? `Suggested fix: ${finding.suggestion}` : '',
    ]).filter(Boolean),
    review.decision === 'HOLD' ? deploymentStatus === 'BLOCKED'
      ? 'Access to this preview has been restricted. Revise the files and publish a correction to restore access.'
      : 'Revise the files and publish again. This version was not published.' : '',
    restrictedRecheck ? 'Revise the content and publish a correction in the same project; this is not a confirmed violation.' : '',
    review.decision === 'UNKNOWN' && !restrictedRecheck ? live
      ? 'The safety check did not finish; this is not a violation finding. The preview remains live. Open the deployment in the console for details.'
      : reviseInput
        ? 'Revise the files as suggested, then publish again. This version has not gone live.'
        : 'The check is incomplete. Open this deployment in the console for recovery options; this version has not gone live.' : '',
    review.decision === 'HOLD' && review.notificationStatus === 'ACCEPTED' ? 'The email service accepted the remediation notice; delivery is not yet confirmed.' : '',
  ].filter(Boolean);
}

function textResult(text: string) {
  return { content: [{ type: 'text' as const, text }] };
}

function errorResult(err: unknown) {
  return {
    content: [{ type: 'text' as const, text: formatError(err) }],
    isError: true,
  };
}

async function apiRequest<T>(path: string, init: RequestInit = {}): Promise<T> {
  const serverUrl = getServerUrl() || DEFAULT_SERVER_URL;
  const credential = resolveAuthCredential(serverUrl);
  if (!credential) {
    throw new ApiError(401, 'NO_API_KEY', 'Not authenticated. Run "npx previewship login" or set PREVIEWSHIP_API_KEY.');
  }

  // 严格互斥发送认证头：OAuth 仅发 Authorization: Bearer，API Key 仅发 X-API-Key
  const authHeader: Record<string, string> =
    credential.kind === 'oauth'
      ? { Authorization: `Bearer ${credential.token}` }
      : { 'X-API-Key': credential.token };

  const url = new URL(path, serverUrl);
  const resp = await fetch(url, {
    ...init,
    headers: {
      ...authHeader,
      'User-Agent': `previewship-mcp/${MCP_VERSION}`,
      ...(init.headers || {}),
    },
  });

  if (resp.ok) {
    if (resp.status === 204) {
      return undefined as T;
    }
    const text = await resp.text();
    return (text ? JSON.parse(text) : undefined) as T;
  }

  const text = await resp.text();
  try {
    const body = JSON.parse(text);
    if (body?.error && typeof body.error === 'object' && body.error.code) {
      throw new ApiError(resp.status, body.error.code, body.error.message, body.error.details);
    }
    throw new ApiError(resp.status, 'UNKNOWN', body.message || body.error || `Request failed: HTTP ${resp.status}`);
  } catch (e) {
    if (e instanceof ApiError) throw e;
    throw new ApiError(resp.status, 'UNKNOWN', `Request failed: HTTP ${resp.status} - ${text.substring(0, 200)}`);
  }
}

function withQuery(path: string, params: Record<string, string | number | undefined>): string {
  const url = new URL(path, DEFAULT_SERVER_URL);
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && value !== '') {
      url.searchParams.set(key, String(value));
    }
  }
  return `${url.pathname}${url.search}`;
}

function ensureConfirmed(project: ProjectSummary, confirmProjectName: string, action: string): void {
  if (confirmProjectName !== project.name) {
    throw new Error(`Confirmation mismatch. Refusing to ${action} project #${project.id}. Expected confirmProjectName: "${project.name}".`);
  }
}

function formatProjects(projects: ProjectSummary[]): string {
  if (projects.length === 0) {
    return 'No projects found.';
  }
  return projects.map(formatProject).join('\n\n');
}

function formatProject(project: ProjectSummary): string {
  const domainLine = project.effectivePreviewDomain || project.previewDomain
    ? project.previewDomain && project.effectivePreviewDomain && project.previewDomain !== project.effectivePreviewDomain
      ? `Domain: ${project.effectivePreviewDomain} (configured: ${project.previewDomain}, Pro required)`
      : `Domain: ${project.effectivePreviewDomain || project.previewDomain}`
    : null;
  return [
    `Project #${project.id} — ${project.name}`,
    `Status: ${project.urlStatus} / ${project.projectStatus}`,
    `Access: ${project.passwordProtected ? 'PASSWORD' : project.projectVisibility}`,
    `Preview URL: ${project.previewUrl || '-'}`,
    domainLine,
    typeof project.shortDomainUnlocked === 'boolean'
      ? `Short domain (pvsh.net): ${project.shortDomainUnlocked ? 'unlocked' : 'Pro required'}`
      : null,
    `Latest deployment: ${project.latestDeploymentId ? `#${project.latestDeploymentId}` : '-'}`,
    `Deployments: ${project.deploymentCount}`,
    `Can redeploy expired link: ${project.canRedeploy ? 'yes' : 'no'}`,
    `Updated: ${project.updatedAt}`,
  ].filter(Boolean).join('\n');
}

function formatAccess(access: ProjectAccess): string {
  return [
    `Project #${access.projectId}`,
    `Access: ${access.visibility}`,
    `Password protected: ${access.passwordProtected ? 'yes' : 'no'}`,
    access.visibility === 'PUBLIC' ? 'Existing project password is cleared when access is PUBLIC.' : null,
    access.proOnly ? 'Password access is a Pro feature.' : null,
  ].filter(Boolean).join('\n');
}

function formatVersions(result: {
  versions: ProjectVersion[];
  page: number;
  totalElements: number;
  totalPages: number;
}): string {
  if (result.versions.length === 0) {
    return `No versions found on page ${result.page + 1}. Total versions: ${result.totalElements}`;
  }
  return [
    `Page ${result.page + 1}/${Math.max(1, result.totalPages)} · total versions: ${result.totalElements}`,
    ...result.versions.map(version => [
      `#${version.deploymentId} ${version.status}`,
      `  ${[
        version.current ? 'current' : null,
        version.canRollback ? 'rollbackable' : null,
        version.retained ? 'retained' : 'artifact removed',
      ].filter(Boolean).join(', ')}`,
      `  URL: ${version.previewUrl || '-'}`,
      `  Created: ${version.createdAt}`,
    ].join('\n')),
  ].join('\n');
}

function formatDeployments(deployments: DeploymentListItem[], total: number): string {
  if (deployments.length === 0) {
    return 'No deployments found.';
  }
  return [
    `Deployments: ${deployments.length}/${total}`,
    ...deployments.map(deployment => [
      `#${deployment.deploymentId} ${deployment.projectName} — ${deployment.status}`,
      `  ${[
        deployment.current ? 'current' : null,
        deployment.canRollback ? 'rollbackable' : null,
      ].filter(Boolean).join(', ') || 'history'}`,
      `  URL: ${deployment.previewUrl || '-'}`,
      `  Source: ${deployment.deploymentSource}`,
      `  Created: ${deployment.createdAt}`,
    ].join('\n')),
  ].join('\n');
}

/** 格式化通用错误 */
function formatError(err: unknown): string {
  if (err instanceof ApiError) {
    const msg = formatApiError(err);
    if (err.code === 'NO_API_KEY' || err.code === 'INVALID_API_KEY') {
      return msg + '\n\nSet the PREVIEWSHIP_API_KEY environment variable in your MCP server configuration.\nGet an API Key at: https://previewship.com';
    }
    return msg;
  }
  return err instanceof Error ? err.message : 'An unknown error occurred.';
}
