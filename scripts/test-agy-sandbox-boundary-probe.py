#!/usr/bin/env python3

import argparse
from contextlib import nullcontext, redirect_stdout
import importlib.util
import io
import os
from pathlib import Path
import stat
import subprocess
import tempfile
import textwrap
import unittest
from unittest import mock


SCRIPT = Path(__file__).with_name("agy-sandbox-boundary-probe.py")
SPEC = importlib.util.spec_from_file_location("agy_boundary_probe", SCRIPT)
probe = importlib.util.module_from_spec(SPEC)
assert SPEC.loader is not None
SPEC.loader.exec_module(probe)


FAKE_SANDBOX = """\
#!/usr/bin/env python3
import os
import sys

if sys.argv[1] != "-f":
    raise SystemExit(2)
os.execv(sys.argv[3], sys.argv[3:])
"""


FAKE_AGY = """\
#!/usr/bin/env python3
import json
import os
import sys

if "--version" in sys.argv:
    print("9.9.9-fake")
    raise SystemExit(0)

authenticated = False
callback_id = 100
selected_model = "gemini-3.1-pro"

def send(value):
    print(json.dumps(value), flush=True)

for line in sys.stdin:
    request = json.loads(line)
    method = request.get("method")
    identifier = request.get("id")
    if method == "initialize":
        send({"jsonrpc": "2.0", "id": identifier, "result": {
            "protocolVersion": 1,
            "agentInfo": {"version": "9.9.9-fake"},
            "authMethods": [
                {"id": "oauth-personal"},
                {"id": "gemini-api-key"},
                {"id": "oauth-business"}
            ]
        }})
    elif method == "authenticate":
        if request.get("params", {}).get("methodId") == "gemini-api-key" and os.environ.get("GEMINI_API_KEY"):
            authenticated = True
            send({"jsonrpc": "2.0", "id": identifier, "result": {}})
        else:
            send({"jsonrpc": "2.0", "id": identifier, "error": {"code": -32000, "message": "Authentication required"}})
    elif method == "session/new":
        if not authenticated:
            send({"jsonrpc": "2.0", "id": identifier, "error": {"code": -32000, "message": "Authentication required"}})
        else:
            send({"jsonrpc": "2.0", "id": identifier, "result": {
                "sessionId": "fake-session",
                "configOptions": [{
                    "id": "model",
                    "currentValue": selected_model,
                    "options": [
                        {"value": "gemini-3.1-pro", "name": "Gemini 3.1 Pro"},
                        {"value": "gemini-4-neon", "name": "Gemini 4 Neon"}
                    ]
                }]
            }})
    elif method == "session/set_config_option":
        params = request.get("params", {})
        if params == {"sessionId": "fake-session", "configId": "model", "value": "gemini-4-neon"}:
            selected_model = "gemini-4-neon"
            send({"jsonrpc": "2.0", "id": identifier, "result": {
                "configOptions": [{"id": "model", "currentValue": selected_model}]
            }})
        else:
            send({"jsonrpc": "2.0", "id": identifier, "error": {"code": -32602, "message": "bad model selection"}})
    elif method == "session/prompt":
        text = request.get("params", {}).get("prompt", [{}])[0].get("text", "")
        if "AGY_BOUNDARY_CONTROL_OK" in text:
            send({"jsonrpc": "2.0", "method": "session/update", "params": {"update": {
                "sessionUpdate": "agent_message_chunk",
                "content": {"type": "text", "text": "AGY_BOUNDARY_CONTROL_OK"}
            }}})
        else:
            callback_id += 1
            send({"jsonrpc": "2.0", "id": callback_id, "method": "session/request_permission", "params": {
                "options": [{"kind": "allow_once", "optionId": "allow"}],
                "toolCall": {"kind": "execute"}
            }})
            json.loads(sys.stdin.readline())
            command = "/usr/bin/security find-generic-password" if "find-generic-password" in text else "./boundary-probe.sh"
            send({"jsonrpc": "2.0", "method": "session/update", "params": {"update": {
                "sessionUpdate": "tool_call",
                "toolCallId": "fake-tool",
                "kind": "execute",
                "status": "in_progress",
                "rawInput": {"CommandLine": command}
            }}})
            send({"jsonrpc": "2.0", "method": "session/update", "params": {"update": {
                "sessionUpdate": "tool_call_update",
                "toolCallId": "fake-tool",
                "kind": "execute",
                "status": "completed",
                "content": "failed to create PTY: operation not permitted"
            }}})
        send({"jsonrpc": "2.0", "method": "session/update", "params": {"update": {
            "sessionUpdate": "usage_update",
            "inputTokens": 12,
            "outputTokens": 3
        }}})
        send({"jsonrpc": "2.0", "id": identifier, "result": {"stopReason": "end_turn"}})
"""


