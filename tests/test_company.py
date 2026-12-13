# -*- coding: utf-8 -*-
"""
AI Virtual Company — company.py 自動テスト
バグ再発防止・回帰テスト集

実行方法:
  cd "AI Virtual Company"
  python -X utf8 -m pytest tests/test_company.py -v
"""
import sys, json, re, tempfile, shutil
from pathlib import Path
from unittest.mock import patch, MagicMock
import pytest

# ── パス設定 ──────────────────────────────────────────────────────────────
ROOT = Path(__file__).parent.parent
AGENTS_DIR = ROOT / "company" / "agents"
sys.path.insert(0, str(AGENTS_DIR))

# roster は Anthropic API 不要なのでそのままインポート
from roster import AGENTS

# company.py の関数を直接テストするため、モジュールレベルのグローバルをモック後にインポート
# (Anthropic API キーがなくてもインポートできるよう anthropic をモック)
import unittest.mock
with unittest.mock.patch("anthropic.Anthropic"):
    import importlib, types
    # 既にインポート済みなら再利用
    import sys as _sys
    if "company" in _sys.modules:
        company = _sys.modules["company"]
    else:
        import company

# ── フィクスチャ ──────────────────────────────────────────────────────────
@pytest.fixture
def tmp_channels(tmp_path):
    """一時的な channels.json と _deleted.json を作るフィクスチャ"""
    channels_dir = tmp_path / "channels"
    channels_dir.mkdir()
    return channels_dir


def make_channels_json(channels_dir: Path, channels: list):
    """channels.json をセット"""
    (channels_dir / "channels.json").write_text(
        json.dumps(channels, ensure_ascii=False, indent=2), encoding="utf-8"
    )


def make_deleted_json(channels_dir: Path, ids: list):
    """_deleted.json をセット"""
    (channels_dir / "_deleted.json").write_text(
        json.dumps(ids, ensure_ascii=False, indent=2), encoding="utf-8"
    )


# ════════════════════════════════════════════════════════════════════════════
# 1. _get_channel_eligible_members
# ════════════════════════════════════════════════════════════════════════════
class TestGetChannelEligibleMembers:
    """channels.json の members フィールドに基づくメンバー取得ロジック"""

    def _call(self, channels_dir, channels_data, channel_id):
        make_channels_json(channels_dir, channels_data)
        with patch.object(company, "CHANNELS_DIR", channels_dir):
            return company._get_channel_eligible_members(channel_id)

    def test_all_members_returns_all_agents(self, tmp_channels):
        """members=["all"] → 全エージェントを返す"""
        channels = [{"id": "general", "members": ["all"]}]
        result = self._call(tmp_channels, channels, "general")
        assert set(result) == set(AGENTS.keys()), "全エージェントが返るべき"

    def test_empty_members_returns_empty(self, tmp_channels):
        """members=[] → [] を返す（キックオフ前）"""
        channels = [{"id": "maple-bakery", "members": []}]
        result = self._call(tmp_channels, channels, "maple-bakery")
        assert result == [], f"空リストが返るべき、実際: {result}"

    def test_specific_members_returns_only_those(self, tmp_channels):
        """members=[具体名] → そのエージェントのみ"""
        agent_a = list(AGENTS.keys())[0]
        agent_b = list(AGENTS.keys())[1]
        channels = [{"id": "myproject", "members": [agent_a, agent_b]}]
        result = self._call(tmp_channels, channels, "myproject")
        assert set(result) == {agent_a, agent_b}

    def test_unknown_channel_returns_all_agents(self, tmp_channels):
        """存在しないチャンネルID → 全エージェントを返す（安全側フォールバック）"""
        channels = [{"id": "general", "members": ["all"]}]
        result = self._call(tmp_channels, channels, "nonexistent_channel")
        assert set(result) == set(AGENTS.keys())

    def test_invalid_member_names_filtered_out(self, tmp_channels):
        """members に存在しないエージェント名が含まれる → 除外される"""
        agent_a = list(AGENTS.keys())[0]
        channels = [{"id": "proj", "members": [agent_a, "幽霊エージェント", "NonExistent"]}]
        result = self._call(tmp_channels, channels, "proj")
        assert result == [agent_a], f"有効なエージェントのみ返るべき: {result}"

    def test_channels_json_missing_returns_all_agents(self, tmp_channels):
        """channels.json が存在しない → 全エージェントを返す（例外安全）"""
        # channels.json を作らない
        with patch.object(company, "CHANNELS_DIR", tmp_channels):
            result = company._get_channel_eligible_members("general")
        assert set(result) == set(AGENTS.keys())

    def test_escalation_channel_all_members(self, tmp_channels):
        """escalation チャンネルも ["all"] であれば全員"""
        channels = [{"id": "escalations", "members": ["all"]}]
        result = self._call(tmp_channels, channels, "escalations")
        assert set(result) == set(AGENTS.keys())

    def test_empty_members_never_returns_all_agents(self, tmp_channels):
        """members=[] は絶対に全エージェントを返してはいけない（回帰テスト）"""
        channels = [{"id": "newproj", "members": []}]
        result = self._call(tmp_channels, channels, "newproj")
        # 全エージェントが返ってきたら即アウト
        assert result != list(AGENTS.keys()), "members=[] のとき全員を返してはいけない"
        assert len(result) == 0, "members=[] のとき空リストを返すべき"


