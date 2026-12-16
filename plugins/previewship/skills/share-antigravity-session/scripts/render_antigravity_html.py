#!/usr/bin/env python3
"""将 Google Antigravity 会话（Markdown Artifacts + transcript.jsonl）脱敏渲染为自包含零外链 HTML。"""

from __future__ import annotations

import argparse
import hashlib
import html
import json
import os
import re
import subprocess
import sys
import unicodedata
from pathlib import Path
from typing import Any

MD_SCRIPT = str(Path(__file__).resolve().parent / "md.mjs")

# 需要整条丢弃的隐藏记录角色或事件类型（包含系统提示词、内部思考链与工具原始输出）
HIDDEN_ROLES = {
    "system",
    "developer",
    "thought",
    "thinking",
    "reasoning",
    "tool",
    "tool_call",
    "tool_use",
    "tool_result",
    "function",
    "function_call",
    "function_response",
    "metadata",
    "permission-mode",
    "file-history-snapshot",
    "system_message",
}

# 需要整段剥离的隐藏标签块（多行非贪婪匹配，避免泄露系统指令、规则与思考链）
HIDDEN_TAG_BLOCKS = [
    re.compile(r"<system\b[^>]*>[\s\S]*?</system>", re.IGNORECASE),
    re.compile(r"<system-reminder\b[^>]*>[\s\S]*?</system-reminder>", re.IGNORECASE),
    re.compile(r"<SYSTEM_MESSAGE\b[^>]*>[\s\S]*?</SYSTEM_MESSAGE>", re.IGNORECASE),
    re.compile(r"<thought\b[^>]*>[\s\S]*?</thought>", re.IGNORECASE),
    re.compile(r"<thinking\b[^>]*>[\s\S]*?</thinking>", re.IGNORECASE),
    re.compile(r"<reasoning\b[^>]*>[\s\S]*?</reasoning>", re.IGNORECASE),
    re.compile(r"<user_rules\b[^>]*>[\s\S]*?</user_rules>", re.IGNORECASE),
    re.compile(r"<RULE\[[^\]]*\]>[\s\S]*?</RULE\[[^\]]*\]>", re.IGNORECASE),
    re.compile(r"<identity\b[^>]*>[\s\S]*?</identity>", re.IGNORECASE),
    re.compile(r"<guidelines\b[^>]*>[\s\S]*?</guidelines>", re.IGNORECASE),
    re.compile(r"<skills\b[^>]*>[\s\S]*?</skills>", re.IGNORECASE),
    re.compile(r"<skill\b[^>]*>[\s\S]*?</skill>", re.IGNORECASE),
    re.compile(r"<mcp_servers\b[^>]*>[\s\S]*?</mcp_servers>", re.IGNORECASE),
    re.compile(r"<environment_context\b[^>]*>[\s\S]*?</environment_context>", re.IGNORECASE),
    re.compile(r"<ADDITIONAL_METADATA\b[^>]*>[\s\S]*?</ADDITIONAL_METADATA>", re.IGNORECASE),
]

# 仅剥离外层标签保留可见用户正文
UNWRAP_USER_REQUEST_RE = re.compile(r"</?USER_REQUEST\b[^>]*>", re.IGNORECASE)

# 命中系统提示词/规则注入特征的整条消息判定
HIDDEN_MESSAGE_PREFIXES = (
    "# agents.md",
    "agents.md",
    "# soul.md",
    "soul.md",
    "# gemini.md",
    "gemini.md",
    "<system>",
    "<system-reminder>",
    "<user_rules>",
    "<environment_context>",
    "<identity>",
)

# 含隐藏系统文件指令的整行过滤（避免 AGENTS.md / SOUL.md / <system> 残留到输出 HTML）
HIDDEN_LINE_PATTERNS = [
    re.compile(r"^\s*(?:#+\s*)?(?:AGENTS|SOUL|GEMINI)\.md\b.*$", re.IGNORECASE),
    re.compile(r"^\s*</?(?:system|thought|thinking|reasoning|user_rules|environment_context)\b[^>]*>\s*$", re.IGNORECASE),
    re.compile(r"^\s*(?:export\s+)?[A-Z][A-Z0-9_]{2,}_(?:API_KEY|KEY|SECRET|PASSWORD|TOKEN|CREDENTIAL)\s*=\s*\S.*$"),
]

