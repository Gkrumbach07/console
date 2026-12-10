package handlers

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"reflect"
	"strings"
	"testing"
	"time"

	"github.com/go-chi/chi/v5"

	openshell "github.com/ai-openshell/sdk-go/openshell/v1"

	"github.com/ai-openshell/console/backend/pkg/services"
)

// secretsRouter serves the secret routes of pkg/server/app.go from the mock.
func secretsRouter(sdk *mockSDK) http.Handler {
	handler := NewSecretsHandler(services.NewSecretService(sdk.Secrets()))
	r := chi.NewRouter()
	r.Get("/workspaces/{workspace}/secrets", handler.ListSecrets)
	r.Post("/workspaces/{workspace}/secrets", handler.CreateSecret)
	r.Get("/workspaces/{workspace}/secrets/{name}", handler.GetSecret)
	r.Patch("/workspaces/{workspace}/secrets/{name}", handler.UpdateSecret)
	r.Delete("/workspaces/{workspace}/secrets/{name}", handler.DeleteSecret)
	return r
}

func serveSecrets(sdk *mockSDK, method, path, body string) *httptest.ResponseRecorder {
	req := httptest.NewRequest(method, path, strings.NewReader(body))
	req.Header.Set("Content-Type", "application/json")
	w := httptest.NewRecorder()
	secretsRouter(sdk).ServeHTTP(w, req)
	return w
}

func errorCode(t *testing.T, w *httptest.ResponseRecorder) string {
	t.Helper()
	var body struct {
		Code string `json:"code"`
	}
	if err := json.Unmarshal(w.Body.Bytes(), &body); err != nil {
		t.Fatalf("unmarshal error body %q: %v", w.Body.String(), err)
	}
	return body.Code
}

func TestListSecrets(t *testing.T) {
	deleting := time.UnixMilli(1700000300000)
	sdk := &mockSDK{}
	var gotWorkspace string
	var gotOpts []openshell.ListOptions
	sdk.secrets.listFn = func(_ context.Context, workspace string, opts ...openshell.ListOptions) ([]*openshell.Secret, error) {
		gotWorkspace, gotOpts = workspace, opts
		return []*openshell.Secret{
			{
				ID: "sec-1", Name: "acme-oauth-client", Workspace: "team-a",
				Labels:          map[string]string{"team": "platform"},
				CreatedAt:       time.UnixMilli(1700000000000),
				ResourceVersion: 4,
				Description:     "Shared client secret",
				RefreshUse:      &openshell.SecretRefreshUse{AllowedEndpoints: []string{"https://login.acme.example/oauth2/token"}},
				ValueUpdatedAt:  time.UnixMilli(1700000200000),
			},
			{ID: "sec-2", Name: "break-glass", Workspace: "team-a", DeletionTimestamp: &deleting},
		}, nil
	}

	w := serveSecrets(sdk, http.MethodGet, "/workspaces/team-a/secrets?labelSelector=team%3Dplatform", "")
	if w.Code != http.StatusOK {
		t.Fatalf("status = %d, want 200; body: %s", w.Code, w.Body.String())
	}
	if gotWorkspace != "team-a" {
		t.Errorf("workspace = %q, want team-a", gotWorkspace)
	}
	if len(gotOpts) != 1 || gotOpts[0].LabelSelector != "team=platform" {
		t.Errorf("list options = %+v, want the label selector", gotOpts)
	}

	var body []map[string]any
	if err := json.Unmarshal(w.Body.Bytes(), &body); err != nil {
		t.Fatalf("unmarshal: %v", err)
	}
	want := []map[string]any{
		{
			"metadata": map[string]any{
				"id": "sec-1", "name": "acme-oauth-client", "workspace": "team-a",
				"labels":      map[string]any{"team": "platform"},
				"createdAtMs": float64(1700000000000), "resourceVersion": float64(4),
			},
			"description":      "Shared client secret",
			"refreshUse":       map[string]any{"allowedEndpoints": []any{"https://login.acme.example/oauth2/token"}},
			"valueUpdatedAtMs": float64(1700000200000),
		},
		// A reveal-only secret has no refreshUse at all, and one whose
		// deletion has not finished says so.
		{
			"metadata": map[string]any{
				"id": "sec-2", "name": "break-glass", "workspace": "team-a",
				"createdAtMs": float64(0), "resourceVersion": float64(0),
				"deletionTimestampMs": float64(1700000300000),
			},
		},
	}
	if !reflect.DeepEqual(body, want) {
		t.Errorf("body = %v\nwant   %v", body, want)
	}
}

