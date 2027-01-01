"""Unit tests for ci-gate.py. Run: python -B -m unittest discover -s .github/scripts -p "test_*.py"."""
import importlib.util
import os
import unittest
from pathlib import Path
from unittest import mock

ENV = {"GH_TOKEN": "test-token", "REPO": "owner/repo", "SHA": "0" * 40}


def load_gate():
    """Load ci-gate.py as a module; its hyphenated name prevents a normal import."""
    spec = importlib.util.spec_from_file_location("ci_gate", Path(__file__).with_name("ci-gate.py"))
    module = importlib.util.module_from_spec(spec)
    with mock.patch.dict(os.environ, ENV):
        spec.loader.exec_module(module)
    return module


def workflow_run(workflow_id, name, path, event, conclusion, status="completed"):
    """Return one workflow run in the shape of the GitHub Actions runs listing."""
    return {
        "id": workflow_id,
        "workflow_id": workflow_id,
        "name": name,
        "path": path,
        "event": event,
        "status": status,
        "conclusion": conclusion,
        "run_number": 1,
        "run_attempt": 1,
    }


CI_PATH = ".github/workflows/ci.yml"
COPILOT_PATH = "dynamic/agents/copilot-pull-request-reviewer"
COPILOT_NAME = "Running Copilot Code Review"


class DynamicRunsTest(unittest.TestCase):
    """GitHub dynamic agent runs do not affect the gate; repository workflows do."""

    def evaluate(self, *runs):
        """Evaluate the gate against a stubbed GitHub API that lists the given runs."""
        gate = load_gate()

        def api(path, method="GET", body=None):
            return {"jobs": []} if "/jobs?" in path else {"workflow_runs": list(runs)}

        with mock.patch.object(gate, "api", api):
            return gate.evaluate()

    def test_dynamic_runs_are_ignored(self):
        ci = workflow_run(1, "CI", CI_PATH, "pull_request", "success")
        cases = {
            "failed": workflow_run(2, COPILOT_NAME, COPILOT_PATH, "dynamic", "failure"),
            "pending": workflow_run(2, COPILOT_NAME, COPILOT_PATH, "dynamic", None, "in_progress"),
            "path only": workflow_run(2, COPILOT_NAME, COPILOT_PATH, "pull_request", "failure"),
            "event only": workflow_run(2, COPILOT_NAME, "", "dynamic", "failure"),
        }
        for label, copilot in cases.items():
            with self.subTest(label):
                self.assertEqual(self.evaluate(copilot, ci), ("success", [], [], ["CI"]))

    def test_failed_ci_run_still_fails(self):
        ci = workflow_run(1, "CI", CI_PATH, "pull_request", "failure")
        self.assertEqual(self.evaluate(ci)[0], "failure")


if __name__ == "__main__":
    unittest.main()