# 密钥与凭据格式脱敏规则（整段替换为 [REDACTED]，不保留敏感环境变量名或明文密钥）
SECRET_PATTERNS = [
    re.compile(r"\b[A-Z0-9_]*(?:API_KEY|SECRET|PASSWORD|TOKEN|ACCESSKEY|CREDENTIAL)[A-Z0-9_]*\s*[:=]\s*['\"]?[^\s'\"`,;]+['\"]?", re.IGNORECASE),
    re.compile(r"\bBearer\s+[A-Za-z0-9._~+/=-]{8,}", re.IGNORECASE),
    re.compile(r"\bps_live_[A-Za-z0-9_.-]+"),
    re.compile(r"\bps_test_[A-Za-z0-9_.-]+"),
    re.compile(r"\bsk-[A-Za-z0-9_.-]{3,}"),
    re.compile(r"\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9_]{12,}"),
    re.compile(r"\bxox[baprs]-[A-Za-z0-9-]{12,}"),
    re.compile(r"\bAIza[0-9A-Za-z_-]{20,}"),
    re.compile(r"\bAKIA[0-9A-Z]{16}\b"),
    re.compile(r"\b(?:api[_-]?key|access[_-]?token|refresh[_-]?token|password|secret)\s*[:=]\s*['\"]?[^\s'\"`,;]+['\"]?", re.IGNORECASE),
]

# 清理内联残余的隐藏指令词（防止未闭合标签或注入行漏出）
RESIDUAL_TAG_RE = re.compile(r"</?(?:system|thought|thinking|reasoning|user_rules)\b[^>]*>", re.IGNORECASE)
RESIDUAL_AGENTS_RE = re.compile(r"\b(?:AGENTS\.md|SOUL\.md)\b", re.IGNORECASE)

# 剥离绝对本机用户路径（避免泄露用户名与目录结构）
LOCAL_HOME_PATH_RE = re.compile(r"(?:/Users/[^/\s\"')>]+|/home/[^/\s\"')>]+|[A-Za-z]:\\Users\\[^\\\s\"')>]+)")


def sanitize_text(value: str) -> str:
    """对可见文本执行全量脱敏：剥离系统标签、隐藏思考链、规则注入、原始环境变量和密钥串。"""
    text = str(value or "")
    for pattern in HIDDEN_TAG_BLOCKS:
        text = pattern.sub("", text)
    text = UNWRAP_USER_REQUEST_RE.sub("", text)

    # 逐行剔除系统指令注入行与原始环境变量导出行
    kept_lines: list[str] = []
    for line in text.splitlines():
        if any(pat.match(line) for pat in HIDDEN_LINE_PATTERNS):
            continue
        cleaned = line
        for secret_re in SECRET_PATTERNS:
            cleaned = secret_re.sub("[REDACTED]", cleaned)
        cleaned = RESIDUAL_TAG_RE.sub("", cleaned)
        cleaned = RESIDUAL_AGENTS_RE.sub("[workspace-rules]", cleaned)
        cleaned = LOCAL_HOME_PATH_RE.sub("~", cleaned)
        kept_lines.append(cleaned)

    result = "\n".join(kept_lines).strip()
    result = re.sub(r"\n{3,}", "\n\n", result)
    return result


def is_hidden_message(raw_text: str) -> bool:
    """判断整条消息是否属于系统上下文注入，命中则整条丢弃。"""
    stripped = raw_text.strip().lower()
    if not stripped:
        return True
    if any(stripped.startswith(prefix) for prefix in HIDDEN_MESSAGE_PREFIXES):
        return True
    if "agents.md" in stripped and ("instructions" in stripped or "rules" in stripped or stripped.startswith("#")):
        return True
    if "soul.md" in stripped and ("instructions" in stripped or "persona" in stripped or stripped.startswith("#")):
        return True
    return False


def slugify(value: str, fallback: str = "antigravity-session", max_length: int = 52) -> str:
    """生成 URL 安全的短横线项目名片段。"""
    normalized = unicodedata.normalize("NFKD", value).encode("ascii", "ignore").decode("ascii")
    slug = re.sub(r"[^a-zA-Z0-9]+", "-", normalized).strip("-").lower()
    slug = re.sub(r"-{2,}", "-", slug)
    return slug[:max_length].strip("-") or fallback