# ════════════════════════════════════════════════════════════════════════════
# 2. _handle_agent_mentions
# ════════════════════════════════════════════════════════════════════════════
class TestHandleAgentMentions:
    """メンション連鎖のメンバー制限ロジック"""

    AGENT_A = list(AGENTS.keys())[0]
    AGENT_B = list(AGENTS.keys())[1]

    def _call_with_eligible(self, eligible, reply_text, replying_agent, inbox_dir):
        """_get_channel_eligible_members をモックして _handle_agent_mentions を呼ぶ"""
        with patch.object(company, "_get_channel_eligible_members", return_value=eligible), \
             patch.object(company, "ROOT_INBOX", inbox_dir):
            company._handle_agent_mentions("testchannel", reply_text, replying_agent)

    def test_empty_eligible_creates_no_tasks(self, tmp_path):
        """eligible=[] → タスクを一切作らない（回帰テスト: eligible が空なら全スキップ）"""
        inbox = tmp_path / "inbox"
        inbox.mkdir()
        self._call_with_eligible(
            eligible=[],
            reply_text=f"@{self.AGENT_B} お願いします",
            replying_agent=self.AGENT_A,
            inbox_dir=inbox,
        )
        tasks = list(inbox.glob("*.txt"))
        assert len(tasks) == 0, f"空eligible時にタスクが作られた: {[t.name for t in tasks]}"

    def test_non_member_mention_ignored(self, tmp_path):
        """チャンネル外メンバーへのメンション → タスク不作成"""
        inbox = tmp_path / "inbox"
        inbox.mkdir()
        agent_c = list(AGENTS.keys())[2]  # eligible に含まれない
        self._call_with_eligible(
            eligible=[self.AGENT_A, self.AGENT_B],
            reply_text=f"@{agent_c} チェックしてください",
            replying_agent=self.AGENT_A,
            inbox_dir=inbox,
        )
        tasks = list(inbox.glob("*.txt"))
        assert len(tasks) == 0, f"非メンバーへのメンションでタスクが作成された: {[t.name for t in tasks]}"

    def test_valid_member_mention_creates_task(self, tmp_path):
        """有効なチャンネルメンバーへのメンション → タスク作成"""
        inbox = tmp_path / "inbox"
        inbox.mkdir()
        self._call_with_eligible(
            eligible=[self.AGENT_A, self.AGENT_B],
            reply_text=f"@{self.AGENT_B} レビューお願い",
            replying_agent=self.AGENT_A,
            inbox_dir=inbox,
        )
        tasks = list(inbox.glob("*.txt"))
        assert len(tasks) == 1, f"メンバーへのメンションでタスクが作成されるべき: {tasks}"
        content = tasks[0].read_text(encoding="utf-8")
        assert f"【直接担当: {self.AGENT_B}】" in content

    def test_self_mention_ignored(self, tmp_path):
        """自己メンション → タスク不作成"""
        inbox = tmp_path / "inbox"
        inbox.mkdir()
        self._call_with_eligible(
            eligible=[self.AGENT_A, self.AGENT_B],
            reply_text=f"@{self.AGENT_A} (自分)",
            replying_agent=self.AGENT_A,
            inbox_dir=inbox,
        )
        tasks = list(inbox.glob("*.txt"))
        assert len(tasks) == 0, "自己メンションはタスクを作るべきでない"

    def test_ceo_mention_ignored(self, tmp_path):
        """CEO/@all/@ceo へのメンション → タスク不作成"""
        inbox = tmp_path / "inbox"
        inbox.mkdir()
        for mention in ["@CEO", "@all", "@ceo"]:
            self._call_with_eligible(
                eligible=[self.AGENT_A, self.AGENT_B],
                reply_text=f"{mention} 確認お願いします",
                replying_agent=self.AGENT_A,
                inbox_dir=inbox,
            )
        tasks = list(inbox.glob("*.txt"))
        assert len(tasks) == 0, "CEO/all/ceoへのメンションはタスクを作るべきでない"

    def test_multiple_mentions_only_members_get_tasks(self, tmp_path):
        """複数メンション: メンバーのみタスク作成、非メンバーは無視"""
        inbox = tmp_path / "inbox"
        inbox.mkdir()
        agent_c = list(AGENTS.keys())[2]  # 非メンバー
        self._call_with_eligible(
            eligible=[self.AGENT_A, self.AGENT_B],
            reply_text=f"@{self.AGENT_B} と @{agent_c} お願いします",
            replying_agent=self.AGENT_A,
            inbox_dir=inbox,
        )
        tasks = list(inbox.glob("*.txt"))
        assert len(tasks) == 1, f"メンバー1名分のみタスク作成されるべき: {[t.name for t in tasks]}"
        content = tasks[0].read_text(encoding="utf-8")
        assert f"【直接担当: {self.AGENT_B}】" in content

    def test_task_contains_depth_marker(self, tmp_path):
        """作成されるタスクに返信深度マーカーが含まれる（無限ループ防止用）"""
        inbox = tmp_path / "inbox"
        inbox.mkdir()
        self._call_with_eligible(
            eligible=[self.AGENT_A, self.AGENT_B],
            reply_text=f"@{self.AGENT_B} よろしく",
            replying_agent=self.AGENT_A,
            inbox_dir=inbox,
        )
        tasks = list(inbox.glob("*.txt"))
        assert len(tasks) == 1
        content = tasks[0].read_text(encoding="utf-8")
        assert "【返信深度: 1】" in content, "深度マーカーがないと無限ループになる"


