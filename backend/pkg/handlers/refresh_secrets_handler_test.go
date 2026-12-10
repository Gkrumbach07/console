package handlers

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"reflect"
	"strings"
	"testing"

	"github.com/go-chi/chi/v5"

	openshell "github.com/ai-openshell/sdk-go/openshell/v1"

	"github.com/ai-openshell/console/backend/pkg/services"
)

// A material key a workspace secret supplies travels as the request names it:
// in materialSecrets and in secretMaterialKeys, both written by the UI. The
// gateway wants it in both, and refuses a key that is also in material, so
// the handler adds it to neither and moves nothing.
func TestConfigureProviderRefreshWithWorkspaceSecrets(t *testing.T) {
	sdk := &mockSDK{}
	var got *openshell.RefreshConfig
	sdk.providers.refresh.configureFn = func(_ context.Context, _ string, config *openshell.RefreshConfig) (*openshell.RefreshStatus, error) {
		got = config
		return &openshell.RefreshStatus{
			CredentialKey:   config.CredentialKey,
			Strategy:        config.Strategy,
			Status:          "active",
			MaterialSecrets: config.MaterialSecrets,
		}, nil
	}
	handler := NewProvidersHandler(services.NewProviderService(sdk.Providers()))
	r := chi.NewRouter()
	r.Post("/workspaces/{workspace}/providers/{name}/refresh", handler.ConfigureProviderRefresh)

	body := `{"credentialKey":"ACME_ACCESS_TOKEN","strategy":"oauth2-client-credentials",` +
		`"material":{"client_id":"acme-client"},` +
		`"materialSecrets":{"client_secret":"acme-oauth-client"},` +
		`"secretMaterialKeys":["client_secret"]}`
	req := httptest.NewRequest(http.MethodPost, "/workspaces/team-a/providers/acme-api/refresh", strings.NewReader(body))
	w := httptest.NewRecorder()
	r.ServeHTTP(w, req)

	if w.Code != http.StatusOK {
		t.Fatalf("status = %d, want 200; body: %s", w.Code, w.Body.String())
	}
	want := &openshell.RefreshConfig{
		Provider:           "acme-api",
		CredentialKey:      "ACME_ACCESS_TOKEN",
		Strategy:           openshell.RefreshStrategyOAuth2ClientCredentials,
		Material:           map[string]string{"client_id": "acme-client"},
		MaterialSecrets:    map[string]string{"client_secret": "acme-oauth-client"},
		SecretMaterialKeys: []string{"client_secret"},
	}
	if !reflect.DeepEqual(got, want) {
		t.Errorf("sent %+v\nwant %+v", got, want)
	}

	// The status says which secret supplies which material: names only.
	var status struct {
		MaterialSecrets map[string]string `json:"materialSecrets"`
	}
	if err := json.Unmarshal(w.Body.Bytes(), &status); err != nil {
		t.Fatalf("unmarshal: %v", err)
	}
	if !reflect.DeepEqual(status.MaterialSecrets, map[string]string{"client_secret": "acme-oauth-client"}) {
		t.Errorf("materialSecrets = %v", status.MaterialSecrets)
	}
}

// A refresh that references no secret has no materialSecrets in its status,
// as before workspace secrets.
func TestRefreshStatusWithoutWorkspaceSecrets(t *testing.T) {
	sdk := &mockSDK{}
	sdk.providers.refresh.getStatusFn = func(context.Context, string, string, string) ([]*openshell.RefreshStatus, error) {
		return []*openshell.RefreshStatus{{CredentialKey: "API_KEY", Status: "active"}}, nil
	}
	handler := NewProvidersHandler(services.NewProviderService(sdk.Providers()))
	r := chi.NewRouter()
	r.Get("/workspaces/{workspace}/providers/{name}/refresh-status", handler.GetProviderRefreshStatus)

	w := httptest.NewRecorder()
	r.ServeHTTP(w, httptest.NewRequest(http.MethodGet, "/workspaces/default/providers/p/refresh-status", nil))
	if strings.Contains(w.Body.String(), "materialSecrets") {
		t.Errorf("body = %s, want no materialSecrets", w.Body.String())
	}
}

func TestInlineProviderRefreshSecrets(t *testing.T) {
	inlineRouter := func(sdk *mockSDK) http.Handler {
		handler := NewProvidersHandler(services.NewProviderService(sdk.Providers()))
		r := chi.NewRouter()
		r.Post("/workspaces/{workspace}/providers/{name}/refresh/{credentialKey}/inline-secrets", handler.InlineProviderRefreshSecrets)
		// Beside the route it must not be mistaken for.
		r.Post("/workspaces/{workspace}/providers/{name}/refresh/rotate", handler.RotateProviderCredential)
		return r
	}

	t.Run("names the workspace, the provider and the credential", func(t *testing.T) {
		sdk := &mockSDK{}
		var got string
		sdk.providers.refresh.inlineFn = func(_ context.Context, workspace, provider, credentialKey string) (*openshell.RefreshStatus, error) {
			got = workspace + "/" + provider + "/" + credentialKey
			// The references are gone from the status afterwards.
			return &openshell.RefreshStatus{CredentialKey: credentialKey, Status: "active"}, nil
		}
		w := httptest.NewRecorder()
		inlineRouter(sdk).ServeHTTP(w, httptest.NewRequest(http.MethodPost,
			"/workspaces/team-a/providers/acme-api/refresh/ACME_ACCESS_TOKEN/inline-secrets", nil))

		if w.Code != http.StatusOK {
			t.Fatalf("status = %d, want 200; body: %s", w.Code, w.Body.String())
		}
		if got != "team-a/acme-api/ACME_ACCESS_TOKEN" {
			t.Errorf("inlined %q", got)
		}
		if strings.Contains(w.Body.String(), "materialSecrets") {
			t.Errorf("body = %s, want no references left", w.Body.String())
		}
	})

	t.Run("relays the gateway's refusal", func(t *testing.T) {
		sdk := &mockSDK{}
		sdk.providers.refresh.inlineFn = func(context.Context, string, string, string) (*openshell.RefreshStatus, error) {
			return nil, &openshell.StatusError{Code: openshell.ErrorNotFound, Message: "provider refresh not found"}
		}
		w := httptest.NewRecorder()
		inlineRouter(sdk).ServeHTTP(w, httptest.NewRequest(http.MethodPost,
			"/workspaces/team-a/providers/acme-api/refresh/NOPE/inline-secrets", nil))
		if w.Code != http.StatusNotFound {
			t.Errorf("status = %d, want 404; body: %s", w.Code, w.Body.String())
		}
	})
}
