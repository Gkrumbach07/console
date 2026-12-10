//go:build compat

package compat

import (
	"bytes"
	"net/http"
	"reflect"
	"strings"
	"testing"
)

// This file covers workspace secrets (OpenShell RFC 0024) against a real
// gateway:
//
//	scope      a secret is created in the workspace the route names and is
//	           listed there and nowhere else                               TestSecretsAreWorkspaceScoped
//	value      no answer ever carries a secret's value                      (every test)
//	update     an update changes what it names and leaves the rest, labels
//	           replace the whole set, and a stale version is refused        TestSecretUpdateMerges
//	use        a secret without refresh use is reveal-only, one with it
//	           keeps the endpoints as the gateway normalized them, and an
//	           endpoint the gateway does not take is refused                TestSecretRefreshUse
//
// Gateways before workspace secrets do not have the calls, and a gateway that
// has them serves them only once its operator sets enable_workspace_secrets.
// The compat gateway of a branch whose pinned release has no secrets cannot
// set that key (a gateway refuses a config key it does not know), so there
// these tests skip and say why.

type secretDTO struct {
	Metadata struct {
		Labels          map[string]string `json:"labels"`
		Name            string            `json:"name"`
		Workspace       string            `json:"workspace"`
		ResourceVersion uint64            `json:"resourceVersion"`
	} `json:"metadata"`
	RefreshUse *struct {
		AllowedEndpoints []string `json:"allowedEndpoints"`
	} `json:"refreshUse"`
	Description      string `json:"description"`
	ValueUpdatedAtMs int64  `json:"valueUpdatedAtMs"`
}

func secretsPath(workspace string) string {
	return "/api/v1/workspaces/" + workspace + "/secrets"
}

// The value every test stores. No answer may contain it.
const secretValue = "c0mpat-secret-value"

// newSecret creates a secret, or skips the test when this gateway does not
// serve workspace secrets.
func newSecret(t *testing.T, workspace string, body map[string]any) secretDTO {
	t.Helper()
	if _, ok := body["value"]; !ok {
		body["value"] = secretValue
	}
	status, raw, err := do(http.MethodPost, secretsPath(workspace), body)
	if err != nil {
		t.Fatalf("create secret: %v", err)
	}
	if status == http.StatusNotImplemented {
		t.Skipf("this gateway has no workspace secrets: %s", truncate(raw))
	}
	if status == http.StatusConflict && bytes.Contains(raw, []byte("enable_workspace_secrets")) {
		t.Skipf("workspace secrets are switched off on this gateway: %s", truncate(raw))
	}
	if status != http.StatusCreated {
		t.Fatalf("create secret = %d, want 201: %s", status, truncate(raw))
	}
	noValue(t, "create", raw)
	var out secretDTO
	mustDecode(t, raw, &out)
	name := out.Metadata.Name
	t.Cleanup(func() { _, _, _ = do(http.MethodDelete, secretsPath(workspace)+"/"+name, nil) })
	return out
}

func noValue(t *testing.T, what string, raw []byte) {
	t.Helper()
	if bytes.Contains(raw, []byte(secretValue)) {
		t.Errorf("%s: the answer carries the secret's value: %s", what, truncate(raw))
	}
}

func listSecretNames(t *testing.T, workspace string) []string {
	t.Helper()
	raw := mustRaw(t, http.MethodGet, secretsPath(workspace), nil, http.StatusOK)
	noValue(t, "list", raw)
	var secrets []secretDTO
	mustDecode(t, raw, &secrets)
	names := make([]string, 0, len(secrets))
	for _, s := range secrets {
		names = append(names, s.Metadata.Name)
	}
	return names
}

// TestSecretsAreWorkspaceScoped creates a secret in a workspace that is not
// `default`. A request whose workspace the gateway drops would put it in
// `default` and still answer 201 (hard fact 18), so the test reads both.
func TestSecretsAreWorkspaceScoped(t *testing.T) {
	ws := newWorkspace(t)
	name := randName("sc")
	created := newSecret(t, ws, map[string]any{"name": name})
	if created.Metadata.Workspace != ws {
		t.Errorf("created in workspace %q, want %q", created.Metadata.Workspace, ws)
	}

	if names := listSecretNames(t, ws); !reflect.DeepEqual(names, []string{name}) {
		t.Errorf("secrets of %s = %v, want [%s]", ws, names, name)
	}
	for _, other := range listSecretNames(t, "default") {
		if other == name {
			t.Errorf("the secret created in %s is listed in default", ws)
		}
	}

	raw := mustRaw(t, http.MethodGet, secretsPath(ws)+"/"+name, nil, http.StatusOK)
	noValue(t, "get", raw)
	wantError(t, http.MethodGet, secretsPath("default")+"/"+name, nil, http.StatusNotFound, "not_found")

	// A workspace that holds a secret is not deleted.
	status, raw, err := do(http.MethodDelete, "/api/v1/workspaces/"+ws, nil)
	if err != nil {
		t.Fatalf("delete workspace: %v", err)
	}
	if status != http.StatusConflict || !bytes.Contains(raw, []byte("secret")) {
		t.Errorf("deleting a workspace with a secret = %d %s, want 409 naming the secret", status, truncate(raw))
	}

	var deleted struct {
		Outcome string `json:"outcome"`
		Deleted bool   `json:"deleted"`
	}
	mustJSON(t, http.MethodDelete, secretsPath(ws)+"/"+name, nil, &deleted, http.StatusOK)
	if !deleted.Deleted || deleted.Outcome != "completed" {
		t.Errorf("delete = %+v, want completed", deleted)
	}
	if names := listSecretNames(t, ws); len(names) != 0 {
		t.Errorf("secrets of %s after the delete = %v, want none", ws, names)
	}
}

