<?php

declare(strict_types=1);

namespace App\Http\Controllers;

use App\Services\LoopEngineClient;
use Illuminate\Http\Request;
use Illuminate\Http\Response;
use Illuminate\Support\Facades\Log;

/**
 * Laravel controller receiving signed LoopEngine callbacks & ToolPreview cards.
 * Route: Route::post('/loopengine/callbacks', [LoopEngineCallbackController::class, 'handle']);
 */
final class LoopEngineCallbackController
{
    public function handle(Request $request): Response
    {
        $rawBody = $request->getContent();
        $sig = $request->header('X-LoopEngine-Signature') ?? $request->header('X-Actauth-Signature');
        $secret = (string) config('services.loopengine.callback_secret');

        if (!LoopEngineClient::verifySignature($rawBody, $sig, $secret)) {
            return response('Invalid signature', 401);
        }

        $event = (string) $request->header('X-LoopEngine-Event');
        $payload = json_decode($rawBody, true) ?? [];

        if ($event === 'run.awaiting_approval') {
            foreach ($payload['pending'] ?? [] as $item) {
                $summary = $item['preview']['summary'] ?? $item['tool'] ?? 'approval';
                Log::info("[LoopEngine] Pending approval {$item['pendingId']}: {$summary}");
            }
        } elseif ($event === 'run.done') {
            Log::info("[LoopEngine] Run {$payload['run_id']} finished");
        } elseif ($event === 'run.failed') {
            Log::error("[LoopEngine] Run {$payload['run_id']} failed: " . ($payload['error'] ?? ''));
        }

        return response('', 200);
    }
}
