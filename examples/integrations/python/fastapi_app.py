"""FastAPI integration example: trigger LoopEngine workflows, verify signed
callbacks with ToolPreview cards, and resolve approvals from Python."""

from __future__ import annotations

import json
import os
from fastapi import FastAPI, Header, HTTPException, Request
from pydantic import BaseModel

from loopengine_client import LoopEngineClient, verify_loopengine_signature

app = FastAPI(title="Python App + LoopEngine")
client = LoopEngineClient(
    base_url=os.environ.get("LOOPENGINE_URL", "http://localhost:3000"),
    api_key=os.environ.get("LOOPENGINE_API_KEY"),
)
CALLBACK_SECRET = os.environ.get("LOOPENGINE_CALLBACK_SECRET", "")


class RefundInput(BaseModel):
    order_id: str
    amount: float
    reason: str


@app.post("/refunds/start")
def start_refund(body: RefundInput) -> dict:
    return client.run_workflow(
        agent="shop-ops",
        workflow_id="handle-refund",
        params=body.model_dump(),
        callback_url=os.environ.get("PUBLIC_CALLBACK_URL"),
        decisions="callback",
    )


@app.post("/loopengine/callbacks")
async def loopengine_callback(
    request: Request,
    x_loopengine_event: str | None = Header(default=None),
    x_loopengine_signature: str | None = Header(default=None),
    x_actauth_signature: str | None = Header(default=None),
) -> dict:
    raw = await request.body()
    sig = x_loopengine_signature or x_actauth_signature
    if not verify_loopengine_signature(raw, sig, CALLBACK_SECRET):
        raise HTTPException(status_code=401, detail="Invalid LoopEngine signature")

    payload = json.loads(raw.decode("utf-8"))
    if x_loopengine_event == "run.awaiting_approval":
        for item in payload.get("pending", []):
            preview = item.get("preview") or {}
            print(f"[Approval needed] {item['pendingId']}: {preview.get('summary', item['tool'])}")
    elif x_loopengine_event == "run.done":
        print(f"[Run completed] {payload.get('run_id')}")
    return {"ok": True}
