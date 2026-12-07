// Package loopengine provides a zero-dependency Go client for LoopEngine's
// Operations & Trust HTTP API (workflows, approvals with ToolPreview, feedback).
package loopengine

import (
	"bytes"
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io"
	"math"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"time"
)

type ToolPreviewField struct {
	Label string `json:"label"`
	Value string `json:"value"`
}

type ToolPreviewDiff struct {
	Before string `json:"before"`
	After  string `json:"after"`
	Format string `json:"format,omitempty"`
}

type ToolPreviewLink struct {
	Label string `json:"label"`
	URL   string `json:"url"`
}

type ToolPreview struct {
	Summary string             `json:"summary"`
	Impact  string             `json:"impact,omitempty"`
	Fields  []ToolPreviewField `json:"fields,omitempty"`
	Diff    *ToolPreviewDiff   `json:"diff,omitempty"`
	Links   []ToolPreviewLink  `json:"links,omitempty"`
}

type PendingItem struct {
	PendingID string         `json:"pendingId"`
	Kind      string         `json:"kind"`
	Tool      string         `json:"tool"`
	Args      map[string]any `json:"args"`
	Reason    string         `json:"reason"`
	Preview   *ToolPreview   `json:"preview,omitempty"`
}

type Client struct {
	BaseURL    string
	APIKey     string
	Tenant     string
	HTTPClient *http.Client
}

func NewClient(baseURL, apiKey string) *Client {
	return &Client{
		BaseURL:    strings.TrimRight(baseURL, "/"),
		APIKey:     apiKey,
		HTTPClient: &http.Client{Timeout: 30 * time.Second},
	}
}

// VerifySignature checks both X-LoopEngine-Signature ("t=<unix>,v1=<hex>") and
// X-Actauth-Signature ("sha256=<hex>") in constant time.
func VerifySignature(rawBody []byte, header, secret string, toleranceSeconds int64) bool {
	if header == "" || secret == "" {
		return false
	}
	header = strings.TrimSpace(header)
	if strings.Contains(header, "v1=") {
		parts := map[string]string{}
		for _, piece := range strings.Split(header, ",") {
			if k, v, ok := strings.Cut(piece, "="); ok {
				parts[strings.TrimSpace(k)] = strings.TrimSpace(v)
			}
		}
		tsStr, sig := parts["t"], parts["v1"]
		ts, err := strconv.ParseInt(tsStr, 10, 64)
		if err != nil || sig == "" {
			return false
		}
		if toleranceSeconds > 0 && int64(math.Abs(float64(time.Now().Unix()-ts))) > toleranceSeconds {
			return false
		}
		mac := hmac.New(sha256.New, []byte(secret))
		mac.Write([]byte(tsStr + "."))
		mac.Write(rawBody)
		expected := hex.EncodeToString(mac.Sum(nil))
		return hmac.Equal([]byte(expected), []byte(sig))
	}

	provided := strings.TrimPrefix(header, "sha256=")
	mac := hmac.New(sha256.New, []byte(secret))
	mac.Write(rawBody)
	expected := hex.EncodeToString(mac.Sum(nil))
	return hmac.Equal([]byte(expected), []byte(strings.TrimSpace(provided)))
}

func (c *Client) RunWorkflow(ctx context.Context, agent, workflowID string, body map[string]any) (map[string]any, error) {
	path := fmt.Sprintf("/agents/%s/workflows/%s/run", url.PathEscape(agent), url.PathEscape(workflowID))
	return c.doJSON(ctx, http.MethodPost, path, body)
}

func (c *Client) ResolveApproval(ctx context.Context, pendingID, decision string, editedArgs map[string]any, by string) (map[string]any, error) {
	payload := map[string]any{"decision": decision}
	if editedArgs != nil {
		payload["editedArgs"] = editedArgs
	}
	if by != "" {
		payload["by"] = by
	}
	return c.doJSON(ctx, http.MethodPost, "/pending-approvals/"+url.PathEscape(pendingID)+"/resolve", payload)
}

func (c *Client) SubmitFeedback(ctx context.Context, agent, runID, verdict, finalText, by string) (map[string]any, error) {
	payload := map[string]any{"source": "api"}
	if verdict != "" {
		payload["verdict"] = verdict
	}
	if finalText != "" {
		payload["final"] = finalText
	}
	if by != "" {
		payload["by"] = by
	}
	path := fmt.Sprintf("/agents/%s/runs/%s/feedback", url.PathEscape(agent), url.PathEscape(runID))
	return c.doJSON(ctx, http.MethodPost, path, payload)
}

func (c *Client) doJSON(ctx context.Context, method, path string, payload any) (map[string]any, error) {
	var body io.Reader
	if payload != nil {
		b, err := json.Marshal(payload)
		if err != nil {
			return nil, err
		}
		body = bytes.NewReader(b)
	}
	req, err := http.NewRequestWithContext(ctx, method, c.BaseURL+path, body)
	if err != nil {
		return nil, err
	}
	req.Header.Set("Accept", "application/json")
	if payload != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	if c.APIKey != "" {
		req.Header.Set("Authorization", "Bearer "+c.APIKey)
	}
	if c.Tenant != "" {
		req.Header.Set("X-Tenant-Id", c.Tenant)
	}
	resp, err := c.HTTPClient.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	raw, _ := io.ReadAll(resp.Body)
	var out map[string]any
	_ = json.Unmarshal(raw, &out)
	if resp.StatusCode >= 400 {
		return out, fmt.Errorf("loopengine HTTP %d: %s", resp.StatusCode, string(raw))
	}
	return out, nil
}