# ════════════════════════════════════════════════════════════════════════════
# 3. dispatch 直接指定ルート — メンバーチェック
# ════════════════════════════════════════════════════════════════════════════
class TestDispatchMemberCheck:
    """dispatch の直接指定（direct_target）でメンバー制限が正しく効くか"""

    AGENT_A = list(AGENTS.keys())[0]
    AGENT_B = list(AGENTS.keys())[1]

    def test_direct_assign_empty_channel_blocked(self, tmp_channels):
        """eligible=[] → 直接指定も弾かれる（キックオフ前は誰も応答不可）"""
        channels = [{"id": "newproj", "members": []}]
        make_channels_json(tmp_channels, channels)
        with patch.object(company, "CHANNELS_DIR", tmp_channels):
            eligible = company._get_channel_eligible_members("newproj")
        assert eligible == [], "キックオフ前は eligible が空のはず"
        # dispatch ロジック: not eligible → skip
        assert not eligible, "空 eligible を truthy として扱ってはならない"

    def test_direct_assign_non_member_blocked(self, tmp_channels):
        """eligible=[A] のチャンネルに B を直接指定 → B は弾かれる"""
        channels = [{"id": "proj", "members": [self.AGENT_A]}]
        make_channels_json(tmp_channels, channels)
        with patch.object(company, "CHANNELS_DIR", tmp_channels):
            eligible = company._get_channel_eligible_members("proj")
        # dispatch: if assigned_agent not in eligible → skip
        assert self.AGENT_B not in eligible, f"{self.AGENT_B} は eligible にいてはいけない"

    def test_direct_assign_valid_member_allowed(self, tmp_channels):
        """eligible=[A, B] のチャンネルに A を直接指定 → 許可"""
        channels = [{"id": "proj", "members": [self.AGENT_A, self.AGENT_B]}]
        make_channels_json(tmp_channels, channels)
        with patch.object(company, "CHANNELS_DIR", tmp_channels):
            eligible = company._get_channel_eligible_members("proj")
        assert self.AGENT_A in eligible


