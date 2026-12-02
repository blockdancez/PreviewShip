#!/usr/bin/env python3
"""只在新建、仅 Unix socket 的本机临时 PostgreSQL 验证迁移；不读取共享库凭据。"""
import argparse
import json
import os
from pathlib import Path
import re
import subprocess
import tempfile


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--pg-bin", default="/opt/homebrew/opt/postgresql@17/bin")
    args = parser.parse_args()
    binaries = Path(args.pg_bin)
    version = Path(__file__).resolve().parent
    migrations = version.parents[2] / "backend/src/main/resources/db/migration"
    ordered = sorted(migrations.glob("V*__*.sql"), key=lambda p: int(re.match(r"V(\d+)__", p.name)[1]))
    actual_versions = [int(re.match(r"V(\d+)__", migration.name)[1]) for migration in ordered]
    if actual_versions != list(range(2, 43)) + [44, 45, 46] or ordered[-1].name != "V46__claim_notice_dispatch_phase.sql":
        raise RuntimeError("迁移列表与 2.0.1 验收目标不一致")
    # 子进程只接收工具运行所需环境，避免继承任何共享数据库连接配置或密钥。
    environment = {"PATH": str(binaries) + os.pathsep + os.defpath, "LANG": "C", "LC_ALL": "C"}
    with tempfile.TemporaryDirectory(prefix="previewship-2.0.1-pg-") as temporary:
        root = Path(temporary)
        data, socket = root / "data", root / "socket"
        socket.mkdir(mode=0o700)

        def run(name, *arguments):
            return subprocess.run([str(binaries / name), *map(str, arguments)], env=environment,
                                  check=True, capture_output=True, text=True)

        def sql(path):
            return run("psql", "-X", "-v", "ON_ERROR_STOP=1", "-h", socket,
                       "-p", "55439", "-U", "version_test", "-d", "postgres", "-f", path)

        run("initdb", "-D", data, "-A", "trust", "-U", "version_test", "--no-locale")
        started = False
        try:
            # 空 listen_addresses 禁止 TCP；唯一临时 socket 目录不与本机其它实例混用。
            run("pg_ctl", "-D", data, "-l", root / "postgres.log", "-o",
                f"-h '' -k {socket} -p 55439", "-w", "start")
            started = True
            for migration in ordered:
                sql(migration)
                if migration.name.startswith("V39__"):
                    sql(version / "sql/test-local-legacy-seed.sql")
                if migration.name.startswith("V45__"):
                    # 模拟 C4 之前同一项目的未领取与回执未知两类旧账本状态。
                    legacy = root / "claim-notice-v45.sql"
                    legacy.write_text("""
                        INSERT INTO projects(id,user_id,name,vercel_project_name)
                        VALUES (9000002,9000001,'notice-fixture','notice-fixture');
                        INSERT INTO project_claim_notices(project_id,deployment_id,kind,state,attempt,first_attempt_at)
                        VALUES (9000002,9000002,'REMINDER','PENDING',0,NULL),
                               (9000002,9000002,'EXPIRED','SENDING',1,now());
                    """)
                    sql(legacy)
            sql(version / "sql/test-local-migrations.sql")
            sql(version / "sql/verify-background-review.sql")
            sql(version / "sql/verify-content-isolation.sql")
            sql(version / "sql/verify-content-abuse-history.sql")
            sql(version / "sql/verify-admin-abuse-notifications.sql")
            print(json.dumps({"result": "PASS", "postgres": run("postgres", "--version").stdout.strip(),
                              "migration_count": len(ordered), "versions": "V2-V42,V44-V46",
                              "checks": ["historical_input_not_backfilled", "PENDING_constraint",
                                         "quarantine_pair", "revocation_unique", "revocation_survives_deletion",
                                         "abuse_history_survives_deletion", "abuse_report_deduplication",
                                         "legacy_notification_default",
                                         "admin_notice_source_constraint", "admin_notice_deduplication",
                                         "legacy_claim_not_enrolled", "badge_constraint", "legacy_dispatch_unknown", "dispatch_phase_constraint"],
                              "shared_database_access": False}, ensure_ascii=False))
        except subprocess.CalledProcessError as failure:
            # 本脚本只含合成数据，但仍限制日志长度；不读取或输出用户环境。
            raise RuntimeError((failure.stderr or failure.stdout)[-2000:]) from None
        finally:
            if started:
                run("pg_ctl", "-D", data, "-m", "immediate", "-w", "stop")


if __name__ == "__main__":
    main()
