# app/controllers/loopengine_callbacks_controller.rb
# Receives signed LoopEngine run lifecycle & approval webhooks in Rails.
# Route: post "/loopengine/callbacks", to: "loopengine_callbacks#create"
class LoopengineCallbacksController < ActionController::API
  def create
    raw_body = request.raw_post
    secret = ENV.fetch("LOOPENGINE_CALLBACK_SECRET")
    sig = request.headers["X-LoopEngine-Signature"] || request.headers["X-Actauth-Signature"]

    unless LoopengineClient.verify_signature(raw_body, sig, secret)
      return head :unauthorized
    end

    event = request.headers["X-LoopEngine-Event"]
    payload = JSON.parse(raw_body)

    case event
    when "run.awaiting_approval"
      # Each item in payload["pending"] includes:
      #   pendingId, tool, args, reason, decideUrl, and rich preview:
      #   { summary, impact, fields: [{ label, value }], diff: { before, after }, links: [...] }
      Rails.logger.info("[LoopEngine] Awaiting approval for run #{payload['run_id']}")
      # ApprovalRequest.upsert_from_loopengine!(payload)
    when "run.done"
      Rails.logger.info("[LoopEngine] Run #{payload['run_id']} completed")
      # AgentRun.mark_completed!(payload["run_id"], payload["result"])
    when "run.failed"
      Rails.logger.error("[LoopEngine] Run #{payload['run_id']} failed: #{payload['error']}")
      # AgentRun.mark_failed!(payload["run_id"], payload["error"])
    when "workflow.ready_to_improve"
      Rails.logger.info("[LoopEngine] Workflow #{payload['workflow_id']} ready for Self-Improve")
    end

    head :ok
  end
end