// An empty workspace is an empty array, not null: the UI counts it.
func TestListSecretsEmpty(t *testing.T) {
	w := serveSecrets(&mockSDK{}, http.MethodGet, "/workspaces/default/secrets", "")
	if got := strings.TrimSpace(w.Body.String()); got != "[]" {
		t.Errorf("body = %s, want []", got)
	}
}

// A gateway from before workspace secrets does not have the call, and one
// with them switched off refuses to create. Neither is an internal error: the
// UI tells them from a failure by the status.
func TestSecretsOnAGatewayWithoutThem(t *testing.T) {
	sdk := &mockSDK{}
	sdk.secrets.listFn = func(context.Context, string, ...openshell.ListOptions) ([]*openshell.Secret, error) {
		return nil, &openshell.StatusError{Code: openshell.ErrorUnimplemented, Message: "unknown method ListSecrets"}
	}
	sdk.secrets.createFn = func(context.Context, string, *openshell.SecretCreate) (*openshell.Secret, error) {
		return nil, &openshell.StatusError{
			Code:    openshell.ErrorConflict,
			Message: "workspace secrets are not enabled; set enable_workspace_secrets after every gateway supports them",
		}
	}

	list := serveSecrets(sdk, http.MethodGet, "/workspaces/default/secrets", "")
	if list.Code != http.StatusNotImplemented || errorCode(t, list) != "not_implemented" {
		t.Errorf("list = %d %s, want 501 not_implemented", list.Code, list.Body.String())
	}
	create := serveSecrets(sdk, http.MethodPost, "/workspaces/default/secrets", `{"name":"acme","value":"s3cret"}`)
	if create.Code != http.StatusConflict {
		t.Errorf("create = %d, want 409; body: %s", create.Code, create.Body.String())
	}
	if !strings.Contains(create.Body.String(), "enable_workspace_secrets") {
		t.Errorf("create body = %s, want the gateway's own message", create.Body.String())
	}
}

func TestCreateSecret(t *testing.T) {
	tests := []struct {
		want       *openshell.SecretCreate
		name       string
		body       string
		wantCode   string
		wantStatus int
	}{
		{
			name: "refresh material",
			body: `{"name":"acme","description":"Shared","value":"s3cret","refreshUse":{"allowedEndpoints":["https://login.acme.example/token"]},"labels":{"team":"platform"}}`,
			want: &openshell.SecretCreate{
				Name: "acme", Description: "Shared", Value: "s3cret",
				RefreshUse: &openshell.SecretRefreshUse{AllowedEndpoints: []string{"https://login.acme.example/token"}},
				Labels:     map[string]string{"team": "platform"},
			},
			wantStatus: http.StatusCreated,
		},
		{
			// No refreshUse is a reveal-only secret, which is a choice.
			name:       "reveal only",
			body:       `{"name":"break-glass","value":"s3cret"}`,
			want:       &openshell.SecretCreate{Name: "break-glass", Value: "s3cret"},
			wantStatus: http.StatusCreated,
		},
		{
			// An empty refreshUse is not that choice. It goes to the gateway,
			// which refuses it, and is not turned into a reveal-only secret.
			name: "empty refresh use is sent as it is",
			body: `{"name":"acme","value":"s3cret","refreshUse":{"allowedEndpoints":[]}}`,
			want: &openshell.SecretCreate{
				Name: "acme", Value: "s3cret",
				RefreshUse: &openshell.SecretRefreshUse{AllowedEndpoints: []string{}},
			},
			wantStatus: http.StatusCreated,
		},
		{
			name:       "name is not a DNS label",
			body:       `{"name":"Acme_Client","value":"s3cret"}`,
			wantStatus: http.StatusBadRequest,
			wantCode:   "invalid_name",
		},
		{
			name:       "no value",
			body:       `{"name":"acme"}`,
			wantStatus: http.StatusBadRequest,
			wantCode:   "invalid_secret",
		},
		{
			name:       "unknown field",
			body:       `{"name":"acme","value":"s3cret","reveal":true}`,
			wantStatus: http.StatusBadRequest,
			wantCode:   "invalid_body",
		},
	}
	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			sdk := &mockSDK{}
			var got *openshell.SecretCreate
			var gotWorkspace string
			sdk.secrets.createFn = func(_ context.Context, workspace string, secret *openshell.SecretCreate) (*openshell.Secret, error) {
				got, gotWorkspace = secret, workspace
				return &openshell.Secret{Name: secret.Name, Workspace: workspace}, nil
			}

			w := serveSecrets(sdk, http.MethodPost, "/workspaces/team-a/secrets", tc.body)
			if w.Code != tc.wantStatus {
				t.Fatalf("status = %d, want %d; body: %s", w.Code, tc.wantStatus, w.Body.String())
			}
			if tc.wantCode != "" {
				if code := errorCode(t, w); code != tc.wantCode {
					t.Errorf("code = %q, want %q", code, tc.wantCode)
				}
				if got != nil {
					t.Errorf("the gateway was called with %+v for a request that was refused", got)
				}
				return
			}
			if gotWorkspace != "team-a" {
				t.Errorf("workspace = %q, want team-a", gotWorkspace)
			}
			if !reflect.DeepEqual(got, tc.want) {
				t.Errorf("sent %+v\nwant %+v", got, tc.want)
			}
			// The value went to the gateway and is not in the answer.
			if strings.Contains(w.Body.String(), "s3cret") {
				t.Errorf("the response carries the value: %s", w.Body.String())
			}
		})
	}
}