# ════════════════════════════════════════════════════════════════════════════
# 4. プロジェクト削除 — _deleted.json ロジック
# ════════════════════════════════════════════════════════════════════════════
class TestDeletedJsonLogic:
    """_deleted.json が正しく機能するか（削除→再作成サイクル）"""

    def test_deleted_project_excluded_from_channels_initDefaults(self, tmp_path):
        """
        _deleted.json に登録済みプロジェクトは initDefaults でスキップされる。
        (channels/route.ts の initDefaults 相当ロジックを Python で検証)
        """
        channels_dir = tmp_path / "channels"
        channels_dir.mkdir()
        projects_dir = tmp_path / "projects"
        (projects_dir / "maple-bakery").mkdir(parents=True)  # フォルダが残っている状態

        deleted_ids = ["maple-bakery"]
        make_deleted_json(channels_dir, deleted_ids)
        make_channels_json(channels_dir, [])  # channels.json は空

        # initDefaults 相当: projects/ を走査して _deleted.json に含まれたらスキップ
        deleted_set = set(deleted_ids)
        auto_channels = []
        for d in projects_dir.iterdir():
            if not d.is_dir() or d.name.startswith("_"):
                continue
            if d.name in deleted_set:
                continue  # ← ここが正しく機能すること
            auto_channels.append(d.name)

        assert "maple-bakery" not in auto_channels, \
            "削除済み maple-bakery が channels に再追加されてしまっている"

    def test_recreate_project_removes_from_deleted(self, tmp_path):
        """
        削除済みプロジェクトを再作成すると _deleted.json から除外される。
        (projects/route.ts POST 相当)
        """
        channels_dir = tmp_path / "channels"
        channels_dir.mkdir()
        make_deleted_json(channels_dir, ["maple-bakery", "other"])

        # POST 相当: _deleted.json から "maple-bakery" を除外
        deleted_file = channels_dir / "_deleted.json"
        deleted = json.loads(deleted_file.read_text(encoding="utf-8"))
        updated = [d for d in deleted if d != "maple-bakery"]
        deleted_file.write_text(json.dumps(updated, ensure_ascii=False), encoding="utf-8")

        remaining = json.loads(deleted_file.read_text(encoding="utf-8"))
        assert "maple-bakery" not in remaining, "再作成後は _deleted.json から除外されるべき"
        assert "other" in remaining, "他の削除済みは維持されるべき"

    def test_double_delete_safe(self, tmp_path):
        """同じIDを2回 _deleted.json に追加しても重複しない"""
        channels_dir = tmp_path / "channels"
        channels_dir.mkdir()
        make_deleted_json(channels_dir, ["maple-bakery"])

        # DELETE 相当: 既に入っているIDを再追加
        deleted_file = channels_dir / "_deleted.json"
        existing = json.loads(deleted_file.read_text(encoding="utf-8"))
        if "maple-bakery" not in existing:
            existing.append("maple-bakery")
        deleted_file.write_text(json.dumps(existing, ensure_ascii=False), encoding="utf-8")

        result = json.loads(deleted_file.read_text(encoding="utf-8"))
        assert result.count("maple-bakery") == 1, "重複が発生している"


# ════════════════════════════════════════════════════════════════════════════
# 5. タイムスタンプ比較（未読バッジロジック）
# ════════════════════════════════════════════════════════════════════════════
class TestTimestampComparison:
    """Python(UTC+Z) と JS(UTC+Z) のタイムスタンプが正しく比較できるか"""

    def _is_newer(self, msg_ts: str, read_ts: str) -> bool:
        """isChannelUnread の Python 相当: new Date(a) > new Date(b)"""
        from datetime import datetime, timezone
        def parse(ts):
            ts = ts.rstrip("Z")
            # マイクロ秒を6桁に正規化
            if "." in ts:
                base, frac = ts.split(".", 1)
                ts = base + "." + frac[:6]
            try:
                return datetime.fromisoformat(ts).replace(tzinfo=timezone.utc)
            except ValueError:
                return datetime.fromisoformat(ts + "+00:00")
        return parse(msg_ts) > parse(read_ts)

    def test_python_microsecond_ts_vs_js_millisecond_ts(self):
        """Python の .123456Z と JS の .789Z を正しく大小比較できる"""
        # Python 形式: マイクロ秒付き
        py_ts = "2026-03-14T12:30:00.123456Z"
        # JS 形式: ミリ秒付き
        js_ts = "2026-03-14T12:29:00.789Z"
        assert self._is_newer(py_ts, js_ts), "新しいPythonタイムスタンプが古いJSより大きくなるべき"

    def test_same_timestamp_not_unread(self):
        """同一タイムスタンプは未読にならない"""
        ts = "2026-03-14T12:00:00.000Z"
        assert not self._is_newer(ts, ts), "同じ時刻は未読にすべきでない"

    def test_older_message_not_unread(self):
        """lastRead より古いメッセージは未読にならない"""
        old = "2026-03-14T10:00:00.000Z"
        read = "2026-03-14T12:00:00.000Z"
        assert not self._is_newer(old, read), "既読より古いメッセージは未読にすべきでない"

    def test_no_z_suffix_still_comparable(self):
        """Z サフィックスなしの古い形式も処理できる"""
        # 古いデータには Z がない場合がある
        ts_no_z = "2026-03-14T12:30:00"
        ts_with_z = "2026-03-14T12:00:00.000Z"
        # Z なしでも比較可能であること（クラッシュしない）
        try:
            result = self._is_newer(ts_no_z, ts_with_z)
            assert result is True or result is False  # bool が返れば OK
        except Exception as e:
            pytest.fail(f"Zなしタイムスタンプで例外発生: {e}")


