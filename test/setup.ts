// Set env vars that are captured as module-level constants before any modules load
process.env["INTERNAL_JWT_SECRET"] = "test-secret-at-least-32-bytes-long!!";
process.env["INTERNAL_JWT_ISSUER"] = "http://auth.localhost";