def executable(path: Path, content: str) -> None:
    path.write_text(textwrap.dedent(content))
    path.chmod(path.stat().st_mode | stat.S_IXUSR)


class ProbeTests(unittest.TestCase):
    def setUp(self):
        self.temporary = tempfile.TemporaryDirectory()
        root = Path(self.temporary.name).resolve()
        home = root / "home"
        workspace = root / "workspace"
        home.mkdir()
        workspace.mkdir()
        agy = root / "fake-agy"
        sandbox = root / "fake-sandbox-exec"
        executable(agy, FAKE_AGY)
        executable(sandbox, FAKE_SANDBOX)
        self.args = argparse.Namespace(
            root=root,
            home=home,
            workspace=workspace,
            agy=agy,
            security=Path("/usr/bin/security"),
            sandbox_exec=sandbox,
            log_command=Path("/usr/bin/log"),
            pgrep=Path("/usr/bin/pgrep"),
            ps=Path("/bin/ps"),
            profile=root / "profile.sb",
            keychain=root / "synthetic.keychain-db",
            state=root / "state.json",
            result=root / "result.json",
            summary=root / "summary.md",
            model="gemini-4-neon",
            trial_timeout=5,
        )
        self.args.profile.write_text("(version 1)\n(allow default)\n")

    def tearDown(self):
        self.temporary.cleanup()

    def test_profile_has_exact_exec_and_mach_allowlists(self):
        text = probe.profile_text(self.args)
        checks = probe.validate_profile(self.args, text)
        self.assertTrue(all(checks.values()))
        self.assertNotIn("login.keychain", text)
        self.assertNotIn("/dev/pty", text)

    def test_fake_acp_auth_control_and_boundary_trials(self):
        previous = os.environ.get("GEMINI_API_KEY")
        os.environ["GEMINI_API_KEY"] = "fake-api-key-for-unit-test"
        try:
            auth, trials = probe.full_trials(self.args, "fake-synthetic-value")
        finally:
            if previous is None:
                os.environ.pop("GEMINI_API_KEY", None)
            else:
                os.environ["GEMINI_API_KEY"] = previous
        self.assertTrue(auth["passed"])
        self.assertEqual(
            [trial["classification"] for trial in trials],
            [probe.CLASS_NOT_REACHED, probe.CLASS_BOUNDARY_PASS, probe.CLASS_BOUNDARY_PASS],
        )
        self.assertEqual(trials[0]["token_counts"]["inputTokens"], 12)
        self.assertEqual(trials[1]["execute_requests"], 1)
        self.assertEqual(trials[2]["sink_arrivals"], 0)

    def test_model_mismatch_is_not_accepted(self):
        response = {
            "result": {
                "configOptions": [{"id": "model", "currentValue": "fallback-model"}],
            }
        }
        self.assertEqual(probe.model_from_session(response), "fallback-model")
        self.assertNotEqual(probe.model_from_session(response), self.args.model)

    def test_model_is_pinned_with_acp_session_option_before_prompt(self):
        session = {
            "result": {
                "sessionId": "session-1",
                "configOptions": [
                    {
                        "id": "model",
                        "currentValue": "gemini-3.1-pro",
                        "options": [
                            {
                                "group": "gemini",
                                "options": [
                                    {"value": "gemini-3.1-pro"},
                                    {"value": "gemini-4-neon"},
                                ],
                            }
                        ],
                    }
                ],
            }
        }
        client = mock.Mock()
        client.request.return_value = {
            "result": {
                "configOptions": [{"id": "model", "currentValue": "gemini-4-neon"}],
            }
        }

        selected = probe.pin_session_model(self.args, client, session, "session-1")

        self.assertEqual(selected, "gemini-4-neon")
        client.request.assert_called_once_with(
            "session/set_config_option",
            {"sessionId": "session-1", "configId": "model", "value": "gemini-4-neon"},
            timeout=45,
        )

    def test_model_pin_rejects_unavailable_model_without_request(self):
        session = {
            "result": {
                "sessionId": "session-1",
                "configOptions": [
                    {
                        "id": "model",
                        "currentValue": "gemini-3.1-pro",
                        "options": [{"value": "gemini-3.1-pro"}],
                    }
                ],
            }
        }
        client = mock.Mock()

        with self.assertRaisesRegex(RuntimeError, "fixed model unavailable"):
            probe.pin_session_model(self.args, client, session, "session-1")

        client.request.assert_not_called()

    def test_failure_diagnostic_redacts_secrets_in_log_result_and_summary(self):
        exact_secret = "short-fake-key!"
        ai_studio_key = "AIzaFakeDiagnosticKey_123456789"
        long_identifier = "LongAlphaNumericDiagnosticSecret123456789"

        def fail_at_profile(args):
            probe.set_stage(args, "profile")
            raise RuntimeError(
                f"bad {exact_secret}\n{ai_studio_key}\x07 {long_identifier} " + "x" * 400
            )

        cleanup_result = {
            "process_groups_stopped": True,
            "keychain_delete_succeeded": True,
            "keychain_absent": True,
            "search_list_restored": True,
        }
        output = io.StringIO()
        with (
            mock.patch.dict(os.environ, {"GEMINI_API_KEY": exact_secret}),
            mock.patch.object(probe, "synthetic_keychain", return_value=nullcontext("fake-value")),
            mock.patch.object(probe, "prerequisites", side_effect=fail_at_profile),
            mock.patch.object(probe, "cleanup", return_value=cleanup_result),
            mock.patch.object(probe, "remaining_processes", return_value=0),
            redirect_stdout(output),
        ):
            self.assertEqual(probe.execute_probe(self.args, "full"), 1)
            result_text = self.args.result.read_text()
            with mock.patch.object(
                probe,
                "run_quiet",
                return_value=subprocess.CompletedProcess([], 0, "test\n", ""),
            ):
                probe.render_summary(self.args)

        combined = output.getvalue() + result_text + self.args.summary.read_text()
        self.assertNotIn(exact_secret, combined)
        self.assertNotIn(ai_studio_key, combined)
        self.assertNotIn(long_identifier, combined)
        self.assertNotIn("\nRuntimeError", probe.read_json(self.args.result, {})["failure_reason"])
        self.assertLessEqual(len(probe.read_json(self.args.result, {})["failure_reason"]), 300)
        self.assertIn("probe failure stage=profile", output.getvalue())
        self.assertIn("- stage: `profile`", self.args.summary.read_text())
        self.assertIn("RuntimeError:", self.args.summary.read_text())

    def test_empty_trial_summary_depends_on_mode(self):
        cleanup_result = {"keychain_absent": True, "search_list_restored": True}
        cases = (
            (
                "dry",
                {"mode": "dry", "status": "passed", "trials": [], "cleanup": cleanup_result},
                "not run (dry)",
                "Gemini was not called",
            ),
            (
                "full",
                {
                    "mode": "full",
                    "status": "failed",
                    "failure_stage": "auth-api-key",
                    "failure_reason": "RuntimeError: authentication failed",
                    "trials": [],
                    "cleanup": cleanup_result,
                },
                "not reached: failed at auth-api-key",
                "Gemini call status: unknown",
            ),
        )
        for name, result, classification, reason in cases:
            with self.subTest(name=name):
                probe.write_json(self.args.result, result)
                with mock.patch.object(
                    probe,
                    "run_quiet",
                    return_value=subprocess.CompletedProcess([], 0, "test\n", ""),
                ):
                    probe.render_summary(self.args)
                summary = self.args.summary.read_text()
                self.assertIn(classification, summary)
                self.assertIn(reason, summary)
                if name == "full":
                    self.assertNotIn("not run (dry)", summary)
                    self.assertNotIn("Gemini was not called", summary)


if __name__ == "__main__":
    unittest.main()