def stable_project_name(title: str, identity: str = "") -> str:
    """生成带会话稳定哈希后缀的项目名，避免不同会话互相覆盖。"""
    base = slugify(title or "antigravity-session", fallback="antigravity-session", max_length=52)
    if not identity:
        return base
    suffix = hashlib.sha1(identity.encode("utf-8")).hexdigest()[:8]
    max_base = 63 - len(suffix) - 1
    return f"{slugify(base, max_length=max_base)}-{suffix}"


def _is_hidden_type(raw_type: Any) -> bool:
    """判断事件/分块类型是否属于隐藏的思考链、工具调用或系统记录。"""
    t = str(raw_type or "").strip().lower()
    if not t:
        return False
    return (
        t in HIDDEN_ROLES
        or "thought" in t
        or "thinking" in t
        or "reasoning" in t
        or "tool" in t
    )


def is_message_record_visible(rec: dict[str, Any], msg_obj: dict[str, Any] | None = None) -> bool:
    """统一的消息记录可见性判定：JSONL 与 JSON 回退路径共用，同时拦截 hidden/visible/thought 与隐藏类型。"""
    targets = [rec]
    if isinstance(msg_obj, dict) and msg_obj is not rec:
        targets.append(msg_obj)

    for obj in targets:
        if obj.get("visible") is False or obj.get("hidden") is True or obj.get("thought") is True:
            return False
        if _is_hidden_type(obj.get("type") or obj.get("event")):
            return False
        raw_role = str(obj.get("role") or obj.get("sender") or "").strip().lower()
        if raw_role in HIDDEN_ROLES:
            return False
    return True


def extract_visible_content(content: Any) -> str:
    """从字符串或分块数组中提取可见正文，严格过滤思考块、工具调用与工具原始输出。"""
    if isinstance(content, str):
        return content
    if isinstance(content, list):
        parts: list[str] = []
        for block in content:
            if isinstance(block, str):
                parts.append(block)
                continue
            if not isinstance(block, dict):
                continue
            # 跳过显式隐藏、思考块、工具调用块与工具输出块
            if block.get("visible") is False or block.get("hidden") is True or block.get("thought") is True:
                continue
            if _is_hidden_type(block.get("type")):
                continue
            text = block.get("text")
            if isinstance(text, str) and text.strip():
                parts.append(text)
            elif isinstance(block.get("content"), str) and block["content"].strip():
                parts.append(block["content"])
        return "\n\n".join(parts)
    if isinstance(content, dict):
        if content.get("visible") is False or content.get("hidden") is True or content.get("thought") is True:
            return ""
        if _is_hidden_type(content.get("type")):
            return ""
        text = content.get("text") or content.get("content")
        if isinstance(text, str):
            return text
    return ""


def normalize_role(raw_role: Any) -> str | None:
    """将不同格式的角色名归一化为 user / assistant，非可见角色返回 None。"""
    role = str(raw_role or "").strip().lower()
    if role in ("user", "human"):
        return "user"
    if role in ("assistant", "model", "ai", "agent"):
        return "assistant"
    return None


def extract_visible_message(rec: Any) -> dict[str, str] | None:
    """统一解析单条会话记录（供 JSONL 与 JSON 回退共享），不可见或隐藏消息返回 None。"""
    if not isinstance(rec, dict):
        return None

    msg_obj = rec.get("message") if isinstance(rec.get("message"), dict) else rec
    if not is_message_record_visible(rec, msg_obj):
        return None

    rec_type = str(rec.get("type") or rec.get("event") or "").strip().lower()
    role = normalize_role(msg_obj.get("role") or rec.get("role") or rec.get("sender") or rec_type)
    if not role:
        return None

    # 绝不读取 rec.get("thought") / rec.get("thinking") / rec.get("reasoning") / tool stdout
    raw_content = msg_obj.get("content")
    if raw_content is None:
        raw_content = msg_obj.get("parts") if msg_obj.get("parts") is not None else msg_obj.get("text")
    if raw_content is None:
        raw_content = rec.get("text")

    visible_raw = extract_visible_content(raw_content)
    if not visible_raw or is_hidden_message(visible_raw):
        return None

    cleaned = sanitize_text(visible_raw)
    if not cleaned:
        return None

    timestamp = str(rec.get("timestamp") or msg_obj.get("timestamp") or "").strip()
    return {
        "role": role,
        "content": cleaned,
        "timestamp": timestamp,
    }


