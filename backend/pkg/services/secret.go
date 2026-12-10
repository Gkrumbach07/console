package services

import (
	openshell "github.com/ai-openshell/sdk-go/openshell/v1"
)

// SecretServiceInterface is what the secrets handler needs of the gateway:
// the SDK's workspace secrets client, as it is.
type SecretServiceInterface interface {
	openshell.SecretInterface
}

type SecretService struct {
	openshell.SecretInterface
}

func NewSecretService(client openshell.SecretInterface) *SecretService {
	return &SecretService{SecretInterface: client}
}
