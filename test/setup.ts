// AuthzModule validates these when the app boots (e2e tests boot AppModule).
process.env["INTERNAL_JWT_SECRET"] = "test-secret-at-least-32-bytes-long!!";
process.env["INTERNAL_JWT_ISSUER"] = "http://auth.localhost";