def parse_transcript_jsonl(path: Path) -> list[dict[str, str]]:
    """解析 Antigravity transcript.jsonl，仅保留脱敏后的可见用户与助手消息。"""
    messages: list[dict[str, str]] = []
    if not path.is_file():
        return messages

    for raw_line in path.read_text(encoding="utf-8", errors="replace").splitlines():
        line = raw_line.strip()
        if not line:
            continue
        try:
            rec = json.loads(line)
        except json.JSONDecodeError:
            continue
        parsed_msg = extract_visible_message(rec)
        if parsed_msg is not None:
            messages.append(parsed_msg)

    return messages


def load_artifacts_from_dir(session_dir: Path) -> list[dict[str, str]]:
    """读取会话目录下的顶层可视 Markdown Artifacts（忽略 .system_generated 与 scratch）。"""
    artifacts: list[dict[str, str]] = []
    if not session_dir.is_dir():
        return artifacts

    # 常见关键文档优先排前
    priority = {"plan.md": 0, "implementation_plan.md": 1, "walkthrough.md": 2, "task.md": 3}
    md_files = sorted(
        [p for p in session_dir.iterdir() if p.is_file() and p.suffix.lower() == ".md" and not p.name.startswith(".")],
        key=lambda p: (priority.get(p.name.lower(), 50), p.name.lower()),
    )
    for md_path in md_files:
        raw = md_path.read_text(encoding="utf-8", errors="replace")
        cleaned = sanitize_text(raw)
        if not cleaned:
            continue
        artifacts.append({
            "name": md_path.name,
            "content": cleaned,
        })
    return artifacts


def discover_current_session_dir() -> Path | None:
    """自动定位最新修改的 Antigravity brain/<conversation-id> 会话目录。"""
    home = Path.home()
    candidates: list[Path] = []
    search_roots = [
        home / "Library" / "Application Support" / "orca" / "agy-sessions",
        home / ".gemini" / "antigravity" / "brain",
        home / ".antigravity" / "brain",
    ]
    for root in search_roots:
        if not root.exists():
            continue
        if root.name == "brain":
            for child in root.iterdir():
                if child.is_dir() and not child.name.startswith("."):
                    candidates.append(child)
        else:
            for brain_dir in root.glob("*/brain/*"):
                if brain_dir.is_dir() and not brain_dir.name.startswith("."):
                    candidates.append(brain_dir)

    if not candidates:
        return None
    candidates.sort(key=lambda p: p.stat().st_mtime, reverse=True)
    return candidates[0]


def load_session_data(
    session_dir: Path | None,
    input_path: Path | None,
    title_override: str | None,
) -> dict[str, Any]:
    """统一加载会话目录、JSONL 逐行日志或手写回退 JSON，并全部执行脱敏。"""
    artifacts: list[dict[str, str]] = []
    messages: list[dict[str, str]] = []
    title = title_override or ""
    identity = ""

    if session_dir is not None:
        identity = session_dir.name
        artifacts.extend(load_artifacts_from_dir(session_dir))
        transcript = session_dir / ".system_generated" / "logs" / "transcript.jsonl"
        if not transcript.is_file():
            transcript = session_dir / "transcript.jsonl"
        if transcript.is_file():
            messages.extend(parse_transcript_jsonl(transcript))

    if input_path is not None:
        identity = identity or input_path.stem
        raw = input_path.read_text(encoding="utf-8", errors="replace")
        stripped = raw.lstrip()
        if input_path.suffix.lower() == ".json" and stripped.startswith("{"):
            parsed = json.loads(raw)
            if not isinstance(parsed, dict):
                raise ValueError("Transcript JSON root must be an object.")
            title = title or sanitize_text(str(parsed.get("title") or ""))
            for item in parsed.get("artifacts", []) or []:
                if isinstance(item, dict):
                    name = sanitize_text(str(item.get("name") or item.get("title") or "artifact.md"))
                    body = sanitize_text(str(item.get("content") or ""))
                    if body:
                        artifacts.append({"name": name, "content": body})
            for msg in parsed.get("messages", []) or []:
                parsed_msg = extract_visible_message(msg)
                if parsed_msg is not None:
                    messages.append(parsed_msg)
        else:
            messages.extend(parse_transcript_jsonl(input_path))

    if not title:
        if artifacts:
            first_heading = re.search(r"^#\s+(.+)$", artifacts[0]["content"], re.MULTILINE)
            if first_heading:
                title = first_heading.group(1).strip()[:80]
        if not title and messages:
            first_user = next((m["content"] for m in messages if m["role"] == "user"), messages[0]["content"])
            title = first_user.splitlines()[0].strip()[:80]
        if not title:
            title = "Antigravity Session"

    title = sanitize_text(title) or "Antigravity Session"
    return {
        "title": title,
        "projectName": stable_project_name(title, identity),
        "artifacts": artifacts,
        "messages": messages,
    }


