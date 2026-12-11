#!/usr/bin/env python3
"""Dependency-free MCP stdio acceptance client for HARNESS-re-harness."""

import json
import os
import selectors
import shutil
import subprocess
import sys
import tempfile
import time


TIMEOUT_SECONDS = 5.0


def fail(message):
    raise RuntimeError(message)


def main():
    if len(sys.argv) != 2:
        fail("usage: python_stdio_client.py <dist/cli.js>")
    node = shutil.which("node")
    if node is None:
        fail("node executable is not available")
    cli = os.path.abspath(sys.argv[1])
    request_id = 0

    with tempfile.TemporaryDirectory(prefix="harness-python-client-") as unrelated_cwd:
        process = subprocess.Popen(
            [node, cli, "serve"],
            cwd=unrelated_cwd,
            stdin=subprocess.PIPE,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            text=True,
            encoding="utf-8",
            bufsize=1,
        )
        selector = selectors.DefaultSelector()
        selector.register(process.stdout, selectors.EVENT_READ)

        def send(message):
            process.stdin.write(json.dumps(message, separators=(",", ":")) + "\n")
            process.stdin.flush()

        def request(method, params=None):
            nonlocal request_id
            request_id += 1
            message = {"jsonrpc": "2.0", "id": request_id, "method": method}
            if params is not None:
                message["params"] = params
            send(message)
            deadline = time.monotonic() + TIMEOUT_SECONDS
            while True:
                remaining = deadline - time.monotonic()
                if remaining <= 0:
                    fail("{} timed out".format(method))
                if not selector.select(remaining):
                    fail("{} timed out".format(method))
                line = process.stdout.readline()
                if line == "":
                    stderr = process.stderr.read().strip()
                    fail("server exited before {} response: {}".format(method, stderr))
                response = json.loads(line)
                if response.get("id") == request_id:
                    return response

        try:
            initialized = request(
                "initialize",
                {
                    "protocolVersion": "2025-11-25",
                    "capabilities": {},
                    "clientInfo": {"name": "python-stdio-acceptance", "version": "1.0.0"},
                },
            )
            if "error" in initialized:
                fail("initialize failed: {}".format(initialized["error"]))
            send({"jsonrpc": "2.0", "method": "notifications/initialized"})

            tools_response = request("tools/list")
            resources_response = request("resources/list")
            prompts_response = request("prompts/list")
            valid_response = request(
                "tools/call",
                {"name": "harness_wait", "arguments": {"milliseconds": 1}},
            )
            invalid_response = request(
                "tools/call",
                {"name": "harness_wait", "arguments": {"milliseconds": 5001}},
            )

            tools = [item["name"] for item in tools_response["result"]["tools"]]
            resources = [item["uri"] for item in resources_response["result"]["resources"]]
            prompts = [item["name"] for item in prompts_response["result"]["prompts"]]
            valid_call = "error" not in valid_response and valid_response["result"].get("isError") is not True
            invalid_call_rejected = (
                "error" in invalid_response
                or invalid_response.get("result", {}).get("isError") is True
            )

            process.stdin.close()
            process.wait(timeout=TIMEOUT_SECONDS)
            stderr = process.stderr.read().strip()
            if process.returncode != 0:
                fail("server exited {}: {}".format(process.returncode, stderr))
            print(
                json.dumps(
                    {
                        "negotiated": initialized["result"]["protocolVersion"],
                        "tools": tools,
                        "resources": resources,
                        "prompts": prompts,
                        "validCall": valid_call,
                        "invalidCallRejected": invalid_call_rejected,
                        "shutdown": True,
                    },
                    separators=(",", ":"),
                )
            )
        finally:
            selector.close()
            if process.poll() is None:
                process.kill()
                process.wait(timeout=TIMEOUT_SECONDS)


if __name__ == "__main__":
    main()
