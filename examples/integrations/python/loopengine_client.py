"""Zero-dependency Python client for LoopEngine's Operations & Trust API."""

from __future__ import annotations

import hashlib
import hmac
import json
import time
import urllib.error
import urllib.parse
import urllib.request
from typing import Any


class LoopEngineApiError(RuntimeError):
    def __init__(self, status: int, message: str, body: Any = None) -> None:
        super().__init__(message)
        self.status = status
        self.body = body


def verify_loopengine_signature(
    raw_body: bytes | str,
    signature_header: str | None,
    secret: str,
    tolerance_seconds: int = 300,
) -> bool:
    """Verify X-LoopEngine-Signature (t=<unix>,v1=<hex>) or X-Actauth-Signature (sha256=<hex>)."""
    if not signature_header or not secret:
        return False

    body_bytes = raw_body.encode("utf-8") if isinstance(raw_body, str) else raw_body
    header = signature_header.strip()

    if "v1=" in header:
        parts = dict(piece.split("=", 1) for piece in header.split(",") if "=" in piece)
        ts, sig = parts.get("t", "").strip(), parts.get("v1", "").strip()
        if not ts.isdigit() or not sig:
            return False
        if tolerance_seconds > 0 and abs(int(time.time()) - int(ts)) > tolerance_seconds:
            return False
        signed_payload = f"{ts}.".encode("utf-8") + body_bytes
        expected = hmac.new(secret.encode("utf-8"), signed_payload, hashlib.sha256).hexdigest()
        return hmac.compare_digest(expected, sig)

    provided = header[len("sha256=") :] if header.startswith("sha256=") else header
    expected = hmac.new(secret.encode("utf-8"), body_bytes, hashlib.sha256).hexdigest()
    return hmac.compare_digest(expected, provided.strip())


class LoopEngineClient:
    def __init__(self, base_url: str, api_key: str | None = None, tenant: str | None = None) -> None:
        self.base_url = base_url.rstrip("/")
        self.api_key = api_key
        self.tenant = tenant

    def run_workflow(
        self,
        agent: str,
        workflow_id: str,
        params: dict[str, Any] | None = None,
        callback_url: str | None = None,
        decisions: str | None = "callback",
        wait: bool = False,
    ) -> dict[str, Any]:
        body: dict[str, Any] = {"params": params or {}, "wait": wait}
        if callback_url:
            body["callback_url"] = callback_url
        if decisions:
            body["decisions"] = decisions
        return self._request("POST", f"/agents/{urllib.parse.quote(agent)}/workflows/{urllib.parse.quote(workflow_id)}/run", body)

    def send_message(self, agent: str, message: str, session_id: str | None = None) -> dict[str, Any]:
        body: dict[str, Any] = {"message": message}
        if session_id:
            body["sessionId"] = session_id
        return self._request("POST", f"/agents/{urllib.parse.quote(agent)}/messages", body)

    def list_pending(self, agent: str) -> dict[str, Any]:
        return self._request("GET", f"/agents/{urllib.parse.quote(agent)}/pending")

    def resolve_approval(
        self,
        pending_id: str,
        decision: str,
        edited_args: dict[str, Any] | None = None,
        reason: str | None = None,
        by: str | None = None,
    ) -> dict[str, Any]:
        body: dict[str, Any] = {"decision": decision}
        if edited_args is not None:
            body["editedArgs"] = edited_args
        if reason:
            body["reason"] = reason
        if by:
            body["by"] = by
        return self._request("POST", f"/pending-approvals/{urllib.parse.quote(pending_id)}/resolve", body)

    def submit_feedback(
        self,
        agent: str,
        run_id: str,
        verdict: str | None = None,
        final: str | None = None,
        note: str | None = None,
        by: str | None = None,
    ) -> dict[str, Any]:
        body: dict[str, Any] = {"source": "api"}
        if verdict:
            body["verdict"] = verdict
        if final is not None:
            body["final"] = final
        if note:
            body["note"] = note
        if by:
            body["by"] = by
        return self._request("POST", f"/agents/{urllib.parse.quote(agent)}/runs/{urllib.parse.quote(run_id)}/feedback", body)

    def _request(self, method: str, path: str, payload: dict[str, Any] | None = None) -> dict[str, Any]:
        headers = {"Accept": "application/json"}
        if self.api_key:
            headers["Authorization"] = f"Bearer {self.api_key}"
        if self.tenant:
            headers["X-Tenant-Id"] = self.tenant
        data = None
        if payload is not None:
            headers["Content-Type"] = "application/json"
            data = json.dumps(payload).encode("utf-8")

        req = urllib.request.Request(f"{self.base_url}{path}", data=data, headers=headers, method=method)
        try:
            with urllib.request.urlopen(req, timeout=30) as resp:
                raw = resp.read().decode("utf-8")
                return json.loads(raw) if raw else {}
        except urllib.error.HTTPError as err:
            raw = err.read().decode("utf-8")
            try:
                parsed = json.loads(raw)
                msg = parsed.get("error", f"HTTP {err.code}")
            except Exception:
                parsed = raw
                msg = f"HTTP {err.code}"
            raise LoopEngineApiError(err.code, msg, parsed) from err