// The gateway merges an update: what is absent is left as it is. So the
// handler sends what the request names and nothing else.
func TestUpdateSecret(t *testing.T) {
	str := func(s string) *string { return &s }
	tests := []struct {
		want       *openshell.SecretUpdate
		name       string
		body       string
		wantCode   string
		wantStatus int
	}{
		{
			name:       "a new value only",
			body:       `{"value":"rotated","expectedResourceVersion":7}`,
			want:       &openshell.SecretUpdate{Value: str("rotated"), ExpectedResourceVersion: 7},
			wantStatus: http.StatusOK,
		},
		{
			name:       "a description only, and no value",
			body:       `{"description":"Rotated in May"}`,
			want:       &openshell.SecretUpdate{Description: str("Rotated in May")},
			wantStatus: http.StatusOK,
		},
		{
			// A description that is present and empty clears it.
			name:       "an empty description is sent",
			body:       `{"description":""}`,
			want:       &openshell.SecretUpdate{Description: str("")},
			wantStatus: http.StatusOK,
		},
		{
			name:       "labels replace the set",
			body:       `{"labels":{"team":"platform"}}`,
			want:       &openshell.SecretUpdate{Labels: &openshell.SecretLabels{Labels: map[string]string{"team": "platform"}}},
			wantStatus: http.StatusOK,
		},
		{
			// Empty labels remove them all. That is not "no labels field".
			name:       "empty labels remove them all",
			body:       `{"labels":{}}`,
			want:       &openshell.SecretUpdate{Labels: &openshell.SecretLabels{Labels: map[string]string{}}},
			wantStatus: http.StatusOK,
		},
		{
			// A blank field is not a request to clear the secret.
			name:       "an empty value is refused",
			body:       `{"value":""}`,
			wantStatus: http.StatusBadRequest,
			wantCode:   "invalid_secret",
		},
		{
			// What a secret may be used for is fixed when it is created.
			name:       "refresh use cannot be sent",
			body:       `{"refreshUse":{"allowedEndpoints":["https://x.example/token"]}}`,
			wantStatus: http.StatusBadRequest,
			wantCode:   "invalid_body",
		},
	}
	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			sdk := &mockSDK{}
			var got *openshell.SecretUpdate
			var gotName string
			sdk.secrets.updateFn = func(_ context.Context, workspace, name string, update *openshell.SecretUpdate) (*openshell.Secret, error) {
				got, gotName = update, workspace+"/"+name
				return &openshell.Secret{Name: name, Workspace: workspace}, nil
			}

			w := serveSecrets(sdk, http.MethodPatch, "/workspaces/team-a/secrets/acme", tc.body)
			if w.Code != tc.wantStatus {
				t.Fatalf("status = %d, want %d; body: %s", w.Code, tc.wantStatus, w.Body.String())
			}
			if tc.wantCode != "" {
				if code := errorCode(t, w); code != tc.wantCode {
					t.Errorf("code = %q, want %q", code, tc.wantCode)
				}
				if got != nil {
					t.Errorf("the gateway was called with %+v for a request that was refused", got)
				}
				return
			}
			if gotName != "team-a/acme" {
				t.Errorf("updated %q, want team-a/acme", gotName)
			}
			if !reflect.DeepEqual(got, tc.want) {
				t.Errorf("sent %+v\nwant %+v", got, tc.want)
			}
			if strings.Contains(w.Body.String(), "rotated") {
				t.Errorf("the response carries the value: %s", w.Body.String())
			}
		})
	}
}