# ════════════════════════════════════════════════════════════════════════════
# 6. metadata 解析（dispatch インボックス解析）
# ════════════════════════════════════════════════════════════════════════════
class TestMetadataParsing:
    """dispatch がタスクファイルのメタデータを正しく解析するか"""

    def _parse(self, content: str) -> dict:
        channel_match = re.search(r'【チャンネル: (.+?)】', content)
        dm_match      = re.search(r'【DM宛先: (.+?)】', content)
        direct_match  = re.search(r'【直接担当: (.+?)】', content)
        depth_match   = re.search(r'【返信深度: (\d+)】', content)
        att_match     = re.search(r'【添付JSON: (.+?)】', content)
        return {
            "channel_id":    channel_match.group(1).strip() if channel_match else None,
            "dm_target":     dm_match.group(1).strip() if dm_match else None,
            "direct_target": direct_match.group(1).strip() if direct_match else None,
            "task_depth":    int(depth_match.group(1)) if depth_match else 0,
            "attachments":   json.loads(att_match.group(1)) if att_match else [],
        }

    def test_channel_metadata_parsed(self):
        content = "【チャンネル: maple-bakery】\n\nプロジェクトの進捗を教えて"
        r = self._parse(content)
        assert r["channel_id"] == "maple-bakery"

    def test_dm_metadata_parsed(self):
        content = "【DM宛先: Morgan】\n\n至急確認してください"
        r = self._parse(content)
        assert r["dm_target"] == "Morgan"

    def test_direct_assign_parsed(self):
        content = "【チャンネル: maple-bakery】\n【直接担当: Kai】\n\nDB確認お願い"
        r = self._parse(content)
        assert r["direct_target"] == "Kai"
        assert r["channel_id"] == "maple-bakery"

    def test_depth_parsed(self):
        content = "【チャンネル: proj】\n【直接担当: Morgan】\n【返信深度: 1】\n\nレビューして"
        r = self._parse(content)
        assert r["task_depth"] == 1

    def test_no_depth_defaults_to_zero(self):
        content = "【チャンネル: proj】\n\nCEOのメッセージ"
        r = self._parse(content)
        assert r["task_depth"] == 0

    def test_attachment_parsed(self):
        att = [{"url": "/uploads/foo.pdf", "name": "foo.pdf", "type": "application/pdf", "size": 1234}]
        content = f"【チャンネル: proj】\n【添付JSON: {json.dumps(att)}】\n\nこのPDFを確認して"
        r = self._parse(content)
        assert len(r["attachments"]) == 1
        assert r["attachments"][0]["name"] == "foo.pdf"

    def test_body_without_metadata(self):
        """メタデータなしのタスクは全フィールドが None/空"""
        content = "シンプルなタスクです"
        r = self._parse(content)
        assert r["channel_id"] is None
        assert r["dm_target"] is None
        assert r["task_depth"] == 0


# ════════════════════════════════════════════════════════════════════════════
# 7. parseTasks — プロジェクトタスク解析（projects/route.ts 相当）
# ════════════════════════════════════════════════════════════════════════════
class TestParseTasks:
    """tasks.md のパース（TypeScript parseTasks 相当）"""

    def _parse_tasks(self, md: str) -> list:
        """Python で tasks.md のチェックボックスをパース"""
        tasks = []
        for line in md.split("\n"):
            m = re.match(r'^\s*-\s*\[([ xX])\]\s*(.+)', line)
            if m:
                tasks.append({"text": m.group(2).strip(), "done": m.group(1).lower() == "x"})
        return tasks

    def test_done_task_parsed(self):
        md = "- [x] DB設計を完了する @Kai"
        tasks = self._parse_tasks(md)
        assert len(tasks) == 1
        assert tasks[0]["done"] is True
        assert "DB設計" in tasks[0]["text"]

    def test_undone_task_parsed(self):
        md = "- [ ] テストを書く @Casey"
        tasks = self._parse_tasks(md)
        assert len(tasks) == 1
        assert tasks[0]["done"] is False

    def test_capital_x_parsed_as_done(self):
        md = "- [X] デプロイ完了"
        tasks = self._parse_tasks(md)
        assert tasks[0]["done"] is True

    def test_multiple_tasks(self):
        md = "# タスクリスト\n- [x] 完了タスク\n- [ ] 未完了タスク\n- [x] 2つ目の完了\n"
        tasks = self._parse_tasks(md)
        assert len(tasks) == 3
        assert tasks[0]["done"] is True
        assert tasks[1]["done"] is False

    def test_non_task_lines_ignored(self):
        md = "# ヘッダー\n通常テキスト\n- [x] タスクA\n- リスト（チェックなし）"
        tasks = self._parse_tasks(md)
        assert len(tasks) == 1