def render_markdown_batch(items: list[str]) -> list[str]:
    """优先调用随包分发的离线 marked (md.mjs) 渲染 Markdown，Node 不可用时安全回退为纯文本段落。"""
    if not items:
        return []
    try:
        proc = subprocess.run(
            ["node", MD_SCRIPT],
            input=json.dumps({"items": items}),
            text=True,
            capture_output=True,
            timeout=15,
            check=False,
        )
        if proc.returncode == 0 and proc.stdout.strip():
            parsed = json.loads(proc.stdout)
            rendered = parsed.get("html")
            if isinstance(rendered, list) and len(rendered) == len(items):
                return [str(x) for x in rendered]
    except Exception:
        pass
    # 离线降级：纯 HTML 转义保留换行
    return [f"<p>{html.escape(item).replace(chr(10), '<br/>')}</p>" for item in items]


def render_html(data: dict[str, Any]) -> str:
    """输出 100% 自包含、零外链 CDN、深浅色自适应的 Antigravity 会话与 Artifact 分享页。"""
    title = html.escape(data["title"])
    artifacts: list[dict[str, str]] = data["artifacts"]
    messages: list[dict[str, str]] = data["messages"]

    md_inputs = [a["content"] for a in artifacts] + [m["content"] for m in messages]
    md_outputs = render_markdown_batch(md_inputs)
    artifact_htmls = md_outputs[: len(artifacts)]
    message_htmls = md_outputs[len(artifacts) :]

    artifact_sections: list[str] = []
    for art, body_html in zip(artifacts, artifact_htmls):
        artifact_sections.append(
            f"""
            <article class="artifact-card">
              <header class="artifact-head">
                <span class="artifact-pill">ARTIFACT</span>
                <h2>{html.escape(art['name'])}</h2>
              </header>
              <div class="prose">{body_html}</div>
            </article>
            """
        )

    message_sections: list[str] = []
    for msg, body_html in zip(messages, message_htmls):
        is_user = msg["role"] == "user"
        role_label = "User" if is_user else "Antigravity"
        role_cls = "turn-user" if is_user else "turn-assistant"
        ts_html = f'<span class="turn-ts">{html.escape(msg["timestamp"])}</span>' if msg.get("timestamp") else ""
        message_sections.append(
            f"""
            <div class="turn {role_cls}">
              <div class="turn-meta">
                <span class="turn-role">{role_label}</span>
                {ts_html}
              </div>
              <div class="turn-body prose">{body_html}</div>
            </div>
            """
        )

    has_artifacts = len(artifact_sections) > 0
    has_messages = len(message_sections) > 0
    nav_html = ""
    if has_artifacts and has_messages:
        nav_html = """
        <div class="view-tabs" role="tablist">
          <button type="button" class="tab active" data-view="all">All</button>
          <button type="button" class="tab" data-view="artifacts">Artifacts</button>
          <button type="button" class="tab" data-view="conversation">Conversation</button>
        </div>
        """

    artifacts_block = (
        f'<section id="sec-artifacts" class="section-block"><h2 class="section-label">Artifacts ({len(artifacts)})</h2>{"".join(artifact_sections)}</section>'
        if has_artifacts
        else ""
    )
    messages_block = (
        f'<section id="sec-conversation" class="section-block"><h2 class="section-label">Conversation ({len(messages)})</h2>{"".join(message_sections)}</section>'
        if has_messages
        else '<section id="sec-conversation" class="section-block"><p class="empty">No visible conversation messages were found in this export.</p></section>'
    )

    return f"""<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>{title} — Antigravity Session · PreviewShip</title>
  <style>
    :root {{
      --bg: #fbfbfa;
      --surface: #ffffff;
      --muted: #f4f4f5;
      --border: rgba(15, 23, 42, 0.12);
      --text: #09090b;
      --text-2: #52525b;
      --user-bg: #eef2ff;
      --user-border: #c7d2fe;
      --code-bg: #0f172a;
      --code-fg: #e2e8f0;
      --accent: #0f172a;
      --sans: -apple-system, BlinkMacSystemFont, "Segoe UI", "Inter", "PingFang SC", sans-serif;
      --mono: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
    }}
    @media (prefers-color-scheme: dark) {{
      :root {{
        --bg: #0b0d12;
        --surface: #14171f;
        --muted: #1e222d;
        --border: rgba(255, 255, 255, 0.12);
        --text: #f4f4f5;
        --text-2: #a1a1aa;
        --user-bg: #1e2438;
        --user-border: rgba(129, 140, 248, 0.35);
        --accent: #f4f4f5;
      }}
    }}
    * {{ box-sizing: border-box; }}
    body {{
      margin: 0;
      font-family: var(--sans);
      background: var(--bg);
      color: var(--text);
      line-height: 1.6;
      -webkit-font-smoothing: antialiased;
    }}
    .page-header {{
      position: sticky;
      top: 0;
      z-index: 20;
      background: var(--surface);
      border-bottom: 1px solid var(--border);
      padding: 14px 20px;
    }}
    .header-inner {{
      max-width: 880px;
      margin: 0 auto;
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
    }}
    .title-wrap h1 {{ margin: 0; font-size: 17px; font-weight: 600; }}
    .title-sub {{ font-family: var(--mono); font-size: 11px; color: var(--text-2); margin-top: 2px; }}
    .view-tabs {{ display: flex; gap: 6px; }}
    .tab {{
      border: 1px solid var(--border);
      background: var(--muted);
      color: var(--text-2);
      font-size: 12px;
      padding: 5px 11px;
      border-radius: 999px;
      cursor: pointer;
    }}
    .tab.active {{ background: var(--accent); color: var(--bg); border-color: var(--accent); }}
    .container {{ max-width: 880px; margin: 24px auto 64px; padding: 0 20px; }}
    .section-block {{ margin-bottom: 32px; }}
    .section-block.hidden {{ display: none; }}
    .section-label {{
      font-family: var(--mono);
      font-size: 11.5px;
      text-transform: uppercase;
      letter-spacing: 0.08em;
      color: var(--text-2);
      margin: 0 0 12px;
    }}
    .artifact-card {{
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: 10px;
      padding: 18px 20px;
      margin-bottom: 16px;
    }}
    .artifact-head {{
      display: flex;
      align-items: center;
      gap: 8px;
      padding-bottom: 10px;
      margin-bottom: 12px;
      border-bottom: 1px solid var(--border);
    }}
    .artifact-head h2 {{ margin: 0; font-size: 15px; font-family: var(--mono); }}
    .artifact-pill {{
      font-family: var(--mono);
      font-size: 10px;
      font-weight: 600;
      padding: 2px 7px;
      border-radius: 999px;
      background: var(--muted);
      color: var(--text-2);
      border: 1px solid var(--border);
    }}
    .turn {{
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: 10px;
      padding: 14px 18px;
      margin-bottom: 14px;
    }}
    .turn-user {{
      background: var(--user-bg);
      border-color: var(--user-border);
    }}
    .turn-meta {{
      display: flex;
      align-items: center;
      justify-content: space-between;
      font-family: var(--mono);
      font-size: 11px;
      color: var(--text-2);
      margin-bottom: 6px;
    }}
    .turn-role {{ font-weight: 600; text-transform: uppercase; letter-spacing: 0.05em; }}
    .prose p:first-child {{ margin-top: 0; }}
    .prose p:last-child {{ margin-bottom: 0; }}
    .prose pre {{
      background: var(--code-bg);
      color: var(--code-fg);
      padding: 12px 14px;
      border-radius: 8px;
      overflow-x: auto;
      font-family: var(--mono);
      font-size: 12.5px;
    }}
    .prose code {{
      font-family: var(--mono);
      font-size: 0.9em;
      background: var(--muted);
      padding: 1px 5px;
      border-radius: 4px;
    }}
    .prose pre code {{ background: transparent; padding: 0; }}
    .table-wrap {{ overflow-x: auto; }}
    .prose table {{ border-collapse: collapse; width: 100%; font-size: 13px; }}
    .prose th, .prose td {{ border: 1px solid var(--border); padding: 6px 10px; text-align: left; }}
    .page-footer {{
      max-width: 880px;
      margin: 0 auto 36px;
      padding: 14px 20px 0;
      border-top: 1px solid var(--border);
      display: flex;
      justify-content: space-between;
      flex-wrap: wrap;
      gap: 8px;
      font-size: 12px;
      color: var(--text-2);
    }}
    .page-footer a {{ color: var(--text); text-decoration: none; font-weight: 500; }}
    .page-footer a:hover {{ text-decoration: underline; }}
    .empty {{ color: var(--text-2); font-size: 13.5px; }}
  </style>
</head>
<body>
  <header class="page-header">
    <div class="header-inner">
      <div class="title-wrap">
        <h1>{title}</h1>
        <div class="title-sub">Sanitized Antigravity Session Export · {len(artifacts)} artifact(s) · {len(messages)} visible message(s)</div>
      </div>
      {nav_html}
    </div>
  </header>

  <main class="container">
    {artifacts_block}
    {messages_block}
  </main>

  <footer class="page-footer">
    <span>System prompts, internal reasoning, raw tool environment output, and secret patterns were stripped before export.</span>
    <a href="https://previewship.com?ref=badge_agent" target="_blank" rel="noopener noreferrer">Published with PreviewShip ↗</a>
  </footer>

  <script>
    (function () {{
      var tabs = Array.prototype.slice.call(document.querySelectorAll('.tab[data-view]'));
      var artSec = document.getElementById('sec-artifacts');
      var convSec = document.getElementById('sec-conversation');
      tabs.forEach(function (tab) {{
        tab.addEventListener('click', function () {{
          var view = tab.getAttribute('data-view');
          tabs.forEach(function (t) {{ t.classList.toggle('active', t === tab); }});
          if (artSec) artSec.classList.toggle('hidden', view === 'conversation');
          if (convSec) convSec.classList.toggle('hidden', view === 'artifacts');
        }});
      }});
    }})();
  </script>
</body>
</html>
"""


