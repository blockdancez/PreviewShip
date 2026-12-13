import { bundleArtifact } from './node.mjs';

// stdin 每进程只收一个 JSON 请求，stdout 不输出源码诊断文本、路径或栈。
async function convert() {
  const chunks = [];
  let bytes = 0;
  for await (const chunk of process.stdin) {
    bytes += chunk.length;
    if (bytes > 2 * 1024 * 1024) return { code: 'INPUT_TOO_LARGE' };
    chunks.push(chunk);
  }
  let input;
  try { input = JSON.parse(new TextDecoder('utf-8', {fatal:true}).decode(Buffer.concat(chunks))); }
  catch { return { code: 'TSX_SYNTAX' }; }
  return bundleArtifact(input);
}

process.stdout.write(JSON.stringify(await convert().catch(() => ({ code: 'COMPILER_UNAVAILABLE' }))) + '\n');
