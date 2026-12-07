# app/services/loopengine_client.rb
# Zero-dependency Ruby/Rails client for LoopEngine's Operations & Trust API.
require "net/http"
require "json"
require "openssl"
require "uri"

class LoopengineClient
  class ApiError < StandardError
    attr_reader :status, :body

    def initialize(status, message, body = nil)
      super(message)
      @status = status
      @body = body
    end
  end

  def initialize(base_url: ENV.fetch("LOOPENGINE_URL"), api_key: ENV["LOOPENGINE_API_KEY"], tenant: nil)
    @base_url = base_url.chomp("/")
    @api_key = api_key
    @tenant = tenant
  end

  # Verifies both X-LoopEngine-Signature ("t=<unix>,v1=<hex>") and
  # X-Actauth-Signature ("sha256=<hex>") in constant time.
  def self.verify_signature(raw_body, signature_header, secret, tolerance_seconds: 300)
    return false if signature_header.nil? || signature_header.empty? || secret.nil? || secret.empty?

    header = signature_header.strip
    if header.include?("v1=")
      parts = header.split(",").each_with_object({}) do |piece, acc|
        k, v = piece.split("=", 2)
        acc[k.strip] = v.strip if k && v
      end
      ts, sig = parts["t"], parts["v1"]
      return false unless ts && sig && ts.match?(/\A\d+\z/)
      return false if tolerance_seconds.positive? && (Time.now.to_i - ts.to_i).abs > tolerance_seconds

      expected = OpenSSL::HMAC.hexdigest("SHA256", secret, "#{ts}.#{raw_body}")
      return secure_compare(expected, sig)
    end

    provided = header.start_with?("sha256=") ? header.delete_prefix("sha256=") : header
    expected = OpenSSL::HMAC.hexdigest("SHA256", secret, raw_body)
    secure_compare(expected, provided)
  end

  def self.secure_compare(a, b)
    return false unless a.bytesize == b.bytesize

    if defined?(ActiveSupport::SecurityUtils)
      ActiveSupport::SecurityUtils.secure_compare(a, b)
    else
      OpenSSL.fixed_length_secure_compare(a, b)
    end
  end

  def run_workflow(agent, workflow_id, params: {}, callback_url: nil, decisions: "callback", wait: false)
    post("/agents/#{escape(agent)}/workflows/#{escape(workflow_id)}/run", {
      params: params,
      callback_url: callback_url,
      decisions: decisions,
      wait: wait
    }.compact)
  end

  def send_message(agent, message, session_id: nil)
    post("/agents/#{escape(agent)}/messages", { message: message, sessionId: session_id }.compact)
  end

  def list_pending(agent)
    get("/agents/#{escape(agent)}/pending")
  end

  def resolve_approval(pending_id, decision:, edited_args: nil, reason: nil, by: nil)
    post("/pending-approvals/#{escape(pending_id)}/resolve", {
      decision: decision, # "approve" or "deny"
      editedArgs: edited_args,
      reason: reason,
      by: by
    }.compact)
  end

  def submit_feedback(agent, run_id, verdict: nil, final: nil, note: nil, by: nil)
    post("/agents/#{escape(agent)}/runs/#{escape(run_id)}/feedback", {
      verdict: verdict, final: final, note: note, by: by, source: "api"
    }.compact)
  end

  def list_inbox(view: "needs", agent: nil)
    qs = URI.encode_www_form({ view: view, agent: agent }.compact)
    get("/inbox/items?#{qs}")
  end

  private

  def escape(seg)
    URI.encode_www_form_component(seg.to_s)
  end

  def get(path)
    request(Net::HTTP::Get, path)
  end

  def post(path, payload)
    request(Net::HTTP::Post, path, payload)
  end

  def request(klass, path, payload = nil)
    uri = URI("#{@base_url}#{path}")
    req = klass.new(uri)
    req["Accept"] = "application/json"
    req["Authorization"] = "Bearer #{@api_key}" if @api_key && !@api_key.empty?
    req["X-Tenant-Id"] = @tenant if @tenant
    if payload
      req["Content-Type"] = "application/json"
      req.body = JSON.generate(payload)
    end

    res = Net::HTTP.start(uri.hostname, uri.port, use_ssl: uri.scheme == "https", open_timeout: 5, read_timeout: 30) do |http|
      http.request(req)
    end

    parsed = res.body && !res.body.empty? ? JSON.parse(res.body) : {}
    return parsed if res.is_a?(Net::HTTPSuccess)

    raise ApiError.new(res.code.to_i, parsed["error"] || "HTTP #{res.code}", parsed)
  end
end