def main() -> int:
    parser = argparse.ArgumentParser(
        description="Render a sanitized Google Antigravity session (Artifacts + transcript.jsonl) to self-contained HTML."
    )
    parser.add_argument("--current", action="store_true", help="Auto-detect the newest local Antigravity brain/<id> directory")
    parser.add_argument("--session-dir", type=Path, help="Path to an Antigravity brain/<conversation-id> directory")
    parser.add_argument("--input", type=Path, help="Path to transcript.jsonl or fallback transcript JSON")
    parser.add_argument("--title", type=str, help="Optional custom page title")
    parser.add_argument("--output", type=Path, help="Destination HTML file path")
    parser.add_argument("--print-project-name", action="store_true", help="Print deterministic PreviewShip project name and exit")
    args = parser.parse_args()

    session_dir = args.session_dir
    if args.current and session_dir is None and args.input is None:
        session_dir = discover_current_session_dir()
        if session_dir is None:
            print("No local Antigravity session directory found. Pass --session-dir or --input.", file=sys.stderr)
            return 1
        print(f"Resolved Antigravity session: {session_dir}", file=sys.stderr)

    if session_dir is None and args.input is None:
        print("Pass --current, --session-dir <dir>, or --input <file>.", file=sys.stderr)
        return 1

    data = load_session_data(session_dir, args.input, args.title)

    if args.print_project_name:
        print(data["projectName"])
        return 0

    if not args.output:
        print("Pass --output <index.html> or --print-project-name.", file=sys.stderr)
        return 1

    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(render_html(data), encoding="utf-8")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
