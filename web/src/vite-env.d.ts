/// <reference types="vite/client" />

interface ImportMetaEnv {
  /// The Amazon Cognito user pool's region and app client (no secret) for sign-in.
  readonly VITE_COGNITO_REGION?: string;
  readonly VITE_COGNITO_CLIENT_ID?: string;
  readonly VITE_SITE_NAME?: string;
  readonly VITE_CONTACT_EMAIL?: string;
  readonly VITE_REPOSITORY_URL?: string;
}
