<?php

declare(strict_types=1);

namespace App\Services;

use Illuminate\Support\Facades\Http;
use RuntimeException;

/**
 * Laravel / PHP client for LoopEngine's Operations & Trust HTTP API.
 */
final class LoopEngineClient
{
    public function __construct(
        private readonly string $baseUrl,
        private readonly ?string $apiKey = null,
        private readonly ?string $tenant = null,
    ) {}

    /**
     * Verify X-LoopEngine-Signature ("t=<unix>,v1=<hex>") or
     * X-Actauth-Signature ("sha256=<hex>") in constant time.
     */
    public static function verifySignature(
        string $rawBody,
        ?string $signatureHeader,
        string $secret,
        int $toleranceSeconds = 300,
    ): bool {
        if ($signatureHeader === null || $signatureHeader === '' || $secret === '') {
            return false;
        }
        $header = trim($signatureHeader);

        if (str_contains($header, 'v1=')) {
            $parts = [];
            foreach (explode(',', $header) as $piece) {
                if (str_contains($piece, '=')) {
                    [$k, $v] = explode('=', $piece, 2);
                    $parts[trim($k)] = trim($v);
                }
            }
            $ts = $parts['t'] ?? '';
            $sig = $parts['v1'] ?? '';
            if (!ctype_digit($ts) || $sig === '') {
                return false;
            }
            if ($toleranceSeconds > 0 && abs(time() - (int) $ts) > $toleranceSeconds) {
                return false;
            }
            $expected = hash_hmac('sha256', "{$ts}.{$rawBody}", $secret);
            return hash_equals($expected, $sig);
        }

        $provided = str_starts_with($header, 'sha256=') ? substr($header, 7) : $header;
        $expected = hash_hmac('sha256', $rawBody, $secret);
        return hash_equals($expected, trim($provided));
    }

    public function runWorkflow(
        string $agent,
        string $workflowId,
        array $params = [],
        ?string $callbackUrl = null,
        string $decisions = 'callback',
        bool $wait = false,
    ): array {
        $payload = array_filter([
            'params' => $params,
            'callback_url' => $callbackUrl,
            'decisions' => $decisions,
            'wait' => $wait,
        ], static fn ($v) => $v !== null);

        return $this->request('POST', '/agents/' . rawurlencode($agent) . '/workflows/' . rawurlencode($workflowId) . '/run', $payload);
    }

    public function resolveApproval(
        string $pendingId,
        string $decision,
        ?array $editedArgs = null,
        ?string $reason = null,
        ?string $by = null,
    ): array {
        $payload = array_filter([
            'decision' => $decision,
            'editedArgs' => $editedArgs,
            'reason' => $reason,
            'by' => $by,
        ], static fn ($v) => $v !== null);

        return $this->request('POST', '/pending-approvals/' . rawurlencode($pendingId) . '/resolve', $payload);
    }

    public function submitFeedback(
        string $agent,
        string $runId,
        ?string $verdict = null,
        ?string $final = null,
        ?string $note = null,
        ?string $by = null,
    ): array {
        $payload = array_filter([
            'verdict' => $verdict,
            'final' => $final,
            'note' => $note,
            'by' => $by,
            'source' => 'api',
        ], static fn ($v) => $v !== null);

        return $this->request('POST', '/agents/' . rawurlencode($agent) . '/runs/' . rawurlencode($runId) . '/feedback', $payload);
    }

    private function request(string $method, string $path, ?array $payload = null): array
    {
        $headers = ['Accept' => 'application/json'];
        if ($this->apiKey) {
            $headers['Authorization'] = "Bearer {$this->apiKey}";
        }
        if ($this->tenant) {
            $headers['X-Tenant-Id'] = $this->tenant;
        }

        $req = Http::withHeaders($headers)->timeout(30);
        $url = rtrim($this->baseUrl, '/') . $path;
        $res = $method === 'POST' ? $req->post($url, $payload ?? []) : $req->get($url);

        if (!$res->successful()) {
            throw new RuntimeException('LoopEngine HTTP ' . $res->status() . ': ' . $res->body());
        }

        return $res->json() ?? [];
    }
}