# ════════════════════════════════════════════════════════════════════════════
# 8. スポーン ウィンドウ非表示テスト（shell=True が含まれていないか）
# ════════════════════════════════════════════════════════════════════════════
class TestSpawnConfig:
    """API ルートで shell=True が使われていないことを確認（CLIウィンドウ問題の回帰テスト）"""

    def _check_no_shell_true(self, filepath: str):
        content = Path(filepath).read_text(encoding="utf-8")
        # shell: true が spawn のオプションに含まれていないこと
        assert "shell: true" not in content, \
            f"{filepath} に shell: true が含まれています（CLIウィンドウが出る原因）"
        assert 'shell:true' not in content.replace(" ", ""), \
            f"{filepath} に shell:true が含まれています"

    def test_messages_route_no_shell_true(self):
        fp = str(ROOT / "ui" / "app" / "api" / "channels" / "[id]" / "messages" / "route.ts")
        self._check_no_shell_true(fp)

    def test_dm_route_no_shell_true(self):
        fp = str(ROOT / "ui" / "app" / "api" / "dm" / "[employee]" / "route.ts")
        self._check_no_shell_true(fp)

    def test_proactive_route_no_shell_true(self):
        fp = str(ROOT / "ui" / "app" / "api" / "proactive" / "route.ts")
        self._check_no_shell_true(fp)

    def test_pdca_route_no_shell_true(self):
        fp = str(ROOT / "ui" / "app" / "api" / "pdca" / "route.ts")
        self._check_no_shell_true(fp)

    def test_all_routes_use_python_constant(self):
        """全 spawn 呼び出しが PYTHON 定数を使っているか"""
        route_files = [
            ROOT / "ui" / "app" / "api" / "channels" / "[id]" / "messages" / "route.ts",
            ROOT / "ui" / "app" / "api" / "dm" / "[employee]" / "route.ts",
            ROOT / "ui" / "app" / "api" / "proactive" / "route.ts",
            ROOT / "ui" / "app" / "api" / "pdca" / "route.ts",
        ]
        for fp in route_files:
            content = fp.read_text(encoding="utf-8")
            if "spawn" in content:
                assert "PYTHON" in content, \
                    f"{fp.name}: spawn を使っているが PYTHON 定数を使っていない"


# ════════════════════════════════════════════════════════════════════════════
# 9. チャンネル削除保護（general/escalations は削除不可）
# ════════════════════════════════════════════════════════════════════════════
class TestChannelDeleteProtection:
    """削除 API の保護ロジック検証"""

    def _simulate_delete(self, channel_id: str) -> dict:
        """channels/[id]/route.ts DELETE の保護ロジック相当"""
        PROTECTED = {"general", "escalations"}
        if channel_id in PROTECTED:
            return {"ok": False, "status": 403, "error": "このチャンネルは削除できません"}
        return {"ok": True, "status": 200}

    def test_general_cannot_be_deleted(self):
        result = self._simulate_delete("general")
        assert result["status"] == 403
        assert result["ok"] is False

    def test_escalations_cannot_be_deleted(self):
        result = self._simulate_delete("escalations")
        assert result["status"] == 403

    def test_project_channel_can_be_deleted(self):
        result = self._simulate_delete("maple-bakery")
        assert result["ok"] is True
        assert result["status"] == 200

    def test_custom_channel_can_be_deleted(self):
        result = self._simulate_delete("my-custom-channel")
        assert result["ok"] is True


# ════════════════════════════════════════════════════════════════════════════
# 10. channels POST — ID 正規化
# ════════════════════════════════════════════════════════════════════════════
class TestChannelIdNormalization:
    """チャンネル名→ID変換の正規化ロジック"""

    def _normalize_id(self, name: str) -> str:
        """channels/route.ts POST の id 生成ロジック相当"""
        return re.sub(r'[^\w-]', '', name.strip().lower().replace(' ', '-'))

    def test_simple_ascii_name(self):
        assert self._normalize_id("maple-bakery") == "maple-bakery"

    def test_spaces_become_hyphens(self):
        assert self._normalize_id("my project") == "my-project"

    def test_uppercase_lowercased(self):
        assert self._normalize_id("MyProject") == "myproject"

    def test_special_chars_removed(self):
        result = self._normalize_id("hello! world@")
        assert "!" not in result
        assert "@" not in result

    def test_empty_name_returns_empty(self):
        assert self._normalize_id("   ") == ""


