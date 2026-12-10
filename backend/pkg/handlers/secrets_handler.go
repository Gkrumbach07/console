package handlers

import (
	"net/http"

	openshell "github.com/ai-openshell/sdk-go/openshell/v1"

	"github.com/ai-openshell/console/backend/pkg/apiutils"
	"github.com/ai-openshell/console/backend/pkg/models"
	"github.com/ai-openshell/console/backend/pkg/services"
)

// SecretsHandler serves workspace secrets (OpenShell RFC 0024): named values
// in a workspace that a provider's refresh configuration can draw on. The
// gateway never returns a secret's value, and neither does anything here: a
// value travels from the browser to the gateway and never back.
//
// There is no route for RevealSecret. The gateway answers it for operators
// with an mTLS certificate only, never for a signed-in user, and a value it
// returned would be a secret in the browser.
type SecretsHandler struct {
	svc services.SecretServiceInterface
}

func NewSecretsHandler(svc services.SecretServiceInterface) *SecretsHandler {
	return &SecretsHandler{svc: svc}
}

// SecretRefreshUseBody mirrors openshell.v1.SecretRefreshUse.
type SecretRefreshUseBody struct {
	AllowedEndpoints []string `json:"allowedEndpoints"`
}

// CreateSecretBody mirrors openshell.v1.CreateSecretRequest. RefreshUse is
// absent for a reveal-only secret; it cannot be added later.
type CreateSecretBody struct {
	RefreshUse  *SecretRefreshUseBody `json:"refreshUse,omitempty"`
	Labels      map[string]string     `json:"labels,omitempty"`
	Name        string                `json:"name"`
	Description string                `json:"description,omitempty"`
	Value       string                `json:"value"`
}

// UpdateSecretBody mirrors openshell.v1.UpdateSecretRequest, which the gateway
// merges into the secret it has stored. A field that is absent is left as it
// is. Labels, when present, replace the whole set: an empty object removes
// them all, which is why it is not the same as no labels field.
type UpdateSecretBody struct {
	Value                   *string           `json:"value,omitempty"`
	Description             *string           `json:"description,omitempty"`
	Labels                  map[string]string `json:"labels,omitempty"`
	ExpectedResourceVersion uint64            `json:"expectedResourceVersion,omitempty"`
}

func (h *SecretsHandler) ListSecrets(w http.ResponseWriter, r *http.Request) {
	var opts []openshell.ListOptions
	if selector := r.URL.Query().Get("labelSelector"); selector != "" {
		opts = append(opts, openshell.ListOptions{LabelSelector: selector})
	}
	secrets, err := h.svc.ListAll(r.Context(), r.PathValue("workspace"), opts...)
	if err != nil {
		apiutils.WriteSDKError(w, err)
		return
	}
	out := make([]models.Secret, 0, len(secrets))
	for _, secret := range secrets {
		out = append(out, models.FromSDKSecret(secret))
	}
	apiutils.WriteJSON(w, http.StatusOK, out)
}

func (h *SecretsHandler) GetSecret(w http.ResponseWriter, r *http.Request) {
	secret, err := h.svc.Get(r.Context(), r.PathValue("workspace"), r.PathValue("name"))
	if err != nil {
		apiutils.WriteSDKError(w, err)
		return
	}
	apiutils.WriteJSON(w, http.StatusOK, models.FromSDKSecret(secret))
}

func (h *SecretsHandler) CreateSecret(w http.ResponseWriter, r *http.Request) {
	var body CreateSecretBody
	if !apiutils.DecodeBody(w, r, &body) {
		return
	}
	if !apiutils.ValidDNS1123(body.Name) {
		apiutils.WriteError(w, http.StatusBadRequest, apiutils.InvalidName, "name must be a DNS-1123 label")
		return
	}
	if body.Value == "" {
		apiutils.WriteError(w, http.StatusBadRequest, apiutils.InvalidSecret, "value is required")
		return
	}
	create := &openshell.SecretCreate{
		Name:        body.Name,
		Description: body.Description,
		Value:       body.Value,
		Labels:      body.Labels,
	}
	// A refreshUse that is present is sent as it is, empty or not: the gateway
	// refuses one that names no endpoint, and says to leave it out for a
	// reveal-only secret. Dropping an empty one here would make that secret
	// instead, which cannot be undone.
	if body.RefreshUse != nil {
		create.RefreshUse = &openshell.SecretRefreshUse{AllowedEndpoints: body.RefreshUse.AllowedEndpoints}
	}
	secret, err := h.svc.Create(r.Context(), r.PathValue("workspace"), create)
	if err != nil {
		apiutils.WriteSDKError(w, err)
		return
	}
	apiutils.WriteJSON(w, http.StatusCreated, models.FromSDKSecret(secret))
}

func (h *SecretsHandler) UpdateSecret(w http.ResponseWriter, r *http.Request) {
	var body UpdateSecretBody
	if !apiutils.DecodeBody(w, r, &body) {
		return
	}
	// A value that is present replaces the stored one, and the gateway takes
	// no empty value. An empty string here is a form that sent its blank
	// field, not a request to clear the secret.
	if body.Value != nil && *body.Value == "" {
		apiutils.WriteError(w, http.StatusBadRequest, apiutils.InvalidSecret, "value must not be empty; leave it out to keep the stored value")
		return
	}
	// The update carries only what the request names, and is never built from
	// a secret that was read first.
	update := &openshell.SecretUpdate{
		Value:                   body.Value,
		Description:             body.Description,
		ExpectedResourceVersion: body.ExpectedResourceVersion,
	}
	if body.Labels != nil {
		update.Labels = &openshell.SecretLabels{Labels: body.Labels}
	}
	secret, err := h.svc.Update(r.Context(), r.PathValue("workspace"), r.PathValue("name"), update)
	if err != nil {
		apiutils.WriteSDKError(w, err)
		return
	}
	apiutils.WriteJSON(w, http.StatusOK, models.FromSDKSecret(secret))
}

func (h *SecretsHandler) DeleteSecret(w http.ResponseWriter, r *http.Request) {
	res, err := h.svc.Delete(r.Context(), r.PathValue("workspace"), r.PathValue("name"))
	if err != nil {
		// The gateway refuses while a provider's refresh references the
		// secret, and names the references in its message.
		apiutils.WriteSDKError(w, err)
		return
	}
	apiutils.WriteJSON(w, http.StatusOK, models.FromSDKDeletion(res))
}
