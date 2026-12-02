// Global env vars required by lib/redis.ts, lib/vector.ts, and lib/pubsub.ts
// These run before any test file's imports are resolved.
process.env.KV_REST_API_URL = 'https://test.upstash.io'
process.env.KV_REST_API_TOKEN = 'test-token'
process.env.UPSTASH_VECTOR_REST_URL = 'https://test-vector.upstash.io'
process.env.UPSTASH_VECTOR_REST_TOKEN = 'test-vector-token'
process.env.REDIS_URL = 'rediss://default:test@test.upstash.io:6379'
process.env.GEMINI_API_KEY = 'test-gemini-key'
