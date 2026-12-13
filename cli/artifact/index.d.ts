export interface ArtifactInput {
  source: string;
  format: 'tsx' | 'jsx';
  locale?: string;
}
export interface ArtifactBundle {
  files: Record<string, string>;
  entry: 'index.html';
  bundleVersion: string;
  bytes: number;
}
export interface ArtifactDiagnostic {
  code: 'UNSUPPORTED_IMPORT' | 'TSX_SYNTAX' | 'MISSING_DEFAULT_EXPORT' | 'INPUT_TOO_LARGE' | 'COMPILER_UNAVAILABLE';
  package?: string;
  line?: number;
  column?: number;
}
export function bundleArtifact(input: ArtifactInput, options?: { signal?: AbortSignal }): Promise<ArtifactBundle | ArtifactDiagnostic>;
