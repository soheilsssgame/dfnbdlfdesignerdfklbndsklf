// Development-only API launcher: enables the built-in demo/admin accounts.
// Production deployments should run server.mjs directly and provision credentials.
process.env.NODE_ENV ||= "development";
await import("../server.mjs");