// Someone else wrote the secret since it was read: the gateway refuses, and
// that is a conflict to show, not an error of the server.
func TestUpdateSecretStaleVersion(t *testing.T) {
	sdk := &mockSDK{}
	sdk.secrets.updateFn = func(context.Context, string, string, *openshell.SecretUpdate) (*openshell.Secret, error) {
		return nil, &openshell.StatusError{Code: openshell.ErrorConflict, Message: "secret was concurrently modified; retry the update"}
	}
	w := serveSecrets(sdk, http.MethodPatch, "/workspaces/default/secrets/acme", `{"description":"x","expectedResourceVersion":1}`)
	if w.Code != http.StatusConflict || errorCode(t, w) != "conflict" {
		t.Errorf("got %d %s, want 409 conflict", w.Code, w.Body.String())
	}
}

func TestGetSecret(t *testing.T) {
	sdk := &mockSDK{}
	sdk.secrets.getFn = func(_ context.Context, workspace, name string) (*openshell.Secret, error) {
		if name != "acme" {
			return nil, &openshell.StatusError{Code: openshell.ErrorNotFound, Message: "secret not found"}
		}
		return &openshell.Secret{Name: name, Workspace: workspace, Description: "Shared"}, nil
	}

	found := serveSecrets(sdk, http.MethodGet, "/workspaces/team-a/secrets/acme", "")
	if found.Code != http.StatusOK || !strings.Contains(found.Body.String(), `"description":"Shared"`) {
		t.Errorf("got %d %s", found.Code, found.Body.String())
	}
	missing := serveSecrets(sdk, http.MethodGet, "/workspaces/team-a/secrets/nope", "")
	if missing.Code != http.StatusNotFound {
		t.Errorf("missing secret = %d, want 404", missing.Code)
	}
}

func TestDeleteSecret(t *testing.T) {
	t.Run("deleted", func(t *testing.T) {
		sdk := &mockSDK{}
		var gotName string
		sdk.secrets.deleteFn = func(_ context.Context, workspace, name string) (*openshell.DeletionResult, error) {
			gotName = workspace + "/" + name
			return mockDeletionResult(true), nil
		}
		w := serveSecrets(sdk, http.MethodDelete, "/workspaces/team-a/secrets/acme", "")
		if w.Code != http.StatusOK {
			t.Fatalf("status = %d, want 200; body: %s", w.Code, w.Body.String())
		}
		if gotName != "team-a/acme" {
			t.Errorf("deleted %q, want team-a/acme", gotName)
		}
		var body struct {
			Outcome string `json:"outcome"`
			Deleted bool   `json:"deleted"`
		}
		if err := json.Unmarshal(w.Body.Bytes(), &body); err != nil {
			t.Fatalf("unmarshal: %v", err)
		}
		if !body.Deleted || body.Outcome != "completed" {
			t.Errorf("body = %+v, want deleted and completed", body)
		}
	})

	// The gateway refuses while a provider's refresh references the secret
	// and names the references. Its message is what the dialog shows.
	t.Run("still referenced", func(t *testing.T) {
		sdk := &mockSDK{}
		sdk.secrets.deleteFn = func(context.Context, string, string) (*openshell.DeletionResult, error) {
			return nil, &openshell.StatusError{
				Code:    openshell.ErrorConflict,
				Message: "secret 'acme' is referenced by provider refresh configuration: acme-api/ACME_ACCESS_TOKEN",
			}
		}
		w := serveSecrets(sdk, http.MethodDelete, "/workspaces/team-a/secrets/acme", "")
		if w.Code != http.StatusConflict {
			t.Fatalf("status = %d, want 409; body: %s", w.Code, w.Body.String())
		}
		if !strings.Contains(w.Body.String(), "acme-api/ACME_ACCESS_TOKEN") {
			t.Errorf("body = %s, want the references the gateway named", w.Body.String())
		}
	})
}
