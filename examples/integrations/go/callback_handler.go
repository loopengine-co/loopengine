// Example net/http webhook handler verifying LoopEngine callbacks and reading
// ToolPreview approval items in Go.
package loopengine

import (
	"encoding/json"
	"io"
	"log"
	"net/http"
)

type CallbackPayload struct {
	RunID   string        `json:"run_id"`
	Status  string        `json:"status"`
	Result  string        `json:"result,omitempty"`
	Error   string        `json:"error,omitempty"`
	Pending []PendingItem `json:"pending,omitempty"`
}

func NewCallbackHandler(secret string, onApproval func(runID string, item PendingItem)) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		raw, err := io.ReadAll(io.LimitReader(r.Body, 2<<20))
		if err != nil {
			http.Error(w, "failed to read body", http.StatusBadRequest)
			return
		}
		sig := r.Header.Get("X-LoopEngine-Signature")
		if sig == "" {
			sig = r.Header.Get("X-Actauth-Signature")
		}
		if !VerifySignature(raw, sig, secret, 300) {
			http.Error(w, "invalid signature", http.StatusUnauthorized)
			return
		}

		event := r.Header.Get("X-LoopEngine-Event")
		var payload CallbackPayload
		if err := json.Unmarshal(raw, &payload); err != nil {
			http.Error(w, "invalid json", http.StatusBadRequest)
			return
		}

		switch event {
		case "run.awaiting_approval":
			for _, item := range payload.Pending {
				if onApproval != nil {
					onApproval(payload.RunID, item)
				}
			}
		case "run.done":
			log.Printf("[LoopEngine] run %s completed", payload.RunID)
		case "run.failed":
			log.Printf("[LoopEngine] run %s failed: %s", payload.RunID, payload.Error)
		}

		w.WriteHeader(http.StatusOK)
	}
}