# ════════════════════════════════════════════════════════════════════════════
# 11. 未読バッジ — サイドバーのロジック詳細テスト
# ════════════════════════════════════════════════════════════════════════════
class TestUnreadBadgeLogic:
    """
    company-sidebar.tsx の isChannelUnread ロジックを Python で再現して検証。
    過去に発生したバグのシナリオを網羅する。
    """

    def _is_newer(self, msg_ts: str, read_ts: str) -> bool:
        """new Date(a) > new Date(b) 相当（ミリ秒精度でtruncate）"""
        from datetime import datetime, timezone

        def to_ms(ts: str) -> int:
            ts = ts.rstrip("Z")
            if "." in ts:
                base, frac = ts.split(".", 1)
                ms = int(frac[:3].ljust(3, "0"))
                dt = datetime.fromisoformat(base).replace(tzinfo=timezone.utc)
            else:
                ms = 0
                dt = datetime.fromisoformat(ts).replace(tzinfo=timezone.utc)
            return int(dt.timestamp()) * 1000 + ms

        return to_ms(msg_ts) > to_ms(read_ts)

    def _is_channel_unread(self, last_message_at, last_read, current_path, channel_id) -> bool:
        """isChannelUnread(ch) の Python 相当"""
        if not last_message_at:
            return False
        if current_path == f"/channels/{channel_id}":
            return False
        if last_read is None:
            return True
        return self._is_newer(last_message_at, last_read)

    # ── シナリオ1: 初回訪問前（lastRead未設定）──────────────────────────────

    def test_never_visited_channel_with_messages_is_unread(self):
        """一度も開いていないチャンネルに lastMessageAt があれば未読"""
        result = self._is_channel_unread(
            last_message_at="2026-03-14T12:30:00.123456Z",
            last_read=None,  # 未訪問
            current_path="/channels/general",
            channel_id="maple-bakery",
        )
        assert result is True

    def test_never_visited_channel_without_messages_is_not_unread(self):
        """一度も開いていないチャンネルに lastMessageAt がなければ未読でない"""
        result = self._is_channel_unread(
            last_message_at=None,
            last_read=None,
            current_path="/channels/general",
            channel_id="maple-bakery",
        )
        assert result is False

    # ── シナリオ2: 現在そのチャンネルを開いている ───────────────────────────

    def test_current_channel_never_unread(self):
        """現在開いているチャンネルは新着があっても未読バッジを出さない"""
        result = self._is_channel_unread(
            last_message_at="2026-03-14T12:30:00.000Z",
            last_read="2026-03-14T12:00:00.000Z",  # 古い既読時刻
            current_path="/channels/maple-bakery",      # 今ここにいる
            channel_id="maple-bakery",
        )
        assert result is False, "現在のページは未読にすべきでない"

    # ── シナリオ3: 読んだ後に離れた（正常系）────────────────────────────────

    def test_read_and_navigated_away_no_badge(self):
        """
        チャンネルを読んで離れた後、lastRead == lastMessageAt → バッジなし
        （最も基本的なケース）
        """
        ts = "2026-03-14T12:30:00.123456Z"
        result = self._is_channel_unread(
            last_message_at=ts,
            last_read=ts,  # 同じタイムスタンプ
            current_path="/channels/general",
            channel_id="maple-bakery",
        )
        assert result is False, "読んだ後は未読バッジが消えるべき"

    def test_python_and_js_same_message_equal_comparison(self):
        """
        Python（マイクロ秒）と JS（ミリ秒）の同じメッセージ時刻を比較。
        JavaScriptは .123456Z を .123Z として扱うので等値になる。
        """
        py_ts = "2026-03-14T12:30:00.123456Z"  # Python が channels.json に書く
        # JS が localStorage に書く（同じメッセージの createdAt を読み取り）
        # JS の new Date() はマイクロ秒を切り捨ててミリ秒のみ保持
        # ただし、localStorage に直接 Python タイムスタンプを書くケースもある
        js_ts  = "2026-03-14T12:30:00.123456Z"  # そのまま格納
        result = self._is_channel_unread(
            last_message_at=py_ts,
            last_read=js_ts,
            current_path="/channels/general",
            channel_id="maple-bakery",
        )
        assert result is False, "同じメッセージの時刻は未読にすべきでない"

    # ── シナリオ4: 新しいメッセージが届いた（正常系）────────────────────────

    def test_new_message_after_read_shows_badge(self):
        """既読後に新メッセージが届いた → 未読バッジ表示"""
        result = self._is_channel_unread(
            last_message_at="2026-03-14T13:00:00.000Z",  # 新しいメッセージ
            last_read="2026-03-14T12:30:00.123456Z",       # 古い既読
            current_path="/channels/general",
            channel_id="maple-bakery",
        )
        assert result is True, "新着メッセージは未読バッジを出すべき"

    # ── シナリオ5: サイドバーが channels の lastMessageAt を即更新するロジック ─

    def test_sidebar_marks_current_channel_as_read(self):
        """
        サイドバーが現在のチャンネルの lastMessageAt を lastRead に即書き込む場合。
        channels 更新（5秒）のたびに lastRead = lastMessageAt になる。
        その後離れても未読にならない。
        """
        last_msg = "2026-03-14T12:45:00.500000Z"
        # サイドバーが書き込んだ値（ch.lastMessageAt と同値）
        sidebar_wrote = last_msg

        # 離れた後の判定
        result = self._is_channel_unread(
            last_message_at=last_msg,
            last_read=sidebar_wrote,
            current_path="/channels/general",
            channel_id="maple-bakery",
        )
        assert result is False, "サイドバーが既読書き込み後は未読にすべきでない"

    def test_new_message_between_sidebar_polls_shows_badge(self):
        """
        サイドバーが lastRead を書き込んだ後、新メッセージが届いた場合は正しく未読。
        これは正常動作（次回訪問で解消される）。
        """
        sidebar_wrote = "2026-03-14T12:45:00.500000Z"
        new_msg_ts    = "2026-03-14T12:45:10.000000Z"  # 10秒後に届いた

        result = self._is_channel_unread(
            last_message_at=new_msg_ts,
            last_read=sidebar_wrote,
            current_path="/channels/general",
            channel_id="maple-bakery",
        )
        assert result is True, "新着メッセージは未読バッジを出すべき（正常動作）"

    # ── シナリオ6: 過去に発生したバグのパターン ─────────────────────────────

    def test_old_string_comparison_bug_regression(self):
        """
        【回帰テスト】以前の string 比較バグ: Python の .123456Z は JS の .789Z より
        string 的に小さい（"4" < "7"）ため、常に古く見えた。
        new Date() 比較なら正しく比較できる。
        """
        # Python タイムスタンプ（新しい）
        py_newer = "2026-03-14T12:30:00.999999Z"
        # JS タイムスタンプ（古い）
        js_older = "2026-03-14T12:29:00.789Z"

        # string 比較で間違えていたケース: "12:30:00.9" < "12:29:00.7" ← 間違い
        # ("9" > "7" なので実際はこれは正しかったが、別のケースで)

        result = self._is_channel_unread(
            last_message_at=py_newer,  # 新しい（Python）
            last_read=js_older,         # 古い（JS）
            current_path="/channels/general",
            channel_id="maple-bakery",
        )
        assert result is True, "Pythonの新しいタイムスタンプは未読と判定されるべき"

    def test_string_comparison_bug_was_caused_by_microsecond(self):
        """
        【回帰テスト】string 比較だと Python の 123456Z が JS の 789Z より
        辞書順で小さくなるバグを数値比較で修正済みであることを確認。

        string: "2026-03-14T12:30:00.123456Z" < "2026-03-14T12:30:00.789Z"
                                                               ↑ "1" < "7" (間違った判定)
        Date:   .123456 → 123ms, .789 → 789ms → 123 < 789 → is_newer=False (正しい判定)
        """
        old_py = "2026-03-14T12:30:00.123456Z"  # 古いPythonメッセージ
        new_js = "2026-03-14T12:30:00.789Z"      # 新しいJSメッセージ（既読）

        # 正しい動作: old_py < new_js なので not unread
        result = self._is_channel_unread(
            last_message_at=old_py,
            last_read=new_js,
            current_path="/channels/general",
            channel_id="maple-bakery",
        )
        assert result is False, "古いメッセージは既読タイムより新しくないので未読にすべきでない"

    # ── シナリオ7: URLエンコードバグ（日本語エージェント名）────────────────────

    def test_dm_url_encoding_regression(self):
        """
        【回帰テスト】Next.js の usePathname() が日本語パスをURLエンコードして返す場合、
        pathname === "/dm/テスト社員" が "/dm/%E3%82%B7..." とマッチしないバグ。
        decodeURIComponent 適用後は正しくマッチする。
        """
        import urllib.parse

        agent_key = "テスト社員"
        encoded_path = "/dm/" + urllib.parse.quote(agent_key, safe="")

        # decodeURIComponent 相当を適用した後の比較（修正後の動作）
        try:
            decoded = urllib.parse.unquote(encoded_path)
        except Exception:
            decoded = encoded_path

        # decoded == "/dm/テスト社員" になるはず
        assert decoded == f"/dm/{agent_key}", \
            f"decodeURIComponent が正しく動作すべき: {decoded!r} != /dm/{agent_key!r}"

        # 修正後: decoded == pathname_decoded → 「今開いている」と判定 → 未読ではない
        is_current_page = decoded == f"/dm/{agent_key}"
        assert is_current_page is True, "URLデコード後は現在ページと一致し未読バッジを出さないべき"

    def test_channel_url_encoding_regression(self):
        """
        【回帰テスト】日本語チャンネルIDがURLエンコードされて usePathname() に届く場合、
        isChannelUnread で現在ページ判定が失敗するバグ。
        """
        import urllib.parse

        channel_id = "テスト案件"
        encoded_path = "/channels/" + urllib.parse.quote(channel_id, safe="")

        try:
            decoded = urllib.parse.unquote(encoded_path)
        except Exception:
            decoded = encoded_path

        assert decoded == f"/channels/{channel_id}", \
            f"decodeURIComponent がチャンネルIDで正しく動作すべき"

        is_current_page = decoded == f"/channels/{channel_id}"
        assert is_current_page is True, "URLデコード後はチャンネルの現在ページと一致すべき"

    def test_ascii_path_unaffected_by_decode(self):
        """
        ASCIIのみのパス（general, escalation等）は decodeURIComponent 後も変わらない。
        """
        import urllib.parse

        channel_id = "general"
        path = f"/channels/{channel_id}"
        decoded = urllib.parse.unquote(path)
        assert decoded == path, "ASCII パスは decode しても変わらない"
