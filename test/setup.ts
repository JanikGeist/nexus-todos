// MessagingModule validates this at boot. Port 1 refuses at once, so the
// background connection fails fast instead of reaching a real broker.
process.env["AMQP_URL"] = "amqp://todos:test@127.0.0.1:1/nexus";
// Lets AuthzModule boot; specs that send an identity replace OIDC_CONFIG with
// createTestOidc() from @nexusofconstructs/authz/testing (TKT-126).
process.env["OIDC_ISSUER"] = "http://auth.test/realms/nexus";
process.env["OIDC_JWKS_URL"] =
  "http://keycloak.test/realms/nexus/protocol/openid-connect/certs";