// TestSecretUpdateMerges is the Edit secret form: it sends what changed.
func TestSecretUpdateMerges(t *testing.T) {
	ws := newWorkspace(t)
	name := randName("sc")
	path := secretsPath(ws) + "/" + name
	created := newSecret(t, ws, map[string]any{
		"name":        name,
		"description": "first",
		"labels":      map[string]string{"team": "platform", "env": "test"},
	})

	read := func(t *testing.T) secretDTO {
		t.Helper()
		raw := mustRaw(t, http.MethodGet, path, nil, http.StatusOK)
		noValue(t, "get", raw)
		var out secretDTO
		mustDecode(t, raw, &out)
		return out
	}

	// A description alone: the labels and the value stay.
	var updated secretDTO
	mustJSON(t, http.MethodPatch, path, map[string]any{
		"description":             "second",
		"expectedResourceVersion": created.Metadata.ResourceVersion,
	}, &updated, http.StatusOK)
	got := read(t)
	if got.Description != "second" {
		t.Errorf("description = %q, want second", got.Description)
	}
	if !reflect.DeepEqual(got.Metadata.Labels, map[string]string{"team": "platform", "env": "test"}) {
		t.Errorf("labels after a description-only update = %v, want them unchanged", got.Metadata.Labels)
	}
	if got.ValueUpdatedAtMs != created.ValueUpdatedAtMs {
		t.Errorf("valueUpdatedAtMs moved from %d to %d on an update that sent no value", created.ValueUpdatedAtMs, got.ValueUpdatedAtMs)
	}

	// The version the form read is now stale: the gateway refuses.
	wantError(t, http.MethodPatch, path, map[string]any{
		"description":             "third",
		"expectedResourceVersion": created.Metadata.ResourceVersion,
	}, http.StatusConflict, "conflict")

	// Labels replace the whole set.
	mustJSON(t, http.MethodPatch, path, map[string]any{"labels": map[string]string{"team": "data"}}, nil, http.StatusOK)
	if got := read(t); !reflect.DeepEqual(got.Metadata.Labels, map[string]string{"team": "data"}) {
		t.Errorf("labels = %v, want only team=data", got.Metadata.Labels)
	}
	// And an empty set removes them all.
	mustJSON(t, http.MethodPatch, path, map[string]any{"labels": map[string]string{}}, nil, http.StatusOK)
	if got := read(t); len(got.Metadata.Labels) != 0 {
		t.Errorf("labels = %v, want none", got.Metadata.Labels)
	}

	// A new value is written, and is in no answer.
	const rotated = "r0tated-" + secretValue
	raw := mustRaw(t, http.MethodPatch, path, map[string]any{"value": rotated}, http.StatusOK)
	if bytes.Contains(raw, []byte(rotated)) {
		t.Errorf("update: the answer carries the new value: %s", truncate(raw))
	}
	if got := read(t); got.Description != "second" {
		t.Errorf("description after a value-only update = %q, want second", got.Description)
	}
	// The BFF refuses an empty value before the gateway sees it.
	wantError(t, http.MethodPatch, path, map[string]any{"value": ""}, http.StatusBadRequest, "invalid_secret")
}

// TestSecretRefreshUse is the choice the Create secret form makes explicit.
func TestSecretRefreshUse(t *testing.T) {
	ws := newWorkspace(t)

	revealOnly := newSecret(t, ws, map[string]any{"name": randName("sc")})
	if revealOnly.RefreshUse != nil {
		t.Errorf("a secret created without refreshUse has %+v", revealOnly.RefreshUse)
	}

	// The gateway stores each endpoint normalized: scheme and host in lower
	// case, no default port. The form compares in that form.
	forRefresh := newSecret(t, ws, map[string]any{
		"name":       randName("sc"),
		"refreshUse": map[string]any{"allowedEndpoints": []string{"HTTPS://Login.Example.COM:443/oauth2/token"}},
	})
	if forRefresh.RefreshUse == nil ||
		!reflect.DeepEqual(forRefresh.RefreshUse.AllowedEndpoints, []string{"https://login.example.com/oauth2/token"}) {
		t.Errorf("refreshUse = %+v, want the endpoint normalized", forRefresh.RefreshUse)
	}

	for what, endpoints := range map[string][]string{
		"no endpoint":         {},
		"http, not loopback":  {"http://login.example.com/token"},
		"a query":             {"https://login.example.com/token?tenant=a"},
		"user information":    {"https://user:pass@login.example.com/token"},
		"not an absolute URL": {"/oauth2/token"},
	} {
		status, raw, err := do(http.MethodPost, secretsPath(ws), map[string]any{
			"name": randName("sc"), "value": secretValue,
			"refreshUse": map[string]any{"allowedEndpoints": endpoints},
		})
		if err != nil {
			t.Fatalf("%s: %v", what, err)
		}
		if status != http.StatusBadRequest || !strings.Contains(string(raw), "invalid_argument") {
			t.Errorf("%s: create = %d %s, want 400 invalid_argument", what, status, truncate(raw))
		}
	}
}
